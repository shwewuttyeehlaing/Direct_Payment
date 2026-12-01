import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Receipt, Megaphone, Truck, Send, Paperclip, X, CheckCircle2, CircleDashed, Sparkles, Replace, Building2, Save, Pencil, RotateCcw } from 'lucide-react'
import { useDemo } from '../App'
import { ChainTimeline, Field, Modal, SearchSelect, Segmented, Spinner, useToast } from '../components/ui'
import AiCheckResult, { aiIssues, compare, issueSummary } from '../components/AiCheck'
import DraftsCard from '../components/DraftsCard'
import useStickySide from '../components/useStickySide'
import AiProgress, { AiProgressText } from '../components/AiProgress'
import { BRANCHES, KINDS, LISTS, amountInWords, branchName, routeFor, expenseForOptions, expenseTypeOptions, kindsFor, money, needsBankInfo,
  principalOptions, brandOptions, fixedPrincipalOf, BANKS, BANKS_ARE_SAMPLE, requestChecks, newDraftId,
  subExpenseOptions, glOf, glNameOf, SUB_EXPENSES_ARE_SAMPLE, invoiceDateCheck, BILL_TO, paidMarks } from '../data'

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

// Amount typing: keep digits and one dot (max 2 decimals); show with thousands separators
const cleanAmountInput = (s) => {
  const [int = '', ...rest] = String(s).replace(/[^\d.]/g, '').split('.')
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
  description: '', currency: 'MMK', amount: '', paymentType: '', payeeName: '', bank: '', bankAccount: '',
  requesterName: user.name, requesterPosition: user.position, department: user.department,
  ccEmails: '', attachments: [],
})

export default function NewRequest() {
  const { user, submit, patchRequest, drafts, saveDraft, deleteDraft } = useDemo()
  const toast = useToast()
  const nav = useNavigate()
  const sideRef = useStickySide()
  const fileRef = useRef(null)
  const [f, setF] = useState(() => empty(user))
  const set = (p) => setF((x) => ({ ...x, ...p }))

  const isMkt = f.kind === 'MARKETING'
  const isSup = f.kind === 'SUPPLIER'
  const isBranch = f.branch !== 'HO'
  const rt = useMemo(() => (f.kind ? routeFor(f) : { steps: [], problems: [] }),
    [f.kind, f.branch, f.expenseFor, f.expenseType, f.amount, f.currency, f.department, f.principal, f.brand])
  const route = rt.steps
  const words = amountInWords(f.amount, f.currency)


  /* Changing the form type clears the form (user, 26-Nov-26). Kept: the requester's own details and branch.
     If something is already filled in, ask first so a mis-click does not lose work. */
  const KEEP = ['kind', 'branch', 'requesterName', 'requesterPosition', 'department']
  const isFilled = () => { const e = empty(user); return Object.keys(e).some((k) => !KEEP.includes(k) && JSON.stringify(f[k]) !== JSON.stringify(e[k])) }
  const [pendingKind, setPendingKind] = useState(null)
  const [glEditing, setGlEditing] = useState(false)   // GL account box in "type a number" mode
  const applyKind = (kind) => {
    setF((x) => ({ ...empty(user), kind, branch: x.branch, requesterName: x.requesterName, requesterPosition: x.requesterPosition, department: x.department }))
    setAi({ busy: false, error: null, result: null, key: null })
    setPendingKind(null)
  }
  const pickKind = (kind) => {
    if (kind === f.kind) return
    if (f.kind && isFilled()) setPendingKind(kind)
    else applyKind(kind)
  }

  // keep the real File until Submit; then it is saved on the demo server so approvers can open and check it
  const addFiles = (list) => set({ attachments: [...f.attachments, ...Array.from(list).map((x) => ({ name: x.name, size: x.size, type: x.type, file: x }))] })

  const toBase64 = (file) => new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1])   // drop "data:...;base64,"
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })

  const filesPayload = () => Promise.all(f.attachments.map(async (a) => ({ name: a.name, type: a.type || 'application/octet-stream', data: await toBase64(a.file) })))
  const tooBig = () => f.attachments.reduce((s, a) => s + (a.size || 0), 0) > 30 * 1024 * 1024

  /* Requester AI check (optional, information only): files go to a DRAFT folder, AI compares invoice total(s) with Amount.
     Whatever the result, Submit stays allowed. The result is attached to the request so approvers see it. */
  // the AI reads the files once; the Amount is compared live (27-Nov-26), so only currency + files make a result old
  const aiKey = aiKeyOf(f.currency, f.attachments)
  const [ai, setAi] = useState({ busy: false, error: null, result: null, key: null })
  const aiStale = ai.result && ai.key !== aiKey
  const canAi = Number(f.amount) > 0 && f.attachments.length > 0
  const aiNow = ai.result && !aiStale ? ai.result : null

  // what must be filled (mirrors the * on the live forms) + no invoice marked "Paid" (27-Nov-26)
  const checks = requestChecks(f, aiNow)
  // Submit waits until the AI has read the current files (if the AI check fails, Submit is allowed)
  // Submit stays faded until the AI check of the CURRENT files is finished (user 30-Nov-26);
  // if that check failed (e.g. no internet), Submit is allowed
  const aiFailedNow = !!ai.error && ai.errKey === aiKey
  const aiPending = f.attachments.length > 0 && (ai.busy || (canAi && !aiNow && !aiFailedNow))
  const ready = checks.every((c) => c.ok) && !aiPending
  const attachedOf = (label) => String(label || '').split(' › ')[0]   // 'a.zip › b.pdf' -> the attached file 'a.zip'
  const paidFiles = new Set(paidMarks(aiNow).map((p) => attachedOf(p.file_name)))
  const dates = invoiceDateCheck(aiNow)                          // invoice date must be within one month (29-Nov-26)
  const oldFiles = new Set(dates.old.map((i) => attachedOf(i.file_name)))
  const cantRead = aiNow?.cantRead || []                          // parts the AI could not read: warn only (30-Nov-26)
  const cantReadFiles = new Set(cantRead.map((x) => attachedOf(x.file_name)))
  // one status line under Attachments; the details are in section 6 (30-Nov-26)
  const expect = { billTo: f.billTo, supplier: isSup ? f.supplier : f.supplierName, description: f.description }   // each invoice is compared with these
  const aiIss = aiIssues(aiNow, expect)
  const aiTone = aiIss.fix.length ? 'bad' : 'muted'
  // the result as saved with the request / draft: compared with the Amount at that moment (AI total kept in `sum`)
  const aiFinal = () => { const c = compare(ai.result, Number(f.amount)); return { ...ai.result, amount: c.amount, difference: c.difference, status: c.status } }
  const runIdRef = useRef(0)           // only the newest run may write its result
  const runningKeyRef = useRef(null)    // amount + files being read right now
  const runAiCheck = async () => {
    if (tooBig()) { toast('Attachments are over 30 MB in total. Please compress the PDFs.', 'bad'); return }
    const runId = ++runIdRef.current
    runningKeyRef.current = aiKey
    const mine = (state) => { if (runId === runIdRef.current) { runningKeyRef.current = null; setAi(state) } }
    setAi({ busy: true, error: null, result: null, key: null, startedAt: Date.now(), phase: 'upload' })   // startedAt/phase: progress bar
    try {
      const draftId = `DRAFT-${Date.now().toString(36).toUpperCase()}`
      const up = await fetch(`/api/files/${draftId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: await filesPayload() }) })
      if (!up.ok) throw new Error((await up.json().catch(() => ({}))).error || `Upload failed (${up.status})`)
      if (runId === runIdRef.current) setAi((x) => ({ ...x, phase: 'read' }))
      const res = await fetch('/api/check-invoice', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formId: draftId, form: { amount: Number(f.amount), currency: f.currency } }) })
      const body = await res.json().catch(() => ({ error: `AI check failed (${res.status})` }))
      if (!res.ok) throw new Error(body.error || `AI check failed (${res.status})`)
      if (runId === runIdRef.current) { setAi((x) => ({ ...x, phase: 'done' })); await new Promise((r) => setTimeout(r, 500)) }   // show 100 %
      mine({ busy: false, error: null, result: { ...body, checkedBy: `${f.requesterName} (requester, before submit)`, byRequester: true }, key: aiKey })
    } catch (e) {
      mine({ busy: false, error: e.message, errKey: aiKey, result: null, key: null })
    }
  }

  /* Automatic AI check (user, 27-Nov-26): runs by itself 1.5 s after the files change (several files added
     one after another count as one batch), when the currency changes, and when the user leaves the Amount box
     with a new amount. Skipped when this exact amount + files was already checked or is being read. */
  const latest = useRef({})
  latest.current = { aiKey, aiResultKey: ai.key, canAi, loadingDraft: false, run: runAiCheck }   // loadingDraft is set below
  const autoCheck = () => {
    const l = latest.current
    if (!l.canAi || l.loadingDraft || l.aiResultKey === l.aiKey || runningKeyRef.current === l.aiKey) return
    l.run()
  }
  const filesKey = f.attachments.map((a) => `${a.name}:${a.size}`).join(',')
  useEffect(() => {
    if (!f.attachments.length) return undefined
    const t = setTimeout(autoCheck, 1500)
    return () => clearTimeout(t)
  }, [filesKey, f.currency])

  const [sending, setSending] = useState(false)
  const send = async () => {
    if (tooBig()) { toast('Attachments are over 30 MB in total. Please compress the PDFs.', 'bad'); return }
    setSending(true)
    const created = submit({ ...f, amount: Number(f.amount), amountText: words,
      attachments: f.attachments.map(({ name, size, type }) => ({ name, size, type })),
      ...(ai.result && !aiStale && { aiCheck: aiFinal() }) })
    try {
      const files = await filesPayload()
      const res = await fetch(`/api/files/${encodeURIComponent(created.formId)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files }) })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`)
      patchRequest(created.formId, { filesSaved: true })
      toast(`${created.formId} submitted — now with ${created.steps[0].approverName}`)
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
      saveDraft({ draftId: id, form: { ...f, attachments: f.attachments.map(({ name, size, type }) => ({ name, size, type })) },
        aiCheck: ai.result && !aiStale ? aiFinal() : null })
      toast(`Draft saved${checks.every((c) => c.ok) ? ' — ready to submit' : ''}`)
      startNew()                               // the draft is in the Drafts card; the form is ready for the next one
    } catch (e) {
      toast(`Draft not saved: ${e.message}`, 'bad')
    }
    setSending(false)
  }

  // open a saved draft (/new?draft=DFT-...): fields from the draft, files fetched back from the demo server
  const [params] = useSearchParams()
  const [draftId, setDraftId] = useState(null)
  const [loadingDraft, setLoadingDraft] = useState(false)
  latest.current.loadingDraft = loadingDraft   // no automatic AI check while a draft's files are still loading
  useEffect(() => {
    const id = params.get('draft')
    if (!id && draftId) {                     // left the draft with the "New request" menu: start a clean form
      setF(empty(user)); setDraftId(null); setAi({ busy: false, error: null, result: null, key: null }); return
    }
    const d = id && drafts.find((x) => x.draftId === id)
    if (!d || d.draftId === draftId) return
    setDraftId(d.draftId)
    setF({ ...empty(user), ...d.form, attachments: [] })
    setLoadingDraft(true)
    ;(async () => {
      try {
        const { files = [] } = await (await fetch(`/api/files/${encodeURIComponent(d.draftId)}`)).json()
        const loaded = await Promise.all(files.map(async (m) => {
          const blob = await (await fetch(`/api/files/${encodeURIComponent(d.draftId)}/${encodeURIComponent(m.name)}`)).blob()
          const file = new File([blob], m.original || m.name, { type: m.type })
          return { name: file.name, size: file.size, type: file.type, file }
        }))
        setF((x) => ({ ...x, attachments: loaded }))
        if (d.aiCheck) setAi({ busy: false, error: null, result: d.aiCheck,
          key: aiKeyOf(d.form.currency, loaded) })
      } catch {
        toast('The draft opened, but its files could not be loaded. Please add them again.', 'bad')
      }
      setLoadingDraft(false)
    })()
  }, [params, drafts]) // eslint-disable-line react-hooks/exhaustive-deps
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
            <h2 className="hero-title">{f.kind ? `${KINDS[f.kind].label} · ${branchName(f.branch)}` : 'New direct payment request'}</h2>
          </div>
          <div className="id-cards">
            <div className="id-card"><Building2 size={15} /><div><small>Raised from</small><b>{branchName(f.branch)}</b></div></div>
            <div className="id-card"><Replace size={15} /><div><small>Form number</small><b className="mono">{f.kind ? `${KINDS[f.kind].prefix}-${f.branch}-…` : '—'}</b></div></div>
          </div>
        </div>

        <Section n="1" title="Choose form type">
          <div className={`channel-grid kinds n${kindsFor(f.branch).length}`}>
            {kindsFor(f.branch).map((k) => {
              const m = KINDS[k]
              const Icon = KIND_ICONS[k]
              const on = f.kind === k
              return (
                <button type="button" key={k} className={`channel-card tone-${m.tone} ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => pickKind(k)}>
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
                    <Field label="Payment for" required><SearchSelect value={f.paymentFor} options={LISTS.paymentFor} onChange={(paymentFor) => set({ paymentFor })} /></Field>
                    <Field label="Supplier name" required>
                      <SearchSelect value={f.supplier} options={LISTS.suppliers} onChange={(supplier) => set({ supplier })} placeholder="Search supplier…" />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label="Expense for" required><SearchSelect value={f.expenseFor} options={expenseForOptions(f.kind, f.branch)}
                      onChange={(expenseFor) => set({ expenseFor, expenseType: '', principal: '', brand: '', subExpense: '', glCode: '', glName: '', glEdited: false })} /></Field>
                    <Field label="Expense type" required>
                      <SearchSelect value={f.expenseType} disabled={!f.expenseFor} placeholder={f.expenseFor ? 'Select…' : 'Choose Expense For first'}
                        options={expenseTypeOptions(f.kind, f.branch, f.expenseFor)}
                        onChange={(expenseType) => {
                          // Doca / Sponsorship / New Product Sample have one fixed "principal" in the rules
                          const fx = isMkt ? fixedPrincipalOf(f.expenseFor, expenseType) : null
                          set({ expenseType, subExpense: '', glCode: '', glName: '', glEdited: false, ...(isMkt && { principal: fx?.principal || '', brand: fx?.brand || '' }) })
                        }} />
                    </Field>
                    {/* Sub expense -> GL account (Expense For + Expense type + Sub expense). Always shown like a normal box
                        (user, 27-Nov-26); greyed out until Expense type is chosen, like Expense type waits for Expense For. */}
                    {(() => {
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
                {isMkt && (() => {
                  const fx = fixedPrincipalOf(f.expenseFor, f.expenseType)
                  return fx ? (
                    <>
                      <Field label="Principal name"><div className="input readonly">{fx.principal}</div></Field>
                      <Field label="Brand"><div className="input readonly">{fx.brand}</div></Field>
                    </>
                  ) : (
                    <>
                      <Field label="Principal name" required>
                        <SearchSelect value={f.principal} disabled={!f.expenseFor} options={principalOptions(f.expenseFor)}
                          onChange={(principal) => { const b = brandOptions(f.expenseFor, principal); set({ principal, brand: b.length === 1 ? b[0] : '' }) }}
                          placeholder={f.expenseFor ? 'Search principal…' : 'Choose Expense For first'} />
                      </Field>
                      <Field label="Brand" required>
                        <SearchSelect value={f.brand} disabled={!f.principal} placeholder={f.principal ? 'Select…' : 'Choose the principal first'} options={brandOptions(f.expenseFor, f.principal)} onChange={(brand) => set({ brand })} />
                      </Field>
                    </>
                  )
                })()}
                {isMkt && (
                  <>
                    <Field label="Charged to" required className="span3">
                      <Segmented value={f.budgetSource} options={LISTS.budgetSource} onChange={(budgetSource) => set({ budgetSource })} />
                    </Field>
                  </>
                )}
                {/* the AI checks every invoice against these two (30-Nov-26) */}
                <Field label="Bill to" required>
                  <SearchSelect value={BILL_TO.includes(f.billTo) ? f.billTo : ''} options={BILL_TO} onChange={(billTo) => set({ billTo })} placeholder="Company on the invoice" />
                </Field>
                {!isSup && (
                  <Field label="Supplier name(s)" required className="span3">
                    <SupplierNames value={f.supplierName} onChange={(supplierName) => set({ supplierName })} />
                  </Field>
                )}
                <Field label="Description" required className="span3">
                  <textarea className="input" rows={3} value={f.description} onChange={(e) => set({ description: e.target.value })}
                    placeholder={isMkt ? 'Please add a description and budget code.' : 'What is this payment for?'} />
                </Field>
              </div>
            </Section>

            <Section n="3" title="Amount">
              <div className="grid g3">
                <Field label="Currency" required>
                  <SearchSelect value={f.currency} options={LISTS.currency} onChange={(currency) => set({ currency })} />
                </Field>
                <Field label="Amount" required>
                  {/* plain text box: no up/down arrows, mouse wheel does not change it; shows 1,200,000 */}
                  <input className="input mono" type="text" inputMode="decimal" autoComplete="off"
                    value={formatAmountInput(f.amount)} placeholder="0"
                    onChange={(e) => set({ amount: cleanAmountInput(e.target.value) })} onBlur={autoCheck} />
                </Field>
                {!isSup && (
                  <Field label={isBranch && !isMkt ? 'Payment method' : 'Payment type'} required>
                    <SearchSelect value={f.paymentType} options={LISTS.paymentType}
                      onChange={(paymentType) => set({ paymentType,
                        ...(!needsBankInfo(f.kind, f.branch, paymentType) && { payeeName: '', bank: '', bankAccount: '' }) })} />
                  </Field>
                )}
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
              </div>
            </Section>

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
                <Field label="CC emails">
                  <input className="input" value={f.ccEmails} onChange={(e) => set({ ccEmails: e.target.value })} placeholder="name@pahtama.com; …" />
                </Field>
                <Field label="Attachments" required>
                  <div className="files">
                    {f.attachments.map((a, i) => (
                      <div key={i} className={`file ${paidFiles.has(a.name) || oldFiles.has(a.name) ? 'paid' : ''}`}><Paperclip size={15} /><span className="grow">{a.name}</span>
                        {paidFiles.has(a.name) && <span className="pill bad">Paid</span>}
                        {oldFiles.has(a.name) && <span className="pill bad">Over 1 month</span>}
                        {cantReadFiles.has(a.name) && <span className="pill warn">Check by hand</span>}
                        <button type="button" className="icon-btn" aria-label="Remove file" onClick={() => set({ attachments: f.attachments.filter((_, k) => k !== i) })}><X size={14} /></button></div>
                    ))}
                    <button type="button" className="btn soft sm" onClick={() => fileRef.current?.click()}><Paperclip size={15} />Add files</button>
                    <input ref={fileRef} type="file" multiple hidden accept=".pdf,image/*,.xlsx,.xls,.zip,.msg"
                      onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
                  </div>
                  {f.attachments.length > 0 && (
                    <a href="#ai-section" className={`ai-mini small ${aiTone}`} onClick={(e) => { e.preventDefault(); document.getElementById('ai-section')?.scrollIntoView({ behavior: 'smooth' }) }}>
                      {ai.busy ? <><Spinner /> <AiProgressText startedAt={ai.startedAt} files={f.attachments.length} phase={ai.phase} /></>
                        : !canAi ? <><Sparkles size={13} /> Enter the Amount for the AI check</>
                        : ai.error ? <><Sparkles size={13} /> AI check failed</>
                        : aiNow ? <><Sparkles size={13} /> AI check: {issueSummary(aiIss) || 'no problems'}</>
                        : <><Sparkles size={13} /> AI check starting…</>}
                    </a>
                  )}
                </Field>
              </div>
            </Section>

            <Section n="6" title="AI check" id="ai-section"
              aside={<button type="button" className="btn soft" disabled={!canAi || ai.busy} onClick={runAiCheck}
                title={canAi ? 'Read the attachments with AI' : 'Enter the Amount and add at least one file first'}>
                {ai.busy ? <Spinner /> : <Sparkles size={16} />}{ai.result ? 'Check again' : 'Check with AI'}</button>}>
              {ai.busy && <AiProgress startedAt={ai.startedAt} files={f.attachments.length} phase={ai.phase} />}
              {ai.error && <div className="alert bad small">{ai.error}</div>}
              {aiStale && <div className="alert warn small">Files or currency changed — this result is old.</div>}
              {ai.result && <AiCheckResult result={ai.result} amount={Number(f.amount)} expect={expect}
                onEditSum={aiStale ? undefined : (v) => setAi((x) => ({ ...x, result: { ...x.result, sumEdited: v, sumEditedBy: v == null ? undefined : f.requesterName } }))} />}
            </Section>
          </>
        )}

        <div className="action-bar">
          <span className="muted small">{ready ? 'Ready to submit' : aiPending && checks.every((c) => c.ok) ? 'AI is checking…' : (() => { const n = checks.filter((c) => !c.ok).length; return `${n} ${n === 1 ? 'thing' : 'things'} left` })()}</span>
          <div className="grow" />
          <button type="button" className="btn ghost" onClick={startNew}><X size={16} />{draftId ? 'Close draft' : 'Clear'}</button>
          <button type="button" className="btn soft" disabled={!f.kind || sending || loadingDraft} onClick={saveAsDraft}
            title="Keep it and submit later — alone or together with other drafts"><Save size={16} />{draftId ? 'Save draft' : 'Save as draft'}</button>
          <button type="button" className="btn primary" disabled={!ready || sending || loadingDraft} onClick={send}
            title={aiPending ? 'Waiting for the AI check' : undefined}>{sending ? <Spinner /> : <Send size={16} />}Submit</button>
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
            <div className="side-title">Approval route {rt.tier && <span className="pill neutral" title={rt.tier.label}>{rt.tier.tier} · {rt.tier.label}</span>}</div>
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
              <div><span>Files</span><b className="mono">{f.attachments.length}</b></div>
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
