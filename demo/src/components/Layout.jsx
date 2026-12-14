import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { CreditCard, FilePlus2, ListChecks, Inbox, Files, LayoutGrid, LogOut, Menu, Lightbulb, RotateCcw, Route, PanelLeft } from 'lucide-react'
import { useDemo } from '../App'
import { actsOn } from '../data'

const TITLES = {
  '/new': ['Raise', 'New direct payment'],
  '/mine': ['Track', 'My requests'],
  '/inbox': ['Approve', 'Approval inbox'],
  '/all': ['View', 'All requests'],
  '/how': ['Demo', 'How 5 forms become 1'],
  '/routes': ['Demo', 'Sample approval routes'],
}

export default function Layout() {
  const { user, requests, drafts, signOut, reset } = useDemo()
  const loc = useLocation()
  const [menu, setMenu] = useState(false)
  // left menu can shrink to icons only, so the form gets more room (user, 30-Nov-26); remembered on this PC
  const [slim, setSlim] = useState(() => { try { return localStorage.getItem('dp-demo-rail-slim') === '1' } catch { return false } })
  const toggleSlim = () => setSlim((v) => { try { localStorage.setItem('dp-demo-rail-slim', v ? '0' : '1') } catch { /* ignore */ } return !v })
  const L = (text) => <span className="nav-label">{text}</span>
  const pending = requests.filter((r) => r.status === 'IN_APPROVAL' && actsOn(user, r.steps.find((s) => s.status === 'PENDING'))).length

  const [crumb, title] = TITLES[loc.pathname] || (loc.pathname.startsWith('/requests/') ? ['Request', decodeURIComponent(loc.pathname.split('/')[2])] : ['', ''])
  const initials = user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()

  return (
    <div className={`shell ${menu ? 'menu-open' : ''} ${slim ? 'rail-slim' : ''}`} onClick={() => menu && setMenu(false)}>
      <aside className="rail">
        <div className="brand">
          <div className="brand-mark"><CreditCard size={20} /></div>
          <div className="brand-text">
            <div className="brand-name">Direct Payment</div>
            <div className="brand-sub">Request · Demo</div>
          </div>
          {/* like Claude's sidebar (user, 30-Nov-26): open = toggle on the right of the logo row;
              closed = thin icon bar, the logo turns into the toggle when you point at it */}
          <button type="button" className="rail-toggle" onClick={toggleSlim} title={slim ? 'Open menu' : 'Close menu'} aria-label={slim ? 'Open menu' : 'Close menu'}>
            <PanelLeft size={18} /></button>
        </div>
        <nav>
          <NavLink to="/menu" className="nav" title="Main menu"><LayoutGrid size={18} />{L('Main menu')}</NavLink>
          {user.isRequester && (
            <>
              <div className="nav-group">Raise</div>
              <NavLink to="/new" className="nav" title={drafts.length ? `New request · ${drafts.length} draft(s)` : 'New request'}><FilePlus2 size={18} />{L('New request')}
                {drafts.length > 0 && <span className="nav-count">{drafts.length}</span>}</NavLink>
              <NavLink to="/mine" className="nav" title="My requests"><ListChecks size={18} />{L('My requests')}</NavLink>
            </>
          )}
          {user.isApprover && (
            <>
              <div className="nav-group">Approve</div>
              <NavLink to="/inbox" className="nav" title="Approval inbox"><Inbox size={18} />{L('Approval inbox')}
                {pending > 0 && <span className="nav-count">{pending}</span>}</NavLink>
            </>
          )}
          <div className="nav-group">View</div>
          <NavLink to="/all" className="nav" title="All requests"><Files size={18} />{L('All requests')}</NavLink>
          <div className="nav-group">Demo</div>
          <NavLink to="/how" className="nav" title="How 5 forms become 1"><Lightbulb size={18} />{L('How 5 forms become 1')}</NavLink>
          <NavLink to="/routes" className="nav" title="Sample approval routes"><Route size={18} />{L('Sample approval routes')}</NavLink>
          <button className="nav" onClick={reset} title="Reset demo data"><RotateCcw size={18} />{L('Reset demo data')}</button>
        </nav>
        <div className="rail-foot">
          <div className="me">
            <div className="avatar" title={user.name}>{initials}</div>
            <div className="me-text">
              <div className="me-name">{user.name}</div>
              <div className="me-role">{user.isApprover ? 'Approver' : 'Requester'} · {user.branch === 'HO' ? 'Head Office' : user.branch}</div>
            </div>
          </div>
          <button className="nav signout" onClick={signOut} title="Switch user"><LogOut size={17} />{L('Switch user')}</button>
        </div>
      </aside>
      <div className="scrim" />
      <main className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" aria-label="Open menu" onClick={(e) => { e.stopPropagation(); setMenu(true) }}><Menu size={20} /></button>
          <div>
            <div className="crumb">{crumb}</div>
            <h1>{title}</h1>
          </div>
          <div className="topbar-right">
            <span className="demo-chip">DEMO</span>
          </div>
        </header>
        <div className="content"><Outlet /></div>
      </main>
    </div>
  )
}
