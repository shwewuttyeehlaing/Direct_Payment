-- 15-Dec-26  ShweWYH

BEGIN;

ALTER TABLE dp.requests
    ADD COLUMN invoice_amount NUMERIC(18,2),
    ADD COLUMN pay_percent    NUMERIC(5,2) NOT NULL DEFAULT 100,
    ADD CONSTRAINT ck_dp_requests_pay_percent CHECK (pay_percent > 0 AND pay_percent <= 100);

ALTER TABLE dp.request_lines
    ADD COLUMN invoice_amount NUMERIC(18,2),
    ADD COLUMN pay_percent    NUMERIC(5,2) NOT NULL DEFAULT 100,
    ADD CONSTRAINT ck_dp_request_lines_pay_percent CHECK (pay_percent > 0 AND pay_percent <= 100);

COMMIT;
