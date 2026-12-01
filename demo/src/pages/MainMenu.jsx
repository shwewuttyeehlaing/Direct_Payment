import { useNavigate } from 'react-router-dom'
import { LayoutGrid, Wallet, CreditCard, PackageOpen, Users, BadgePercent, ChevronRight, Lock, LogOut } from 'lucide-react'
import { useDemo } from '../App'

/* Same Main menu as PAF. In this demo only Direct Payment is live. */
const GROUPS = [
  { title: 'Direct Payment', icon: CreditCard, tone: 'mt', items: [
    { name: 'Direct Payment Request', live: true }] },
  { title: 'Promotional Approval', icon: BadgePercent, tone: 'dg', items: [{ name: 'Promotional Approval Form' }] },
  { title: 'Cash Advance', icon: Wallet, tone: 'gt', items: [
    { name: 'Cash Advance Request' }, { name: 'Cash Advance Claim' }] },
  { title: 'Stock Issues', icon: PackageOpen, tone: 'sd', items: [
    { name: 'Temporary Goods Issue/Return' }, { name: 'Permanent Goods Issue/Return' }] },
  { title: 'HR / Admin', icon: Users, tone: 'fsi', items: [
    { name: 'Capex Requisition Form' }, { name: 'Business Card Request' }] },
]

export default function MainMenu() {
  const { user, signOut } = useDemo()
  const nav = useNavigate()
  const initials = user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="menu-page">
      <header className="menu-top">
        <div className="brand">
          <div className="brand-mark"><LayoutGrid size={20} /></div>
          <div><div className="brand-name ink">Online Approval</div><div className="brand-sub muted">Pahtama Group</div></div>
        </div>
        <div className="menu-user">
          <div className="avatar">{initials}</div>
          <div className="menu-user-text"><b>{user.name}</b><small className="muted">{user.isApprover ? 'Approver' : 'Requester'}</small></div>
          <button className="btn ghost sm" onClick={signOut}><LogOut size={15} />Switch user</button>
        </div>
      </header>

      <main className="menu-main">
        <div className="menu-hero">
          <h1>{greet}, {user.name.split(' ')[0]}</h1>
        </div>
        <div className="menu-grid">
          {GROUPS.map((g) => {
            const Icon = g.icon
            const live = g.items.some((i) => i.live)
            return (
              <section key={g.title} className={`menu-card tone-${g.tone} ${live ? 'live' : 'off'}`} aria-disabled={!live}>
                <div className="menu-card-head">
                  <span className="menu-icon"><Icon size={22} /></span>
                  <div className="grow">
                    <h2>{g.title}</h2>
                    <div className="menu-sub">
                      <small className="muted">{g.items.length} form{g.items.length > 1 ? 's' : ''}</small>
                      {live ? <span className="pill good"><i className="dot" />Demo</span> : <span className="pill neutral"><Lock size={11} />Not in demo</span>}
                    </div>
                  </div>
                </div>
                <div className="menu-items">
                  {g.items.map((i) => (
                    <button key={i.name} type="button" className="menu-item" disabled={!i.live}
                      onClick={() => i.live && nav(user.isApprover ? '/inbox' : '/new')}>
                      <span className="grow">{i.name}{i.note && <small className="muted">{i.note}</small>}</span>
                      {i.live ? <ChevronRight size={16} /> : <Lock size={13} />}
                    </button>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </main>
    </div>
  )
}
