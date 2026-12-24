import argparse
import psycopg2
# pyrefly: ignore [missing-import]
from app.core.config import settings


def cleanup_duplicates(dry_run: bool = True):
    print(f"Connecting to database: {settings.DATABASE_URL} ...")
    conn = psycopg2.connect(settings.DATABASE_URL)
    conn.autocommit = True
    cur = conn.cursor()

    cur.execute("SET search_path TO mediscribe, public;")

    cur.execute("SELECT COUNT(*) FROM mediscribe.encounters;")
    initial_count = cur.fetchone()[0]
    print(f"Initial total encounters count: {initial_count}")

    # Find duplicate / orphan encounters that have no transcripts, notes, prescriptions, or audio
    cur.execute("""
        SELECT e.id, e.patient_id, p.mrn, p.first_name, p.last_name, e.encounter_date, e.consent_status, e.status
        FROM mediscribe.encounters e
        JOIN mediscribe.patients p ON e.patient_id = p.id
        WHERE NOT EXISTS (SELECT 1 FROM mediscribe.transcripts t WHERE t.encounter_id = e.id)
          AND NOT EXISTS (SELECT 1 FROM mediscribe.clinical_notes cn WHERE cn.encounter_id = e.id)
          AND NOT EXISTS (SELECT 1 FROM mediscribe.prescriptions rx WHERE rx.encounter_id = e.id)
          AND NOT EXISTS (SELECT 1 FROM mediscribe.audio_assets a WHERE a.encounter_id = e.id)
          -- Keep at least the scheduled baseline or one per patient if needed, but remove repeated duplicate creations
          AND e.id NOT IN (
              'c0000000-0000-0000-0000-000000000001',
              'c0000000-0000-0000-0000-000000000002',
              'c0000000-0000-0000-0000-000000000003'
          )
        ORDER BY e.encounter_date DESC;
    """)

    candidates = cur.fetchall()
    print(f"\nFound {len(candidates)} orphan duplicate encounter(s) without attached clinical data.")

    if len(candidates) > 0:
        print("\nIdentified duplicates:")
        for row in candidates[:10]:
            print(f"  - ID: {row[0]} | Patient: {row[3]} {row[4]} ({row[2]}) | Date: {row[5]} | Consent: {row[6]} | Status: {row[7]}")
        if len(candidates) > 10:
            print(f"  ... and {len(candidates) - 10} more.")

    if dry_run:
        print("\n[DRY RUN MODE]: No records were deleted. Run with --apply to remove duplicate encounters.")
        projected_count = initial_count - len(candidates)
        print(f"Projected count after cleanup: {projected_count}")
    else:
        if len(candidates) > 0:
            ids_to_delete = [str(r[0]) for r in candidates]
            cur.execute("""
                DELETE FROM mediscribe.encounters 
                WHERE id = ANY(%s::uuid[]);
            """, (ids_to_delete,))
            deleted_count = cur.rowcount
            print(f"\n[APPLIED]: Successfully deleted {deleted_count} duplicate encounter(s).")
        else:
            print("\n[APPLIED]: No duplicates to delete.")

        cur.execute("SELECT COUNT(*) FROM mediscribe.encounters;")
        final_count = cur.fetchone()[0]
        print(f"Final total encounters count: {final_count}")

    conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Clean up duplicate encounters safely.")
    parser.add_argument("--apply", action="store_true", help="Apply deletion (default is dry-run)")
    args = parser.parse_args()

    cleanup_duplicates(dry_run=not args.apply)
