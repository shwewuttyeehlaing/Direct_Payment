/* =====================================================================
   Makes the data scripts for the Direct Payment database from the SharePoint CSV exports.
     node make_db_sql.mjs
   Reads   C:\MyFolder\DirectPayment\*.csv  (AmountMapping, Approvers for dp, SPEXP-HO/BR-Approvers,
           SPEXP-BR-AccApprovers, EXP-MKT-Approvers)  +  dropdown lists from the demo (demo/src/data.js)
   Writes  02_dp_starting_data.sql   INSERTs for lists, tiers, approvers and rules
           03_dp_check_routes.sql    one check per CSV rule row: dp.route_preview() must give the CSV approvers
   Run it again after a new CSV export, then run 02 (it empties the rule tables first) and 03.
   ===================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CSV_DIR = path.resolve(HERE, '..')
const DEMO_SRC = path.resolve(HERE, '..', 'demo', 'src')
const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }).replace(/ /g, '-')

/* ---------- read ---------- */
function readCsv(file) {
  const text = fs.readFileSync(path.join(CSV_DIR, file), 'utf8').replace(/^\uFEFF/, '')
  const rows = []; let row = [], cur = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') q = false; else cur += ch }
    else if (ch === '"') q = true
    else if (ch === ',') { row.push(cur); cur = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = '' }
    else cur += ch
  }
  if (cur || row.length) { row.push(cur); rows.push(row) }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()))
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])))
}
// dropdown lists: same source as the demo, so the database and the demo cannot drift apart
const dataCode = fs.readFileSync(path.join(DEMO_SRC, 'data.js'), 'utf8').replace("import RULES from './rules.json'",
  `import RULES from '${pathToFileURL(path.join(DEMO_SRC, 'rules.json')).href}' with { type: 'json' }`)
const tmp = path.join(HERE, '.data-copy.mjs')
fs.writeFileSync(tmp, dataCode)
const { LISTS, EXPENSE_TYPES, SUB_EXPENSES, SUB_EXPENSES_ARE_SAMPLE } = await import(pathToFileURL(tmp).href)
fs.unlinkSync(tmp)

/* ---------- SQL helpers ---------- */
const q = (v) => (v === null || v === undefined || v === '' ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`)
const n = (v) => (v === null || v === undefined || v === '' ? 'NULL' : String(Number(String(v).replace(/,/g, ''))))
const insert = (table, cols, rows) => rows.length
  ? `INSERT INTO ${table} (${cols.join(', ')}) VALUES\n${rows.map((r) => `  (${r.join(', ')})`).join(',\n')};\n`
  : `-- ${table}: no rows\n`
const warnings = []

/* ---------- data ---------- */
const approvers = readCsv('Approvers for dp.csv')
const people = Object.fromEntries(approvers.map((r) => [r.ID, r]))
const tiers = readCsv('AmountMapping.csv')
const caps = {}
for (const r of tiers) (caps[r.Currency] ||= {})[r.AmountText] = Number(r.Amount.replace(/,/g, ''))

// "Admin Expense-PDG" -> ['Admin Expense', 'PDG'];  no suffix -> PG
const splitBU = (t) => { const m = t.match(/^(.*)-(PDG|Refresh Delight)$/); return m ? [m[1], m[2]] : [t, 'PG'] }

// keep the first row of a key; note a later row with different approvers
function uniq(rows, keyOf, valOf, label) {
  const seen = new Map()
  for (const r of rows) {
    const k = keyOf(r)
    if (!seen.has(k)) seen.set(k, r)
    else if (valOf(seen.get(k)) !== valOf(r)) warnings.push(`${label}: two rows for ${k} with different approvers - the first is used`)
  }
  return [...seen.values()]
}

const skipped = {}
const skip = (why) => { skipped[why] = (skipped[why] || 0) + 1 }

// Supporting
const supRows = []
for (const r of readCsv('SPEXP-HO-Approvers.csv')) {
  const [type, bu] = splitBU(r.ExpenseType)
  if (bu === 'Refresh Delight') { skip('SPEXP-HO Refresh Delight (removed from the new form)'); continue }
  supRows.push({ office: 'HO', bu, type, dept: r.Department || '', tier: r.Amount, dpt: r.DptApproverID, mgt: r.MgtApproverID, acc: r.AccCheckID, fin: r.FinApproverID })
}
for (const r of readCsv('SPEXP-BR-Approvers.csv')) {
  const [type, bu] = splitBU(r['Expense Type'])
  supRows.push({ office: 'BR', bu, type, dept: '', tier: r.Amount, dpt: r.DptApproverID, mgt: r.MgtApproverID, acc: '', fin: r.FinApproverID })
}
const sup = uniq(supRows, (r) => [r.office, r.bu, r.type, r.dept, r.tier].join('|'), (r) => [r.dpt, r.mgt, r.acc, r.fin].join('/'), 'Supporting')

// Branch account
const accRows = readCsv('SPEXP-BR-AccApprovers.csv')
const acc = uniq(accRows, (r) => [r.Branch, r.BU, r.Expense].join('|'), (r) => r.Name, 'Branch account')

// Marketing: sub-groups -> PG / PDG (user decision 25-Nov-26); main BU rows win on a clash
const BU_MAP = { PG: 'PG', PDG: 'PDG', PG_: 'PG', Premium: 'PDG', 'PDG-PSL': 'PDG' }
const mkAll = readCsv('EXP-MKT-Approvers.csv')
  .filter((r) => {
    if (!BU_MAP[r.BU]) { skip(`EXP-MKT unknown BU "${r.BU}"`); return false }
    if (r.Principal === 'TEST') { skip('EXP-MKT TEST rows'); return false }
    return true
  })
  .map((r) => ({ ...r, group: r.BU, bu: BU_MAP[r.BU] }))
  .sort((a, b) => Number(a.group !== a.bu) - Number(b.group !== b.bu))
const mkSeen = new Map(); const clashes = new Set()
for (const r of mkAll) {
  const k = [r.bu, r.ExpType, r.Principal, r.Brand, r.Amount].join('|')
  const v = [r.DptApproverID, r.MgtApproverID, r.AccCheckID, r.ArAccCheckID, r.FinApproverID].join('/')
  if (!mkSeen.has(k)) { mkSeen.set(k, r); continue }
  const first = mkSeen.get(k)
  if ([first.DptApproverID, first.MgtApproverID, first.AccCheckID, first.ArAccCheckID, first.FinApproverID].join('/') !== v) {
    clashes.add(`${r.bu} | ${r.ExpType} | ${r.Principal} / ${r.Brand}: "${first.group}" used, "${r.group}" differs`)
    r.clash = true
  }
  skip(first.group === r.group ? 'EXP-MKT duplicate rows' : `EXP-MKT ${r.group} rows already in ${r.bu}`)
}
const mk = [...mkSeen.values()]

/* ---------- 02_dp_starting_data.sql ---------- */
const kindRows = []
for (const [group, byBu] of Object.entries(EXPENSE_TYPES)) {
  const kind = group === 'MARKETING' ? 'MARKETING' : 'SUPPORTING'
  const offices = group === 'SUPPORTING_HO' ? ['HO'] : group === 'SUPPORTING_BR' ? ['BR'] : ['HO', 'BR']
  for (const office of offices) for (const [bu, list] of Object.entries(byBu)) list.forEach((t, i) => kindRows.push([q(kind), q(office), q(bu), q(t), i + 1]))
}
// sub expense -> GL (Expense For + Expense type + Sub expense); SAMPLE codes until the team sends the GL mapping
// only Expense For + expense type pairs that exist in the dropdowns (e.g. no PG + Sponsorship)
const usedPairs = new Set(Object.values(EXPENSE_TYPES).flatMap((byBu) => Object.entries(byBu).flatMap(([bu, list]) => list.map((t) => `${bu}|${t}`))))
const subRows = Object.entries(SUB_EXPENSES).filter(([key]) => usedPairs.has(key)).flatMap(([key, subs]) => {
  const [bu, type] = key.split('|')
  return subs.map((s, i) => [q(bu), q(type), q(s.sub), q(s.glCode), q(s.glName), i + 1, SUB_EXPENSES_ARE_SAMPLE ? 'TRUE' : 'FALSE'])
})
// every expense type should have sub expenses (user, 26-Nov-26)
for (const byBu of Object.values(EXPENSE_TYPES)) for (const [bu, list] of Object.entries(byBu)) for (const t of list) {
  if (!SUB_EXPENSES[`${bu}|${t}`]?.length) warnings.push(`no sub expenses for ${bu} / ${t}`)
}
const buLabel = { PG: 'PG (Pahtama Group)', PDG: 'PDG (Premium Distribution)' }
const listRows = [
  ...LISTS.expenseFor.map((v, i) => [q('expense_for'), q(v), q(buLabel[v] || v), i + 1]),
  ...LISTS.paymentType.map((v, i) => [q('payment_type'), q(v), q(v), i + 1]),
  ...LISTS.currency.map((c, i) => [q('currency'), q(c.value), q(c.label), i + 1]),
  ...LISTS.budgetSource.map((v, i) => [q('budget_source'), q(v), q(v), i + 1]),
]

const data = `/* =====================================================================================
   Direct Payment Request - starting data (schema "dp")
   Version History
     ${today}  made by make_db_sql.mjs from the SharePoint CSV exports (do not edit by hand - run the script again)

   HOW TO RUN: after 01_dp_schema.sql, in database processapproval. One transaction.
   Running it again replaces the lists, tiers, approvers and rules (requests are not touched).

   Contains approver e-mail addresses - keep this file inside the company.
   Not loaded: ${Object.entries(skipped).map(([k, v]) => `${k} (${v})`).join('; ')}
${[...clashes].map((c) => `   CLASH (team to confirm): ${c}`).join('\n')}
${warnings.map((w) => `   WARNING: ${w}`).join('\n')}
   ===================================================================================== */

BEGIN;

TRUNCATE dp.rule_supporting, dp.rule_branch_account, dp.rule_marketing, dp.amount_tiers, dp.lists, dp.expense_types, dp.sub_expense_types;
DELETE FROM dp.approvers;   -- after the rule tables (they point at approvers)

-- dropdowns (from the live forms, read 19-Nov-26; Refresh Delight removed)
${insert('dp.lists', ['list_name', 'value', 'label', 'sort_order'], listRows)}
${insert('dp.expense_types', ['kind', 'office', 'bu', 'expense_type', 'sort_order'], kindRows)}
-- sub expense -> GL account${SUB_EXPENSES_ARE_SAMPLE ? '  *** SAMPLE codes (is_sample = TRUE) - replace with the real GL mapping ***' : ''}
${insert('dp.sub_expense_types', ['bu', 'expense_type', 'sub_expense', 'gl_code', 'gl_name', 'sort_order', 'is_sample'], subRows)}
-- amount tiers (AmountMapping.csv). T6 = more than T5.
${insert('dp.amount_tiers', ['currency', 'tier', 'max_amount'], tiers.map((r) => [q(r.Currency), q(r.AmountText), r.AmountText === 'T6' ? 'NULL' : n(r.Amount)]))}
-- approvers (Approvers for dp.csv)
${insert('dp.approvers', ['approver_id', 'approver_name', 'approver_email', 'temp_approver_name', 'temp_approver_email'],
  approvers.map((r) => [n(r.ID), q(r.ApproverName), q(r.ApproverEmail), q(r.TempApproverName), q(r.TempApproverEmail)]))}
-- Supporting rules (SPEXP-HO-Approvers.csv, SPEXP-BR-Approvers.csv)
${insert('dp.rule_supporting', ['office', 'bu', 'expense_type', 'department', 'tier', 'dpt_approver_id', 'mgt_approver_id', 'acc_check_id', 'fin_approver_id'],
  sup.map((r) => [q(r.office), q(r.bu), q(r.type), `'${r.dept.replace(/'/g, "''")}'`, q(r.tier), n(r.dpt), n(r.mgt), n(r.acc), n(r.fin)]))}
-- Branch account person (SPEXP-BR-AccApprovers.csv)
${insert('dp.rule_branch_account', ['branch_code', 'branch_name', 'bu', 'expense_type', 'account_name', 'account_email'],
  acc.map((r) => [q(r.Branch), q(r.BranchName), q(r.BU), q(r.Expense), q(r.Name), q(r.Email)]))}
-- Marketing rules / DOA (EXP-MKT-Approvers.csv)
${insert('dp.rule_marketing', ['bu', 'expense_type', 'principal', 'brand', 'tier', 'dpt_approver_id', 'mgt_approver_id', 'acc_check_id', 'ar_check_id', 'fin_approver_id', 'source_group'],
  mk.map((r) => [q(r.bu), q(r.ExpType), q(r.Principal), q(r.Brand), q(r.Amount), n(r.DptApproverID), n(r.MgtApproverID), n(r.AccCheckID), n(r.ArAccCheckID), n(r.FinApproverID), q(r.group)]))}
-- How many rows (compare with the numbers at the end of 03_dp_check_routes.sql)
SELECT 'approvers' AS table_name, count(*) FROM dp.approvers UNION ALL
SELECT 'rule_supporting', count(*) FROM dp.rule_supporting UNION ALL
SELECT 'rule_branch_account', count(*) FROM dp.rule_branch_account UNION ALL
SELECT 'rule_marketing', count(*) FROM dp.rule_marketing UNION ALL
SELECT 'expense_types', count(*) FROM dp.expense_types UNION ALL
SELECT 'sub_expense_types', count(*) FROM dp.sub_expense_types UNION ALL
SELECT 'lists', count(*) FROM dp.lists;

COMMIT;
`
fs.writeFileSync(path.join(HERE, '02_dp_starting_data.sql'), data)

/* ---------- 03_dp_check_routes.sql : every CSV rule row, read straight from the CSV ---------- */
const nameOf = (id) => people[id]?.ApproverName ?? `#${id} not in approver list`
const tempOf = (id) => people[id]?.TempApproverName || ''
const show = (role, id) => `${role}=${nameOf(id)}${tempOf(id) ? ` (temp ${tempOf(id)})` : ''}`
const amountFor = (tier) => (tier === 'T6' ? caps.MMK.T5 + 1 : caps.MMK[tier])
const cases = []   // [label, kind, branch, bu, type, department, principal, brand, amount, onlyRoles, expected]
const roles = (arr) => `ARRAY[${arr.map(q).join(',')}]::VARCHAR[]`

for (const r of readCsv('SPEXP-HO-Approvers.csv')) {
  const [type, bu] = splitBU(r.ExpenseType)
  if (bu === 'Refresh Delight') continue
  const exp = [show('Department approver', r.DptApproverID)]
  if (r.MgtApproverID) exp.push(show('Management', r.MgtApproverID))
  if (r.AccCheckID) exp.push(show('Account check', r.AccCheckID))
  exp.push(show('Finance', r.FinApproverID))
  cases.push([`HO | ${r.ExpenseType} | ${r.Department || '-'} | ${r.Amount}`, 'SUPPORTING', 'HO', bu, type, r.Department || 'Corporate Service', null, null, amountFor(r.Amount), 'NULL', exp.join(' > ')])
}
for (const r of readCsv('SPEXP-BR-Approvers.csv')) {
  const [type, bu] = splitBU(r['Expense Type'])
  const exp = [show('Department approver', r.DptApproverID)]
  if (r.MgtApproverID) exp.push(show('Management', r.MgtApproverID))
  exp.push(show('Finance', r.FinApproverID))
  cases.push([`BR | ${r['Expense Type']} | ${r.Amount}`, 'SUPPORTING', 'TGU', bu, type, 'Sub-Distribution', null, null, amountFor(r.Amount), roles(['Department approver', 'Management', 'Finance']), exp.join(' > ')])
}
const brTypes = new Set(readCsv('SPEXP-BR-Approvers.csv').map((r) => splitBU(r['Expense Type']).join('|')))
let accNoRule = 0
for (const r of accRows) {
  if (!brTypes.has(`${r.Expense}|${r.BU}`)) { accNoRule++; continue }
  cases.push([`Branch account | ${r.BranchName} | ${r.Expense} | ${r.BU}`, 'SUPPORTING', r.Branch, r.BU, r.Expense, 'Sub-Distribution', null, null, 100000, roles(['Branch account']), `Branch account=${r.Name}`])
}
for (const r of readCsv('EXP-MKT-Approvers.csv')) {
  if (!BU_MAP[r.BU] || r.Principal === 'TEST') continue
  if (BU_MAP[r.BU] !== r.BU && [...clashes].some((c) => c.startsWith(`${BU_MAP[r.BU]} | ${r.ExpType} | ${r.Principal} / ${r.Brand}:`))) continue
  const exp = []
  if (r.DptApproverID) exp.push(show('Department approver', r.DptApproverID))
  if (r.MgtApproverID) exp.push(show('Management', r.MgtApproverID))
  if (r.AccCheckID) exp.push(show('Account check', r.AccCheckID))
  if (r.ArAccCheckID) exp.push(show('AR principal check', r.ArAccCheckID))
  if (r.FinApproverID) exp.push(show('Finance', r.FinApproverID))
  cases.push([`MKT | ${r.BU} | ${r.ExpType} | ${r.Principal} / ${r.Brand} | ${r.Amount}`, 'MARKETING', 'HO', BU_MAP[r.BU], r.ExpType, 'Market Development', r.Principal, r.Brand, amountFor(r.Amount), 'NULL', exp.join(' > ')])
}

const check = `/* =====================================================================================
   Direct Payment Request - check the approval routes against the CSVs (read only, changes nothing)
   Version History
     ${today}  made by make_db_sql.mjs (${cases.length} checks, one per CSV rule row)

   HOW TO RUN: after 01 and 02. The LAST result must say  mismatches = 0.
   Not checked (not loaded on purpose): Refresh Delight, TEST rows, the PDG-PSL copy of Clearance Sales,
   ${accNoRule} branch-account rows whose expense type has no SPEXP-BR rule (OM Expense).
   ===================================================================================== */

SET client_min_messages = warning;
DROP TABLE IF EXISTS pg_temp.dp_route_check;
CREATE TEMP TABLE dp_route_check AS
WITH cases (label, kind, branch_code, bu, expense_type, department, principal, brand, amount, only_roles, expected) AS (VALUES
${cases.map((c) => `  (${q(c[0])}, ${q(c[1])}, ${q(c[2])}, ${q(c[3])}, ${q(c[4])}, ${q(c[5])}, ${c[6] === null ? 'NULL::VARCHAR' : q(c[6])}, ${c[7] === null ? 'NULL::VARCHAR' : q(c[7])}, ${c[8]}, ${c[9] === 'NULL' ? 'NULL::VARCHAR[]' : c[9]}, ${q(c[10])})`).join(',\n')}
)
SELECT c.label, c.expected,
       (SELECT string_agg(x.role || '=' || COALESCE(x.approver_name, '(nobody)') || COALESCE(' (temp ' || x.temp_approver_name || ')', ''), ' > ' ORDER BY x.step_no)
        FROM dp.route_preview(c.kind, c.branch_code, c.bu, c.expense_type, c.department, c.principal, c.brand, c.amount, 'MMK') x
        WHERE c.only_roles IS NULL OR x.role = ANY (c.only_roles)) AS actual
FROM cases c;

-- 1) the rows that do not match (should be empty)
SELECT label, expected, actual FROM dp_route_check WHERE actual IS DISTINCT FROM expected ORDER BY label;

-- 2) summary - must say mismatches = 0
SELECT count(*) AS checked,
       count(*) FILTER (WHERE actual IS NOT DISTINCT FROM expected) AS matching,
       count(*) FILTER (WHERE actual IS DISTINCT FROM expected) AS mismatches
FROM dp_route_check;
`
fs.writeFileSync(path.join(HERE, '03_dp_check_routes.sql'), check)

console.log(`02_dp_starting_data.sql: ${approvers.length} approvers, ${sup.length} supporting rule rows, ${acc.length} branch account rows, ${mk.length} marketing rule rows, ${kindRows.length} expense types, ${listRows.length} list values`)
console.log(`sub expenses: ${subRows.length} rows (${usedPairs.size} Expense For + expense type pairs)${SUB_EXPENSES_ARE_SAMPLE ? ' - SAMPLE' : ''}`)
console.log(`03_dp_check_routes.sql: ${cases.length} checks`)
console.log('not loaded:', skipped)
if (clashes.size) console.log('clashes:', [...clashes])
if (warnings.length) console.log('warnings:', warnings)
