#!/usr/bin/env python3
"""
Secure server-side administrator provisioning CLI for MediScribe AI.

Public users cannot self-register as administrators. Run this script on the
backend host with database access:

    python backend/scripts/provision_admin.py

Or supply values via environment variables (no hardcoded passwords in code):
    ADMIN_EMAIL, ADMIN_FULL_NAME, ADMIN_PASSWORD
Pass --rotate-password to update an existing administrator's password.
"""

import argparse
import getpass
import os
import sys
import uuid

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.core.security import get_password_hash, record_audit
from app.db.models import User
from app.db.session import SessionLocal


def _validate_password(password: str) -> None:
    if len(password) < 12:
        raise ValueError("Administrator password must be at least 12 characters long.")
    if password.isalpha() or password.isdigit():
        raise ValueError("Administrator password must mix letters with digits or symbols.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Provision a MediScribe AI administrator account.")
    parser.add_argument("--rotate-password", action="store_true", help="Rotate password if admin already exists.")
    parser.add_argument("--enable-mfa", action="store_true", help="Enable MFA/OTP on the provisioned admin account.")
    args = parser.parse_args()

    email = (os.getenv("ADMIN_EMAIL") or input("Administrator email: ")).strip().lower()
    if "@" not in email:
        print("Error: valid email address is required.", file=sys.stderr)
        return 1

    full_name = (os.getenv("ADMIN_FULL_NAME") or input("Administrator full name: ")).strip()
    if len(full_name) < 2:
        print("Error: full name is required.", file=sys.stderr)
        return 1

    password = os.getenv("ADMIN_PASSWORD") or getpass.getpass("Administrator password (min 12 chars): ")
    try:
        _validate_password(password)
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    db = SessionLocal()
    try:
        existing = db.query(User).filter(User.email.ilike(email)).first()
        if existing:
            if not args.rotate_password:
                print(f"Error: user '{email}' already exists. Re-run with --rotate-password to update.", file=sys.stderr)
                return 1
            if existing.role != "admin":
                print(f"Error: user '{email}' exists with role '{existing.role}', refusing implicit promotion.", file=sys.stderr)
                return 1
            existing.hashed_password = get_password_hash(password)
            if args.enable_mfa:
                existing.mfa_enabled = True
            db.commit()
            record_audit(
                db=db,
                user=None,
                action="ADMIN_PASSWORD_ROTATED_CLI",
                resource_type="USER",
                resource_id=str(existing.id),
                details={"email": email, "mfa_enabled": existing.mfa_enabled},
            )
            print(f"Rotated password for administrator '{email}'.")
            return 0

        admin = User(
            id=uuid.uuid4(),
            email=email,
            hashed_password=get_password_hash(password),
            full_name=full_name,
            role="admin",
            is_active=True,
            is_verified=True,
            approval_status="approved",
            mfa_enabled=bool(args.enable_mfa),
            can_access_clinical_records=False,  # Explicit least-privilege default
        )
        db.add(admin)
        db.commit()
        db.refresh(admin)

        record_audit(
            db=db,
            user=None,
            action="ADMIN_PROVISIONED_CLI",
            resource_type="USER",
            resource_id=str(admin.id),
            details={"email": email, "mfa_enabled": admin.mfa_enabled, "can_access_clinical_records": False},
        )
        print(f"Provisioned administrator '{email}' (id={admin.id}, clinical_access=False, mfa={admin.mfa_enabled}).")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
