import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Inbox, Clock, ChevronRight, Search } from 'lucide-react'
import { useDemo } from '../App'
import { Empty, Progress, Segmented, StatusPill } from '../components/ui'
import { AmountTag, HumanCheckPill } from '../components/AiCheck'
import ExportButton from '../components/ExportButton'
import { KINDS, branchName, fmtDateTime, money, actsOn } from '../data'

const hoursSince = (iso) => (iso ? Math.max(0, Math.round((Date.now() - new Date(iso)) / 36e5)) : 0)
const SHORT = { SUPPORTING: 'SPT', MARKETING: 'MKT', SUPPLIER: 'SUPL' }
const DECIDED = { APPROVED: 'Approved', REJECTED: 'Rejected' }

/* Approval inbox, like the Promotion form's (user 18-Dec-26): Pending my decision / Decided by me / All assigned to me + search.
   Demo approver acts as every role; a test account (e.g. Test Finance) sees only the steps of its role. */
export default function Approvals() {
  const { user, requests } = useDemo()
  const [tab, setTab] = useState('PENDING')
  const [q, setQ] = useState('')

  const mine = (r) => r.steps.filter((s) => actsOn(user, s))
  const pending = useMemo(() => requests.filter((r) => r.status === 'IN_APPROVAL' && actsOn(user, r.steps.find((s) => s.status === 'PENDING'))),
    [requests, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const decided = useMemo(() => requests.filter((r) => mine(r).some((s) => DECIDED[s.status]))
    .sort((a, b) => lastDecision(b) - lastDecision(a)), [requests, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const assigned = useMemo(() => requests.filter((r) => r.status !== 'DRAFT' && mine(r).length), [requests, user]) // eslint-disable-line react-hooks/exhaustive-deps
  function lastDecision(r) { return Math.max(0, ...mine(r).filter((s) => s.actedAt).map((s) => new Date(s.actedAt).getTime())) }

  const base = tab === 'PENDING' ? pending : tab === 'DECIDED' ? decided : assigned
  const s = q.trim().toLowerCase()
  const rows = !s ? base : base.filter((r) => `${r.formId} ${r.supplier || ''} ${r.supplierName || ''} ${r.description || ''} ${r.requesterName}
    ${r.principal || ''} ${r.expenseType || ''} ${(r.lines || []).map((l) => `${l.subExpense} ${l.supplier} ${l.principal}`).join(' ')}`.toLowerCase().includes(s))
  const total = pending.reduce((n, r) => n + (r.currency === 'MMK' ? r.amount : 0), 0)

  return (
    <div className="page">
      <div className="welcome card">
        <div>
          <div className="eyebrow">Signed in as</div>
          <h2>{user.name}</h2>
        </div>
        <div className="welcome-stats">
          <div><small>Waiting for you</small><b>{pending.length}</b></div>
          <div><small>Total (MMK)</small><b className="mono">{total.toLocaleString('en-US')}</b></div>
          <ExportButton />
        </div>
      </div>
      <div className="toolbar">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'PENDING', label: 'Pending my decision' },
          { value: 'DECIDED', label: 'Decided by me' }, { value: 'ALL', label: 'All assigned to me' }]} />
        <div className="grow" />
        <div className="input-icon"><Search size={16} /><input className="input" placeholder="Search number, supplier, requester…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {!rows.length ? (
        <Empty icon={Inbox} title={s ? 'No match' : tab === 'PENDING' ? 'No requests waiting' : 'No requests'} />
      ) : (
        <div className="inbox">
          {rows.map((r) => {
            const step = r.steps.find((x) => x.status === 'PENDING')
            const myTurn = r.status === 'IN_APPROVAL' && actsOn(user, step)
            const done = mine(r).filter((x) => DECIDED[x.status]).at(-1)       // my latest decision on it
            const waited = hoursSince(step?.assignedAt)
            return (
              <Link key={r.formId} to={`/requests/${r.formId}`} className={`inbox-card tone-${KINDS[r.kind].tone}`}>
                <div className="ib-left"><span className="ib-ch">{SHORT[r.kind]}</span></div>
                <div className="ib-main">
                  <div className="ib-top"><span className="mono">{r.formId}</span><StatusPill status={r.status} />
                    {step && <span className={`pill ${myTurn ? 'info' : 'neutral'}`}>{myTurn ? `Waiting for you · ${step.role}` : step.role}</span>}
                    {myTurn && waited > 24 && <span className="pill bad"><Clock size={12} />over 24h</span>}
                    <AmountTag check={r.aiCheck} />
                    {r.aiCheck?.needsHumanValidation && <HumanCheckPill />}</div>
                  <div className="ib-title">{r.kind === 'SUPPLIER' ? r.supplier : r.description || [r.expenseType, r.lines?.[0]?.subExpense].filter(Boolean).join(' · ')}</div>
                  <div className="muted small">{KINDS[r.kind].label} · {branchName(r.branch)}{r.kind === 'MARKETING' ? ` · ${r.principal} · ${r.budgetSource}` : ''}</div>
                  <div className="muted small">From {r.requesterName} · submitted {fmtDateTime(r.submittedAt)}
                    {myTurn && ` · waiting ${waited}h`}
                    {!myTurn && done && ` · ${DECIDED[done.status]} by you (${done.role}) ${fmtDateTime(done.actedAt)}`}</div>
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
