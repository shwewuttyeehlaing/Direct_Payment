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

   HOW TO RUN - in database processapproval (pgAdmin / DBeaver / psql), in this order:
     1. 01_dp_schema.sql          tables + functions (this file)
     2. 02_dp_starting_data.sql   dropdown lists, amount tiers, approvers, approval rules (from the SharePoint CSVs)
     3. 03_dp_check_routes.sql    checks every rule row - the last result must say mismatches = 0
   Each file runs in one transaction: if any statement fails, nothing is created.

   3 groups of tables
     RULES     approvers, amount_tiers, rule_supporting, rule_branch_account, rule_marketing, rule_supplier
     LISTS     lists, expense_types, sub_expense_types (-> GL account), payee_banks
     REQUESTS  requests (drafts too), steps, files, ai_checks, history

   Who approves (same as the demo, checked against all CSV rows)
     Supporting: Expense For (PG/PDG) + expense type + amount tier (+ department for Export Payment)
                 HO: Department -> Management? -> Account check? -> Finance
                 BR: Department -> Management? -> Branch account (by branch) -> Finance
     Marketing:  Expense For + expense type + principal + brand + amount tier (DOA)
                 Department? -> Management? -> Account check? -> AR principal check? -> Finance?
     Supplier:   FIXED - the same 5 people in dp.rule_supplier for any amount (Head Office only)
   NOT in the rule files yet (so not here): Cashier step, BIC / HO Account steps.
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

-- rule_branch_account: SPEXP-BR-AccApprovers - the branch account person for a branch request.
-- Example: ('TGU', 'Taungoo', 'PG', 'Admin Expense', 'Ni Ni Win', 'accountpayable@...')
CREATE TABLE dp.rule_branch_account (
    branch_code    VARCHAR(10)   NOT NULL,                    -- same codes as dp.requests.branch_code
    branch_name    VARCHAR(100)  NOT NULL,
    bu             VARCHAR(3)    NOT NULL,
    expense_type   VARCHAR(100)  NOT NULL,
    account_name   VARCHAR(200)  NOT NULL,
    account_email  VARCHAR(254),
    CONSTRAINT pk_dp_rule_branch_account PRIMARY KEY (branch_code, bu, expense_type)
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

-- rule_supplier: the Supplier DOA is FIXED (user, 01-Dec-26) - the same 5 people, in this order, for every amount.
-- Use approver_id when the person is in dp.approvers (then their temporary approver works too);
-- otherwise leave it NULL and fill approver_name + approver_email.
-- Starts EMPTY on purpose (no made-up people in the real database). Fill it like this, with the real 5 people:
--   INSERT INTO dp.rule_supplier (step_no, role, approver_id, approver_name, approver_email) VALUES
--     (1, 'Department Head', NULL, '<name>', '<email>'),
--     (2, 'Management',      NULL, '<name>', '<email>'),
--     (3, 'Management 2',    NULL, '<name>', '<email>'),
--     (4, 'Account',         NULL, '<name>', '<email>'),
--     (5, 'Finance',         NULL, '<name>', '<email>');
CREATE TABLE dp.rule_supplier (
    step_no         INT           NOT NULL,                   -- 1 ... 5
    role            VARCHAR(50)   NOT NULL,
    approver_id     INT,                                      -- -> dp.approvers (optional)
    approver_name   VARCHAR(200),                             -- used when approver_id is NULL
    approver_email  VARCHAR(254),
    CONSTRAINT pk_dp_rule_supplier PRIMARY KEY (step_no),
    CONSTRAINT ck_dp_rule_supplier_step   CHECK (step_no BETWEEN 1 AND 5),
    CONSTRAINT ck_dp_rule_supplier_person CHECK (approver_id IS NOT NULL OR (approver_name IS NOT NULL AND approver_email IS NOT NULL)),
    CONSTRAINT fk_dp_rule_supplier_approver FOREIGN KEY (approver_id) REFERENCES dp.approvers (approver_id)
);


/* =====================================================================================
   2. LISTS  (dropdowns)
   ===================================================================================== */

-- lists: small dropdowns.  Example: ('payment_type', 'Cheque', 'Cheque', 5)
CREATE TABLE dp.lists (
    list_name   VARCHAR(30)   NOT NULL,                       -- expense_for | payment_type | currency | budget_source
    value       VARCHAR(200)  NOT NULL,
    label       VARCHAR(200)  NOT NULL,
    sort_order  INT           NOT NULL DEFAULT 0,
    is_active   BOOLEAN       NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_dp_lists PRIMARY KEY (list_name, value),
    CONSTRAINT ck_dp_lists_name CHECK (list_name IN ('expense_for','payment_type','currency','budget_source'))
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
CREATE SEQUENCE dp.form_no_seq START 50001;

-- requests: one row = one request. A draft is a row with status DRAFT and no form_id yet;
-- "Submit selected" calls dp.submit_request() for each draft.
CREATE TABLE dp.requests (
    request_id          BIGINT         GENERATED ALWAYS AS IDENTITY,
    form_id             VARCHAR(30),                          -- DPF-MGW-50001; NULL while DRAFT
    status              VARCHAR(12)    NOT NULL DEFAULT 'DRAFT',  -- DRAFT | IN_APPROVAL | REJECTED | PAID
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
    gl_edited           BOOLEAN       NOT NULL DEFAULT FALSE, -- TRUE = the requester typed a different GL account (Edit button)
    -- what (Supplier)
    payment_for         VARCHAR(3),                           -- PG | PDG
    supplier_name       TEXT,                                 -- every form type: shop(s) / company(ies) on the invoices, 'Shop A; Shop B' (AI compares)
    bill_to             VARCHAR(100),                         -- Pahtama Group Distribution | Premium Distribution (every invoice must be made out to it)
    -- Marketing only
    principal           VARCHAR(110),
    brand               VARCHAR(210),
    budget_source       VARCHAR(50),                          -- Principal Claims | PG Budget | PDG Budget | PDG Principal Claims
    description         TEXT,

    -- money
    currency            VARCHAR(3)     NOT NULL DEFAULT 'MMK',
    amount              NUMERIC(18,2),
    amount_text         VARCHAR(500),                         -- 'one million two hundred thousand kyats'
    tier                VARCHAR(2),                           -- set at submit

    -- how to pay (not Supplier)
    payment_type        VARCHAR(50),                          -- -> dp.lists 'payment_type'
    payee_name          VARCHAR(200),                         -- Bank Transfer / Cheque
    payee_bank          VARCHAR(100),
    payee_bank_account  VARCHAR(200),

    -- who asked
    requester_email     VARCHAR(254)   NOT NULL,
    requester_name      VARCHAR(200)   NOT NULL,
    requester_position  VARCHAR(100),
    department          VARCHAR(100),                         -- from DWBI
    cc_emails           VARCHAR(1000),                        -- separated by ;

    -- where it is now
    current_step_no     INT,                                  -- NULL when finished / draft

    created_at          TIMESTAMP      NOT NULL DEFAULT now(),
    updated_at          TIMESTAMP      NOT NULL DEFAULT now(),
    submitted_at        TIMESTAMP,
    finished_at         TIMESTAMP,                            -- paid or rejected

    CONSTRAINT pk_dp_requests PRIMARY KEY (request_id),
    CONSTRAINT uq_dp_requests_form_id UNIQUE (form_id),
    CONSTRAINT ck_dp_requests_status   CHECK (status IN ('DRAFT','IN_APPROVAL','REJECTED','PAID')),
    CONSTRAINT ck_dp_requests_kind     CHECK (kind IN ('SUPPORTING','MARKETING','SUPPLIER')),
    CONSTRAINT ck_dp_requests_office   CHECK (office IN ('HO','BR') AND (office = 'HO') = (branch_code = 'HO')),
    CONSTRAINT ck_dp_requests_supplier_ho CHECK (kind <> 'SUPPLIER' OR office = 'HO'),   -- Supplier = Head Office only
    CONSTRAINT ck_dp_requests_currency CHECK (currency IN ('MMK','USD','THB')),
    CONSTRAINT ck_dp_requests_amount   CHECK (amount IS NULL OR amount > 0),
    -- a draft may be half filled; once submitted every required box must be there
    CONSTRAINT ck_dp_requests_submitted CHECK (status = 'DRAFT' OR (
        form_id IS NOT NULL AND description IS NOT NULL AND amount IS NOT NULL AND amount_text IS NOT NULL
        AND requester_position IS NOT NULL AND department IS NOT NULL AND submitted_at IS NOT NULL)),
    CONSTRAINT ck_dp_requests_supplier CHECK (status = 'DRAFT' OR kind <> 'SUPPLIER'
        OR (payment_for IS NOT NULL AND supplier_name IS NOT NULL)),
    CONSTRAINT ck_dp_requests_expense CHECK (status = 'DRAFT' OR kind = 'SUPPLIER'
        OR (expense_for IS NOT NULL AND expense_type IS NOT NULL AND payment_type IS NOT NULL)),
    CONSTRAINT ck_dp_requests_marketing CHECK (status = 'DRAFT' OR kind <> 'MARKETING'
        OR (principal IS NOT NULL AND brand IS NOT NULL AND budget_source IS NOT NULL)),
    -- Payee's bank + account: Bank Transfer / Cheque, except Supplier and branch Marketing (like the live forms)
    CONSTRAINT ck_dp_requests_payee_bank CHECK (status = 'DRAFT' OR kind = 'SUPPLIER' OR (kind = 'MARKETING' AND office = 'BR')
        OR payment_type !~ '^(Bank Transfer|Cheque)' OR (payee_bank IS NOT NULL AND payee_bank_account IS NOT NULL))
);
CREATE INDEX ix_dp_requests_requester ON dp.requests (requester_email, status);
CREATE INDEX ix_dp_requests_status    ON dp.requests (status, kind);

-- steps: the approval chain of one request (copied from the rules at submit, so later rule changes do not move it)
-- Example: (7, 1, 'Department approver', 38, 'Aye Thitsar', ..., 'Lin Lin Soe', ..., 'PENDING')
CREATE TABLE dp.steps (
    request_id           BIGINT        NOT NULL,
    step_no              INT           NOT NULL,              -- 1, 2, 3 ...
    role                 VARCHAR(60)   NOT NULL,              -- Department approver | Management | Account check | Branch account | AR principal check | Finance
    approver_id          INT,                                 -- -> dp.approvers (NULL for Branch account)
    approver_name        VARCHAR(200)  NOT NULL,
    approver_email       VARCHAR(254),
    temp_approver_name   VARCHAR(200),
    temp_approver_email  VARCHAR(254),
    status               VARCHAR(10)   NOT NULL DEFAULT 'WAITING',   -- WAITING | PENDING | APPROVED | REJECTED
    assigned_at          TIMESTAMP,
    acted_at             TIMESTAMP,
    acted_by_email       VARCHAR(254),                        -- the approver or the temporary approver
    remarks              TEXT,
    CONSTRAINT pk_dp_steps PRIMARY KEY (request_id, step_no),
    CONSTRAINT ck_dp_steps_status CHECK (status IN ('WAITING','PENDING','APPROVED','REJECTED')),
    CONSTRAINT fk_dp_steps_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ux_dp_steps_one_pending ON dp.steps (request_id) WHERE status = 'PENDING';   -- one step waits at a time
CREATE INDEX ix_dp_steps_inbox      ON dp.steps (approver_email, status);
CREATE INDEX ix_dp_steps_inbox_temp ON dp.steps (temp_approver_email, status);

-- files: one row per attachment (no zip). Drafts keep their files here too.
CREATE TABLE dp.files (
    file_id        BIGINT        GENERATED ALWAYS AS IDENTITY,
    request_id     BIGINT        NOT NULL,
    sort_order     INT           NOT NULL DEFAULT 0,
    file_name      VARCHAR(255)  NOT NULL,
    content_type   VARCHAR(150)  NOT NULL,
    size_bytes     BIGINT        NOT NULL,
    storage_path   VARCHAR(500)  NOT NULL,                    -- where the file is kept (file server / blob)
    uploaded_by    VARCHAR(254)  NOT NULL,
    uploaded_at    TIMESTAMP     NOT NULL DEFAULT now(),
    CONSTRAINT pk_dp_files PRIMARY KEY (file_id),
    CONSTRAINT fk_dp_files_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE
);
CREATE INDEX ix_dp_files_request ON dp.files (request_id);

-- ai_checks: "Check with AI" results (requester before submit, approver later). Information only.
CREATE TABLE dp.ai_checks (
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
CREATE INDEX ix_dp_ai_checks_request ON dp.ai_checks (request_id, checked_at);

-- history: what happened, in order (Saved draft | Submitted | Approved | Rejected | Paid)
CREATE TABLE dp.history (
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
CREATE INDEX ix_dp_history_request ON dp.history (request_id, at);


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
-- Returns no rows when there is no rule (Supplier: no rows until dp.rule_supplier is filled).
-- A Branch account step with approver_name NULL = branch account person not set for that branch.
-- Example:
--   SELECT * FROM dp.route_preview('SUPPORTING', 'HO', 'PG', 'Admin Expense', 'Corporate Service', NULL, NULL, 1200000, 'MMK');
CREATE OR REPLACE FUNCTION dp.route_preview(
    p_kind VARCHAR, p_branch_code VARCHAR, p_bu VARCHAR, p_expense_type VARCHAR, p_department VARCHAR,
    p_principal VARCHAR, p_brand VARCHAR, p_amount NUMERIC, p_currency VARCHAR)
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
    s         dp.rule_supporting%ROWTYPE;
    m         dp.rule_marketing%ROWTYPE;
    v_ba_name   VARCHAR;
    v_ba_email  VARCHAR;
BEGIN
    -- SUPPLIER: fixed 5 people, the amount does not matter
    IF p_kind = 'SUPPLIER' THEN
        RETURN QUERY
        SELECT rs.step_no, rs.role::VARCHAR, rs.approver_id,
               COALESCE(a.approver_name, rs.approver_name)::VARCHAR, COALESCE(a.approver_email, rs.approver_email)::VARCHAR,
               a.temp_approver_name::VARCHAR, a.temp_approver_email::VARCHAR
        FROM dp.rule_supplier rs
        LEFT JOIN dp.approvers a ON a.approver_id = rs.approver_id
        ORDER BY rs.step_no;
        RETURN;
    END IF;

    IF v_tier IS NULL THEN RETURN; END IF;

    IF p_kind = 'SUPPORTING' THEN
        SELECT r.* INTO s
        FROM dp.rule_supporting r
        WHERE r.office = v_office AND r.bu = p_bu AND r.expense_type = p_expense_type AND r.tier = v_tier
          AND r.department IN (v_dept, '')
        ORDER BY (r.department = '')                              -- the department rule first
        LIMIT 1;
        IF NOT FOUND THEN RETURN; END IF;

        IF v_office = 'BR' THEN
            SELECT b.account_name, b.account_email INTO v_ba_name, v_ba_email
            FROM dp.rule_branch_account b
            WHERE b.branch_code = p_branch_code AND b.bu = p_bu AND b.expense_type = p_expense_type;
        END IF;

        RETURN QUERY
        SELECT (row_number() OVER (ORDER BY v.ord))::INT, v.role::VARCHAR, v.aid,
               COALESCE(a.approver_name, v.nm)::VARCHAR, COALESCE(a.approver_email, v.em)::VARCHAR,
               a.temp_approver_name::VARCHAR, a.temp_approver_email::VARCHAR
        FROM (VALUES
            (1, 'Department approver', s.dpt_approver_id, NULL::VARCHAR, NULL::VARCHAR, TRUE),
            (2, 'Management',          s.mgt_approver_id, NULL, NULL, s.mgt_approver_id IS NOT NULL),
            (3, 'Account check',       s.acc_check_id,    NULL, NULL, v_office = 'HO' AND s.acc_check_id IS NOT NULL),
            (4, 'Branch account',      NULL::INT,         v_ba_name, v_ba_email, v_office = 'BR'),
            (5, 'Finance',             s.fin_approver_id, NULL, NULL, TRUE)
        ) AS v(ord, role, aid, nm, em, keep)
        LEFT JOIN dp.approvers a ON a.approver_id = v.aid
        WHERE v.keep
        ORDER BY v.ord;

    ELSIF p_kind = 'MARKETING' THEN
        SELECT r.* INTO m
        FROM dp.rule_marketing r
        WHERE r.bu = p_bu AND r.expense_type = p_expense_type AND r.principal = p_principal
          AND r.brand = p_brand AND r.tier = v_tier;
        IF NOT FOUND THEN RETURN; END IF;

        RETURN QUERY
        SELECT (row_number() OVER (ORDER BY v.ord))::INT, v.role::VARCHAR, v.aid,
               a.approver_name::VARCHAR, a.approver_email::VARCHAR,
               a.temp_approver_name::VARCHAR, a.temp_approver_email::VARCHAR
        FROM (VALUES
            (1, 'Department approver', m.dpt_approver_id),
            (2, 'Management',          m.mgt_approver_id),
            (3, 'Account check',       m.acc_check_id),
            (4, 'AR principal check',  m.ar_check_id),
            (5, 'Finance',             m.fin_approver_id)
        ) AS v(ord, role, aid)
        JOIN dp.approvers a ON a.approver_id = v.aid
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
CREATE OR REPLACE FUNCTION dp.submit_request(p_request_id BIGINT, p_by_email VARCHAR)
RETURNS VARCHAR LANGUAGE plpgsql AS $$
DECLARE
    r          dp.requests%ROWTYPE;
    v_form     VARCHAR;
    v_missing  VARCHAR;
BEGIN
    SELECT * INTO r FROM dp.requests WHERE request_id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request % not found', p_request_id; END IF;
    IF r.status <> 'DRAFT' THEN RAISE EXCEPTION 'Request % is already submitted as %', p_request_id, r.form_id; END IF;
    IF r.kind = 'SUPPLIER' AND NOT EXISTS (SELECT 1 FROM dp.rule_supplier) THEN
        RAISE EXCEPTION 'The 5 Supplier approvers are not set yet (table dp.rule_supplier is empty)';
    END IF;

    -- same list as the form's checklist, in plain words
    v_missing := concat_ws(', ',
        CASE WHEN r.kind <> 'SUPPLIER' AND (r.expense_for IS NULL OR r.expense_type IS NULL) THEN 'Expense For / Expense type' END,
        CASE WHEN r.kind = 'SUPPLIER' AND r.payment_for IS NULL THEN 'Payment for' END,
        CASE WHEN r.bill_to IS NULL OR r.bill_to NOT IN ('Pahtama Group Distribution', 'Premium Distribution') THEN 'Bill to' END,
        CASE WHEN r.supplier_name IS NULL OR btrim(r.supplier_name) = '' THEN 'Supplier name' END,
        CASE WHEN r.kind = 'MARKETING' AND (r.principal IS NULL OR r.brand IS NULL OR r.budget_source IS NULL) THEN 'Principal, brand & budget' END,
        CASE WHEN r.kind <> 'SUPPLIER' AND (r.sub_expense IS NULL OR r.gl_code IS NULL)
                  AND EXISTS (SELECT 1 FROM dp.sub_expense_types t WHERE t.bu = r.expense_for AND t.expense_type = r.expense_type AND t.is_active)
             THEN 'Sub expense' END,
        CASE WHEN r.description IS NULL OR btrim(r.description) = '' THEN 'Description' END,
        CASE WHEN r.amount IS NULL OR r.amount_text IS NULL THEN 'Amount' END,
        CASE WHEN r.kind <> 'SUPPLIER' AND r.payment_type IS NULL THEN 'Payment type' END,
        CASE WHEN r.kind <> 'SUPPLIER' AND NOT (r.kind = 'MARKETING' AND r.office = 'BR')
                  AND r.payment_type ~ '^(Bank Transfer|Cheque)' AND (r.payee_name IS NULL OR r.payee_bank IS NULL OR r.payee_bank_account IS NULL)
             THEN 'Payee''s name, bank & account' END,
        CASE WHEN r.requester_position IS NULL OR r.department IS NULL THEN 'Requester details' END,
        CASE WHEN NOT EXISTS (SELECT 1 FROM dp.files f WHERE f.request_id = p_request_id) THEN 'At least one attachment' END);
    IF v_missing <> '' THEN RAISE EXCEPTION 'Not ready to submit. Missing: %', v_missing; END IF;

    IF NOT EXISTS (SELECT 1 FROM dp.route_preview(r.kind, r.branch_code, r.expense_for, r.expense_type, r.department,
                                                  r.principal, r.brand, r.amount, r.currency)) THEN
        RAISE EXCEPTION 'No approval rule for % / % / % (%), tier %', r.kind, r.expense_type,
            COALESCE(r.principal || ' / ' || r.brand, r.expense_for), r.office, dp.tier_of(r.amount, r.currency);
    END IF;
    IF EXISTS (SELECT 1 FROM dp.route_preview(r.kind, r.branch_code, r.expense_for, r.expense_type, r.department,
                                              r.principal, r.brand, r.amount, r.currency) x
               WHERE x.approver_name IS NULL) THEN
        RAISE EXCEPTION 'Branch account person not set for branch % / % (%)', r.branch_code, r.expense_type, r.expense_for;
    END IF;

    v_form := dp.next_form_id(r.kind, r.branch_code);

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
    FROM dp.route_preview(r.kind, r.branch_code, r.expense_for, r.expense_type, r.department,
                          r.principal, r.brand, r.amount, r.currency) x;

    INSERT INTO dp.history (request_id, action, by_name, by_email)
    VALUES (p_request_id, 'Submitted', r.requester_name, p_by_email);

    RETURN v_form;
END;
$$;

COMMIT;
