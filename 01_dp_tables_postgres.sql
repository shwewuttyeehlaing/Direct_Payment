-- *** OLD DRAFT - replaced on 25-Nov-26 by db\01_dp_schema.sql (do not run this file) ***
-- =====================================================================
-- Direct Payment Request (DPF) - DRAFT tables, PostgreSQL
-- Version History
--   18-Nov-26  Draft 1 by ShweWYH (from reading the 4 Power Apps forms)
--
-- One set of tables for ALL 4 forms:
--   HO      = Direct Payment Request            (head office)
--   MKT     = Direct Payment Request (Marketing)
--   BR      = Direct Payment Request (BR)        (branch)
--   BR_MKT  = Direct Payment Request (Marketing)(BR)
-- (Supplier form not seen yet - no access.)
--
-- 4 tables:
--   dp_lists     dropdown values (expense type, payment type ...)
--   dp_requests  one row per request
--   dp_steps     one row per approver of a request (the "Approval WorkFlow" table)
--   dp_files     attachments
-- Branch, department, principal, brand come from DWBI views (not copied here).
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. dp_lists : every small dropdown in one table
-- Example rows:
--   ('expense_type', 'Admin Expense')
--   ('expense_type', 'WH & Logistic Expense')
--   ('payment_type', 'Cash (without receipt)')
--   ('currency',     'Myanmar Kyats')
--   ('budget_source','Principal Claims')
-- ---------------------------------------------------------------------
CREATE TABLE dp_lists (
    list_name   VARCHAR(30)  NOT NULL,   -- expense_for | expense_type | payment_type | currency | budget_source
    value       VARCHAR(100) NOT NULL,
    sort_order  INT          NOT NULL DEFAULT 0,
    is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
    CONSTRAINT pk_dp_lists PRIMARY KEY (list_name, value)
);


-- ---------------------------------------------------------------------
-- 2. dp_requests : one row = one Direct Payment Request
-- Example row (from the BR form):
--   form_id      = 'DPF-MGW-41688'
--   form_type    = 'BR'
--   expense_type = 'Admin Expense'
--   amount       = 58423.00, currency = 'Myanmar Kyats'
--   branch_code  = '00x' (Magway)
-- Marketing columns (principal_id, brand_id, budget_source) stay NULL for HO / BR.
-- ---------------------------------------------------------------------
CREATE SEQUENCE dp_form_no_seq START 1;   -- running number: 41688, 41689 ...

CREATE TABLE dp_requests (
    form_id            VARCHAR(30)   NOT NULL,   -- DPF-MGW-41688 (BR) / DPFM-MDY-735 (BR_MKT)
    form_type          VARCHAR(10)   NOT NULL,   -- HO | MKT | BR | BR_MKT
    status             VARCHAR(20)   NOT NULL,   -- DRAFT | IN_APPROVAL | APPROVED | REJECTED | PAID

    -- What
    expense_for        VARCHAR(100),             -- -> dp_lists 'expense_for'
    expense_type       VARCHAR(100),             -- -> dp_lists 'expense_type'
    description        TEXT          NOT NULL,

    -- Money
    currency           VARCHAR(50)   NOT NULL,   -- -> dp_lists 'currency'
    amount             NUMERIC(18,2) NOT NULL,
    amount_text        VARCHAR(500)  NOT NULL,   -- 'fifty eight thousand, four hundred twenty three kyats'

    -- How to pay
    payment_type       VARCHAR(50)   NOT NULL,   -- -> dp_lists 'payment_type'
    payee_name         VARCHAR(200),             -- seen on BR form
    bank_account_no    VARCHAR(50),              -- seen on BR form

    -- Who asked
    requester_name     VARCHAR(200)  NOT NULL,
    requester_email    VARCHAR(254)  NOT NULL,
    requester_position VARCHAR(100)  NOT NULL,
    department         VARCHAR(100)  NOT NULL,   -- from DWBI
    branch_code        VARCHAR(10)   NOT NULL,   -- from DWBI _Branch ('001' Yangon ...)
    cc_emails          VARCHAR(1000),            -- e.g. functional head, separated by ;

    -- Marketing only (MKT, BR_MKT)
    principal_id       VARCHAR(110),             -- e.g. Nagar Pyan, P&G
    brand_id           VARCHAR(210),             -- e.g. Oral-B
    budget_source      VARCHAR(50),              -- Principal Claims | PG Budget | PDG Budget | PDG Principal Claims

    -- Where it is now
    current_step_no    INT,                      -- NULL when finished

    created_at         TIMESTAMP     NOT NULL DEFAULT now(),
    submitted_at       TIMESTAMP,
    decided_at         TIMESTAMP,
    paid_at            TIMESTAMP,

    CONSTRAINT pk_dp_requests PRIMARY KEY (form_id),
    CONSTRAINT ck_dp_requests_type   CHECK (form_type IN ('HO','MKT','BR','BR_MKT')),
    CONSTRAINT ck_dp_requests_status CHECK (status IN ('DRAFT','IN_APPROVAL','APPROVED','REJECTED','PAID')),
    CONSTRAINT ck_dp_requests_amount CHECK (amount > 0),
    -- Marketing forms must have principal + brand + budget source
    CONSTRAINT ck_dp_requests_mkt CHECK (
        form_type NOT IN ('MKT','BR_MKT')
        OR (principal_id IS NOT NULL AND brand_id IS NOT NULL AND budget_source IS NOT NULL)
    )
);


-- ---------------------------------------------------------------------
-- 3. dp_steps : the "Approval WorkFlow" table on the print form
-- Example rows for DPF-MGW-41688:
--   step 1  Sales Supervisor   APPROVED  (= submitted)
--   step 2  Department Head    PENDING   (Magway BIC)
--   step 3  Management         WAITING
--   step 4  Account            WAITING
--   step 5  HO Account         WAITING
--   step 6  Finance            WAITING
--   step 7  Cashier            WAITING
--   step 8  Account Receiver   WAITING
-- Marketing adds 'AR Principal Check'.
-- ---------------------------------------------------------------------
CREATE TABLE dp_steps (
    form_id        VARCHAR(30)  NOT NULL,     -- -> dp_requests
    step_no        INT          NOT NULL,     -- 1, 2, 3 ...
    role           VARCHAR(60)  NOT NULL,     -- Department Head | Management | Finance | Cashier ...
    approver_name  VARCHAR(200),
    approver_email VARCHAR(1000) NOT NULL,    -- one or more, separated by ;
    status         VARCHAR(10)  NOT NULL,     -- WAITING | PENDING | APPROVED | REJECTED | SKIPPED
    acted_at       TIMESTAMP,                 -- "Response Date"
    remarks        TEXT,                      -- "Remarks"
    CONSTRAINT pk_dp_steps PRIMARY KEY (form_id, step_no),
    CONSTRAINT ck_dp_steps_status CHECK (status IN ('WAITING','PENDING','APPROVED','REJECTED','SKIPPED')),
    CONSTRAINT fk_dp_steps_form FOREIGN KEY (form_id) REFERENCES dp_requests (form_id) ON DELETE CASCADE
);


-- ---------------------------------------------------------------------
-- 4. dp_files : attachments (the old form says "zip if multiple files";
--    here each file is its own row, so no zip needed)
-- Example row:
--   ('DPF-MGW-41688', 1, 'Bank Charges Phyo Lay SD.xlsx', ...)
-- ---------------------------------------------------------------------
CREATE TABLE dp_files (
    file_id       BIGINT GENERATED ALWAYS AS IDENTITY,
    form_id       VARCHAR(30)  NOT NULL,      -- -> dp_requests
    sort_order    INT          NOT NULL DEFAULT 0,
    file_name     VARCHAR(255) NOT NULL,
    size_bytes    BIGINT       NOT NULL,
    content_type  VARCHAR(150) NOT NULL,
    path          VARCHAR(500) NOT NULL,      -- where the file is stored
    uploaded_by   VARCHAR(254) NOT NULL,
    uploaded_at   TIMESTAMP    NOT NULL DEFAULT now(),
    CONSTRAINT pk_dp_files PRIMARY KEY (file_id),
    CONSTRAINT fk_dp_files_form FOREIGN KEY (form_id) REFERENCES dp_requests (form_id) ON DELETE CASCADE
);


-- Indexes for the list screen (search + "my requests")
CREATE INDEX ix_dp_requests_requester ON dp_requests (requester_email);
CREATE INDEX ix_dp_requests_type_status ON dp_requests (form_type, status);
CREATE INDEX ix_dp_steps_approver ON dp_steps (approver_email, status);


-- =====================================================================
-- NOT DONE YET (need answers first):
--   * Chart of Authority -> who approves at which amount (approval rules table)
--   * Supplier form fields
--   * Real dropdown values (Expense For / Expense Type / Payment Type lists)
-- =====================================================================
