import { KINDS, routeFor, oldFormOf } from '../data'

/* Demo page: shows how the 5 old Power Apps map onto the 1 new form.
   Supporting rows use the REAL rules with an example; Marketing / Supplier still show sample routes. */
const CASES = [
  { kind: 'SUPPORTING', branch: 'HO', example: { expenseFor: 'PG', expenseType: 'Admin Expense', amount: 1200000, currency: 'MMK' } },
  { kind: 'MARKETING', branch: 'HO', example: { expenseFor: 'PG', expenseType: 'Marketing', principal: 'P&G', brand: 'Oral-B', amount: 3000000, currency: 'MMK' } },
  { kind: 'SUPPLIER', branch: 'HO' },
  { kind: 'SUPPORTING', branch: 'MGW', example: { expenseFor: 'PG', expenseType: 'WH & Logistic Expense', amount: 173000, currency: 'MMK' } },
  { kind: 'MARKETING', branch: 'MDY', example: { expenseFor: 'PDG', expenseType: 'Sponsorship', amount: 800000, currency: 'MMK' } },
]

export default function HowItWorks() {
  return (
    <div className="page">
      <div className="welcome card">
        <div>
          <div className="eyebrow">One choice instead of five apps</div>
          <h2>The user picks the form type. The branch comes from their profile.</h2>
          <p className="muted small">Supporting and Marketing work for HO and branches · Supplier is Head Office only.
            Supporting approvers: expense type + business unit + amount tier · Marketing approvers: + principal + brand (real rule files).</p>
        </div>
      </div>

      <div className="card table-card">
        <div className="t-row th how-grid"><span>Old app</span><span>New form: choose</span><span>Extra boxes</span><span>Approval route</span></div>
        {CASES.map((c) => {
          const k = KINDS[c.kind]
          const rt = routeFor({ kind: c.kind, branch: c.branch, ...(c.example || {}) })
          return (
            <div key={c.kind + c.branch} className="t-row how-grid">
              <span><b className="mono small">{oldFormOf(c.kind, c.branch)}</b></span>
              <span><span className={`chan-badge tone-${k.tone}`}>{k.label}</span><small className="muted">{c.branch === 'HO' ? 'Head Office' : 'Any branch'}</small></span>
              <span className="small">{c.kind === 'MARKETING' ? 'Principal, Brand, Charged to' : c.kind === 'SUPPLIER' ? 'Supplier name, Payment for · no Payment type' : 'Expense for, Expense type (many), Payment type'}</span>
              <span>
                <span className="route-chips">{rt.steps.map((s) => <span key={s.stepNo} className="chip static" title={s.approverName}>{s.role}</span>)}</span>
                <small className="muted">{c.example
                  ? `Real rules · e.g. ${c.example.expenseType}${c.example.brand ? ` (${c.example.principal} / ${c.example.brand})` : ''}, ${c.example.expenseFor}, ${c.example.amount.toLocaleString('en-US')} MMK (${rt.tier?.tier})`
                  : 'Sample route — rules not loaded yet'}</small>
              </span>
            </div>
          )
        })}
      </div>

      <div className="card section">
        <h3 className="h3">Still to confirm with the team</h3>
        <ul className="small todo-list">
          <li><b>Supplier</b> approval rules (Supporting and Marketing rules are loaded)</li>
          <li>Marketing rule groups <b>PG_</b> (Abbott) → PG, <b>Premium</b> and <b>PDG-PSL</b> → PDG are now loaded. Still to confirm: what <b>PSL</b> means, and which approvers are right for <b>Premium Distribution / Clearance Sales</b> (PDG and PDG-PSL differ; the PDG version is used). TEST rows skipped</li>
          <li>Marketing at <b>branches</b>: same rules as HO, or Branch In-charge + branch account steps too?</li>
          <li>P&amp;G Whispers T1–T3 has no Finance / AR approver in the Marketing rules</li>
          <li>No Supporting rule yet for <b>Export Payment (PDG)</b> at HO and <b>OM Expense</b> at branches</li>
          <li>Branch account person is known for 6 branches only (Taungoo, Taunggyi, Bago, Naypyitaw, Pathein, Magway)</li>
          <li>Is a <b>Branch In-charge (BIC)</b> step needed for branch Supporting requests? Not in the rule files</li>
          <li><b>Cashier</b> step and the BR "HO Account" approver are not in the rule files</li>
          <li><b>Intercompany</b> (Head Office only): what it is and which fields it needs</li>
          <li>Why many old requests show <b>Failed</b> / <b>Attachment Failed</b></li>
        </ul>
      </div>
    </div>
  )
}
