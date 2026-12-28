"""complete_rls_all_tables

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-12-28 20:08:00.000000

"""
from typing import Sequence, Union
from alembic import op

revision: str = 'd4e5f6a7b8c9'
down_revision: Union[str, None] = 'c3d4e5f6a7b8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

REMAINING_TABLES = [
    'doctor_feedback_samples',
    'appointments',
]


def upgrade() -> None:
    # Ensure EVERY table in the mediscribe schema (all 14 ORM tables) has RLS enabled
    # and anon/authenticated roles revoked. Only the backend service connection operates on them
    # under strict FastAPI server-side RBAC.
    for table in REMAINING_TABLES:
        op.execute(f"""
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = 'mediscribe' AND table_name = '{table}'
            ) THEN
                EXECUTE 'ALTER TABLE mediscribe.{table} ENABLE ROW LEVEL SECURITY;';
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                    EXECUTE 'REVOKE ALL ON TABLE mediscribe.{table} FROM anon;';
                END IF;
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                    EXECUTE 'REVOKE ALL ON TABLE mediscribe.{table} FROM authenticated;';
                END IF;
            END IF;
        END
        $$;
        """)


def downgrade() -> None:
    for table in REMAINING_TABLES:
        op.execute(f"""
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = 'mediscribe' AND table_name = '{table}'
            ) THEN
                EXECUTE 'ALTER TABLE mediscribe.{table} DISABLE ROW LEVEL SECURITY;';
            END IF;
        END
        $$;
        """)
