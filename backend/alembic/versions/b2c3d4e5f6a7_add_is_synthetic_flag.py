"""add_is_synthetic_flag

Revision ID: b2c3d4e5f6a7
Revises: a1e2f3b4c5d6
Create Date: 2026-10-24 19:21:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'b2c3d4e5f6a7'
down_revision: Union[str, None] = 'a1e2f3b4c5d6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Explicitly label synthetic records to comply with clinical safety & privacy rules
    op.add_column(
        'patients',
        sa.Column('is_synthetic', sa.Boolean(), nullable=False, server_default=sa.text('true')),
        schema='mediscribe'
    )
    op.add_column(
        'encounters',
        sa.Column('is_synthetic', sa.Boolean(), nullable=False, server_default=sa.text('true')),
        schema='mediscribe'
    )


def downgrade() -> None:
    op.drop_column('encounters', 'is_synthetic', schema='mediscribe')
    op.drop_column('patients', 'is_synthetic', schema='mediscribe')
