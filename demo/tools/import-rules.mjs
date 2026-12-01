/* Turns the exported SharePoint lists (CSV, in C:\MyFolder\DirectPayment\) into src/rules.json for the demo.
   Run again whenever the CSV files change:   node tools/import-rules.mjs

   Inputs (exported 25-Nov-26):
     AmountMapping.csv           tiers T1-T6 per currency
     Approvers for dp.csv        approver ID -> name (+ temporary approver)
     SPEXP-HO-Approvers.csv      Supporting HO: expense type (+BU) + tier -> Dpt / Mgt / Acc check / Fin
     SPEXP-BR-Approvers.csv      Supporting BR: expense type (+BU) + tier -> Dpt / Mgt / Fin
     SPEXP-BR-AccApprovers.csv   Supporting BR: branch + expense type -> branch account person
     EXP-MKT-Approvers.csv       Marketing: BU + expense type + principal + brand + tier -> Dpt / Mgt / Acc / AR / Fin
   Emails are NOT copied into the demo, only names. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(here, '..', '..')             // C:\MyFolder\DirectPayment
const OUT = path.resolve(here, '..', 'src', 'rules.json')

// small CSV reader: quoted fields, commas inside quotes, empty fields
function readCsv(file) {
  const text = fs.readFileSync(path.join(SRC, file), 'utf8').replace(/^\uFEFF/, '')
  const rows = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const out = []
    let cur = '', q = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false; else cur += c }
      else if (c === '"') q = true
      else if (c === ',') { out.push(cur); cur = '' }
      else cur += c
    }
    out.push(cur)
    rows.push(out.map((s) => s.trim()))
  }
  const [head, ...body] = rows
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

// "Admin Expense-PDG" -> { type: "Admin Expense", bu: "PDG" }
function splitType(t) {
  for (const bu of ['PDG', 'Refresh Delight']) if (t.endsWith(`-${bu}`)) return { type: t.slice(0, -(bu.length + 1)), bu }
  return { type: t, bu: 'PG' }
}
const num = (s) => Number(String(s).replace(/,/g, ''))

// ---- tiers: T1..T5 caps; T6 = above the T5 cap
const tiers = {}
for (const r of readCsv('AmountMapping.csv')) {
  tiers[r.Currency] ??= {}
  tiers[r.Currency][r.AmountText] = num(r.Amount)
}

// ---- approvers: ID -> name (+ temporary approver while away)
const approvers = {}
for (const r of readCsv('Approvers for dp.csv')) {
  approvers[r.ID] = { name: r.ApproverName.replace(/\s+/g, ' ').trim(), temp: r.TempApproverName || '' }
}

// ---- Supporting HO / BR rules: key "type|BU|department" -> { T1: {dpt, mgt, acc, fin}, ... }
function rules(file, typeCol) {
  const out = {}
  for (const r of readCsv(file)) {
    const { type, bu } = splitType(r[typeCol])
    if (bu === 'Refresh Delight') continue               // removed from the new site (user, 25-Nov-26)
    const key = [type, bu, r.Department || ''].join('|')
    out[key] ??= {}
    out[key][r.Amount] = { dpt: r.DptApproverID || '', mgt: r.MgtApproverID || '', acc: r.AccCheckID || '', fin: r.FinApproverID || '' }
  }
  return out
}
const supportingHO = rules('SPEXP-HO-Approvers.csv', 'ExpenseType')
const supportingBR = rules('SPEXP-BR-Approvers.csv', 'Expense Type')

// ---- BR branch account person: branch code -> expense type -> name
const branchAccount = {}
for (const r of readCsv('SPEXP-BR-AccApprovers.csv')) {
  branchAccount[r.Branch] ??= { branchName: r.BranchName, byType: {} }
  branchAccount[r.Branch].byType[r.Expense] = r.Name
}

// ---- Marketing (EXP-MKT): key "BU|expense type|principal|brand" -> { T1: {dpt, mgt, acc, ar, fin}, ... }
//      The company has 2 BUs: PG (Pahtama Group) and PDG (Premium Distribution) = the form's Expense For.
//      The CSV also has sub-group BUs; user decided 25-Nov-26 to add them: PG_ (Abbott teams) -> PG,
//      Premium (PDG_ALL budgets) -> PDG, PDG-PSL -> PDG. If the same principal/brand/tier is also in the main BU,
//      the main BU row wins and the clash is listed in marketingConflicts. TEST principal rows are skipped.
const BU_MAP = { PG: 'PG', PDG: 'PDG', PG_: 'PG', Premium: 'PDG', 'PDG-PSL': 'PDG' }
const marketing = {}
const marketingSourceBU = {}                  // key -> CSV BU when it is not the main one (e.g. "PG_")
const marketingConflicts = {}                 // key -> CSV BU whose different rows were NOT used
const principals = { PG: {}, PDG: {} }        // Marketing expense type: BU -> principal -> [brands]
const fixedPrincipal = {}                     // other expense types: "BU|type" -> { principal, brand }
const skipped = {}
const mkRows = readCsv('EXP-MKT-Approvers.csv')
  .sort((a, b) => Number(BU_MAP[a.BU] !== a.BU) - Number(BU_MAP[b.BU] !== b.BU))   // main BU rows first
for (const r of mkRows) {
  const bu = BU_MAP[r.BU]
  if (!bu || r.Principal === 'TEST') { const k = `${r.BU}${r.Principal === 'TEST' ? ' (TEST)' : ''}`; skipped[k] = (skipped[k] || 0) + 1; continue }
  const key = [bu, r.ExpType, r.Principal, r.Brand].join('|')
  const rule = { dpt: r.DptApproverID || '', mgt: r.MgtApproverID || '', acc: r.AccCheckID || '', ar: r.ArAccCheckID || '', fin: r.FinApproverID || '' }
  marketing[key] ??= {}
  if (marketing[key][r.Amount]) {             // already set by the main BU
    if (JSON.stringify(marketing[key][r.Amount]) !== JSON.stringify(rule)) marketingConflicts[key] = r.BU
    continue
  }
  marketing[key][r.Amount] = rule
  if (bu !== r.BU) marketingSourceBU[key] = r.BU
  r.BU = bu
  if (r.ExpType === 'Marketing') {
    principals[r.BU][r.Principal] ??= []
    if (!principals[r.BU][r.Principal].includes(r.Brand)) principals[r.BU][r.Principal].push(r.Brand)
  } else {
    fixedPrincipal[`${r.BU}|${r.ExpType}`] = { principal: r.Principal, brand: r.Brand }
  }
}
for (const bu of Object.keys(principals)) {
  principals[bu] = Object.fromEntries(Object.entries(principals[bu]).sort(([a], [b]) => a.localeCompare(b)).map(([p, b]) => [p, b.sort()]))
}

fs.writeFileSync(OUT, JSON.stringify({ source: 'SharePoint export 25-Nov-26', tiers, approvers, supportingHO, supportingBR, branchAccount,
  marketing, marketingSourceBU, marketingConflicts, principals, fixedPrincipal, marketingSkipped: skipped }, null, 1))
console.log(`rules.json: ${Object.keys(approvers).length} approvers, ${Object.keys(supportingHO).length} HO rules, ${Object.keys(supportingBR).length} BR rules, ${Object.keys(branchAccount).length} branches with account person`)
console.log(`marketing: ${Object.keys(marketing).length} rule sets; principals PG ${Object.keys(principals.PG).length}, PDG ${Object.keys(principals.PDG).length}; from sub-group BUs ${Object.keys(marketingSourceBU).length}; conflicts ${JSON.stringify(marketingConflicts)}; skipped rows ${JSON.stringify(skipped)}`)
