#!/usr/bin/env python3
"""
MediScribe AI - Supabase & PostgreSQL Synthetic Data Seeder
Strict Compliance Rules:
1. ONLY SYNTHETIC DATA. Real patient data is strictly prohibited.
2. All synthetic patients and encounters are explicitly labeled `is_synthetic=True`.
3. Idempotent: can be executed multiple times safely without duplicate key conflicts.
4. Dry-run support: with --dry-run, inspects and simulates transactions then rolls back.
"""

import os
import sys
import argparse
import re
from typing import Dict, Any, List
from sqlalchemy import create_engine, text

# Ensure backend directory is in sys.path
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(CURRENT_DIR, ".."))
BACKEND_DIR = os.path.join(PROJECT_ROOT, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.core.config import settings

# Deterministic Synthetic Users
# Passwords:
#   Doctor: Doctor123! ($2b$12$scOAv5em7hpwrViOv8yrR.eVH7qxFF5VO12pALG/suh9xpNvKr5Ku)
#   Admin:  Admin123!  ($2b$12$Z4REx2Xdi0zQXgTM9RUeu.ooZf7Iq2grt2LLDoDwkda73lpT/lIzG)
SYNTHETIC_USERS = [
    {
        "id": "a0000000-0000-0000-0000-000000000001",
        "email": "doctor@mediscribe.local",
        "hashed_password": "$2b$12$scOAv5em7hpwrViOv8yrR.eVH7qxFF5VO12pALG/suh9xpNvKr5Ku",
        "full_name": "Dr. Sarah Chen, MD",
        "role": "doctor",
        "license_number": "MD-94821",
        "is_active": True
    },
    {
        "id": "a0000000-0000-0000-0000-000000000002",
        "email": "dr.smith@mediscribe.local",
        "hashed_password": "$2b$12$scOAv5em7hpwrViOv8yrR.eVH7qxFF5VO12pALG/suh9xpNvKr5Ku",
        "full_name": "Dr. James Smith, MD",
        "role": "doctor",
        "license_number": "MD-77124",
        "is_active": True
    },
    {
        "id": "a0000000-0000-0000-0000-000000000099",
        "email": "admin@mediscribe.local",
        "hashed_password": "$2b$12$Z4REx2Xdi0zQXgTM9RUeu.ooZf7Iq2grt2LLDoDwkda73lpT/lIzG",
        "full_name": "Clinical Admin",
        "role": "admin",
        "license_number": "ADM-001",
        "is_active": True
    }
]

# Deterministic Synthetic Patients (all labeled is_synthetic=True)
SYNTHETIC_PATIENTS = [
    {
        "id": "b0000000-0000-0000-0000-000000000001",
        "assigned_doctor_id": "a0000000-0000-0000-0000-000000000001",
        "mrn": "MRN-1001",
        "first_name": "Johnathan",
        "last_name": "Doe",
        "date_of_birth": "1982-04-12",
        "gender": "Male",
        "phone": "+1-555-0101",
        "emergency_contact": "Jane Doe (Wife) +1-555-0102",
        "known_allergies": "Reported penicillin (needs verification)",
        "is_synthetic": True
    },
    {
        "id": "b0000000-0000-0000-0000-000000000002",
        "assigned_doctor_id": "a0000000-0000-0000-0000-000000000001",
        "mrn": "MRN-1002",
        "first_name": "Elena",
        "last_name": "Rostova",
        "date_of_birth": "1990-11-23",
        "gender": "Female",
        "phone": "+1-555-0201",
        "emergency_contact": "Alex Rostova (Brother) +1-555-0202",
        "known_allergies": "None documented",
        "is_synthetic": True
    },
    {
        "id": "b0000000-0000-0000-0000-000000000003",
        "assigned_doctor_id": "a0000000-0000-0000-0000-000000000001",
        "mrn": "MRN-1003",
        "first_name": "Rajesh",
        "last_name": "Kumar",
        "date_of_birth": "1975-08-30",
        "gender": "Male",
        "phone": "+1-555-0301",
        "emergency_contact": "Priya Kumar (Spouse) +1-555-0302",
        "known_allergies": "Sulfa drugs (confirmed anaphylaxis)",
        "is_synthetic": True
    },
    {
        "id": "b0000000-0000-0000-0000-000000000004",
        "assigned_doctor_id": "a0000000-0000-0000-0000-000000000001",
        "mrn": "MRN-1004",
        "first_name": "Maria",
        "last_name": "Gonzalez",
        "date_of_birth": "1988-01-15",
        "gender": "Female",
        "phone": "+1-555-0401",
        "emergency_contact": "Carlos Gonzalez (Father) +1-555-0402",
        "known_allergies": "Reported mild aspirin rash",
        "is_synthetic": True
    },
    {
        "id": "b0000000-0000-0000-0000-000000000005",
        "assigned_doctor_id": "a0000000-0000-0000-0000-000000000001",
        "mrn": "MRN-1005",
        "first_name": "David",
        "last_name": "Miller",
        "date_of_birth": "1963-06-05",
        "gender": "Male",
        "phone": "+1-555-0501",
        "emergency_contact": "Mary Miller (Daughter) +1-555-0502",
        "known_allergies": "Latex (reported contact dermatitis)",
        "is_synthetic": True
    },
    # Isolated Patient for Doctor B (Dr. James Smith) to test per-doctor authorization
    {
        "id": "b0000000-0000-0000-0000-000000000006",
        "assigned_doctor_id": "a0000000-0000-0000-0000-000000000002",
        "mrn": "MRN-2001",
        "first_name": "Arthur",
        "last_name": "Pendelton",
        "date_of_birth": "1955-03-14",
        "gender": "Male",
        "phone": "+1-555-0601",
        "emergency_contact": "Emily Pendelton +1-555-0602",
        "known_allergies": "None reported",
        "is_synthetic": True
    }
]

# Deterministic Synthetic Encounters
SYNTHETIC_ENCOUNTERS = [
    {
        "id": "c0000000-0000-0000-0000-000000000001",
        "patient_id": "b0000000-0000-0000-0000-000000000001",
        "doctor_id": "a0000000-0000-0000-0000-000000000001",
        "consent_status": "granted",
        "status": "completed",
        "is_synthetic": True
    },
    {
        "id": "c0000000-0000-0000-0000-000000000002",
        "patient_id": "b0000000-0000-0000-0000-000000000002",
        "doctor_id": "a0000000-0000-0000-0000-000000000001",
        "consent_status": "granted",
        "status": "in_progress",
        "is_synthetic": True
    },
    {
        "id": "c0000000-0000-0000-0000-000000000003",
        "patient_id": "b0000000-0000-0000-0000-000000000003",
        "doctor_id": "a0000000-0000-0000-0000-000000000001",
        "consent_status": "pending",
        "status": "scheduled",
        "is_synthetic": True
    }
]


def seed_supabase(database_url: str = None, dry_run: bool = False):
    target_url = database_url or settings.DATABASE_URL
    masked_url = re.sub(r":([^:@]+)@", r":***@", target_url)

    print("==========================================================")
    print(" MediScribe AI - Synthetic Seed Pipeline (Supabase / PG)  ")
    print("==========================================================")
    print(f"Target Database: {masked_url}")
    print(f"Dry-Run Mode:   {'ENABLED (no changes will be committed)' if dry_run else 'DISABLED (live write)'}")
    print("Safety Check:   ALL records are strictly synthetic and labeled is_synthetic=True.")
    print("----------------------------------------------------------")

    connect_args = {
        "options": f"-csearch_path={settings.DB_SCHEMA},public",
        "connect_timeout": 15
    }
    if "supabase.co" in target_url or "pooler.supabase.com" in target_url or "sslmode=require" in target_url:
        connect_args["sslmode"] = "require"

    engine = create_engine(
        target_url,
        connect_args=connect_args,
        pool_pre_ping=True
    )

    with engine.connect() as conn:
        trans = conn.begin()
        try:
            # 1. Ensure Schema
            conn.execute(text("CREATE SCHEMA IF NOT EXISTS mediscribe;"))
            conn.execute(text("SET search_path TO mediscribe, public;"))

            # 2. Upsert Users
            users_count = 0
            for u in SYNTHETIC_USERS:
                stmt = text("""
                    INSERT INTO mediscribe.users (id, email, hashed_password, full_name, role, license_number, is_active)
                    VALUES (:id, :email, :hashed_password, :full_name, :role, :license_number, :is_active)
                    ON CONFLICT (id) DO UPDATE SET
                        email = EXCLUDED.email,
                        full_name = EXCLUDED.full_name,
                        role = EXCLUDED.role,
                        license_number = EXCLUDED.license_number,
                        is_active = EXCLUDED.is_active;
                """)
                conn.execute(stmt, u)
                users_count += 1
            print(f"-> Users upserted: {users_count} synthetic accounts.")

            # 3. Upsert Patients
            patients_count = 0
            for p in SYNTHETIC_PATIENTS:
                stmt = text("""
                    INSERT INTO mediscribe.patients (id, assigned_doctor_id, mrn, first_name, last_name, date_of_birth, gender, phone, emergency_contact, known_allergies, is_synthetic)
                    VALUES (:id, :assigned_doctor_id, :mrn, :first_name, :last_name, :date_of_birth, :gender, :phone, :emergency_contact, :known_allergies, :is_synthetic)
                    ON CONFLICT (id) DO UPDATE SET
                        assigned_doctor_id = EXCLUDED.assigned_doctor_id,
                        mrn = EXCLUDED.mrn,
                        first_name = EXCLUDED.first_name,
                        last_name = EXCLUDED.last_name,
                        phone = EXCLUDED.phone,
                        known_allergies = EXCLUDED.known_allergies,
                        is_synthetic = EXCLUDED.is_synthetic;
                """)
                conn.execute(stmt, p)
                patients_count += 1
            print(f"-> Patients upserted: {patients_count} synthetic profiles (is_synthetic=True).")

            # 4. Upsert Encounters
            encounters_count = 0
            for e in SYNTHETIC_ENCOUNTERS:
                stmt = text("""
                    INSERT INTO mediscribe.encounters (id, patient_id, doctor_id, consent_status, status, is_synthetic)
                    VALUES (:id, :patient_id, :doctor_id, :consent_status, :status, :is_synthetic)
                    ON CONFLICT (id) DO UPDATE SET
                        consent_status = EXCLUDED.consent_status,
                        status = EXCLUDED.status,
                        is_synthetic = EXCLUDED.is_synthetic;
                """)
                conn.execute(stmt, e)
                encounters_count += 1
            print(f"-> Encounters upserted: {encounters_count} synthetic clinical visits (is_synthetic=True).")

            # 5. Verify database counts
            u_total = conn.execute(text("SELECT COUNT(*) FROM mediscribe.users")).scalar()
            p_total = conn.execute(text("SELECT COUNT(*) FROM mediscribe.patients WHERE is_synthetic = true")).scalar()
            e_total = conn.execute(text("SELECT COUNT(*) FROM mediscribe.encounters WHERE is_synthetic = true")).scalar()

            print("----------------------------------------------------------")
            print(f"Post-Seed Verification: {u_total} users, {p_total} synthetic patients, {e_total} synthetic encounters.")

            if dry_run:
                trans.rollback()
                print("\n[DRY RUN COMPLETE]: All operations verified successfully. Transaction rolled back.")
            else:
                trans.commit()
                print("\n[SEED COMMITTED]: Synthetic database seeding completed successfully.")

        except Exception as e:
            trans.rollback()
            print(f"\n[SEED FAILED]: Transaction rolled back. Error: {str(e)}")
            raise


def main():
    parser = argparse.ArgumentParser(description="MediScribe AI - Synthetic Data Seeder")
    parser.add_argument("--database-url", type=str, default=None, help="Database connection URL (defaults to settings.DATABASE_URL)")
    parser.add_argument("--dry-run", action="store_true", help="Execute in dry-run mode without committing changes")
    args = parser.parse_args()

    seed_supabase(database_url=args.database_url, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
