/* Bulk upload of sub-expense lines (user 03-Dec-26), like the Promotion form's Excel upload.
   The Excel = ONE plain sheet, typed by hand, no Lists sheet / dropdowns (user 05-Dec-26):
     Expense for, Expense type, Principal, Brand, Branch, Sub expense, Supplier, Amount, Pay %, Currency, Payment type,
     Payee name, Payee's bank, Payee's bank account, Description
   The GL account is filled automatically from the Sub expense. The same sub expense name is in PG and PDG and in
   several expense types, each with its own GL (Fuel: PG Admin 61010000001, PDG Admin 62010000001 ...), so each row
   says its Expense for + Expense type (empty = the form's). All rows must give the same pair (one request = one;
   the approvers depend on it); it is filled on the form if the form had none. Bill to is not needed.
   1. Download template  2. Upload the file or paste rows (with or without the title row)
   3. Every row is checked: ok / warning (added, note shown) / error (not added)
   4. "Add n rows" puts the good rows under the lines already on the form (an empty line 1 is replaced) */
import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ClipboardPaste, Download, FileSpreadsheet, XCircle } from 'lucide-react'
import { Modal, Segmented } from './ui'
import { readXlsx, writeXlsx, download } from '../lib/xlsx'
import { BANKS, BRANCHES, LISTS, brandOptions, emptyLine, expenseTypeOptions, fixedPrincipalOf, money, needsBankInfo,
  principalOptions, subExpenseOptions, needsPayInfo, isMyanmarMobile, cleanPhone } from '../data'

const COLS = [
  ['expenseFor', 'Expense for'], ['expenseType', 'Expense type'],   // typed by hand (05-Dec-26): the upload needs nothing chosen first
  ['principal', 'Principal'], ['brand', 'Brand'], ['branch', 'Branch'], ['subExpense', 'Sub expense'], ['supplier', 'Supplier'],
  ['amount', 'Amount'],
  ['payPct', 'Pay %'],   // 07-Dec-26: empty / 100 = Full, 1-99 = Part % of the invoice (Amount = what is paid now)
  ['currency', 'Currency'], ['paymentType', 'Payment type'], ['payeeName', 'Payee name'],
  ['bank', "Payee's bank"], ['bankAccount', "Payee's bank account"],
  ['payService', 'Pay service'], ['payPhone', 'Pay phone no'],   // Payment type "Pay" (mobile wallet, 07-Dec-26)
  ['description', 'Description'],
]
const SHEET = 'Sub expenses'
// values: case, spaces, dots and apostrophes ignored ("cash (with receipt)" = "Cash (With Receipt)"); "Cash" alone is NOT a match
const norm = (s) => String(s ?? '').replace(/[\s_\-.'’]+/g, '').toLowerCase()
// titles: "(optional)" etc. ignored too; "Payee bank" = "Payee's bank"
const normTitle = (s) => norm(String(s ?? '').replace(/\(.*?\)/g, ''))
const BY_TITLE = Object.fromEntries(COLS.map(([k, t]) => [normTitle(t), k]))
const MM = '၀၁၂၃၄၅၆၇၈၉'
const toNumber = (s) => {
  const t = String(s ?? '').replace(/[၀-၉]/g, (d) => MM.indexOf(d)).replace(/[,\s]/g, '').replace(/(mmk|ks|kyats?|usd|thb|\$)$/i, '')
  return t === '' || Number.isNaN(Number(t)) ? null : Number(t)
}
const findIn = (list, v) => list.find((x) => norm(x) === norm(v))
const filled = (l) => !!(l.subExpense || Number(l.amount) || (l.supplier || '').trim() || (l.description || '').trim())

/* rows of cells -> [{ row, cells: { key: text } }]; the title row is found by its titles, else the template order */
function toRecords(rows) {
  const titleAt = rows.findIndex((r) => (r || []).filter((c) => BY_TITLE[normTitle(c)]).length >= 3)
  const keys = titleAt >= 0 ? rows[titleAt].map((c) => BY_TITLE[normTitle(c)] || null) : COLS.map(([k]) => k)
  const out = []
  rows.forEach((r, i) => {
    if (i <= titleAt || !(r || []).some((c) => String(c ?? '').trim())) return
    const cells = {}
    keys.forEach((k, j) => { if (k) cells[k] = String(r[j] ?? '').trim() })
    out.push({ row: i + 1, cells })
  })
  return out
}

/* one record -> { status: ok | warn | bad, notes: [], line } */
function checkRecord(f, rec, currency) {
  const c = rec.cells, bad = [], warn = []
  const isMkt = f.kind === 'MARKETING'
  const line = { ...emptyLine(null, { branch: f.branch }) }
  // Principal / Brand: required on Marketing; Supporting optional but must be real when given
  const fixed = isMkt ? fixedPrincipalOf(f.expenseFor, f.expenseType) : null
  if (fixed) {
    line.principal = fixed.principal; line.brand = fixed.brand
    if ((c.principal && norm(c.principal) !== norm(fixed.principal)) || (c.brand && norm(c.brand) !== norm(fixed.brand))) warn.push(`Principal / brand is fixed: ${fixed.principal} / ${fixed.brand}`)
  } else {
    const p = findIn(principalOptions(f.expenseFor), c.principal)
    if (!c.principal) { if (isMkt || c.brand) bad.push('Principal is empty') }   // optional on Supporting (18-Dec-26)
    else if (!p) bad.push(`Principal “${c.principal}” is not in the ${f.expenseFor} list`)
    else {
      line.principal = p
      const brands = brandOptions(f.expenseFor, p)
      const b = c.brand ? findIn(brands, c.brand) : brands.length === 1 ? brands[0] : null
      if (b) line.brand = b
      else if (c.brand) bad.push(`Brand “${c.brand}” is not a brand of ${p}`)
      else if (isMkt) bad.push('Brand is empty')
    }
  }
  // Branch: code or name ("HO", "Yangon (Head Office)", "Yangon"); empty = the requester's branch
  if (c.branch) {
    const br = BRANCHES.find((x) => [x.value, x.label, normTitle(x.label)].some((v) => norm(v) === norm(c.branch)))
    if (br) line.branch = br.value; else bad.push(`Branch “${c.branch}” not found`)
  }
  // Sub expense -> GL account, automatically (Expense for + Expense type of the form)
  const subs = subExpenseOptions(f.expenseFor, f.expenseType)
  if (subs.length) {
    const s = subs.find((x) => norm(x.sub) === norm(c.subExpense))
    if (!c.subExpense) bad.push('Sub expense is empty')
    else if (!s) bad.push(`Sub expense “${c.subExpense}” is not in ${f.expenseType} (${f.expenseFor})`)
    else { line.subExpense = s.sub; line.glCode = s.glCode; line.glName = s.glName }
  }
  if (c.supplier) line.supplier = c.supplier.replace(/;/g, ','); else bad.push('Supplier is empty')
  const amt = toNumber(c.amount)
  if (amt == null) bad.push(c.amount ? `Amount “${c.amount}” is not a number` : 'Amount is empty')
  else if (amt <= 0) bad.push('Amount must be more than 0')
  else line.amount = String(amt)
  // Pay %: empty, "Full" or 100 = Full; 50 or 50% = Part 50%
  const pctIn = String(c.payPct ?? '').trim().replace(/%$/, '').trim()
  if (pctIn && norm(pctIn) !== 'full') {
    const n = toNumber(pctIn)
    const pct = n != null && n > 0 && n <= 1 ? Math.round(n * 10000) / 100 : n   // Excel keeps "50%" as 0.5
    if (pct == null || pct <= 0 || pct > 100) bad.push(`Pay % “${c.payPct}” must be more than 0 and up to 100`)
    else if (pct < 100) { line.payMode = 'part'; line.payPct = String(pct) }
  }
  // Currency: empty = the form's currency; all lines must use one currency
  const cur = c.currency ? LISTS.currency.find((x) => norm(x.value) === norm(c.currency) || norm(x.label) === norm(c.currency)) : null
  if (c.currency && !cur) bad.push(`Currency “${c.currency}” not found`)
  line.currency = cur?.value || currency
  if (line.currency !== currency) bad.push(`Currency ${line.currency}: the other lines are in ${currency}`)
  const pt = findIn(LISTS.paymentType, c.paymentType)
  if (!c.paymentType) bad.push('Payment type is empty'); else if (!pt) bad.push(`Payment type “${c.paymentType}” not found`); else line.paymentType = pt
  if (pt && needsBankInfo(f.kind, f.branch, pt)) {
    const bank = findIn(Object.keys(BANKS), c.bank)
    const acc = bank && (BANKS[bank].find((a) => norm(a) === norm(c.bankAccount)) || BANKS[bank].find((a) => c.bankAccount && norm(a).endsWith(norm(c.bankAccount))))
    if (!c.payeeName) bad.push('Payee name is empty'); else line.payeeName = c.payeeName
    if (!bank) bad.push(c.bank ? `Payee's bank “${c.bank}” not found` : "Payee's bank is empty"); else line.bank = bank
    if (bank && !acc) bad.push(c.bankAccount ? `Account “${c.bankAccount}” is not a ${bank} account` : "Payee's bank account is empty"); else if (acc) line.bankAccount = acc
  }
  if (pt && needsPayInfo(pt)) {   // mobile wallet: service + Myanmar mobile number + payee name
    const svc = findIn(LISTS.payService, c.payService) || LISTS.payServiceAlias[norm(c.payService)]   // "KPay" = KBZPay
    if (!c.payService) bad.push('Pay service is empty'); else if (!svc) bad.push(`Pay service “${c.payService}” not found`); else line.payService = svc
    if (!c.payPhone) bad.push('Pay phone no is empty'); else if (!isMyanmarMobile(c.payPhone)) bad.push(`“${c.payPhone}” is not a Myanmar mobile number`); else line.payPhone = cleanPhone(c.payPhone)
    if (!c.payeeName) bad.push('Payee name is empty'); else line.payeeName = c.payeeName
  }
  if (c.description) line.description = c.description; else bad.push('Description is empty')
  return { row: rec.row, status: bad.length ? 'bad' : warn.length ? 'warn' : 'ok', notes: bad.length ? bad : warn, line }
}

/* the template: ONE plain sheet with the title row only - no Lists sheet, no dropdowns, everything typed by hand (05-Dec-26) */
export function templateBlob() {
  return writeXlsx([{ name: SHEET, bold: true, rows: [COLS.map(([, t]) => t)], widths: [12, 26, 18, 18, 20, 22, 24, 13, 8, 10, 26, 20, 18, 30, 14, 16, 34] }])
}

/* Expense for + Expense type of one row: typed in the row, else the form's. One request = one of each (the GL and
   the approvers depend on them), so every row must give the same pair. -> { bu, type } or { error } */
function rowType(f, c, ctx) {
  const buIn = c.expenseFor || ctx.bu, typeIn = c.expenseType || ctx.type
  if (!buIn) return { error: 'Expense for is empty' }
  const bu = LISTS.expenseFor.find((x) => norm(x) === norm(buIn))
  if (!bu) return { error: `Expense for “${buIn}” must be ${LISTS.expenseFor.join(' or ')}` }
  if (!typeIn) return { error: 'Expense type is empty' }
  const type = expenseTypeOptions(f.kind, f.branch, bu).find((x) => norm(x) === norm(typeIn))
  if (!type) return { error: `Expense type “${typeIn}” is not a ${f.kind === 'MARKETING' ? 'Marketing' : 'Supporting'} type of ${bu}` }
  if (ctx.type && (bu !== ctx.bu || type !== ctx.type)) return { error: `${type} (${bu}): this request is ${ctx.type} (${ctx.bu}). Use a separate request.` }
  return { bu, type }
}

export default function BulkLines({ open, onClose, f, lines, onAdd }) {
  const [mode, setMode] = useState('file')
  const [paste, setPaste] = useState('')
  const [res, setRes] = useState(null)      // { items, ctx } | { error }
  const fileRef = useRef(null)
  const existing = lines.filter(filled)
  const currency = existing[0]?.currency || lines[0]?.currency || 'MMK'

  const template = () => download(templateBlob(), `Sub expenses - ${f.kind === 'MARKETING' ? 'Marketing' : 'Supporting'}.xlsx`)
  const check = (rows) => {
    const records = toRecords(rows)
    if (!records.length) { setRes({ error: 'No rows found. Use the template’s columns.' }); return }
    // the request's Expense for + type: the form's when chosen, else the first good row's
    const ctx = f.expenseFor && f.expenseType ? { bu: f.expenseFor, type: f.expenseType, fromForm: true } : {}
    const items = records.map((r) => {
      const t = rowType(f, r.cells, ctx)
      const x = checkRecord({ ...f, expenseFor: t.bu || '', expenseType: t.type || '' }, r, currency)
      if (t.error) { x.status = 'bad'; x.notes = [t.error] }   // the other checks need a valid Expense for + type
      else if (!ctx.type) { ctx.bu = t.bu; ctx.type = t.type }
      return x
    })
    setRes({ items, ctx })
  }
  const readFile = async (file) => {
    try {
      const book = await readXlsx(file)
      const name = Object.keys(book).find((n) => normTitle(n) === normTitle(SHEET)) || Object.keys(book)[0]
      check(book[name] || [])
    } catch (e) { setRes({ error: e.message }) }
  }
  const good = (res?.items || []).filter((x) => x.status !== 'bad')
  const close = () => { setRes(null); setPaste(''); onClose() }
  const add = () => {   // also fills Expense for + type on the form when it had none
    onAdd([...existing, ...good.map((x) => x.line)], res.ctx.fromForm || !res.ctx.type ? null : { expenseFor: res.ctx.bu, expenseType: res.ctx.type })
    close()
  }

  return (
    <Modal open={open} onClose={close} title="Bulk upload · Sub expenses"
      footer={<><button type="button" className="btn ghost" onClick={close}>Cancel</button>
        <button type="button" className="btn primary" disabled={!good.length} onClick={add}>Add {good.length || ''} row{good.length === 1 ? '' : 's'}</button></>}>
      {(
        <div className="bulk">
          <div className="bulk-top">
            <button type="button" className="btn soft sm" onClick={template}><Download size={15} />Download template</button>
            <Segmented size="sm" value={mode} onChange={(m) => { setMode(m); setRes(null) }}
              options={[{ value: 'file', label: 'Upload file' }, { value: 'paste', label: 'Paste' }]} />
          </div>
          {mode === 'file' ? (
            <div className="bulk-drop" onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const x = e.dataTransfer.files?.[0]; if (x) readFile(x) }}>
              <FileSpreadsheet size={22} /><span>Choose or drop the .xlsx file</span>
              <input ref={fileRef} type="file" hidden accept=".xlsx" onChange={(e) => { const x = e.target.files?.[0]; if (x) readFile(x); e.target.value = '' }} />
            </div>
          ) : (
            <>
              <textarea className="input mono bulk-paste" rows={6} value={paste} onChange={(e) => setPaste(e.target.value)}
                placeholder={COLS.map(([, t]) => t).join(' | ')} />
              <button type="button" className="btn soft sm" disabled={!paste.trim()}
                onClick={() => check(paste.split(/\r?\n/).map((l) => l.split('\t')))}><ClipboardPaste size={15} />Check rows</button>
            </>
          )}
          {res?.error && <div className="alert bad small">{res.error}</div>}
          {res?.items && (
            <>
              <div className="bulk-sum">
                <b>{res.items.length} row{res.items.length === 1 ? '' : 's'}</b> · {good.length} to add
                {res.items.length - good.length > 0 && <span className="bad-text"> · {res.items.length - good.length} with errors</span>}
                {res.ctx.type && <span className="muted"> · {res.ctx.bu} · {res.ctx.type}</span>}
                {existing.length > 0 && <span className="muted"> · after the {existing.length} line{existing.length === 1 ? '' : 's'} on the form</span>}
              </div>
              <ul className="bulk-rows">
                {res.items.map((x) => (
                  <li key={x.row} className={x.status}>
                    {x.status === 'ok' ? <CheckCircle2 size={15} /> : x.status === 'warn' ? <AlertTriangle size={15} /> : <XCircle size={15} />}
                    <span className="bulk-row-no">Row {x.row}</span>
                    <span className="grow">
                      <b>{x.line.subExpense || '—'}</b>
                      {x.line.glCode && <span className="muted mono"> · GL {x.line.glCode}</span>}
                      {(x.line.principal || x.line.brand) && <span className="muted"> · {[x.line.principal, x.line.brand].filter(Boolean).join(' / ')}</span>}
                      {x.line.payMode === 'part' && <span className="muted"> · Part {x.line.payPct}%</span>}
                      {x.notes.length > 0 && <small>{x.notes.join(' · ')}</small>}
                    </span>
                    {Number(x.line.amount) > 0 && <span className="mono">{money(x.line.amount, x.line.currency)}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
