-- 006_compliance_v2_enums_and_tos.sql
-- Adds COMPLIANCE_QUARANTINED session status, merchant ToS attestation columns,
-- configurable SAAS_DIRECT / PROTOCOL_SPLIT fee routing mode, and expanded KYT screening contexts.

ALTER TYPE session_status ADD VALUE IF NOT EXISTS 'COMPLIANCE_QUARANTINED';

ALTER TABLE merchants ADD COLUMN IF NOT EXISTS tos_accepted_at TIMESTAMPTZ;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS tos_version TEXT;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS tos_ip_hash TEXT;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS fee_routing_mode TEXT NOT NULL DEFAULT 'SAAS_DIRECT';

ALTER TABLE compliance_screenings ADD COLUMN IF NOT EXISTS risk_score INTEGER;
ALTER TABLE compliance_screenings ADD COLUMN IF NOT EXISTS risk_categories TEXT;

ALTER TABLE compliance_screenings DROP CONSTRAINT IF EXISTS compliance_screenings_context_check;
ALTER TABLE compliance_screenings ADD CONSTRAINT compliance_screenings_context_check CHECK (context IN (
  'MERCHANT_ONBOARDING',
  'MERCHANT_WALLET_BIND',
  'CHECKOUT_SESSION_CREATE',
  'QUOTE_ROUTER',
  'SUBSCRIPTION_MANDATE',
  'X402_RECEIPT',
  'INDEXER_SETTLEMENT',
  'MANUAL_CHECK'
));

ALTER TABLE compliance_screenings DROP CONSTRAINT IF EXISTS compliance_screenings_decision_check;
ALTER TABLE compliance_screenings ADD CONSTRAINT compliance_screenings_decision_check CHECK (decision IN (
  'ALLOW',
  'BLOCK_SANCTIONED',
  'BLOCK_HIGH_RISK_KYT',
  'BLOCK_ORACLE_UNAVAILABLE',
  'BLOCK_INVALID_ADDRESS',
  'HOLD_SANCTIONED',
  'HOLD_ORACLE_UNAVAILABLE',
  'QUARANTINED_SANCTIONED',
  'QUARANTINED_HIGH_RISK_KYT',
  'QUARANTINED_ORACLE_UNAVAILABLE'
));
