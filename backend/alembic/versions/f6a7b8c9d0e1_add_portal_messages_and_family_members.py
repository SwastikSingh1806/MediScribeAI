"""add_portal_messages_and_family_members

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-28 21:08:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision: str = 'f6a7b8c9d0e1'
down_revision: Union[str, None] = 'e5f6a7b8c9d0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'portal_messages',
        sa.Column('id', UUID(as_uuid=True), primary_key=True, server_default=sa.text('gen_random_uuid()')),
        sa.Column('patient_id', UUID(as_uuid=True), sa.ForeignKey('mediscribe.patients.id', ondelete='CASCADE'), nullable=False),
        sa.Column('doctor_id', UUID(as_uuid=True), sa.ForeignKey('mediscribe.users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('sender_role', sa.String(16), nullable=False),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('is_read', sa.Boolean(), nullable=False, server_default=sa.text('false')),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.CheckConstraint("sender_role IN ('patient', 'doctor')", name='check_portal_message_sender_role'),
        schema='mediscribe',
    )
    op.create_index('idx_portal_messages_patient_ts', 'portal_messages', ['patient_id', 'created_at'], schema='mediscribe')
    op.create_index('idx_portal_messages_doctor_ts', 'portal_messages', ['doctor_id', 'created_at'], schema='mediscribe')

    op.create_table(
        'family_members',
        sa.Column('id', UUID(as_uuid=True), primary_key=True, server_default=sa.text('gen_random_uuid()')),
        sa.Column('primary_patient_id', UUID(as_uuid=True), sa.ForeignKey('mediscribe.patients.id', ondelete='CASCADE'), nullable=False),
        sa.Column('full_name', sa.String(255), nullable=False),
        sa.Column('relationship_type', sa.String(64), nullable=False),
        sa.Column('date_of_birth', sa.Date(), nullable=False),
        sa.Column('gender', sa.String(32), nullable=False, server_default='other'),
        sa.Column('known_allergies', sa.Text(), nullable=True),
        sa.Column('consent_status', sa.String(32), nullable=False, server_default='pending'),
        sa.Column('consent_timestamp', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.CheckConstraint("consent_status IN ('pending', 'granted', 'revoked')", name='check_family_consent_status'),
        schema='mediscribe',
    )
    op.create_index('idx_family_members_primary_patient', 'family_members', ['primary_patient_id'], schema='mediscribe')

    # Enable RLS and revoke anon/authenticated roles on both new tables
    for tbl in ('portal_messages', 'family_members'):
        op.execute(f"""
        DO $$
        BEGIN
            EXECUTE 'ALTER TABLE mediscribe.{tbl} ENABLE ROW LEVEL SECURITY;';
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                EXECUTE 'REVOKE ALL ON TABLE mediscribe.{tbl} FROM anon;';
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                EXECUTE 'REVOKE ALL ON TABLE mediscribe.{tbl} FROM authenticated;';
            END IF;
        END
        $$;
        """)


def downgrade() -> None:
    op.drop_index('idx_family_members_primary_patient', table_name='family_members', schema='mediscribe')
    op.drop_table('family_members', schema='mediscribe')
    op.drop_index('idx_portal_messages_doctor_ts', table_name='portal_messages', schema='mediscribe')
    op.drop_index('idx_portal_messages_patient_ts', table_name='portal_messages', schema='mediscribe')
    op.drop_table('portal_messages', schema='mediscribe')
