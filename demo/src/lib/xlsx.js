/* Tiny Excel (.xlsx) reader + writer for the sub-expense bulk upload (03-Dec-26). No library needed:
   an .xlsx file is a zip of XML files. Reading unzips with the browser's DecompressionStream; writing makes a
   zip with no compression. Enough for one simple table per sheet (text + numbers), dropdown lists and a bold title row. */

/* ---------------- reading ---------------- */
const u16 = (b, o) => b[o] | (b[o + 1] << 8)
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const utf8 = new TextDecoder()

async function inflate(data) {
  const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(s).arrayBuffer())
}

// zip -> { 'xl/workbook.xml': Uint8Array, ... } (uses the central directory, like Excel does)
async function unzip(buf) {
  const b = new Uint8Array(buf)
  let eocd = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('This is not an Excel (.xlsx) file')
  const count = u16(b, eocd + 10)
  let p = u32(b, eocd + 16)
  const files = {}
  for (let n = 0; n < count; n++) {
    if (u32(b, p) !== 0x02014b50) break
    const method = u16(b, p + 10), csize = u32(b, p + 20), nlen = u16(b, p + 28), xlen = u16(b, p + 30), clen = u16(b, p + 32)
    const local = u32(b, p + 42)
    const name = utf8.decode(b.subarray(p + 46, p + 46 + nlen))
    const start = local + 30 + u16(b, local + 26) + u16(b, local + 28)
    const raw = b.subarray(start, start + csize)
    if (u16(b, p + 8) & 1) throw new Error('The file is password protected')
    files[name] = method === 0 ? raw : method === 8 ? await inflate(raw) : null
    p += 46 + nlen + xlen + clen
  }
  return files
}

const xml = (bytes) => new DOMParser().parseFromString(utf8.decode(bytes), 'application/xml')
const kids = (el, tag) => [...el.getElementsByTagName(tag)]
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1 }

/* -> { sheetName: [[cell, cell, ...], ...] } (text as written; numbers as text without Excel's float noise) */
export async function readXlsx(file) {
  const f = await unzip(await file.arrayBuffer())
  const shared = f['xl/sharedStrings.xml'] ? kids(xml(f['xl/sharedStrings.xml']), 'si').map((si) => kids(si, 't').map((t) => t.textContent).join('')) : []
  const wb = xml(f['xl/workbook.xml'])
  const rels = f['xl/_rels/workbook.xml.rels'] ? kids(xml(f['xl/_rels/workbook.xml.rels']), 'Relationship') : []
  const target = Object.fromEntries(rels.map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]))
  const out = {}
  for (const s of kids(wb, 'sheet')) {
    const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
    let path = target[rid] || ''
    path = path.startsWith('/') ? path.slice(1) : `xl/${path}`
    if (!f[path]) continue
    const rows = []
    for (const row of kids(xml(f[path]), 'row')) {
      const r = Number(row.getAttribute('r')) - 1
      const cells = []
      for (const c of kids(row, 'c')) {
        const t = c.getAttribute('t'), v = kids(c, 'v')[0]?.textContent ?? ''
        const val = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? kids(c, 't').map((x) => x.textContent).join('')
          : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : t === 'str' || t === 'e' ? v
          : v === '' ? '' : String(Number(Number(v).toPrecision(15)))   // 30000.000000000004 -> 30000
        cells[colIndex(c.getAttribute('r') || '')] = val
      }
      rows[r] = Array.from(cells, (x) => x ?? '')
    }
    out[s.getAttribute('name')] = Array.from(rows, (x) => x ?? [])
  }
  return out
}

/* ---------------- writing ---------------- */
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const enc = new TextEncoder()
function zip(files) {   // { name: string } -> Blob, stored (no compression)
  const parts = [], central = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const data = enc.encode(text), nameB = enc.encode(name), crc = crc32(data)
    const h = new DataView(new ArrayBuffer(30))
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true)
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nameB.length, true)
    parts.push(new Uint8Array(h.buffer), nameB, data)
    const c = new DataView(new ArrayBuffer(46))
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true)
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nameB.length, true)
    c.setUint32(42, offset, true)
    central.push(new Uint8Array(c.buffer), nameB)
    offset += 30 + nameB.length + data.length
  }
  const size = central.reduce((s, x) => s + x.length, 0)
  const e = new DataView(new ArrayBuffer(22))
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, Object.keys(files).length, true); e.setUint16(10, Object.keys(files).length, true)
  e.setUint32(12, size, true); e.setUint32(16, offset, true)
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const colName = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s }

/* sheets: [{ name, rows: [[...]], widths: [..], bold: true (row 1), lists: [{ col, ref }] (dropdown from a range) }] */
export function writeXlsx(sheets) {
  const sheetXml = (s) => {
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      if (v === '' || v == null) return ''
      const ref = `${colName(ci)}${ri + 1}`, st = s.bold && ri === 0 ? ' s="1"' : ''
      return typeof v === 'number' ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${st}><is><t>${esc(v)}</t></is></c>`
    }).join('')}</row>`).join('')
    const cols = s.widths ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''
    const freeze = s.bold ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : ''
    const dv = s.lists?.length ? `<dataValidations count="${s.lists.length}">${s.lists.map((l) =>
      `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${colName(l.col)}2:${colName(l.col)}500"><formula1>${esc(l.ref)}</formula1></dataValidation>`).join('')}</dataValidations>` : ''
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze}${cols}<sheetData>${rows}</sheetData>${dv}</worksheet>`
  }
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>',
  }
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s) })
  return zip(files)
}

export function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
