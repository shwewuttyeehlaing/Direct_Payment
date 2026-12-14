/* Drafts card on the New request page, under "Approval route" (user, 30-Nov-26: drafts on the same page, not a new page).
   Open a draft into the form, delete it, or tick the ready ones and submit them together
   (each becomes its own request with its own form number and route). */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, CircleAlert, Pencil, Send, Trash2 } from 'lucide-react'
import { useDemo } from '../App'
import { Modal, Spinner, useToast } from './ui'
import { money, requestChecks, invoicePaymentsIn } from '../data'

const titleOf = (f) => (f.kind === 'SUPPLIER' ? f.supplier : f.kind === 'MARKETING' ? [f.principal, f.brand].filter(Boolean).join(' · ')
  : [f.expenseType, f.subExpense].filter(Boolean).join(' · ')) || 'Not chosen yet'

/* openId = the draft open in the form now · onOpen(draft) · onSubmitted(ids) = drafts that became requests */
export default function DraftsCard({ openId, onOpen, onSubmitted }) {
  const { drafts, requests, deleteDraft, submitDraft } = useDemo()
  const paidBefore = invoicePaymentsIn(requests)   // part payments: a draft may not pay more than what is left
  const toast = useToast()
  const [picked, setPicked] = useState([])
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null)
  const [toDelete, setToDelete] = useState(null)

  const rows = drafts.map((d) => {
    const missing = requestChecks(d.form, d.aiCheck, paidBefore).filter((c) => !c.ok).map((c) => c.k)
    return { d, ready: missing.length === 0, missing }
  })
  const readyIds = rows.filter((r) => r.ready).map((r) => r.d.draftId)
  const chosen = picked.filter((id) => readyIds.includes(id))
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  const submitSelected = async () => {
    setBusy(true)
    const results = []
    for (const r of rows.filter((x) => chosen.includes(x.d.draftId))) {     // one after another: each gets its own number
      try { results.push({ ...(await submitDraft(r.d)), ok: true, draftId: r.d.draftId }) }
      catch (e) { results.push({ ok: false, draftId: r.d.draftId, error: e.message }) }
    }
    setBusy(false); setPicked([]); setDone(results)
    onSubmitted?.(results.filter((x) => x.ok).map((x) => x.draftId))
    toast(`${results.filter((x) => x.ok).length} request(s) submitted`)
  }

  return (
    <div className="card side-card">
      <div className="side-title">Drafts {drafts.length > 0 && <span className="pill neutral">{drafts.length}</span>}</div>

      {done && (
        <div className="dc-done small">
          {done.map((x, i) => x.ok
            ? <div key={i}><CheckCircle2 size={13} /> <Link to={`/requests/${x.created.formId}`} className="mono">{x.created.formId}</Link> · {money(x.created.amount, x.created.currency)}{!x.filesOk && <b className="warn-text"> · files not moved</b>}</div>
            : <div key={i} className="warn-text">{x.draftId}: not submitted — {x.error}</div>)}
          <button type="button" className="btn ghost sm" onClick={() => setDone(null)}>OK</button>
        </div>
      )}

      {!rows.length ? <p className="muted small">No drafts</p> : (
        <>
          <div className="dc-list">
            {rows.map(({ d, ready, missing }) => (
              <div key={d.draftId} className={`dc-row ${chosen.includes(d.draftId) ? 'picked' : ''} ${d.draftId === openId ? 'open' : ''}`}>
                <input type="checkbox" aria-label="Select draft" disabled={!ready || busy} checked={chosen.includes(d.draftId)}
                  onChange={() => toggle(d.draftId)} title={ready ? 'Select to submit' : 'Not ready'} />
                <div className="dc-main">
                  <b className="dc-title">{titleOf(d.form)}</b>
                  <span className="dc-meta">{Number(d.form.amount) > 0 ? money(Number(d.form.amount), d.form.currency) : 'No amount'} · {d.form.attachments?.length || 0} file(s)</span>
                  {d.draftId === openId
                    ? <span className="dc-state open">Open in the form</span>
                    : ready
                      ? <span className="dc-state ok"><CheckCircle2 size={12} />Ready</span>
                      : <span className="dc-state todo" title={missing.join(', ')}><CircleAlert size={12} />Missing: {missing.join(', ')}</span>}
                </div>
                <div className="dc-actions">
                  <button type="button" className="icon-btn" disabled={busy || d.draftId === openId} onClick={() => onOpen(d)} aria-label="Open draft" title="Open"><Pencil size={14} /></button>
                  <button type="button" className="icon-btn" disabled={busy} onClick={() => setToDelete(d)} aria-label="Delete draft" title="Delete"><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
          <div className="dc-foot">
            <label className="check-all small">
              <input type="checkbox" disabled={!readyIds.length || busy} checked={readyIds.length > 0 && chosen.length === readyIds.length}
                onChange={(e) => setPicked(e.target.checked ? readyIds : [])} />
              All ready ({readyIds.length})
            </label>
            <button type="button" className="btn primary sm" disabled={!chosen.length || busy} onClick={submitSelected}>
              {busy ? <Spinner /> : <Send size={14} />}Submit ({chosen.length})</button>
          </div>
        </>
      )}

      <Modal open={!!toDelete} onClose={() => setToDelete(null)} title="Delete this draft?" subtitle="This cannot be undone."
        footer={<><button className="btn ghost" onClick={() => setToDelete(null)}>Cancel</button>
          <button className="btn danger" onClick={() => { deleteDraft(toDelete.draftId); setPicked((p) => p.filter((x) => x !== toDelete.draftId)); onSubmitted?.(toDelete.draftId === openId ? [openId] : []); setToDelete(null); toast('Draft deleted') }}>
            <Trash2 size={16} />Delete</button></>}>
        <p className="small">{toDelete && `${titleOf(toDelete.form)} · ${Number(toDelete.form.amount) > 0 ? money(Number(toDelete.form.amount), toDelete.form.currency) : 'no amount'}`}</p>
      </Modal>
    </div>
  )
}
