/* =====================================================================
   Direct Payment DEMO data + rules.
   Requesters and sample requests are FAKE. Supporting approval rules and approver names are REAL
   (src/rules.json, from the SharePoint export). Form fields/lists come from the 5 live Power Apps
   entry forms (19-Nov-26): Direct Payment Request_v7, -MKT_v3, (Supplier Payment)_v2, BR_..._v5, BR_...-MKT_v4
   ===================================================================== */
import RULES from './rules.json'
import SUPPLIER_ROWS from './suppliers.json'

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
   - BR forms list the 11 branches below (senior, 14-Dec-26: MDY-PDG closed).
   value = code used in the form number (BICApproversList BranchCode). */
export const BRANCHES = [
  { value: 'HO', label: 'Yangon (Head Office)', meta: 'Head Office' },
  { value: 'BGO', label: 'Bago', meta: 'Branch' },
  { value: 'HTD', label: 'Hinthada', meta: 'Branch' },
  { value: 'MGW', label: 'Magway', meta: 'Branch' },
  { value: 'MDY', label: 'Mandalay', meta: 'Branch' },
  { value: 'MLM', label: 'Mawlamyine', meta: 'Branch' },
  { value: 'MYA', label: 'Myaungmya', meta: 'Branch' },
  { value: 'NPT', label: 'Naypyitaw', meta: 'Branch' },
  { value: 'PTN', label: 'Pathein', meta: 'Branch' },
  { value: 'PYP', label: 'Pyapon', meta: 'Branch' },
  { value: 'TGI', label: 'Taunggyi', meta: 'Branch' },
  { value: 'TGU', label: 'Taungoo', meta: 'Branch' },
]
export const branchName = (code) => BRANCHES.find((b) => b.value === code)?.label || code

/* ---------- dropdown lists ----------
   REAL = read from the live Power Apps dropdowns (19-Nov-26, view only).
   SAMPLE = made up, still needed from the team. */
/* Bill to (user, 30-Nov-26): the requester picks ONE of two companies; every invoice must be made out to it.
   "Pahtama Group" also accepts how invoices often write it: Pahtama, Pahtama Group,
   Pahtama Group Company Limited, ပထမ ကုမ္ပဏီ (any case / dots / "Co., Ltd"). */
export const BILL_TO = ['Pahtama Group', 'Premium Distribution']
// Bill to follows the business unit (user 07-Dec-26): Expense for (Supporting / Marketing) or Payment for (Supplier)
export const billToOf = (bu) => ({ PG: 'Pahtama Group', PDG: 'Premium Distribution' }[bu] || '')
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
export const normNo = (s) => String(s || '').replace(/[၀-၉]/g, (d) => MM_DIGITS.indexOf(d)).toUpperCase()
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
  paymentType: ['Cash (with receipt)', 'Cash (without receipt)', 'Bank Transfer (with receipt)', 'Bank Transfer (without receipt)', 'Cheque',
    'Pay'],   // 'Pay' = mobile wallet (user 07-Dec-26): then Pay service + Pay phone no + Payee name
  // mobile wallets for Payment type "Pay" (07-Dec-26)
  payService: ['KBZPay', 'WavePay', 'CB Pay', 'AYA Pay', 'UAB Pay', 'OnePay', 'MPitesan', 'OK Dollar', 'Other'],
  payServiceAlias: { kpay: 'KBZPay', kbzpay: 'KBZPay', wave: 'WavePay', wavemoney: 'WavePay', cbpay: 'CB Pay', ayapay: 'AYA Pay', uabpay: 'UAB Pay' },
  currency: [{ value: 'MMK', label: 'Myanmar Kyats' }, { value: 'USD', label: 'USD' }, { value: 'THB', label: 'THB' }],   // REAL
  budgetSource: ['Principal Claims', 'PG Budget', 'PDG Budget', 'PDG Principal Claims'],   // REAL (radio buttons)
  departments: ['Abbott Marketing', 'Account', 'Audit, Risk, and Compliance', 'Business Development', 'Corporate Service',
    'Finance', 'General Trade', 'Human Resources', 'Import and Export', 'Information Technology', 'Management',
    'Market Development', 'Modern Trade & Food Service', 'Order Management', 'Sub-Distribution', 'Warehouse & Logistics'],   // REAL
  // REAL (08-Dec-26): master doc\DirectPaymentRequest(SupplierPayment)_List.csv -> tools/import-suppliers.mjs -> suppliers.json
  suppliers: SUPPLIER_ROWS.map((s) => s.name),
}

/* Supplier form: the GL account depends on the SUPPLIER (user 05-Dec-26) - and on Payment for (PG 61..., PDG 62...).
   SAMPLE mapping until Finance sends the real supplier -> GL list (DB: dp.supplier_gl). */
export const SUPPLIER_GL_IS_SAMPLE = true
export function supplierGlOf(bu, supplier) {
  const i = LISTS.suppliers.indexOf(supplier)
  if (i < 0 || !bu) return null
  return { glCode: `${bu === 'PDG' ? '62' : '61'}20000${String(i + 1).padStart(4, '0')}`, glName: `Purchases - ${supplier}` }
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
/* Attachments in two groups (user 07-Dec-26): 'voucher' (invoice / receipt, read by the AI) and 'other' (kept, not read).
   Vouchers are required unless EVERY payment of the request is "... (without receipt)" - then any attachment is enough. */
export function vouchersRequired(f) {
  const types = usesLines(f.kind) ? (f.lines || []).map((l) => l.paymentType) : [f.paymentType]
  return !(types.length > 0 && types.every((t) => /without receipt/i.test(t || '')))
}

/* Payment type "Pay" = mobile wallet (user 07-Dec-26): Pay service (KBZPay, WavePay ...), Pay phone no, Payee name.
   Phone: a Myanmar mobile number 09xxxxxxx(xx) or +959...; spaces and dashes are dropped when saved. */
export const needsPayInfo = (paymentType) => paymentType === 'Pay'
export const cleanPhone = (s) => String(s || '').replace(/[\s\-().]/g, '')
export const isMyanmarMobile = (s) => /^(09|\+?959)\d{7,9}$/.test(cleanPhone(s))
export const payInfoOk = (x) => !!(x.payService && isMyanmarMobile(x.payPhone) && (x.payeeName || '').trim())

// Supplier too since 05-Dec-26 (user: "add payment type ... like in supporting and marketing"); branch Marketing: no
export const needsBankInfo = (kind, branch, paymentType) =>
  !(kind === 'MARKETING' && branch !== 'HO') && /^(Bank Transfer|Cheque)/.test(paymentType || '')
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
       BR: Branch in charge or Department approver -> Management (if set) -> Branch account -> HO account (if needed) -> Finance
       + Cashier at the end (HO: nilar.pg / cashier@ mailbox; branch: the branch cashier from BICApproversList)
   - Marketing: REAL rules (EXP-MKT); branch: + BIC, branch account, HO account, branch cashier · Supplier: fixed people
   ===================================================================== */
const TIERS = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']

/* Branch in charge (BICApproversList, 09-Dec-26). Supporting branch, Admin Expense / WH & Logistic Expense only:
     T1        -> "Branch in charge" step (the branch's own BIC) instead of the Department approver
     mini branch (Hinthada, Pyapon, Myaungmya): T2 -> UserID2, T3+ -> UserID3 as Department approver
     anything else -> null (rule file)
   The Power App puts the BIC into the Department Head box; here it is its own step (user 09-Dec-26). */
export const BIC_EXPENSE_TYPES = ['Admin Expense', 'WH & Logistic Expense']
function branchFirstStep(f, tier) {
  if (f.branch === 'HO' || !BIC_EXPENSE_TYPES.includes(f.expenseType)) return null
  const b = RULES.bic?.[f.branch]
  if (!b) return null
  if (tier === 'T1' && b.bic) return { role: 'Branch in charge', ...person(b.bic) }
  if (b.mini && tier === 'T2' && b.t2) return { role: 'Department approver', ...person(b.t2) }
  if (b.mini && tier !== 'T2' && b.t3) return { role: 'Department approver', ...person(b.t3) }
  return null
}

/* Branch steps from BICApproversList (09-Dec-26), like the Power Apps:
     Branch account = the branch's account mailbox (BRACCEmail, e.g. bago@)
     HO account     = HOAccEmail person. Supporting BR skips it for PDG, and for Admin / WH at T1.
     Cashier        = branch cashier mailbox (BRCashierEmail). Head Office: nilar.pg@ and cashier@ (both get it). */
const branchOf = (f) => (f.branch && f.branch !== 'HO' ? RULES.bic?.[f.branch] : null)
const branchAccountStep = (f) => branchOf(f)?.hasBrAcc ? { role: 'Branch account', approverName: `${branchName(f.branch)} branch account`, temp: '' } : null
const hoAccountStep = (f) => branchOf(f)?.hoAcc ? { role: 'HO account', ...person(branchOf(f).hoAcc) } : null
const cashierStep = (f) => branchOf(f)?.hasCashier
  ? { role: 'Cashier', approverName: `${branchName(f.branch)} cashier`, temp: '' }
  : { role: 'Cashier', approverName: 'Cashier (nilar.pg / cashier@)', temp: '' }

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
  if (f.kind === 'SUPPLIER') return supplierRoute(f.supplier)   // real people; Local / Import from the supplier list (07-Dec-26)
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
  const s = [branchFirstStep(f, t.tier) || { role: 'Department approver', ...person(rule.dpt) }]
  if (rule.mgt) s.push({ role: 'Management', ...person(rule.mgt) })
  if (ho) {
    if (rule.acc) s.push({ role: 'Account check', ...person(rule.acc) })
  } else {
    const brAcc = branchAccountStep(f)
    if (brAcc) s.push(brAcc)
    else problems.push(`${branchName(f.branch)} is not in BICApproversList (branch account, HO account, cashier).`)
    const skipHo = f.expenseFor === 'PDG' || (BIC_EXPENSE_TYPES.includes(f.expenseType) && t.tier === 'T1')
    const hoAcc = !skipHo && hoAccountStep(f)
    if (hoAcc) s.push(hoAcc)
  }
  s.push({ role: 'Finance', ...person(rule.fin) })
  s.push(cashierStep(f))
  return { steps: s.map((x, i) => ({ ...x, stepNo: i + 1 })), source: 'rules', tier: t, problems }
}

/* Marketing: REAL rules (EXP-MKT) - BU + expense type + principal + brand + tier
   -> Department? -> Management? -> Account check -> AR principal check? -> Finance (+ sample Cashier) */
/* Marketing lines (user 02-Dec-26): each line has its own Principal, Brand and Branch.
   Like the Promotion form (doa.build_chain_multi): every (principal, brand)'s own approvers sign, in role order
   (all Department approvers, then Management, Account check, AR principal check, Finance, Cashier);
   nobody is asked twice (same person for several brands = one step). Tier = the request total. */
/* "Charged to" decides Account check (HO) and AR principal check, like the Power App radio (read 09-Dec-26).
   The AccCheckID column of EXP-MKT is NOT used by the Power App. Branch Marketing: HO account comes from the branch list instead.
   IDs = Approvers list: 123 Thandar Htet (acc-payable04), 114 Moe Sandar (acc-payable03), 119 Hnin Nwe Nwe Win (acc-arprincipal04). */
export const CHARGED_TO = {
  'Principal Claims': { acc: '123', ar: 'rule' },      // AR = the principal's AR person in EXP-MKT
  'PG Budget': { acc: '123', ar: '' },                  // no AR step
  'PDG Principal Claims': { acc: '114', ar: '119' },
  'PDG Budget': { acc: '114', ar: '' },                 // no AR step
}
const MKT_ROLE_ORDER = ['Branch in charge', 'Department approver', 'Management', 'Branch account', 'HO account', 'Account check', 'AR principal check', 'Finance']
function marketingRoute(f) {
  const fixed = fixedPrincipalOf(f.expenseFor, f.expenseType)
  const lines = f.lines || []
  const pairs = fixed ? [[fixed.principal, fixed.brand]]
    : lines.length ? [...new Map(lines.filter((l) => l.principal && l.brand).map((l) => [`${l.principal}|${l.brand}`, [l.principal, l.brand]])).values()]
    : [[f.principal, f.brand]]
  if (pairs.length <= 1) return marketingRouteOne(f, ...(pairs[0] || ['', '']))
  const several = new Set(pairs.map(([p]) => p)).size > 1
  const label = ([p, b]) => (several ? `${p} / ${b}` : b)
  const chains = pairs.map(([p, b]) => marketingRouteOne(f, p, b))
  if (chains.every((c) => !c.steps.length)) return chains[0]
  const rank = (role) => { const k = MKT_ROLE_ORDER.indexOf(role); return k < 0 ? 99 : k }
  const all = chains.flatMap((c, ci) => c.steps.map((s, si) => ({ s, ci, si, r: rank(s.role) })))
    .sort((a, b) => a.r - b.r || a.ci - b.ci || a.si - b.si)
  const merged = [], seen = new Map()
  for (const { s, ci } of all) {
    const prev = seen.get(s.approverName)
    if (prev) {                                            // nobody asked twice; the Cashier pays the whole request
      if (!s.role.startsWith('Cashier') && !prev.forWhat.includes(label(pairs[ci]))) prev.forWhat.push(label(pairs[ci]))
      continue
    }
    const st = { ...s, forWhat: s.role.startsWith('Cashier') ? [] : [label(pairs[ci])] }
    seen.set(s.approverName, st); merged.push(st)
  }
  const problems = [...new Set(chains.flatMap((c, ci) => (c.problems || []).map((p) => `${label(pairs[ci])}: ${p}`)))]
  return { steps: merged.map((s, i) => ({ ...s, forWhat: s.forWhat.join(', '), stepNo: i + 1 })), source: 'rules', tier: chains[0].tier, problems,
    note: chains.map((c) => c.note).find(Boolean) || null }
}
function marketingRouteOne(f, principalIn, brand) {
  const fixed = fixedPrincipalOf(f.expenseFor, f.expenseType)
  const principal = fixed?.principal ?? principalIn
  const missing = [!f.expenseFor && 'Expense For', !f.expenseType && 'Expense Type', !principal && 'Principal', !brand && 'Brand',
    !f.budgetSource && 'Charged to', !(Number(f.amount) > 0) && 'Amount'].filter(Boolean)
  if (missing.length) return waitingFor(missing)
  const charged = CHARGED_TO[f.budgetSource] || {}
  const t = tierOf(f.amount, f.currency)
  const mkKey = `${f.expenseFor}|${f.expenseType}|${principal}|${brand}`
  const rule = RULES.marketing[mkKey]?.[t.tier]
  if (!rule) {
    return { steps: [], source: 'rules', tier: t, problems: [`No Marketing approval rule for ${principal} / ${brand} (${f.expenseFor}, ${f.expenseType}) at ${t.tier}. Ask the team to add it.`] }
  }
  const problems = []
  const s = []
  // branch Marketing (Power App BR_..._MKT): BIC first, branch account after Management, HO account instead of Account check
  const br = branchOf(f)
  if (f.branch !== 'HO' && !br) problems.push(`${branchName(f.branch)} is not in BICApproversList (BIC, branch account, HO account, cashier).`)
  if (br?.bic) s.push({ role: 'Branch in charge', ...person(br.bic) })
  if (rule.dpt) s.push({ role: 'Department approver', ...person(rule.dpt) })
  if (rule.mgt) s.push({ role: 'Management', ...person(rule.mgt) })
  if (br) {
    const brAcc = branchAccountStep(f), hoAcc = hoAccountStep(f)
    if (brAcc) s.push(brAcc)
    if (hoAcc) s.push(hoAcc)
  } else if (charged.acc) s.push({ role: 'Account check', ...person(charged.acc) })
  if (charged.ar === 'rule') {
    if (rule.ar) s.push({ role: 'AR principal check', ...person(rule.ar) })
    else problems.push('No AR principal check in the rule file for this principal and tier.')
  } else if (charged.ar) s.push({ role: 'AR principal check', ...person(charged.ar) })
  if (rule.fin) s.push({ role: 'Finance', ...person(rule.fin) })
  else problems.push('No Finance approver in the rule file for this brand and tier.')
  s.push(cashierStep(f))
  // sub-group BUs in the CSV (PG_ -> PG, Premium / PDG-PSL -> PDG), added 25-Nov-26
  const fromBU = RULES.marketingSourceBU?.[mkKey]
  const clash = RULES.marketingConflicts?.[mkKey]
  if (clash) problems.push(`${principal} / ${brand} is also in rule group "${clash}" with different approvers. This uses the ${f.expenseFor} version — the team should confirm.`)
  const notes = [
    fromBU && `Rule from EXP-MKT group "${fromBU}", counted as ${f.expenseFor}.`,
  ].filter(Boolean)
  return { steps: s.map((x, i) => ({ ...x, stepNo: i + 1 })), source: 'rules', tier: t, problems, note: notes.join(' ') || null }
}

/* SUPPLIER (user, 07-Dec-26): REAL and FIXED - the same people for every supplier payment, any amount (HO only).
   4 steps, 5 people: step 2 depends on the supplier being LOCAL or IMPORT (from the supplier list).
     1 Theingi Aung (tga@)  ->  2 Account: local = Thandar Htet (acc-payable04@) / import = Moe Sandar (acc-payable03@)
     ->  3 Ronald Lee (ronaldlee@)  ->  4 Cashier: nilar.pg@ (cashier@ mailbox can act too)
   DB: dp.rule_supplier (supplier_type ALL / LOCAL / IMPORT) + dp.suppliers (Local / Import). */
export const SUPPLIER_ROUTE_IS_SAMPLE = false
export const SUPPLIER_ROUTE = [
  { role: 'Department approver', approverName: 'Theingi Aung', for: 'ALL' },
  { role: 'Account check', approverName: 'Thandar Htet', for: 'LOCAL' },
  { role: 'Account check', approverName: 'Moe Sandar', for: 'IMPORT' },
  { role: 'Finance', approverName: 'Ronald Lee', for: 'ALL' },
  { role: 'Cashier', approverName: 'Cashier (nilar.pg / cashier@)', for: 'ALL' },   // either mailbox can act
]
/* Local / Import of each supplier - REAL (08-Dec-26, supplier list "comtype": Local | Foreign = Import) */
export const SUPPLIER_TYPES_ARE_SAMPLE = false
export const SUPPLIERS = SUPPLIER_ROWS
const SUPPLIER_TYPE = Object.fromEntries(SUPPLIER_ROWS.map((s) => [s.name, s.type]))
export const supplierTypeOf = (supplier) => SUPPLIER_TYPE[supplier] || null
function supplierRoute(supplier) {
  const type = supplierTypeOf(supplier)
  if (!supplier) return waitingFor(['Supplier name'])
  if (!type) return { steps: [], source: 'rules', problems: [`Local or Import is not set for ${supplier} in the supplier list.`] }
  const steps = SUPPLIER_ROUTE.filter((x) => x.for === 'ALL' || x.for === type).map(({ for: _f, ...x }, i) => ({ stepNo: i + 1, temp: '', ...x }))
  return { steps, source: 'rules', problems: [], note: SUPPLIER_TYPES_ARE_SAMPLE ? `${type === 'LOCAL' ? 'Local' : 'Import'} supplier (sample list)` : null }
}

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
  // one test account per approval step (user, 08-Dec-26): acts only when the waiting step has this role, whoever the real person is
  ...[['u12', 'Branch in charge'], ['u5', 'Department approver'], ['u6', 'Management'], ['u7', 'Account check'], ['u8', 'Branch account'], ['u13', 'HO account'],
    ['u9', 'AR principal check'], ['u10', 'Finance'], ['u11', 'Cashier']].map(([id, role]) => (
    { id, name: `Test ${role}`, email: `${id}@demo.local`, position: `${role} step`, department: 'Test', branch: 'HO', isApprover: true, actsAs: role })),
]
// 'Cashier (not in rule files)' -> 'Cashier'
export const stepRole = (role) => String(role || '').replace(/\s*\(.*\)$/, '')
// can this signed-in approver act on this step?
export const actsOn = (user, step) => !!(user?.isApprover && step && (user.actsAsAll || user.actsAs === stepRole(step.role)))

/* ---------- status ---------- */
export const STATUS_META = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  IN_APPROVAL: { label: 'In approval', tone: 'info' },
  APPROVED: { label: 'Approved', tone: 'good' },
  PAID: { label: 'Paid', tone: 'good' },
  REJECTED: { label: 'Rejected', tone: 'bad' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },   // by the requester (07-Dec-26)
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
  // samples look like today's forms (08-Dec-26): Bill to from the BU, GL filled, Supporting/Marketing as one sub-expense line
  const bu = kind === 'SUPPLIER' ? rest.paymentFor : rest.expenseFor
  const gl = kind === 'SUPPLIER' ? supplierGlOf(bu, rest.supplier) : glOf(rest.expenseFor, rest.expenseType, rest.subExpense)
  const extra = { billTo: billToOf(bu), glCode: gl?.glCode || '', glName: gl?.glName || '' }
  if (kind !== 'SUPPLIER' && rest.subExpense) {
    extra.lines = [{ id: 'L0', lineNo: 1, principal: rest.principal || '', brand: rest.brand || '', branch,
      subExpense: rest.subExpense, glCode: extra.glCode, glName: extra.glName, glEdited: false,
      amount: rest.amount, currency: 'MMK', amountText: amountInWords(rest.amount, 'MMK'), supplier: rest.supplierName || '',
      paymentType: rest.paymentType, payeeName: '', bank: '', bankAccount: '', payService: '', payPhone: '',
      description: rest.description, payMode: 'full', payPct: '' }]
  }
  return {
    formId, kind, branch, status, submittedAt, steps, history,
    requesterId: u.id, requesterName: u.name, requesterEmail: u.email, requesterPosition: u.position, department: u.department,
    ccEmails: '', attachments: [], currency: 'MMK', amountText: amountInWords(rest.amount, 'MMK'), ...extra, ...rest,
  }
}

export const SAMPLE_REQUESTS = [
  sample({ formId: 'DPF-MGW-41688', kind: 'SUPPORTING', branch: 'MGW', status: 'IN_APPROVAL', doneSteps: 1, requester: 'u2', daysAgo: 3,
    expenseFor: 'PG', expenseType: 'Admin Expense', subExpense: 'Electricity Bill', principal: "Brand's Suntory", brand: 'Emerging', supplierName: 'Magway Electricity Office', amount: 58423, paymentType: 'Cash (without receipt)',
    description: 'Electricity bill for Aug 2026, Magway office.',
    attachments: [{ name: 'Electricity bill Aug.pdf' }] }),
  sample({ formId: 'DPFM-MDY-41690', kind: 'MARKETING', branch: 'MDY', status: 'IN_APPROVAL', doneSteps: 3, requester: 'u3', daysAgo: 5,
    expenseFor: 'PG', expenseType: 'Marketing', principal: 'Nagar Pyan', brand: 'Nagar Pyan', budgetSource: 'Principal Claims', subExpense: 'Promoter Salary', supplierName: 'Promoter team (Mandalay)',
    amount: 240000, paymentType: 'Cash (with receipt)',
    description: 'Promoter gift fee for Nagar Pyan activation, GT outlets (16–19 Jan). Principal claim NP/4/01/006.',
    attachments: [{ name: 'Promoter list.xlsx' }] }),
  sample({ formId: 'DPS-HO-41692', kind: 'SUPPLIER', branch: 'HO', status: 'IN_APPROVAL', doneSteps: 2, requester: 'u1', daysAgo: 2,
    paymentFor: 'PG', supplier: 'Arctic Sun Co., Ltd', amount: 3850000, paymentType: 'Bank Transfer (with receipt)',
    description: 'Carton boxes for Q4 repacking – invoice GP-2026-1182.', attachments: [{ name: 'Invoice GP-2026-1182.pdf' }] }),
  sample({ formId: 'DPF-HO-41685', kind: 'SUPPORTING', branch: 'HO', status: 'PAID', doneSteps: 5, requester: 'u1', daysAgo: 12,
    expenseFor: 'PG', expenseType: 'Admin Expense', subExpense: 'Office Repair', principal: "Brand's Suntory", brand: 'Emerging', supplierName: 'Cool Air Service', amount: 175000, paymentType: 'Bank Transfer (with receipt)',
    description: 'Air-conditioner repair, 3rd floor meeting room.', attachments: [{ name: 'Repair quotation.pdf' }] }),
  sample({ formId: 'DPFM-HO-41687', kind: 'MARKETING', branch: 'HO', status: 'REJECTED', doneSteps: 2, rejectAt: 2, requester: 'u3', daysAgo: 6,
    expenseFor: 'PG', expenseType: 'Marketing', principal: 'P&G', brand: 'Oral-B', budgetSource: 'PG Budget', subExpense: 'Display / POSM', supplierName: 'Shwe Print House',
    amount: 25000, paymentType: 'Cash (with receipt)', description: 'Oral-B shelf talkers printing.' }),
  sample({ formId: 'DPF-MGW-41689', kind: 'SUPPORTING', branch: 'MGW', status: 'IN_APPROVAL', doneSteps: 5, requester: 'u2', daysAgo: 9,
    expenseFor: 'PG', expenseType: 'WH & Logistic Expense', subExpense: 'Vehicle Repair', principal: "Brand's Suntory", brand: 'Emerging', supplierName: 'Myo Tyre Shop', amount: 173000, paymentType: 'Cash (with receipt)',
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
   old = too old (blocks Submit) · future = after today · noDate = no date read (both: the approver looks)
   oldLater = too old, but the same invoice was paid in part in another request (user 07-Dec-26): a 2nd / 3rd payment
   comes months later, so it is NOT blocked - shown as a note */
// % of this invoice in other requests (in approval / paid)
export const pctBefore = (i, paidBefore = []) => paidBefore.filter((x) => sameInvoice(i, x)).reduce((s, x) => s + x.pct, 0)
// a later payment = the earlier payment(s) left something (user 08-Dec-26: only part payments may repeat an invoice)
export const isLaterPayment = (i, paidBefore = []) => { if (i?.duplicate_of) return false; const b = pctBefore(i, paidBefore); return b > 0 && b < 99.5 }
export function invoiceDateCheck(aiCheck, now = new Date(), paidBefore = []) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const y = today.getFullYear(), m = today.getMonth() - 1
  const from = new Date(y, m, Math.min(today.getDate(), new Date(y, m + 1, 0).getDate()))   // 31-Mar -> 28/29-Feb
  const out = { from, old: [], oldLater: [], future: [], noDate: [] }
  for (const inv of aiCheck?.invoices || []) {
    if (inv.duplicate_of || inv.invoice_date_iso === undefined) continue   // undefined = result from before this rule
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(inv.invoice_date_iso)
    if (!d) { out.noDate.push(inv); continue }
    const day = new Date(+d[1], +d[2] - 1, +d[3])
    if (day < from) (isLaterPayment(inv, paidBefore) ? out.oldLater : out.old).push(inv)
    else if (day > today) out.future.push(inv)
  }
  return out
}

/* aiCheck: the latest AI result for these files. Invoices marked "Paid" (27-Nov-26) and invoices
   older than one month (29-Nov-26) block Submit. */
/* invoices paid in parts: this request may pay only what is left (user 07-Dec-26) -> the over-paid invoices */
export function overPaidInvoices(aiCheck, paidBefore = []) {
  return (aiCheck?.invoices || []).filter((i) => {
    if (i.duplicate_of || !i.invoice_no) return false
    const before = pctBefore(i, paidBefore)
    return before > 0 && before < 99.5 && before + payOf(aiCheck, i).pct > 100.5
  })
}
/* Duplicate invoices are NOT allowed (user 08-Dec-26), except the next part of a part payment:
   paidInFull = already paid 100% in other requests · duplicateInvoices = the same invoice twice in THIS request */
export const paidInFull = (aiCheck, paidBefore = []) => (aiCheck?.invoices || []).filter((i) => !i.duplicate_of && i.invoice_no && pctBefore(i, paidBefore) >= 99.5)
export function duplicateInvoices(aiCheck) {
  const invs = aiCheck?.invoices || []
  const free = invs.filter((i) => !i.duplicate_of && i.invoice_no)
  return invs.filter((i) => i.duplicate_of || free.some((j) => j !== i && free.indexOf(j) < free.indexOf(i) && sameInvoice(i, { invoiceNo: j.invoice_no, seller: j.seller })))
}

export function requestChecks(f, aiCheckIn, paidBefore = []) {
  const aiCheck = withFormPay(f, aiCheckIn)   // Full / Part % from the form (07-Dec-26)
  const isSup = f.kind === 'SUPPLIER', isMkt = f.kind === 'MARKETING'
  const route = f.kind ? routeFor(f).steps : []
  return [
    { k: 'Form type', ok: !!f.kind },
    ...(isSup ? [{ k: 'Payment for & supplier', ok: !!(f.paymentFor && f.supplier) }] : []),
    ...(isSup ? [{ k: 'GL account', ok: !!f.glCode }] : []),   // from the supplier (05-Dec-26)
    ...(f.kind && !isSup ? [{ k: 'Expense for & type', ok: !!(f.expenseFor && f.expenseType) }] : []),
    ...(isMkt ? [{ k: 'Charged to', ok: !!f.budgetSource }] : []),          // principal + brand are on each line (02-Dec-26)
    ...(usesLines(f.kind) ? [] : [   // Supporting: these are checked per sub-expense line below (02-Dec-26)
      ...(!isSup && subExpenseOptions(f.expenseFor, f.expenseType).length ? [{ k: 'Sub expense', ok: !!f.subExpense }] : []),
      ...(f.kind && !isSup ? [{ k: 'Supplier name', ok: !!(f.supplierName || '').trim() }] : []),
    ]),
    ...(f.kind ? [{ k: 'Bill to', ok: !!f.billTo && f.billTo === billToOf(isSup ? f.paymentFor : f.expenseFor) }] : []),
    ...(usesLines(f.kind) ? [] : [{ k: 'Description', ok: !!(f.description || '').trim() }]),   // lines: each line has one
    ...(usesLines(f.kind) ? (() => {
      const lines = linesOf(f)
      const curs = new Set(lines.map((l) => l.currency))
      return [
        { k: 'Sub expense lines', ok: lines.length > 0 && lines.every((l) => lineMissing(f, l).length === 0) },
        ...(curs.size > 1 ? [{ k: 'One currency for all lines', ok: false }] : []),
      ]
    })() : [
      { k: 'Amount & currency', ok: Number(f.amount) > 0 && !!f.currency },
      ...(f.payMode === 'part' ? [{ k: 'Part %', ok: pctOk(f.payPct) }] : []),
      ...(f.kind ? [{ k: 'Payment type', ok: !!f.paymentType }] : []),   // Supplier too (05-Dec-26)
      ...(needsBankInfo(f.kind, f.branch, f.paymentType) ? [{ k: "Payee's name, bank & account", ok: !!((f.payeeName || '').trim() && f.bank && f.bankAccount) }] : []),
      ...(needsPayInfo(f.paymentType) ? [{ k: 'Pay service, phone & payee', ok: payInfoOk(f) }] : []),
    ]),
    { k: 'Requester details', ok: !!(f.requesterName && f.requesterPosition && f.department && f.branch) },
    // Vouchers (invoices / receipts) are required, except when every payment is "without receipt" (07-Dec-26)
    ...(vouchersRequired(f)
      ? [{ k: 'Vouchers (invoices / receipts)', ok: (f.attachments || []).some((a) => a.group !== 'other') }]
      : [{ k: 'At least one attachment', ok: (f.attachments || []).length > 0 }]),
    ...(f.kind === 'SUPPORTING' || f.kind === 'MARKETING' ? [{ k: 'Approval rule found', ok: route.length > 0 }] : []),
    ...(paidMarks(aiCheck, paidBefore).length ? [{ k: 'Remove paid invoices', ok: false }] : []),
    ...(invoiceDateCheck(aiCheck, undefined, paidBefore).old.length ? [{ k: 'Invoices within one month', ok: false }] : []),
    ...(paidInFull(aiCheck, paidBefore).length ? [{ k: 'No invoice paid in full before', ok: false }] : []),
    ...(duplicateInvoices(aiCheck).length ? [{ k: 'Each invoice attached once', ok: false }] : []),
    ...(overPaidInvoices(aiCheck, paidBefore).length ? [{ k: 'Not more than the % left of an invoice', ok: false }] : []),
    // later payment of an invoice: same details as the earlier request (07-Dec-26)
    ...(laterDetailsMismatch(f, aiCheck, paidBefore).length ? [{ k: 'Same details as the earlier payment', ok: false }] : []),
    ...(f.laterOf && aiCheck && !(aiCheck.invoices || []).some((i) => !i.duplicate_of && sameInvoice(i, f.laterOf))
      ? [{ k: `Invoice ${f.laterOf.invoiceNo} in the vouchers`, ok: false }] : []),
    // invoices total must equal the form Amount (user 03-Dec-26); handwritten invoices: approver checks instead
    ...(aiCheck && compare(aiCheck, f.amount)?.status === 'different' ? [{ k: 'Invoices total = Amount', ok: false }] : []),
    ...((aiCheck?.invoices || []).some((i) => !i.duplicate_of && i.bill_to && !billToMatches(i.bill_to, f.billTo)) ? [{ k: `Invoices billed to ${f.billTo || 'Pahtama'}`, ok: false }] : []),
  ]
}

// "Paid" marks (user 01-Dec-26: Burmese words like "ရှင်းပြီး" never count, only the English word "Paid")
export const isPaidText = (t) => /paid/i.test(t || 'Paid')
export const isPaidInvoice = (i) => !!i?.paid_mark && isPaidText(i.paid_mark_text)
/* paidBefore given: a "Paid" mark on an invoice that was paid in part in another request does not count
   (user 07-Dec-26: the supplier may stamp "Paid 60%" after the 1st payment) - shown as a note for the approver */
export const paidMarks = (aiCheck, paidBefore = []) => (aiCheck?.paid || []).filter((p) => isPaidText(p.text)
  && !(aiCheck.invoices || []).some((i) => i.file_name === p.file_name && (i.page || 0) === (p.page || 0) && isLaterPayment(i, paidBefore)))

/* ---------- Sub-expense lines (user, 02-Dec-26) ----------
   Supporting form: one request can hold several sub expenses (e.g. Fuel 30,000 + Transport 70,000).
   Each line is one full record: Sub expense, GL, Amount, Currency, Supplier, Payment type, payee bank
   (Bank Transfer / Cheque), Description, Amount in words.
   Marketing (02-Dec-26): the same lines + Principal, Brand and Branch on each line (like the Promotion form).
   The form total = sum of the lines; all lines must use one currency (the DOA tier needs one total).
   DB: dp.request_lines. */
export const usesLines = (kind) => kind === 'SUPPORTING' || kind === 'MARKETING'
let lineSeq = 0
/* A new line starts EMPTY - nothing is copied from the line above (user 03-Dec-26). Only defaults:
   branch = the requester's branch, currency = line 1's (all lines must use one currency),
   principal + brand only for the types with one fixed principal (Doca, Sponsorship, New Product Sample). */
export const emptyLine = (_unused, defaults = {}) => ({
  id: `L${Date.now().toString(36)}${lineSeq++}`, subExpense: '', glCode: '', glName: '', glEdited: false,
  amount: '', currency: defaults.currency || 'MMK', supplier: '', paymentType: '',
  payeeName: '', bank: '', bankAccount: '', payService: '', payPhone: '', description: '',
  payMode: 'full', payPct: '',                                               // Full / Part % of its invoice (07-Dec-26)
  principal: defaults.principal || '',                                      // required on every line (08-Dec-26)
  brand: defaults.brand || '', branch: defaults.branch || '',
})
// old drafts / samples (before lines): one line made from the old single fields
export const linesOf = (f) => (f.lines?.length ? f.lines : usesLines(f.kind) && (f.subExpense || f.amount || f.paymentType || f.brand)
  ? [{ ...emptyLine(), id: 'L0', subExpense: f.subExpense || '', glCode: f.glCode || '', glName: f.glName || '', glEdited: !!f.glEdited,
      amount: f.amount ?? '', currency: f.currency || 'MMK', supplier: f.supplierName || '',
      paymentType: f.paymentType || '', payeeName: f.payeeName || '', bank: f.bank || '', bankAccount: f.bankAccount || '', description: f.description || '',
      principal: f.kind === 'MARKETING' ? f.principal || '' : '', brand: f.kind === 'MARKETING' ? f.brand || '' : '', branch: f.branch || '' }]
  : [])
const uniq = (a) => [...new Set(a.filter(Boolean))]
// the header values the rest of the app uses (route tier, AI check, lists), worked out from the lines
export function linesSummary(lines) {
  const total = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0)
  const curs = uniq(lines.map((l) => l.currency))
  return {
    amount: total > 0 ? String(Math.round(total * 100) / 100) : '',
    currency: curs[0] || 'MMK',
    subExpense: uniq(lines.map((l) => l.subExpense)).join(', '),
    supplierName: uniq(lines.map((l) => (l.supplier || '').trim())).join('; '),
    paymentType: uniq(lines.map((l) => l.paymentType)).join(' / '),
    description: uniq(lines.map((l) => (l.description || '').trim())).join('; '),   // no Description box on the form (03-Dec-26)
    principal: uniq(lines.map((l) => l.principal)).join(', '),  // Marketing: the lines' principals + brands (titles, lists)
    brand: uniq(lines.map((l) => l.brand)).join(', '),
  }
}
// what a line still needs (empty = complete)
export function lineMissing(f, l) {
  const subs = subExpenseOptions(f.expenseFor, f.expenseType)
  return [
    ...(subs.length && !l.subExpense ? ['Sub expense'] : []),
    ...(f.kind === 'MARKETING' && !l.principal ? ['Principal'] : []),   // Marketing only; optional on Supporting (user 18-Dec-26)
    ...(f.kind === 'MARKETING' && !l.brand ? ['Brand'] : []),
    ...(!l.branch ? ['Branch'] : []),
    ...(Number(l.amount) > 0 && l.currency ? [] : ['Amount']),
    ...(l.payMode === 'part' && !pctOk(l.payPct) ? ['Part %'] : []),
    ...((l.supplier || '').trim() ? [] : ['Supplier']),
    ...(l.paymentType ? [] : ['Payment type']),
    ...(needsBankInfo(f.kind, f.branch, l.paymentType) && !((l.payeeName || '').trim() && l.bank && l.bankAccount) ? ['Payee bank'] : []),
    ...(needsPayInfo(l.paymentType) && !payInfoOk(l) ? ['Pay service, phone & payee'] : []),
    ...((l.description || '').trim() ? [] : ['Description']),
  ]
}
/* ---------- What each step may change (user 05-Dec-26) ----------
   The switches live in the database table dp.step_permissions (permission + role -> on/off) and are changed there
   with SQL - no admin page. step_permissions.json is the demo's copy of that table (same rows, same names):
   change a row's is_allowed there to try it. Now: only Finance may change the GL ('edit_gl').
   The screens only ask canStep(role, 'edit_gl'). 'REQUESTER' = the person filling the form.
   A role without a row = not allowed (same as dp.can_do). */
import STEP_PERMISSION_ROWS from './step_permissions.json'
export const canStep = (role, permission) => {
  const r = String(role || '').replace(/\s*\(.*\)$/, '')   // 'Cashier (not in rule files)' -> 'Cashier'
  return STEP_PERMISSION_ROWS.some((x) => x.permission === permission && x.role === r && x.is_allowed)
}

/* ---------- Export to Excel (user, 08-Dec-26) ----------
   Who sees what:  requester = own requests;  approver = requests with one of their steps;
                   roles switched on for 'export_all' in step_permissions (Finance, Account check, Cashier) = every request.
   One row per sub-expense line (Supplier form: one row per request) + a second sheet with every approval step.
   DB: dp.v_request_export / dp.v_request_export_steps + dp.export_requests(email, ...) does the same filtering. */
export function exportScope(user) {
  if (user?.actsAsAll || (user?.actsAs && canStep(user.actsAs, 'export_all'))) return 'ALL'
  return user?.isApprover ? 'MY_STEPS' : 'OWN'
}
export const EXPORT_SCOPE_LABEL = { ALL: 'All requests', MY_STEPS: 'Requests with your approval step', OWN: 'Your requests' }
export function requestsForExport(requests, user) {
  const scope = exportScope(user)
  if (scope === 'ALL') return requests
  if (scope === 'OWN') return requests.filter((r) => r.requesterId === user.id)
  // demo test accounts stand for a role; the real site matches the step's approver / temp email
  return requests.filter((r) => r.steps.some((s) => s.status !== 'WAITING' && s.status !== 'CANCELLED' && actsOn(user, s)))
}
export function exportFilter(list, f) {
  const day = (iso) => (iso ? iso.slice(0, 10) : '')
  return list.filter((r) => (!f.from || day(r.submittedAt) >= f.from) && (!f.to || day(r.submittedAt) <= f.to)
    && (!f.status || r.status === f.status) && (!f.kind || r.kind === f.kind) && (!f.branch || r.branch === f.branch)
    && (!f.expenseType || r.expenseType === f.expenseType))
}
const xDate = (iso) => (iso ? new Date(iso).toLocaleString('sv-SE', { hour12: false }).slice(0, 16) : '')
const stepAt = (r, role) => xDate(r.steps.find((s) => stepRole(s.role) === role && s.status === 'APPROVED')?.actedAt)
export const EXPORT_COLUMNS = ['Form number', 'Submitted', 'Status', 'Form type', 'Branch', 'Requester', 'Position', 'Department',
  'Expense for / Payment for', 'Expense type', 'Bill to', 'Line', 'Principal', 'Brand', 'Line branch', 'Sub expense', 'GL account', 'GL changed by',
  'Supplier', 'Payment type', 'Payee name', "Payee's bank", "Payee's bank account", "Cashier's bank", "Cashier's bank account", 'Bank changed by', 'Pay service', 'Pay phone no', 'Description',
  'Currency', 'Amount', 'Full / Part', 'Part %', 'Request total', 'Waiting at', 'Finance approved', 'Paid', 'Reject / cancel reason', 'Copied from']
export function exportRows(list) {
  return list.flatMap((r) => {
    const pending = r.steps.find((s) => s.status === 'PENDING')
    const rejected = r.steps.find((s) => s.status === 'REJECTED')
    const head = [r.formId, xDate(r.submittedAt), STATUS_META[r.status]?.label || r.status, KINDS[r.kind]?.label || r.kind, branchName(r.branch),
      r.requesterName, r.requesterPosition || '', r.department || '', r.kind === 'SUPPLIER' ? r.paymentFor : r.expenseFor, r.expenseType || '', r.billTo || '']
    const tail = [Number(r.amount) || 0, pending ? `${stepRole(pending.role)} (${pending.approverName})` : '',
      stepAt(r, 'Finance'), r.status === 'PAID' ? stepAt(r, 'Cashier') : '',
      r.status === 'CANCELLED' ? r.cancelReason || '' : rejected?.comment || '', r.copiedFrom || '']
    const pay = (x) => [x.payMode === 'part' ? 'Part' : 'Full', x.payMode === 'part' ? Number(x.payPct) || '' : '']
    if (!usesLines(r.kind)) {
      return [[...head, 1, '', '', '', '', r.glCode || '', r.glEdited ? r.glEditedBy || 'yes' : '', r.supplier || r.supplierName || '', r.paymentType || '',
        r.payeeName || '', r.bank || '', r.bankAccount || r.bankAccountNo || '', ...cashierBankCols(r), r.payService || '', r.payPhone || '', r.description || '',
        r.currency, Number(r.amount) || 0, ...pay(r), ...tail]]
    }
    return linesOf(r).map((l, i) => [...head, i + 1, l.principal || '', l.brand || '', l.branch ? branchName(l.branch) : '', l.subExpense || '',
      l.glCode || '', l.glEdited ? l.glEditedBy || 'yes' : '', l.supplier || '', l.paymentType || '', l.payeeName || '', l.bank || '', l.bankAccount || '',
      ...cashierBankCols(l), l.payService || '', l.payPhone || '', l.description || '', l.currency || r.currency, Number(l.amount) || 0, ...pay(l), ...tail])
  })
}
const cashierBankCols = (x) => [x.cashierBank || '', x.cashierBankAccount || '', x.cashierBank ? x.bankChangedBy || '' : '']
export const EXPORT_STEP_COLUMNS = ['Form number', 'Step', 'Role', 'Approver', 'Status', 'For', 'Acted at', 'Remarks']
export const exportStepRows = (list) => list.flatMap((r) => r.steps.map((s) => [r.formId, s.stepNo, stepRole(s.role), s.approverName,
  s.status, s.forWhat || '', xDate(s.actedAt), s.comment || '']))

// saved with the request: each line keeps its own Amount in words
// the lines sent to the AI so it can say which line each invoice pays (08-Dec-26)
export const linesForAi = (f) => linesOf(f).map((l) => ({ id: l.id, subExpense: l.subExpense, supplier: l.supplier, description: l.description,
  amount: l.amount, pct: l.payMode === 'part' && pctOk(l.payPct) ? l.payPct : 100 }))
export const linesForSave = (f) => (usesLines(f.kind) ? linesOf(f).map((l, i) => ({ ...l, lineNo: i + 1, amount: Number(l.amount), amountText: amountInWords(l.amount, l.currency) })) : undefined)

/* ---------- Partial payment per invoice (user, 02-Dec-26) ----------
   An invoice can be paid in parts over several requests (e.g. 20% + 30% + 50%).
   The requester sets Pay = Full (default) or Part % on each invoice the AI found; saved in aiCheck.pay:
     { "<file_name>#<page>": { mode: 'part', pct: 30, total: 1000000 } }   (total: typed by hand when the AI could not read it)
   The same invoice in earlier requests = same invoice number + same supplier. Rejected requests do not count.
   DB: dp.invoice_payments. */
export const invoiceKey = (i) => `${i.file_name}#${i.page || 0}`
export function payOf(aiCheck, i) {
  const p = aiCheck?.pay?.[invoiceKey(i)] || {}
  const part = p.mode === 'part'
  const pct = part ? Math.min(100, Math.max(0, Number(p.pct) || 0)) : 100
  const readTotal = i.total_found && i.readable ? Number(i.total) : null
  const total = readTotal ?? (p.total != null && p.total !== '' ? Number(p.total) : null)
  return { part, pct, total, typedTotal: readTotal == null && total != null, paying: total == null ? null : Math.round(total * pct) / 100 }
}
/* Full / Part % is chosen NEXT TO THE AMOUNT (user 07-Dec-26), not in the AI check box:
   Supplier form: one choice for its invoice(s) (f.payMode / f.payPct); Supporting + Marketing: one per line
   (one invoice per line). The Amount = what is paid now. aiCheck.pay is worked out from these:
   each line is paired with the invoice whose total x % = the line amount, the rest in order. */
export const pctOk = (v) => { const n = Number(v); return n > 0 && n < 100 }
const pctOf = (x) => (x?.payMode === 'part' && pctOk(x.payPct) ? Number(x.payPct) : 100)
/* Part payment (user 15-Dec-26): the requester types the INVOICE amount and the %; Amount = what is paid now = invoice x %.
   Lines / forms from before 15-Dec-26 have no invoiceAmount: their Amount is already "pay now" (the invoice is worked back). */
export const payNowOf = (invoice, pct) => { const n = Number(invoice); return n > 0 && pctOk(pct) ? String(Math.round(n * Number(pct)) / 100) : '' }
export function invoiceAmountOf(x) {
  if (x?.payMode !== 'part') return Number(x?.amount) || 0
  if (x.invoiceAmount != null && x.invoiceAmount !== '') return Number(x.invoiceAmount) || 0
  return pctOk(x.payPct) && Number(x.amount) > 0 ? Math.round(Number(x.amount) * 10000 / Number(x.payPct)) / 100 : 0
}
export const withPayNow = (x) => (x?.payMode === 'part' && x.invoiceAmount != null ? { ...x, amount: payNowOf(x.invoiceAmount, x.payPct) } : x)
// the invoice amount of the whole form (sum of the lines); equal to the Amount when nothing is paid in part
export const formInvoiceAmount = (f) => (usesLines(f.kind) ? linesOf(f).reduce((s, l) => s + invoiceAmountOf(l), 0) : invoiceAmountOf(f))
/* Edit request (15-Dec-26): what the requester changed, for History, e.g. "Amount: 71,000 MMK → 62,600 MMK; Files: 1 → 2" */
export function editChanges(r, f) {
  const out = []
  const cmp = (label, a, b, show = (x) => (x === '' || x == null ? '—' : x)) => {
    if (String(a ?? '') !== String(b ?? '')) out.push(`${label}: ${show(a)} → ${show(b)}`)
  }
  cmp('Amount', Number(r.amount) || 0, Number(f.amount) || 0, (x) => money(x, f.currency))
  cmp('Currency', r.currency, f.currency)
  cmp('Expense for', r.expenseFor, f.expenseFor)
  cmp('Expense type', r.expenseType, f.expenseType)
  cmp('Charged to', r.budgetSource, f.budgetSource)
  cmp('Payment for', r.paymentFor, f.paymentFor)
  cmp('Supplier', r.kind === 'SUPPLIER' ? r.supplier : r.supplierName, f.kind === 'SUPPLIER' ? f.supplier : f.supplierName)
  if (usesLines(f.kind)) {
    cmp('Sub expense lines', linesOf(r).length, linesOf(f).length)
    const key = (l) => [l.subExpense, l.amount, l.payMode, l.payPct, l.invoiceAmount, l.supplier, l.paymentType, l.description, l.principal, l.brand, l.branch].join('|')
    const changed = linesOf(f).map((l, i) => (linesOf(r)[i] && key(linesOf(r)[i]) !== key(l) ? i + 1 : null)).filter(Boolean)
    if (changed.length) out.push(`Line ${changed.join(', ')} changed`)
  } else {
    cmp('Payment type', r.paymentType, f.paymentType)
    if ((r.description || '') !== (f.description || '')) out.push('Description changed')
  }
  const names = (x) => (x.attachments || []).map((a) => a.name).sort().join(', ')
  if (names(r) !== names(f)) out.push(`Files: ${(r.attachments || []).length} → ${(f.attachments || []).length}`)
  return out.join('; ') || 'Nothing changed'
}
export const hasPart = (f) => (usesLines(f.kind) ? linesOf(f).some((l) => l.payMode === 'part') : f.payMode === 'part')
export function linePairs(f, result) {
  const free = (result?.invoices || []).filter((i) => !i.duplicate_of)
  const lines = linesOf(f)
  const pairs = lines.map(() => null)
  const totalOf = (i) => payOf(result, i).total
  // 1) the line the AI matched by what was bought, the supplier and the amount (user 08-Dec-26)
  lines.forEach((l, n) => {
    const k = free.findIndex((i) => i.line_id && i.line_id === l.id)
    if (k >= 0) pairs[n] = free.splice(k, 1)[0]
  })
  // 2) the rest: total x % = the line amount, then in order
  lines.forEach((l, n) => {
    if (pairs[n]) return
    const k = free.findIndex((i) => totalOf(i) != null && Math.abs(Math.round(totalOf(i) * pctOf(l)) / 100 - Number(l.amount)) < 0.5)
    if (k >= 0) pairs[n] = free.splice(k, 1)[0]
  })
  lines.forEach((_, n) => { if (!pairs[n] && free.length) pairs[n] = free.shift() })
  return pairs
}
export function withFormPay(f, result) {
  if (!result?.invoices || !f) return result
  const old = result.pay || {}
  const pay = {}
  const put = (i, x) => {
    const k = invoiceKey(i), part = x?.payMode === 'part' && pctOk(x.payPct)   // % not typed yet = Full (the form asks for it)
    pay[k] = { ...(old[k]?.total != null && old[k].total !== '' && { total: old[k].total }), mode: part ? 'part' : 'full', ...(part && { pct: x.payPct }) }
  }
  if (usesLines(f.kind)) { const ls = linesOf(f); linePairs(f, result).forEach((i, n) => { if (i) put(i, ls[n]) }) }
  else for (const i of result.invoices.filter((x) => !x.duplicate_of)) put(i, f)
  return { ...result, pay }
}
export const hasPayChanges = (aiCheck) => Object.values(aiCheck?.pay || {}).some((p) => p.mode === 'part' || (p.total != null && p.total !== ''))
// every invoice payment in other requests: { formId, status, invoiceNo, seller, pct, paying }
export function invoicePaymentsIn(requests, exceptFormId) {
  const out = []
  for (const r of requests || []) {
    if (r.formId === exceptFormId || r.status === 'REJECTED' || r.status === 'CANCELLED' || !r.aiCheck?.invoices) continue   // cancelled = frees the %
    for (const i of r.aiCheck.invoices) {
      if (i.duplicate_of || !i.invoice_no) continue
      const p = payOf(r.aiCheck, i)
      out.push({ formId: r.formId, status: r.status, invoiceNo: i.invoice_no, seller: i.seller, pct: p.pct, paying: p.paying,
        request: r, inv: i })   // the earlier request + its invoice: a later payment copies its details (07-Dec-26)
    }
  }
  return out
}
/* Invoices total vs form Amount (moved here 03-Dec-26 so the Submit checklist can use it).
   - sum = what is paid NOW (Part payments: invoice total x %)
   - "different" BLOCKS Submit (user 03-Dec-26) - but only when the AI read every invoice cleanly:
     a handwritten / corrected / partly unreadable invoice makes it "unclear" (Can't confirm) instead, because the AI
     may misread handwriting and nobody may change the AI amount (Finance, 03-Dec-26). The approver checks those by hand.
   - result.sumEdited: from before 03-Dec-26 (the Edit pencil is gone), still read for old requests */
export function handwrittenInvoices(result) {
  return (result?.invoices || []).filter((i) => !i.duplicate_of && (i.handwritten || i.has_corrections || i.unreadable_parts?.length))
}
export function compare(result, amount = result?.amount) {
  if (!result) return null
  const edited = result.sumEdited != null
  const payMode = !edited && hasPayChanges(result)
  const pays = (result.invoices || []).filter((i) => !i.duplicate_of).map((i) => payOf(result, i))
  const sum = edited ? Number(result.sumEdited) : payMode ? pays.reduce((s, p) => s + (p.paying || 0), 0) : Number(result.sum || 0)
  const amt = Number(amount || 0)
  const known = payMode && pays.length > 0 && pays.every((p) => p.total != null)
  let status = edited || known || result.status === 'match' || result.status === 'different'
    ? (Math.abs(sum - amt) < 0.5 ? 'match' : 'different') : result.status
  const handwritten = !edited && status === 'different' && handwrittenInvoices(result).length > 0
  if (handwritten) status = 'unclear'
  return { sum, amount: amt, difference: sum - amt, status, edited, payMode, handwritten }
}

// same invoice = same invoice number (+ same supplier when both are known)
export const sameInvoice = (inv, earlier) => !!inv.invoice_no && !!earlier.invoiceNo && normNo(inv.invoice_no) === normNo(earlier.invoiceNo)
  && (!inv.seller || !earlier.seller || namesMatch(inv.seller, earlier.seller))

/* ---------- Later payment of an invoice = the SAME details as the earlier request (user 07-Dec-26) ----------
   2nd / 3rd payment of an invoice: Expense for, Expense type, Bill to, Sub expense, GL, Supplier, Principal, Brand,
   Branch, Currency must be the same as the 1st payment (one invoice = one GL). Payment type may change.
   Two ways in, both copy the details: (1) upload the invoice first -> "Copy its details"; (2) "Pay the rest" on the
   earlier request. The copied fields are locked on the form (f.laterOf = { formId, invoiceNo, seller }). */
const LATER_HEAD = { kind: 'Form type', expenseFor: 'Expense for', expenseType: 'Expense type', billTo: 'Bill to', budgetSource: 'Charged to',
  paymentFor: 'Payment for', supplier: 'Supplier', glCode: 'GL account', currency: 'Currency' }
const LATER_LINE = { subExpense: 'Sub expense', glCode: 'GL account', supplier: 'Supplier', principal: 'Principal', brand: 'Brand', branch: 'Branch', currency: 'Currency' }
const headKeysOf = (kind) => (kind === 'SUPPLIER' ? ['kind', 'paymentFor', 'supplier', 'glCode', 'billTo', 'currency']
  : ['kind', 'expenseFor', 'expenseType', 'billTo', ...(kind === 'MARKETING' ? ['budgetSource'] : [])])
const LINE_COPY = ['subExpense', 'glCode', 'glName', 'glEdited', 'supplier', 'principal', 'brand', 'branch', 'currency',
  'paymentType', 'payeeName', 'bank', 'bankAccount', 'payService', 'payPhone', 'description']
// the line of a SAVED request that paid this invoice (paired by the amount paid then, the rest in order)
export function savedLineOf(r, inv) {
  if (!usesLines(r.kind) || !r.aiCheck) return null
  const lines = linesOf(r)
  const free = (r.aiCheck.invoices || []).filter((i) => !i.duplicate_of)
  const pairs = lines.map(() => null)
  lines.forEach((l, n) => { const k = free.findIndex((i) => i.line_id && i.line_id === l.id); if (k >= 0) pairs[n] = free.splice(k, 1)[0] })
  lines.forEach((l, n) => {
    if (pairs[n]) return
    const k = free.findIndex((i) => { const p = payOf(r.aiCheck, i).paying; return p != null && Math.abs(p - Number(l.amount)) < 0.5 })
    if (k >= 0) pairs[n] = free.splice(k, 1)[0]
  })
  lines.forEach((_, n) => { if (!pairs[n] && free.length) pairs[n] = free.shift() })
  const n = pairs.findIndex((i) => i && invoiceKey(i) === invoiceKey(inv))
  return n >= 0 ? lines[n] : null
}
// invoices of this form that were paid before: [{ i, first }] (first = the earliest earlier payment)
export function laterPaymentsIn(aiCheck, paidBefore = []) {
  const byTime = [...paidBefore].sort((a, b) => String(a.request?.submittedAt || '').localeCompare(String(b.request?.submittedAt || '')))
  return (aiCheck?.invoices || []).filter((i) => !i.duplicate_of && i.invoice_no)
    .map((i) => ({ i, first: byTime.find((x) => x.request && sameInvoice(i, x)) })).filter((x) => x.first)
}
// a later payment whose details are NOT the same as the earlier request -> [{ formId, invoiceNo, fields: [...] }]
export function laterDetailsMismatch(f, aiCheck, paidBefore = []) {
  const out = []
  const later = laterPaymentsIn(aiCheck, paidBefore)
  if (!later.length) return out
  const lines = linesOf(f)
  const pairs = usesLines(f.kind) ? linePairs(f, aiCheck) : []
  for (const { i, first } of later) {
    const r = first.request
    const bad = headKeysOf(r.kind).filter((k) => String(f[k] ?? '') !== String(r[k] ?? '')).map((k) => LATER_HEAD[k])
    if (!bad.length && usesLines(r.kind)) {
      const was = savedLineOf(r, first.inv)
      const n = pairs.findIndex((x) => x && invoiceKey(x) === invoiceKey(i))
      const now = n >= 0 ? lines[n] : null
      // a box the earlier request left empty (old data, before 08-Dec-26) may be filled now
      if (was && now) for (const [k, label] of Object.entries(LATER_LINE)) if (String(was[k] ?? '') !== '' && String(now[k] ?? '') !== String(was[k] ?? '')) bad.push(label)
    }
    if (bad.length) out.push({ formId: r.formId, invoiceNo: i.invoice_no, fields: [...new Set(bad)] })
  }
  return out
}
// what is still unpaid of an invoice: 100 - every earlier payment (rejected requests do not count)
export function invoiceLeft(inv, paidBefore = []) {
  const paid = paidBefore.filter((x) => sameInvoice(inv, x)).reduce((s, x) => s + x.pct, 0)
  return { paid: Math.round(paid * 100) / 100, left: Math.max(0, Math.round((100 - paid) * 100) / 100) }
}
/* "Left to pay" (user 15-Dec-26): invoices of request r paid only in part so far (all requests counted, rejected /
   cancelled not) -> [{ i, paid, left, total }]. latestOnly (the list tab): an invoice a newer request also pays is
   shown only on that newer request. */
export function leftToPay(r, allPaid, latestOnly = false) {
  if (!r || r.status === 'REJECTED' || r.status === 'CANCELLED') return []
  return (r.aiCheck?.invoices || []).filter((i) => !i.duplicate_of && i.invoice_no)
    .map((i) => ({ i, ...invoiceLeft(i, allPaid), total: payOf(r.aiCheck, i).total }))
    .filter((x) => x.paid > 0 && x.left > 0.004)
    .filter((x) => !latestOnly || !allPaid.some((p) => p.formId !== r.formId && sameInvoice(x.i, p)
      && (p.request.submittedAt || '') > (r.submittedAt || '')))
}
/* the form fields for a later payment of invoice `inv` of request `r`: its details + Part = what is left.
   Lines: only the line that paid this invoice. Payment type / payee / description are copied too, but stay editable. */
/* ---------- Copy a request into a new form (user 08-Dec-26): a similar request, or a rejected one sent again ----------
   Copied: form type, branch, Expense for / type, Charged to, Supplier form fields, every line (sub expense + its own GL,
   principal, brand, branch, supplier, payment type, payee, description, amount), currency, CC emails.
   Not copied: the AI check, approvals, history, the later-payment link.
   Files + Full / Part %: only from a REJECTED or CANCELLED request - its invoices were never paid. From a request in
   approval or paid they would be duplicate invoices, so the requester attaches the new invoices. */
export const copyKeepsFiles = (r) => r?.status === 'REJECTED' || r?.status === 'CANCELLED'
export function copyRequestForm(r) {
  const keep = copyKeepsFiles(r)
  const pay = (x) => (keep && x.payMode === 'part' && pctOk(x.payPct)
    ? { payMode: 'part', payPct: String(x.payPct), invoiceAmount: String(invoiceAmountOf(x)) } : { payMode: 'full', payPct: '' })
  const head = { kind: r.kind, branch: r.branch, expenseFor: r.expenseFor || '', expenseType: r.expenseType || '',
    budgetSource: r.budgetSource || '', currency: r.currency || 'MMK', ccEmails: r.ccEmails || '', copiedFrom: r.formId }
  if (usesLines(r.kind)) {
    const lines = linesOf(r).map((l) => {
      const gl = glOf(r.expenseFor, r.expenseType, l.subExpense)            // the sub expense's own GL (a Finance change is not copied)
      return { ...emptyLine(), ...Object.fromEntries(LINE_COPY.map((k) => [k, l[k] ?? ''])),
        glCode: gl?.glCode || l.glDefault || l.glCode || '', glName: gl?.glName || l.glName || '', glEdited: false,
        amount: l.amount == null ? '' : String(l.amount), ...pay(l) }
    })
    return { ...head, lines, ...linesSummary(lines) }
  }
  const g = r.kind === 'SUPPLIER' ? supplierGlOf(r.paymentFor, r.supplier) : null
  return { ...head, paymentFor: r.paymentFor || '', supplier: r.supplier || '', glCode: g?.glCode || '', glName: g?.glName || '',
    amount: r.amount == null ? '' : String(r.amount), ...pay(r), paymentType: r.paymentType || '', payeeName: r.payeeName || '',
    bank: r.bank || '', bankAccount: r.bankAccount || '', payService: r.payService || '', payPhone: r.payPhone || '',
    description: r.description || '', supplierName: r.supplierName || '' }
}

export function laterPaymentForm(r, inv, paidBefore = []) {
  const { left } = invoiceLeft(inv, paidBefore)
  const total = payOf(r.aiCheck, inv).total
  const amount = total != null ? String(Math.round(total * left) / 100) : ''
  const pay = left > 0 && left < 100 ? { payMode: 'part', payPct: String(left), ...(total != null && { invoiceAmount: String(total) }) } : { payMode: 'full', payPct: '' }
  const head = { kind: r.kind, expenseFor: r.expenseFor || '', expenseType: r.expenseType || '', billTo: r.billTo || '',
    budgetSource: r.budgetSource || '', paymentFor: r.paymentFor || '', supplier: r.supplier || '',
    glCode: r.kind === 'SUPPLIER' ? r.glCode || '' : '', glName: r.kind === 'SUPPLIER' ? r.glName || '' : '', currency: r.currency || 'MMK',
    laterOf: { formId: r.formId, invoiceNo: inv.invoice_no, seller: inv.seller || '' } }
  if (usesLines(r.kind)) {
    const was = savedLineOf(r, inv) || linesOf(r)[0] || {}
    const line = { ...emptyLine(), ...Object.fromEntries(LINE_COPY.map((k) => [k, was[k] ?? ''])), glEdited: !!was.glEdited, amount, ...pay }
    return { ...head, lines: [line], ...linesSummary([line]) }
  }
  return { ...head, amount, ...pay, paymentType: r.paymentType || '', payeeName: r.payeeName || '', bank: r.bank || '',
    bankAccount: r.bankAccount || '', payService: r.payService || '', payPhone: r.payPhone || '', description: r.description || '' }
}
