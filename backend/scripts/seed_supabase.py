#!/usr/bin/env python3
"""
MediScribe AI - Backend Seed Forwarder
Forwards execution to root scripts/seed_supabase.py.
"""

import os
import sys

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(CURRENT_DIR, "..", ".."))
SCRIPTS_DIR = os.path.join(ROOT_DIR, "scripts")
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

from seed_supabase import seed_supabase, main  # noqa: E402

if __name__ == "__main__":
    main()
