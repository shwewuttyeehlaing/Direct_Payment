import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileSearch, Search } from 'lucide-react'
import { useDemo } from '../App'
import { Empty, Progress, Segmented, StatusPill } from '../components/ui'
import ExportButton from '../components/ExportButton'
import { KINDS, branchName, daysSince, fmtDate, money, invoicePaymentsIn, leftToPay } from '../data'

export default function MyRequests({ all }) {
  const { user, requests } = useDemo()
  const [tab, setTab] = useState('ALL')
  const [kind, setKind] = useState('ANY')
  const [q, setQ] = useState('')

  const rows = useMemo(() => (all ? requests : requests.filter((r) => r.requesterId === user.id)), [all, requests, user.id])
  // "Left to pay" tab (user 15-Dec-26): part-paid invoices, for requesters (they use "Pay the rest")
  const left = useMemo(() => {
    if (user.isApprover) return new Map()
    const allPaid = invoicePaymentsIn(requests)
    return new Map(rows.map((r) => [r.formId, leftToPay(r, allPaid, true)]).filter(([, x]) => x.length))
  }, [rows, requests, user.isApprover])
  const inTab = (r, s) => (s === 'ALL' || (s === 'LEFT' ? left.has(r.formId) : r.status === s))
  const list = rows.filter((r) => inTab(r, tab) && (kind === 'ANY' || r.kind === kind) &&
    (!q || `${r.formId} ${r.description} ${r.supplier || ''} ${r.principal || ''} ${r.expenseType || ''} ${r.requesterName}`.toLowerCase().includes(q.toLowerCase())))
  const count = (s) => rows.filter((r) => inTab(r, s)).length

  return (
    <div className="page">
      <div className="toolbar">
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'ALL', label: `All ${count('ALL')}` }, { value: 'IN_APPROVAL', label: `In approval ${count('IN_APPROVAL')}` },
          { value: 'PAID', label: `Paid ${count('PAID')}` }, { value: 'REJECTED', label: `Rejected ${count('REJECTED')}` },
          { value: 'CANCELLED', label: `Cancelled ${count('CANCELLED')}` },
          ...(user.isApprover ? [] : [{ value: 'LEFT', label: `Left to pay ${count('LEFT')}` }])]} />
        <Segmented value={kind} onChange={setKind} options={[{ value: 'ANY', label: 'Any type' },
          ...Object.entries(KINDS).map(([k, m]) => ({ value: k, label: m.label }))]} />
        <div className="grow" />
        <div className="input-icon"><Search size={16} /><input className="input" placeholder="Search number, supplier, principal…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <ExportButton start={{ status: tab === 'ALL' || tab === 'LEFT' ? '' : tab, kind: kind === 'ANY' ? '' : kind }} />
      </div>
      {!list.length ? (
        <Empty icon={FileSearch} title="No requests" />
      ) : (
        <div className="card table-card">
          <div className="t-row th dp-grid">
            <span>Request</span><span>What</span><span>Requester</span><span className="r">Amount</span><span>Progress</span><span>Status</span>
          </div>
          {list.map((r) => {
            const pending = r.steps.find((s) => s.status === 'PENDING')
            const rest = left.get(r.formId)
            return (
              <Link key={r.formId} to={`/requests/${r.formId}`} className="t-row dp-grid">
                <span><b className="mono">{r.formId}</b><small className="muted">{fmtDate(r.submittedAt)} · {daysSince(r.submittedAt)} days</small></span>
                <span><b><span className={`dot-ch tone-${KINDS[r.kind].tone}`} />{KINDS[r.kind].label}</b>
                  <small className="muted">{r.kind === 'SUPPLIER' ? r.supplier : r.kind === 'MARKETING' ? `${r.principal} · ${r.brand} · ${r.budgetSource}` : [r.expenseType, r.subExpense].filter(Boolean).join(' · ')} · {branchName(r.branch)}</small></span>
                <span className="small">{r.requesterName}<small className="muted">{r.department}</small></span>
                <span className="r mono">{money(r.amount, r.currency)}</span>
                <span><Progress steps={r.steps} /><small className="muted">{pending ? `With ${pending.role}` : `${r.steps.length} steps`}</small></span>
                <span><StatusPill status={r.status} />
                  {rest && <small className="left-tag">Left {rest[0].left}% · <span className="mono">{rest[0].i.invoice_no}</span>{rest.length > 1 && ` +${rest.length - 1}`}</small>}</span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
