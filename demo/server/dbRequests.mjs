// 14-Dec-26  ShweWYH
// Drafts and Submit into the database: dp.requests, dp.request_lines, dp.files, dp.invoice_payments, dp.ai_checks,
// then dp.submit_request() makes the form number + dp.steps + dp.history.
import path from 'node:path'

const REQ_ALL = ['kind', 'office', 'branch_code', 'branch_name', 'expense_for', 'expense_type', 'sub_expense', 'gl_code', 'gl_name',
  'gl_edited', 'payment_for', 'supplier_name', 'principal', 'brand', 'budget_source', 'description', 'currency', 'amount', 'amount_text',
  'invoice_amount', 'pay_percent', 'payment_type', 'payee_name', 'payee_bank', 'payee_bank_account', 'pay_service', 'pay_phone',
  'requester_email', 'requester_name', 'requester_position', 'department', 'cc_emails']
const LINE_ALL = ['line_no', 'sub_expense', 'gl_code', 'gl_name', 'gl_edited', 'amount', 'currency', 'amount_text',
  'invoice_amount', 'pay_percent', 'supplier_name',
  'payment_type', 'payee_name', 'payee_bank', 'payee_bank_account', 'pay_service', 'pay_phone', 'description', 'principal', 'brand', 'branch_code']
const INV_COLS = ['invoice_no', 'invoice_no_norm', 'supplier_name', 'invoice_total', 'total_typed', 'currency', 'pay_percent', 'pay_amount',
  'line_no', 'file_name', 'page']
const AI_COLS = ['status', 'form_amount', 'invoice_sum', 'currency', 'difference', 'needs_human_validation', 'reasons', 'paid_files',
  'old_invoice_files', 'cant_read', 'model', 'result']

// same name the file API stores on disk: "<n>_<name>"
const safeName = (n) => path.basename(String(n || 'file')).replace(/[^\w.\- ()&]/g, '_').slice(0, 120) || 'file'
const PHONE = /^(09|\+?959)[0-9]{7,9}$/

const clean = (v) => (v === undefined || v === '' ? null : v)
const pick = (obj, cols) => cols.map((c) => clean(obj?.[c]))
const insertSql = (table, cols, extra = []) => {
  const all = [...extra, ...cols]
  return `INSERT INTO ${table} (${all.join(', ')}) VALUES (${all.map((_, i) => `$${i + 1}`).join(', ')})`
}
// a draft may be half filled: values the table refuses become empty (dp.submit_request names what is missing)
const tidy = (row) => {
  const r = { ...row }
  if (r.pay_phone && !PHONE.test(r.pay_phone)) r.pay_phone = null
  if (!(Number(r.amount) > 0)) { r.amount = null; r.amount_text = null }
  if (!(Number(r.invoice_amount) > 0)) r.invoice_amount = null
  if (!(Number(r.pay_percent) > 0 && Number(r.pay_percent) <= 100)) r.pay_percent = 100
  return r
}

// columns a database has: a database without the v1.26 upgrade (01c) still works, without invoice_amount / pay_percent
const known = {}
async function colsOf(c, table, list) {
  if (!known[table]) {
    const { rows } = await c.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'dp' AND table_name = $1`, [table])
    known[table] = new Set(rows.map((r) => r.column_name))
  }
  return list.filter((k) => known[table].has(k))
}

async function writeRequest(c, p, folder) {
  const req = tidy(p.request)
  const REQ_COLS = await colsOf(c, 'requests', REQ_ALL)
  const LINE_COLS = await colsOf(c, 'request_lines', LINE_ALL)
  let id = Number(p.dbId) || null
  if (id) {
    const { rows } = await c.query('SELECT status FROM dp.requests WHERE request_id = $1 FOR UPDATE', [id])
    if (rows[0]?.status !== 'DRAFT') id = null              // gone or already submitted: start a new row
  }
  if (id) {
    await c.query(`UPDATE dp.requests SET ${REQ_COLS.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now()
                   WHERE request_id = $1`, [id, ...pick(req, REQ_COLS)])
    for (const t of ['request_lines', 'files', 'invoice_payments']) await c.query(`DELETE FROM dp.${t} WHERE request_id = $1`, [id])
    await c.query(`DELETE FROM dp.ai_checks WHERE request_id = $1 AND checked_as = 'REQUESTER'`, [id])
  } else {
    const { rows } = await c.query(`${insertSql('dp.requests', REQ_COLS)} RETURNING request_id`, pick(req, REQ_COLS))
    id = Number(rows[0].request_id)
  }
  for (const l of p.lines || []) await c.query(insertSql('dp.request_lines', LINE_COLS, ['request_id']), [id, ...pick(tidy(l), LINE_COLS)])
  for (const [i, f] of (p.files || []).entries()) {
    await c.query(`INSERT INTO dp.files (request_id, sort_order, file_group, file_name, content_type, size_bytes, storage_path, uploaded_by)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, i + 1, f.group === 'other' ? 'OTHER' : 'VOUCHER', String(f.name || 'file').slice(0, 255), f.type || 'application/octet-stream',
      Number(f.size) || 0, `uploads/${folder}/${i + 1}_${safeName(f.name)}`, req.requester_email])
  }
  for (const v of p.invoices || []) {
    if (!(Number(v.invoice_total) > 0) || !(Number(v.pay_amount) > 0) || !v.invoice_no) continue
    await c.query(insertSql('dp.invoice_payments', INV_COLS, ['request_id']), [id, ...pick(v, INV_COLS)])
  }
  if (p.aiCheck) {
    const a = { ...p.aiCheck, result: p.aiCheck.result ? JSON.stringify(p.aiCheck.result) : null,
      cant_read: p.aiCheck.cant_read?.length ? JSON.stringify(p.aiCheck.cant_read) : null }
    await c.query(insertSql('dp.ai_checks', AI_COLS, ['request_id', 'checked_as', 'checked_by_email', 'checked_by_name']),
      [id, 'REQUESTER', req.requester_email, req.requester_name, ...pick(a, AI_COLS)])
  }
  return id
}

async function inTx(db, fn) {
  const c = await db.connect()
  try {
    await c.query('BEGIN')
    const out = await fn(c)
    await c.query('COMMIT')
    return out
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    c.release()
  }
}

// Save as draft -> { dbId }
export const saveDraftDb = (db, p) => inTx(db, async (c) => {
  const id = await writeRequest(c, p, p.folder)
  await c.query(`INSERT INTO dp.history (request_id, action, by_name, by_email) VALUES ($1, 'Saved draft', $2, $3)`,
    [id, p.request.requester_name, p.request.requester_email])
  return { dbId: id }
})

// Submit -> { dbId, formId, steps }. Any problem = nothing is kept (the draft stays as it was).
export const submitDb = (db, p) => inTx(db, async (c) => submitRow(c, await writeRequest(c, p, p.folder || 'new'), p.request.requester_email))

// Edit (v1.27): back to DRAFT (dp.reopen_request checks nobody acted yet), save the changes, submit again with the same number
export const editDb = (db, p) => inTx(db, async (c) => {
  const id = Number(p.dbId)
  if (!id) throw new Error('This request is not in the database')
  await c.query('SELECT dp.reopen_request($1, $2, $3)', [id, p.request.requester_email, p.changes || null])
  return submitRow(c, await writeRequest(c, p, p.folder || 'edit'), p.request.requester_email)
})

export const cancelDb = (db, { dbId, email, reason }) =>
  db.query('SELECT dp.cancel_request($1, $2, $3) AS form_id', [Number(dbId) || 0, email, reason]).then((r) => ({ formId: r.rows[0].form_id }))

async function submitRow(c, id, email) {
  const { rows: [{ form_id: formId }] } = await c.query('SELECT dp.submit_request($1, $2) AS form_id', [id, email])
  // the files are kept under the form number after Submit
  await c.query(`UPDATE dp.files SET storage_path = 'uploads/' || $2 || '/' || split_part(storage_path, '/', 3) WHERE request_id = $1`, [id, formId])
  const { rows } = await c.query(`SELECT step_no, role, approver_name, approver_email, temp_approver_name, status, assigned_at
                                    FROM dp.steps WHERE request_id = $1 ORDER BY step_no`, [id])
  return { dbId: id, formId, steps: rows }
}

export const deleteDraftDb = (db, id) =>
  db.query(`DELETE FROM dp.requests WHERE request_id = $1 AND status = 'DRAFT'`, [Number(id) || 0]).then((r) => ({ deleted: r.rowCount }))
