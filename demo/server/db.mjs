// 14-Dec-26  ShweWYH
// PostgreSQL connection for the demo server (schema dp). Settings from .env:
//   DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD   (no DB_HOST = no database, the demo uses its own rules)
import pg from 'pg'

let pool = null
export function dbPool(env) {
  if (!env.DB_HOST) return null
  pool ??= new pg.Pool({
    host: env.DB_HOST, port: Number(env.DB_PORT) || 5432, database: env.DB_NAME,
    user: env.DB_USER, password: env.DB_PASSWORD, max: 5, connectionTimeoutMillis: 5000,
  })
  return pool
}

const ROLE_RANK = `CASE x.role WHEN 'Branch in charge' THEN 0 WHEN 'Department approver' THEN 1 WHEN 'Management' THEN 2
  WHEN 'Branch account' THEN 3 WHEN 'HO account' THEN 4 WHEN 'Account check' THEN 5 WHEN 'AR principal check' THEN 6
  WHEN 'Finance' THEN 7 ELSE 9 END`

// The approval route of a form that is being filled, from dp.route_preview.
// Marketing: every (principal, brand) pair of the lines, merged like dp.route_for_request (role order, nobody twice).
export async function dbRoute(db, f) {
  const kind = f.kind
  const args = [kind, f.branch, f.expenseFor || null, f.expenseType || null, f.department || null]
  const tail = [Number(f.amount) || 0, f.currency || 'MMK', f.budgetSource || null]
  if (kind !== 'MARKETING') {
    const principal = kind === 'SUPPLIER' ? f.supplier : (f.principal || null)
    const { rows } = await db.query(
      `SELECT step_no, role, approver_name, temp_approver_name
         FROM dp.route_preview($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ORDER BY step_no`,
      [...args, principal, f.brand || null, ...tail])
    return { steps: rows.map(toStep), noRule: [] }
  }
  const pairs = (f.pairs || []).filter((p) => p.principal && p.brand)
  if (!pairs.length) return { steps: [], noRule: [] }
  const principals = pairs.map((p) => p.principal), brands = pairs.map((p) => p.brand)
  const { rows } = await db.query(
    `WITH pairs AS (
       SELECT p.principal, p.brand, min(p.ord) AS first_line
         FROM unnest($6::varchar[], $7::varchar[]) WITH ORDINALITY AS p(principal, brand, ord)
        GROUP BY p.principal, p.brand),
     s AS (
       SELECT p.first_line, x.step_no, x.role, x.approver_name, x.approver_email, x.temp_approver_name, ${ROLE_RANK} AS rnk
         FROM pairs p
         CROSS JOIN LATERAL dp.route_preview($1, $2, $3, $4, $5, p.principal, p.brand, $8, $9, $10) x),
     one AS (
       SELECT DISTINCT ON (COALESCE(s.approver_email, s.approver_name)) s.*
         FROM s ORDER BY COALESCE(s.approver_email, s.approver_name), s.rnk, s.first_line, s.step_no)
     SELECT (row_number() OVER (ORDER BY rnk, first_line, step_no))::int AS step_no, role, approver_name, temp_approver_name
       FROM one ORDER BY rnk, first_line, step_no`,
    [...args, principals, brands, ...tail])
  const { rows: missing } = await db.query(
    `SELECT DISTINCT p.principal, p.brand
       FROM unnest($6::varchar[], $7::varchar[]) AS p(principal, brand)
      WHERE NOT EXISTS (SELECT 1 FROM dp.route_preview($1, $2, $3, $4, $5, p.principal, p.brand, $8, $9, $10))`,
    [...args, principals, brands, ...tail])
  return { steps: rows.map(toStep), noRule: missing.map((m) => `${m.principal} / ${m.brand}`) }
}

const toStep = (r) => ({ stepNo: Number(r.step_no), role: r.role, approverName: r.approver_name || '(not set)', temp: r.temp_approver_name || '' })
