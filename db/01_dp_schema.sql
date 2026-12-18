/* =====================================================================================
   Direct Payment Request - PostgreSQL tables and functions (schema "dp")
   Version History
     25-Nov-26  v1 by ShweWYH  (replaces the 18-Nov draft ..\01_dp_tables_postgres.sql)
     26-Nov-26  v1.1 sub expense -> GL account: table sub_expense_types, requests.sub_expense / gl_code / gl_name
     27-Nov-26  v1.2 requests.gl_edited: the requester can change the GL account by hand
                     (already ran v1.1? run only:  ALTER TABLE dp.requests ADD COLUMN gl_edited BOOLEAN NOT NULL DEFAULT FALSE;)
                v1.2 ai_checks.invoice_sum_edited / sum_edited_by_name: the invoice total can be corrected by hand;
                     status / difference then compare the edited total with the Amount
                     (already ran v1.1? also run:  ALTER TABLE dp.ai_checks ADD COLUMN invoice_sum_edited NUMERIC(18,2),
                                                                           ADD COLUMN sum_edited_by_name VARCHAR(200);)
                v1.2 ai_checks.paid_files: invoices marked "Paid" / "ရှင်းပြီး" - the requester cannot submit with them
                     (already ran v1.1? also run:  ALTER TABLE dp.ai_checks ADD COLUMN paid_files TEXT[];)
     29-Nov-26  v1.3 ai_checks.old_invoice_files: invoice date must be within one month before the submit day
                     (already ran v1.2? run only:  ALTER TABLE dp.ai_checks ADD COLUMN old_invoice_files TEXT[];)
     30-Nov-26  v1.3 ai_checks.cant_read: what the AI could not read (often handwriting), per file, for a person to check
                     (already ran v1.2? also run:  ALTER TABLE dp.ai_checks ADD COLUMN cant_read JSONB;)
     30-Nov-26  v1.4 requests.bill_to (Pahtama company the invoices are made out to); supplier_name now for EVERY form type
                     (the shop / company on the invoices); every entry is required before submit (payment_for, payee_name too)
                     (already ran v1.3? run only:  ALTER TABLE dp.requests ADD COLUMN bill_to VARCHAR(100);
                      and run the CREATE OR REPLACE of dp.submit_request below again)
     01-Dec-26  v1.5 rule_supplier: the Supplier DOA is FIXED - the same 5 people for every supplier payment, any amount.
                     The table starts EMPTY: fill the 5 real people (INSERT example under the table), then Supplier forms
                     can be submitted. route_preview + submit_request now handle SUPPLIER.
                     (already ran v1.4? run the CREATE TABLE dp.rule_supplier, then the CREATE OR REPLACE of
                      dp.route_preview and dp.submit_request below again)
     01-Dec-26  v1.6 requests.supplier_name holds SEVERAL suppliers 'Shop A; Shop B' (VARCHAR(200) -> TEXT)
                     (already ran v1.5? run only:  ALTER TABLE dp.requests ALTER COLUMN supplier_name TYPE TEXT;)
     02-Dec-26  v1.7 request_lines: a Supporting request holds SEVERAL sub expenses (e.g. Fuel 30,000 + Transport 70,000).
                     Each line is one full record: sub expense, GL, amount, currency, amount in words, supplier, payment type,
                     payee bank, description (+ principal, brand, branch kept for Marketing later).
                     Supporting header: amount = sum of the lines, one currency, supplier_name = the lines' suppliers;
                     header sub_expense / gl / payment_type / payee stay NULL (they are on the lines).
                     (already ran v1.6? run the CREATE TABLE dp.request_lines, then
                        ALTER TABLE dp.requests DROP CONSTRAINT ck_dp_requests_expense;
                        ALTER TABLE dp.requests ADD CONSTRAINT ck_dp_requests_expense CHECK (status = 'DRAFT' OR kind = 'SUPPLIER'
                            OR (expense_for IS NOT NULL AND expense_type IS NOT NULL AND (kind = 'SUPPORTING' OR payment_type IS NOT NULL)));
                      and run the CREATE OR REPLACE of dp.submit_request below again)
     02-Dec-26  v1.8 invoice_payments + view invoice_paid_so_far: an invoice can be paid in PARTS over several requests
                     (20% + 30% + 50%). Pay = Full / Part % is set per invoice. Over 100% is a warning, not a block.
                     (already ran v1.7? run the CREATE TABLE dp.invoice_payments, its index and the CREATE VIEW)
     02-Dec-26  v1.9 Marketing uses sub-expense lines too: each line has its own principal + brand + branch_code
                     (dp.request_lines). Approvers like the Promotion form: new function dp.route_for_request joins every
                     (principal, brand)'s approvers in role order, nobody asked twice. Each pair needs its own rule.
                     Supporting lines have principal / brand (optional) + branch_code (required) too.
                     Header principal / brand / sub_expense / payment_type / payee stay NULL for Supporting and Marketing.
                     (already ran v1.8? run:
                        ALTER TABLE dp.requests DROP CONSTRAINT ck_dp_requests_expense;
                        ALTER TABLE dp.requests ADD CONSTRAINT ck_dp_requests_expense CHECK (status = 'DRAFT' OR kind = 'SUPPLIER'
                            OR (expense_for IS NOT NULL AND expense_type IS NOT NULL));
                        ALTER TABLE dp.requests DROP CONSTRAINT ck_dp_requests_marketing;
                        ALTER TABLE dp.requests ADD CONSTRAINT ck_dp_requests_marketing CHECK (status = 'DRAFT' OR kind <> 'MARKETING'
                            OR budget_source IS NOT NULL);
                      then run the CREATE OR REPLACE of dp.route_for_request and dp.submit_request below)
     03-Dec-26  v1.10 Supporting / Marketing have NO Description on the request (each line has its own);
                     requests.description is required for Supplier only.
                     (already ran v1.9? run:
                        ALTER TABLE dp.requests DROP CONSTRAINT ck_dp_requests_submitted;
                        ALTER TABLE dp.requests ADD CONSTRAINT ck_dp_requests_submitted CHECK (status = 'DRAFT' OR (
                            form_id IS NOT NULL AND (description IS NOT NULL OR kind <> 'SUPPLIER') AND amount IS NOT NULL
                            AND amount_text IS NOT NULL AND requester_position IS NOT NULL AND department IS NOT NULL
                            AND submitted_at IS NOT NULL));
                      then run the CREATE OR REPLACE of dp.submit_request below again)
     05-Dec-26  v1.11 Only the Finance approver may change a line's GL account (the requester cannot).
                     New table dp.step_permissions (permission + role -> on/off) so each step can be turned on/off later;
                     request_lines.gl_default / gl_edited_by / gl_edited_at record the change.
                     The switches are changed in the database (no admin page): ready SQL at the END of this file.
                     dp.can_do(permission, role) reads a switch; dp.change_line_gl(...) changes a line's GL only when the
                     current step's switch is on; submit_request refuses a GL the requester changed (REQUESTER is off).
                     (already ran v1.10? run the CREATE TABLE dp.step_permissions + its INSERT, and
                        ALTER TABLE dp.request_lines ADD COLUMN gl_default VARCHAR(30), ADD COLUMN gl_edited_by VARCHAR(200),
                                                     ADD COLUMN gl_edited_at TIMESTAMP;
                      then run the CREATE OR REPLACE of dp.can_do, dp.change_line_gl and dp.submit_request)
     05-Dec-26  v1.12 requests.cc_emails holds SEVERAL emails 'a@pahtama.com; b@pahtama.com' (VARCHAR(1000) -> TEXT)
                     (already ran v1.11? run only:  ALTER TABLE dp.requests ALTER COLUMN cc_emails TYPE TEXT;)
     05-Dec-26  v1.13 Supplier form: the GL account depends on the SUPPLIER (+ Payment for). New table dp.supplier_gl
                     (starts EMPTY - Finance sends the list); submit fills requests.gl_code from it and refuses a supplier
                     without a GL. dp.change_request_gl = Finance changes it (same switch edit_gl). dp.acting_step = the
                     shared "may this person change it now?" check. Switch rows added for the Supplier steps.
                     (already ran v1.12? run the CREATE TABLE dp.supplier_gl, the 3 new step_permissions rows,
                        ALTER TABLE dp.requests ADD COLUMN gl_default VARCHAR(30), ADD COLUMN gl_edited_by VARCHAR(200),
                                                ADD COLUMN gl_edited_at TIMESTAMP;
                      then the CREATE OR REPLACE of dp.acting_step, dp.change_line_gl, dp.change_request_gl, dp.submit_request)
     05-Dec-26  v1.14 Supplier form has Payment type + Payee name / bank / account (Bank Transfer or Cheque), like the others.
                     (already ran v1.13? run:
                        ALTER TABLE dp.requests DROP CONSTRAINT ck_dp_requests_payee_bank;
                        ALTER TABLE dp.requests ADD CONSTRAINT ck_dp_requests_payee_bank CHECK (status = 'DRAFT'
                            OR (kind = 'MARKETING' AND office = 'BR') OR payment_type !~ '^(Bank Transfer|Cheque)'
                            OR (payee_bank IS NOT NULL AND payee_bank_account IS NOT NULL));
                      then the CREATE OR REPLACE of dp.submit_request)
     07-Dec-26  v1.15 REAL Supplier route (user): 1 Theingi Aung -> 2 Account check: LOCAL Thandar Htet (acc-payable04) /
                     IMPORT Moe Sandar (acc-payable03) -> 3 Ronald Lee -> 4 Cashier (nilar.pg@, cashier@ as second address).
                     rule_supplier gets supplier_type (ALL / LOCAL / IMPORT) + temp_approver_*; the rows are in 02.
                     New table dp.suppliers (supplier -> LOCAL / IMPORT), starts EMPTY: fill it from the supplier list;
                     a supplier not in it cannot be submitted. route_preview: for SUPPLIER pass the supplier name as p_principal.
                     The 3 unused step_permissions rows of v1.13 (Department Head, Management 2, Account) are gone.
                     (already ran v1.14? run:
                        DROP TABLE dp.rule_supplier;   -- then its new CREATE TABLE below
                        the CREATE TABLE dp.suppliers;
                        DELETE FROM dp.step_permissions WHERE role IN ('Department Head', 'Management 2', 'Account');
                      then the CREATE OR REPLACE of dp.route_preview, dp.route_for_request, dp.submit_request,
                      and run 02_dp_starting_data.sql again)
     07-Dec-26  v1.16 Bill to follows the business unit: PG = Pahtama Group Distribution, PDG = Premium Distribution
                     (Expense for, or Payment for on Supplier). submit_request sets it. (run the CREATE OR REPLACE of dp.submit_request)
     07-Dec-26  v1.17 Payment type 'Pay' (mobile wallet): Pay service (KBZPay, WavePay, CB Pay, AYA Pay ... - dp.lists 'pay_service'),
                     Pay phone no (Myanmar mobile 09... / +959...) and Payee name - on requests (Supplier) and request_lines.
                     (already ran v1.16? run:
                        ALTER TABLE dp.requests ADD COLUMN pay_service VARCHAR(50), ADD COLUMN pay_phone VARCHAR(20),
                          ADD CONSTRAINT ck_dp_requests_pay_phone CHECK (pay_phone IS NULL OR pay_phone ~ '^(09|\+?959)[0-9]{7,9}$');
                        ALTER TABLE dp.request_lines ADD COLUMN pay_service VARCHAR(50), ADD COLUMN pay_phone VARCHAR(20),
                          ADD CONSTRAINT ck_dp_request_lines_pay_phone CHECK (pay_phone IS NULL OR pay_phone ~ '^(09|\+?959)[0-9]{7,9}$');
                        ALTER TABLE dp.lists DROP CONSTRAINT ck_dp_lists_name;
                        ALTER TABLE dp.lists ADD CONSTRAINT ck_dp_lists_name CHECK (list_name IN ('expense_for','payment_type','currency','budget_source','pay_service'));
                      then the CREATE OR REPLACE of dp.submit_request, and run 02_dp_starting_data.sql again)
     07-Dec-26  v1.18 Attachments in two groups: files.file_group VOUCHER (invoice / receipt - the AI reads only these) or
                     OTHER (quotation, approval email, Excel ... - kept, not read). A voucher is required unless every
                     payment of the request is "without receipt".
                     (already ran v1.17? run:
                        ALTER TABLE dp.files ADD COLUMN file_group VARCHAR(10) NOT NULL DEFAULT 'VOUCHER',
                          ADD CONSTRAINT ck_dp_files_group CHECK (file_group IN ('VOUCHER','OTHER'));
                      then the CREATE OR REPLACE of dp.submit_request)
     07-Dec-26  v1.19 Part payments may not go over 100%: submit_request refuses an invoice whose % here + the % in other
                     requests (in approval or paid) is more than 100 ("Only the % left of invoice ...").
                     (run the CREATE OR REPLACE of dp.submit_request)
     07-Dec-26  v1.20 The requester may CANCEL their own request while it is IN_APPROVAL and not yet with the Cashier (v1.21: nobody acted yet)
                     (paid = no cancel). A reason is required; the request is kept (status CANCELLED, who / when / why),
                     its waiting steps become CANCELLED, and its invoices no longer count in "% paid" (like rejected).
                     New function dp.cancel_request(request_id, by_email, reason).
                     (already ran v1.19? run:
                        ALTER TABLE dp.requests DROP CONSTRAINT ck_dp_requests_status;
                        ALTER TABLE dp.requests ADD CONSTRAINT ck_dp_requests_status CHECK (status IN ('DRAFT','IN_APPROVAL','REJECTED','PAID','CANCELLED'));
                        ALTER TABLE dp.requests ADD COLUMN cancelled_at TIMESTAMP, ADD COLUMN cancelled_by_name VARCHAR(200),
                          ADD COLUMN cancelled_by_email VARCHAR(254), ADD COLUMN cancel_reason TEXT,
                          ADD CONSTRAINT ck_dp_requests_cancelled CHECK (status <> 'CANCELLED'
                            OR (cancelled_at IS NOT NULL AND cancelled_by_email IS NOT NULL AND btrim(cancel_reason) <> ''));
                        ALTER TABLE dp.steps DROP CONSTRAINT ck_dp_steps_status;
                        ALTER TABLE dp.steps ADD CONSTRAINT ck_dp_steps_status CHECK (status IN ('WAITING','PENDING','APPROVED','REJECTED','CANCELLED'));
                      then the CREATE FUNCTION dp.cancel_request)
     08-Dec-26  v1.21 User decisions:
                     - Cancel only while NOBODY has acted on the request (no step approved yet); was "before the Cashier".
                     - Principal + Brand are required on EVERY sub-expense line (Supporting too; was Marketing only).
                     - Duplicate invoices are refused: an invoice already paid in full in another request, or the same
                       invoice twice in this request. Only the next part of a part payment may repeat an invoice.
                     - A later payment of an invoice must have the same details as the earlier payment(s): form type,
                       Expense for / type, currency, Supplier (Supplier form), and the paying line's sub expense,
                       principal, brand and branch (a box the earlier line left empty is not compared).
                       The GL is not compared: it follows the sub expense, and Finance may have changed it.
                     (already ran v1.20? run the CREATE OR REPLACE of dp.submit_request and dp.cancel_request)
     08-Dec-26  v1.22 "Copy to new request" (user): a new request can start from an earlier one (similar request, or a
                     rejected one sent again). requests.copied_from = the earlier request, shown as "copied from".
                     (already ran v1.21? run:
                        ALTER TABLE dp.requests ADD COLUMN copied_from BIGINT,
                          ADD CONSTRAINT fk_dp_requests_copied_from FOREIGN KEY (copied_from) REFERENCES dp.requests (request_id);)
     08-Dec-26  v1.24 The 7 transaction tables (requests, request_lines, steps, files, ai_checks, invoice_payments,
                     history) + dp.form_no_seq can be built FIRST with 01a_dp_transaction_tables.sql (user, 08-Dec-26).
                     Here they are now "CREATE ... IF NOT EXISTS", so running this whole file later skips them.
                     (nothing to run for v1.24 if you already ran v1.23)
     08-Dec-26  v1.23 Export to Excel (user): every user can export, but only what they may see:
                       requester = own requests; approver = requests that reached one of their steps;
                       a person who is (or was) on a step whose role has 'export_all' on = every request.
                     dp.step_permissions rows 'export_all' (Account check, Finance, Cashier on), views
                     dp.v_request_export (one row per sub-expense line; Supplier: one row per request) and
                     dp.v_request_export_steps, functions dp.export_scope / dp.export_requests / dp.export_steps.
                     (already ran v1.22? run the INSERT INTO dp.step_permissions ... 'export_all' rows and everything
                      in section "EXPORT (v1.23)" - it only adds views and functions)
     14-Dec-26  v1.25 Routes now match the live Power Apps (their source code, read 09-Dec-26):
                     - dp.branches (from BICApproversList) replaces dp.rule_branch_account: per branch the Branch in charge,
                       mini-branch approvers, branch account mailbox, HO account person and cashier. Row 'HO' = Head Office cashier.
                     - Supporting branch, Admin / WH Expense: T1 = "Branch in charge" step (instead of the Department approver);
                       mini branch T2 / T3+ = its own Department approver. Then Branch account -> HO account
                       (not for PDG, not for Admin / WH at T1) -> Finance -> Cashier.
                     - Marketing: dp.rule_charged_to - "Charged to" decides Account check and AR principal check
                       (EXP-MKT acc_check_id is no longer used). Branch: BIC first, Branch account + HO account instead of Account check.
                     - Every route ends with the Cashier. route_preview has a new last parameter p_budget_source.
                     - dp.suppliers is filled by 02 (103 suppliers from the supplier list).
                     (already ran v1.24? run:
                        DROP FUNCTION dp.route_preview(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, NUMERIC, VARCHAR);
                        DROP TABLE dp.rule_branch_account;
                      then the CREATE TABLE dp.branches and dp.rule_charged_to, the step_permissions rows for
                      'Branch in charge' and 'HO account', the CREATE OR REPLACE of dp.route_preview, dp.route_for_request,
                      dp.submit_request, then 02 and 03 again)
     15-Dec-26  v1.26 Part payment: the requester types the invoice amount and the %, amount = what is paid now.
                     requests + request_lines: invoice_amount, pay_percent (already ran v1.25? run 01c_dp_upgrade_v126.sql)
     15-Dec-26  v1.27 Edit request: dp.reopen_request (same rule as cancel), dp.submit_request keeps the form number
                     (already ran v1.26? run 01d_dp_upgrade_v127.sql)
     17-Dec-26  v1.28 Bill to for PG is now "Pahtama Group" (was "Pahtama Group Distribution", user)
                     (already ran v1.27? run 01e_dp_upgrade_v128.sql)
     18-Dec-26  v1.29 Principal + Brand optional on Supporting lines again (user); still required on Marketing.
                     Cashier may pay to another bank account of the payee (user): cashier_bank, cashier_bank_account,
                     bank_changed_by, bank_changed_at on requests + request_lines; switch edit_bank (Cashier on);
                     dp.change_line_bank / dp.change_request_bank; the requester's choice is kept
                     (already ran v1.28? run 01f_dp_upgrade_v129.sql)

   HOW TO RUN - in database processapproval (pgAdmin / DBeaver / psql), in this order:
     1. 01_dp_schema.sql          tables + functions (this file)
     2. 02_dp_starting_data.sql   dropdown lists, amount tiers, approvers, approval rules (from the SharePoint CSVs)
     3. 03_dp_check_routes.sql    checks every rule row - the last result must say mismatches = 0
   Each file runs in one transaction: if any statement fails, nothing is created.

   3 groups of tables
     RULES     approvers, amount_tiers, rule_supporting, branches, rule_marketing, rule_charged_to, rule_supplier
     LISTS     lists, expense_types, sub_expense_types (-> GL account), payee_banks
     REQUESTS  requests (drafts too), request_lines (Supporting sub expenses), steps, files, ai_checks,
               invoice_payments (Full / Part % per invoice), history

   Who approves (same as the demo, checked against all CSV rows)
     Supporting: Expense For (PG/PDG) + expense type + amount tier (+ department for Export Payment)
                 HO: Department -> Management? -> Account check? -> Finance -> Cashier
                 BR: Branch in charge or Department -> Management? -> Branch account -> HO account? -> Finance -> Cashier
     Marketing:  Expense For + expense type + principal + brand + amount tier (DOA) + Charged to
                 HO: Department? -> Management? -> Account check -> AR principal check? -> Finance? -> Cashier
                 BR: Branch in charge -> Department? -> Management? -> Branch account -> HO account -> AR? -> Finance? -> Cashier
                 several principals / brands in one request (lines): all their approvers, role order, nobody twice
     Supplier:   FIXED for any amount (Head Office only): Theingi Aung -> Account check (LOCAL acc-payable04 /
                 IMPORT acc-payable03, from dp.suppliers) -> Ronald Lee -> Cashier
   ===================================================================================== */

BEGIN;

CREATE SCHEMA IF NOT EXISTS dp;


/* =====================================================================================
   1. RULES  (loaded from the SharePoint lists by 02_dp_starting_data.sql)
   ===================================================================================== */

-- approvers: the SharePoint list "Approvers for dp". Rules point here by approver_id.
-- Example: (2, 'Zaw Min Latt', 'zmlatt@...', NULL, NULL)
CREATE TABLE dp.approvers (
    approver_id          INT           NOT NULL,              -- ID in "Approvers for dp"
    approver_name        VARCHAR(200)  NOT NULL,
    approver_email       VARCHAR(254),
    temp_approver_name   VARCHAR(200),                        -- stands in while the approver is away
    temp_approver_email  VARCHAR(254),
    is_active            BOOLEAN       NOT NULL DEFAULT TRUE,
    updated_at           TIMESTAMP     NOT NULL DEFAULT now(),
    CONSTRAINT pk_dp_approvers PRIMARY KEY (approver_id)
);

-- amount_tiers: AmountMapping. An amount up to and including max_amount is in that tier.
-- Example: ('MMK', 'T2', 2000000)  ->  1,200,000 MMK is T2.   T6 = more than T5 (max_amount NULL).
CREATE TABLE dp.amount_tiers (
    currency    VARCHAR(3)     NOT NULL,                      -- MMK | USD | THB
    tier        VARCHAR(2)     NOT NULL,                      -- T1 ... T6
    max_amount  NUMERIC(18,2),
    CONSTRAINT pk_dp_amount_tiers PRIMARY KEY (currency, tier),
    CONSTRAINT ck_dp_amount_tiers_tier CHECK (tier IN ('T1','T2','T3','T4','T5','T6'))
);

-- rule_supporting: SPEXP-HO-Approvers (office HO) + SPEXP-BR-Approvers (office BR).
-- CSV "Admin Expense-PDG" -> bu PDG, expense_type 'Admin Expense'; no suffix -> bu PG. Refresh Delight not loaded (removed).
-- Example: ('HO', 'PG', 'Admin Expense', '', 'T2', 38, NULL, 120, 99)
CREATE TABLE dp.rule_supporting (
    office            VARCHAR(2)    NOT NULL,                 -- HO | BR
    bu                VARCHAR(3)    NOT NULL,                 -- PG | PDG (= Expense For on the form)
    expense_type      VARCHAR(100)  NOT NULL,
    department        VARCHAR(30)   NOT NULL DEFAULT '',      -- only Export Payment: Warehouse | Finance.  '' = any department
    tier              VARCHAR(2)    NOT NULL,
    dpt_approver_id   INT           NOT NULL,
    mgt_approver_id   INT,                                    -- NULL = no Management step
    acc_check_id      INT,                                    -- HO only; NULL = no Account check step
    fin_approver_id   INT           NOT NULL,
    CONSTRAINT pk_dp_rule_supporting PRIMARY KEY (office, bu, expense_type, department, tier),
    CONSTRAINT ck_dp_rule_supporting_office CHECK (office IN ('HO','BR')),
    CONSTRAINT ck_dp_rule_supporting_bu     CHECK (bu IN ('PG','PDG')),
    CONSTRAINT fk_dp_rule_supporting_dpt FOREIGN KEY (dpt_approver_id) REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_rule_supporting_mgt FOREIGN KEY (mgt_approver_id) REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_rule_supporting_acc FOREIGN KEY (acc_check_id)    REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_rule_supporting_fin FOREIGN KEY (fin_approver_id) REFERENCES dp.approvers (approver_id)
);

-- branches: BICApproversList (v1.25). One row per branch on the forms + 'HO' (Head Office cashier only).
CREATE TABLE dp.branches (
    branch_code           VARCHAR(10)   NOT NULL,             -- same codes as dp.requests.branch_code
    branch_name           VARCHAR(100)  NOT NULL,
    is_mini               BOOLEAN       NOT NULL DEFAULT FALSE,
    bic_approver_id       INT,                                -- Branch in charge
    mini_t2_approver_id   INT,
    mini_t3_approver_id   INT,
    branch_account_name   VARCHAR(200),
    branch_account_email  VARCHAR(254),
    ho_account_id         INT,
    cashier_name          VARCHAR(200)  NOT NULL,
    cashier_email         VARCHAR(254)  NOT NULL,
    cashier_email2        VARCHAR(254),                       -- second mailbox that may act too
    is_active             BOOLEAN       NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_dp_branches PRIMARY KEY (branch_code),
    CONSTRAINT fk_dp_branches_bic FOREIGN KEY (bic_approver_id)     REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_branches_t2  FOREIGN KEY (mini_t2_approver_id) REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_branches_t3  FOREIGN KEY (mini_t3_approver_id) REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_branches_ho  FOREIGN KEY (ho_account_id)       REFERENCES dp.approvers (approver_id)
);

-- rule_charged_to: Marketing "Charged to" -> Account check + AR principal check (v1.25).
-- ar_from_rule TRUE = the AR person of the principal in rule_marketing; else ar_check_id (NULL = no AR step).
CREATE TABLE dp.rule_charged_to (
    budget_source  VARCHAR(50)   NOT NULL,
    acc_check_id   INT           NOT NULL,
    ar_from_rule   BOOLEAN       NOT NULL DEFAULT FALSE,
    ar_check_id    INT,
    CONSTRAINT pk_dp_rule_charged_to PRIMARY KEY (budget_source),
    CONSTRAINT fk_dp_rule_charged_to_acc FOREIGN KEY (acc_check_id) REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_rule_charged_to_ar  FOREIGN KEY (ar_check_id)  REFERENCES dp.approvers (approver_id)
);

-- rule_marketing: EXP-MKT-Approvers (the DOA by principal and brand).
-- The CSV "BU" has sub-groups, decided 25-Nov-26:  PG_ (Abbott teams) -> PG,  Premium and PDG-PSL -> PDG.
-- source_group keeps the original CSV value. TEST rows not loaded.
-- Example: ('PG', 'Marketing', 'P&G', 'Oral-B', 'T3', 12, 45, 107, 118, 3, 'PG')
CREATE TABLE dp.rule_marketing (
    bu               VARCHAR(3)    NOT NULL,                  -- PG | PDG
    expense_type     VARCHAR(100)  NOT NULL,                  -- Marketing | Doca | Sponsorship | New Product Sample Expense
    principal        VARCHAR(110)  NOT NULL,
    brand            VARCHAR(210)  NOT NULL,
    tier             VARCHAR(2)    NOT NULL,
    dpt_approver_id  INT,                                     -- NULL = step not used
    mgt_approver_id  INT,
    acc_check_id     INT,
    ar_check_id      INT,                                     -- AR principal check
    fin_approver_id  INT,
    source_group     VARCHAR(20)   NOT NULL,                  -- CSV BU: PG | PDG | PG_ | Premium | PDG-PSL
    CONSTRAINT pk_dp_rule_marketing PRIMARY KEY (bu, expense_type, principal, brand, tier),
    CONSTRAINT ck_dp_rule_marketing_bu CHECK (bu IN ('PG','PDG')),
    CONSTRAINT fk_dp_rule_marketing_dpt FOREIGN KEY (dpt_approver_id) REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_rule_marketing_mgt FOREIGN KEY (mgt_approver_id) REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_rule_marketing_acc FOREIGN KEY (acc_check_id)    REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_rule_marketing_ar  FOREIGN KEY (ar_check_id)     REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_rule_marketing_fin FOREIGN KEY (fin_approver_id) REFERENCES dp.approvers (approver_id)
);

-- rule_supplier: the Supplier DOA is FIXED - the same people for every supplier payment, any amount (v1.15, user 07-Dec-26).
-- supplier_type: ALL = every supplier; LOCAL / IMPORT = only that kind of supplier (dp.suppliers says which).
-- Use approver_id when the person is in dp.approvers (then their temporary approver works too);
-- otherwise approver_id NULL + approver_name / approver_email (+ temp_approver_* for a second address).
CREATE TABLE dp.rule_supplier (
    step_no              INT           NOT NULL,              -- 1 ... 5
    supplier_type        VARCHAR(6)    NOT NULL DEFAULT 'ALL', -- ALL | LOCAL | IMPORT
    role                 VARCHAR(50)   NOT NULL,              -- same names as the other routes (step_permissions use them)
    approver_id          INT,                                 -- -> dp.approvers (optional)
    approver_name        VARCHAR(200),                        -- used when approver_id is NULL
    approver_email       VARCHAR(254),
    temp_approver_name   VARCHAR(200),                        -- used when approver_id is NULL
    temp_approver_email  VARCHAR(254),
    CONSTRAINT pk_dp_rule_supplier PRIMARY KEY (step_no, supplier_type),
    CONSTRAINT ck_dp_rule_supplier_step   CHECK (step_no BETWEEN 1 AND 5),
    CONSTRAINT ck_dp_rule_supplier_type   CHECK (supplier_type IN ('ALL','LOCAL','IMPORT')),
    CONSTRAINT ck_dp_rule_supplier_person CHECK (approver_id IS NOT NULL OR (approver_name IS NOT NULL AND approver_email IS NOT NULL)),
    CONSTRAINT fk_dp_rule_supplier_approver FOREIGN KEY (approver_id) REFERENCES dp.approvers (approver_id)
);
-- The real rows (user 07-Dec-26: 4 steps, 5 people) are in 02_dp_starting_data.sql, after the approvers they point to:
--   1 Department approver  ALL     Theingi Aung (13, tga@)
--   2 Account check        LOCAL   Thandar Htet (123, acc-payable04@)   /   IMPORT  Moe Sandar (114, acc-payable03@)
--   3 Finance              ALL     Ronald Lee (3, ronaldlee@)
--   4 Cashier              ALL     nilar.pg@pahtama.com, cashier@pahtama.com as the second address

-- suppliers: Local or Import, per supplier (v1.15). It decides the Account check of the Supplier route
-- (local = acc-payable04, import = acc-payable03). Starts EMPTY: fill it from the real supplier list.
-- Example: INSERT INTO dp.suppliers (supplier_name, supplier_type) VALUES ('Arctic Sun Co., Ltd', 'LOCAL'), ('ABC International Ltd', 'IMPORT');
CREATE TABLE dp.suppliers (
    supplier_name  VARCHAR(200)  NOT NULL,                    -- exactly as on the form
    supplier_type  VARCHAR(6)    NOT NULL,                    -- LOCAL | IMPORT
    is_active      BOOLEAN       NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_dp_suppliers PRIMARY KEY (supplier_name),
    CONSTRAINT ck_dp_suppliers_type CHECK (supplier_type IN ('LOCAL','IMPORT'))
);


/* =====================================================================================
   2. LISTS  (dropdowns)
   ===================================================================================== */

-- lists: small dropdowns.  Example: ('payment_type', 'Cheque', 'Cheque', 5)
CREATE TABLE dp.lists (
    list_name   VARCHAR(30)   NOT NULL,                       -- expense_for | payment_type | currency | budget_source | pay_service
    value       VARCHAR(200)  NOT NULL,
    label       VARCHAR(200)  NOT NULL,
    sort_order  INT           NOT NULL DEFAULT 0,
    is_active   BOOLEAN       NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_dp_lists PRIMARY KEY (list_name, value),
    CONSTRAINT ck_dp_lists_name CHECK (list_name IN ('expense_for','payment_type','currency','budget_source','pay_service'))
);

-- expense_types: the Expense Type dropdown depends on form type + HO/branch + Expense For (read from the live forms 19-Nov-26).
-- Example: ('SUPPORTING', 'BR', 'PDG', 'IT Expense (Hardware)', 2)
CREATE TABLE dp.expense_types (
    kind          VARCHAR(12)   NOT NULL,                     -- SUPPORTING | MARKETING
    office        VARCHAR(2)    NOT NULL,                     -- HO | BR
    bu            VARCHAR(3)    NOT NULL,                     -- PG | PDG
    expense_type  VARCHAR(100)  NOT NULL,
    sort_order    INT           NOT NULL DEFAULT 0,
    is_active     BOOLEAN       NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_dp_expense_types PRIMARY KEY (kind, office, bu, expense_type)
);

-- sub_expense_types: Expense For + Expense type + Sub expense -> GL account (like the Promotion form's GL accounts).
-- Only expense types listed here ask for a Sub expense. It does not change who approves.
-- SAMPLE rows for now (is_sample = TRUE) - the real GL mapping comes from the team.
-- Example: ('PG', 'Admin Expense', 'Fuel', '61010000001', 'Fuel Expense', TRUE)
CREATE TABLE dp.sub_expense_types (
    bu            VARCHAR(3)    NOT NULL,                     -- PG | PDG
    expense_type  VARCHAR(100)  NOT NULL,
    sub_expense   VARCHAR(100)  NOT NULL,                     -- Fuel | Grab / Taxi | U9 Phone Bill ...
    gl_code       VARCHAR(30)   NOT NULL,
    gl_name       VARCHAR(200)  NOT NULL,
    sort_order    INT           NOT NULL DEFAULT 0,
    is_sample     BOOLEAN       NOT NULL DEFAULT FALSE,       -- TRUE = made-up code, replace with the real mapping
    is_active     BOOLEAN       NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_dp_sub_expense_types PRIMARY KEY (bu, expense_type, sub_expense),
    CONSTRAINT ck_dp_sub_expense_types_bu CHECK (bu IN ('PG','PDG'))
);

-- payee_banks: Payee's bank -> Payee's bank account (Bank Transfer / Cheque). EMPTY until the team sends the mapping.
CREATE TABLE dp.payee_banks (
    payee_bank_id   INT           GENERATED ALWAYS AS IDENTITY,
    bank_name       VARCHAR(100)  NOT NULL,                   -- e.g. KBZ Bank
    account_no      VARCHAR(50)   NOT NULL,
    account_holder  VARCHAR(200),                             -- can fill Payee name automatically
    account_label   VARCHAR(200),                             -- what the dropdown shows
    is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_dp_payee_banks PRIMARY KEY (payee_bank_id),
    CONSTRAINT uq_dp_payee_banks UNIQUE (bank_name, account_no)
);

-- Principal / Brand dropdowns come from the Marketing rules (only brands that have approvers)
CREATE VIEW dp.v_marketing_brands AS
SELECT DISTINCT bu, expense_type, principal, brand, source_group
FROM dp.rule_marketing;


/* =====================================================================================
   3. REQUESTS
   ===================================================================================== */

-- Form number: DPF-<branch>-NNNNN (Supporting), DPFM-... (Marketing), DPS-... (Supplier).
-- Before go-live: set it after the last Power Apps number, e.g.  SELECT setval('dp.form_no_seq', 41800);
CREATE SEQUENCE IF NOT EXISTS dp.form_no_seq START 50001;

-- requests: one row = one request. A draft is a row with status DRAFT and no form_id yet;
-- "Submit selected" calls dp.submit_request() for each draft.
CREATE TABLE IF NOT EXISTS dp.requests (
    request_id          BIGINT         GENERATED ALWAYS AS IDENTITY,
    form_id             VARCHAR(30),                          -- DPF-MGW-50001; NULL while DRAFT
    status              VARCHAR(12)    NOT NULL DEFAULT 'DRAFT',  -- DRAFT | IN_APPROVAL | REJECTED | PAID | CANCELLED (v1.20)
    kind                VARCHAR(12)    NOT NULL,              -- SUPPORTING | MARKETING | SUPPLIER
    office              VARCHAR(2)     NOT NULL,              -- HO | BR
    branch_code         VARCHAR(10)    NOT NULL,              -- 'HO' or a branch code (MGW, TGU ...)
    branch_name         VARCHAR(100),

    -- what (Supporting / Marketing)
    expense_for         VARCHAR(3),                           -- PG | PDG
    expense_type        VARCHAR(100),
    sub_expense         VARCHAR(100),                         -- -> dp.sub_expense_types (when the type has sub expenses)
    gl_code             VARCHAR(30),                          -- copied from dp.sub_expense_types when chosen
    gl_name             VARCHAR(200),
    gl_edited           BOOLEAN       NOT NULL DEFAULT FALSE, -- TRUE = the GL was changed (Supplier: by an allowed step, v1.13)
    gl_default          VARCHAR(30),                          -- v1.13 Supplier: the GL before it was changed (from dp.supplier_gl)
    gl_edited_by        VARCHAR(200),                         -- v1.13 e.g. 'Daw May Thu (Finance)'
    gl_edited_at        TIMESTAMP,
    -- what (Supplier)
    payment_for         VARCHAR(3),                           -- PG | PDG
    supplier_name       TEXT,                                 -- every form type: shop(s) / company(ies) on the invoices, 'Shop A; Shop B' (AI compares)
    bill_to             VARCHAR(100),                         -- PG = Pahtama Group, PDG = Premium Distribution (set by submit_request, v1.16); every invoice must be made out to it
    -- Marketing only
    principal           VARCHAR(110),
    brand               VARCHAR(210),
    budget_source       VARCHAR(50),                          -- Principal Claims | PG Budget | PDG Budget | PDG Principal Claims
    description         TEXT,

    -- money
    currency            VARCHAR(3)     NOT NULL DEFAULT 'MMK',
    amount              NUMERIC(18,2),
    amount_text         VARCHAR(500),                         -- 'one million two hundred thousand kyats'
    invoice_amount      NUMERIC(18,2),                        -- v1.26 Supplier: the invoice; amount = invoice_amount x pay_percent
    pay_percent         NUMERIC(5,2)   NOT NULL DEFAULT 100,  -- v1.26 100 = Full
    tier                VARCHAR(2),                           -- set at submit

    -- how to pay: Supplier (v1.14); Supporting / Marketing have it on each line (dp.request_lines), NULL here
    payment_type        VARCHAR(50),                          -- -> dp.lists 'payment_type'
    payee_name          VARCHAR(200),                         -- Bank Transfer / Cheque / Pay
    payee_bank          VARCHAR(100),
    payee_bank_account  VARCHAR(200),
    cashier_bank        VARCHAR(100),                         -- v1.29 the Cashier's choice (NULL = pay the requester's bank)
    cashier_bank_account VARCHAR(200),
    bank_changed_by     VARCHAR(200),                         -- v1.29 e.g. 'Nilar (Cashier)'
    bank_changed_at     TIMESTAMP,
    pay_service         VARCHAR(50),                          -- v1.17 Payment type 'Pay': KBZPay | WavePay | CB Pay | AYA Pay ... (dp.lists 'pay_service')
    pay_phone           VARCHAR(20),                          -- v1.17 the wallet's Myanmar mobile number, e.g. 09xxxxxxxxx

    -- who asked
    requester_email     VARCHAR(254)   NOT NULL,
    requester_name      VARCHAR(200)   NOT NULL,
    requester_position  VARCHAR(100),
    department          VARCHAR(100),                         -- from DWBI
    cc_emails           TEXT,                                 -- several: 'a@pahtama.com; b@pahtama.com' (v1.12: VARCHAR(1000) -> TEXT)

    -- where it is now
    current_step_no     INT,                                  -- NULL when finished / draft

    created_at          TIMESTAMP      NOT NULL DEFAULT now(),
    updated_at          TIMESTAMP      NOT NULL DEFAULT now(),
    submitted_at        TIMESTAMP,
    finished_at         TIMESTAMP,                            -- paid, rejected or cancelled
    -- v1.20: cancelled by the requester (in approval, before the Cashier step)
    cancelled_at        TIMESTAMP,
    cancelled_by_name   VARCHAR(200),
    cancelled_by_email  VARCHAR(254),
    cancel_reason       TEXT,                                 -- required, e.g. 'Wrong expense type, will submit again'
    copied_from         BIGINT,                               -- v1.22: started with "Copy to new request" from this request

    CONSTRAINT pk_dp_requests PRIMARY KEY (request_id),
    CONSTRAINT uq_dp_requests_form_id UNIQUE (form_id),
    CONSTRAINT fk_dp_requests_copied_from FOREIGN KEY (copied_from) REFERENCES dp.requests (request_id),
    CONSTRAINT ck_dp_requests_status   CHECK (status IN ('DRAFT','IN_APPROVAL','REJECTED','PAID','CANCELLED')),
    CONSTRAINT ck_dp_requests_cancelled CHECK (status <> 'CANCELLED'                      -- v1.20: who / when / why
        OR (cancelled_at IS NOT NULL AND cancelled_by_email IS NOT NULL AND btrim(cancel_reason) <> '')),
    CONSTRAINT ck_dp_requests_kind     CHECK (kind IN ('SUPPORTING','MARKETING','SUPPLIER')),
    CONSTRAINT ck_dp_requests_office   CHECK (office IN ('HO','BR') AND (office = 'HO') = (branch_code = 'HO')),
    CONSTRAINT ck_dp_requests_supplier_ho CHECK (kind <> 'SUPPLIER' OR office = 'HO'),   -- Supplier = Head Office only
    CONSTRAINT ck_dp_requests_currency CHECK (currency IN ('MMK','USD','THB')),
    CONSTRAINT ck_dp_requests_amount   CHECK (amount IS NULL OR amount > 0),
    CONSTRAINT ck_dp_requests_pay_percent CHECK (pay_percent > 0 AND pay_percent <= 100),
    -- a draft may be half filled; once submitted every required box must be there
    CONSTRAINT ck_dp_requests_submitted CHECK (status = 'DRAFT' OR (
        form_id IS NOT NULL AND (description IS NOT NULL OR kind <> 'SUPPLIER') AND amount IS NOT NULL AND amount_text IS NOT NULL
        AND requester_position IS NOT NULL AND department IS NOT NULL AND submitted_at IS NOT NULL)),
    CONSTRAINT ck_dp_requests_supplier CHECK (status = 'DRAFT' OR kind <> 'SUPPLIER'
        OR (payment_for IS NOT NULL AND supplier_name IS NOT NULL)),
    CONSTRAINT ck_dp_requests_expense CHECK (status = 'DRAFT' OR kind = 'SUPPLIER'      -- Supporting: payment type is on each line (v1.7)
        OR (expense_for IS NOT NULL AND expense_type IS NOT NULL)),                      -- Marketing too since v1.9
    CONSTRAINT ck_dp_requests_marketing CHECK (status = 'DRAFT' OR kind <> 'MARKETING'      -- principal + brand are on each line (v1.9)
        OR budget_source IS NOT NULL),
    -- Payee's bank + account: Bank Transfer / Cheque, except Supplier and branch Marketing (like the live forms)
    -- v1.14: Supplier too (it has a payment type now); Supporting / Marketing keep it on each line (payment_type NULL here)
    CONSTRAINT ck_dp_requests_pay_phone CHECK (pay_phone IS NULL OR pay_phone ~ '^(09|\+?959)[0-9]{7,9}$'),   -- v1.17
    CONSTRAINT ck_dp_requests_payee_bank CHECK (status = 'DRAFT' OR (kind = 'MARKETING' AND office = 'BR')
        OR payment_type !~ '^(Bank Transfer|Cheque)' OR (payee_bank IS NOT NULL AND payee_bank_account IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_dp_requests_requester ON dp.requests (requester_email, status);
CREATE INDEX IF NOT EXISTS ix_dp_requests_status    ON dp.requests (status, kind);

-- request_lines: Supporting - one row per sub expense (v1.7, 02-Dec-26). Each line is a full record, so approvers
-- see every sub expense, its GL and amount without opening the Excel attachment.
-- Example: (7, 1, 'Fuel', '61010000001', 'Fuel Expense', FALSE, 30000, 'MMK', 'thirty thousand kyats',
--           'Shell Hlaing Thar Yar', 'Cash (with receipt)', NULL, NULL, NULL, 'Fuel for van YGN-4B/2231', NULL, NULL, NULL)
--          (7, 2, 'Transport', '61010000002', ..., 70000, 'MMK', 'seventy thousand kyats', ...)
CREATE TABLE IF NOT EXISTS dp.request_lines (
    request_id          BIGINT         NOT NULL,
    line_no             INT            NOT NULL,              -- 1, 2, 3 ... in the order the requester typed them
    sub_expense         VARCHAR(100),                         -- -> dp.sub_expense_types (when the type has sub expenses)
    gl_code             VARCHAR(30),                          -- copied from dp.sub_expense_types, or typed by the requester
    gl_name             VARCHAR(200),
    gl_edited           BOOLEAN        NOT NULL DEFAULT FALSE,
    gl_default          VARCHAR(30),                          -- v1.11: the GL before it was changed (from the sub expense)
    gl_edited_by        VARCHAR(200),                         -- v1.11: who changed it, e.g. 'Aye Aye Aung (Finance)'
    gl_edited_at        TIMESTAMP,
    amount              NUMERIC(18,2),
    currency            VARCHAR(3)     NOT NULL DEFAULT 'MMK', -- every line of one request uses the same currency
    amount_text         VARCHAR(500),                         -- 'thirty thousand kyats'
    invoice_amount      NUMERIC(18,2),                        -- v1.26 the invoice; amount = invoice_amount x pay_percent
    pay_percent         NUMERIC(5,2)   NOT NULL DEFAULT 100,  -- v1.26 100 = Full
    supplier_name       VARCHAR(200),
    payment_type        VARCHAR(50),                          -- -> dp.lists 'payment_type'
    payee_name          VARCHAR(200),                         -- Bank Transfer / Cheque
    payee_bank          VARCHAR(100),
    payee_bank_account  VARCHAR(200),
    cashier_bank        VARCHAR(100),                         -- v1.29 the Cashier's choice (NULL = pay the requester's bank)
    cashier_bank_account VARCHAR(200),
    bank_changed_by     VARCHAR(200),                         -- v1.29 e.g. 'Nilar (Cashier)'
    bank_changed_at     TIMESTAMP,
    pay_service         VARCHAR(50),                          -- v1.17 Payment type 'Pay' (mobile wallet)
    pay_phone           VARCHAR(20),                          -- v1.17 Myanmar mobile number
    description         TEXT,
    -- principal + brand + branch per line (v1.9, like the Promotion form). branch_code: every line.
    -- principal + brand: required on Marketing (they decide the approvers), optional on Supporting
    principal           VARCHAR(110),
    brand               VARCHAR(210),
    branch_code         VARCHAR(10),

    CONSTRAINT pk_dp_request_lines PRIMARY KEY (request_id, line_no),
    CONSTRAINT fk_dp_request_lines_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE,
    CONSTRAINT ck_dp_request_lines_amount   CHECK (amount IS NULL OR amount > 0),
    CONSTRAINT ck_dp_request_lines_pay_percent CHECK (pay_percent > 0 AND pay_percent <= 100),
    CONSTRAINT ck_dp_request_lines_currency CHECK (currency IN ('MMK','USD','THB')),
    CONSTRAINT ck_dp_request_lines_pay_phone CHECK (pay_phone IS NULL OR pay_phone ~ '^(09|\+?959)[0-9]{7,9}$')   -- v1.17
    -- a draft line may be half filled; dp.submit_request checks that every line is complete
);

-- steps: the approval chain of one request (copied from the rules at submit, so later rule changes do not move it)
-- Example: (7, 1, 'Department approver', 36, 'Lin Lin Soe', ..., NULL, ..., 'PENDING')
CREATE TABLE IF NOT EXISTS dp.steps (
    request_id           BIGINT        NOT NULL,
    step_no              INT           NOT NULL,              -- 1, 2, 3 ...
    role                 VARCHAR(60)   NOT NULL,              -- Department approver | Management | Account check | Branch account | AR principal check | Finance
    approver_id          INT,                                 -- -> dp.approvers (NULL for Branch account)
    approver_name        VARCHAR(200)  NOT NULL,
    approver_email       VARCHAR(254),
    temp_approver_name   VARCHAR(200),
    temp_approver_email  VARCHAR(254),
    status               VARCHAR(10)   NOT NULL DEFAULT 'WAITING',   -- WAITING | PENDING | APPROVED | REJECTED | CANCELLED (v1.20)
    assigned_at          TIMESTAMP,
    acted_at             TIMESTAMP,
    acted_by_email       VARCHAR(254),                        -- the approver or the temporary approver
    remarks              TEXT,
    CONSTRAINT pk_dp_steps PRIMARY KEY (request_id, step_no),
    CONSTRAINT ck_dp_steps_status CHECK (status IN ('WAITING','PENDING','APPROVED','REJECTED','CANCELLED')),
    CONSTRAINT fk_dp_steps_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_dp_steps_one_pending ON dp.steps (request_id) WHERE status = 'PENDING';   -- one step waits at a time
CREATE INDEX IF NOT EXISTS ix_dp_steps_inbox      ON dp.steps (approver_email, status);
CREATE INDEX IF NOT EXISTS ix_dp_steps_inbox_temp ON dp.steps (temp_approver_email, status);

-- files: one row per attachment (no zip). Drafts keep their files here too.
CREATE TABLE IF NOT EXISTS dp.files (
    file_id        BIGINT        GENERATED ALWAYS AS IDENTITY,
    request_id     BIGINT        NOT NULL,
    sort_order     INT           NOT NULL DEFAULT 0,
    file_group     VARCHAR(10)   NOT NULL DEFAULT 'VOUCHER',  -- v1.18: VOUCHER (invoice / receipt, read by the AI) | OTHER (kept, not read)
    file_name      VARCHAR(255)  NOT NULL,
    content_type   VARCHAR(150)  NOT NULL,
    size_bytes     BIGINT        NOT NULL,
    storage_path   VARCHAR(500)  NOT NULL,                    -- where the file is kept (file server / blob)
    uploaded_by    VARCHAR(254)  NOT NULL,
    uploaded_at    TIMESTAMP     NOT NULL DEFAULT now(),
    CONSTRAINT pk_dp_files PRIMARY KEY (file_id),
    CONSTRAINT ck_dp_files_group CHECK (file_group IN ('VOUCHER','OTHER')),
    CONSTRAINT fk_dp_files_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_dp_files_request ON dp.files (request_id);

-- ai_checks: "Check with AI" results (requester before submit, approver later). Information only.
CREATE TABLE IF NOT EXISTS dp.ai_checks (
    check_id                BIGINT         GENERATED ALWAYS AS IDENTITY,
    request_id              BIGINT         NOT NULL,
    checked_as              VARCHAR(10)    NOT NULL,          -- REQUESTER | APPROVER
    checked_by_email        VARCHAR(254)   NOT NULL,
    checked_by_name         VARCHAR(200),
    checked_at              TIMESTAMP      NOT NULL DEFAULT now(),
    status                  VARCHAR(12)    NOT NULL,          -- match | different | unclear | no_invoice
    form_amount             NUMERIC(18,2),
    invoice_sum             NUMERIC(18,2),                    -- total the AI read
    invoice_sum_edited      NUMERIC(18,2),                    -- total typed by a person (Edit button); NULL = not edited
    sum_edited_by_name      VARCHAR(200),
    currency                VARCHAR(10),
    difference              NUMERIC(18,2),
    needs_human_validation  BOOLEAN        NOT NULL DEFAULT FALSE,   -- handwritten / corrected / unreadable / duplicate ...
    reasons                 TEXT[],
    paid_files              TEXT[],                           -- files with a "Paid" / "ရှင်းပြီး" mark; NULL = none
    old_invoice_files       TEXT[],                           -- invoice dated more than one month before submit; NULL = none
    cant_read               JSONB,                            -- [{"file_name":"r1.jpg","page":"","parts":["total amount (handwritten)"]}]; NULL = all read
    model                   VARCHAR(60),
    result                  JSONB,                            -- full answer (each invoice, notes)
    CONSTRAINT pk_dp_ai_checks PRIMARY KEY (check_id),
    CONSTRAINT ck_dp_ai_checks_as     CHECK (checked_as IN ('REQUESTER','APPROVER')),
    CONSTRAINT ck_dp_ai_checks_status CHECK (status IN ('match','different','unclear','no_invoice')),
    CONSTRAINT fk_dp_ai_checks_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_dp_ai_checks_request ON dp.ai_checks (request_id, checked_at);

-- step_permissions: what each step may change (v1.11, 05-Dec-26). One row = one role + one permission, on or off.
-- Now only Finance may change the GL account. Later an admin page turns rows on/off - no code change needed.
-- role 'REQUESTER' = the person filling the form; other roles = dp.steps.role ('Department approver', 'Finance' ...)
CREATE TABLE dp.step_permissions (
    permission  VARCHAR(30)   NOT NULL,                       -- edit_gl (later e.g. edit_amount, edit_payee ...)
    role        VARCHAR(50)   NOT NULL,
    is_allowed  BOOLEAN       NOT NULL DEFAULT FALSE,
    updated_by  VARCHAR(200),
    updated_at  TIMESTAMP     NOT NULL DEFAULT now(),
    CONSTRAINT pk_dp_step_permissions PRIMARY KEY (permission, role)
);
INSERT INTO dp.step_permissions (permission, role, is_allowed) VALUES
    ('edit_gl', 'REQUESTER', FALSE), ('edit_gl', 'Department approver', FALSE), ('edit_gl', 'Management', FALSE),
    ('edit_gl', 'Account check', FALSE), ('edit_gl', 'Branch account', FALSE), ('edit_gl', 'AR principal check', FALSE),
    ('edit_gl', 'Finance', TRUE), ('edit_gl', 'Cashier', FALSE),
    ('edit_gl', 'Branch in charge', FALSE), ('edit_gl', 'HO account', FALSE);
-- v1.23 export_all: these roles may export EVERY request (others export only their own / their steps' requests)
INSERT INTO dp.step_permissions (permission, role, is_allowed) VALUES
    ('export_all', 'REQUESTER', FALSE), ('export_all', 'Department approver', FALSE), ('export_all', 'Management', FALSE),
    ('export_all', 'Account check', TRUE), ('export_all', 'Branch account', FALSE), ('export_all', 'AR principal check', FALSE),
    ('export_all', 'Finance', TRUE), ('export_all', 'Cashier', TRUE),
    ('export_all', 'Branch in charge', FALSE), ('export_all', 'HO account', FALSE);
-- v1.29 edit_bank: the Cashier may pay to another of the payee's banks (our account at the chosen bank may be short)
INSERT INTO dp.step_permissions (permission, role, is_allowed) VALUES
    ('edit_bank', 'REQUESTER', FALSE), ('edit_bank', 'Department approver', FALSE), ('edit_bank', 'Management', FALSE),
    ('edit_bank', 'Account check', FALSE), ('edit_bank', 'Branch account', FALSE), ('edit_bank', 'AR principal check', FALSE),
    ('edit_bank', 'Finance', FALSE), ('edit_bank', 'Cashier', TRUE),
    ('edit_bank', 'Branch in charge', FALSE), ('edit_bank', 'HO account', FALSE);
    -- (v1.15: the Supplier route uses the same role names, so it needs no rows of its own)

-- supplier_gl: Supplier form - the GL account of each supplier, per business unit (v1.13, 05-Dec-26).
-- Starts EMPTY: Finance sends the real list. Without a row, a Supplier request cannot be submitted ("No GL for ...").
-- Example: INSERT INTO dp.supplier_gl (bu, supplier_name, gl_code, gl_name) VALUES ('PG', 'Arctic Sun Co., Ltd', '61200000004', 'Purchases');
CREATE TABLE dp.supplier_gl (
    bu             VARCHAR(3)     NOT NULL,                   -- PG | PDG (the form's Payment for)
    supplier_name  VARCHAR(200)   NOT NULL,                   -- exactly as on the form
    gl_code        VARCHAR(30)    NOT NULL,
    gl_name        VARCHAR(200),
    is_active      BOOLEAN        NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_dp_supplier_gl PRIMARY KEY (bu, supplier_name),
    CONSTRAINT ck_dp_supplier_gl_bu CHECK (bu IN ('PG','PDG'))
);

-- invoice_payments: every invoice a request pays, in full or in part (v1.8, 02-Dec-26).
-- One invoice can be paid over several requests: 20% + 30% + 50%. The requester sets Full / Part % per invoice.
-- Same invoice = same invoice_no_norm + same supplier. Over 100% is BLOCKED (v1.19, user 07-Dec-26): only the % left may be paid.
-- Example: (7, 'INV-500', 'INV-500', 'Shop A', 1000000, FALSE, 'MMK', 30, 300000, 2, 'inv500.pdf', 1)
CREATE TABLE IF NOT EXISTS dp.invoice_payments (
    payment_id       BIGINT         GENERATED ALWAYS AS IDENTITY,
    request_id       BIGINT         NOT NULL,
    invoice_no       VARCHAR(100)   NOT NULL,                 -- as written on the invoice
    invoice_no_norm  VARCHAR(100)   NOT NULL,                 -- upper case, no spaces, no "No." in front: finds the same invoice
    supplier_name    VARCHAR(200),
    invoice_total    NUMERIC(18,2)  NOT NULL,                 -- read by the AI, or typed by the requester
    total_typed      BOOLEAN        NOT NULL DEFAULT FALSE,   -- TRUE = the AI could not read the total, the requester typed it
    currency         VARCHAR(3)     NOT NULL DEFAULT 'MMK',
    pay_percent      NUMERIC(5,2)   NOT NULL DEFAULT 100,     -- 100 = Full; 20 / 30 / 50 ... = Part
    pay_amount       NUMERIC(18,2)  NOT NULL,                 -- invoice_total x pay_percent / 100
    line_no          INT,                                     -- the sub-expense line it pays (Supporting)
    file_name        VARCHAR(255),
    page             INT,
    CONSTRAINT pk_dp_invoice_payments PRIMARY KEY (payment_id),
    CONSTRAINT fk_dp_invoice_payments_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE,
    CONSTRAINT ck_dp_invoice_payments_pct      CHECK (pay_percent > 0 AND pay_percent <= 100),
    CONSTRAINT ck_dp_invoice_payments_amount   CHECK (pay_amount > 0 AND invoice_total > 0),
    CONSTRAINT ck_dp_invoice_payments_currency CHECK (currency IN ('MMK','USD','THB'))
);
CREATE INDEX IF NOT EXISTS ix_dp_invoice_payments_no ON dp.invoice_payments (invoice_no_norm);

-- how much of each invoice is paid or waiting. Draft, rejected and cancelled requests do not count.
-- Example row: INV-500 | Shop A | 1000000 | MMK | paid 20 | waiting 30 | total 50 | DPF-HO-41701 20%, DPF-HO-41750 30%
CREATE OR REPLACE VIEW dp.invoice_paid_so_far AS
SELECT p.invoice_no_norm, p.supplier_name, max(p.invoice_total) AS invoice_total, p.currency,
       COALESCE(sum(p.pay_percent) FILTER (WHERE r.status = 'PAID'), 0)        AS paid_percent,
       COALESCE(sum(p.pay_percent) FILTER (WHERE r.status = 'IN_APPROVAL'), 0) AS waiting_percent,
       sum(p.pay_percent)                                                      AS total_percent,
       string_agg(r.form_id || ' ' || p.pay_percent::REAL || '%', ', ' ORDER BY r.submitted_at) AS requests
FROM dp.invoice_payments p
JOIN dp.requests r ON r.request_id = p.request_id
WHERE r.status IN ('IN_APPROVAL', 'PAID')
GROUP BY p.invoice_no_norm, p.supplier_name, p.currency;

-- history: what happened, in order (Saved draft | Submitted | Approved | Rejected | Paid | Cancelled)
CREATE TABLE IF NOT EXISTS dp.history (
    history_id  BIGINT        GENERATED ALWAYS AS IDENTITY,
    request_id  BIGINT        NOT NULL,
    action      VARCHAR(30)   NOT NULL,
    by_name     VARCHAR(200),
    by_email    VARCHAR(254),
    at          TIMESTAMP     NOT NULL DEFAULT now(),
    comment     TEXT,
    CONSTRAINT pk_dp_history PRIMARY KEY (history_id),
    CONSTRAINT fk_dp_history_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_dp_history_request ON dp.history (request_id, at);


/* =====================================================================================
   4. FUNCTIONS
   ===================================================================================== */

-- tier_of(1200000, 'MMK') -> 'T2'
CREATE FUNCTION dp.tier_of(p_amount NUMERIC, p_currency VARCHAR)
RETURNS VARCHAR LANGUAGE sql STABLE AS $$
    SELECT t.tier
    FROM dp.amount_tiers t
    WHERE t.currency = p_currency AND (t.max_amount IS NULL OR p_amount <= t.max_amount)
    ORDER BY t.max_amount NULLS LAST
    LIMIT 1
$$;

-- route_preview: who approves, from the rules. Used by the form (preview) and by submit_request.
-- Returns no rows when there is no rule. A step with approver_name NULL = a person is missing (submit refuses it).
-- Example:
--   SELECT * FROM dp.route_preview('SUPPORTING', 'HO', 'PG', 'Admin Expense', 'Corporate Service', NULL, NULL, 1200000, 'MMK');
--   SELECT * FROM dp.route_preview('MARKETING', 'MDY', 'PG', 'Marketing', 'Market Development', 'P&G', 'Oral-B', 3000000, 'MMK', 'PG Budget');
CREATE OR REPLACE FUNCTION dp.route_preview(
    p_kind VARCHAR, p_branch_code VARCHAR, p_bu VARCHAR, p_expense_type VARCHAR, p_department VARCHAR,
    p_principal VARCHAR, p_brand VARCHAR, p_amount NUMERIC, p_currency VARCHAR, p_budget_source VARCHAR DEFAULT NULL)
RETURNS TABLE (step_no INT, role VARCHAR, approver_id INT, approver_name VARCHAR, approver_email VARCHAR,
               temp_approver_name VARCHAR, temp_approver_email VARCHAR)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
    v_tier    VARCHAR := dp.tier_of(p_amount, p_currency);
    v_office  VARCHAR := CASE WHEN p_branch_code = 'HO' THEN 'HO' ELSE 'BR' END;
    -- only Export Payment has department rules: Warehouse / Finance
    v_dept    VARCHAR := CASE WHEN p_department ILIKE '%warehouse%' THEN 'Warehouse'
                              WHEN p_department ~* '(finance|account)' THEN 'Finance' ELSE '' END;
    v_bic_type  BOOLEAN := p_expense_type IN ('Admin Expense', 'WH & Logistic Expense');
    v_first_role VARCHAR := 'Department approver';
    v_first_id   INT;
    v_ar_id      INT;
    s         dp.rule_supporting%ROWTYPE;
    m         dp.rule_marketing%ROWTYPE;
    b         dp.branches%ROWTYPE;
    c         dp.rule_charged_to%ROWTYPE;
BEGIN
    -- SUPPLIER: fixed people, the amount does not matter. Step 2 (Account check) by the supplier's Local / Import
    -- in dp.suppliers. For SUPPLIER pass the SUPPLIER NAME in p_principal (v1.15).
    IF p_kind = 'SUPPLIER' THEN
        RETURN QUERY
        SELECT rs.step_no, rs.role::VARCHAR, rs.approver_id,
               COALESCE(a.approver_name, rs.approver_name)::VARCHAR, COALESCE(a.approver_email, rs.approver_email)::VARCHAR,
               COALESCE(a.temp_approver_name, rs.temp_approver_name)::VARCHAR, COALESCE(a.temp_approver_email, rs.temp_approver_email)::VARCHAR
        FROM dp.rule_supplier rs
        LEFT JOIN dp.approvers a ON a.approver_id = rs.approver_id
        WHERE rs.supplier_type = 'ALL'
           OR rs.supplier_type = (SELECT su.supplier_type FROM dp.suppliers su WHERE su.supplier_name = p_principal AND su.is_active)
        ORDER BY rs.step_no;
        RETURN;
    END IF;

    IF v_tier IS NULL THEN RETURN; END IF;
    SELECT x.* INTO b FROM dp.branches x WHERE x.branch_code = p_branch_code AND x.is_active;

    IF p_kind = 'SUPPORTING' THEN
        SELECT r.* INTO s
        FROM dp.rule_supporting r
        WHERE r.office = v_office AND r.bu = p_bu AND r.expense_type = p_expense_type AND r.tier = v_tier
          AND r.department IN (v_dept, '')
        ORDER BY (r.department = '')                              -- the department rule first
        LIMIT 1;
        IF NOT FOUND THEN RETURN; END IF;

        v_first_id := s.dpt_approver_id;
        IF v_office = 'BR' AND v_bic_type THEN
            IF v_tier = 'T1' AND b.bic_approver_id IS NOT NULL THEN
                v_first_role := 'Branch in charge'; v_first_id := b.bic_approver_id;
            ELSIF b.is_mini AND v_tier = 'T2' AND b.mini_t2_approver_id IS NOT NULL THEN
                v_first_id := b.mini_t2_approver_id;
            ELSIF b.is_mini AND v_tier <> 'T2' AND b.mini_t3_approver_id IS NOT NULL THEN
                v_first_id := b.mini_t3_approver_id;
            END IF;
        END IF;

        RETURN QUERY
        SELECT (row_number() OVER (ORDER BY v.ord))::INT, v.role::VARCHAR, v.aid,
               COALESCE(a.approver_name, v.nm)::VARCHAR, COALESCE(a.approver_email, v.em)::VARCHAR,
               a.temp_approver_name::VARCHAR, COALESCE(a.temp_approver_email, v.te)::VARCHAR
        FROM (VALUES
            (1, v_first_role,          v_first_id,        NULL::VARCHAR, NULL::VARCHAR, NULL::VARCHAR, TRUE),
            (2, 'Management',          s.mgt_approver_id, NULL, NULL, NULL, s.mgt_approver_id IS NOT NULL),
            (3, 'Account check',       s.acc_check_id,    NULL, NULL, NULL, v_office = 'HO' AND s.acc_check_id IS NOT NULL),
            (4, 'Branch account',      NULL::INT,         b.branch_account_name, b.branch_account_email, NULL, v_office = 'BR'),
            (5, 'HO account',          b.ho_account_id,   NULL, NULL, NULL,
                v_office = 'BR' AND b.ho_account_id IS NOT NULL AND p_bu <> 'PDG' AND NOT (v_bic_type AND v_tier = 'T1')),
            (6, 'Finance',             s.fin_approver_id, NULL, NULL, NULL, TRUE),
            (7, 'Cashier',             NULL::INT,         b.cashier_name, b.cashier_email, b.cashier_email2, TRUE)
        ) AS v(ord, role, aid, nm, em, te, keep)
        LEFT JOIN dp.approvers a ON a.approver_id = v.aid
        WHERE v.keep
        ORDER BY v.ord;

    ELSIF p_kind = 'MARKETING' THEN
        SELECT r.* INTO m
        FROM dp.rule_marketing r
        WHERE r.bu = p_bu AND r.expense_type = p_expense_type AND r.principal = p_principal
          AND r.brand = p_brand AND r.tier = v_tier;
        IF NOT FOUND THEN RETURN; END IF;
        SELECT x.* INTO c FROM dp.rule_charged_to x WHERE x.budget_source = p_budget_source;
        IF NOT FOUND THEN RETURN; END IF;
        v_ar_id := CASE WHEN c.ar_from_rule THEN m.ar_check_id ELSE c.ar_check_id END;

        RETURN QUERY
        SELECT (row_number() OVER (ORDER BY v.ord))::INT, v.role::VARCHAR, v.aid,
               COALESCE(a.approver_name, v.nm)::VARCHAR, COALESCE(a.approver_email, v.em)::VARCHAR,
               a.temp_approver_name::VARCHAR, COALESCE(a.temp_approver_email, v.te)::VARCHAR
        FROM (VALUES
            (1, 'Branch in charge',    b.bic_approver_id, NULL::VARCHAR, NULL::VARCHAR, NULL::VARCHAR,
                v_office = 'BR' AND b.bic_approver_id IS NOT NULL),
            (2, 'Department approver', m.dpt_approver_id, NULL, NULL, NULL, m.dpt_approver_id IS NOT NULL),
            (3, 'Management',          m.mgt_approver_id, NULL, NULL, NULL, m.mgt_approver_id IS NOT NULL),
            (4, 'Branch account',      NULL::INT,         b.branch_account_name, b.branch_account_email, NULL, v_office = 'BR'),
            (5, 'HO account',          b.ho_account_id,   NULL, NULL, NULL, v_office = 'BR' AND b.ho_account_id IS NOT NULL),
            (6, 'Account check',       c.acc_check_id,    NULL, NULL, NULL, v_office = 'HO'),
            (7, 'AR principal check',  v_ar_id,           NULL, NULL, NULL, v_ar_id IS NOT NULL),
            (8, 'Finance',             m.fin_approver_id, NULL, NULL, NULL, m.fin_approver_id IS NOT NULL),
            (9, 'Cashier',             NULL::INT,         b.cashier_name, b.cashier_email, b.cashier_email2, TRUE)
        ) AS v(ord, role, aid, nm, em, te, keep)
        LEFT JOIN dp.approvers a ON a.approver_id = v.aid
        WHERE v.keep
        ORDER BY v.ord;
    END IF;
END;
$$;

-- next_form_id('SUPPORTING', 'MGW') -> 'DPF-MGW-50001'
CREATE FUNCTION dp.next_form_id(p_kind VARCHAR, p_branch_code VARCHAR)
RETURNS VARCHAR LANGUAGE sql VOLATILE AS $$
    SELECT CASE p_kind WHEN 'MARKETING' THEN 'DPFM' WHEN 'SUPPLIER' THEN 'DPS' ELSE 'DPF' END
           || '-' || p_branch_code || '-' || nextval('dp.form_no_seq')
$$;

-- submit_request: a DRAFT becomes a request - form number, approval chain (from the rules), history.
-- "Submit selected" = call it once per draft, each in its own transaction.
-- Example:  SELECT dp.submit_request(12, 'someone@pahtama.com');   -> 'DPF-HO-50001'
-- route_for_request: the approvers of one saved request (v1.9).
-- Marketing lines, like the Promotion form: every (principal, brand) of the lines brings its own approvers; they are
-- put in role order (all Department approvers, then Management, Account check, AR principal check, Finance) and
-- nobody is asked twice (a person who approves several brands = one step). Tier = the request total.
-- Every other request: dp.route_preview with the request's own values.
-- Example: lines P&G / Oral-B + Calbee / Calbee ->
--   1 Department approver (Oral-B) | 2 Account check (both, once) | 3 AR principal check (Oral-B) | 4 AR principal check (Calbee) | 5 Finance
CREATE OR REPLACE FUNCTION dp.route_for_request(p_request_id BIGINT)
RETURNS TABLE (step_no INT, role VARCHAR, approver_id INT, approver_name VARCHAR, approver_email VARCHAR,
               temp_approver_name VARCHAR, temp_approver_email VARCHAR)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
    r dp.requests%ROWTYPE;
BEGIN
    SELECT * INTO r FROM dp.requests q WHERE q.request_id = p_request_id;
    IF r.kind <> 'MARKETING' OR NOT EXISTS (SELECT 1 FROM dp.request_lines l WHERE l.request_id = p_request_id) THEN
        RETURN QUERY SELECT * FROM dp.route_preview(r.kind, r.branch_code, r.expense_for, r.expense_type, r.department,
                                                    CASE WHEN r.kind = 'SUPPLIER' THEN r.supplier_name ELSE r.principal END,   -- v1.15
                                                    r.brand, r.amount, r.currency, r.budget_source);
        RETURN;
    END IF;
    RETURN QUERY
    WITH pairs AS (
        SELECT l.principal, l.brand, min(l.line_no) AS first_line
        FROM dp.request_lines l WHERE l.request_id = p_request_id
        GROUP BY l.principal, l.brand),
    s AS (
        SELECT p.first_line, x.step_no AS sno, x.role AS srole, x.approver_id AS sid, x.approver_name AS sname,
               x.approver_email AS semail, x.temp_approver_name AS tname, x.temp_approver_email AS temail,
               CASE x.role WHEN 'Branch in charge' THEN 0 WHEN 'Department approver' THEN 1 WHEN 'Management' THEN 2
                           WHEN 'Branch account' THEN 3 WHEN 'HO account' THEN 4 WHEN 'Account check' THEN 5
                           WHEN 'AR principal check' THEN 6 WHEN 'Finance' THEN 7 ELSE 9 END AS rnk
        FROM pairs p
        CROSS JOIN LATERAL dp.route_preview(r.kind, r.branch_code, r.expense_for, r.expense_type, r.department,
                                            p.principal, p.brand, r.amount, r.currency, r.budget_source) x),
    one AS (   -- nobody is asked twice: each person keeps the first of their steps
        SELECT DISTINCT ON (COALESCE(s.semail, s.sname)) s.*
        FROM s
        ORDER BY COALESCE(s.semail, s.sname), s.rnk, s.first_line, s.sno)
    SELECT (row_number() OVER (ORDER BY one.rnk, one.first_line, one.sno))::INT, one.srole, one.sid, one.sname,
           one.semail, one.tname, one.temail
    FROM one
    ORDER BY one.rnk, one.first_line, one.sno;
END;
$$;

CREATE OR REPLACE FUNCTION dp.submit_request(p_request_id BIGINT, p_by_email VARCHAR)
RETURNS VARCHAR LANGUAGE plpgsql AS $$
DECLARE
    r          dp.requests%ROWTYPE;
    v_form     VARCHAR;
    v_missing  VARCHAR;
    v_lines    BOOLEAN;      -- Supporting and Marketing are entered as sub-expense lines (v1.7 / v1.9)
    v_no_rule  VARCHAR;      -- Marketing: principal / brand pairs of the lines that have no approval rule
BEGIN
    SELECT * INTO r FROM dp.requests WHERE request_id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request % not found', p_request_id; END IF;
    v_lines := r.kind IN ('SUPPORTING', 'MARKETING');
    IF r.status <> 'DRAFT' THEN RAISE EXCEPTION 'Request % is already submitted as %', p_request_id, r.form_id; END IF;

    -- v1.16: Bill to follows the business unit (Expense for, or Payment for on Supplier):
    --        PG = Pahtama Group, PDG = Premium Distribution
    UPDATE dp.requests
    SET bill_to = CASE COALESCE(expense_for, payment_for) WHEN 'PG' THEN 'Pahtama Group'
                                                          WHEN 'PDG' THEN 'Premium Distribution' END
    WHERE request_id = p_request_id AND COALESCE(expense_for, payment_for) IN ('PG', 'PDG');
    SELECT * INTO r FROM dp.requests WHERE request_id = p_request_id;
    IF r.kind = 'SUPPLIER' AND NOT EXISTS (SELECT 1 FROM dp.rule_supplier) THEN
        RAISE EXCEPTION 'The Supplier approvers are not set (table dp.rule_supplier is empty - run 02_dp_starting_data.sql)';
    END IF;

    -- same list as the form's checklist, in plain words
    v_missing := concat_ws(', ',
        CASE WHEN r.kind <> 'SUPPLIER' AND (r.expense_for IS NULL OR r.expense_type IS NULL) THEN 'Expense For / Expense type' END,
        CASE WHEN r.kind = 'SUPPLIER' AND r.payment_for IS NULL THEN 'Payment for' END,
        CASE WHEN r.bill_to IS NULL OR r.bill_to NOT IN ('Pahtama Group', 'Premium Distribution') THEN 'Bill to' END,
        CASE WHEN r.supplier_name IS NULL OR btrim(r.supplier_name) = '' THEN 'Supplier name' END,
        -- Marketing: principal + brand + branch are on each line (v1.9); "Charged to" stays on the request
        CASE WHEN r.kind = 'MARKETING' AND r.budget_source IS NULL THEN 'Charged to' END,
        -- Supplier: payment type + payee bank on the request itself (v1.14)
        CASE WHEN r.kind = 'SUPPLIER' AND r.payment_type IS NULL THEN 'Payment type' END,
        CASE WHEN r.kind = 'SUPPLIER' AND r.payment_type ~ '^(Bank Transfer|Cheque)'
                  AND (r.payee_name IS NULL OR r.payee_bank IS NULL OR r.payee_bank_account IS NULL)
             THEN 'Payee''s name, bank & account' END,
        -- v1.17 Payment type 'Pay' (mobile wallet): service + phone + payee name
        CASE WHEN r.kind = 'SUPPLIER' AND r.payment_type = 'Pay'
                  AND (r.pay_service IS NULL OR r.pay_phone IS NULL OR r.payee_name IS NULL OR btrim(r.payee_name) = '')
             THEN 'Pay service, phone & payee' END,
        -- Supporting / Marketing: no Description on the request, each line has its own (v1.10)
        CASE WHEN r.kind = 'SUPPLIER' AND (r.description IS NULL OR btrim(r.description) = '') THEN 'Description' END,
        CASE WHEN r.amount IS NULL OR r.amount_text IS NULL THEN 'Amount' END,
        -- Supporting + Marketing: the sub-expense lines (v1.7, Marketing v1.9)
        CASE WHEN v_lines AND NOT EXISTS (SELECT 1 FROM dp.request_lines l WHERE l.request_id = p_request_id)
             THEN 'Sub expense lines' END,
        CASE WHEN v_lines THEN (
            SELECT 'Sub expense line ' || string_agg(l.line_no::TEXT, ', ' ORDER BY l.line_no)
            FROM dp.request_lines l
            WHERE l.request_id = p_request_id
              AND (   l.supplier_name IS NULL OR btrim(l.supplier_name) = ''
                   OR l.payment_type IS NULL
                   OR l.description IS NULL OR btrim(l.description) = ''
                   OR l.amount IS NULL OR l.amount_text IS NULL
                   OR l.branch_code IS NULL                                                   -- every line (v1.9)
                   OR (r.kind = 'MARKETING' AND (l.principal IS NULL OR btrim(l.principal) = ''   -- Marketing only (v1.29)
                                              OR l.brand IS NULL OR btrim(l.brand) = ''))
                   OR (l.payment_type ~ '^(Bank Transfer|Cheque)' AND NOT (r.kind = 'MARKETING' AND r.office = 'BR')
                       AND (l.payee_name IS NULL OR l.payee_bank IS NULL OR l.payee_bank_account IS NULL))
                   OR (l.payment_type = 'Pay'                                  -- v1.17 mobile wallet
                       AND (l.pay_service IS NULL OR l.pay_phone IS NULL OR l.payee_name IS NULL OR btrim(l.payee_name) = ''))
                   OR ((l.sub_expense IS NULL OR l.gl_code IS NULL)
                       AND EXISTS (SELECT 1 FROM dp.sub_expense_types t WHERE t.bu = r.expense_for AND t.expense_type = r.expense_type AND t.is_active))))
        END,
        CASE WHEN v_lines AND (SELECT count(DISTINCT l.currency) FROM dp.request_lines l WHERE l.request_id = p_request_id) > 1
             THEN 'One currency for all lines' END,
        CASE WHEN v_lines AND EXISTS (SELECT 1 FROM dp.request_lines l WHERE l.request_id = p_request_id)
                  AND (r.amount IS DISTINCT FROM (SELECT sum(l.amount) FROM dp.request_lines l WHERE l.request_id = p_request_id)
                       OR r.currency IS DISTINCT FROM (SELECT min(l.currency) FROM dp.request_lines l WHERE l.request_id = p_request_id))
             THEN 'Amount = sum of the lines' END,
        -- v1.15 Supplier: Local or Import must be known (it decides the Account check)
        CASE WHEN r.kind = 'SUPPLIER' AND r.supplier_name IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM dp.suppliers su WHERE su.supplier_name = r.supplier_name AND su.is_active)
             THEN 'Local / Import of ' || r.supplier_name || ' (dp.suppliers)' END,
        -- v1.13 Supplier: the supplier needs a GL in dp.supplier_gl
        CASE WHEN r.kind = 'SUPPLIER' AND r.supplier_name IS NOT NULL AND r.payment_for IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM dp.supplier_gl g WHERE g.bu = r.payment_for AND g.supplier_name = r.supplier_name AND g.is_active)
             THEN 'GL account (no GL for ' || r.supplier_name || ' / ' || r.payment_for || ' in dp.supplier_gl)' END,
        -- v1.11: the requester may not change the GL unless dp.step_permissions allows edit_gl for REQUESTER
        CASE WHEN v_lines AND NOT dp.can_do('edit_gl', 'REQUESTER') THEN (
            SELECT 'GL account of line ' || string_agg(l.line_no::TEXT, ', ' ORDER BY l.line_no) || ' must be the sub expense''s own GL'
            FROM dp.request_lines l
            JOIN dp.sub_expense_types t ON t.bu = r.expense_for AND t.expense_type = r.expense_type AND t.sub_expense = l.sub_expense
            WHERE l.request_id = p_request_id AND l.gl_code IS DISTINCT FROM t.gl_code)
        END,
        CASE WHEN r.requester_position IS NULL OR r.department IS NULL THEN 'Requester details' END,
        CASE WHEN NOT EXISTS (SELECT 1 FROM dp.files f WHERE f.request_id = p_request_id) THEN 'At least one attachment' END,
        -- v1.21: no duplicate invoices - already paid in full in other requests, or twice in this request
        (SELECT 'Invoice ' || string_agg(DISTINCT p.invoice_no, ', ') || ' is already paid in full (duplicate)'
         FROM dp.invoice_payments p
         WHERE p.request_id = p_request_id
           AND (SELECT sum(o.pay_percent)
                FROM dp.invoice_payments o JOIN dp.requests q ON q.request_id = o.request_id
                WHERE o.request_id <> p_request_id AND q.status IN ('IN_APPROVAL', 'PAID')
                  AND o.invoice_no_norm = p.invoice_no_norm
                  AND o.supplier_name IS NOT DISTINCT FROM p.supplier_name) >= 100),
        (SELECT 'Invoice ' || string_agg(d.invoice_no, ', ') || ' is attached twice'
         FROM (SELECT min(p.invoice_no) AS invoice_no FROM dp.invoice_payments p WHERE p.request_id = p_request_id
               GROUP BY p.invoice_no_norm, p.supplier_name HAVING count(*) > 1) d),
        -- v1.19: an invoice paid in parts - this request may pay only what is left (paid 60% before -> 40% or less now).
        --        Other requests count while IN_APPROVAL or PAID (rejected, cancelled and drafts do not).
        (SELECT 'Only the % left of invoice ' || string_agg(DISTINCT p.invoice_no, ', ')
         FROM dp.invoice_payments p
         CROSS JOIN LATERAL (SELECT COALESCE(sum(o.pay_percent), 0) AS before
                             FROM dp.invoice_payments o JOIN dp.requests q ON q.request_id = o.request_id
                             WHERE o.request_id <> p_request_id AND q.status IN ('IN_APPROVAL', 'PAID')
                               AND o.invoice_no_norm = p.invoice_no_norm
                               AND o.supplier_name IS NOT DISTINCT FROM p.supplier_name) b
         WHERE p.request_id = p_request_id AND b.before < 100 AND p.pay_percent + b.before > 100),
        -- v1.21: a later payment of an invoice = the same details as the earlier payment(s)
        (SELECT 'Same details as the earlier payment of invoice '
                || string_agg(DISTINCT p.invoice_no || ' (' || q.form_id || ')', ', ')
         FROM dp.invoice_payments p
         JOIN dp.invoice_payments o ON o.invoice_no_norm = p.invoice_no_norm
                                   AND o.supplier_name IS NOT DISTINCT FROM p.supplier_name
                                   AND o.request_id <> p.request_id
         JOIN dp.requests q ON q.request_id = o.request_id AND q.status IN ('IN_APPROVAL', 'PAID')
         LEFT JOIN dp.request_lines pl ON pl.request_id = p.request_id AND pl.line_no = p.line_no
         LEFT JOIN dp.request_lines ol ON ol.request_id = o.request_id AND ol.line_no = o.line_no
         WHERE p.request_id = p_request_id
           AND (   q.kind <> r.kind OR q.currency <> r.currency
                OR q.expense_for IS DISTINCT FROM r.expense_for OR q.expense_type IS DISTINCT FROM r.expense_type
                OR q.payment_for IS DISTINCT FROM r.payment_for
                OR (r.kind = 'SUPPLIER' AND q.supplier_name IS DISTINCT FROM r.supplier_name)
                OR (ol.request_id IS NOT NULL AND pl.request_id IS NOT NULL AND (
                       ol.sub_expense IS DISTINCT FROM pl.sub_expense
                    OR (ol.principal IS NOT NULL AND ol.principal IS DISTINCT FROM pl.principal)
                    OR (ol.brand IS NOT NULL AND ol.brand IS DISTINCT FROM pl.brand)
                    OR (ol.branch_code IS NOT NULL AND ol.branch_code IS DISTINCT FROM pl.branch_code))))),
        -- v1.18: a voucher (invoice / receipt) is needed, unless EVERY payment of the request is "... (without receipt)"
        CASE WHEN NOT EXISTS (SELECT 1 FROM dp.files f WHERE f.request_id = p_request_id AND f.file_group = 'VOUCHER')
                  AND EXISTS (SELECT 1 FROM dp.files f WHERE f.request_id = p_request_id)
                  AND (CASE WHEN v_lines
                            THEN EXISTS (SELECT 1 FROM dp.request_lines l WHERE l.request_id = p_request_id
                                         AND COALESCE(l.payment_type, '') !~* 'without receipt')
                            ELSE COALESCE(r.payment_type, '') !~* 'without receipt' END)
             THEN 'Vouchers (invoices / receipts)' END);
    IF v_missing <> '' THEN RAISE EXCEPTION 'Not ready to submit. Missing: %', v_missing; END IF;

    -- Marketing: every principal / brand of the lines needs its own approval rule (v1.9)
    IF r.kind = 'MARKETING' THEN
        SELECT string_agg(pr.principal || ' / ' || pr.brand, ', ') INTO v_no_rule
        FROM (SELECT DISTINCT l.principal, l.brand FROM dp.request_lines l WHERE l.request_id = p_request_id) pr
        WHERE NOT EXISTS (SELECT 1 FROM dp.route_preview(r.kind, r.branch_code, r.expense_for, r.expense_type, r.department,
                                                         pr.principal, pr.brand, r.amount, r.currency, r.budget_source));
        IF v_no_rule IS NOT NULL THEN
            RAISE EXCEPTION 'No Marketing approval rule for % (%, tier %)', v_no_rule, r.expense_type, dp.tier_of(r.amount, r.currency);
        END IF;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM dp.route_for_request(p_request_id)) THEN
        RAISE EXCEPTION 'No approval rule for % / % / % (%), tier %', r.kind, r.expense_type,
            COALESCE(r.principal || ' / ' || r.brand, r.expense_for), r.office, dp.tier_of(r.amount, r.currency);
    END IF;
    SELECT string_agg(x.role, ', ') INTO v_no_rule FROM dp.route_for_request(p_request_id) x WHERE x.approver_name IS NULL;
    IF v_no_rule IS NOT NULL THEN
        RAISE EXCEPTION 'Approver not set for: % (branch %, see dp.branches)', v_no_rule, r.branch_code;
    END IF;

    -- v1.13 Supplier: the GL comes from the supplier (the requester's own value is kept only when REQUESTER may edit it)
    IF r.kind = 'SUPPLIER' AND (r.gl_code IS NULL OR NOT dp.can_do('edit_gl', 'REQUESTER')) THEN
        UPDATE dp.requests q SET gl_code = g.gl_code, gl_name = g.gl_name, gl_edited = FALSE
        FROM dp.supplier_gl g
        WHERE q.request_id = p_request_id AND g.bu = r.payment_for AND g.supplier_name = r.supplier_name;
    END IF;

    v_form := COALESCE(r.form_id, dp.next_form_id(r.kind, r.branch_code));   -- v1.27 an edited request keeps its number

    UPDATE dp.requests
    SET status = 'IN_APPROVAL', form_id = v_form, tier = dp.tier_of(r.amount, r.currency),
        current_step_no = 1, submitted_at = now(), updated_at = now()
    WHERE request_id = p_request_id;

    INSERT INTO dp.steps (request_id, step_no, role, approver_id, approver_name, approver_email,
                          temp_approver_name, temp_approver_email, status, assigned_at)
    SELECT p_request_id, x.step_no, x.role, x.approver_id, x.approver_name, x.approver_email,
           x.temp_approver_name, x.temp_approver_email,
           CASE WHEN x.step_no = 1 THEN 'PENDING' ELSE 'WAITING' END,
           CASE WHEN x.step_no = 1 THEN now() END
    FROM dp.route_for_request(p_request_id) x;

    INSERT INTO dp.history (request_id, action, by_name, by_email)
    VALUES (p_request_id, CASE WHEN r.form_id IS NULL THEN 'Submitted' ELSE 'Submitted again' END, r.requester_name, p_by_email);

    RETURN v_form;
END;
$$;


/* =====================================================================================
   STEP PERMISSIONS (v1.11) - changed in the database, no admin page (user, 05-Dec-26)
   ===================================================================================== */

-- can_do: is this switch on? Example: SELECT dp.can_do('edit_gl', 'Finance');  -> TRUE
-- A role with no row = not allowed.
CREATE OR REPLACE FUNCTION dp.can_do(p_permission VARCHAR, p_role VARCHAR)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT COALESCE((SELECT sp.is_allowed FROM dp.step_permissions sp
                     WHERE sp.permission = p_permission AND sp.role = p_role), FALSE);
$$;

-- acting_step: may this person do <permission> on this request NOW? Checks: the request is in approval, the person is
-- the approver (or temporary approver) of the step that is waiting, and dp.step_permissions allows that step's role.
-- Returns who acts, e.g. 'Aye Aye Aung (Finance)'; raises a clear error otherwise. Used by every "change" function.
CREATE OR REPLACE FUNCTION dp.acting_step(p_request_id BIGINT, p_permission VARCHAR, p_by_email VARCHAR)
RETURNS VARCHAR LANGUAGE plpgsql AS $$
DECLARE
    r  dp.requests%ROWTYPE;
    s  dp.steps%ROWTYPE;
BEGIN
    SELECT * INTO r FROM dp.requests WHERE request_id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request % not found', p_request_id; END IF;
    IF r.status <> 'IN_APPROVAL' THEN RAISE EXCEPTION 'Request % is % - it can only be changed while it is in approval', r.form_id, r.status; END IF;
    SELECT * INTO s FROM dp.steps WHERE request_id = p_request_id AND status = 'PENDING' ORDER BY step_no LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request % has no step waiting', r.form_id; END IF;
    -- the caller must be the step's approver or temporary approver (an empty email never matches)
    IF COALESCE(btrim(p_by_email), '') = ''
       OR NOT (lower(p_by_email) = lower(s.approver_email) OR lower(p_by_email) = lower(s.temp_approver_email)) IS TRUE THEN
        RAISE EXCEPTION 'Only the % (% or the temporary approver) can change it now', s.role, s.approver_name;
    END IF;
    IF NOT dp.can_do(p_permission, s.role) THEN
        RAISE EXCEPTION 'The % step may not do this (dp.step_permissions: % is off)', s.role, p_permission;
    END IF;
    RETURN CASE WHEN lower(p_by_email) = lower(COALESCE(s.temp_approver_email, '')) THEN s.temp_approver_name ELSE s.approver_name END
           || ' (' || s.role || ')';
END;
$$;

-- change_line_gl: Supporting / Marketing - the approver of the CURRENT step changes one line's GL account, only when
-- dp.step_permissions allows 'edit_gl' for that step's role (now: Finance). The old GL is kept in gl_default; history gets a row.
-- Example: SELECT dp.change_line_gl(7, 1, '61010000005', 'ayeayeaung@pahtama.com');
CREATE OR REPLACE FUNCTION dp.change_line_gl(p_request_id BIGINT, p_line_no INT, p_gl_code VARCHAR, p_by_email VARCHAR)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    l       dp.request_lines%ROWTYPE;
    v_by    VARCHAR;
BEGIN
    v_by := dp.acting_step(p_request_id, 'edit_gl', p_by_email);
    SELECT * INTO l FROM dp.request_lines WHERE request_id = p_request_id AND line_no = p_line_no FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request % has no line %', p_request_id, p_line_no; END IF;
    IF p_gl_code IS NULL OR btrim(p_gl_code) = '' THEN RAISE EXCEPTION 'GL account is empty'; END IF;
    IF btrim(p_gl_code) = l.gl_code THEN RETURN; END IF;   -- nothing changes

    UPDATE dp.request_lines
    SET gl_default   = COALESCE(gl_default, gl_code),          -- the GL before the first change
        gl_code      = btrim(p_gl_code),
        gl_name      = (SELECT t.gl_name FROM dp.sub_expense_types t WHERE t.gl_code = btrim(p_gl_code) LIMIT 1),
        gl_edited    = btrim(p_gl_code) IS DISTINCT FROM COALESCE(gl_default, gl_code),
        gl_edited_by = v_by,
        gl_edited_at = now()
    WHERE request_id = p_request_id AND line_no = p_line_no;

    INSERT INTO dp.history (request_id, action, by_name, by_email, comment)
    VALUES (p_request_id, 'GL changed', v_by, p_by_email,
            'Line ' || p_line_no || COALESCE(' ' || l.sub_expense, '') || ': ' || COALESCE(l.gl_code, '-') || ' -> ' || btrim(p_gl_code));
    UPDATE dp.requests SET updated_at = now() WHERE request_id = p_request_id;
END;
$$;

-- change_request_gl: Supplier form - same rule for the request's own GL account (it has no lines) (v1.13)
-- Example: SELECT dp.change_request_gl(9, '61200000005', '<finance approver email>');
CREATE OR REPLACE FUNCTION dp.change_request_gl(p_request_id BIGINT, p_gl_code VARCHAR, p_by_email VARCHAR)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    r     dp.requests%ROWTYPE;
    v_by  VARCHAR;
BEGIN
    v_by := dp.acting_step(p_request_id, 'edit_gl', p_by_email);
    SELECT * INTO r FROM dp.requests WHERE request_id = p_request_id;
    IF r.kind <> 'SUPPLIER' THEN RAISE EXCEPTION 'Request % has sub-expense lines: use dp.change_line_gl', r.form_id; END IF;
    IF p_gl_code IS NULL OR btrim(p_gl_code) = '' THEN RAISE EXCEPTION 'GL account is empty'; END IF;
    IF btrim(p_gl_code) = r.gl_code THEN RETURN; END IF;

    UPDATE dp.requests
    SET gl_default   = COALESCE(gl_default, gl_code),
        gl_code      = btrim(p_gl_code),
        gl_name      = COALESCE((SELECT g.gl_name FROM dp.supplier_gl g WHERE g.gl_code = btrim(p_gl_code) LIMIT 1),
                                (SELECT t.gl_name FROM dp.sub_expense_types t WHERE t.gl_code = btrim(p_gl_code) LIMIT 1)),
        gl_edited    = btrim(p_gl_code) IS DISTINCT FROM COALESCE(gl_default, gl_code),
        gl_edited_by = v_by,
        gl_edited_at = now(),
        updated_at   = now()
    WHERE request_id = p_request_id;
    INSERT INTO dp.history (request_id, action, by_name, by_email, comment)
    VALUES (p_request_id, 'GL changed', v_by, p_by_email, r.supplier_name || ': ' || COALESCE(r.gl_code, '-') || ' -> ' || btrim(p_gl_code));
END;
$$;

-- v1.29 change_line_bank / change_request_bank: the Cashier pays to another bank account of the payee.
-- The requester's payee_bank / payee_bank_account stay; the Cashier's choice goes to cashier_bank / cashier_bank_account.
-- Choosing the requester's own bank again clears the Cashier's choice. History gets a row.
-- Example: SELECT dp.change_line_bank(7, 1, 'KBZ Bank', 'KBZ Bank · Current A/C · 0001', 'nilar@pahtama.com');
CREATE OR REPLACE FUNCTION dp.change_line_bank(p_request_id BIGINT, p_line_no INT, p_bank VARCHAR, p_account VARCHAR, p_by_email VARCHAR)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    l      dp.request_lines%ROWTYPE;
    v_by   VARCHAR;
    v_back BOOLEAN;
BEGIN
    v_by := dp.acting_step(p_request_id, 'edit_bank', p_by_email);
    SELECT * INTO l FROM dp.request_lines WHERE request_id = p_request_id AND line_no = p_line_no FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request % has no line %', p_request_id, p_line_no; END IF;
    IF l.payment_type IS NULL OR l.payment_type !~ '^(Bank Transfer|Cheque)' THEN
        RAISE EXCEPTION 'Line % is not paid by bank', p_line_no;
    END IF;
    IF btrim(COALESCE(p_bank, '')) = '' OR btrim(COALESCE(p_account, '')) = '' THEN RAISE EXCEPTION 'Bank and bank account are required'; END IF;
    v_back := btrim(p_bank) = l.payee_bank AND btrim(p_account) = l.payee_bank_account;

    UPDATE dp.request_lines
    SET cashier_bank         = CASE WHEN v_back THEN NULL ELSE btrim(p_bank) END,
        cashier_bank_account = CASE WHEN v_back THEN NULL ELSE btrim(p_account) END,
        bank_changed_by      = CASE WHEN v_back THEN NULL ELSE v_by END,
        bank_changed_at      = CASE WHEN v_back THEN NULL ELSE now() END
    WHERE request_id = p_request_id AND line_no = p_line_no;

    INSERT INTO dp.history (request_id, action, by_name, by_email, comment)
    VALUES (p_request_id, 'Bank changed', v_by, p_by_email,
            'Line ' || p_line_no || ': ' || COALESCE(l.cashier_bank_account, l.payee_bank_account, '-') || ' -> ' || btrim(p_account));
    UPDATE dp.requests SET updated_at = now() WHERE request_id = p_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION dp.change_request_bank(p_request_id BIGINT, p_bank VARCHAR, p_account VARCHAR, p_by_email VARCHAR)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    r      dp.requests%ROWTYPE;
    v_by   VARCHAR;
    v_back BOOLEAN;
BEGIN
    v_by := dp.acting_step(p_request_id, 'edit_bank', p_by_email);
    SELECT * INTO r FROM dp.requests WHERE request_id = p_request_id;
    IF r.kind <> 'SUPPLIER' THEN RAISE EXCEPTION 'Request % has sub-expense lines: use dp.change_line_bank', r.form_id; END IF;
    IF r.payment_type IS NULL OR r.payment_type !~ '^(Bank Transfer|Cheque)' THEN RAISE EXCEPTION '% is not paid by bank', r.form_id; END IF;
    IF btrim(COALESCE(p_bank, '')) = '' OR btrim(COALESCE(p_account, '')) = '' THEN RAISE EXCEPTION 'Bank and bank account are required'; END IF;
    v_back := btrim(p_bank) = r.payee_bank AND btrim(p_account) = r.payee_bank_account;

    UPDATE dp.requests
    SET cashier_bank         = CASE WHEN v_back THEN NULL ELSE btrim(p_bank) END,
        cashier_bank_account = CASE WHEN v_back THEN NULL ELSE btrim(p_account) END,
        bank_changed_by      = CASE WHEN v_back THEN NULL ELSE v_by END,
        bank_changed_at      = CASE WHEN v_back THEN NULL ELSE now() END,
        updated_at           = now()
    WHERE request_id = p_request_id;
    INSERT INTO dp.history (request_id, action, by_name, by_email, comment)
    VALUES (p_request_id, 'Bank changed', v_by, p_by_email,
            COALESCE(r.cashier_bank_account, r.payee_bank_account, '-') || ' -> ' || btrim(p_account));
END;
$$;

-- v1.20 cancel_request: the requester cancels their OWN request while it is in approval and NOBODY has acted on it
-- yet (v1.21, user 08-Dec-26: no step approved; was "not yet with the Cashier").
-- Kept (not deleted): status CANCELLED + who / when / why, waiting steps CANCELLED, a history row.
-- Its invoices stop counting in dp.invoice_paid_so_far / the 100% check (only IN_APPROVAL and PAID count).
-- Example:  SELECT dp.cancel_request(7, 'ayechan@pahtama.com', 'Wrong expense type, will submit again');  -> 'DPF-HO-41702'
CREATE OR REPLACE FUNCTION dp.cancel_request(p_request_id BIGINT, p_by_email VARCHAR, p_reason TEXT)
RETURNS VARCHAR LANGUAGE plpgsql AS $$
DECLARE
    r        dp.requests%ROWTYPE;
    v_role   VARCHAR;     -- the first approver who already acted
BEGIN
    SELECT * INTO r FROM dp.requests WHERE request_id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request % not found', p_request_id; END IF;
    IF lower(btrim(COALESCE(p_by_email, ''))) <> lower(r.requester_email) THEN
        RAISE EXCEPTION 'Only the requester can cancel %', r.form_id;
    END IF;
    IF btrim(COALESCE(p_reason, '')) = '' THEN RAISE EXCEPTION 'A reason is required to cancel %', r.form_id; END IF;
    IF r.status <> 'IN_APPROVAL' THEN
        RAISE EXCEPTION '% cannot be cancelled: it is %', COALESCE(r.form_id, p_request_id::TEXT), lower(r.status);
    END IF;
    SELECT s.approver_name INTO v_role FROM dp.steps s
    WHERE s.request_id = p_request_id AND (s.status = 'APPROVED' OR s.acted_at IS NOT NULL)
    ORDER BY s.step_no LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION '% cannot be cancelled: % has already approved it. Please ask your approver.', r.form_id, v_role;
    END IF;

    UPDATE dp.steps SET status = 'CANCELLED'
    WHERE request_id = p_request_id AND status IN ('PENDING', 'WAITING');
    UPDATE dp.requests
    SET status = 'CANCELLED', current_step_no = NULL, finished_at = now(), updated_at = now(),
        cancelled_at = now(), cancelled_by_name = r.requester_name, cancelled_by_email = r.requester_email,
        cancel_reason = btrim(p_reason)
    WHERE request_id = p_request_id;
    INSERT INTO dp.history (request_id, action, by_name, by_email, comment)
    VALUES (p_request_id, 'Cancelled', r.requester_name || ' (requester)', r.requester_email, btrim(p_reason));
    RETURN r.form_id;
END;
$$;

-- v1.27 reopen_request: the requester edits their OWN request (same rule as cancel: in approval, nobody acted yet).
-- Back to DRAFT with its form number and no steps; the app saves the changes, then dp.submit_request sends it again
-- with the SAME form number. Run both in one transaction.
CREATE OR REPLACE FUNCTION dp.reopen_request(p_request_id BIGINT, p_by_email VARCHAR, p_changes TEXT DEFAULT NULL)
RETURNS VARCHAR LANGUAGE plpgsql AS $$
DECLARE
    r        dp.requests%ROWTYPE;
    v_role   VARCHAR;
BEGIN
    SELECT * INTO r FROM dp.requests WHERE request_id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request % not found', p_request_id; END IF;
    IF lower(btrim(COALESCE(p_by_email, ''))) <> lower(r.requester_email) THEN
        RAISE EXCEPTION 'Only the requester can edit %', r.form_id;
    END IF;
    IF r.status <> 'IN_APPROVAL' THEN
        RAISE EXCEPTION '% cannot be edited: it is %', COALESCE(r.form_id, p_request_id::TEXT), lower(r.status);
    END IF;
    SELECT s.approver_name INTO v_role FROM dp.steps s
    WHERE s.request_id = p_request_id AND (s.status = 'APPROVED' OR s.acted_at IS NOT NULL)
    ORDER BY s.step_no LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION '% cannot be edited: % has already approved it. Please ask your approver.', r.form_id, v_role;
    END IF;

    DELETE FROM dp.steps WHERE request_id = p_request_id;
    UPDATE dp.requests SET status = 'DRAFT', current_step_no = NULL, tier = NULL, updated_at = now()
    WHERE request_id = p_request_id;
    INSERT INTO dp.history (request_id, action, by_name, by_email, comment)
    VALUES (p_request_id, 'Edited', r.requester_name || ' (requester)', r.requester_email, NULLIF(btrim(COALESCE(p_changes, '')), ''));
    RETURN r.form_id;
END;
$$;


/* =====================================================================================
   EXPORT (v1.23) - "Export to Excel" on the list pages (user, 08-Dec-26)
   Sheet "Requests"  = dp.export_requests(...)  one row per sub-expense line (Supplier: one row per request)
   Sheet "Approvals" = dp.export_steps(...)     one row per approval step
   Drafts are never exported.
   ===================================================================================== */

-- one row per line; Supplier requests (no lines) give one row from the request itself
CREATE OR REPLACE VIEW dp.v_request_export AS
SELECT r.request_id,
       r.form_id, r.submitted_at, r.status, r.kind, r.branch_code, r.branch_name,
       r.requester_name, r.requester_email, r.requester_position, r.department,
       COALESCE(r.expense_for, r.payment_for)                    AS expense_or_payment_for,
       r.expense_type, r.bill_to, r.budget_source,
       COALESCE(l.line_no, 1)                                    AS line_no,
       COALESCE(l.principal, r.principal)                        AS principal,
       COALESCE(l.brand, r.brand)                                AS brand,
       COALESCE(l.branch_code, r.branch_code)                    AS line_branch_code,
       COALESCE(l.sub_expense, r.sub_expense)                    AS sub_expense,
       CASE WHEN l.request_id IS NULL THEN r.gl_code ELSE l.gl_code END            AS gl_code,
       CASE WHEN l.request_id IS NULL THEN r.gl_edited_by ELSE l.gl_edited_by END  AS gl_changed_by,
       COALESCE(l.supplier_name, r.supplier_name)                AS supplier_name,
       COALESCE(l.payment_type, r.payment_type)                  AS payment_type,
       COALESCE(l.payee_name, r.payee_name)                      AS payee_name,
       COALESCE(l.payee_bank, r.payee_bank)                      AS payee_bank,
       COALESCE(l.payee_bank_account, r.payee_bank_account)      AS payee_bank_account,
       COALESCE(l.pay_service, r.pay_service)                    AS pay_service,
       COALESCE(l.pay_phone, r.pay_phone)                        AS pay_phone,
       COALESCE(l.description, r.description)                    AS description,
       COALESCE(l.currency, r.currency)                          AS currency,
       COALESCE(l.amount, r.amount)                              AS amount,
       r.amount                                                  AS request_total,
       (SELECT s.role || ' (' || s.approver_name || ')' FROM dp.steps s
         WHERE s.request_id = r.request_id AND s.status = 'PENDING')                  AS waiting_at,
       (SELECT max(s.acted_at) FROM dp.steps s
         WHERE s.request_id = r.request_id AND s.role = 'Finance' AND s.status = 'APPROVED') AS finance_approved_at,
       CASE WHEN r.status = 'PAID' THEN r.finished_at END        AS paid_at,
       CASE WHEN r.status = 'CANCELLED' THEN r.cancel_reason
            ELSE (SELECT s.remarks FROM dp.steps s WHERE s.request_id = r.request_id AND s.status = 'REJECTED' LIMIT 1)
       END                                                       AS reject_or_cancel_reason,
       c.form_id                                                 AS copied_from,
       CASE WHEN l.request_id IS NULL THEN r.cashier_bank ELSE l.cashier_bank END                 AS cashier_bank,       -- v1.29
       CASE WHEN l.request_id IS NULL THEN r.cashier_bank_account ELSE l.cashier_bank_account END AS cashier_bank_account,
       CASE WHEN l.request_id IS NULL THEN r.bank_changed_by ELSE l.bank_changed_by END           AS bank_changed_by
  FROM dp.requests r
  LEFT JOIN dp.request_lines l ON l.request_id = r.request_id
  LEFT JOIN dp.requests c      ON c.request_id = r.copied_from
 WHERE r.status <> 'DRAFT';

CREATE OR REPLACE VIEW dp.v_request_export_steps AS
SELECT s.request_id, r.form_id, s.step_no, s.role, s.approver_name, s.temp_approver_name, s.status,
       s.assigned_at, s.acted_at, s.acted_by_email, s.remarks
  FROM dp.steps s
  JOIN dp.requests r ON r.request_id = s.request_id
 WHERE r.status <> 'DRAFT';

-- export_scope: what may this person export?  'ALL' | 'MY_STEPS' | 'OWN'
-- ALL = they are (or were) the approver / temporary approver of a step whose role has 'export_all' on.
-- Example: SELECT dp.export_scope('ronaldlee@pahtama.com');  -> 'ALL'
CREATE OR REPLACE FUNCTION dp.export_scope(p_email VARCHAR)
RETURNS VARCHAR LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN EXISTS (SELECT 1 FROM dp.steps s
                      WHERE (lower(s.approver_email) = lower(p_email) OR lower(s.temp_approver_email) = lower(p_email))
                        AND dp.can_do('export_all', s.role)) THEN 'ALL'
        WHEN EXISTS (SELECT 1 FROM dp.steps s
                      WHERE lower(s.approver_email) = lower(p_email) OR lower(s.temp_approver_email) = lower(p_email)) THEN 'MY_STEPS'
        ELSE 'OWN' END;
$$;

-- export_request_ids: the requests this person may export, after the filters (NULL filter = all)
CREATE OR REPLACE FUNCTION dp.export_request_ids(p_email VARCHAR, p_from DATE, p_to DATE, p_status VARCHAR,
                                                 p_kind VARCHAR, p_branch_code VARCHAR, p_expense_type VARCHAR)
RETURNS SETOF BIGINT LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_scope VARCHAR;
BEGIN
    IF COALESCE(btrim(p_email), '') = '' THEN RAISE EXCEPTION 'Who is exporting? The email is empty'; END IF;
    v_scope := dp.export_scope(p_email);
    RETURN QUERY
    SELECT r.request_id FROM dp.requests r
     WHERE r.status <> 'DRAFT'
       AND (v_scope = 'ALL'
            OR lower(r.requester_email) = lower(p_email)
            OR EXISTS (SELECT 1 FROM dp.steps s
                        WHERE s.request_id = r.request_id AND s.status NOT IN ('WAITING', 'CANCELLED')
                          AND (lower(s.approver_email) = lower(p_email) OR lower(s.temp_approver_email) = lower(p_email))))
       AND (p_from IS NULL OR r.submitted_at >= p_from)
       AND (p_to IS NULL OR r.submitted_at < p_to + 1)
       AND (p_status IS NULL OR r.status = p_status)
       AND (p_kind IS NULL OR r.kind = p_kind)
       AND (p_branch_code IS NULL OR r.branch_code = p_branch_code)
       AND (p_expense_type IS NULL OR r.expense_type = p_expense_type);
END;
$$;

-- Sheet "Requests". Example (Finance, November, paid only):
--   SELECT * FROM dp.export_requests('ronaldlee@pahtama.com', '2026-11-01', '2026-11-30', 'PAID');
CREATE OR REPLACE FUNCTION dp.export_requests(p_email VARCHAR, p_from DATE DEFAULT NULL, p_to DATE DEFAULT NULL,
    p_status VARCHAR DEFAULT NULL, p_kind VARCHAR DEFAULT NULL, p_branch_code VARCHAR DEFAULT NULL, p_expense_type VARCHAR DEFAULT NULL)
RETURNS SETOF dp.v_request_export LANGUAGE sql STABLE AS $$
    SELECT v.* FROM dp.v_request_export v
     WHERE v.request_id IN (SELECT dp.export_request_ids(p_email, p_from, p_to, p_status, p_kind, p_branch_code, p_expense_type))
     ORDER BY v.submitted_at, v.form_id, v.line_no;
$$;

-- Sheet "Approvals": every step of the same requests
CREATE OR REPLACE FUNCTION dp.export_steps(p_email VARCHAR, p_from DATE DEFAULT NULL, p_to DATE DEFAULT NULL,
    p_status VARCHAR DEFAULT NULL, p_kind VARCHAR DEFAULT NULL, p_branch_code VARCHAR DEFAULT NULL, p_expense_type VARCHAR DEFAULT NULL)
RETURNS SETOF dp.v_request_export_steps LANGUAGE sql STABLE AS $$
    SELECT v.* FROM dp.v_request_export_steps v
     WHERE v.request_id IN (SELECT dp.export_request_ids(p_email, p_from, p_to, p_status, p_kind, p_branch_code, p_expense_type))
     ORDER BY v.form_id, v.step_no;
$$;

COMMIT;

/* ---------- Turning a switch on / off (run by hand; no admin page) ----------
   See the switches:
     SELECT permission, role, is_allowed, updated_by, updated_at FROM dp.step_permissions ORDER BY permission, role;
   Let Account check change the GL too:
     UPDATE dp.step_permissions SET is_allowed = TRUE, updated_by = '<your name>', updated_at = now()
     WHERE permission = 'edit_gl' AND role = 'Account check';
   Stop it again:
     UPDATE dp.step_permissions SET is_allowed = FALSE, updated_by = '<your name>', updated_at = now()
     WHERE permission = 'edit_gl' AND role = 'Account check';
   A new step name (e.g. 'BU Head') that has no row = not allowed until a row is added:
     INSERT INTO dp.step_permissions (permission, role, is_allowed, updated_by) VALUES ('edit_gl', 'BU Head', TRUE, '<your name>');
   The role text must be exactly as in dp.steps.role ('Department approver', 'Account check', 'Finance' ...).
   Export (v1.23): let Management export every request too:
     UPDATE dp.step_permissions SET is_allowed = TRUE, updated_by = '<your name>', updated_at = now()
     WHERE permission = 'export_all' AND role = 'Management'; */
