-- Production PostgreSQL Schema Reference for ZeroAI Omni Cloud Sync (Phase 5)
-- Compatible with PostgreSQL 15+ / Supabase

CREATE TABLE IF NOT EXISTS ehr_sync_idempotency (
  idempotency_key TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL,
  op_id TEXT NOT NULL,
  ack_ref TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ehr_cloud_patients (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL,
  patient_code TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ehr_cloud_visits (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  record_hash TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ehr_encrypted_backups (
  id TEXT PRIMARY KEY,
  clinic_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  ipfs_cid TEXT,
  envelope_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
