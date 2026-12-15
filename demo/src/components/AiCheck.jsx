/* Result of the AI invoice check (server/checkInvoice.mjs), for the requester (section 6) and the approver.
   Layout (user, 30-Nov-26):
     1. Amount    - invoices total (Edit) | form Amount | Matches / Different / Can't confirm  (one line)
     2. Invoices  - one row per invoice: no problem = one green line; with problems = the problems under it
                    (red "Must fix" blocks Submit · red "Check by hand" · yellow "Good to know")
     3. AI notes  - folded, open on click */
import { useState } from 'react'
import { AlertTriangle, Ban, Check, CheckCircle2, CircleHelp, Info, PenLine, Pencil, RotateCcw, Sparkles, XCircle } from 'lucide-react'
import { billToMatches, isPaidInvoice, isLaterPayment, duplicateInvoices, invoiceKey, payOf, sameInvoice, compare, fmtDate, fmtDateTime, invoiceDateCheck, namesMatch } from '../data'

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

// invoice total vs Amount: in data.js (the Submit checklist uses it too, 03-Dec-26)
export { compare }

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
  const dates = invoiceDateCheck(result, undefined, expect.paidBefore || [])
  const dupHere = duplicateInvoices(result)   // the same invoice twice in this request = Must fix (08-Dec-26)
  const from = fmtDate(dates.from.toISOString())
  const cur = result.currency || 'MMK'
  const rows = (result.invoices || []).map((i) => {
    const r = {
      title: i.seller || 'Unknown supplier',
      sub: [i.invoice_no && `No. ${i.invoice_no}`, i.what_for, i.invoice_date, i.bill_to && `Bill to ${i.bill_to}`, `${i.file_name}${i.page ? ` · p.${i.page}` : ''}`].filter(Boolean).join(' · '),
      total: i.total_found ? (i.total_as_written || fmt(i.total)) : '?',
      fix: [], check: [], info: [],
      ...(!i.duplicate_of && { key: invoiceKey(i), pay: payOf(result, i), payRaw: result.pay?.[invoiceKey(i)] || {} }),
    }
    // the same invoice in other requests (part payments 20% + 30% + 50% ..., 02-Dec-26); over 100% = warning
    if (!i.duplicate_of && expect.paidBefore?.length) {
      const other = expect.paidBefore.filter((x) => sameInvoice(i, x))
      if (other.length) {
        const word = { IN_APPROVAL: 'in approval', PAID: 'paid' }
        r.info.push(`Also in ${other.map((x) => `${x.formId} (${x.pct}%, ${word[x.status] || x.status.toLowerCase()})`).join(', ')}`)
        const before = other.reduce((s, x) => s + x.pct, 0)
        // not more than what is left (user 07-Dec-26: paid 60% before -> 40% or less now) = Must fix
        const left = Math.max(0, Math.round((100 - before) * 100) / 100)
        if (left <= 0.5) r.fix.push(`Already paid in full in ${other.map((x) => x.formId).join(', ')}. A duplicate invoice is not allowed. Remove this file.`)
        else if (before + r.pay.pct > 100.5) r.fix.push(`Only ${left}% of this invoice is left (${before}% in other requests). Pay ${left}% or less.`)
        // for the Pay box (07-Dec-26): payment number, what was paid before and what is left
        r.before = { count: other.length, pct: Math.round(before * 100) / 100, amount: other.reduce((s, x) => s + (x.paying || 0), 0) }
      }
    }
    // a later payment of the same invoice (07-Dec-26): its "Paid" stamp is from the earlier payment -> note, not Must fix
    if (isPaidInvoice(i)) {
      if (isLaterPayment(i, expect.paidBefore || [])) r.info.push(`Marked “${i.paid_mark_text || 'Paid'}” (from the earlier payment)`)
      else r.fix.push(`Marked “${i.paid_mark_text || 'Paid'}”. Remove this file.`)
    }
    // Bill to must be the company chosen on the form (wrong company = Must fix); the rest are warnings (user, 01-Dec-26)
    if (!i.duplicate_of) {
      if (!i.bill_to) r.check.push('No Bill to on the invoice')
      else if (!billToMatches(i.bill_to, expect.billTo)) {
        r.fix.push(`Bill to is “${i.bill_to}”, the form says “${expect.billTo || 'Pahtama Group Distribution or Premium Distribution'}”. Ask for a new invoice.`)
      }
      // (02-Dec-26) the Description is no longer compared with the invoice numbers
      // several suppliers allowed per request (01-Dec-26): "Shop A; Shop B"
      const suppliers = String(expect.supplier || '').split(/\s*;\s*/).filter(Boolean)
      if (suppliers.length) {
        if (!i.seller) r.check.push('No supplier name on the invoice')
        else if (!suppliers.some((s) => namesMatch(i.seller, s))) r.check.push(`Supplier “${i.seller}” is not in Supplier name(s) on the form`)
      }
    }
    if (dates.old.includes(i)) r.fix.push(`Older than one month (must be on or after ${from}). Remove this file.`)
    if (dates.oldLater.includes(i)) r.info.push('Older than one month (allowed: a later payment of this invoice)')
    if (i.unreadable_parts?.length) r.check.push(`Can't read: ${i.unreadable_parts.join(', ')}`)
    if (i.duplicate_of) r.fix.push(`Same receipt as ${i.duplicate_of}. Remove one of them.`)
    else if (dupHere.includes(i)) r.fix.push(`Invoice ${i.invoice_no} is attached twice. Remove one of them.`)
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
  if (!result.invoices?.length) rows.unshift({ title: 'No invoice found', sub: '', total: '', fix: [], check: [], info: ['No invoice or receipt in the files'] })
  const rank = (r) => (r.fix.length ? 0 : r.check.length ? 1 : r.info.length ? 2 : 3)
  return rows.map((r, k) => ({ ...r, k })).sort((a, b) => rank(a) - rank(b) || a.k - b.k)   // problems first, OK last
}

/* Sub-expense lines vs invoices (Supporting, user 02-Dec-26: for now ONE invoice per line).
   expect.lines = [{ subExpense, amount, currency }]. Warnings only:
   - the number of invoices is not the number of lines
   - a line has no invoice with the same amount (each invoice is paired with one line only) */
export function lineRows(result, expect = {}) {
  const lines = expect.lines || []
  if (!result || !lines.length || !result.invoices?.length) return []
  const invs = result.invoices.filter((i) => !i.duplicate_of)
  // compared with what is paid NOW for each invoice (a Part payment = invoice total x %)
  const free = invs.map((i) => ({ i, p: payOf(result, i) }))
  const take = (ok) => { const k = free.findIndex(ok); return k >= 0 ? free.splice(k, 1)[0] : null }
  // 1) the line the AI matched by what was bought (08-Dec-26), 2) the same amount
  const hits = lines.map((l) => take((x) => x.i.line_id && x.i.line_id === l.id))
  lines.forEach((l, n) => { if (!hits[n]) hits[n] = take((x) => x.p.paying != null && Math.abs(x.p.paying - Number(l.amount)) < 0.5) })
  const rows = lines.map((l, n) => {
    const hit = hits[n]
    const inv = hit?.i
    const off = inv && hit.p.paying != null && Math.abs(hit.p.paying - Number(l.amount)) >= 0.5
    return {
      title: `Line ${n + 1} · ${l.subExpense || 'Sub expense'}`,
      sub: inv ? `Invoice: ${[inv.seller, inv.invoice_no && `No. ${inv.invoice_no}`, hit.p.part && `${hit.p.pct}%`].filter(Boolean).join(' · ')}` : '',
      total: fmt(l.amount),
      fix: [], info: [],
      check: !inv ? [`No invoice of ${fmt(l.amount)} ${l.currency || ''}`.trim()] : off ? [`The invoice pays ${fmt(hit.p.paying)}, this line is ${fmt(l.amount)}`] : [],
    }
  })
  if (invs.length !== lines.length) {
    rows.unshift({ title: `${lines.length} line${lines.length > 1 ? 's' : ''}, ${invs.length} invoice${invs.length > 1 ? 's' : ''}`, sub: '', total: '', fix: [], info: [],
      check: ['One invoice for each sub-expense line'] })
  }
  return rows.map((r, k) => ({ ...r, k }))
}

// counts for the status line under Attachments
export function aiIssues(result, expect) {
  const rows = [...lineRows(result, expect), ...aiRows(result, expect)]
  // invoices total different from the Amount = Must fix (03-Dec-26)
  if (result && expect?.amount != null && compare(result, expect.amount)?.status === 'different') {
    rows.unshift({ fix: ['Invoices total is different from the Amount'], check: [], info: [] })
  }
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

/* Pay: Full (default) or Part % of this invoice (02-Dec-26). Requester: buttons; approver: read only.
   When the AI could not read the total, the requester types it here. */
/* Payment history of this invoice (07-Dec-26): "Payment 2 · Paid before 50% (22,500) · Left after this 0% (0)".
   Shown when the invoice was paid in other requests, or when this request pays only a part. */
function PayHistory({ r }) {
  const p = r.pay, b = r.before || { count: 0, pct: 0, amount: 0 }
  if (!b.count && !p.part) return null
  const leftPct = Math.max(0, Math.round((100 - b.pct - p.pct) * 100) / 100)
  const leftAmt = p.total == null ? null : Math.max(0, Math.round(p.total * leftPct) / 100)
  const nth = b.count + 1
  return (
    <div className="pay-history">
      <span className="pill neutral">{nth === 1 ? '1st payment' : `Payment ${nth}`}</span>
      {b.count > 0 && <span>Paid before <b>{b.pct}%</b>{p.total != null && <> ({fmt(b.amount)})</>}</span>}
      <span>Left after this <b>{leftPct}%</b>{leftAmt != null && <> ({fmt(leftAmt)})</>}</span>
    </div>
  )
}

function PayBox({ r, onSetPay }) {
  const p = r.pay
  if (!p) return null
  if (!onSetPay) {
    if (!p.part && !p.typedTotal && !r.before) return null
    return (
      <>
        <div className="ai-pay ro">
          <span className="pill neutral">{p.part ? `Part ${p.pct}%` : 'Full'}</span>
          <span className="muted">{p.typedTotal ? `Total typed by hand ${fmt(p.total)} · ` : ''}Paying now</span>
          <b className="mono">{p.paying == null ? '?' : fmt(p.paying)}</b>
        </div>
        <PayHistory r={r} />
      </>
    )
  }
  const set = (patch) => onSetPay(r.key, patch)
  const restPct = r.before ? Math.round((100 - r.before.pct) * 100) / 100 : null   // what is still unpaid
  return (
    <>
      <div className="ai-pay">
        <span className="muted">Pay</span>
        <div className="pay-seg" role="group" aria-label="Pay">
          <button type="button" className={!p.part ? 'on' : ''} onClick={() => set({ mode: 'full' })}>Full</button>
          <button type="button" className={p.part ? 'on' : ''} onClick={() => set({ mode: 'part' })}>Part</button>
        </div>
        {p.part && (
          <label className="pay-pct"><input className="input mono" inputMode="decimal" value={r.payRaw.pct ?? ''} placeholder="0" aria-label="Percent"
            onChange={(e) => set({ pct: e.target.value.replace(/[^0-9.]/g, '') })} />%</label>
        )}
        {/* paid before in other requests: one click pays exactly what is left */}
        {restPct != null && restPct > 0 && restPct < 100 && !(p.part && Math.abs(p.pct - restPct) < 0.01) && (
          <button type="button" className="btn soft sm" onClick={() => set({ mode: 'part', pct: String(restPct) })}>Pay the rest ({restPct}%)</button>
        )}
        <span className="grow" />
        <span className="muted">Paying now</span><b className="mono">{p.paying == null ? '?' : fmt(p.paying)}</b>
      </div>
      <PayHistory r={r} />
    </>
  )
}

function InvoiceRow({ r, onSetPay }) {
  const ok = !r.fix.length && !r.check.length && !r.info.length
  if (ok) {
    const box = <PayBox r={r} onSetPay={onSetPay} />
    return (
      <div className={`ai-inv ok ${r.pay && (onSetPay || r.pay.part || r.pay.typedTotal) ? 'with-pay' : ''}`} title={r.sub}>
        <div className="ai-inv-line">
          <CheckCircle2 size={16} />
          <span className="ai-inv-name"><b>{r.title}</b> <span className="muted">{r.sub}</span></span>
          <span className="mono ai-inv-total">{r.total}</span>
        </div>
        {box}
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
      <PayBox r={r} onSetPay={onSetPay} />
    </div>
  )
}

/* onEditSum(value | null): when given, the invoices total has an Edit button (null = back to the AI total) */
/* expect = { billTo, supplier, description, lines }: entries on the form, compared with each invoice */
/* onSetPay(key, patch): when given, each invoice has Pay = Full / Part % (requester); otherwise read only */
/* onUseAmount(value): when given, "Different" has a button that sets the form amount to the invoices total / paying now */
/* invoiceAmount: the form's invoice amount when something is paid in part (15-Dec-26); shown under the Form amount */
export default function AiCheckResult({ result, amount, invoiceAmount, onEditSum, onSetPay, onUseAmount, expect }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  if (!result) return null
  const c = compare(result, amount)
  const partForm = Number(invoiceAmount) > 0 && Math.abs(Number(invoiceAmount) - c.amount) >= 0.5
  const s = STATUS[c.status] || STATUS.unclear
  const rows = aiRows(result, expect)
  const lRows = lineRows(result, expect)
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
          <small className="muted ai-amt-label">{c.payMode ? 'Paying now' : 'Invoices total'} ({c.payMode ? result.invoices.filter((i) => !i.duplicate_of).length : counted.length})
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
          <small className="muted ai-amt-label">{partForm ? 'Form amount · pay now' : 'Form amount'}</small>
          <b className="ai-amt-num mono">{fmt(c.amount)} <span className="muted">{result.currency}</span></b>
          {partForm && <small className="muted">Invoice amount {fmt(invoiceAmount)}</small>}
        </div>
        <div className={`ai-amt-result ${s.tone}`}>
          <s.icon size={18} />
          <span><b>{s.short}</b>{c.status === 'different' && <span className="mono"> {c.difference > 0 ? '+' : ''}{fmt(c.difference)}</span>}
            {c.status === 'different' && <small className="ai-why">Must fix</small>}
            {/* one click: make the form amount what is paid now (07-Dec-26, e.g. after choosing Part 50%) */}
            {c.status === 'different' && onUseAmount && c.sum > 0 && (
              <button type="button" className="btn soft sm use-amt" onClick={() => onUseAmount(c.sum)}>Use {fmt(c.sum)}</button>
            )}
            {c.status === 'unclear' && (c.handwritten || unclearWhy(result)) && <small className="ai-why">
              {c.handwritten ? `Handwritten · off by ${fmt(Math.abs(c.difference))} · approver checks` : unclearWhy(result)}</small>}</span>
        </div>
      </div>

      {/* 2a. sub-expense lines (Supporting): one invoice per line, same amount */}
      {lRows.length > 0 && (
        <>
          <div className="ai-sub-title">Sub-expense lines</div>
          <div className="ai-invs">{lRows.map((r) => <InvoiceRow key={`l${r.k}`} r={r} />)}</div>
          <div className="ai-sub-title">Invoices</div>
        </>
      )}

      {/* 2. each invoice: green line when OK, its problems under it when not */}
      <div className="ai-invs">{rows.map((r) => <InvoiceRow key={r.k} r={r} onSetPay={onSetPay} />)}</div>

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
