import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { useDemo } from '../App'
import { Modal } from './ui'
import { writeXlsx, download } from '../lib/xlsx'
import { KINDS, BRANCHES, STATUS_META, exportScope, EXPORT_SCOPE_LABEL, requestsForExport, exportFilter,
  EXPORT_COLUMNS, exportRows, EXPORT_STEP_COLUMNS, exportStepRows } from '../data'

/* Export to Excel (user, 08-Dec-26): every user; what they get depends on who they are (exportScope in data.js) */
export default function ExportButton({ start = {} }) {
  const { user, requests } = useDemo()
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ from: '', to: '', status: '', kind: '', branch: '', expenseType: '' })
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const scope = exportScope(user)
  const mine = useMemo(() => requestsForExport(requests, user), [requests, user])
  const list = exportFilter(mine, f)
  const rows = exportRows(list)
  const types = [...new Set(mine.map((r) => r.expenseType).filter(Boolean))].sort()
  const branches = BRANCHES.filter((b) => mine.some((r) => r.branch === b.value))

  const openIt = () => { setF((x) => ({ ...x, status: start.status || '', kind: start.kind || '' })); setOpen(true) }
  const save = () => {
    const blob = writeXlsx([
      { name: 'Requests', bold: true, rows: [EXPORT_COLUMNS, ...rows],
        widths: EXPORT_COLUMNS.map((c) => (/Description|reason|Requester|Supplier|Waiting/.test(c) ? 30 : c.length > 14 ? 18 : 14)) },
      { name: 'Approvals', bold: true, rows: [EXPORT_STEP_COLUMNS, ...exportStepRows(list)], widths: [16, 6, 20, 28, 12, 24, 18, 30] },
    ])
    const today = new Date().toISOString().slice(0, 10)
    download(blob, `DirectPayment_${f.from || 'start'}_to_${f.to || today}.xlsx`)
    setOpen(false)
  }

  return (
    <>
      <button className="btn soft" onClick={openIt}><Download size={16} />Export</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Export to Excel" subtitle={`${EXPORT_SCOPE_LABEL[scope]} (${mine.length})`}
        footer={<><button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn primary" disabled={!list.length} onClick={save}><Download size={16} />Download</button></>}>
        <div className="export-grid">
          <label className="field"><span className="field-label">Submitted from</span>
            <input type="date" className="input" value={f.from} max={f.to || undefined} onChange={set('from')} /></label>
          <label className="field"><span className="field-label">Submitted to</span>
            <input type="date" className="input" value={f.to} min={f.from || undefined} onChange={set('to')} /></label>
          <label className="field"><span className="field-label">Status</span>
            <select className="input" value={f.status} onChange={set('status')}><option value="">All</option>
              {['IN_APPROVAL', 'PAID', 'REJECTED', 'CANCELLED'].map((s) => <option key={s} value={s}>{STATUS_META[s]?.label || s}</option>)}</select></label>
          <label className="field"><span className="field-label">Form type</span>
            <select className="input" value={f.kind} onChange={set('kind')}><option value="">All</option>
              {Object.entries(KINDS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}</select></label>
          <label className="field"><span className="field-label">Branch</span>
            <select className="input" value={f.branch} onChange={set('branch')}><option value="">All</option>
              {branches.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}</select></label>
          <label className="field"><span className="field-label">Expense type</span>
            <select className="input" value={f.expenseType} onChange={set('expenseType')}><option value="">All</option>
              {types.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        </div>
        <p className="muted small export-count">{list.length} requests · {rows.length} rows</p>
      </Modal>
    </>
  )
}
