"""initial_schema

Revision ID: fdc1a1d62057
Revises: 
Create Date: 2026-10-10 20:50:02.080577

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'fdc1a1d62057'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Ensure schema exists
    op.execute("CREATE SCHEMA IF NOT EXISTS mediscribe;")
    op.execute("SET search_path TO mediscribe, public;")

    # 1. Users
    op.create_table(
        'users',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('email', sa.String(255), unique=True, nullable=False),
        sa.Column('hashed_password', sa.String(255), nullable=False),
        sa.Column('full_name', sa.String(255), nullable=False),
        sa.Column('role', sa.String(50), nullable=False),
        sa.Column('license_number', sa.String(100), nullable=True),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.text('true')),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.CheckConstraint("role IN ('doctor', 'admin')", name="check_user_role"),
        schema='mediscribe'
    )
    op.create_index('idx_users_email', 'users', ['email'], schema='mediscribe')

    # 2. Patients
    op.create_table(
        'patients',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('assigned_doctor_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('mrn', sa.String(64), unique=True, nullable=False),
        sa.Column('first_name', sa.String(128), nullable=False),
        sa.Column('last_name', sa.String(128), nullable=False),
        sa.Column('date_of_birth', sa.Date(), nullable=False),
        sa.Column('gender', sa.String(32), nullable=False),
        sa.Column('phone', sa.String(32), nullable=True),
        sa.Column('emergency_contact', sa.String(128), nullable=True),
        sa.Column('known_allergies', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        schema='mediscribe'
    )
    op.create_index('idx_patients_mrn', 'patients', ['mrn'], schema='mediscribe')
    op.create_index('idx_patients_assigned_doctor', 'patients', ['assigned_doctor_id'], schema='mediscribe')

    # 3. Encounters
    op.create_table(
        'encounters',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('patient_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.patients.id', ondelete='CASCADE'), nullable=False),
        sa.Column('doctor_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.users.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('encounter_date', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column('consent_status', sa.String(32), nullable=False, server_default='pending'),
        sa.Column('consent_timestamp', sa.DateTime(timezone=True), nullable=True),
        sa.Column('status', sa.String(32), nullable=False, server_default='in_progress'),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.CheckConstraint("consent_status IN ('pending', 'granted', 'revoked')", name="check_consent_status"),
        sa.CheckConstraint("status IN ('scheduled', 'in_progress', 'completed', 'cancelled')", name="check_encounter_status"),
        schema='mediscribe'
    )
    op.create_index('idx_encounters_patient_id', 'encounters', ['patient_id'], schema='mediscribe')
    op.create_index('idx_encounters_doctor_id', 'encounters', ['doctor_id'], schema='mediscribe')

    # 4. Audio Assets
    op.create_table(
        'audio_assets',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('encounter_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.encounters.id', ondelete='CASCADE'), nullable=False),
        sa.Column('storage_key', sa.String(512), nullable=False),
        sa.Column('original_filename', sa.String(255), nullable=False),
        sa.Column('mime_type', sa.String(64), nullable=False),
        sa.Column('file_size_bytes', sa.BigInteger(), nullable=False),
        sa.Column('duration_seconds', sa.Numeric(10, 2), nullable=True),
        sa.Column('status', sa.String(32), nullable=False, server_default='uploaded'),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.CheckConstraint("status IN ('uploading', 'uploaded', 'processing', 'completed', 'failed')", name="check_audio_status"),
        schema='mediscribe'
    )

    # 5. Transcripts
    op.create_table(
        'transcripts',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('encounter_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.encounters.id', ondelete='CASCADE'), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('audio_asset_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.audio_assets.id', ondelete='SET NULL'), nullable=True),
        sa.Column('raw_text', sa.Text(), nullable=False),
        sa.Column('segments_json', postgresql.JSONB(), server_default='[]', nullable=False),
        sa.Column('is_current', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint('encounter_id', 'version', name='uq_transcript_encounter_version'),
        schema='mediscribe'
    )
    op.create_index('idx_transcripts_encounter_id', 'transcripts', ['encounter_id'], schema='mediscribe')

    # 6. Clinical Notes
    op.create_table(
        'clinical_notes',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('encounter_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.encounters.id', ondelete='CASCADE'), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('status', sa.String(32), nullable=False, server_default='draft'),
        sa.Column('chief_complaint', sa.Text(), nullable=True),
        sa.Column('history_of_present_illness', sa.Text(), nullable=True),
        sa.Column('medical_history', sa.Text(), nullable=True),
        sa.Column('allergies', sa.Text(), nullable=True),
        sa.Column('current_medications', sa.Text(), nullable=True),
        sa.Column('examination_findings', sa.Text(), nullable=True),
        sa.Column('assessment', sa.Text(), nullable=True),
        sa.Column('treatment_plan', sa.Text(), nullable=True),
        sa.Column('follow_up', sa.Text(), nullable=True),
        sa.Column('summary_json', postgresql.JSONB(), server_default='{}', nullable=False),
        sa.Column('approved_by_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('approved_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.CheckConstraint("status IN ('draft', 'approved', 'superseded')", name="check_note_status"),
        sa.UniqueConstraint('encounter_id', 'version', name='uq_clinical_note_encounter_version'),
        schema='mediscribe'
    )
    op.create_index('idx_clinical_notes_encounter_id', 'clinical_notes', ['encounter_id'], schema='mediscribe')

    # 7. Prescriptions
    op.create_table(
        'prescriptions',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('encounter_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.encounters.id', ondelete='CASCADE'), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('status', sa.String(32), nullable=False, server_default='draft'),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('approved_by_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('approved_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.CheckConstraint("status IN ('draft', 'approved', 'superseded')", name="check_prescription_status"),
        sa.UniqueConstraint('encounter_id', 'version', name='uq_prescription_encounter_version'),
        schema='mediscribe'
    )
    op.create_index('idx_prescriptions_encounter_id', 'prescriptions', ['encounter_id'], schema='mediscribe')

    # 8. Prescription Items
    op.create_table(
        'prescription_items',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('prescription_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.prescriptions.id', ondelete='CASCADE'), nullable=False),
        sa.Column('medicine_name', sa.String(255), nullable=False),
        sa.Column('strength', sa.String(64), nullable=True),
        sa.Column('dose', sa.String(64), nullable=True),
        sa.Column('route', sa.String(64), nullable=True),
        sa.Column('frequency', sa.String(64), nullable=True),
        sa.Column('duration', sa.String(64), nullable=True),
        sa.Column('quantity', sa.String(64), nullable=True),
        sa.Column('instructions', sa.Text(), nullable=True),
        sa.Column('has_missing_fields', sa.Boolean(), nullable=False, server_default=sa.text('false')),
        sa.Column('missing_fields_flag', sa.String(255), nullable=True),
        sa.Column('source_segment_ids', postgresql.JSONB(), server_default='[]', nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        schema='mediscribe'
    )

    # 9. Documents
    op.create_table(
        'documents',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('patient_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.patients.id', ondelete='CASCADE'), nullable=False),
        sa.Column('encounter_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.encounters.id', ondelete='SET NULL'), nullable=True),
        sa.Column('storage_key', sa.String(512), nullable=False),
        sa.Column('original_filename', sa.String(255), nullable=False),
        sa.Column('extracted_text', sa.Text(), nullable=True),
        sa.Column('confidence_score', sa.Numeric(5, 2), nullable=True),
        sa.Column('status', sa.String(32), nullable=False, server_default='uploaded'),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.CheckConstraint("status IN ('uploaded', 'processed', 'verified')", name="check_document_status"),
        schema='mediscribe'
    )

    # 10. Audit Logs
    op.create_table(
        'audit_logs',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('mediscribe.users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('action', sa.String(64), nullable=False),
        sa.Column('resource_type', sa.String(64), nullable=False),
        sa.Column('resource_id', sa.String(128), nullable=False),
        sa.Column('ip_address', sa.String(64), nullable=True),
        sa.Column('details_json', postgresql.JSONB(), server_default='{}', nullable=True),
        sa.Column('timestamp', sa.DateTime(timezone=True), server_default=sa.func.now()),
        schema='mediscribe'
    )
    op.create_index('idx_audit_logs_timestamp', 'audit_logs', ['timestamp'], schema='mediscribe')
    op.create_index('idx_audit_logs_user_id', 'audit_logs', ['user_id'], schema='mediscribe')


def downgrade() -> None:
    op.drop_table('audit_logs', schema='mediscribe')
    op.drop_table('documents', schema='mediscribe')
    op.drop_table('prescription_items', schema='mediscribe')
    op.drop_table('prescriptions', schema='mediscribe')
    op.drop_table('clinical_notes', schema='mediscribe')
    op.drop_table('transcripts', schema='mediscribe')
    op.drop_table('audio_assets', schema='mediscribe')
    op.drop_table('encounters', schema='mediscribe')
    op.drop_table('patients', schema='mediscribe')
    op.drop_table('users', schema='mediscribe')
