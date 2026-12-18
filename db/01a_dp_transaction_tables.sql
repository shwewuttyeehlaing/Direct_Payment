-- 08-Dec-26  ShweWYH

BEGIN;

CREATE SCHEMA IF NOT EXISTS dp;

CREATE SEQUENCE IF NOT EXISTS dp.form_no_seq START 50001;

CREATE TABLE IF NOT EXISTS dp.requests (
    request_id          BIGINT         GENERATED ALWAYS AS IDENTITY,
    form_id             VARCHAR(30),
    status              VARCHAR(12)    NOT NULL DEFAULT 'DRAFT',
    kind                VARCHAR(12)    NOT NULL,
    office              VARCHAR(2)     NOT NULL,
    branch_code         VARCHAR(10)    NOT NULL,
    branch_name         VARCHAR(100),

    expense_for         VARCHAR(3),
    expense_type        VARCHAR(100),
    sub_expense         VARCHAR(100),
    gl_code             VARCHAR(30),
    gl_name             VARCHAR(200),
    gl_edited           BOOLEAN       NOT NULL DEFAULT FALSE,
    gl_default          VARCHAR(30),
    gl_edited_by        VARCHAR(200),
    gl_edited_at        TIMESTAMP,
    payment_for         VARCHAR(3),
    supplier_name       TEXT,
    bill_to             VARCHAR(100),
    principal           VARCHAR(110),
    brand               VARCHAR(210),
    budget_source       VARCHAR(50),
    description         TEXT,

    currency            VARCHAR(3)     NOT NULL DEFAULT 'MMK',
    amount              NUMERIC(18,2),
    amount_text         VARCHAR(500),
    invoice_amount      NUMERIC(18,2),
    pay_percent         NUMERIC(5,2)   NOT NULL DEFAULT 100,
    tier                VARCHAR(2),

    payment_type        VARCHAR(50),
    payee_name          VARCHAR(200),
    payee_bank          VARCHAR(100),
    payee_bank_account  VARCHAR(200),
    cashier_bank        VARCHAR(100),                         -- v1.29 the Cashier's choice (NULL = pay the requester's bank)
    cashier_bank_account VARCHAR(200),
    bank_changed_by     VARCHAR(200),                         -- v1.29 e.g. 'Nilar (Cashier)'
    bank_changed_at     TIMESTAMP,
    pay_service         VARCHAR(50),
    pay_phone           VARCHAR(20),

    requester_email     VARCHAR(254)   NOT NULL,
    requester_name      VARCHAR(200)   NOT NULL,
    requester_position  VARCHAR(100),
    department          VARCHAR(100),
    cc_emails           TEXT,

    current_step_no     INT,

    created_at          TIMESTAMP      NOT NULL DEFAULT now(),
    updated_at          TIMESTAMP      NOT NULL DEFAULT now(),
    submitted_at        TIMESTAMP,
    finished_at         TIMESTAMP,
    cancelled_at        TIMESTAMP,
    cancelled_by_name   VARCHAR(200),
    cancelled_by_email  VARCHAR(254),
    cancel_reason       TEXT,
    copied_from         BIGINT,

    CONSTRAINT pk_dp_requests PRIMARY KEY (request_id),
    CONSTRAINT uq_dp_requests_form_id UNIQUE (form_id),
    CONSTRAINT fk_dp_requests_copied_from FOREIGN KEY (copied_from) REFERENCES dp.requests (request_id),
    CONSTRAINT ck_dp_requests_status   CHECK (status IN ('DRAFT','IN_APPROVAL','REJECTED','PAID','CANCELLED')),
    CONSTRAINT ck_dp_requests_cancelled CHECK (status <> 'CANCELLED'
        OR (cancelled_at IS NOT NULL AND cancelled_by_email IS NOT NULL AND btrim(cancel_reason) <> '')),
    CONSTRAINT ck_dp_requests_kind     CHECK (kind IN ('SUPPORTING','MARKETING','SUPPLIER')),
    CONSTRAINT ck_dp_requests_office   CHECK (office IN ('HO','BR') AND (office = 'HO') = (branch_code = 'HO')),
    CONSTRAINT ck_dp_requests_supplier_ho CHECK (kind <> 'SUPPLIER' OR office = 'HO'),
    CONSTRAINT ck_dp_requests_currency CHECK (currency IN ('MMK','USD','THB')),
    CONSTRAINT ck_dp_requests_amount   CHECK (amount IS NULL OR amount > 0),
    CONSTRAINT ck_dp_requests_pay_percent CHECK (pay_percent > 0 AND pay_percent <= 100),
    CONSTRAINT ck_dp_requests_submitted CHECK (status = 'DRAFT' OR (
        form_id IS NOT NULL AND (description IS NOT NULL OR kind <> 'SUPPLIER') AND amount IS NOT NULL AND amount_text IS NOT NULL
        AND requester_position IS NOT NULL AND department IS NOT NULL AND submitted_at IS NOT NULL)),
    CONSTRAINT ck_dp_requests_supplier CHECK (status = 'DRAFT' OR kind <> 'SUPPLIER'
        OR (payment_for IS NOT NULL AND supplier_name IS NOT NULL)),
    CONSTRAINT ck_dp_requests_expense CHECK (status = 'DRAFT' OR kind = 'SUPPLIER'
        OR (expense_for IS NOT NULL AND expense_type IS NOT NULL)),
    CONSTRAINT ck_dp_requests_marketing CHECK (status = 'DRAFT' OR kind <> 'MARKETING'
        OR budget_source IS NOT NULL),
    CONSTRAINT ck_dp_requests_pay_phone CHECK (pay_phone IS NULL OR pay_phone ~ '^(09|\+?959)[0-9]{7,9}$'),
    CONSTRAINT ck_dp_requests_payee_bank CHECK (status = 'DRAFT' OR (kind = 'MARKETING' AND office = 'BR')
        OR payment_type !~ '^(Bank Transfer|Cheque)' OR (payee_bank IS NOT NULL AND payee_bank_account IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_dp_requests_requester ON dp.requests (requester_email, status);
CREATE INDEX IF NOT EXISTS ix_dp_requests_status    ON dp.requests (status, kind);

CREATE TABLE IF NOT EXISTS dp.request_lines (
    request_id          BIGINT         NOT NULL,
    line_no             INT            NOT NULL,
    sub_expense         VARCHAR(100),
    gl_code             VARCHAR(30),
    gl_name             VARCHAR(200),
    gl_edited           BOOLEAN        NOT NULL DEFAULT FALSE,
    gl_default          VARCHAR(30),
    gl_edited_by        VARCHAR(200),
    gl_edited_at        TIMESTAMP,
    amount              NUMERIC(18,2),
    currency            VARCHAR(3)     NOT NULL DEFAULT 'MMK',
    amount_text         VARCHAR(500),
    invoice_amount      NUMERIC(18,2),
    pay_percent         NUMERIC(5,2)   NOT NULL DEFAULT 100,
    supplier_name       VARCHAR(200),
    payment_type        VARCHAR(50),
    payee_name          VARCHAR(200),
    payee_bank          VARCHAR(100),
    payee_bank_account  VARCHAR(200),
    cashier_bank        VARCHAR(100),                         -- v1.29 the Cashier's choice (NULL = pay the requester's bank)
    cashier_bank_account VARCHAR(200),
    bank_changed_by     VARCHAR(200),                         -- v1.29 e.g. 'Nilar (Cashier)'
    bank_changed_at     TIMESTAMP,
    pay_service         VARCHAR(50),
    pay_phone           VARCHAR(20),
    description         TEXT,
    principal           VARCHAR(110),
    brand               VARCHAR(210),
    branch_code         VARCHAR(10),

    CONSTRAINT pk_dp_request_lines PRIMARY KEY (request_id, line_no),
    CONSTRAINT fk_dp_request_lines_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE,
    CONSTRAINT ck_dp_request_lines_amount   CHECK (amount IS NULL OR amount > 0),
    CONSTRAINT ck_dp_request_lines_pay_percent CHECK (pay_percent > 0 AND pay_percent <= 100),
    CONSTRAINT ck_dp_request_lines_currency CHECK (currency IN ('MMK','USD','THB')),
    CONSTRAINT ck_dp_request_lines_pay_phone CHECK (pay_phone IS NULL OR pay_phone ~ '^(09|\+?959)[0-9]{7,9}$')
);

CREATE TABLE IF NOT EXISTS dp.steps (
    request_id           BIGINT        NOT NULL,
    step_no              INT           NOT NULL,
    role                 VARCHAR(60)   NOT NULL,
    approver_id          INT,
    approver_name        VARCHAR(200)  NOT NULL,
    approver_email       VARCHAR(254),
    temp_approver_name   VARCHAR(200),
    temp_approver_email  VARCHAR(254),
    status               VARCHAR(10)   NOT NULL DEFAULT 'WAITING',
    assigned_at          TIMESTAMP,
    acted_at             TIMESTAMP,
    acted_by_email       VARCHAR(254),
    remarks              TEXT,
    CONSTRAINT pk_dp_steps PRIMARY KEY (request_id, step_no),
    CONSTRAINT ck_dp_steps_status CHECK (status IN ('WAITING','PENDING','APPROVED','REJECTED','CANCELLED')),
    CONSTRAINT fk_dp_steps_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_dp_steps_one_pending ON dp.steps (request_id) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS ix_dp_steps_inbox      ON dp.steps (approver_email, status);
CREATE INDEX IF NOT EXISTS ix_dp_steps_inbox_temp ON dp.steps (temp_approver_email, status);

CREATE TABLE IF NOT EXISTS dp.files (
    file_id        BIGINT        GENERATED ALWAYS AS IDENTITY,
    request_id     BIGINT        NOT NULL,
    sort_order     INT           NOT NULL DEFAULT 0,
    file_group     VARCHAR(10)   NOT NULL DEFAULT 'VOUCHER',
    file_name      VARCHAR(255)  NOT NULL,
    content_type   VARCHAR(150)  NOT NULL,
    size_bytes     BIGINT        NOT NULL,
    storage_path   VARCHAR(500)  NOT NULL,
    uploaded_by    VARCHAR(254)  NOT NULL,
    uploaded_at    TIMESTAMP     NOT NULL DEFAULT now(),
    CONSTRAINT pk_dp_files PRIMARY KEY (file_id),
    CONSTRAINT ck_dp_files_group CHECK (file_group IN ('VOUCHER','OTHER')),
    CONSTRAINT fk_dp_files_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_dp_files_request ON dp.files (request_id);

CREATE TABLE IF NOT EXISTS dp.ai_checks (
    check_id                BIGINT         GENERATED ALWAYS AS IDENTITY,
    request_id              BIGINT         NOT NULL,
    checked_as              VARCHAR(10)    NOT NULL,
    checked_by_email        VARCHAR(254)   NOT NULL,
    checked_by_name         VARCHAR(200),
    checked_at              TIMESTAMP      NOT NULL DEFAULT now(),
    status                  VARCHAR(12)    NOT NULL,
    form_amount             NUMERIC(18,2),
    invoice_sum             NUMERIC(18,2),
    invoice_sum_edited      NUMERIC(18,2),
    sum_edited_by_name      VARCHAR(200),
    currency                VARCHAR(10),
    difference              NUMERIC(18,2),
    needs_human_validation  BOOLEAN        NOT NULL DEFAULT FALSE,
    reasons                 TEXT[],
    paid_files              TEXT[],
    old_invoice_files       TEXT[],
    cant_read               JSONB,
    model                   VARCHAR(60),
    result                  JSONB,
    CONSTRAINT pk_dp_ai_checks PRIMARY KEY (check_id),
    CONSTRAINT ck_dp_ai_checks_as     CHECK (checked_as IN ('REQUESTER','APPROVER')),
    CONSTRAINT ck_dp_ai_checks_status CHECK (status IN ('match','different','unclear','no_invoice')),
    CONSTRAINT fk_dp_ai_checks_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_dp_ai_checks_request ON dp.ai_checks (request_id, checked_at);

CREATE TABLE IF NOT EXISTS dp.invoice_payments (
    payment_id       BIGINT         GENERATED ALWAYS AS IDENTITY,
    request_id       BIGINT         NOT NULL,
    invoice_no       VARCHAR(100)   NOT NULL,
    invoice_no_norm  VARCHAR(100)   NOT NULL,
    supplier_name    VARCHAR(200),
    invoice_total    NUMERIC(18,2)  NOT NULL,
    total_typed      BOOLEAN        NOT NULL DEFAULT FALSE,
    currency         VARCHAR(3)     NOT NULL DEFAULT 'MMK',
    pay_percent      NUMERIC(5,2)   NOT NULL DEFAULT 100,
    pay_amount       NUMERIC(18,2)  NOT NULL,
    line_no          INT,
    file_name        VARCHAR(255),
    page             INT,
    CONSTRAINT pk_dp_invoice_payments PRIMARY KEY (payment_id),
    CONSTRAINT fk_dp_invoice_payments_request FOREIGN KEY (request_id) REFERENCES dp.requests (request_id) ON DELETE CASCADE,
    CONSTRAINT ck_dp_invoice_payments_pct      CHECK (pay_percent > 0 AND pay_percent <= 100),
    CONSTRAINT ck_dp_invoice_payments_amount   CHECK (pay_amount > 0 AND invoice_total > 0),
    CONSTRAINT ck_dp_invoice_payments_currency CHECK (currency IN ('MMK','USD','THB'))
);
CREATE INDEX IF NOT EXISTS ix_dp_invoice_payments_no ON dp.invoice_payments (invoice_no_norm);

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

COMMIT;
