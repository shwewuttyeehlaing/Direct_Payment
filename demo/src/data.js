/* =====================================================================
   Direct Payment DEMO data + rules.
   Requesters and sample requests are FAKE. Supporting approval rules and approver names are REAL
   (src/rules.json, from the SharePoint export). Form fields/lists come from the 5 live Power Apps
   entry forms (19-Nov-26): Direct Payment Request_v7, -MKT_v3, (Supplier Payment)_v2, BR_..._v5, BR_...-MKT_v4
   ===================================================================== */
import RULES from './rules.json'

/* ---------- form type + branch replace the 5 apps ----------
   (team, 19-Nov-26) Supporting HO/Br · Marketing HO/Br · Supplier HO only · Intercompany HO only (not in demo yet)
   1) KIND  = form type the user picks : SUPPORTING | MARKETING | SUPPLIER
   2) WHERE = from the user's profile  : HO (head office) | a branch  */
export const KINDS = {
  SUPPORTING: {
    label: 'Supporting', tone: 'gt', prefix: 'DPF',
    blurb: 'Admin, logistics, bank charges and other expense types',
    approvedBy: 'Approvers depend on the expense type',
  },
  MARKETING: {
    label: 'Marketing', tone: 'mt', prefix: 'DPFM',
    blurb: 'Charged to a principal claim or a PG / PDG budget',
    approvedBy: 'Approvers follow the DOA',
  },
  SUPPLIER: {
    label: 'Supplier', tone: 'sd', prefix: 'DPS', hoOnly: true,
    blurb: 'Pay a supplier for an invoice',
    approvedBy: 'Head Office only',
  },
}
// Form types this branch may use (branches don't use Supplier)
export const kindsFor = (branch) => Object.keys(KINDS).filter((k) => branch === 'HO' || !KINDS[k].hoOnly)

// Which old Power Apps form a combination replaces (shown on the screen)
export function oldFormOf(kind, branch) {
  const br = branch !== 'HO'
  if (kind === 'SUPPORTING') return br ? 'BR_Direct Payment Request_v5' : 'Direct Payment Request_v7'
  if (kind === 'MARKETING') return br ? 'BR_Direct Payment Request-MKT_v4' : 'Direct Payment Request-MKT_v3'
  return 'Direct Payment Request (Supplier Payment)_v2'   // Head Office only
}

/* Branch dropdown, REAL (live forms, 19-Nov-26):
   - Head Office forms (main, MKT, Supplier) list only "Yangon"  -> HO
   - BR forms list the 12 branches below.
   value = code used in the form number. Known from real numbers: BGO, MGW, MDY, NPT, TGI.
   The other codes are GUESSES (first letters) until the team confirms them. */
export const BRANCHES = [
  { value: 'HO', label: 'Yangon (Head Office)', meta: 'Head Office' },
  { value: 'BGO', label: 'Bago', meta: 'Branch' },
  { value: 'HTD', label: 'Hinthada', meta: 'Branch · code guessed' },
  { value: 'MGW', label: 'Magway', meta: 'Branch' },
  { value: 'MDY', label: 'Mandalay', meta: 'Branch' },
  { value: 'MLM', label: 'Mawlamyine', meta: 'Branch · code guessed' },
  { value: 'MDYPDG', label: 'MDY-PDG', meta: 'Branch · code guessed' },
  { value: 'MMY', label: 'Myaungmya', meta: 'Branch · code guessed' },
  { value: 'NPT', label: 'Naypyitaw', meta: 'Branch' },
  { value: 'PTN', label: 'Pathein', meta: 'Branch · code guessed' },
  { value: 'PPN', label: 'Pyapon', meta: 'Branch · code guessed' },
  { value: 'TGI', label: 'Taunggyi', meta: 'Branch' },
  { value: 'TGU', label: 'Taungoo', meta: 'Branch' },
]
export const branchName = (code) => BRANCHES.find((b) => b.value === code)?.label || code

/* ---------- dropdown lists ----------
   REAL = read from the live Power Apps dropdowns (19-Nov-26, view only).
   SAMPLE = made up, still needed from the team. */
/* Bill to (user, 30-Nov-26): the requester picks ONE of two companies; every invoice must be made out to it.
   "Pahtama Group Distribution" also accepts how invoices often write it: Pahtama, Pahtama Group,
   Pahtama Group Company Limited, ပထမ ကုမ္ပဏီ (any case / dots / "Co., Ltd"). */
export const BILL_TO = ['Pahtama Group Distribution', 'Premium Distribution']
const IS_PAHTAMA = /pahtama|pa\s*hta\s*ma|ပထမ/i
const IS_PREMIUM = /premium\s*distribution/i
// is the Bill to written on an invoice the company chosen on the form? (nothing chosen: any of the two)
export function billToMatches(written, chosen) {
  const s = String(written || '')
  if (chosen === 'Premium Distribution') return IS_PREMIUM.test(s)
  if (chosen) return IS_PAHTAMA.test(s) && !IS_PREMIUM.test(s)
  return IS_PAHTAMA.test(s) || IS_PREMIUM.test(s)
}

/* Supplier on the invoice vs the Supplier name on the form: same name, or one contains the other, or a shared real word.
   (Not exact: "Rosana Floral (Floral Service, Weddings...)" matches "Rosana Floral".) */
const NAME_FILLER = new Set(['co', 'ltd', 'limited', 'company', 'the', 'and', 'shop', 'store', 'trading', 'group', 'service', 'services',
  'enterprise', 'enterprises', 'mart', 'myanmar', 'yangon', 'mandalay', 'township', 'road', 'street', 'no'])
const nameWords = (s) => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^\p{L}\p{M}\p{N}]+/u)
  .filter((w) => w.length >= 3 && !NAME_FILLER.has(w))
export function namesMatch(a, b) {
  const x = String(a || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ''), y = String(b || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
  if (!x || !y) return false
  if (x.includes(y) || y.includes(x)) return true
  const wa = new Set(nameWords(a))
  return nameWords(b).some((w) => wa.has(w))
}

/* Invoice numbers vs the Description (user, 01-Dec-26). Requesters write them like
   "... (LFT365/2026) & ... (LFT366/2026) ...". Compared without spaces / case, Myanmar digits as 0-9.
   "LFT365" in the description also counts for the invoice "LFT365/2026". */
const MM_DIGITS = '၀၁၂၃၄၅၆၇၈၉'
const normNo = (s) => String(s || '').replace(/[၀-၉]/g, (d) => MM_DIGITS.indexOf(d)).toUpperCase()
  .replace(/^(?:(?:INVOICE|RECEIPT)\s*NO|NO)[.:#\s]+/, '').replace(/\s+/g, '')   // "No. LFT365" -> "LFT365" (keeps "INV-1001")
const baseNo = (n) => n.split('/')[0]
export function descHasInvoiceNo(description, invoiceNo) {
  const d = normNo(description), n = normNo(invoiceNo)
  if (!n) return true
  if (d.includes(n)) return true
  const b = baseNo(n)
  return b !== n && b.length >= 4 && /\d/.test(b) && /[A-Z]/.test(b) && d.includes(b)
}
/* numbers written in the description that look like the uploaded ones (same letters in front, e.g. "LFT")
   but have no uploaded invoice: "LFT367/2026" */
export function descInvoiceNosWithoutFile(description, invoiceNos) {
  const nos = invoiceNos.map(normNo).filter(Boolean)
  const prefixes = [...new Set(nos.map((n) => (n.match(/^[A-Z]{2,}/) || [])[0]).filter(Boolean))]
  const found = new Set()
  for (const p of prefixes) {
    for (const m of normNo(description).matchAll(new RegExp(`${p}-?\\d+(?:/\\d{2,4})?`, 'g'))) found.add(m[0])
  }
  return [...found].filter((w) => !nos.some((n) => n === w || baseNo(n) === w || n === baseNo(w)))
}
// both checks together (warnings only since 01-Dec-26). Results from before 01-Dec-26 have no invoice_no: no check.
export function invoiceNoProblems(aiCheck, description) {
  const inv = (aiCheck?.invoices || []).filter((i) => !i.duplicate_of && i.invoice_no !== undefined)
  if (!inv.length || description == null) return { missing: [], extra: [] }
  const nos = inv.filter((i) => i.invoice_no).map((i) => i.invoice_no)
  return { missing: inv.filter((i) => i.invoice_no && !descHasInvoiceNo(description, i.invoice_no)), extra: descInvoiceNosWithoutFile(description, nos) }
}

export const LISTS = {
  // PDG / PG on every form. The live HO Supporting form also has "Refresh Delight",
  // but the user asked to remove it from the new site (25-Nov-26).
  expenseFor: ['PDG', 'PG'],
  paymentFor: ['PDG', 'PG'],   // REAL (Supplier form)
  // REAL (same on main, MKT and BR; BR calls it "Payment Method")
  paymentType: ['Cash (with receipt)', 'Cash (without receipt)', 'Bank Transfer (with receipt)', 'Bank Transfer (without receipt)', 'Cheque'],
  currency: [{ value: 'MMK', label: 'Myanmar Kyats' }, { value: 'USD', label: 'USD' }, { value: 'THB', label: 'THB' }],   // REAL
  budgetSource: ['Principal Claims', 'PG Budget', 'PDG Budget', 'PDG Principal Claims'],   // REAL (radio buttons)
  departments: ['Abbott Marketing', 'Account', 'Audit, Risk, and Compliance', 'Business Development', 'Corporate Service',
    'Finance', 'General Trade', 'Human Resources', 'Import and Export', 'Information Technology', 'Management',
    'Market Development', 'Modern Trade & Food Service', 'Order Management', 'Sub-Distribution', 'Warehouse & Logistics'],   // REAL
  // REAL names, but only the first 8 of a long list (real site: load from SAP / DWBI)
  suppliers: ['ABC International Ltd', 'ACE MYANMAR DISTRIBUTION GROUP CO.,', 'All Time Top Co.,Ltd', 'Arctic Sun Co., Ltd',
    'ASIA GOLDEN SEA CO.LTD', 'Asiatic Mart Holding PTE LTD', 'Aung Naing Thitsar Co., Ltd', 'Aurora Confectionery'],
}

/* Principal / brand, REAL: the Marketing rules file lists every principal + brand that has approvers,
   per business unit. Doca, Sponsorship and New Product Sample have one fixed "principal" each. */
export const principalOptions = (bu) => Object.keys(RULES.principals[bu] || {})
export const brandOptions = (bu, principal) => RULES.principals[bu]?.[principal] || []
export const fixedPrincipalOf = (bu, expenseType) => (expenseType && expenseType !== 'Marketing' ? RULES.fixedPrincipal[`${bu}|${expenseType}`] || null : null)
export const currencyName = (c) => LISTS.currency.find((x) => x.value === c)?.label || c
/* Expense Type, REAL (live forms, 19-Nov-26): the list depends on form type + HO/branch + Expense For.
   Marketing HO and Marketing BR have the same lists. */
const HO_PDG_PG_COMMON = ['Admin Expense', 'Export Payment', 'HR Expense (C&B)', 'HR Expense (Recruitment & Training)', 'I&E Expense',
  'IT Expense (ERP)', 'IT Expense (Hardware)', 'Order Management (OM) Expense']
export const EXPENSE_TYPES = {
  SUPPORTING_HO: {
    PDG: [...HO_PDG_PG_COMMON.slice(0, 1), 'Admin Expense(Branches Operation)', ...HO_PDG_PG_COMMON.slice(1), 'WH & Logistic Expense'],
    PG: [...HO_PDG_PG_COMMON, 'RA Expense', 'WH & Logistic Expense'],
  },
  SUPPORTING_BR: {
    PDG: ['Admin Expense', 'IT Expense (Hardware)'],
    PG: ['Admin Expense', 'HR Expense', 'IT Expense (ERP)', 'IT Expense (Hardware)', 'Order Management (OM) Expense', 'WH & Logistic Expense'],
  },
  MARKETING: {
    PDG: ['Marketing', 'New Product Sample Expense', 'Sponsorship'],
    PG: ['Doca', 'Marketing', 'New Product Sample Expense'],
  },
}
/* ---------- Sub expense -> GL account (Expense For + Expense type + Sub expense) ----------
   SAMPLE (26-Nov-26): sub expense names and GL codes are MADE UP to show the idea; the user will send the real
   GL mapping. GL code format like the Promotion form (11 digits). PG codes start 61, PDG codes start 62.
   Every expense type has sub expenses (user, 26-Nov-26: "not only Admin, for all") - Supporting and Marketing.
   Supplier has no expense type, so no sub expense. The approval route does NOT change with the sub expense. */
export const SUB_EXPENSES_ARE_SAMPLE = true
const SUB_EXPENSE_NAMES = {
  'Admin Expense': [['Fuel', 'Fuel Expense'], ['Grab / Taxi', 'Travelling - Local Transport'], ['U9 Phone Bill', 'Telephone & Internet'],
    ['Office Stationery', 'Printing & Stationery'], ['Electricity Bill', 'Utilities - Electricity'], ['Office Repair', 'Repair & Maintenance - Office']],
  'Admin Expense(Branches Operation)': [['Fuel', 'Fuel Expense'], ['Grab / Taxi', 'Travelling - Local Transport'], ['U9 Phone Bill', 'Telephone & Internet'],
    ['Branch Rental', 'Rental - Office'], ['Electricity Bill', 'Utilities - Electricity']],
  'WH & Logistic Expense': [['Transportation', 'Freight & Transportation'], ['Loading / Unloading', 'Labour - Loading & Unloading'],
    ['Warehouse Rental', 'Rental - Warehouse'], ['Packing Materials', 'Packing Materials'], ['Vehicle Repair', 'Repair & Maintenance - Vehicle']],
  'IT Expense (Hardware)': [['Laptop / PC', 'IT Hardware'], ['Printer & Toner', 'IT Consumables'], ['Network Equipment', 'IT Hardware - Network']],
  'IT Expense (ERP)': [['License Fee', 'Software License'], ['Support & Maintenance', 'Software Maintenance']],
  'HR Expense (C&B)': [['Medical', 'Staff Medical'], ['Staff Welfare', 'Staff Welfare'], ['Uniform', 'Staff Uniform']],
  'HR Expense (Recruitment & Training)': [['Job Advertisement', 'Recruitment Expense'], ['Training Fee', 'Staff Training']],
  'HR Expense': [['Staff Welfare', 'Staff Welfare'], ['Medical', 'Staff Medical']],
  'I&E Expense': [['Customs Duty', 'Import Duty'], ['Clearing Charges', 'Clearing & Forwarding']],
  'Order Management (OM) Expense': [['Courier', 'Postage & Courier'], ['Bank Charges', 'Bank Charges']],
  'RA Expense': [['Registration Fee', 'Regulatory Fees'], ['Product Testing', 'Regulatory - Lab Testing']],
  'Export Payment': [['Freight Charges', 'Export Freight'], ['Export Documentation', 'Export Documentation Fees'], ['Customs Clearance', 'Export Clearing & Forwarding']],
  // Marketing (HO and branch)
  'Marketing': [['Display / POSM', 'Marketing - POSM & Display'], ['Sampling', 'Marketing - Sampling'], ['Event / Activation', 'Marketing - Events'],
    ['Advertising', 'Marketing - Advertising & Media'], ['Promoter Salary', 'Marketing - Promoter Cost'], ['Trade Incentive', 'Marketing - Trade Incentive']],
  'Doca': [['Listing Fee', 'Doca - Listing Fee'], ['Display Fee', 'Doca - Display Fee']],
  'New Product Sample Expense': [['Product Samples', 'New Product - Samples'], ['Sample Delivery', 'New Product - Sample Delivery'], ['Lab Testing', 'New Product - Testing']],
  'Sponsorship': [['Event Sponsorship', 'Sponsorship - Events'], ['Sports Sponsorship', 'Sponsorship - Sports'], ['Community / CSR', 'Sponsorship - CSR']],
}
// { 'PG|Admin Expense': [{ sub: 'Fuel', glCode: '61010000001', glName: 'Fuel Expense' }, ...], 'PDG|Admin Expense': [...] }
export const SUB_EXPENSES = Object.fromEntries(['PG', 'PDG'].flatMap((bu) =>
  Object.entries(SUB_EXPENSE_NAMES).map(([type, subs], t) => [`${bu}|${type}`, subs.map(([sub, glName], i) => ({
    sub, glName, glCode: `${bu === 'PDG' ? '62' : '61'}${String(t + 1).padStart(2, '0')}00000${String(i + 1).padStart(2, '0')}`,
  }))])))
export const subExpenseOptions = (expenseFor, expenseType) => SUB_EXPENSES[`${expenseFor}|${expenseType}`] || []
export const glOf = (expenseFor, expenseType, sub) => subExpenseOptions(expenseFor, expenseType).find((x) => x.sub === sub) || null
// name of a GL code typed by hand (GL account "Edit" button); '' when the code is not in the list
export const glNameOf = (code) => Object.values(SUB_EXPENSES).flat().find((x) => x.glCode === String(code).trim())?.glName || ''

export const expenseTypeOptions = (kind, branch, expenseFor) => {
  const group = kind === 'MARKETING' ? 'MARKETING' : branch === 'HO' ? 'SUPPORTING_HO' : 'SUPPORTING_BR'
  return EXPENSE_TYPES[group]?.[expenseFor] || []
}
/* Payee bank info. Live forms (19-Nov-26): Bank Transfer (with/without receipt) or Cheque shows
   Payee Name + Bank Account Number. Cash shows nothing. Marketing BR never shows them; Supplier has no payment type.
   New site (user, 25-Nov-26): the typed account number is replaced by Payee's bank -> Payee's bank account dropdowns. */
export const needsBankInfo = (kind, branch, paymentType) =>
  kind !== 'SUPPLIER' && !(kind === 'MARKETING' && branch !== 'HO') && /^(Bank Transfer|Cheque)/.test(paymentType || '')
// Expense For options: PDG / PG for every form type and branch
export const expenseForOptions = () => LISTS.expenseFor

/* ---------- Payee's bank -> payee's bank account (Bank Transfer / Cheque) ----------
   SAMPLE mapping: the user will send the real one. Replace BANKS below (or load it from a CSV like the rules).
   Shape: { bank: [ 'account label', ... ] } */
export const BANKS_ARE_SAMPLE = true
export const BANKS = {
  'Sample Bank A': ['Sample Bank A · Current A/C · SAMPLE-0001', 'Sample Bank A · Savings A/C · SAMPLE-0002'],
  'Sample Bank B': ['Sample Bank B · Current A/C · SAMPLE-0101'],
  'Sample Bank C': ['Sample Bank C · Current A/C · SAMPLE-0201', 'Sample Bank C · USD A/C · SAMPLE-0202'],
}

/* =====================================================================
   APPROVAL ROUTE
   - Supporting: REAL rules from the SharePoint export (src/rules.json, made by tools/import-rules.mjs)
       route = expense type + business unit (Expense For) + amount tier (T1-T6 by currency)
       HO: Department approver -> Management (if set) -> Account check (if set) -> Finance
       BR: Department approver -> Management (if set) -> Branch account (BR-AccApprovers) -> Finance
       + Cashier at the end (not in the rule files; kept from the old forms, sample name)
   - Marketing: REAL rules (EXP-MKT) · Supplier: FIXED 5 people for any amount (sample names for now)
   ===================================================================== */
const TIERS = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']

// amount -> tier, e.g. 1,200,000 MMK -> T2 "≤ 2,000,000 MMK"
export function tierOf(amount, currency = 'MMK') {
  const caps = RULES.tiers[currency] || RULES.tiers.MMK
  const n = Number(amount || 0)
  for (const t of TIERS.slice(0, 5)) {
    if (n <= caps[t]) return { tier: t, label: `≤ ${caps[t].toLocaleString('en-US')} ${currency}` }
  }
  return { tier: 'T6', label: `> ${caps.T5.toLocaleString('en-US')} ${currency}` }
}

const person = (id) => {
  const a = RULES.approvers[id]
  return a ? { approverName: a.name, temp: a.temp } : { approverName: `Approver #${id} (not in approver list)`, temp: '' }
}

// the route needs these boxes first (the amount decides the tier, so the approvers are unknown without it)
const waitingFor = (missing) => ({ steps: [], source: 'rules', problems: [], missing,
  waiting: `The approvers appear after you fill: ${missing.join(', ')}.` })

export function routeFor(f) {
  if (f.kind === 'MARKETING') return marketingRoute(f)
  if (f.kind === 'SUPPLIER') return { steps: supplierRoute(), source: 'sample', problems: [], note: SUPPLIER_ROUTE_IS_SAMPLE ? 'Sample names' : null }
  const missing = [!f.expenseFor && 'Expense For', !f.expenseType && 'Expense Type', !(Number(f.amount) > 0) && 'Amount'].filter(Boolean)
  if (missing.length) return waitingFor(missing)
  const t = tierOf(f.amount, f.currency)
  const ho = f.branch === 'HO'
  const table = ho ? RULES.supportingHO : RULES.supportingBR
  // only "Export Payment" depends on the department (Warehouse / Finance)
  const deptKey = /warehouse/i.test(f.department || '') ? 'Warehouse' : /finance|account/i.test(f.department || '') ? 'Finance' : ''
  const rule = (table[`${f.expenseType}|${f.expenseFor}|${deptKey}`] || table[`${f.expenseType}|${f.expenseFor}|`])?.[t.tier]
  const list = ho ? 'SPEXP-HO' : 'SPEXP-BR'
  if (!rule) {
    return { steps: [], source: 'rules', tier: t, problems: [`No approval rule for "${f.expenseType}" (${f.expenseFor}) in ${list}${deptKey ? `, department ${deptKey}` : ''}. Ask the team to add it.`] }
  }
  const problems = []
  const s = [{ role: 'Department approver', ...person(rule.dpt) }]
  if (rule.mgt) s.push({ role: 'Management', ...person(rule.mgt) })
  if (ho) {
    if (rule.acc) s.push({ role: 'Account check', ...person(rule.acc) })
  } else {
    const acc = RULES.branchAccount[f.branch]?.byType[f.expenseType]
    if (acc) s.push({ role: 'Branch account', approverName: acc, temp: '' })
    else problems.push(`Branch account person not set for ${branchName(f.branch)} / ${f.expenseType} (SPEXP-BR-AccApprovers)`)
  }
  s.push({ role: 'Finance', ...person(rule.fin) })
  s.push({ role: 'Cashier (not in rule files)', approverName: APPROVERS.Cashier, temp: '' })
  return { steps: s.map((x, i) => ({ ...x, stepNo: i + 1 })), source: 'rules', tier: t, problems }
}

/* Marketing: REAL rules (EXP-MKT) - BU + expense type + principal + brand + tier
   -> Department? -> Management? -> Account check -> AR principal check? -> Finance (+ sample Cashier) */
function marketingRoute(f) {
  const fixed = fixedPrincipalOf(f.expenseFor, f.expenseType)
  const principal = fixed?.principal ?? f.principal
  const brand = fixed?.brand ?? f.brand
  const missing = [!f.expenseFor && 'Expense For', !f.expenseType && 'Expense Type', !principal && 'Principal', !brand && 'Brand',
    !(Number(f.amount) > 0) && 'Amount'].filter(Boolean)
  if (missing.length) return waitingFor(missing)
  const t = tierOf(f.amount, f.currency)
  const mkKey = `${f.expenseFor}|${f.expenseType}|${principal}|${brand}`
  const rule = RULES.marketing[mkKey]?.[t.tier]
  if (!rule) {
    return { steps: [], source: 'rules', tier: t, problems: [`No Marketing approval rule for ${principal} / ${brand} (${f.expenseFor}, ${f.expenseType}) at ${t.tier}. Ask the team to add it.`] }
  }
  const problems = []
  const s = []
  if (rule.dpt) s.push({ role: 'Department approver', ...person(rule.dpt) })
  if (rule.mgt) s.push({ role: 'Management', ...person(rule.mgt) })
  if (rule.acc) s.push({ role: 'Account check', ...person(rule.acc) })
  if (rule.ar) s.push({ role: 'AR principal check', ...person(rule.ar) })
  else if (f.expenseType !== 'Doca') problems.push('No AR principal check in the rule file for this brand and tier.')
  if (rule.fin) s.push({ role: 'Finance', ...person(rule.fin) })
  else problems.push('No Finance approver in the rule file for this brand and tier.')
  s.push({ role: 'Cashier (not in rule files)', approverName: APPROVERS.Cashier, temp: '' })
  // sub-group BUs in the CSV (PG_ -> PG, Premium / PDG-PSL -> PDG), added 25-Nov-26
  const fromBU = RULES.marketingSourceBU?.[mkKey]
  const clash = RULES.marketingConflicts?.[mkKey]
  if (clash) problems.push(`${principal} / ${brand} is also in rule group "${clash}" with different approvers. This uses the ${f.expenseFor} version — the team should confirm.`)
  const notes = [
    fromBU && `Rule from EXP-MKT group "${fromBU}", counted as ${f.expenseFor}.`,
    f.branch !== 'HO' && 'Branch steps (Branch In-charge, branch account) are not in the Marketing rule file — same route as Head Office for now.',
  ].filter(Boolean)
  return { steps: s.map((x, i) => ({ ...x, stepNo: i + 1 })), source: 'rules', tier: t, problems, note: notes.join(' ') || null }
}

/* SUPPLIER (user, 01-Dec-26): the DOA is FIXED - the same 5 people for every supplier payment, any amount
   (Supplier = Head Office only). Roles = the approver boxes on the old Supplier form.
   SAMPLE names until the user sends the real 5 people: replace the names and set SUPPLIER_ROUTE_IS_SAMPLE = false. */
export const SUPPLIER_ROUTE_IS_SAMPLE = true
export const SUPPLIER_ROUTE = [
  { role: 'Department Head', approverName: 'Daw Thida Oo' },
  { role: 'Management', approverName: 'U Zaw Min' },
  { role: 'Management 2', approverName: 'Daw Su Mon' },
  { role: 'Account', approverName: 'Ko Htet Aung' },
  { role: 'Finance', approverName: 'Daw May Thu' },
]
const supplierRoute = () => SUPPLIER_ROUTE.map((x, i) => ({ stepNo: i + 1, ...x, temp: '' }))

// One made-up person per role, for SAMPLE routes only
export const APPROVERS = {
  'Branch In-charge (BIC)': 'U Kyaw Win',
  'Department Head (BIC)': 'U Kyaw Win',
  'Department Head': 'Daw Thida Oo',
  'Management': 'U Zaw Min',
  'Management 2': 'Daw Su Mon',
  'Branch Account': 'Ma Ei Phyu',
  'HO Account': 'Ko Htet Aung',
  'Account': 'Ko Htet Aung',
  'Account Record': 'Ko Htet Aung',
  'AR Principal Check': 'Ma Yadanar',
  'Finance': 'Daw May Thu',
  'Cashier': 'Ma Nilar',
}

/* ---------- demo users (fake) ---------- */
export const USERS = [
  { id: 'u1', name: 'Aye Chan', email: 'aye.chan@demo.local', position: 'Admin Officer', department: 'Corporate Service', branch: 'HO', isRequester: true },
  { id: 'u2', name: 'Min Thant', email: 'min.thant@demo.local', position: 'Sales Supervisor', department: 'Sub-Distribution', branch: 'MGW', isRequester: true },
  { id: 'u3', name: 'Hnin Wai', email: 'hnin.wai@demo.local', position: 'Promotion Team Leader', department: 'Market Development', branch: 'MDY', isRequester: true },
  { id: 'u4', name: 'Demo Approver', email: 'approver@demo.local', position: 'Acts as every approver', department: 'Finance', branch: 'HO', isApprover: true, actsAsAll: true },
]

/* ---------- status ---------- */
export const STATUS_META = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  IN_APPROVAL: { label: 'In approval', tone: 'info' },
  APPROVED: { label: 'Approved', tone: 'good' },
  PAID: { label: 'Paid', tone: 'good' },
  REJECTED: { label: 'Rejected', tone: 'bad' },
  PENDING: { label: 'Pending', tone: 'info' },
  WAITING: { label: 'Waiting', tone: 'neutral' },
}

/* ---------- money ---------- */
export const money = (n, cur = 'MMK') => `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${cur}`
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')
export const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')
export const daysSince = (iso) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso)) / 864e5)) : 0)

/* Amount (Text): the live forms fill this box automatically, e.g. 58423 -> "fifty eight thousand, four hundred twenty three kyats" */
const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
function under1000(n) {
  const h = Math.floor(n / 100), r = n % 100
  const parts = []
  if (h) parts.push(`${ONES[h]} hundred`)
  if (r) parts.push(r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ' ' + ONES[r % 10] : ''}`)
  return parts.join(' ')
}
export function amountInWords(value, cur = 'MMK') {
  const n = Math.floor(Number(value))
  if (!n || n < 0) return ''
  const unit = { MMK: 'kyats', USD: 'US dollars', THB: 'baht' }[cur] || cur
  const scales = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']]
  let rest = n
  const parts = []
  for (const [size, name] of scales) {
    if (rest >= size) { parts.push(`${under1000(Math.floor(rest / size))} ${name}`); rest %= size }
  }
  if (rest) parts.push(under1000(rest))
  return `${parts.join(', ')} ${unit}`
}

/* ---------- form number: DPF-MGW-41688 style ---------- */
export function nextFormId(kind, branch, requests) {
  const prefix = `${KINDS[kind].prefix}-${branch}`
  const max = requests.reduce((m, r) => Math.max(m, Number(r.formId.split('-').pop()) || 0), 41700)
  return `${prefix}-${max + 1}`
}

/* ---------- sample requests ---------- */
const ago = (days, hours = 0) => new Date(Date.now() - days * 864e5 - hours * 36e5).toISOString()

function sample({ formId, kind, branch, status, doneSteps: wanted, rejectAt, requester, daysAgo, ...rest }) {
  const u0 = USERS.find((x) => x.id === requester)
  const route = routeFor({ kind, branch, department: u0.department, currency: 'MMK', ...rest }).steps
  // routes have different lengths now: keep a request "in approval" on a real step
  const doneSteps = status === 'IN_APPROVAL' ? Math.min(wanted, route.length - 1) : wanted
  const submittedAt = ago(daysAgo, 3)
  const steps = route.map((s, i) => {
    let st = 'WAITING', actedAt = null, comment = null, assignedAt = null
    if (i < doneSteps) { st = 'APPROVED'; actedAt = ago(daysAgo - i - 1 < 0 ? 0 : daysAgo - i - 1, 1) }
    else if (status === 'REJECTED' && i === rejectAt) { st = 'REJECTED'; actedAt = ago(1); comment = 'Please attach the original invoice.' }
    else if (status === 'IN_APPROVAL' && i === doneSteps) { st = 'PENDING'; assignedAt = ago(Math.max(0, daysAgo - doneSteps), 2) }
    return { ...s, status: st, actedAt, assignedAt, comment }
  })
  const u = USERS.find((x) => x.id === requester)
  const history = [{ action: 'Submitted', by: u.name, at: submittedAt },
    ...steps.filter((s) => s.actedAt).map((s) => ({ action: s.status === 'APPROVED' ? 'Approved' : 'Rejected', by: `${s.approverName} (${s.role})`, at: s.actedAt, comment: s.comment }))]
  return {
    formId, kind, branch, status, submittedAt, steps, history,
    requesterId: u.id, requesterName: u.name, requesterEmail: u.email, requesterPosition: u.position, department: u.department,
    ccEmails: '', attachments: [], currency: 'MMK', ...rest,
  }
}

export const SAMPLE_REQUESTS = [
  sample({ formId: 'DPF-MGW-41688', kind: 'SUPPORTING', branch: 'MGW', status: 'IN_APPROVAL', doneSteps: 1, requester: 'u2', daysAgo: 3,
    expenseFor: 'PG', expenseType: 'Admin Expense', amount: 58423, paymentType: 'Cash (without receipt)',
    description: 'SD bank charges for Aug 2026 (1.8.2026 – 31.8.2026).',
    attachments: [{ name: 'Bank charges Aug.xlsx' }, { name: 'Bank statement Aug.pdf' }] }),
  sample({ formId: 'DPFM-MDY-41690', kind: 'MARKETING', branch: 'MDY', status: 'IN_APPROVAL', doneSteps: 3, requester: 'u3', daysAgo: 5,
    expenseFor: 'PG', expenseType: 'Marketing', principal: 'Nagar Pyan', brand: 'Nagar Pyan', budgetSource: 'Principal Claims',
    amount: 240000, paymentType: 'Cash (with receipt)',
    description: 'Promoter gift fee for Nagar Pyan activation, GT outlets (16–19 Jan). Principal claim NP/4/01/006.',
    attachments: [{ name: 'Promoter list.xlsx' }] }),
  sample({ formId: 'DPS-HO-41692', kind: 'SUPPLIER', branch: 'HO', status: 'IN_APPROVAL', doneSteps: 2, requester: 'u1', daysAgo: 2,
    paymentFor: 'Invoice payment', supplier: 'Golden Pack Co., Ltd.', amount: 3850000,
    description: 'Carton boxes for Q4 repacking – invoice GP-2026-1182.', attachments: [{ name: 'Invoice GP-2026-1182.pdf' }] }),
  sample({ formId: 'DPF-HO-41685', kind: 'SUPPORTING', branch: 'HO', status: 'PAID', doneSteps: 5, requester: 'u1', daysAgo: 12,
    expenseFor: 'PG', expenseType: 'Admin Expense', amount: 175000, paymentType: 'Bank Transfer (with receipt)',
    description: 'Air-conditioner repair, 3rd floor meeting room.', attachments: [{ name: 'Repair quotation.pdf' }] }),
  sample({ formId: 'DPFM-HO-41687', kind: 'MARKETING', branch: 'HO', status: 'REJECTED', doneSteps: 2, rejectAt: 2, requester: 'u3', daysAgo: 6,
    expenseFor: 'PG', expenseType: 'Marketing', principal: 'P&G', brand: 'Oral-B', budgetSource: 'PG Budget',
    amount: 25000, paymentType: 'Cash (with receipt)', description: 'Oral-B shelf talkers printing.' }),
  sample({ formId: 'DPF-MGW-41689', kind: 'SUPPORTING', branch: 'MGW', status: 'IN_APPROVAL', doneSteps: 5, requester: 'u2', daysAgo: 9,
    expenseFor: 'PG', expenseType: 'WH & Logistic Expense', amount: 173000, paymentType: 'Cash (with receipt)',
    description: 'Truck tyre replacement for delivery van YGN-4B/2231.' }),
]
// The last step is the Cashier: when the cashier approves, the request is PAID.

/* ---------- tiny store in the browser (demo only) ---------- */
const KEY = 'dp-demo-v7'
export function loadRequests() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch { /* private window etc. */ }
  return structuredClone(SAMPLE_REQUESTS)
}
export function saveRequests(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* ignore */ }
}
export function resetRequests() {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
  try { localStorage.removeItem(DRAFTS_KEY) } catch { /* ignore */ }
  return structuredClone(SAMPLE_REQUESTS)
}

/* ---------- Drafts (requester saves now, submits later - one or several at once) ----------
   A draft = the form fields + file names. The files themselves are on the demo server under the draft id (DFT-...). */
const DRAFTS_KEY = 'dp-demo-drafts-v1'
export function loadDrafts() {
  try { return JSON.parse(localStorage.getItem(DRAFTS_KEY) || '[]') } catch { return [] }
}
export function saveDrafts(list) {
  try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(list)) } catch { /* ignore */ }
}
export const newDraftId = () => `DFT-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`

/* What must be filled before Submit (mirrors the * on the live forms). Used by the form and by My drafts. */
/* Invoice date must be within one month before today (user, 29-Nov-26): today 29-Nov-26 -> 29-Oct-26 to 29-Nov-26 is OK.
   Uses the AI's invoice_date_iso; checked on the day of Submit, so an old draft is checked again.
   old = too old (blocks Submit) · future = after today · noDate = no date read (both: the approver looks) */
export function invoiceDateCheck(aiCheck, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const y = today.getFullYear(), m = today.getMonth() - 1
  const from = new Date(y, m, Math.min(today.getDate(), new Date(y, m + 1, 0).getDate()))   // 31-Mar -> 28/29-Feb
  const out = { from, old: [], future: [], noDate: [] }
  for (const inv of aiCheck?.invoices || []) {
    if (inv.duplicate_of || inv.invoice_date_iso === undefined) continue   // undefined = result from before this rule
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(inv.invoice_date_iso)
    if (!d) { out.noDate.push(inv); continue }
    const day = new Date(+d[1], +d[2] - 1, +d[3])
    if (day < from) out.old.push(inv)
    else if (day > today) out.future.push(inv)
  }
  return out
}

/* aiCheck: the latest AI result for these files. Invoices marked "Paid" (27-Nov-26) and invoices
   older than one month (29-Nov-26) block Submit. */
export function requestChecks(f, aiCheck) {
  const isSup = f.kind === 'SUPPLIER', isMkt = f.kind === 'MARKETING'
  const route = f.kind ? routeFor(f).steps : []
  return [
    { k: 'Form type', ok: !!f.kind },
    ...(isSup ? [{ k: 'Payment for & supplier', ok: !!(f.paymentFor && f.supplier) }] : []),
    ...(f.kind && !isSup ? [{ k: 'Expense for & type', ok: !!(f.expenseFor && f.expenseType) }] : []),
    ...(isMkt ? [{ k: 'Principal, brand & budget', ok: !!(f.principal && f.brand && f.budgetSource) }] : []),
    ...(!isSup && subExpenseOptions(f.expenseFor, f.expenseType).length ? [{ k: 'Sub expense', ok: !!f.subExpense }] : []),
    ...(f.kind ? [{ k: 'Bill to', ok: BILL_TO.includes(f.billTo) }] : []),
    ...(f.kind && !isSup ? [{ k: 'Supplier name', ok: !!(f.supplierName || '').trim() }] : []),
    { k: 'Description', ok: !!(f.description || '').trim() },
    { k: 'Amount & currency', ok: Number(f.amount) > 0 && !!f.currency },
    ...(f.kind && !isSup ? [{ k: 'Payment type', ok: !!f.paymentType }] : []),
    ...(needsBankInfo(f.kind, f.branch, f.paymentType) ? [{ k: "Payee's name, bank & account", ok: !!((f.payeeName || '').trim() && f.bank && f.bankAccount) }] : []),
    { k: 'Requester details', ok: !!(f.requesterName && f.requesterPosition && f.department && f.branch) },
    { k: 'At least one attachment', ok: (f.attachments || []).length > 0 },
    ...(f.kind === 'SUPPORTING' || f.kind === 'MARKETING' ? [{ k: 'Approval rule found', ok: route.length > 0 }] : []),
    ...(paidMarks(aiCheck).length ? [{ k: 'Remove paid invoices', ok: false }] : []),
    ...(invoiceDateCheck(aiCheck).old.length ? [{ k: 'Invoices within one month', ok: false }] : []),
    ...((aiCheck?.invoices || []).some((i) => !i.duplicate_of && i.bill_to && !billToMatches(i.bill_to, f.billTo)) ? [{ k: `Invoices billed to ${f.billTo || 'Pahtama'}`, ok: false }] : []),
  ]
}

// "Paid" marks (user 01-Dec-26: Burmese words like "ရှင်းပြီး" never count, only the English word "Paid")
export const isPaidText = (t) => /paid/i.test(t || 'Paid')
export const isPaidInvoice = (i) => !!i?.paid_mark && isPaidText(i.paid_mark_text)
export const paidMarks = (aiCheck) => (aiCheck?.paid || []).filter((p) => isPaidText(p.text))
