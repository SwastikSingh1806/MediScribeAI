"""enable_supabase_rls_and_immutable_audit

Revision ID: a1e2f3b4c5d6
Revises: fdc1a1d62057
Create Date: 2026-10-24 19:15:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'a1e2f3b4c5d6'
down_revision: Union[str, None] = 'fdc1a1d62057'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

APP_TABLES = [
    'users',
    'patients',
    'encounters',
    'audio_assets',
    'transcripts',
    'clinical_notes',
    'prescriptions',
    'prescription_items',
    'documents',
    'audit_logs',
    'transcription_jobs',
    'follow_up_reminders'
]


def upgrade() -> None:
    # 1. Enable Row Level Security (RLS) on every application table
    # No public policies are created. Direct access via anon / public is blocked.
    # The FastAPI backend connects using postgres/service_role which bypasses RLS,
    # and enforces strict application-level multi-tenant and per-doctor authorization.
    for table in APP_TABLES:
        op.execute(f"ALTER TABLE mediscribe.{table} ENABLE ROW LEVEL SECURITY;")
        # Revoke public/anon/authenticated roles if they exist in Postgres (e.g. Supabase)
        op.execute(f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                EXECUTE 'REVOKE ALL ON TABLE mediscribe.{table} FROM anon;';
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                EXECUTE 'REVOKE ALL ON TABLE mediscribe.{table} FROM authenticated;';
            END IF;
        END
        $$;
        """)

    # 2. Immutable Audit Logs Enforcement Trigger
    # Guarantees that audit_logs are strictly append-only.
    # Any attempt to UPDATE or DELETE an audit log raises a database exception.
    op.execute("""
    CREATE OR REPLACE FUNCTION mediscribe.prevent_audit_log_modification()
    RETURNS TRIGGER AS $$
    BEGIN
        RAISE EXCEPTION 'COMPLIANCE VIOLATION: Audit logs are append-only. UPDATE and DELETE operations are strictly prohibited.';
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON mediscribe.audit_logs;
    CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON mediscribe.audit_logs
    FOR EACH ROW EXECUTE FUNCTION mediscribe.prevent_audit_log_modification();
    """)


def downgrade() -> None:
    # Remove audit log immutability trigger
    op.execute("DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON mediscribe.audit_logs;")
    op.execute("DROP FUNCTION IF EXISTS mediscribe.prevent_audit_log_modification();")

    # Disable RLS on application tables
    for table in APP_TABLES:
        op.execute(f"ALTER TABLE mediscribe.{table} DISABLE ROW LEVEL SECURITY;")
