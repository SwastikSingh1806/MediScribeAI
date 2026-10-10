import os
import psycopg2
from app.core.config import settings


def seed_database():
    print(f"Connecting to database: {settings.DATABASE_URL} ...")
    conn = psycopg2.connect(
        settings.DATABASE_URL,
        connect_timeout=5
    )
    conn.autocommit = True
    cur = conn.cursor()

    seed_path = os.path.join(os.path.dirname(__file__), "../../../database/seed_synthetic.sql")
    schema_path = os.path.join(os.path.dirname(__file__), "../../../database/schema.sql")

    if os.path.exists(schema_path):
        with open(schema_path, "r", encoding="utf-8") as f:
            cur.execute(f.read())
        print("Schema verified/updated.")

    if os.path.exists(seed_path):
        with open(seed_path, "r", encoding="utf-8") as f:
            cur.execute(f.read())
        print("Synthetic seed loaded successfully.")

    cur.execute("SELECT COUNT(*) FROM mediscribe.users;")
    users_count = cur.fetchone()[0]
    cur.execute("SELECT COUNT(*) FROM mediscribe.patients;")
    patients_count = cur.fetchone()[0]
    print(f"Seed complete: {users_count} users, {patients_count} synthetic patients.")

    conn.close()


if __name__ == "__main__":
    seed_database()
