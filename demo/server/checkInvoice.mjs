/* =====================================================================
   Demo API (runs inside the Vite dev server - see vite.config.js)
     POST /api/files/:formId              save the request's attachments at Submit
     GET  /api/files/:formId/:fileName    open an attachment (approver)
     GET  /api/files/:id                  list saved files (open a draft again)
     POST /api/files/:draftId/move/:formId  draft submitted -> files move to the form number
     DELETE /api/files/:id                draft deleted -> its files go too
     POST /api/check-invoice              AI amount check, run by an APPROVER

   .zip and Outlook .msg attachments are opened and the PDFs / pictures inside are read (containers.mjs, 01-Dec-26);
   about 21 MB of files per check, the attached files first - the rest is listed as "not read".

   AI amount check (25-Nov-26, team decision):
   - only approvers use it, with a "Check with AI" button; it only shows information,
     the approver still decides
   - FIRST the amount: find every invoice/receipt in the files (one or many),
     read each total, add them up, compare with the form's Amount
   - handwritten / corrected / unreadable invoices -> "Need human validation"
   - parts the AI cannot read (often handwriting) -> unreadable_parts per invoice / result.cantRead: a warning that
     names the file and the part, so a person checks it (not blocked; user 30-Nov-26)
   - invoices with "Paid" anywhere (stamp, handwriting, printed label like "Amount Paid:") -> result.paid
     ("ရှင်းပြီး" is NOT checked any more, user 01-Dec-26);
     the requester cannot submit with them (user 27-Nov-26 / 29-Nov-26)
   - invoice date (invoice_date_iso) must be within one month before today: checked in the browser
     (data.js invoiceDateCheck) so a draft submitted days later is checked against that day (user 29-Nov-26)
   Claude only READS the invoices; the sum and the comparison are done here in code,
   so the arithmetic is exact.

   ANTHROPIC_API_KEY stays on this PC (.env), never sent to the browser.
   ===================================================================== */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Anthropic from '@anthropic-ai/sdk'
import { expandAttachment } from './containers.mjs'
import { dbPool, dbRoute } from './db.mjs'
import { saveDraftDb, submitDb, deleteDraftDb, editDb, cancelDb } from './dbRequests.mjs'

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5'           // .env AI_MODEL / AI_EFFORT change speed vs care
const EFFORT = process.env.AI_EFFORT || 'low'          // user 01-Dec-26: low effort (about a third faster than high)
const MAX_BODY = 45 * 1024 * 1024                  // JSON with base64 files (~32 MB of real files)
const UPLOADS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads')
const MAX_SEND = 21 * 1024 * 1024                  // files sent to the AI in one check (base64 makes it ~28 MB)
const MAX_IMAGE = 5 * 1024 * 1024                  // the API takes pictures up to 5 MB

const safeId = (id) => (/^[A-Z0-9-]{3,40}$/.test(id || '') ? id : null)
const safeName = (n) => path.basename(String(n || 'file')).replace(/[^\w.\- ()&]/g, '_').slice(0, 120) || 'file'

/* ---------------- what Claude must return: what each file shows (no arithmetic) ---------------- */
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['invoices', 'supporting_documents', 'notes'],
  properties: {
    invoices: {
      type: 'array',
      description: 'One entry per invoice or receipt that asks for money. A PDF with 3 receipts gives 3 entries.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['file_name', 'page', 'seller', 'bill_to', 'invoice_no', 'invoice_date', 'invoice_date_iso', 'total_as_written', 'total_found', 'total',
          'currency', 'handwritten', 'has_corrections', 'readable', 'unreadable_parts', 'paid_mark', 'paid_mark_text', 'duplicate_of',
          'what_for', 'for_line'],
        properties: {
          file_name: { type: 'string' },
          page: { type: 'string', description: 'Page number(s) in the file, or "" for an image' },
          seller: { type: 'string', description: 'Supplier: the shop / company / bank that issued the invoice, or ""' },
          bill_to: { type: 'string', description: 'Bill to: the customer the invoice is made out to (name as written, e.g. a Pahtama company or branch), or "" if not written' },
          invoice_no: { type: 'string', description: 'The invoice / receipt number exactly as printed, without words like "No." (e.g. "LFT365/2026"); "" if none' },
          invoice_date: { type: 'string', description: 'Date as written, or ""' },
          invoice_date_iso: { type: 'string', description: 'The same date as YYYY-MM-DD (day first when unclear: 05-11-2026 = 2026-11-05); "" if no date or not readable' },
          total_as_written: { type: 'string', description: 'The final total exactly as written, e.g. "173,000" or "၁၇၃,၀၀၀"' },
          total_found: { type: 'boolean', description: 'false if no total can be read with confidence' },
          total: { type: 'number', description: 'The final total as a plain number (after any correction); 0 if not found' },
          currency: { type: 'string', enum: ['MMK', 'USD', 'THB', 'other', 'not_written'] },
          handwritten: { type: 'boolean', description: 'Amounts or items are written by hand' },
          has_corrections: { type: 'boolean', description: 'An amount was crossed out or overwritten' },
          readable: { type: 'boolean' },
          unreadable_parts: {
            type: 'array', items: { type: 'string' },
            description: 'Every part you could not read with confidence (handwriting, blur, stamp over text), each with where it is, e.g. "total amount (handwritten, bottom right)", "date", "item 3 price"; [] if everything is clear',
          },
          paid_mark: { type: 'boolean', description: 'true if the English word "Paid" appears anywhere on the invoice: stamp, handwriting or printed text (also labels like "Amount Paid:")' },
          paid_mark_text: { type: 'string', description: 'The paid words exactly as written, e.g. "PAID" or "Amount Paid:"; "" if none' },
          duplicate_of: { type: 'string', description: 'If this is the same receipt as an earlier entry (e.g. photo + PDF), that entry\'s file_name + page; else ""' },
          what_for: { type: 'string', description: 'What was bought or charged, in a few English words (e.g. "desk staplers, correction tape")' },
          for_line: { type: 'integer', description: 'The number of the form\'s sub-expense line this invoice pays (see the list in the message); 0 if no list or no line fits' },
        },
      },
    },
    supporting_documents: {
      type: 'array',
      description: 'Files or pages that are NOT invoices (waybills, delivery notes, lists, letters). Their amounts are not counted.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['file_name', 'kind'],
        properties: { file_name: { type: 'string' }, kind: { type: 'string', description: 'e.g. waybill, delivery note, item list' } },
      },
    },
    notes: { type: 'array', items: { type: 'string' }, description: 'Short facts an approver should know, plain English' },
  },
}

const SYSTEM = `You read the attachments of Direct Payment Requests at Pahtama Group (Myanmar) for an approver.
Your only job is to READ the money documents: do not add up totals and do not judge the request.

The files are often scans or phone photos: printed receipt books filled in by hand in Burmese and/or English,
Myanmar digits (၀ ၁ ၂ ၃ ၄ ၅ ၆ ၇ ၈ ၉), totals crossed out and re-written with initials, bank slips, and
supporting papers (waybills, delivery notes) mixed in.
- List every invoice / receipt / bank charge slip that asks for money as its own entry, even several in one file.
- For "total", use the FINAL total after any correction, as a plain number (convert Myanmar digits).
- If the same receipt appears twice (photo and PDF, or the same page twice), list it again and fill "duplicate_of".
- Waybills, delivery notes, item lists, letters, certificates (origin, analysis, health) and customs papers go in supporting_documents; never count their numbers.
- A file name like "a.zip › b.msg › c.pdf" means the file was inside a zip or an email: use that whole name as file_name.
- Mark handwritten = true if the amounts or items are written by hand, has_corrections = true if any amount was crossed out or overwritten.
- If you cannot read a total with confidence, set total_found = false. Never guess a number.
- paid_mark = true when the English word "Paid" (any case) appears anywhere on the invoice (Burmese words do not count):
  a stamp, handwriting, or printed text, including printed labels such as "Amount Paid:" or "Paid by:".
  Look carefully at stamps and margins. Put the words exactly as written in paid_mark_text.
- unreadable_parts: list EVERY part you cannot read with confidence - especially handwriting - and say where it is on the page,
  e.g. "total amount (handwritten, bottom right)", "date (top right)", "supplier name", "item 2 quantity". A person will check
  exactly these by hand, so be specific. Use [] only when everything needed (supplier, date, items, total) is clear.
- invoice_no: the invoice / receipt number as printed (e.g. "LFT365/2026"), without "No." / "Invoice No:". Not a PO, shipment or tax ID number. "" if there is none.
- for_line: when the message lists the form's sub-expense lines, give the line this invoice pays. Match by what was
  bought (what_for) against the sub expense and description, then the supplier, then the amount (a line may pay only
  a part, e.g. 40% of the invoice total). Give each line to at most one invoice. Use 0 when there is no list or no line fits.
- invoice_date_iso: the invoice date as YYYY-MM-DD. Myanmar invoices write the day first (20-11-2026 = 20 November 2026);
  convert Myanmar digits and month names. If there is no date or you cannot read it, use "". Never guess a date.`

/* ---------------- the sum and the comparison, in code ---------------- */
function summarise(read, form, skipped) {
  const invoices = read.invoices || []
  const counted = invoices.filter((i) => !i.duplicate_of && i.total_found && i.readable)
  const formCur = form.currency || 'MMK'
  const curOf = (i) => (i.currency === 'not_written' ? formCur : i.currency)
  const currencies = [...new Set(counted.map(curOf))]
  const sum = counted.reduce((s, i) => s + Number(i.total || 0), 0)
  const amount = Number(form.amount || 0)

  let status
  if (!invoices.length) status = 'no_invoice'
  else if (counted.length < invoices.filter((i) => !i.duplicate_of).length || currencies.length > 1 || (currencies[0] && currencies[0] !== formCur)) status = 'unclear'
  else status = Math.abs(sum - amount) < 0.5 ? 'match' : 'different'

  const hw = invoices.filter((i) => i.handwritten).length
  const corr = invoices.filter((i) => i.has_corrections).length
  const unreadable = invoices.some((i) => !i.readable || !i.total_found)
  const duplicate = invoices.some((i) => i.duplicate_of)
  const mixed = currencies.length > 1
  const otherCur = !mixed && currencies[0] && currencies[0] !== formCur
  const none = !invoices.length
  // invoices marked "Paid" (user, 27-Nov-26; "ရှင်းပြီး" dropped 01-Dec-26): the requester may not attach them
  // parts the AI could not read (user, 30-Nov-26): a person must check exactly these
  const cantRead = invoices.filter((i) => i.unreadable_parts?.length).map((i) => ({ file_name: i.file_name, page: i.page, parts: i.unreadable_parts }))
  // the AI sometimes still flags Burmese words, so only text with the English word "Paid" counts
  for (const i of invoices) if (i.paid_mark && !/paid/i.test(i.paid_mark_text || 'Paid')) i.paid_mark = false
  const paid = invoices.filter((i) => i.paid_mark).map((i) => ({ file_name: i.file_name, page: i.page, text: i.paid_mark_text || 'Paid' }))

  // "Need human validation" = the AI reading cannot be trusted alone (the approver still decides everything)
  const reasons = []
  if (hw) reasons.push(`${hw} of ${invoices.length} invoice(s) handwritten`)
  if (corr) reasons.push(`${corr} invoice(s) with crossed-out or corrected amounts`)
  if (unreadable) reasons.push('Some invoice totals could not be read')
  if (cantRead.length) reasons.push(`AI could not read some parts of ${cantRead.length} invoice(s) - check them by hand`)
  if (duplicate) reasons.push('The same receipt seems to be attached twice (counted once)')
  if (mixed) reasons.push(`Invoices in different currencies (${currencies.join(', ')}) - not added up`)
  if (otherCur) reasons.push(`Invoices are in ${currencies[0]}, the form is in ${formCur}`)
  if (none) reasons.push('No invoice or receipt found in the attachments')
  // information only, does not need a person by itself
  const info = invoices.some((i) => i.currency === 'not_written') ? [`No currency written on some invoices (treated as ${formCur})`] : []

  return {
    invoices, supporting: read.supporting_documents || [], notes: [...info, ...(read.notes || [])], skipped,
    sum, currency: formCur, amount, difference: sum - amount, status,
    paid, cantRead,
    needsHumanValidation: cantRead.length > 0 || hw > 0 || corr > 0 || unreadable || duplicate || mixed || !!otherCur || none,
    reasons,
  }
}

/* ---------------- helpers ---------------- */
async function readJson(req) {
  let size = 0
  const chunks = []
  for await (const c of req) {
    size += c.length
    if (size > MAX_BODY) throw Object.assign(new Error('Files are too big (about 32 MB in total). Please compress the PDFs.'), { status: 413 })
    chunks.push(c)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}
const send = (res, status, body) => {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}
async function loadFiles(formId) {
  const dir = path.join(UPLOADS, formId)
  const meta = JSON.parse(await fs.readFile(path.join(dir, 'files.json'), 'utf8').catch(() => '[]'))
  return Promise.all(meta.map(async (m) => ({ ...m, data: (await fs.readFile(path.join(dir, m.stored))).toString('base64') })))
}

let client = null

/* ---------------- the middleware ---------------- */
export function createApi(env) {
  return async function api(req, res, next) {
    const url = new URL(req.url, 'http://x')
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)   // mounted at /api
    try {
      // ---- save attachments at Submit
      if (req.method === 'POST' && parts[0] === 'files' && parts.length === 2) {
        const formId = safeId(parts[1])
        if (!formId) return send(res, 400, { error: 'Bad form id' })
        const { files = [] } = await readJson(req)
        const dir = path.join(UPLOADS, formId)
        await fs.rm(dir, { recursive: true, force: true })     // saving again (e.g. a draft) replaces the old set
        await fs.mkdir(dir, { recursive: true })
        const meta = []
        for (const [i, f] of files.entries()) {
          const stored = `${i + 1}_${safeName(f.name)}`
          await fs.writeFile(path.join(dir, stored), Buffer.from(f.data || '', 'base64'))
          // group (07-Dec-26): 'voucher' = invoice / receipt (the AI reads it), 'other' = supporting document (not read)
          meta.push({ name: safeName(f.name), original: String(f.name || ''), type: f.type || 'application/octet-stream', stored,
            group: f.group === 'other' ? 'other' : 'voucher' })
        }
        await fs.writeFile(path.join(dir, 'files.json'), JSON.stringify(meta))
        return send(res, 200, { saved: meta.length })
      }

      // ---- list the saved files of a request / draft (to open a draft again)
      if (req.method === 'GET' && parts[0] === 'files' && parts.length === 2) {
        const formId = safeId(parts[1])
        if (!formId) return send(res, 400, { error: 'Bad form id' })
        const meta = JSON.parse(await fs.readFile(path.join(UPLOADS, formId, 'files.json'), 'utf8').catch(() => '[]'))
        return send(res, 200, { files: meta.map(({ name, original, type, group }) => ({ name, original: original || name, type, group: group || 'voucher' })) })
      }

      // ---- draft submitted: its files move to the new form number
      if (req.method === 'POST' && parts[0] === 'files' && parts.length === 4 && parts[2] === 'move') {
        const from = safeId(parts[1]), to = safeId(parts[3])
        if (!from || !to) return send(res, 400, { error: 'Bad form id' })
        const target = path.join(UPLOADS, to)
        // the demo restarts form numbers after "Reset demo data": keep the old folder under another name (nothing is deleted)
        if (await fs.stat(target).then(() => true, () => false)) await fs.rename(target, `${target}-old-${Date.now()}`)
        await fs.rename(path.join(UPLOADS, from), target)
        return send(res, 200, { moved: true })
      }

      // ---- draft deleted: remove its files
      if (req.method === 'DELETE' && parts[0] === 'files' && parts.length === 2) {
        const formId = safeId(parts[1])
        if (!formId) return send(res, 400, { error: 'Bad form id' })
        await fs.rm(path.join(UPLOADS, formId), { recursive: true, force: true })
        return send(res, 200, { deleted: true })
      }

      // ---- open one attachment
      if (req.method === 'GET' && parts[0] === 'files' && parts.length === 3) {
        const formId = safeId(parts[1])
        if (!formId) return send(res, 400, { error: 'Bad form id' })
        const meta = JSON.parse(await fs.readFile(path.join(UPLOADS, formId, 'files.json'), 'utf8').catch(() => '[]'))
        const m = meta.find((x) => x.name === parts[2] || x.original === parts[2])
        if (!m) return send(res, 404, { error: 'File not found' })
        res.setHeader('Content-Type', m.type)
        res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(m.name)}"`)
        return res.end(await fs.readFile(path.join(UPLOADS, formId, m.stored)))
      }

      // ---- database (14-Dec-26): the approval route from dp.route_preview. No DB_HOST in .env -> { db: false }
      if (parts[0] === 'db') {
        const db = dbPool(env)
        if (!db) return send(res, 200, { db: false })
        if (req.method === 'GET' && parts[1] === 'health') {
          const { rows } = await db.query('SELECT current_database() AS database, current_user AS "user"')
          return send(res, 200, { db: true, ...rows[0] })
        }
        if (req.method === 'POST' && parts[1] === 'route') {
          const form = await readJson(req)
          try { return send(res, 200, { db: true, ...(await dbRoute(db, form)) }) }
          catch (e) { console.log(`[db] route: ${e.message}`); return send(res, 502, { db: true, error: `Database: ${e.message}` }) }
        }
        // drafts + submit into dp.requests (part 2)
        const dbCall = async (what, fn) => {
          try { return send(res, 200, { db: true, ...(await fn()) }) }
          catch (e) { console.log(`[db] ${what}: ${e.message}`); return send(res, 422, { db: true, error: e.message }) }
        }
        if (req.method === 'POST' && parts[1] === 'draft' && parts.length === 2) {
          const p = await readJson(req)
          return dbCall('draft', () => saveDraftDb(db, p))
        }
        if (req.method === 'DELETE' && parts[1] === 'draft' && parts.length === 3) return dbCall('delete draft', () => deleteDraftDb(db, parts[2]))
        if (req.method === 'POST' && parts[1] === 'submit' && parts.length === 2) {
          const p = await readJson(req)
          return dbCall('submit', () => submitDb(db, p))
        }
        if (req.method === 'POST' && parts[1] === 'edit' && parts.length === 2) {
          const p = await readJson(req)
          return dbCall('edit', () => editDb(db, p))
        }
        if (req.method === 'POST' && parts[1] === 'cancel' && parts.length === 2) {
          const p = await readJson(req)
          return dbCall('cancel', () => cancelDb(db, p))
        }
        return send(res, 404, { error: 'Not found' })
      }

      // ---- AI amount check (approver)
      if (req.method === 'POST' && parts[0] === 'check-invoice') {
        const key = env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY
        if (!key) return send(res, 503, { error: 'AI check is not set up yet: put ANTHROPIC_API_KEY in C:\\MyFolder\\DirectPayment\\demo\\.env and restart the demo.' })
        const { formId: rawId, form = {} } = await readJson(req)
        const formId = safeId(rawId)
        if (!formId) return send(res, 400, { error: 'Bad form id' })
        // only the vouchers (invoices / receipts) are read; "other documents" are kept for people (07-Dec-26)
        const files = (await loadFiles(formId)).filter((f) => f.group !== 'other')
        if (!files.length) return send(res, 400, { error: 'This request has no vouchers (invoices / receipts) to check.' })

        // open .zip / Outlook .msg attachments and read the PDFs and pictures inside (user, 01-Dec-26)
        const readable = [], skipped = []          // skipped: { name, why }
        for (const f of files) {
          const r = expandAttachment(f.original || f.name, Buffer.from(f.data, 'base64'), f.type)
          readable.push(...r.readable)
          skipped.push(...r.skipped)
        }
        // one AI request takes about 32 MB: files the requester attached go first, then files inside zips / emails,
        // smaller files first (invoices are usually small; scanned shipping packs are big)
        readable.sort((a, b) => a.depth - b.depth || a.buf.length - b.buf.length)
        const blocks = []
        let used = 0
        for (const r of readable) {
          if (r.type.startsWith('image/') && r.buf.length > MAX_IMAGE) { skipped.push({ name: r.label, why: 'picture over 5 MB' }); continue }
          if (used + r.buf.length > MAX_SEND) { skipped.push({ name: r.label, why: 'too big to read together with the other files' }); continue }
          used += r.buf.length
          const source = { type: 'base64', media_type: r.type, data: r.buf.toString('base64') }
          blocks.push({ type: 'text', text: `File: ${r.label}` }, r.type === 'application/pdf' ? { type: 'document', source } : { type: 'image', source })
        }
        if (!blocks.length) return send(res, 400, { error: `The AI could not read any file: ${skipped.map((s) => `${s.name} (${s.why})`).join(', ')}` })

        // the form's sub-expense lines (08-Dec-26): the AI says which line each invoice pays
        const lines = Array.isArray(form.lines) ? form.lines.slice(0, 50) : []
        const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').slice(0, 200)
        const linesText = lines.length ? `\nSub-expense lines on the form:\n${lines.map((l, n) => `${n + 1}. ${clean(l.subExpense) || 'no sub expense'} · supplier: ${clean(l.supplier) || '-'} · description: ${clean(l.description) || '-'} · amount ${clean(l.amount) || '-'}${l.pct && Number(l.pct) < 100 ? ` (${clean(l.pct)}% of the invoice)` : ''}`).join('\n')}` : ''
        client ??= new Anthropic({ apiKey: key, timeout: 300_000 })
        const model = env.AI_MODEL || MODEL, effort = env.AI_EFFORT || EFFORT
        const t0 = Date.now()
        // the browser cancelled (the requester added / removed a voucher): stop the AI call too, nothing to pay for (07-Dec-26)
        const stop = new AbortController()
        res.on('close', () => { if (!res.writableEnded) stop.abort() })
        let response
        try { response = await client.beta.messages.create({
          model,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',                        // if Claude declines, the API retries on a fallback model
          system: SYSTEM,
          output_config: { effort, format: { type: 'json_schema', schema: SCHEMA } },
          messages: [{ role: 'user', content: [...blocks, { type: 'text', text: `Read every invoice / receipt in these files. Request ${formId}, currency on the form: ${form.currency || 'MMK'}.${linesText}` }] }],
        }, { signal: stop.signal }) } catch (e) {
          if (stop.signal.aborted) { console.log(`[ai-check] ${formId} cancelled by the requester after ${Math.round((Date.now() - t0) / 100) / 10}s`); return undefined }
          throw e
        }
        const seconds = Math.round((Date.now() - t0) / 100) / 10
        console.log(`[ai-check] ${formId} ${model} effort=${effort} ${seconds}s files=${blocks.length / 2} MB=${(used / 1048576).toFixed(1)} in=${response.usage?.input_tokens} out=${response.usage?.output_tokens}`)
        if (response.stop_reason === 'refusal') return send(res, 502, { error: 'The AI declined to read these files. Please check them by hand.' })
        if (response.stop_reason === 'max_tokens') return send(res, 502, { error: 'The AI answer was cut off. Please try again.' })
        const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
        // give back the file names the user picked (the stored name can differ, e.g. Burmese names)
        const original = Object.fromEntries(files.map((f) => [f.name, f.original || f.name]))
        const read = JSON.parse(text)
        for (const x of [...(read.invoices || []), ...(read.supporting_documents || [])]) x.file_name = original[x.file_name] || x.file_name
        for (const i of read.invoices || []) { const l = lines[(i.for_line || 0) - 1]; i.line_id = l?.id ? String(l.id) : '' }   // line ids, not numbers: lines can move later
        const result = summarise(read, form, skipped)
        return send(res, 200, { ...result, model: response.model, effort, seconds, checkedAt: new Date().toISOString() })
      }

      return next()
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) return send(res, 401, { error: 'The Claude API key is not valid.' })
      if (e instanceof Anthropic.RateLimitError) return send(res, 429, { error: 'Too many AI checks right now. Try again in a minute.' })
      if (e instanceof Anthropic.BadRequestError) return send(res, 400, { error: `The AI could not read the files: ${e.message}` })
      if (e instanceof Anthropic.APIConnectionError) return send(res, 502, { error: 'Cannot reach the Claude API from this PC (internet / proxy?).' })
      if (e instanceof Anthropic.APIError) return send(res, 502, { error: `Claude API error ${e.status}: ${e.message}` })
      return send(res, e.status || 500, { error: e.message || 'Request failed' })
    }
  }
}
