import { Link } from 'react-router-dom'
import { Inbox, Clock, ChevronRight } from 'lucide-react'
import { useDemo } from '../App'
import { Empty, Progress, StatusPill } from '../components/ui'
import { AmountTag, HumanCheckPill } from '../components/AiCheck'
import ExportButton from '../components/ExportButton'
import { KINDS, branchName, fmtDateTime, money, actsOn } from '../data'

const hoursSince = (iso) => (iso ? Math.max(0, Math.round((Date.now() - new Date(iso)) / 36e5)) : 0)
const SHORT = { SUPPORTING: 'SPT', MARKETING: 'MKT', SUPPLIER: 'SUPL' }

export default function Approvals() {
  const { user, requests } = useDemo()
  // Demo approver acts as every role; a test account (e.g. Test Finance) sees only requests waiting at its step.
  const rows = requests.filter((r) => r.status === 'IN_APPROVAL' && actsOn(user, r.steps.find((s) => s.status === 'PENDING')))
  const total = rows.reduce((s, r) => s + (r.currency === 'MMK' ? r.amount : 0), 0)

  return (
    <div className="page">
      <div className="welcome card">
        <div>
          <div className="eyebrow">Signed in as</div>
          <h2>{user.name}</h2>
        </div>
        <div className="welcome-stats">
          <div><small>Waiting for you</small><b>{rows.length}</b></div>
          <div><small>Total (MMK)</small><b className="mono">{total.toLocaleString('en-US')}</b></div>
          <ExportButton />
        </div>
      </div>
      {!rows.length ? (
        <Empty icon={Inbox} title="No requests waiting" />
      ) : (
        <div className="inbox">
          {rows.map((r) => {
            const step = r.steps.find((s) => s.status === 'PENDING')
            const waited = hoursSince(step?.assignedAt)
            return (
              <Link key={r.formId} to={`/requests/${r.formId}`} className={`inbox-card tone-${KINDS[r.kind].tone}`}>
                <div className="ib-left"><span className="ib-ch">{SHORT[r.kind]}</span></div>
                <div className="ib-main">
                  <div className="ib-top"><span className="mono">{r.formId}</span><StatusPill status={r.status} />
                    {step && <span className="pill neutral">{step.role}</span>}
                    {waited > 24 && <span className="pill bad"><Clock size={12} />over 24h</span>}
                    <AmountTag check={r.aiCheck} />
                    {r.aiCheck?.needsHumanValidation && <HumanCheckPill />}</div>
                  <div className="ib-title">{r.kind === 'SUPPLIER' ? r.supplier : r.description}</div>
                  <div className="muted small">{KINDS[r.kind].label} · {branchName(r.branch)}{r.kind === 'MARKETING' ? ` · ${r.principal} · ${r.budgetSource}` : ''}</div>
                  <div className="muted small">From {r.requesterName} · submitted {fmtDateTime(r.submittedAt)} · waiting {waited}h</div>
                </div>
                <div className="ib-right">
                  <div className="mono ib-cost">{money(r.amount, r.currency)}</div>
                  <Progress steps={r.steps} />
                </div>
                <ChevronRight size={18} className="ib-go" />
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
