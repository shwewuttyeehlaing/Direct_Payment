// 14-Dec-26  ShweWYH
// The approval route from the database (dp.route_preview through /api/db/route) when the server has a database.
// local = the demo's own routeFor() result: used while the form is incomplete, when there is no database,
// or when the database cannot be reached.
import { useEffect, useState } from 'react'

export function useDbRoute(f, local) {
  const ready = !!f.kind && local.steps.length > 0
  const body = ready ? JSON.stringify({
    kind: f.kind, branch: f.branch, expenseFor: f.expenseFor, expenseType: f.expenseType, department: f.department,
    amount: f.amount, currency: f.currency, budgetSource: f.budgetSource, supplier: f.supplier,
    principal: f.principal, brand: f.brand,
    pairs: (f.lines || []).map((l) => ({ principal: l.principal, brand: l.brand })),
  }) : ''
  const [db, setDb] = useState(null)   // { body, steps, noRule } | { body, error }

  useEffect(() => {
    if (!body) return undefined
    const ac = new AbortController()
    const t = setTimeout(() => {
      fetch('/api/db/route', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: ac.signal })
        .then((r) => r.json())
        .then((j) => setDb(j.db === false ? null : { body, ...j }))
        .catch((e) => { if (e.name !== 'AbortError') setDb({ body, error: 'Database: cannot reach the server.' }) })
    }, 300)
    return () => { clearTimeout(t); ac.abort() }
  }, [body])

  if (!ready || !db || db.body !== body) return local
  if (db.error) return { ...local, problems: [...(local.problems || []), db.error] }
  const problems = (db.noRule || []).map((p) => `No approval rule in the database for ${p}.`)
  if (!db.steps.length) return { ...local, steps: [], source: 'db', problems: problems.length ? problems : ['No approval rule in the database for this form.'] }
  return { ...local, steps: db.steps, source: 'db', problems }
}
