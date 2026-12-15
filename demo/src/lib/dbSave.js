// 14-Dec-26  ShweWYH
// Save draft / Submit into the database (server/dbRequests.mjs). No database in .env -> { db: false }, the demo works as before.
import { amountInWords, branchName, compare, invoiceAmountOf, linePairs, linesForSave, normNo, payOf, pctOk, usesLines } from '../data'

const CURS = ['MMK', 'USD', 'THB']
const cut = (s, n) => (s == null ? null : String(s).slice(0, n))
// Full = 100% of the invoice; Part = invoice_amount x pay_percent (15-Dec-26)
const payCols = (x) => ({ invoice_amount: invoiceAmountOf(x) || null, pay_percent: x.payMode === 'part' && pctOk(x.payPct) ? Number(x.payPct) : 100 })

export function dbPayload(f, aiCheck, user, { dbId = null, folder = null } = {}) {
  const sup = f.kind === 'SUPPLIER'
  const lined = usesLines(f.kind)
  const lines = lined ? linesForSave(f) : []
  const cur = f.currency || 'MMK'
  const request = {
    kind: f.kind, office: f.branch === 'HO' ? 'HO' : 'BR', branch_code: f.branch, branch_name: branchName(f.branch),
    expense_for: sup ? null : f.expenseFor, expense_type: sup ? null : f.expenseType,
    sub_expense: lined ? null : cut(f.subExpense, 100), gl_code: lined ? null : f.glCode, gl_name: lined ? null : f.glName, gl_edited: !lined && !!f.glEdited,
    payment_for: sup ? f.paymentFor : null,
    supplier_name: sup ? f.supplier : [...new Set(lines.map((l) => (l.supplier || '').trim()).filter(Boolean))].join('; '),
    principal: cut(f.principal, 110), brand: cut(f.brand, 210), budget_source: f.kind === 'MARKETING' ? f.budgetSource : null,
    description: sup ? f.description : null,
    currency: cur, amount: Number(f.amount) || null, amount_text: amountInWords(f.amount, cur),
    ...(sup ? payCols(f) : { invoice_amount: null, pay_percent: 100 }),
    ...(sup && { payment_type: f.paymentType, payee_name: f.payeeName, payee_bank: f.bank, payee_bank_account: f.bankAccount,
      pay_service: f.payService, pay_phone: f.payPhone }),
    requester_email: user.email, requester_name: f.requesterName || user.name, requester_position: f.requesterPosition,
    department: f.department, cc_emails: f.ccEmails,
  }
  const dbLines = lines.map((l) => ({
    line_no: l.lineNo, sub_expense: cut(l.subExpense, 100), gl_code: l.glCode, gl_name: l.glName, gl_edited: !!l.glEdited,
    amount: l.amount, currency: l.currency || cur, amount_text: l.amountText, ...payCols(l), supplier_name: cut(l.supplier, 200),
    payment_type: l.paymentType, payee_name: l.payeeName, payee_bank: l.bank, payee_bank_account: l.bankAccount,
    pay_service: l.payService, pay_phone: l.payPhone, description: l.description,
    principal: cut(l.principal, 110), brand: cut(l.brand, 210), branch_code: l.branch || f.branch,
  }))
  const files = (f.attachments || []).map(({ name, size, type, group }) => ({ name, size, type, group }))

  // dp.invoice_payments: each invoice the AI found and how much of it is paid now
  const invs = (aiCheck?.invoices || []).filter((i) => !i.duplicate_of)
  const pairs = lined && aiCheck ? linePairs(f, aiCheck) : []
  const invoices = invs.map((i) => {
    const p = payOf(aiCheck, i)
    const n = pairs.indexOf(i)
    return { invoice_no: cut(i.invoice_no, 100), invoice_no_norm: cut(normNo(i.invoice_no), 100), supplier_name: cut(i.seller, 200),
      invoice_total: p.total, total_typed: !!p.typedTotal, currency: CURS.includes(i.currency) ? i.currency : cur,
      pay_percent: p.pct, pay_amount: p.paying, line_no: n >= 0 ? n + 1 : null, file_name: cut(i.file_name, 255), page: Number(i.page) || null }
  })

  // dp.ai_checks: the requester's "Check with AI" (information only)
  const cmp = aiCheck ? compare(aiCheck, Number(f.amount)) : null
  const ai = cmp && {
    status: ['match', 'different', 'unclear', 'no_invoice'].includes(cmp.status) ? cmp.status : 'unclear',
    form_amount: cmp.amount || null, invoice_sum: cmp.sum, currency: cur, difference: cmp.difference,
    needs_human_validation: !!aiCheck.needsHumanValidation, reasons: aiCheck.reasons || null,
    cant_read: aiCheck.cantRead || null, model: cut(aiCheck.model, 60), result: aiCheck,
  }
  return { dbId, folder, request, lines: dbLines, files, invoices, aiCheck: ai }
}

async function call(url, body, method = 'POST') {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) }) })
  const out = await res.json().catch(() => ({}))
  if (!res.ok && !out.error) out.error = `HTTP ${res.status}`
  return out
}
// -> { db:false } | { db:true, dbId } | { db:true, error }
export const dbSaveDraft = (payload) => call('/api/db/draft', payload)
// -> { db:false } | { db:true, formId, steps } | { db:true, error }
export const dbSubmit = (payload) => call('/api/db/submit', payload)
// Edit a submitted request (same form number) -> { db:false } | { db:true, formId, steps } | { db:true, error }
export const dbEdit = (payload) => call('/api/db/edit', payload)
// -> { db:false } | { db:true, formId } | { db:true, error }
export const dbCancel = (dbId, email, reason) => call('/api/db/cancel', { dbId, email, reason })
export const dbDeleteDraft = (dbId) => (dbId ? call(`/api/db/draft/${dbId}`, null, 'DELETE').catch(() => {}) : Promise.resolve())

// dp.steps rows -> the demo's steps
export const stepsFromDb = (rows) => rows.map((s) => ({ stepNo: s.step_no, role: s.role, approverName: s.approver_name,
  approverEmail: s.approver_email || '', temp: s.temp_approver_name || '', forWhat: '', status: s.status,
  assignedAt: s.assigned_at ? new Date(s.assigned_at).toISOString() : null }))
