-- 15-Dec-26  ShweWYH

BEGIN;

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

COMMIT;
