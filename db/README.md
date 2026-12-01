# Direct Payment – PostgreSQL database (schema `dp`)

Run these in database **processapproval**, in this order (pgAdmin, DBeaver or psql):

| File | What it does |
|---|---|
| `01_dp_schema.sql` | Creates schema `dp`: tables + functions. Run **once**. |
| `02_dp_starting_data.sql` | Dropdown lists, amount tiers, approvers, approval rules (from the SharePoint CSVs). Can be run again; requests are not touched. |
| `03_dp_check_routes.sql` | Read-only check: every CSV rule row vs `dp.route_preview()`. The last result must say **mismatches = 0**. |

Each file runs in one transaction: if something fails, nothing is changed.

psql example:
```
psql -h <host> -p <port> -U <user> -d processapproval -v ON_ERROR_STOP=1 -f 01_dp_schema.sql
```

## New CSV export from SharePoint?
1. Put the CSVs in `C:\MyFolder\DirectPayment` (same file names)
2. `node make_db_sql.mjs` (makes 02 and 03 again)
3. Run 02, then 03

## Tables
- **Rules:** `approvers`, `amount_tiers`, `rule_supporting`, `rule_branch_account`, `rule_marketing`
- **Lists:** `lists`, `expense_types`, `sub_expense_types` (Expense For + Expense type + Sub expense → GL account; **sample codes** until the real GL mapping comes), `payee_banks` (empty until the bank mapping comes), view `v_marketing_brands`
- **Requests:** `requests` (drafts = status `DRAFT`), `steps`, `files`, `ai_checks`, `history`

## Functions
- `dp.tier_of(amount, currency)` → `'T2'`
- `dp.route_preview(kind, branch_code, bu, expense_type, department, principal, brand, amount, currency)` → the approval chain
- `dp.submit_request(request_id, by_email)` → checks the draft, gives the form number (`DPF-HO-50001`), copies the chain into `steps`

## Before go-live
- `SELECT setval('dp.form_no_seq', <last Power Apps number>);` so numbers continue from the old apps
- Still missing in the rule files: Cashier step, BIC / HO Account steps, Supplier rules, branch account for branches other than the 6 in SPEXP-BR-AccApprovers
- `02_dp_starting_data.sql` contains approver e-mails – keep it inside the company
