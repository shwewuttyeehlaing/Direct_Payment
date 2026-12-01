/* Result of the AI invoice check (server/checkInvoice.mjs), for the requester (section 6) and the approver.
   Layout (user, 30-Nov-26):
     1. Amount    - invoices total (Edit) | form Amount | Matches / Different / Can't confirm  (one line)
     2. Invoices  - one row per invoice: no problem = one green line; with problems = the problems under it
                    (red "Must fix" blocks Submit · red "Check by hand" · yellow "Good to know")
     3. AI notes  - folded, open on click */
import { useState } from 'react'
import { AlertTriangle, Ban, Check, CheckCircle2, CircleHelp, Info, PenLine, Pencil, RotateCcw, Sparkles, XCircle } from 'lucide-react'
import { billToMatches, isPaidInvoice, descHasInvoiceNo, descInvoiceNosWithoutFile, fmtDate, fmtDateTime, invoiceDateCheck, namesMatch } from '../data'

const fmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })

const STATUS = {
  match: { icon: CheckCircle2, tone: 'good', label: 'Amount matches', short: 'Matches' },
  different: { icon: XCircle, tone: 'bad', label: 'Amount is different', short: 'Different' },
  unclear: { icon: CircleHelp, tone: 'warn', label: 'Amount could not be confirmed', short: "Can't confirm" },
  no_invoice: { icon: AlertTriangle, tone: 'warn', label: 'No invoice found', short: 'No invoice found' },
}

export function HumanCheckPill() {
  return <span className="pill warn"><PenLine size={12} />Needs human validation</span>
}

/* Invoice total vs Amount. The total can be corrected by hand (Edit, 27-Nov-26): result.sumEdited.
   `amount` = the Amount to compare with now (requester form: the live Amount box). */
export function compare(result, amount = result?.amount) {
  if (!result) return null
  const edited = result.sumEdited != null
  const sum = edited ? Number(result.sumEdited) : Number(result.sum || 0)
  const amt = Number(amount || 0)
  // a person typed the total, or the AI total was clean -> compare the numbers; otherwise keep the AI's "unclear" / "no invoice"
  const status = edited || result.status === 'match' || result.status === 'different'
    ? (Math.abs(sum - amt) < 0.5 ? 'match' : 'different') : result.status
  return { sum, amount: amt, difference: sum - amt, status, edited }
}

// small tag for the inbox and drafts
export function AmountTag({ check, amount }) {
  if (!check) return null
  const s = STATUS[compare(check, amount).status] || STATUS.unclear
  return <span className={`pill ${s.tone}`}>AI: {s.label.toLowerCase()}</span>
}

/* One row per invoice (plus rows for files that are not invoices / not read), each with its problems.
   Two levels (user, 01-Dec-26):
   fix   = MUST FIX, red, Submit is blocked: "Paid" mark, older than one month, Bill to is the other company
   check = WARNING, yellow, "Check by hand: ..." (can't read, no Bill to, other supplier, invoice no. vs Description)
   info  = WARNING, yellow (handwritten, no date, duplicate, not read ...) */
export function aiRows(result, expect = {}) {
  if (!result) return []
  const dates = invoiceDateCheck(result)
  const from = fmtDate(dates.from.toISOString())
  const cur = result.currency || 'MMK'
  const rows = (result.invoices || []).map((i) => {
    const r = {
      title: i.seller || 'Unknown supplier',
      sub: [i.invoice_no && `No. ${i.invoice_no}`, i.invoice_date, i.bill_to && `Bill to ${i.bill_to}`, `${i.file_name}${i.page ? ` · p.${i.page}` : ''}`].filter(Boolean).join(' · '),
      total: i.total_found ? (i.total_as_written || fmt(i.total)) : '?',
      fix: [], check: [], info: [],
    }
    if (isPaidInvoice(i)) r.fix.push(`Marked “${i.paid_mark_text || 'Paid'}”. Remove this file.`)
    // Bill to must be the company chosen on the form (wrong company = Must fix); the rest are warnings (user, 01-Dec-26)
    if (!i.duplicate_of) {
      if (!i.bill_to) r.check.push('No Bill to on the invoice')
      else if (!billToMatches(i.bill_to, expect.billTo)) {
        r.fix.push(`Bill to is “${i.bill_to}”, the form says “${expect.billTo || 'Pahtama Group Distribution or Premium Distribution'}”. Ask for a new invoice.`)
      }
      // the invoice number must be written in the Description (01-Dec-26); results from before have no invoice_no
      if (expect.description != null && i.invoice_no !== undefined) {
        if (!i.invoice_no) r.info.push('No invoice number on the invoice')
        else if (!descHasInvoiceNo(expect.description, i.invoice_no)) r.check.push(`Invoice no. ${i.invoice_no} is not in the Description`)
      }
      // several suppliers allowed per request (01-Dec-26): "Shop A; Shop B"
      const suppliers = String(expect.supplier || '').split(/\s*;\s*/).filter(Boolean)
      if (suppliers.length) {
        if (!i.seller) r.check.push('No supplier name on the invoice')
        else if (!suppliers.some((s) => namesMatch(i.seller, s))) r.check.push(`Supplier “${i.seller}” is not in Supplier name(s) on the form`)
      }
    }
    if (dates.old.includes(i)) r.fix.push(`Older than one month (must be on or after ${from}). Remove this file.`)
    if (i.unreadable_parts?.length) r.check.push(`Can't read: ${i.unreadable_parts.join(', ')}`)
    if (i.duplicate_of) r.info.push(`Same receipt as ${i.duplicate_of}. Counted once.`)
    else {
      if ((!i.total_found || !i.readable) && !i.unreadable_parts?.length) r.info.push('Total could not be read. Not counted.')
      if (i.handwritten) r.info.push('Handwritten')
      if (i.has_corrections) r.info.push('An amount is crossed out or corrected')
      if (i.currency === 'not_written') r.info.push(`No currency written (counted as ${cur})`)
      else if (i.currency && i.currency !== cur) r.info.push(`In ${i.currency}, the form is in ${cur}`)
      if (dates.noDate.includes(i)) r.info.push('No date found')
      if (dates.future.includes(i)) r.info.push('Dated after today')
    }
    return r
  })
  for (const d of result.supporting || []) rows.push({ title: d.file_name, sub: d.kind, total: '', fix: [], check: [], info: ['Not an invoice. Not counted.'] })
  // files the AI did not read: { name, why } (older results: just the name)
  for (const s of result.skipped || []) {
    const x = typeof s === 'string' ? { name: s, why: 'the AI reads PDF and image files only' } : s
    rows.push({ title: x.name, sub: '', total: '', fix: [], check: [], info: [`Not read (${x.why})`] })
  }
  // invoice numbers written in the Description with no uploaded invoice
  if (expect.description) {
    const nos = (result.invoices || []).filter((i) => !i.duplicate_of && i.invoice_no).map((i) => i.invoice_no)
    for (const n of descInvoiceNosWithoutFile(expect.description, nos)) {
      rows.push({ title: `Invoice no. ${n}`, sub: 'Written in the Description', total: '', fix: [], check: ['No uploaded invoice has this number'], info: [] })
    }
  }
  if (!result.invoices?.length) rows.unshift({ title: 'No invoice found', sub: '', total: '', fix: [], check: [], info: ['No invoice or receipt in the files'] })
  const rank = (r) => (r.fix.length ? 0 : r.check.length ? 1 : r.info.length ? 2 : 3)
  return rows.map((r, k) => ({ ...r, k })).sort((a, b) => rank(a) - rank(b) || a.k - b.k)   // problems first, OK last
}

// counts for the status line under Attachments
export function aiIssues(result, expect) {
  const rows = aiRows(result, expect)
  return { fix: rows.flatMap((r) => r.fix), check: rows.flatMap((r) => r.check), info: rows.flatMap((r) => r.info) }
}
// two levels (01-Dec-26): Must fix blocks Submit; everything else is a warning
export const issueSummary = (iss) => {
  const warn = iss.check.length + iss.info.length
  return [iss.fix.length && `${iss.fix.length} must fix`, warn && `${warn} warning${warn > 1 ? 's' : ''}`].filter(Boolean).join(' · ')
}

// why the amount "Can't confirm": e.g. "1 total not read"
function unclearWhy(result) {
  const notRead = result.invoices.filter((i) => !i.duplicate_of && (!i.total_found || !i.readable)).length
  if (notRead) return `${notRead} total${notRead > 1 ? 's' : ''} not read`
  const curs = new Set(result.invoices.filter((i) => !i.duplicate_of && i.currency !== 'not_written').map((i) => i.currency))
  if (curs.size > 1 || (curs.size === 1 && !curs.has(result.currency))) return 'Different currency'
  return ''
}

function InvoiceRow({ r }) {
  const ok = !r.fix.length && !r.check.length && !r.info.length
  if (ok) {
    return (
      <div className="ai-inv ok" title={r.sub}>
        <CheckCircle2 size={16} />
        <span className="ai-inv-name"><b>{r.title}</b> <span className="muted">{r.sub}</span></span>
        <span className="mono ai-inv-total">{r.total}</span>
      </div>
    )
  }
  const tone = r.fix.length ? 'bad' : 'warn'
  return (
    <div className={`ai-inv ${tone}`}>
      <div className="ai-inv-h">
        <span className="ai-inv-name"><b>{r.title}</b>{r.sub && <small className="muted">{r.sub}</small>}</span>
        {r.total && <span className="mono ai-inv-total">{r.total}</span>}
      </div>
      <ul className="ai-inv-issues">
        {r.fix.map((t, k) => <li key={`f${k}`} className="bad"><Ban size={14} /><span><b>Must fix:</b> {t}</span></li>)}
        {r.check.map((t, k) => <li key={`c${k}`} className="warn"><PenLine size={14} /><span><b>Check by hand:</b> {t}</span></li>)}
        {r.info.map((t, k) => <li key={`i${k}`} className="warn"><Info size={14} /><span>{t}</span></li>)}
      </ul>
    </div>
  )
}

/* onEditSum(value | null): when given, the invoices total has an Edit button (null = back to the AI total) */
/* expect = { billTo, supplier, description }: entries on the form, compared with each invoice */
export default function AiCheckResult({ result, amount, onEditSum, expect }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  if (!result) return null
  const c = compare(result, amount)
  const s = STATUS[c.status] || STATUS.unclear
  const rows = aiRows(result, expect)
  const counted = result.invoices.filter((i) => !i.duplicate_of && i.total_found && i.readable)
  const startEdit = () => { setDraft(String(c.sum)); setEditing(true) }
  const save = () => {
    const v = Number(String(draft).replace(/,/g, ''))
    if (!Number.isFinite(v) || v < 0) return
    onEditSum(Math.abs(v - Number(result.sum || 0)) < 0.005 && !result.sumEdited ? null : v)
    setEditing(false)
  }

  return (
    <div className="ai-check">
      {/* 1. amount: both numbers on one line, Edit next to the label */}
      <div className="ai-amount">
        <div className="ai-amt">
          <small className="muted ai-amt-label">Invoices total ({counted.length})
            {onEditSum && !editing && <button type="button" className="ai-amt-btn" onClick={startEdit} title="Edit" aria-label="Edit invoices total"><Pencil size={13} /></button>}
            {onEditSum && !editing && c.edited && <button type="button" className="ai-amt-btn" onClick={() => onEditSum(null)} title={`Back to the AI total ${fmt(result.sum)}`} aria-label="Back to the AI total"><RotateCcw size={13} /></button>}
          </small>
          {editing ? (
            <div className="ai-total-edit">
              <input className="input mono" autoFocus inputMode="decimal" value={draft}
                onChange={(e) => setDraft(e.target.value.replace(/[^0-9.,]/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false) }} />
              <button type="button" className="btn soft sm" onClick={save}><Check size={14} />Done</button>
            </div>
          ) : <b className="ai-amt-num mono">{fmt(c.sum)} <span className="muted">{result.currency}</span></b>}
          {c.edited && !editing && <small className="muted">Edited{result.sumEditedBy ? ` by ${result.sumEditedBy}` : ''} · AI read {fmt(result.sum)}</small>}
        </div>
        <div className="ai-amt">
          <small className="muted ai-amt-label">Form amount</small>
          <b className="ai-amt-num mono">{fmt(c.amount)} <span className="muted">{result.currency}</span></b>
        </div>
        <div className={`ai-amt-result ${s.tone}`}>
          <s.icon size={18} />
          <span><b>{s.short}</b>{c.status === 'different' && <span className="mono"> {c.difference > 0 ? '+' : ''}{fmt(c.difference)}</span>}
            {c.status === 'unclear' && unclearWhy(result) && <small className="ai-why">{unclearWhy(result)}</small>}</span>
        </div>
      </div>

      {/* 2. each invoice: green line when OK, its problems under it when not */}
      <div className="ai-invs">{rows.map((r) => <InvoiceRow key={r.k} r={r} />)}</div>

      {/* 3. the AI's own notes, folded */}
      {result.notes.length > 0 && (
        <details className="ai-notes-box">
          <summary>AI notes ({result.notes.length})</summary>
          <ul className="small muted ai-notes">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      )}

      <p className="muted small"><Sparkles size={12} /> {fmtDateTime(result.checkedAt)}{result.checkedBy ? ` · ${result.checkedBy}` : ''}</p>
    </div>
  )
}
