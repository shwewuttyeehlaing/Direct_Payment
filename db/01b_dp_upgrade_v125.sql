-- 14-Dec-26  ShweWYH

BEGIN;

DROP FUNCTION dp.route_preview(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, NUMERIC, VARCHAR);

DROP TABLE dp.rule_branch_account;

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

CREATE TABLE dp.rule_charged_to (
    budget_source  VARCHAR(50)   NOT NULL,
    acc_check_id   INT           NOT NULL,
    ar_from_rule   BOOLEAN       NOT NULL DEFAULT FALSE,
    ar_check_id    INT,
    CONSTRAINT pk_dp_rule_charged_to PRIMARY KEY (budget_source),
    CONSTRAINT fk_dp_rule_charged_to_acc FOREIGN KEY (acc_check_id) REFERENCES dp.approvers (approver_id),
    CONSTRAINT fk_dp_rule_charged_to_ar  FOREIGN KEY (ar_check_id)  REFERENCES dp.approvers (approver_id)
);

INSERT INTO dp.step_permissions (permission, role, is_allowed) VALUES ('edit_gl', 'Branch in charge', FALSE), ('edit_gl', 'HO account', FALSE), ('export_all', 'Branch in charge', FALSE), ('export_all', 'HO account', FALSE);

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
    --        PG = Pahtama Group Distribution, PDG = Premium Distribution
    UPDATE dp.requests
    SET bill_to = CASE COALESCE(expense_for, payment_for) WHEN 'PG' THEN 'Pahtama Group Distribution'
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
        CASE WHEN r.bill_to IS NULL OR r.bill_to NOT IN ('Pahtama Group Distribution', 'Premium Distribution') THEN 'Bill to' END,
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
                   OR l.principal IS NULL OR btrim(l.principal) = ''                         -- every line (v1.21)
                   OR l.brand IS NULL OR btrim(l.brand) = ''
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
    FROM dp.route_for_request(p_request_id) x;

    INSERT INTO dp.history (request_id, action, by_name, by_email)
    VALUES (p_request_id, 'Submitted', r.requester_name, p_by_email);

    RETURN v_form;
END;
$$;

COMMIT;
