"""add_portal_auth_and_admin_fields

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-12-28 20:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision: str = 'c3d4e5f6a7b8'
down_revision: Union[str, None] = 'b2c3d4e5f6a7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('is_verified', sa.Boolean(), nullable=False, server_default=sa.text('true')), schema='mediscribe')
    op.add_column('users', sa.Column('approval_status', sa.String(32), nullable=False, server_default='approved'), schema='mediscribe')
    op.add_column('users', sa.Column('mfa_enabled', sa.Boolean(), nullable=False, server_default=sa.text('false')), schema='mediscribe')
    op.add_column('users', sa.Column('can_access_clinical_records', sa.Boolean(), nullable=False, server_default=sa.text('false')), schema='mediscribe')
    op.create_check_constraint(
        'check_user_approval_status',
        'users',
        "approval_status IN ('pending', 'approved', 'rejected')",
        schema='mediscribe'
    )

    op.add_column('patients', sa.Column('email', sa.String(255), nullable=True), schema='mediscribe')
    op.add_column('patients', sa.Column('hashed_password', sa.String(255), nullable=True), schema='mediscribe')
    op.add_column('patients', sa.Column('notifications_json', JSONB(), nullable=True, server_default=sa.text("'[]'::jsonb")), schema='mediscribe')
    op.create_index('ix_patients_email', 'patients', ['email'], unique=True, schema='mediscribe')


def downgrade() -> None:
    op.drop_index('ix_patients_email', table_name='patients', schema='mediscribe')
    op.drop_column('patients', 'notifications_json', schema='mediscribe')
    op.drop_column('patients', 'hashed_password', schema='mediscribe')
    op.drop_column('patients', 'email', schema='mediscribe')

    op.drop_constraint('check_user_approval_status', 'users', schema='mediscribe', type_='check')
    op.drop_column('users', 'can_access_clinical_records', schema='mediscribe')
    op.drop_column('users', 'mfa_enabled', schema='mediscribe')
    op.drop_column('users', 'approval_status', schema='mediscribe')
    op.drop_column('users', 'is_verified', schema='mediscribe')
