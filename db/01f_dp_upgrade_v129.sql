-- 18-Dec-26  ShweWYH

BEGIN;

ALTER TABLE dp.requests
    ADD COLUMN cashier_bank VARCHAR(100), ADD COLUMN cashier_bank_account VARCHAR(200),
    ADD COLUMN bank_changed_by VARCHAR(200), ADD COLUMN bank_changed_at TIMESTAMP;
ALTER TABLE dp.request_lines
    ADD COLUMN cashier_bank VARCHAR(100), ADD COLUMN cashier_bank_account VARCHAR(200),
    ADD COLUMN bank_changed_by VARCHAR(200), ADD COLUMN bank_changed_at TIMESTAMP;

INSERT INTO dp.step_permissions (permission, role, is_allowed) VALUES
    ('edit_bank', 'REQUESTER', FALSE), ('edit_bank', 'Department approver', FALSE), ('edit_bank', 'Management', FALSE),
    ('edit_bank', 'Account check', FALSE), ('edit_bank', 'Branch account', FALSE), ('edit_bank', 'AR principal check', FALSE),
    ('edit_bank', 'Finance', FALSE), ('edit_bank', 'Cashier', TRUE),
    ('edit_bank', 'Branch in charge', FALSE), ('edit_bank', 'HO account', FALSE)
ON CONFLICT (permission, role) DO NOTHING;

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

COMMIT;
