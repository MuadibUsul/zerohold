-- 007_compliance_v2_fingerprint_index.sql
-- Extends direct-transfer partial unique index to protect COMPLIANCE_QUARANTINED slots.

DROP INDEX IF EXISTS idx_unique_direct_transfer_fingerprint;

CREATE UNIQUE INDEX idx_unique_direct_transfer_fingerprint
ON checkout_sessions (locked_chain, locked_token, lower(merchant_recipient_address), expected_raw_amount)
WHERE rail = 'DIRECT_TRANSFER'
  AND status IN ('OPEN', 'DETECTED', 'CONFIRMING', 'GRACE', 'COMPLIANCE_HOLD', 'COMPLIANCE_QUARANTINED');
