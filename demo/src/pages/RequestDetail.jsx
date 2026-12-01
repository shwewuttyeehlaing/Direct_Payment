import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Check, X, Paperclip, Printer, MessageSquare, Sparkles, ExternalLink } from 'lucide-react'
import { useDemo } from '../App'
import { ChainTimeline, Modal, Spinner, StatusPill, useToast } from '../components/ui'
import AiCheckResult, { HumanCheckPill } from '../components/AiCheck'
import AiProgress from '../components/AiProgress'
import useStickySide from '../components/useStickySide'
import { KINDS, branchName, currencyName, daysSince, fmtDateTime, money } from '../data'

function KV({ k, v, mono }) {
  return <div className="kv"><span>{k}</span><b className={mono ? 'mono' : ''}>{v || '—'}</b></div>
}

export default function RequestDetail() {
  const { formId } = useParams()
  const { user, requests, decide, patchRequest } = useDemo()
  const toast = useToast()
  const nav = useNavigate()
  const sideRef = useStickySide()
  const [decision, setDecision] = useState(null)
  const [comment, setComment] = useState('')
  const [ai, setAi] = useState({ busy: false, error: null })
  const r = requests.find((x) => x.formId === formId)

  // Approver: read the saved attachments with AI and compare the invoice total(s) with the Amount
  const runAiCheck = async () => {
    setAi({ busy: true, error: null, startedAt: Date.now() })
    try {
      const res = await fetch('/api/check-invoice', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formId: r.formId, form: { amount: r.amount, currency: r.currency } }) })
      const body = await res.json().catch(() => ({ error: `AI check failed (${res.status})` }))
      if (!res.ok) throw new Error(body.error || `AI check failed (${res.status})`)
      patchRequest(r.formId, { aiCheck: { ...body, checkedBy: user.name } })
      setAi({ busy: false, error: null })
    } catch (e) {
      setAi({ busy: false, error: e.message })
    }
  }
  // button at the top: run the check and jump down to the result
  const checkFromTop = () => {
    document.getElementById('ai-check')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    runAiCheck()
  }
  if (!r) return <div className="page"><div className="alert bad">Request {formId} not found.</div></div>

  const k = KINDS[r.kind]
  const pending = r.steps.find((s) => s.status === 'PENDING')
  const canDecide = user.isApprover && r.status === 'IN_APPROVAL' && pending
  const isCashier = pending?.role === 'Cashier'

  const confirm = () => {
    decide(r.formId, decision === 'APPROVE', comment.trim())
    toast(decision === 'APPROVE' ? (isCashier ? `${r.formId} marked as paid` : `${r.formId} approved`) : `${r.formId} rejected`, decision === 'APPROVE' ? 'good' : 'bad')
    setDecision(null); setComment('')
  }

  return (
    <div className="detail">
      <div className="detail-main">
        <div className={`detail-hero tone-${k.tone}`}>
          <div className="dh-tools">
            <button className="btn ghost sm" onClick={() => nav(-1)}><ArrowLeft size={15} />Back</button>
            <button className="btn ghost sm" onClick={() => window.print()}><Printer size={15} />Print</button>
          </div>
          <div className="dh-row">
            <div>
              <div className="dh-ids"><span className="mono">{r.formId}</span><StatusPill status={r.status} /><span className={`chan-badge tone-${k.tone}`}>{k.label}</span>{user.isApprover && r.aiCheck?.needsHumanValidation && <HumanCheckPill />}</div>
              <h2>{r.kind === 'SUPPLIER' ? r.supplier : r.kind === 'MARKETING' ? `${r.principal} · ${r.brand}` : [r.expenseType, r.subExpense].filter(Boolean).join(' · ') || 'Supporting'}</h2>
              <div className="muted">{branchName(r.branch)} · {r.requesterName} · {r.department} · submitted {daysSince(r.submittedAt)} days ago</div>
            </div>
            <div className="dh-cost"><small>Amount</small><b className="mono">{money(r.amount, r.currency)}</b>
              <small>{r.amountText}</small></div>
          </div>
          {canDecide && (
            <div className="decide-bar">
              <span><b>Waiting for you</b> · {pending.role}</span>
              <div className="grow" />
              {r.filesSaved && <button className="btn soft" disabled={ai.busy} onClick={checkFromTop}>
                {ai.busy ? <Spinner /> : <Sparkles size={16} />}Check with AI</button>}
              <button className="btn danger-soft" onClick={() => setDecision('REJECT')}><X size={16} />Reject</button>
              <button className="btn success" onClick={() => setDecision('APPROVE')}><Check size={16} />{isCashier ? 'Mark as paid' : 'Approve'}</button>
            </div>
          )}
        </div>

        <section className="card section">
          <h3 className="h3">Payment details</h3>
          <div className="kv-grid">
            {r.kind === 'SUPPLIER'
              ? <><KV k="Payment for" v={r.paymentFor} /><KV k="Supplier" v={r.supplier} /></>
              : <><KV k="Expense for" v={r.expenseFor} /><KV k="Expense type" v={r.expenseType} />
                  {r.subExpense && <><KV k="Sub expense" v={r.subExpense} /><KV k="GL account" v={<><span className="mono">{r.glCode}</span>{r.glEdited && <span className="pill warn" style={{ marginLeft: 6 }}>changed by requester</span>}</>} /></>}</>}
            <KV k="Bill to" v={r.billTo} />{r.kind !== 'SUPPLIER' && <KV k="Supplier name(s)" v={r.supplierName} />}
            {r.kind !== 'SUPPLIER' && <KV k="Payment type" v={r.paymentType} />}
            {(r.bank || r.payeeName || r.bankAccountNo) && <><KV k="Payee name" v={r.payeeName} />
              <KV k="Payee's bank" v={r.bank} /><KV k="Payee's bank account" v={r.bankAccount || r.bankAccountNo} mono={!r.bankAccount} /></>}
            <KV k="Currency" v={currencyName(r.currency)} /><KV k="Amount" v={money(r.amount, r.currency)} mono />
            <KV k="Form number" v={r.formId} mono />
          </div>
          {r.description && <div className="note"><MessageSquare size={15} />{r.description}</div>}
        </section>

        {r.kind === 'MARKETING' && (
          <section className="card section">
            <h3 className="h3">Marketing</h3>
            <div className="kv-grid">
              <KV k="Principal" v={r.principal} /><KV k="Brand" v={r.brand} /><KV k="Charged to" v={r.budgetSource} />
            </div>
          </section>
        )}

        <section className="card section">
          <h3 className="h3">Requester</h3>
          <div className="kv-grid">
            <KV k="Name" v={r.requesterName} /><KV k="Position" v={r.requesterPosition} /><KV k="Department" v={r.department} />
            <KV k="Branch" v={branchName(r.branch)} /><KV k="Submitted" v={fmtDateTime(r.submittedAt)} /><KV k="CC" v={r.ccEmails} />
          </div>
        </section>

        <section className="card section">
          <h3 className="h3">Attachments</h3>
          {r.attachments?.length ? (
            <div className="files">{r.attachments.map((a, i) => r.filesSaved
              ? <a key={i} className="file link" href={`/api/files/${encodeURIComponent(r.formId)}/${encodeURIComponent(a.name)}`} target="_blank" rel="noreferrer">
                  <Paperclip size={15} /><span className="grow">{a.name}</span><ExternalLink size={14} /></a>
              : <div key={i} className="file"><Paperclip size={15} /><span className="grow">{a.name}</span></div>)}</div>
          ) : <p className="muted small">No files</p>}
          {r.attachments?.length > 0 && !r.filesSaved && <p className="muted small">Sample files (not stored)</p>}
        </section>

        {/* Approvers only: AI reads the invoices and compares the total with the Amount. Information only. */}
        {user.isApprover && (
          <section className="card section" id="ai-check">
            <div className="section-head">
              <div className="grow"><h3 className="h3">AI check</h3></div>
              <button className="btn soft" disabled={!r.filesSaved || ai.busy} onClick={runAiCheck}
                title={r.filesSaved ? 'Read the attachments with AI' : 'No stored files to check'}>
                {ai.busy ? <Spinner /> : <Sparkles size={16} />}{r.aiCheck ? 'Check again' : 'Check with AI'}
              </button>
            </div>
            {ai.busy && <AiProgress startedAt={ai.startedAt} files={r.attachments?.length || 1} phase="read" />}
            {ai.error && <div className="alert bad">{ai.error}</div>}
            {r.aiCheck && <AiCheckResult result={r.aiCheck} amount={r.amount} expect={{ billTo: r.billTo, supplier: r.kind === 'SUPPLIER' ? r.supplier : r.supplierName, description: r.description || '' }}
              onEditSum={canDecide ? (v) => patchRequest(r.formId, { aiCheck: { ...r.aiCheck, sumEdited: v, sumEditedBy: v == null ? undefined : user.name } }) : undefined} />}
            {!r.aiCheck && !ai.busy && !ai.error && <p className="muted small">{r.filesSaved ? 'Not checked yet' : 'No stored files to check'}</p>}
          </section>
        )}
      </div>

      <aside className="builder-side" ref={sideRef}>
        <div className="card side-card">
          <div className="side-title">Approval flow</div>
          <ChainTimeline steps={r.steps} />
        </div>
        <div className="card side-card">
          <div className="side-title">History</div>
          <ol className="history">
            {r.history.slice().reverse().map((h, i) => (
              <li key={i}><b>{h.action}</b> · {h.by}<small className="muted">{fmtDateTime(h.at)}{h.comment ? ` — ${h.comment}` : ''}</small></li>
            ))}
          </ol>
        </div>
      </aside>

      <Modal open={!!decision} onClose={() => setDecision(null)}
        title={decision === 'APPROVE' ? `${isCashier ? 'Mark as paid' : 'Approve'} ${r.formId}?` : `Reject ${r.formId}?`}
        footer={<><button className="btn ghost" onClick={() => setDecision(null)}>Cancel</button>
          <button className={`btn ${decision === 'APPROVE' ? 'success' : 'danger'}`} disabled={decision === 'REJECT' && !comment.trim()} onClick={confirm}>
            {decision === 'APPROVE' ? <Check size={16} /> : <X size={16} />}{decision === 'APPROVE' ? (isCashier ? 'Mark as paid' : 'Approve') : 'Reject'}</button></>}>
        <label className="field"><span className="field-label">{decision === 'REJECT' ? 'Reason' : 'Remarks'}{decision === 'REJECT' && <b className="req">*</b>}</span>
          <textarea className="input" rows={3} autoFocus value={comment} onChange={(e) => setComment(e.target.value)}
            placeholder={decision === 'REJECT' ? 'Why is this rejected?' : 'Optional'} /></label>
      </Modal>
    </div>
  )
}
