-- 005_security_fingerprint_index.sql
-- MED-01 & MED-02: Enforces DB-level partial unique index across OPEN, DETECTED, CONFIRMING,
-- GRACE (30m post-expiry CEX withdrawal window), and COMPLIANCE_HOLD, while freeing PAID slots immediately.

DROP INDEX IF EXISTS idx_unique_direct_transfer_fingerprint;

CREATE UNIQUE INDEX idx_unique_direct_transfer_fingerprint
ON checkout_sessions (locked_chain, locked_token, lower(merchant_recipient_address), expected_raw_amount)
WHERE rail = 'DIRECT_TRANSFER'
  AND status IN ('OPEN', 'DETECTED', 'CONFIRMING', 'GRACE', 'COMPLIANCE_HOLD');
