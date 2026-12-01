import { LayoutGrid, ArrowRight } from 'lucide-react'
import { USERS, branchName } from '../data'

/* Demo only: pick who you are. The real site signs in through the company Access Portal like PAF. */
export default function DemoLogin({ onPick }) {
  return (
    <div className="login">
      <section className="login-hero">
        <div className="brand big">
          <div className="brand-mark"><LayoutGrid size={22} /></div>
          <div><div className="brand-name">Online Approval</div><div className="brand-sub">Pahtama Group</div></div>
        </div>
        <div className="hero-copy">
          <h2>Direct Payment Request</h2>
        </div>
        <div className="hero-foot">Demo</div>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <h3>Pick a demo user</h3>
          <p className="muted">Sample users</p>
          <div className="demo-users">
            {USERS.map((u) => (
              <button key={u.id} className="demo-user" onClick={() => onPick(u)}>
                <span className="avatar">{u.name.split(' ').map((p) => p[0]).join('').slice(0, 2)}</span>
                <span className="grow">
                  <b>{u.name}</b>
                  <small className="muted">{u.position} · {branchName(u.branch)}</small>
                </span>
                <span className={`pill ${u.isApprover ? 'info' : 'neutral'}`}>{u.isApprover ? 'Approver' : 'Requester'}</span>
                <ArrowRight size={16} />
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
