import { Printer } from 'lucide-react'
import { KINDS, branchName, money, routeFor } from '../data'
import RouteFlow from '../components/RouteFlow'
import RULES from '../rules.json'

/* Demo page for showing the approval idea to a supervisor.
   Routes come from routeFor() = the REAL SharePoint rule files (exported 25-Nov-26).
   Branch steps come from BICApproversList (09-Dec-26). The Supplier route is REAL (07-Dec-26). */

const BASE = { kind: 'SUPPORTING', branch: 'HO', expenseFor: 'PG', expenseType: 'Admin Expense', currency: 'MMK' }

// 1) same expense, bigger amount
const BY_AMOUNT = [300000, 30000000, 300000000].map((amount) => ({ ...BASE, amount }))

// 2) one example per form type
const EXAMPLES = [
  { title: 'Supporting · Head Office', what: 'Admin Expense · PG', f: { ...BASE, amount: 1200000 } },
  { title: 'Supporting · Branch · small amount', what: 'Admin Expense · PG · Branch in charge', f: { ...BASE, branch: 'TGU', amount: 300000 } },
  { title: 'Supporting · Branch', what: 'Admin Expense · PG', f: { ...BASE, branch: 'TGU', amount: 1200000 } },
  { title: 'Marketing · Head Office', what: 'Marketing · PG · P&G / Oral-B · Principal Claims', f: { kind: 'MARKETING', branch: 'HO', expenseFor: 'PG', expenseType: 'Marketing', principal: 'P&G', brand: 'Oral-B', budgetSource: 'Principal Claims', amount: 3000000, currency: 'MMK' } },
  { title: 'Marketing · Head Office · PG Budget', what: 'Marketing · PG · P&G / Oral-B · no AR step', f: { kind: 'MARKETING', branch: 'HO', expenseFor: 'PG', expenseType: 'Marketing', principal: 'P&G', brand: 'Oral-B', budgetSource: 'PG Budget', amount: 3000000, currency: 'MMK' } },
  { title: 'Marketing · Branch', what: 'Sponsorship · PDG', f: { kind: 'MARKETING', branch: 'MDY', expenseFor: 'PDG', expenseType: 'Sponsorship', budgetSource: 'PDG Principal Claims', amount: 800000, currency: 'MMK' } },
  { title: 'Supplier · Head Office only · local supplier', what: 'Supplier payment', f: { kind: 'SUPPLIER', branch: 'HO', supplier: 'Arctic Sun Co., Ltd', amount: 5000000, currency: 'MMK' } },
  { title: 'Supplier · Head Office only · import supplier', what: 'Supplier payment', f: { kind: 'SUPPLIER', branch: 'HO', supplier: 'ABC International Ltd', amount: 5000000, currency: 'MMK' } },
]

function Flow({ f, compareTo }) {
  const rt = routeFor(f)
  return (
    <>
      <RouteFlow route={rt} compareSteps={compareTo ? routeFor(compareTo).steps : null} />
      {rt.problems?.length > 0 && <div className="alert warn small">{rt.problems.join(' · ')}</div>}
    </>
  )
}

export default function SampleRoutes() {
  const tiers = RULES.tiers
  return (
    <div className="page routes-page">
      <div className="welcome card">
        <div className="grow">
          <div className="eyebrow">Who approves a direct payment?</div>
          <h2>The form picks the approvers by itself. The requester never chooses them.</h2>
          <p className="muted small">Names come from the real approval rule lists (exported 25-Nov-26). Branch steps (BIC, branch account, HO account, cashier) come from BICApproversList.</p>
          <div className="decide-chips">
            <span className="chip static">1 · Form type</span>
            <span className="chip static">2 · Head Office or branch</span>
            <span className="chip static">3 · Expense type <small className="muted">(Marketing: + principal & brand)</small></span>
            <span className="chip static">4 · Amount tier</span>
          </div>
        </div>
        <button className="btn soft no-print" onClick={() => window.print()}><Printer size={16} />Print</button>
      </div>

      <section className="card section">
        <h3 className="h3">Same expense, bigger amount → more senior approvers</h3>
        <p className="muted small">Supporting · Head Office · Admin Expense · PG</p>
        {BY_AMOUNT.map((f, i) => {
          const t = routeFor(f).tier
          return (
            <div key={f.amount} className="route-row">
              <div className="route-label"><b className="mono">{money(f.amount, f.currency)}</b><span className="pill">{t?.tier}</span></div>
              <Flow f={f} compareTo={i > 0 ? BY_AMOUNT[0] : null} />
            </div>
          )
        })}
      </section>

      <section className="card section">
        <h3 className="h3">One example for each form type</h3>
        {EXAMPLES.map((e) => {
          const k = KINDS[e.f.kind]
          const t = routeFor(e.f).tier
          return (
            <div key={e.title} className={`route-row tone-${k.tone}`}>
              <div className="route-label">
                <span className={`chan-badge tone-${k.tone}`}>{e.title}</span>
                <small className="muted">{e.what} · {branchName(e.f.branch)} · <span className="mono">{money(e.f.amount, e.f.currency)}</span>{t ? ` (${t.tier})` : ''}</small>
              </div>
              <Flow f={e.f} />
            </div>
          )
        })}
      </section>

      <section className="card section">
        <h3 className="h3">Amount tiers</h3>
        <p className="muted small">The amount puts the request in a tier. Each tier has its own approvers in the rule lists.</p>
        <div className="tier-table">
          <div className="tier-row th"><span>Tier</span><span>MMK up to</span><span>USD up to</span><span>THB up to</span></div>
          {['T1', 'T2', 'T3', 'T4', 'T5', 'T6'].map((t) => (
            <div key={t} className="tier-row">
              <span><span className="pill">{t}</span></span>
              {['MMK', 'USD', 'THB'].map((c) => (
                <span key={c} className="mono">{t === 'T6' ? `more than ${tiers[c].T5.toLocaleString('en-US')}` : tiers[c][t].toLocaleString('en-US')}</span>
              ))}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
