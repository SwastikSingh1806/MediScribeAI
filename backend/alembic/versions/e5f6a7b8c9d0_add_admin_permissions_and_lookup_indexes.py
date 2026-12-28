"""add_admin_permissions_and_lookup_indexes

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-28 20:10:00.000000

Reuses existing canonical tables without duplicating them:
- mediscribe.users   (canonical staff profiles, roles, doctors, approval & MFA state)
- mediscribe.patients (canonical patient accounts & demographics)
- mediscribe.audit_logs (canonical append-only immutable audit trail)

Adds the missing normalized `mediscribe.admin_permissions` grant table with
FKs, CHECK constraints, indexes, and RLS, plus targeted lookup indexes.
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision: str = 'e5f6a7b8c9d0'
down_revision: Union[str, None] = 'd4e5f6a7b8c9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create normalized admin_permissions table
    op.create_table(
        'admin_permissions',
        sa.Column('id', UUID(as_uuid=True), primary_key=True, server_default=sa.text('gen_random_uuid()')),
        sa.Column('admin_user_id', UUID(as_uuid=True), sa.ForeignKey('mediscribe.users.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('permission_key', sa.String(64), nullable=False),
        sa.Column('granted_by_id', UUID(as_uuid=True), sa.ForeignKey('mediscribe.users.id', ondelete='RESTRICT'), nullable=True),
        sa.Column('reason', sa.Text(), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.text('true')),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('revoked_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.CheckConstraint(
            "permission_key IN ('clinical_records.read', 'users.manage', 'doctors.approve', 'patients.manage', 'audit_logs.read', 'settings.manage')",
            name='check_admin_permission_key',
        ),
        schema='mediscribe',
    )
    op.create_index('idx_admin_permissions_user', 'admin_permissions', ['admin_user_id'], schema='mediscribe')
    op.create_index('idx_admin_permissions_key_active', 'admin_permissions', ['permission_key', 'is_active'], schema='mediscribe')

    # Prevent duplicate active grants of the same permission for the same admin
    op.execute("""
        CREATE UNIQUE INDEX uq_admin_permissions_active_grant
        ON mediscribe.admin_permissions (admin_user_id, permission_key)
        WHERE is_active = true AND revoked_at IS NULL;
    """)

    # Enable RLS and revoke anon/authenticated roles
    op.execute("""
    DO $$
    BEGIN
        EXECUTE 'ALTER TABLE mediscribe.admin_permissions ENABLE ROW LEVEL SECURITY;';
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE 'REVOKE ALL ON TABLE mediscribe.admin_permissions FROM anon;';
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE 'REVOKE ALL ON TABLE mediscribe.admin_permissions FROM authenticated;';
        END IF;
    END
    $$;
    """)

    # 2. Targeted lookup indexes on existing canonical tables (idempotent)
    op.execute("CREATE INDEX IF NOT EXISTS idx_patients_phone ON mediscribe.patients (phone) WHERE phone IS NOT NULL;")
    op.execute("CREATE INDEX IF NOT EXISTS idx_users_role_approval ON mediscribe.users (role, approval_status);")
    op.execute("CREATE INDEX IF NOT EXISTS idx_audit_logs_action_ts ON mediscribe.audit_logs (action, timestamp DESC);")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS mediscribe.idx_audit_logs_action_ts;")
    op.execute("DROP INDEX IF EXISTS mediscribe.idx_users_role_approval;")
    op.execute("DROP INDEX IF EXISTS mediscribe.idx_patients_phone;")
    op.execute("DROP INDEX IF EXISTS mediscribe.uq_admin_permissions_active_grant;")
    op.drop_index('idx_admin_permissions_key_active', table_name='admin_permissions', schema='mediscribe')
    op.drop_index('idx_admin_permissions_user', table_name='admin_permissions', schema='mediscribe')
    op.drop_table('admin_permissions', schema='mediscribe')
