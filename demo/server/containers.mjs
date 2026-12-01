/* =====================================================================
   Open .zip and Outlook .msg attachments so the AI can read the files inside (user, 01-Dec-26).
   Node built-ins only (no extra packages):
     .zip  - central directory + "stored" or "deflate" entries (zlib.inflateRawSync)
     .msg  - OLE compound file; attachments are the "__attach_version1.0_#..." storages
   Nested files are opened too (a zip with an email with PDFs), up to 3 levels.
   Each file inside gets a label like  "LFT365 LFT366.zip › Fw Abbott ... .msg › 623741.pdf"
   (the part before the first " › " is the file the requester attached).
   ===================================================================== */
import zlib from 'node:zlib'

export const SEP = ' › '
const MAX_DEPTH = 3
const MAX_ENTRY = 40 * 1024 * 1024        // one file inside a zip, after unzipping (zip-bomb guard)
const MAX_TOTAL = 120 * 1024 * 1024       // everything unzipped from one attachment

const TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const extOf = (name) => (String(name).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || ''
export const readableType = (name, type) => TYPES[extOf(name)] || (Object.values(TYPES).includes(type) ? type : null)

/* ---------------- zip ---------------- */
function unzip(buf) {
  const out = []
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('not a zip file')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  let total = 0
  for (let n = 0; n < count && buf.readUInt32LE(p) === 0x02014b50; n++) {
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10)
    const csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24)
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const raw = buf.subarray(p + 46, p + 46 + nlen)
    const name = (flags & 0x800 ? raw.toString('utf8') : raw.toString('latin1')).replace(/\\/g, '/')
    p += 46 + nlen + xlen + clen
    if (name.endsWith('/') || /(^|\/)__MACOSX\//.test(name)) continue
    const short = name.split('/').pop()
    if (flags & 1) { out.push({ name: short, why: 'password protected' }); continue }
    if (csize === 0xffffffff || usize > MAX_ENTRY || total + usize > MAX_TOTAL) { out.push({ name: short, why: 'too big' }); continue }
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(start, start + csize)
    try {
      const body = method === 0 ? data : method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY }) : null
      if (!body) { out.push({ name: short, why: 'unknown zip method' }); continue }
      total += body.length
      out.push({ name: short, buf: body })
    } catch {
      out.push({ name: short, why: 'damaged inside the zip' })
    }
  }
  return out
}

/* ---------------- Outlook .msg (OLE compound file) ---------------- */
function msgAttachments(buf) {
  if (buf.readUInt32LE(0) !== 0xe011cfd0 || buf.readUInt32LE(4) !== 0xe11ab1a1) throw new Error('not an Outlook .msg file')
  const secSize = 1 << buf.readUInt16LE(30), miniSize = 1 << buf.readUInt16LE(32)
  const nFat = buf.readUInt32LE(44), dirStart = buf.readUInt32LE(48), miniCutoff = buf.readUInt32LE(56)
  const miniFatStart = buf.readUInt32LE(60), nMiniFat = buf.readUInt32LE(64)
  let difatSec = buf.readUInt32LE(68); const nDifat = buf.readUInt32LE(72)
  const sec = (i) => buf.subarray((i + 1) * secSize, (i + 2) * secSize)
  const per = secSize / 4
  const difat = []
  for (let i = 0; i < 109; i++) difat.push(buf.readUInt32LE(76 + i * 4))
  for (let k = 0; k < nDifat && difatSec < 0xfffffffa; k++) {
    const s = sec(difatSec)
    for (let i = 0; i < per - 1; i++) difat.push(s.readUInt32LE(i * 4))
    difatSec = s.readUInt32LE((per - 1) * 4)
  }
  const fat = []
  for (const f of difat.slice(0, nFat)) { const s = sec(f); for (let i = 0; i < per; i++) fat.push(s.readUInt32LE(i * 4)) }
  const chain = (start, table) => { const c = []; const seen = new Set(); for (let i = start; i < 0xfffffffa && !seen.has(i) && i < table.length; i = table[i]) { seen.add(i); c.push(i) } return c }
  const big = (start, size) => { const b = Buffer.concat(chain(start, fat).map(sec)); return size == null ? b : b.subarray(0, size) }

  const dir = big(dirStart)
  const entries = []
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nl = dir.readUInt16LE(o + 64)
    entries.push({
      name: dir.subarray(o, o + Math.max(nl - 2, 0)).toString('utf16le'),
      left: dir.readUInt32LE(o + 68), right: dir.readUInt32LE(o + 72), child: dir.readUInt32LE(o + 76),
      start: dir.readUInt32LE(o + 116), size: dir.readUInt32LE(o + 120),
    })
  }
  const root = entries[0]
  const mini = big(root.start, root.size)
  const miniFat = []
  if (nMiniFat) for (const i of chain(miniFatStart, fat)) { const s = sec(i); for (let k = 0; k < per; k++) miniFat.push(s.readUInt32LE(k * 4)) }
  const stream = (e) => (e.size < miniCutoff
    ? Buffer.concat(chain(e.start, miniFat).map((i) => mini.subarray(i * miniSize, (i + 1) * miniSize))).subarray(0, e.size)
    : big(e.start, e.size))
  const children = (idx) => {
    const res = []; const stack = [entries[idx].child]
    while (stack.length) { const i = stack.pop(); if (i >= entries.length) continue; res.push(i); stack.push(entries[i].left, entries[i].right) }
    return Object.fromEntries(res.map((i) => [entries[i].name, i]))
  }
  const text = (props, code) => {
    if (props[`__substg1.0_${code}001F`] != null) return stream(entries[props[`__substg1.0_${code}001F`]]).toString('utf16le').replace(/\0+$/, '')
    if (props[`__substg1.0_${code}001E`] != null) return stream(entries[props[`__substg1.0_${code}001E`]]).toString('latin1').replace(/\0+$/, '')
    return ''
  }
  const top = children(0)
  const out = []
  for (const [name, idx] of Object.entries(top).sort()) {
    if (!name.startsWith('__attach_version1.0_')) continue
    const p = children(idx)
    const fname = text(p, '3707') || text(p, '3704') || 'attachment'
    const dataIdx = p['__substg1.0_37010102']
    if (dataIdx == null) { out.push({ name: fname, why: 'email inside the email' }); continue }
    const body = stream(entries[dataIdx])
    // the small "image001.png" logos in an email signature are not documents
    if (/^image\d{3}\.(png|jpe?g|gif)$/i.test(fname) && body.length < 60 * 1024) continue
    out.push({ name: fname, buf: body })
  }
  return out
}

/* One attachment -> the files the AI can read (with labels), and the files it cannot (with the reason). */
export function expandAttachment(name, buf, type) {
  const readable = [], skipped = []
  const walk = (label, fname, data, depth) => {
    const ext = extOf(fname)
    if ((ext === 'zip' || ext === 'msg') && depth >= MAX_DEPTH) { skipped.push({ name: label, why: 'too many files inside files' }); return }
    if (ext === 'zip' || ext === 'msg') {
      let inside
      try { inside = ext === 'zip' ? unzip(data) : msgAttachments(data) } catch (e) { skipped.push({ name: label, why: `could not open (${e.message})` }); return }
      if (!inside.length) skipped.push({ name: label, why: ext === 'zip' ? 'empty zip' : 'no attachments in the email' })
      for (const f of inside) {
        const l = label + SEP + f.name
        if (!f.buf) skipped.push({ name: l, why: f.why })
        else walk(l, f.name, f.buf, depth + 1)
      }
      return
    }
    const t = readableType(fname, depth === 0 ? type : '')
    if (t) readable.push({ label, type: t, buf: data, depth })
    else skipped.push({ name: label, why: 'the AI reads PDF and image files only' })
  }
  walk(name, name, buf, 0)
  return { readable, skipped }
}
