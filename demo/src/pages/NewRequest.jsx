import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Receipt, Megaphone, Truck, Send, Paperclip, X, CheckCircle2, CircleDashed, Sparkles, Replace, Building2, Save, Pencil, RotateCcw, Plus, FileSpreadsheet } from 'lucide-react'
import BulkLines from '../components/BulkLines'
import { useDemo } from '../App'
import { ChainTimeline, Field, Modal, SearchSelect, Segmented, Spinner, useToast } from '../components/ui'
import AiCheckResult, { aiIssues, compare, issueSummary } from '../components/AiCheck'
import DraftsCard from '../components/DraftsCard'
import { useDbRoute } from '../lib/useDbRoute'
import { dbPayload, dbSaveDraft, dbSubmit, dbEdit } from '../lib/dbSave'
import useStickySide from '../components/useStickySide'
import AiProgress, { AiProgressText } from '../components/AiProgress'
import { BRANCHES, KINDS, LISTS, amountInWords, branchName, routeFor, expenseForOptions, expenseTypeOptions, kindsFor, money, needsBankInfo,
  principalOptions, brandOptions, fixedPrincipalOf, BANKS, BANKS_ARE_SAMPLE, requestChecks, newDraftId,
  subExpenseOptions, glOf, glNameOf, SUB_EXPENSES_ARE_SAMPLE, invoiceDateCheck, BILL_TO, paidMarks,
  usesLines, emptyLine, linesOf, linesSummary, lineMissing, linesForSave, invoicePaymentsIn, canStep,
  supplierGlOf, SUPPLIER_GL_IS_SAMPLE, supplierTypeOf, SUPPLIER_TYPES_ARE_SAMPLE, billToOf,
  needsPayInfo, isMyanmarMobile, cleanPhone, vouchersRequired, withFormPay, linePairs, payOf, pctOk, sameInvoice,
  laterPaymentsIn, laterDetailsMismatch, laterPaymentForm, invoiceLeft, invoiceKey, linesForAi, copyRequestForm, copyKeepsFiles,
  withPayNow, invoiceAmountOf, formInvoiceAmount, hasPart, editChanges } from '../data'

const aiKeyOf = (currency, files) => `${currency}|${files.map((a) => `${a.name}:${a.size}`).join(',')}`

const KIND_ICONS ={ SUPPORTING: Receipt, MARKETING: Megaphone, SUPPLIER: Truck }

function Section({ n, title, hint, children, aside, id }) {
  return (
    <section className="card section" id={id}>
      <div className="section-head">
        <span className="section-n">{n}</span>
        <div className="grow"><h2>{title}</h2>{hint && <p className="muted small">{hint}</p>}</div>
        {aside}
      </div>
      {children}
    </section>
  )
}

/* Myanmar keyboard digits (၀-၉), Shan digits and full-width digits -> 0-9 (07-Dec-26: the % box looked dead
   with a Myanmar keyboard, because only 0-9 were kept) */
const asciiDigits = (s) => String(s ?? '')
  .replace(/[\u1040-\u1049]/g, (d) => String(d.charCodeAt(0) - 0x1040))
  .replace(/[\u1090-\u1099]/g, (d) => String(d.charCodeAt(0) - 0x1090))
  .replace(/[\uFF10-\uFF19]/g, (d) => String(d.charCodeAt(0) - 0xFF10))
// Amount typing: keep digits and one dot (max 2 decimals); show with thousands separators
const cleanAmountInput = (s) => {
  const [int = '', ...rest] = asciiDigits(s).replace(/[^\d.]/g, '').split('.')
  const dec = rest.join('').slice(0, 2)
  return rest.length ? `${int}.${dec}` : int
}
const formatAmountInput = (v) => {
  if (!v) return ''
  const [int, dec] = String(v).split('.')
  const withCommas = (int || '0').replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return dec !== undefined ? `${withCommas}.${dec}` : withCommas
}

const empty = (user) => ({
  kind: null, branch: user.branch,
  expenseFor: '', expenseType: '', subExpense: '', glCode: '', glName: '', glEdited: false, paymentFor: '', supplier: '',
  billTo: '', supplierName: '',                       // what the invoices must show (AI checks them, 30-Nov-26)
  principal: '', brand: '', budgetSource: '',
  description: '', currency: 'MMK', amount: '', payMode: 'full', payPct: '', paymentType: '', payeeName: '', bank: '', bankAccount: '',
  requesterName: user.name, requesterPosition: user.position, department: user.department,
  ccEmails: '', attachments: [],
  lines: [],                                          // Supporting: sub-expense lines (02-Dec-26)
})
// a draft or old form opened into the form: Supporting gets its lines (old single fields -> line 1)
const withLines = (form) => {
  if (!usesLines(form.kind)) return form
  const lines = linesOf(form).length ? linesOf(form) : [emptyLine(null, { branch: form.branch })]
  return { ...form, lines, ...linesSummary(lines) }
}

export default function NewRequest() {
  const { user, requests, submit, patchRequest, drafts, saveDraft, deleteDraft, canCancel, editRequest } = useDemo()
  const toast = useToast()
  const nav = useNavigate()
  const sideRef = useStickySide()
  const fileRef = useRef(null)     // Vouchers box
  const otherRef = useRef(null)    // Other documents box
  const [f, setF] = useState(() => empty(user))
  const set = (p) => setF((x) => ({ ...x, ...p }))
  const setPay = (p) => setF((x) => withPayNow({ ...x, ...p }))      // Amount / Full or part (Part: Amount = invoice x %)

  const isMkt = f.kind === 'MARKETING'
  const isSup = f.kind === 'SUPPLIER'
  const isBranch = f.branch !== 'HO'
  const localRt = useMemo(() => (f.kind ? routeFor(f) : { steps: [], problems: [] }),
    [f.kind, f.branch, f.expenseFor, f.expenseType, f.amount, f.currency, f.department, f.principal, f.brand, f.supplier,
      (f.lines || []).map((l) => `${l.principal}|${l.brand}`).join(';'), f.budgetSource])   // Marketing: each line's principal + brand
  const rt = useDbRoute(f, localRt)   // from the database when the server has one (14-Dec-26)
  const route = rt.steps
  // Bill to always follows the business unit, whatever set it (the box, the bulk upload, an old draft)
  const buNow = isSup ? f.paymentFor : f.expenseFor
  useEffect(() => { const b = billToOf(buNow); if (b !== (f.billTo || '')) set({ billTo: b }) }, [buNow, f.billTo]) // eslint-disable-line react-hooks/exhaustive-deps
  const words = amountInWords(f.amount, f.currency)


  /* Changing the form type clears the form (user, 26-Nov-26). Kept: the requester's own details and branch.
     If something is already filled in, ask first so a mis-click does not lose work. */
  const KEEP = ['kind', 'branch', 'requesterName', 'requesterPosition', 'department']
  const lineFilled = (l) => !!(l.subExpense || l.amount || l.supplier || l.description || l.payeeName)
  const isFilled = () => {
    const e = empty(user)
    const DERIVED = ['lines', 'amount', 'currency', 'subExpense', 'supplierName', 'paymentType', 'glCode', 'glName']
    if ((f.lines || []).some(lineFilled)) return true
    return Object.keys(e).some((k) => !KEEP.includes(k) && !(usesLines(f.kind) && DERIVED.includes(k)) && JSON.stringify(f[k]) !== JSON.stringify(e[k]))
  }
  // Supporting: the lines are the source; amount, currency, suppliers, payment type follow from them
  const setLines = (lines) => set({ lines, ...linesSummary(lines) })
  const mapLines = (fn) => (usesLines(f.kind) ? (() => { const lines = (f.lines || []).map(fn); return { lines, ...linesSummary(lines) } })() : {})
  const noSub = { subExpense: '', glCode: '', glName: '', glEdited: false }
  const clearLineSubs = () => mapLines((l) => ({ ...l, ...noSub }))
  const [pendingKind, setPendingKind] = useState(null)
  const [glEditing, setGlEditing] = useState(false)   // GL account box in "type a number" mode
  const [bulkOpen, setBulkOpen] = useState(false)     // Bulk upload of sub-expense lines (03-Dec-26)
  const applyKind = (kind) => {
    setF((x) => withLines({ ...empty(user), kind, branch: x.branch, requesterName: x.requesterName, requesterPosition: x.requesterPosition, department: x.department }))
    setAi({ busy: false, error: null, result: null, key: null })
    setPendingKind(null)
  }
  const pickKind = (kind) => {
    if (kind === f.kind) return
    if (f.kind && isFilled()) setPendingKind(kind)
    else applyKind(kind)
  }

  // keep the real File until Submit; then it is saved on the demo server so approvers can open and check it
  // two groups (07-Dec-26): 'voucher' = invoice / receipt (the AI reads it), 'other' = supporting document (kept, not read)
  const addFiles = (list, group = 'voucher') => set({ attachments: [...f.attachments, ...Array.from(list).map((x) => ({ name: x.name, size: x.size, type: x.type, file: x, group }))] })
  // drop several files on a box at once (07-Dec-26)
  const [dropOn, setDropOn] = useState(null)
  const dropProps = (group) => ({
    onDragOver: (e) => { e.preventDefault(); if (dropOn !== group) setDropOn(group) },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropOn(null) },
    onDrop: (e) => { e.preventDefault(); setDropOn(null); if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files, group) },
  })
  const vouchers = f.attachments.filter((a) => a.group !== 'other')
  const others = f.attachments.filter((a) => a.group === 'other')

  const toBase64 = (file) => new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1])   // drop "data:...;base64,"
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })

  const filesPayload = (list = f.attachments) => Promise.all(list.map(async (a) => ({ name: a.name, type: a.type || 'application/octet-stream', group: a.group || 'voucher', data: await toBase64(a.file) })))
  const tooBig = () => f.attachments.reduce((s, a) => s + (a.size || 0), 0) > 30 * 1024 * 1024

  /* Requester AI check (optional, information only): files go to a DRAFT folder, AI compares invoice total(s) with Amount.
     Whatever the result, Submit stays allowed. The result is attached to the request so approvers see it. */
  // the AI reads the files once; the Amount is compared live (27-Nov-26), so only currency + files make a result old
  const aiKey = aiKeyOf(f.currency, vouchers)                    // only the vouchers are read by the AI (07-Dec-26)
  const [ai, setAi] = useState({ busy: false, error: null, result: null, key: null })
  const aiStale = ai.result && ai.key !== aiKey
  const canAi = vouchers.length > 0   // no Amount needed (07-Dec-26): a later payment starts by uploading the invoice
  // Full / Part % comes from the form (next to the Amount, 07-Dec-26)
  const aiShown = ai.result ? withFormPay(f, ai.result) : null
  const aiNow = ai.result && !aiStale ? aiShown : null
  const paidBeforeAll = invoicePaymentsIn(requests, f.editOf)               // the same invoices in other requests (part payments)
  /* Next to Full / Part % (07-Dec-26): the invoice amount the AI read, and what other requests paid of it.
     { total, beforePct, beforeForms } per line (Supporting, Marketing) or for the form (Supplier, one invoice).
     Choosing Full / Part % sets the Amount = total x % by itself. */
  const payInfoOf = (i) => {
    const before = paidBeforeAll.filter((x) => sameInvoice(i, x))
    return { total: payOf(aiNow, i).total, beforePct: Math.round(before.reduce((a, x) => a + x.pct, 0) * 100) / 100, beforeForms: before.map((x) => x.formId) }
  }
  /* Later payment of an invoice (07-Dec-26): the AI found an invoice paid before in another request.
     Not copied yet (or details differ) -> a banner under Vouchers: "Copy its details". */
  const laterFound = aiNow ? laterPaymentsIn(aiNow, paidBeforeAll) : []
  const laterBad = aiNow ? laterDetailsMismatch(f, aiNow, paidBeforeAll) : []
  // the line (Supporting / Marketing) or form (Supplier) that pays invoice i now
  const payerOf = (x, i) => {
    if (!usesLines(x.kind)) return x
    const ls = linesOf(x)
    return ls[linePairs(x, aiNow).findIndex((p) => p && invoiceKey(p) === invoiceKey(i))] || null
  }
  const copyLater = ({ i, first }) => {
    setF((x) => {
      const next = withMine(laterPaymentForm(first.request, first.inv, paidBeforeAll), mineOf(payerOf(x, i) || linesOf(x)[0]), x.branch)
      const keep = { attachments: x.attachments, ccEmails: x.ccEmails }
      return next.lines ? withLines({ ...x, ...next, ...keep }) : { ...x, ...next, ...keep }
    })
    toast(`Details copied from ${first.request.formId}`)
  }
  /* The form has OTHER invoices too (07-Dec-26): one form has one expense type, so the later payment cannot stay here.
     "Move to a new request": this form keeps the other invoices (saved as a draft), the invoice's line and file leave it,
     and a new later-payment form opens (like "Pay the rest"), keeping the % and payment type the requester chose. */
  const othersThan = (i) => (aiNow?.invoices || []).filter((x) => !x.duplicate_of && invoiceKey(x) !== invoiceKey(i))
  const [moving, setMoving] = useState(false)
  const moveLater = async ({ i, first }) => {
    if (tooBig()) { toast('Attachments are over 30 MB in total. Please compress the PDFs.', 'bad'); return }
    const file = attachedOf(i.file_name)
    const shared = othersThan(i).some((x) => attachedOf(x.file_name) === file)   // one PDF with other invoices: the file stays
    const payer = payerOf(f, i)
    let rest = f
    if (usesLines(f.kind)) {
      const lines = linesOf(f).filter((l) => l !== payer)
      rest = { ...f, lines: lines.length ? lines : [emptyLine()], ...linesSummary(lines) }
    } else {
      const p = payOf(aiNow, i).paying
      const left = p != null && f.amount ? Math.round((Number(f.amount) - p) * 100) / 100 : null
      if (left != null) rest = { ...f, amount: left > 0 ? String(left) : '' }
    }
    if (!shared) rest = { ...rest, attachments: rest.attachments.filter((a) => a.group === 'other' || a.name !== file) }
    setMoving(true)
    try {
      const id = draftId || newDraftId()
      const res = await fetch(`/api/files/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: await filesPayload(rest.attachments) }) })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`)
      saveDraft({ draftId: id, form: { ...rest, attachments: rest.attachments.map(({ name, size, type, group }) => ({ name, size, type, group: group || 'voucher' })) }, aiCheck: null })
      toast(shared ? `Draft ${id} saved. ${file} has other invoices too: remove ${i.invoice_no} from it` : `Draft ${id} saved without ${i.invoice_no}`, shared ? 'bad' : undefined)
      nav(`/new?later=${encodeURIComponent(first.request.formId)}&inv=${encodeURIComponent(invoiceKey(first.inv))}`,
        { state: { mine: mineOf(payer), pct: payer?.payMode === 'part' && pctOk(payer.payPct) ? Number(payer.payPct) : null } })
    } catch (e) {
      toast(`Not moved: ${e.message}`, 'bad')
    }
    setMoving(false)
  }
  const locked = !!f.laterOf     // copied from the earlier request: these fields cannot change (payment type can)
  const lineInfo = aiNow && usesLines(f.kind) ? linePairs(f, aiNow).map((i) => (i ? payInfoOf(i) : null)) : []
  const supInfo = (() => {
    const invs = (aiNow?.invoices || []).filter((i) => !i.duplicate_of)
    if (usesLines(f.kind) || !invs.length) return null
    if (invs.length === 1) return payInfoOf(invs[0])
    const ts = invs.map((i) => payOf(aiNow, i).total)                // several invoices: their total only
    return ts.every((t) => t != null) ? { total: ts.reduce((a, b) => a + b, 0), beforePct: 0, beforeForms: [] } : null
  })()

  // what must be filled (mirrors the * on the live forms) + no invoice marked "Paid" (27-Nov-26)
  const checks = requestChecks(f, aiNow, invoicePaymentsIn(requests, f.editOf))   // + "not more than the % left" (07-Dec-26)
  // Submit waits until the AI has read the current files (if the AI check fails, Submit is allowed)
  // Submit stays faded until the AI check of the CURRENT files is finished (user 30-Nov-26);
  // if that check failed (e.g. no internet), Submit is allowed
  const aiFailedNow = !!ai.error && ai.errKey === aiKey
  const aiPending = vouchers.length > 0 && (ai.busy || (canAi && !aiNow && !aiFailedNow))
  const ready = checks.every((c) => c.ok) && !aiPending
  const attachedOf = (label) => String(label || '').split(' › ')[0]   // 'a.zip › b.pdf' -> the attached file 'a.zip'
  // later payment of an invoice (07-Dec-26): its old date and "Paid" stamp do not block
  const paidFiles = new Set(paidMarks(aiNow, paidBeforeAll).map((p) => attachedOf(p.file_name)))
  const dates = invoiceDateCheck(aiNow, undefined, paidBeforeAll)                         // invoice date must be within one month (29-Nov-26)
  const oldFiles = new Set(dates.old.map((i) => attachedOf(i.file_name)))
  const cantRead = aiNow?.cantRead || []                          // parts the AI could not read: warn only (30-Nov-26)
  const cantReadFiles = new Set(cantRead.map((x) => attachedOf(x.file_name)))
  // one status line under Attachments; the details are in section 6 (30-Nov-26)
  const expect = { billTo: f.billTo, supplier: isSup ? f.supplier : f.supplierName, description: f.description,   // each invoice is compared with these
    amount: Number(f.amount),                                        // invoices total must equal it (03-Dec-26)
    ...(usesLines(f.kind) && { lines: linesOf(f) }),                 // Supporting: one invoice per line (02-Dec-26)
    paidBefore: invoicePaymentsIn(requests, f.editOf) }                        // the same invoices in other requests (part payments)
  const aiIss = aiIssues(aiNow, expect)
  const aiTone = aiIss.fix.length ? 'bad' : 'muted'
  // the result as saved with the request / draft: compared with the Amount at that moment (AI total kept in `sum`)
  const aiFinal = () => { const c = compare(aiShown, Number(f.amount)); return { ...aiShown, amount: c.amount, difference: c.difference, status: c.status } }
  const runIdRef = useRef(0)           // only the newest run may write its result
  const runningKeyRef = useRef(null)    // amount + files being read right now
  const abortRef = useRef(null)         // the running check: stopped when the vouchers change (07-Dec-26)
  const runAiCheck = async () => {
    if (tooBig()) { toast('Attachments are over 30 MB in total. Please compress the PDFs.', 'bad'); return }
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    setAutoAt(null)                       // no countdown while checking
    const runId = ++runIdRef.current
    const keepPay = ai.result?.pay        // Full / Part % already set: kept when the files are read again
    runningKeyRef.current = aiKey
    const mine = (state) => { if (runId === runIdRef.current) { runningKeyRef.current = null; setAi(state) } }
    setAi({ busy: true, error: null, result: null, key: null, startedAt: Date.now(), phase: 'upload' })   // startedAt/phase: progress bar
    try {
      const draftId = `DRAFT-${Date.now().toString(36).toUpperCase()}`
      const up = await fetch(`/api/files/${draftId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: await filesPayload(vouchers) }), signal: ac.signal })
      if (!up.ok) throw new Error((await up.json().catch(() => ({}))).error || `Upload failed (${up.status})`)
      if (runId === runIdRef.current) setAi((x) => ({ ...x, phase: 'read' }))
      const res = await fetch('/api/check-invoice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ac.signal,
        body: JSON.stringify({ formId: draftId, form: { amount: Number(f.amount), currency: f.currency, ...(usesLines(f.kind) && { lines: linesForAi(f) }) } }) })
      const body = await res.json().catch(() => ({ error: `AI check failed (${res.status})` }))
      if (!res.ok) throw new Error(body.error || `AI check failed (${res.status})`)
      if (runId === runIdRef.current) { setAi((x) => ({ ...x, phase: 'done' })); await new Promise((r) => setTimeout(r, 500)) }   // show 100 %
      mine({ busy: false, error: null, result: { ...body, checkedBy: `${f.requesterName} (requester, before submit)`, byRequester: true, ...(keepPay && { pay: keepPay }) }, key: aiKey })
    } catch (e) {
      if (e.name === 'AbortError') return   // stopped because the vouchers changed: a new check follows
      mine({ busy: false, error: e.message, errKey: aiKey, result: null, key: null })
    }
  }

  /* Automatic AI check (user, 27-Nov-26; 07-Dec-26: wait so several vouchers can be added one by one):
     starts AUTO_WAIT ms after the LAST voucher change (countdown + "Check now" under the Vouchers box), when the
     currency changes, and when the user leaves the Amount box with a new amount. A voucher added or removed while a
     check is running stops that check (the server stops the AI call too) and the countdown starts again with all files.
     Skipped when this exact amount + files was already checked or is being read. */
  const AUTO_WAIT = 5000
  const [autoAt, setAutoAt] = useState(null)   // time the automatic check will start (for the countdown)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!autoAt) return undefined
    const t = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(t)
  }, [autoAt])
  const latest = useRef({})
  latest.current = { aiKey, aiResultKey: ai.key, canAi, loadingDraft: false, run: runAiCheck }   // loadingDraft is set below
  const autoCheck = () => {
    const l = latest.current
    if (!l.canAi || l.loadingDraft || l.aiResultKey === l.aiKey || runningKeyRef.current === l.aiKey) return
    l.run()
  }
  const filesKey = vouchers.map((a) => `${a.name}:${a.size}`).join(',')   // a new "other document" does not start the AI
  const firstFiles = useRef(true)
  useEffect(() => {
    // the vouchers changed while a check was running: stop it, it reads the old set of files
    if (!firstFiles.current && runningKeyRef.current) {
      abortRef.current?.abort()
      runIdRef.current++
      runningKeyRef.current = null
      setAi({ busy: false, error: null, result: null, key: null })
    }
    firstFiles.current = false
    if (!vouchers.length || latest.current.loadingDraft) { setAutoAt(null); return undefined }
    if (!latest.current.canAi || latest.current.aiResultKey === latest.current.aiKey) { setAutoAt(null); return undefined }
    setAutoAt(Date.now() + AUTO_WAIT)
    const t = setTimeout(() => { setAutoAt(null); autoCheck() }, AUTO_WAIT)
    return () => clearTimeout(t)
  }, [filesKey, f.currency]) // eslint-disable-line react-hooks/exhaustive-deps

  const [sending, setSending] = useState(false)
  const send = async () => {
    if (tooBig()) { toast('Attachments are over 30 MB in total. Please compress the PDFs.', 'bad'); return }
    setSending(true)
    const aiCheck = ai.result && !aiStale ? aiFinal() : null
    const { editOf, ...form } = f                 // Edit request (15-Dec-26): same form number, sent again
    const orig = editOf ? requests.find((x) => x.formId === editOf) : null
    const changes = orig ? editChanges(orig, form) : null
    let db
    try {
      db = !editOf ? await dbSubmit(dbPayload(form, aiCheck, user, { dbId: drafts.find((x) => x.draftId === draftId)?.dbId, folder: draftId }))
        : orig?.dbId ? await dbEdit({ ...dbPayload(form, aiCheck, user, { dbId: orig.dbId, folder: editOf }), changes })
          : { db: false }                         // a request that is only in this browser
    } catch (e) { db = { error: e.message } }
    if (db.error) { toast(`${editOf ? 'Not changed' : 'Not submitted'}: ${db.error}`, 'bad'); setSending(false); return }
    const saved = { ...form, amount: Number(f.amount), amountText: words, lines: linesForSave(f),
      attachments: f.attachments.map(({ name, size, type, group }) => ({ name, size, type, group: group || 'voucher' })),
      ...(editOf ? { aiCheck: aiCheck || null } : aiCheck && { aiCheck }) }
    const created = editOf ? editRequest(editOf, saved, db.db ? db : null, changes) : submit(saved, db.db ? db : null)
    if (!created) { toast(`${editOf} can no longer be edited: an approver has acted on it`, 'bad'); setSending(false); return }
    editDone.current = null
    try {
      const files = await filesPayload()
      const res = await fetch(`/api/files/${encodeURIComponent(created.formId)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files }) })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`)
      patchRequest(created.formId, { filesSaved: true })
      toast(`${created.formId} ${editOf ? 'changed and sent again' : 'submitted'} — now with ${created.steps[0].approverName}`)
    } catch (e) {
      toast(`${created.formId} submitted, but the files were not saved: ${e.message}`, 'bad')
    }
    if (draftId) deleteDraft(draftId)          // it was a draft: now it is a real request
    setSending(false)
    nav(`/requests/${created.formId}`)
  }

  /* ---------- Save as draft: keep everything (files too) and submit later, alone or with other drafts ---------- */
  const saveAsDraft = async () => {
    if (tooBig()) { toast('Attachments are over 30 MB in total. Please compress the PDFs.', 'bad'); return }
    setSending(true)
    const id = draftId || newDraftId()
    try {
      const res = await fetch(`/api/files/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: await filesPayload() }) })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`)
      const aiCheck = ai.result && !aiStale ? aiFinal() : null
      const form = { ...f, attachments: f.attachments.map(({ name, size, type, group }) => ({ name, size, type, group: group || 'voucher' })) }
      const db = await dbSaveDraft(dbPayload(form, aiCheck, user, { dbId: drafts.find((x) => x.draftId === id)?.dbId, folder: id }))
        .catch((e) => ({ db: true, error: e.message }))
      saveDraft({ draftId: id, form, aiCheck, ...(db.dbId && { dbId: db.dbId }) })
      if (db.error) toast(`Draft saved here, but not in the database: ${db.error}`, 'bad')
      else toast(`Draft saved${checks.every((c) => c.ok) ? ' — ready to submit' : ''}`)
      startNew()                               // the draft is in the Drafts card; the form is ready for the next one
    } catch (e) {
      toast(`Draft not saved: ${e.message}`, 'bad')
    }
    setSending(false)
  }

  // open a saved draft (/new?draft=DFT-...): fields from the draft, files fetched back from the demo server
  const [params] = useSearchParams()
  const loc = useLocation()
  const [draftId, setDraftId] = useState(null)
  const [loadingDraft, setLoadingDraft] = useState(false)
  latest.current.loadingDraft = loadingDraft   // no automatic AI check while a draft's files are still loading
  useEffect(() => {
    const id = params.get('draft')
    if (!id && draftId) {                     // left the draft with the "New request" menu: start a clean form
      setF(empty(user)); setDraftId(null); setAi({ busy: false, error: null, result: null, key: null }); return
    }
    if (!params.get('edit') && f.editOf) {    // left an edit with the "New request" menu
      editDone.current = null; setF(empty(user)); setAi({ busy: false, error: null, result: null, key: null }); return
    }
    const d = id && drafts.find((x) => x.draftId === id)
    if (!d || d.draftId === draftId) return
    setDraftId(d.draftId)
    setF(withLines({ ...empty(user), ...d.form, attachments: [] }))
    setLoadingDraft(true)
    ;(async () => {
      try {
        const { files = [] } = await (await fetch(`/api/files/${encodeURIComponent(d.draftId)}`)).json()
        const loaded = await Promise.all(files.map(async (m) => {
          const blob = await (await fetch(`/api/files/${encodeURIComponent(d.draftId)}/${encodeURIComponent(m.name)}`)).blob()
          const file = new File([blob], m.original || m.name, { type: m.type })
          return { name: file.name, size: file.size, type: file.type, file, group: m.group || 'voucher' }
        }))
        setF((x) => ({ ...x, attachments: loaded }))
        if (d.aiCheck) setAi({ busy: false, error: null, result: d.aiCheck,
          key: aiKeyOf(d.form.currency, loaded.filter((a) => a.group !== 'other')) })
      } catch {
        toast('The draft opened, but its files could not be loaded. Please add them again.', 'bad')
      }
      setLoadingDraft(false)
    })()
  }, [params, drafts]) // eslint-disable-line react-hooks/exhaustive-deps
  /* "Pay the rest" on an earlier request (07-Dec-26): /new?later=DPF-HO-41702&inv=<file#page>
     -> the form with its details (locked) + Part = what is left, and the same invoice file attached */
  const laterDone = useRef(null)
  useEffect(() => {
    const id = params.get('later'), key = params.get('inv')
    if (!id || laterDone.current === `${id}|${key}`) return
    const r = requests.find((x) => x.formId === id)
    const inv = r?.aiCheck?.invoices?.find((i) => `${i.file_name}#${i.page || 0}` === key)
    if (!r || !inv) return
    laterDone.current = `${id}|${key}`
    setDraftId(null); setAi({ busy: false, error: null, result: null, key: null })
    const st = loc.state || {}    // moved here from a form with other invoices: its % and payment type stay
    const base = empty(user)
    setF(withLines({ ...base, ...withPct(withMine(laterPaymentForm(r, inv, invoicePaymentsIn(requests)), st.mine, base.branch), st.pct, payOf(r.aiCheck, inv).total) }))
    setLoadingDraft(true)
    ;(async () => {
      try {   // the earlier request's invoice file: no need to upload it again
        const { files = [] } = await (await fetch(`/api/files/${encodeURIComponent(r.formId)}`)).json()
        const want = String(inv.file_name).split(' › ')[0]
        const m = files.find((x) => (x.original || x.name) === want || x.name === want)
        if (!m) throw new Error('not found')
        const blob = await (await fetch(`/api/files/${encodeURIComponent(r.formId)}/${encodeURIComponent(m.name)}`)).blob()
        const file = new File([blob], m.original || m.name, { type: m.type })
        setF((x) => ({ ...x, attachments: [{ name: file.name, size: file.size, type: file.type, file, group: 'voucher' }] }))
      } catch {
        toast(`Add the invoice ${inv.invoice_no} to Vouchers`, 'bad')
      }
      setLoadingDraft(false)
    })()
  }, [params, requests]) // eslint-disable-line react-hooks/exhaustive-deps
  /* "Copy to new request" on a request page (08-Dec-26): /new?copy=DPF-HO-41702 -> its details in a new form.
     Files only from a rejected / cancelled request (see copyRequestForm) */
  const copyDone = useRef(null)
  useEffect(() => {
    const id = params.get('copy')
    if (!id || copyDone.current === id) return
    const r = requests.find((x) => x.formId === id && x.requesterId === user.id)
    if (!r) return
    copyDone.current = id
    setDraftId(null); setAi({ busy: false, error: null, result: null, key: null })
    setF(withLines({ ...empty(user), ...copyRequestForm(r) }))
    if (!copyKeepsFiles(r)) return
    setLoadingDraft(true)
    ;(async () => {
      try {
        const { files = [] } = await (await fetch(`/api/files/${encodeURIComponent(r.formId)}`)).json()
        const loaded = await Promise.all(files.map(async (m) => {
          const blob = await (await fetch(`/api/files/${encodeURIComponent(r.formId)}/${encodeURIComponent(m.name)}`)).blob()
          const file = new File([blob], m.original || m.name, { type: m.type })
          return { name: file.name, size: file.size, type: file.type, file, group: m.group || 'voucher' }
        }))
        setF((x) => ({ ...x, attachments: loaded }))
      } catch {
        toast(`The files of ${r.formId} could not be copied. Please add them again.`, 'bad')
      }
      setLoadingDraft(false)
    })()
  }, [params, requests]) // eslint-disable-line react-hooks/exhaustive-deps
  /* "Edit request" (user 15-Dec-26): /new?edit=DPF-HO-50001 -> the request with its files, same form type.
     Allowed while nobody has acted on it (canCancel); Submit sends it again with the same number. */
  const editDone = useRef(null)
  useEffect(() => {
    const id = params.get('edit')
    if (!id || editDone.current === id) return
    const r = requests.find((x) => x.formId === id && x.requesterId === user.id)
    if (!r || !canCancel(r)) return
    editDone.current = id
    const { formId, status, submittedAt, steps, history, tier, routeSource, requesterId, requesterEmail, filesSaved, dbId,
      aiCheck, editedAt, ...form } = r
    setDraftId(null); setAi({ busy: false, error: null, result: null, key: null })
    setF(withLines({ ...empty(user), ...form, attachments: [], editOf: formId }))
    setLoadingDraft(true)
    ;(async () => {
      try {
        const { files = [] } = await (await fetch(`/api/files/${encodeURIComponent(formId)}`)).json()
        const loaded = await Promise.all(files.map(async (m) => {
          const blob = await (await fetch(`/api/files/${encodeURIComponent(formId)}/${encodeURIComponent(m.name)}`)).blob()
          const file = new File([blob], m.original || m.name, { type: m.type })
          return { name: file.name, size: file.size, type: file.type, file, group: m.group || 'voucher' }
        }))
        setF((x) => ({ ...x, attachments: loaded }))
        if (aiCheck) setAi({ busy: false, error: null, result: aiCheck, key: aiKeyOf(form.currency, loaded.filter((a) => a.group !== 'other')) })
      } catch {
        toast(`The files of ${formId} could not be loaded. Please add them again.`, 'bad')
      }
      setLoadingDraft(false)
    })()
  }, [params, requests]) // eslint-disable-line react-hooks/exhaustive-deps
  const startNew = () => { setF(empty(user)); setDraftId(null); setAi({ busy: false, error: null, result: null, key: null }); nav('/new') }
  // Drafts card: open a draft into the form (ask first if the form has something in it)
  const [pendingOpen, setPendingOpen] = useState(null)
  const openDraft = (d) => (isFilled() ? setPendingOpen(d) : nav(`/new?draft=${d.draftId}`))

  const tone = f.kind ? KINDS[f.kind].tone : 'gt'

  return (
    <div className="builder">
      <div className="builder-main">
        <div className={`hero-strip tone-${tone}`}>
          <div>
            {draftId && <span className="pill warn"><Save size={12} />Draft {draftId}{loadingDraft ? ' · loading files…' : ''}</span>}
            {f.editOf && <span className="pill warn"><Pencil size={12} />Editing {f.editOf}{loadingDraft ? ' · loading files…' : ''}</span>}
            {f.copiedFrom && !f.editOf && <span className="pill neutral">Copied from {f.copiedFrom}{loadingDraft ? ' · loading files…' : ''}</span>}
            {f.laterOf && <span className="pill neutral">Later payment of {f.laterOf.invoiceNo} · {f.laterOf.formId}{loadingDraft ? ' · loading invoice…' : ''}</span>}
            <h2 className="hero-title">{f.kind ? `${KINDS[f.kind].label} · ${branchName(f.branch)}` : 'New direct payment request'}</h2>
          </div>
          <div className="id-cards">
            <div className="id-card"><Building2 size={15} /><div><small>Raised from</small><b>{branchName(f.branch)}</b></div></div>
            <div className="id-card"><Replace size={15} /><div><small>Form number</small><b className="mono">{f.editOf || (f.kind ? `${KINDS[f.kind].prefix}-${f.branch}-…` : '—')}</b></div></div>
          </div>
        </div>

        <Section n="1" title="Choose form type">
          <div className={`channel-grid kinds n${kindsFor(f.branch).length}`}>
            {kindsFor(f.branch).map((k) => {
              const m = KINDS[k]
              const Icon = KIND_ICONS[k]
              const on = f.kind === k
              return (
                <button type="button" key={k} className={`channel-card tone-${m.tone} ${on ? 'on' : ''}`} aria-pressed={on} disabled={(locked || !!f.editOf) && !on} onClick={() => pickKind(k)}>
                  <span className="cc-check">{on && <Check size={14} strokeWidth={3} />}</span>
                  <span className="cc-icon"><Icon size={24} /></span>
                  <span className="cc-code">{m.label}</span>
                </button>
              )
            })}
          </div>
        </Section>

        {f.kind && (
          <>
            <Section n="2" title={isSup ? 'Supplier & payment' : isMkt ? 'Marketing expense' : 'Supporting expense'}>
              <div className="grid g2">
                {isSup ? (
                  <>
                    {/* GL account = from the supplier (+ Payment for), filled automatically (05-Dec-26) */}
                    <Field label="Payment for" required><SearchSelect value={f.paymentFor} options={LISTS.paymentFor} disabled={locked}
                      onChange={(paymentFor) => { const g = supplierGlOf(paymentFor, f.supplier); set({ paymentFor, glCode: g?.glCode || '', glName: g?.glName || '' }) }} /></Field>
                    <Field label="Supplier name" required>
                      <SearchSelect value={f.supplier} options={LISTS.suppliers} placeholder="Search supplier…" disabled={locked}
                        onChange={(supplier) => { const g = supplierGlOf(f.paymentFor, supplier); set({ supplier, glCode: g?.glCode || '', glName: g?.glName || '' }) }} />
                    </Field>
                    {/* Local / Import: from the supplier list; decides the Account check person (07-Dec-26) */}
                    <Field label="Supplier type" hint={f.supplier && supplierTypeOf(f.supplier) && SUPPLIER_TYPES_ARE_SAMPLE ? 'Sample list' : null}>
                      <div className="input readonly">{!f.supplier ? '—' : { LOCAL: 'Local', IMPORT: 'Import' }[supplierTypeOf(f.supplier)] || 'Not set'}</div>
                    </Field>
                    <Field label="GL account" hint={f.glCode && SUPPLIER_GL_IS_SAMPLE ? 'Sample code' : f.supplier && f.paymentFor && !f.glCode ? 'No GL for this supplier' : null}>
                      <div className="input readonly mono">{f.glCode || '—'}</div>
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label="Expense for" required><SearchSelect value={f.expenseFor} options={expenseForOptions(f.kind, f.branch)} disabled={locked}
                      onChange={(expenseFor) => set({ expenseFor, expenseType: '', principal: '', brand: '', subExpense: '', glCode: '', glName: '', glEdited: false, ...mapLines((l) => ({ ...l, ...noSub, principal: '', brand: '' })) })} /></Field>
                    <Field label="Expense type" required>
                      <SearchSelect value={f.expenseType} disabled={!f.expenseFor || locked} placeholder={f.expenseFor ? 'Select…' : 'Choose Expense For first'}
                        options={expenseTypeOptions(f.kind, f.branch, f.expenseFor)}
                        onChange={(expenseType) => {
                          // Doca / Sponsorship / New Product Sample have one fixed "principal" in the rules
                          const fx = isMkt ? fixedPrincipalOf(f.expenseFor, expenseType) : null
                          set({ expenseType, subExpense: '', glCode: '', glName: '', glEdited: false,
                            // fixed types set every line's principal + brand; leaving a fixed type clears them
                            ...(isMkt ? (() => {
                              const wasFixed = !!fixedPrincipalOf(f.expenseFor, f.expenseType)
                              return mapLines((l) => ({ ...l, ...noSub, ...(fx ? { principal: fx.principal, brand: fx.brand } : wasFixed ? { principal: '', brand: '' } : {}) }))
                            })() : clearLineSubs()) })
                        }} />
                    </Field>
                    {/* Sub expense -> GL account (Expense For + Expense type + Sub expense). Always shown like a normal box
                        (user, 27-Nov-26); greyed out until Expense type is chosen, like Expense type waits for Expense For. */}
                    {!usesLines(f.kind) && (() => {
                      const subs = subExpenseOptions(f.expenseFor, f.expenseType)
                      const none = !!f.expenseType && subs.length === 0
                      return (
                        <>
                          <Field label="Sub expense" required={!none}
                            hint={f.expenseType && !none && SUB_EXPENSES_ARE_SAMPLE ? 'Sample list' : null}>
                            <SearchSelect value={f.subExpense} disabled={!f.expenseType || none}
                              placeholder={!f.expenseType ? 'Choose Expense type first' : none ? 'Not needed' : 'e.g. Fuel, Grab, U9 phone bill…'}
                              options={subs.map((x) => ({ value: x.sub, label: x.sub }))}
                              onChange={(subExpense) => { const gl = glOf(f.expenseFor, f.expenseType, subExpense); setGlEditing(false); set({ subExpense, glCode: gl?.glCode || '', glName: gl?.glName || '', glEdited: false }) }} />
                          </Field>
                          {/* GL account: filled from the sub expense; the requester can change it with Edit (user, 27-Nov-26) */}
                          {(() => {
                            const def = glOf(f.expenseFor, f.expenseType, f.subExpense)
                            const hint = !glEditing && f.glEdited && def ? `Default: ${def.glCode}`
                              : !glEditing && f.glCode && !f.glEdited && SUB_EXPENSES_ARE_SAMPLE ? 'Sample code' : null
                            const done = () => {
                              const code = (f.glCode || '').trim()
                              setGlEditing(false)
                              if (def && code === def.glCode) set({ glCode: def.glCode, glName: def.glName, glEdited: false })
                              else set({ glCode: code, glName: code ? glNameOf(code) : '', glEdited: !!code || !!def })
                            }
                            return (
                              <Field label="GL account" hint={hint}>
                                {glEditing ? (
                                  <div className="gl-box">
                                    <input className="input mono" autoFocus value={f.glCode} placeholder="e.g. 61010000001" inputMode="numeric"
                                      onChange={(e) => set({ glCode: e.target.value.replace(/[^0-9A-Za-z-]/g, '') })}
                                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); done() } }} />
                                    <button type="button" className="btn soft sm" onClick={done}><Check size={14} />Done</button>
                                  </div>
                                ) : (
                                  <div className="gl-box">
                                    <div className="input readonly mono">{f.glCode || '—'}</div>
                                    <button type="button" className="btn soft sm" onClick={() => setGlEditing(true)}><Pencil size={14} />Edit</button>
                                    {f.glEdited && def && (
                                      <button type="button" className="btn ghost sm" title={`Back to ${def.glCode}`}
                                        onClick={() => set({ glCode: def.glCode, glName: def.glName, glEdited: false })}><RotateCcw size={14} />Default</button>
                                    )}
                                  </div>
                                )}
                              </Field>
                            )
                          })()}
                        </>
                      )
                    })()}
                  </>
                )}
                {/* Marketing: Principal, Brand and Branch are on each sub-expense line (user 02-Dec-26, like the Promotion form) */}
                {isMkt && (
                  <>
                    <Field label="Charged to" required className="span3">
                      {locked ? <div className="input readonly">{(LISTS.budgetSource.find((x) => (x.value ?? x) === f.budgetSource)?.label) || f.budgetSource || '—'}</div>
                        : <Segmented value={f.budgetSource} options={LISTS.budgetSource} onChange={(budgetSource) => set({ budgetSource })} />}
                    </Field>
                  </>
                )}
                {/* the AI checks every invoice against these two (30-Nov-26) */}
                {/* Bill to: filled from Expense for / Payment for - PG = Pahtama Group, PDG = Premium Distribution (07-Dec-26) */}
                <Field label="Bill to" required>
                  <div className="input readonly">{f.billTo || '—'}</div>
                </Field>
                {!isSup && !usesLines(f.kind) && (
                  <Field label="Supplier name(s)" required className="span3">
                    <SupplierNames value={f.supplierName} onChange={(supplierName) => set({ supplierName })} />
                  </Field>
                )}
                {/* Supporting / Marketing: no Description here, each sub-expense line has its own (user 03-Dec-26) */}
                {!usesLines(f.kind) && (
                  <Field label="Description" required className="span3">
                    <AutoTextarea value={f.description} onChange={(description) => set({ description })} placeholder="What is this payment for?" minRows={2} />
                  </Field>
                )}
              </div>
            </Section>

            {usesLines(f.kind) ? (
              <Section n="3" title="Sub expenses"
                aside={!locked && <button type="button" className="btn soft" onClick={() => setBulkOpen(true)}><FileSpreadsheet size={16} />Bulk upload</button>}>
                <SubExpenseLines f={f} lines={f.lines || []} onChange={setLines} onAmountBlur={autoCheck} infos={lineInfo} locked={locked} />
                <BulkLines open={bulkOpen} onClose={() => setBulkOpen(false)} f={f} lines={f.lines || []}
                  onAdd={(all, header) => {   // header: Expense for + type typed in the Excel (the form had none yet)
                    const ls = all.length ? all : [emptyLine(null, { branch: f.branch })]
                    set({ ...(header || {}), lines: ls, ...linesSummary(ls) }); setTimeout(autoCheck, 0)
                  }} />
              </Section>
            ) : (
            <Section n="3" title="Amount">
              <div className="grid g3">
                <Field label="Currency" required>
                  <SearchSelect value={f.currency} options={LISTS.currency} disabled={locked} onChange={(currency) => set({ currency })} />
                </Field>
                {/* plain text box: no up/down arrows, mouse wheel does not change it; shows 1,200,000 */}
                <AmountBox value={f} onChange={setPay} onBlur={autoCheck} />
                {isSup && <PayPart value={f} info={supInfo} onChange={setPay} />}
                {/* Payment type: every form, Supplier too (05-Dec-26) */}
                {(
                  <Field label={isBranch && !isMkt ? 'Payment method' : 'Payment type'} required>
                    <SearchSelect value={f.paymentType} options={LISTS.paymentType}
                      onChange={(paymentType) => set({ paymentType, ...clearPayee(f.kind, f.branch, paymentType) })} />
                  </Field>
                )}
                {isSup && <PayInfoRow value={f} info={supInfo} onChange={setPay} />}
                <Field label="Amount (in words)" className="span3">
                  <div className="input readonly">{words || '—'}</div>
                </Field>
                {/* Payee (who receives the money): only for Bank Transfer / Cheque */}
                {needsBankInfo(f.kind, f.branch, f.paymentType) && (
                  <>
                    <div className="span3 subhead">Payee bank details</div>
                    <Field label="Payee name" required>
                      <input className="input" value={f.payeeName} onChange={(e) => set({ payeeName: e.target.value })} />
                    </Field>
                    <Field label="Payee's bank" required hint={BANKS_ARE_SAMPLE ? 'Sample list' : null}>
                      <SearchSelect value={f.bank} options={Object.keys(BANKS)} placeholder="Choose bank…"
                        onChange={(bank) => { const a = BANKS[bank] || []; set({ bank, bankAccount: a.length === 1 ? a[0] : '' }) }} />
                    </Field>
                    <Field label="Payee's bank account" required>
                      <SearchSelect value={f.bankAccount} disabled={!f.bank} options={BANKS[f.bank] || []}
                        placeholder={f.bank ? 'Choose account…' : 'Choose the bank first'} onChange={(bankAccount) => set({ bankAccount })} />
                    </Field>
                  </>
                )}
                {/* Payee for Payment type "Pay" (mobile wallet, 07-Dec-26) */}
                {needsPayInfo(f.paymentType) && <PayFields value={f} onChange={set} />}
              </div>
            </Section>
            )}

            <Section n="4" title="Requester">
              <div className="grid g2">
                <Field label="Requester name" required><input className="input" value={f.requesterName} onChange={(e) => set({ requesterName: e.target.value })} /></Field>
                <Field label="Requester position" required><input className="input" value={f.requesterPosition} onChange={(e) => set({ requesterPosition: e.target.value })} /></Field>
                <Field label="Requester department" required><SearchSelect value={f.department} options={LISTS.departments} onChange={(department) => set({ department })} /></Field>
                <Field label="Branch" required>
                  {/* Like the live forms: HO forms list only Yangon, BR forms list only the branches */}
                  <SearchSelect value={f.branch} disabled={isSup || user.branch === 'HO'}
                    options={user.branch === 'HO' ? BRANCHES.filter((b) => b.value === 'HO') : BRANCHES.filter((b) => b.value !== 'HO')}
                    onChange={(branch) => set({ branch, expenseType: '' })} />
                </Field>
              </div>
            </Section>

            <Section n="5" title="Attachments & CC">
              <div className="grid g2">
                {/* Two boxes (user 07-Dec-26): Vouchers = invoices / receipts, read by the AI;
                    Other documents = quotation, approval email, Excel, photos ... kept for approvers, not read */}
                <Field label="Vouchers (invoices / receipts)" required={vouchersRequired(f)}>
                  <div className={`files ${dropOn === 'voucher' ? 'drop-on' : ''}`} {...dropProps('voucher')}>
                    {vouchers.map((a, i) => (
                      <div key={`v${i}`} className={`file ${paidFiles.has(a.name) || oldFiles.has(a.name) ? 'paid' : ''}`}><Paperclip size={15} /><span className="grow">{a.name}</span>
                        {paidFiles.has(a.name) && <span className="pill bad">Paid</span>}
                        {oldFiles.has(a.name) && <span className="pill bad">Over 1 month</span>}
                        {cantReadFiles.has(a.name) && <span className="pill warn">Check by hand</span>}
                        <button type="button" className="icon-btn" aria-label="Remove file" onClick={() => set({ attachments: f.attachments.filter((x) => x !== a) })}><X size={14} /></button></div>
                    ))}
                    <button type="button" className="btn soft sm" onClick={() => fileRef.current?.click()}><Paperclip size={15} />Add vouchers</button>
                    <input ref={fileRef} type="file" multiple hidden accept=".pdf,image/*,.xlsx,.xls,.zip,.msg"
                      onChange={(e) => { addFiles(e.target.files, 'voucher'); e.target.value = '' }} />
                  </div>
                  {vouchers.length > 0 && (
                    <a href="#ai-section" className={`ai-mini small ${aiTone}`} onClick={(e) => { e.preventDefault(); document.getElementById('ai-section')?.scrollIntoView({ behavior: 'smooth' }) }}>
                      {ai.busy ? <><Spinner /> <AiProgressText startedAt={ai.startedAt} files={vouchers.length} phase={ai.phase} /></>
                        : autoAt ? <><Sparkles size={13} /> AI check in {Math.max(1, Math.ceil((autoAt - Date.now()) / 1000))}s
                            <button type="button" className="link-btn" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAutoAt(null); runAiCheck() }}>Check now</button></>
                        : !canAi ? <><Sparkles size={13} /> Enter the Amount for the AI check</>
                        : ai.error ? <><Sparkles size={13} /> AI check failed</>
                        : aiNow ? <><Sparkles size={13} /> AI check: {issueSummary(aiIss) || 'no problems'}</>
                        : <><Sparkles size={13} /> AI check starting…</>}
                    </a>
                  )}
                  {/* later payment found, details not copied / not the same (07-Dec-26) */}
                  {laterFound.length > 0 && laterBad.length > 0 && (() => {
                    const x = laterFound.find((y) => laterBad.some((b) => b.formId === y.first.request.formId)) || laterFound[0]
                    const { paid } = invoiceLeft(x.i, paidBeforeAll)
                    const bad = laterBad.find((b) => b.formId === x.first.request.formId)
                    return (
                      <div className="later-banner">
                        <span><b>{x.i.invoice_no}</b> was paid {paid}% before ({x.first.request.formId}).
                          {bad && <span className="muted"> Different: {bad.fields.join(', ')}</span>}</span>
                        {othersThan(x.i).length > 0
                          ? <button type="button" className="btn primary sm" disabled={moving} onClick={() => moveLater(x)}>{moving ? <Spinner /> : null}Move to a new request</button>
                          : <button type="button" className="btn primary sm" onClick={() => copyLater(x)}>Copy its details</button>}
                      </div>
                    )
                  })()}
                </Field>
                <Field label="Other documents">
                  <div className={`files ${dropOn === 'other' ? 'drop-on' : ''}`} {...dropProps('other')}>
                    {others.map((a, i) => (
                      <div key={`o${i}`} className="file"><Paperclip size={15} /><span className="grow">{a.name}</span>
                        <button type="button" className="icon-btn" aria-label="Remove file" onClick={() => set({ attachments: f.attachments.filter((x) => x !== a) })}><X size={14} /></button></div>
                    ))}
                    <button type="button" className="btn soft sm" onClick={() => otherRef.current?.click()}><Paperclip size={15} />Add documents</button>
                    <input ref={otherRef} type="file" multiple hidden accept=".pdf,image/*,.xlsx,.xls,.doc,.docx,.zip,.msg,.eml,.txt,.csv"
                      onChange={(e) => { addFiles(e.target.files, 'other'); e.target.value = '' }} />
                  </div>
                </Field>
                <Field label="CC emails" className="span3">
                  <CcEmails value={f.ccEmails} onChange={(ccEmails) => set({ ccEmails })} />
                </Field>
              </div>
            </Section>

            <Section n="6" title="AI check" id="ai-section"
              aside={<button type="button" className="btn soft" disabled={!canAi || ai.busy} onClick={runAiCheck}
                title={canAi ? 'Read the vouchers with AI' : 'Enter the Amount and add at least one voucher first'}>
                {ai.busy ? <Spinner /> : <Sparkles size={16} />}{ai.result ? 'Check again' : 'Check with AI'}</button>}>
              {ai.busy && <AiProgress startedAt={ai.startedAt} files={vouchers.length} phase={ai.phase} />}
              {ai.error && <div className="alert bad small">{ai.error}</div>}
              {aiStale && <div className="alert warn small">Files or currency changed — this result is old.</div>}
              {ai.result && <AiCheckResult result={aiShown} amount={Number(f.amount)} invoiceAmount={hasPart(f) ? formInvoiceAmount(f) : null} expect={expect}
                // no Edit pencil on the invoices total: nobody may change the AI amount (Finance, 03-Dec-26)
                // Full / Part % is chosen next to the Amount (07-Dec-26): read only here
                // "Use 22,500": one sub-expense line (or Supplier) -> that amount; several lines -> fix them by hand
                onUseAmount={aiStale ? undefined
                  : !usesLines(f.kind) ? (v) => set({ amount: String(v) })
                  : (f.lines || []).length === 1 ? (v) => setLines([{ ...f.lines[0], amount: String(v) }]) : undefined} />}
            </Section>
          </>
        )}

        <div className="action-bar">
          <span className="muted small">{ready ? 'Ready to submit' : aiPending && checks.every((c) => c.ok) ? 'AI is checking…' : (() => { const n = checks.filter((c) => !c.ok).length; return `${n} ${n === 1 ? 'thing' : 'things'} left` })()}</span>
          <div className="grow" />
          {f.editOf
            ? <button type="button" className="btn ghost" onClick={() => { const id = f.editOf; editDone.current = null; setF(empty(user)); nav(`/requests/${id}`) }}><X size={16} />Cancel edit</button>
            : <button type="button" className="btn ghost" onClick={startNew}><X size={16} />{draftId ? 'Close draft' : 'Clear'}</button>}
          {!f.editOf && <button type="button" className="btn soft" disabled={!f.kind || sending || loadingDraft} onClick={saveAsDraft}
            title="Keep it and submit later — alone or together with other drafts"><Save size={16} />{draftId ? 'Save draft' : 'Save as draft'}</button>}
          <button type="button" className="btn primary" disabled={!ready || sending || loadingDraft} onClick={send}
            title={aiPending ? 'Waiting for the AI check' : undefined}>{sending ? <Spinner /> : <Send size={16} />}{f.editOf ? 'Submit changes' : 'Submit'}</button>
        </div>
      </div>

      <aside className="builder-side" ref={sideRef}>
        <div className="card side-card">
          <div className="side-title">Amount</div>
          <div className="big-number">{Number(f.amount) > 0 ? Number(f.amount).toLocaleString('en-US') : '0'}<span className="cur">{f.currency}</span></div>
          {f.kind && <div className={`chan-badge tone-${tone}`}>{KINDS[f.kind].label} · {branchName(f.branch)}</div>}
          <ul className="checks">
            {checks.map((c) => <li key={c.k} className={c.ok ? 'ok' : ''}>{c.ok ? <CheckCircle2 size={16} /> : <CircleDashed size={16} />}{c.k}</li>)}
          </ul>
        </div>
        {/* shown once the approvers are known (user 30-Nov-26: no "fill these" list) */}
        {(route.length > 0 || rt.problems?.length > 0) && (
          <div className="card side-card">
            <div className="side-title">Approval route {rt.tier && <span className="pill neutral" title={rt.tier.label}>{rt.tier.tier} · {rt.tier.label}</span>}
              {rt.source === 'db' && <span className="pill neutral">Database</span>}</div>
            {route.length > 0 && <ChainTimeline steps={route} preview />}
            {rt.problems?.map((p, i) => <div key={i} className="alert warn small">{p}</div>)}
            {rt.source === 'sample' && rt.note && <div className="alert info small">{rt.note}</div>}
          </div>
        )}
        <DraftsCard openId={draftId} onOpen={openDraft} onSubmitted={(ids) => { if (draftId && ids.includes(draftId)) startNew() }} />
        {f.kind && Number(f.amount) > 0 && (
          <div className="card side-card">
            <div className="side-title">Summary</div>
            <div className="kv-list">
              <div><span>Type</span><b>{KINDS[f.kind].label}</b></div>
              {isSup && <div><span>Supplier</span><b>{f.supplier || '—'}</b></div>}
              {isMkt && <div><span>Principal</span><b>{f.principal || '—'}</b></div>}
              <div><span>Amount</span><b className="mono">{money(f.amount, f.currency)}</b></div>
              <div><span>Vouchers</span><b className="mono">{vouchers.length}</b></div>
              {others.length > 0 && <div><span>Other documents</span><b className="mono">{others.length}</b></div>}
            </div>
          </div>
        )}
      </aside>

      <Modal open={!!pendingOpen} onClose={() => setPendingOpen(null)} title="Open this draft?"
        subtitle="The form will be cleared."
        footer={<><button className="btn ghost" onClick={() => setPendingOpen(null)}>Cancel</button>
          <button className="btn primary" onClick={() => { const id = pendingOpen.draftId; setPendingOpen(null); nav(`/new?draft=${id}`) }}><Pencil size={16} />Open</button></>} />

      <Modal open={!!pendingKind} onClose={() => setPendingKind(null)}
        title={pendingKind ? `Change to ${KINDS[pendingKind].label}?` : ''}
        subtitle="The form will be cleared."
        footer={<><button className="btn ghost" onClick={() => setPendingKind(null)}>Keep {f.kind ? KINDS[f.kind].label : ''}</button>
          <button className="btn primary" onClick={() => applyKind(pendingKind)}><Replace size={16} />Clear and change</button></>} />

    </div>
  )
}

/* Sub-expense lines (Supporting form, user 02-Dec-26). Each line is one full record:
   Sub expense -> GL (fills itself, can be changed), Supplier, Amount, Currency, Payment type,
   payee bank (Bank Transfer / Cheque), Description, Amount in words. Total = sum of the lines. */
function SubExpenseLines({ f, lines, onChange, onAmountBlur, infos = [], locked = false }) {
  const subs = subExpenseOptions(f.expenseFor, f.expenseType)
  const noSubs = !!f.expenseType && subs.length === 0
  const put = (i, p) => onChange(lines.map((l, k) => (k === i ? withPayNow({ ...l, ...p }) : l)))
  const total = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0)
  const invTotal = lines.reduce((s, l) => s + invoiceAmountOf(l), 0)
  const anyPart = lines.some((l) => l.payMode === 'part')
  const curs = [...new Set(lines.map((l) => l.currency))]
  // Principal + Brand + Branch per line (02-Dec-26, like the Promotion form). Principal + Brand: required on Marketing,
  // optional on Supporting (user 18-Dec-26); Branch: every line.
  // Later payment: copied values are locked; a box the earlier request left empty (old data) can still be filled
  const isMkt = f.kind === 'MARKETING'
  const fixed = isMkt ? fixedPrincipalOf(f.expenseFor, f.expenseType) : null
  const lineDefaults = { branch: f.branch, ...(fixed && { principal: fixed.principal, brand: fixed.brand }) }
  return (
    <div className="lines">
      {lines.map((l, i) => {
        const def = glOf(f.expenseFor, f.expenseType, l.subExpense)
        const bankInfo = needsBankInfo(f.kind, f.branch, l.paymentType)
        const words = amountInWords(l.amount, l.currency)
        return (
          <div key={l.id} className="line-card">
            <div className="line-head">
              <span className="line-no">{i + 1}</span>
              <b>{l.subExpense || 'Sub expense'}</b>
              {Number(l.amount) > 0 && <span className="mono muted">{money(l.amount, l.currency)}{l.payMode === 'part' && ` · ${l.payPct}% of ${fmtN(invoiceAmountOf(l))}`}</span>}
              <span className="grow" />
              {lines.length > 1 && !locked && (
                <button type="button" className="icon-btn" aria-label={`Remove line ${i + 1}`} onClick={() => onChange(lines.filter((_, k) => k !== i))}><X size={15} /></button>
              )}
            </div>
            <div className="grid g3">
              {(
                <>
                  <Field label="Principal" required={isMkt}>
                    {fixed ? <div className="input readonly">{fixed.principal}</div> : (
                      <SearchSelect value={l.principal} disabled={!f.expenseFor || (locked && !!l.principal)}
                        options={!isMkt && l.principal ? [{ value: '', label: 'None' }, ...principalOptions(f.expenseFor)] : principalOptions(f.expenseFor)}
                        placeholder={f.expenseFor ? 'Search principal…' : 'Choose Expense For first'}
                        onChange={(principal) => { const b = brandOptions(f.expenseFor, principal); put(i, { principal, brand: b.length === 1 ? b[0] : '' }) }} />
                    )}
                  </Field>
                  <Field label="Brand" required={isMkt}>
                    {fixed ? <div className="input readonly">{fixed.brand}</div> : (
                      <SearchSelect value={l.brand} disabled={!l.principal || (locked && !!l.brand)} options={brandOptions(f.expenseFor, l.principal)}
                        placeholder={l.principal ? 'Select…' : 'Choose the principal first'} onChange={(brand) => put(i, { brand })} />
                    )}
                  </Field>
                  <Field label="Branch" required>
                    <SearchSelect value={l.branch} options={BRANCHES} disabled={locked} onChange={(branch) => put(i, { branch })} />
                  </Field>
                </>
              )}
              <Field label="Sub expense" required={!noSubs} hint={f.expenseType && !noSubs && SUB_EXPENSES_ARE_SAMPLE ? 'Sample list' : null}>
                <SearchSelect value={l.subExpense} disabled={!f.expenseType || noSubs || locked}
                  placeholder={!f.expenseType ? 'Choose Expense type first' : noSubs ? 'Not needed' : 'e.g. Fuel, Transport…'}
                  options={subs.map((x) => ({ value: x.sub, label: x.sub }))}
                  onChange={(subExpense) => { const gl = glOf(f.expenseFor, f.expenseType, subExpense); put(i, { subExpense, glCode: gl?.glCode || '', glName: gl?.glName || '', glEdited: false }) }} />
              </Field>
              {/* GL account: filled from the sub expense. Only steps allowed by STEP_PERMISSIONS may change it
                  (05-Dec-26: Finance only) - the requester cannot */}
              <Field label="GL account" hint={l.glCode && SUB_EXPENSES_ARE_SAMPLE ? 'Sample code' : null}>
                {canStep('REQUESTER', 'edit_gl') ? (
                  <input className="input mono" value={l.glCode} placeholder="—" inputMode="numeric"
                    onChange={(e) => { const glCode = e.target.value.replace(/[^0-9A-Za-z-]/g, ''); put(i, { glCode, glName: glNameOf(glCode), glEdited: !def || glCode !== def.glCode }) }} />
                ) : <div className="input readonly mono">{l.glCode || '—'}</div>}
              </Field>
              <Field label="Supplier" required>
                <input className="input" value={l.supplier} readOnly={locked} onChange={(e) => put(i, { supplier: e.target.value.replace(/;/g, ',') })} placeholder="Shop / company on the invoice" />
              </Field>
              <AmountBox value={l} onChange={(p) => put(i, p)} onBlur={onAmountBlur} />
              <PayPart value={l} info={infos[i] || null} onChange={(p) => put(i, p)} />
              <Field label="Currency" required>
                <SearchSelect value={l.currency} options={LISTS.currency} disabled={locked} onChange={(currency) => put(i, { currency })} />
              </Field>
              <PayInfoRow value={l} info={infos[i] || null} onChange={(p) => put(i, p)} />
              <Field label={f.branch !== 'HO' ? 'Payment method' : 'Payment type'} required>
                <SearchSelect value={l.paymentType} options={LISTS.paymentType}
                  onChange={(paymentType) => put(i, { paymentType, ...clearPayee(f.kind, f.branch, paymentType) })} />
              </Field>
              {needsPayInfo(l.paymentType) && <PayFields value={l} onChange={(p) => put(i, p)} />}
              {bankInfo && (
                <>
                  <Field label="Payee name" required>
                    <input className="input" value={l.payeeName} onChange={(e) => put(i, { payeeName: e.target.value })} />
                  </Field>
                  <Field label="Payee's bank" required hint={BANKS_ARE_SAMPLE ? 'Sample list' : null}>
                    <SearchSelect value={l.bank} options={Object.keys(BANKS)} placeholder="Choose bank…"
                      onChange={(bank) => { const a = BANKS[bank] || []; put(i, { bank, bankAccount: a.length === 1 ? a[0] : '' }) }} />
                  </Field>
                  <Field label="Payee's bank account" required>
                    <SearchSelect value={l.bankAccount} disabled={!l.bank} options={BANKS[l.bank] || []}
                      placeholder={l.bank ? 'Choose account…' : 'Choose the bank first'} onChange={(bankAccount) => put(i, { bankAccount })} />
                  </Field>
                </>
              )}
              <Field label="Amount (in words)" className="span3">
                <div className="input readonly">{words || '—'}</div>
              </Field>
              <Field label="Description" required className="span3">
                <AutoTextarea value={l.description} onChange={(description) => put(i, { description })} placeholder="What is this line for?" />
              </Field>
            </div>
          </div>
        )
      })}
      {!locked && <button type="button" className="btn soft sm add-line" onClick={() => onChange([...lines, emptyLine(null, { ...lineDefaults, currency: lines[0]?.currency })])}><Plus size={15} />Add sub expense</button>}
      <div className="lines-total">
        <span>Total</span>
        <b className="mono">{curs.length > 1 ? 'Different currencies' : money(total, curs[0] || 'MMK')}</b>
        {curs.length === 1 && anyPart && invTotal > 0 && <small className="muted">Pay now · invoices {money(invTotal, curs[0])}</small>}
        {curs.length === 1 && total > 0 && <small className="muted">{amountInWords(total, curs[0])}</small>}
      </div>
      {curs.length > 1 && <div className="alert bad small">All lines must use one currency.</div>}
    </div>
  )
}

/* Full / Part % of the invoice, next to the Amount (user 07-Dec-26: e.g. pay 60% now, 40% later).
   value = the line (Supporting, Marketing) or the form (Supplier).
   info = { total, beforePct, beforeForms } once the AI has read the invoice (else null).
   Choosing Full / Part % sets the Amount = invoice total x %. A <div>, not a <label>: clicking the label
   text must not press the first button. */
const fmtN = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })
// Full: Amount = the invoice. Part (15-Dec-26): invoiceAmount = the invoice, Amount = invoice x % (worked out by withPayNow)
const payPatch = (value, info, payMode, payPct) => {
  const inv = info?.total ?? invoiceAmountOf(value)
  const invS = inv > 0 ? String(inv) : ''
  return payMode === 'part'
    ? { payMode, payPct, invoiceAmount: invS }
    : { payMode, payPct: '', invoiceAmount: undefined, ...(invS && { amount: invS }) }
}
/* Amount box: Full = what is paid (= the invoice); Part = the invoice amount, "Pay now" is shown under it */
function AmountBox({ value, onChange, onBlur }) {
  const part = value.payMode === 'part'
  const shown = part ? (value.invoiceAmount ?? (invoiceAmountOf(value) ? String(invoiceAmountOf(value)) : '')) : value.amount
  return (
    <Field label={part ? 'Invoice amount' : 'Amount'} required>
      <input className="input mono" type="text" inputMode="decimal" autoComplete="off" placeholder="0" value={formatAmountInput(shown)}
        onChange={(e) => onChange(part ? { invoiceAmount: cleanAmountInput(e.target.value) } : { amount: cleanAmountInput(e.target.value) })} onBlur={onBlur} />
    </Field>
  )
}
function PayPart({ value, info, onChange }) {
  const part = value.payMode === 'part'
  const raw = value.payPct ?? ''
  const pick = (payMode, payPct) => onChange(payPatch(value, info, payMode, payPct))
  const bad = part && raw !== '' && !pctOk(raw)
  return (
    <div className="field">
      <span className="field-label">Full or part{part && <b className="req">*</b>}</span>
      <div className="pay-part">
        <div className="pay-seg" role="group" aria-label="Full or part">
          <button type="button" className={!part ? 'on' : ''} onClick={() => pick('full')}>Full</button>
          <button type="button" className={part ? 'on' : ''} onClick={() => pick('part', raw)}>Part</button>
        </div>
        {part && (
          <label className="pay-pct"><input className={`input mono ${bad ? 'bad' : ''}`} inputMode="decimal" value={raw} placeholder="0" aria-label="Percent"
            onChange={(e) => pick('part', asciiDigits(e.target.value).replace(/[^0-9.]/g, ''))} />%</label>
        )}
      </div>
      {bad && <span className="field-error">More than 0, less than 100</span>}
    </div>
  )
}
/* One full-width row under the amount fields (user 07-Dec-26: show the invoice amount and the % amount):
     Invoice 45,000 × 70% = 31,500 · Paid before 50% (DPF-HO-41702) · Left 50%  [Pay 50%]
   Red when this payment + earlier payments are over 100%. Nothing before the AI has read the invoice. */
function PayInfoRow({ value, info, onChange }) {
  const part = value.payMode === 'part'
  const read = info?.total ?? null                    // what the AI read on the invoice
  const typed = part ? invoiceAmountOf(value) : 0     // what the requester typed (Part)
  if (read == null && !typed) return null
  const total = part && typed ? typed : read
  const pct = part && pctOk(value.payPct) ? Number(value.payPct) : 100
  const before = info?.beforePct || 0
  const left = Math.max(0, Math.round((100 - before) * 100) / 100)
  const over = before > 0 && before + pct > 100.5
  return (
    <div className={`span3 pay-info ${over ? 'over' : ''}`}>
      <span>Invoice <b className="mono">{fmtN(total)}</b></span>
      {part && !pctOk(value.payPct)
        ? <span>× —% = Pay now <b className="mono">—</b></span>
        : <span>× {pct}% = Pay now <b className="mono">{fmtN(Math.round(total * pct) / 100)}</b></span>}
      {read != null && part && typed && Math.abs(read - typed) >= 0.5 && <span className="pay-left">AI read {fmtN(read)}</span>}
      {before > 0 && <span>Paid before {before}% ({info.beforeForms.join(', ')})</span>}
      {before > 0 && <span className="pay-left">Left {left}%</span>}
      {before > 0 && left > 0 && Math.abs(pct - left) >= 0.01 && (
        <button type="button" className="link-btn" onClick={() => onChange(payPatch(value, info, 'part', String(left)))}>Pay {left}%</button>
      )}
    </div>
  )
}

/* Description box that wraps long text onto the next line and grows taller as you type (user 07-Dec-26).
   Starts at minRows lines; Enter still makes a new line. */
function AutoTextarea({ value, onChange, placeholder, minRows = 1 }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'                       // shrink first, so deleting text makes it smaller again
    el.style.height = `${el.scrollHeight + 2}px`   // + the 1px top and bottom border
  }, [value])
  return (
    <textarea ref={ref} className="input auto-grow" rows={minRows} value={value || ''} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)} />
  )
}

/* Payment type changed: clear the payee boxes that no longer apply (bank for Bank Transfer / Cheque, wallet for Pay) */
const clearPayee = (kind, branch, paymentType) => ({
  ...(!needsBankInfo(kind, branch, paymentType) && !needsPayInfo(paymentType) && { payeeName: '' }),
  ...(!needsBankInfo(kind, branch, paymentType) && { bank: '', bankAccount: '' }),
  ...(!needsPayInfo(paymentType) && { payService: '', payPhone: '' }),
})
/* Later payment: what the requester already typed and may change stays (payment type, payee, description) */
const EDITABLE = ['paymentType', 'payeeName', 'bank', 'bankAccount', 'payService', 'payPhone', 'description']
const mineOf = (cur) => Object.fromEntries(EDITABLE.filter((k) => String(cur?.[k] ?? '').trim()).map((k) => [k, cur[k]]))
function withMine(next, mine = {}, branch) {
  const tidy = (o) => ({ ...o, ...(mine.paymentType ? clearPayee(next.kind, branch, mine.paymentType) : {}), ...mine })
  if (!next.lines) return tidy(next)
  const l = tidy(next.lines[0])
  return { ...next, lines: [l], ...linesSummary([l]) }
}
// the requester chose less than what is left (e.g. 30% of the 50% left): keep their %
function withPct(next, pct, total) {
  if (!(pct > 0) || total == null) return next
  const p = { payMode: 'part', payPct: String(pct), invoiceAmount: String(total), amount: String(Math.round(total * pct) / 100) }
  if (!next.lines) return Number(next.payPct || 100) > pct ? { ...next, ...p } : next
  if (Number(next.lines[0].payPct || 100) <= pct) return next
  const l = { ...next.lines[0], ...p }
  return { ...next, lines: [l], ...linesSummary([l]) }
}

/* Payment type "Pay" (mobile wallet, user 07-Dec-26): Pay service (KBZPay, WavePay, CB Pay, AYA Pay ...),
   Pay phone no (Myanmar mobile, checked) and Payee name. value / onChange = the line or the form. */
function PayFields({ value, onChange }) {
  const phone = value.payPhone || ''
  const badPhone = phone.trim() !== '' && !isMyanmarMobile(phone)
  return (
    <>
      <Field label="Pay service" required>
        <SearchSelect value={value.payService || ''} placeholder="KBZPay, WavePay…" onChange={(payService) => onChange({ payService })}
          options={LISTS.payService.map((v) => ({ value: v, label: v, meta: v === 'KBZPay' ? 'KPay' : '' }))} />
      </Field>
      <Field label="Pay phone no" required error={badPhone ? 'Not a Myanmar mobile number' : null}>
        <input className={`input mono ${badPhone ? 'bad' : ''}`} inputMode="tel" value={phone} placeholder="09xxxxxxxxx"
          onChange={(e) => onChange({ payPhone: e.target.value.replace(/[^0-9+\s-]/g, '') })}
          onBlur={() => phone && onChange({ payPhone: cleanPhone(phone) })} />
      </Field>
      <Field label="Payee name" required>
        <input className="input" value={value.payeeName || ''} onChange={(e) => onChange({ payeeName: e.target.value })} />
      </Field>
    </>
  )
}

/* CC emails: several (user 05-Dec-26). Type an email and press Enter, comma, semicolon or space (or leave the box);
   pasting "a@x.com; b@y.com, c@z.com" adds them all. Each address must look like an email; the same address once only;
   x or Backspace removes one. Kept as one text "a@x.com; b@y.com" (DB: requests.cc_emails). */
const EMAIL_RE = /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/
function CcEmails({ value, onChange }) {
  const list = String(value || '').split(/\s*[;,]\s*/).filter(Boolean)
  const [text, setText] = useState('')
  const [bad, setBad] = useState([])
  const add = (raw) => {
    const parts = String(raw).split(/[\s;,]+/).map((x) => x.trim()).filter(Boolean)
    if (!parts.length) return
    const next = [...list], wrong = []
    for (const p of parts) {
      if (!EMAIL_RE.test(p)) wrong.push(p)
      else if (!next.some((x) => x.toLowerCase() === p.toLowerCase())) next.push(p)
    }
    if (next.length !== list.length) onChange(next.join('; '))
    setBad(wrong); setText(wrong.join(' '))   // a wrong one stays in the box to be fixed
  }
  return (
    <div>
      <div className={`cc-box input ${bad.length ? 'bad' : ''}`} onClick={(e) => e.currentTarget.querySelector('input')?.focus()}>
        {list.map((m) => (
          <span key={m} className="chip static">{m}
            <button type="button" aria-label={`Remove ${m}`} onClick={() => onChange(list.filter((x) => x !== m).join('; '))}><X size={12} /></button>
          </span>
        ))}
        <input value={text} placeholder={list.length ? '' : 'name@pahtama.com'}
          onChange={(e) => { const v = e.target.value; if (/[;,\s]$/.test(v)) add(v); else { setText(v); setBad([]) } }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); add(text) }
            else if (e.key === 'Backspace' && !text && list.length) onChange(list.slice(0, -1).join('; '))
          }}
          onPaste={(e) => { const t = e.clipboardData.getData('text'); if (/[;,\s]/.test(t.trim())) { e.preventDefault(); add(`${text} ${t}`) } }}
          onBlur={() => add(text)} />
      </div>
      {bad.length > 0 && <div className="field-error">Not an email: {bad.join(', ')}</div>}
    </div>
  )
}

/* Supplier name(s) (user, 01-Dec-26: several suppliers in one request). Type a name, press Enter (or leave the box)
   to add it; x removes it. Kept as one text "Shop A; Shop B" (DB: requests.supplier_name). */
function SupplierNames({ value, onChange }) {
  const list = String(value || '').split(/\s*;\s*/).filter(Boolean)
  const [text, setText] = useState('')
  const add = () => {
    const t = text.trim().replace(/;/g, ',')
    if (t && !list.some((x) => x.toLowerCase() === t.toLowerCase())) onChange([...list, t].join('; '))
    setText('')
  }
  return (
    <div className="names-box">
      {list.length > 0 && (
        <table className="names-table">
          <tbody>
            {list.map((n, i) => (
              <tr key={n}>
                <td className="nt-no">{i + 1}</td>
                <td>{n}</td>
                <td className="nt-x">
                  <button type="button" aria-label={`Remove ${n}`} onClick={() => onChange(list.filter((x) => x !== n).join('; '))}><X size={14} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <input className="input" value={text} onChange={(e) => setText(e.target.value)} onBlur={add}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
        placeholder={list.length ? 'Add another supplier' : 'Shop / company on the invoice'} />
    </div>
  )
}
