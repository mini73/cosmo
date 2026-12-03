from pathlib import Path
import psycopg

def connect():
    return psycopg.connect(host="db", dbname="postgres", user="postgres",
                           password=Path("/run/secrets/db_password").read_text().strip(),
                           connect_timeout=3)

def initialize():
    with connect() as db:
        # Keep startup DDL outside blob maintenance and worker transactions.
        db.execute("SELECT pg_advisory_xact_lock(901101,1)")
        db.execute("SELECT pg_advisory_xact_lock(901101,2)")
        db.execute("""CREATE TABLE IF NOT EXISTS owner (
            id integer PRIMARY KEY CHECK(id=1), password text, setup_hash text, expires timestamptz,
            failures integer NOT NULL DEFAULT 0, blocked_until timestamptz,
            session_hash text, last_seen timestamptz)""")
        db.execute("INSERT INTO owner(id) VALUES (1) ON CONFLICT DO NOTHING")
        db.execute("CREATE TABLE IF NOT EXISTS heartbeat(id integer PRIMARY KEY, seen timestamptz NOT NULL)")
        db.execute("ALTER TABLE heartbeat ADD COLUMN IF NOT EXISTS pdf_tool_ready boolean NOT NULL DEFAULT false")
        db.execute("""CREATE TABLE IF NOT EXISTS intake_batch (
            key text PRIMARY KEY, manifest jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now())""")
        db.execute("""CREATE TABLE IF NOT EXISTS document(id uuid PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS original_version(
                id uuid PRIMARY KEY, document_id uuid NOT NULL REFERENCES document,
                sha text NOT NULL, name text NOT NULL, size bigint NOT NULL,
                created timestamptz NOT NULL DEFAULT now());
            CREATE INDEX IF NOT EXISTS version_sha ON original_version(sha);
            CREATE TABLE IF NOT EXISTS capture(
                batch text REFERENCES intake_batch, file_key text,
                version uuid NOT NULL REFERENCES original_version,
                name text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY(batch,file_key));
            CREATE TABLE IF NOT EXISTS extract_job(
                id uuid PRIMARY KEY, version uuid NOT NULL REFERENCES original_version,
                status text NOT NULL DEFAULT 'queued')""")
        db.execute("""CREATE TABLE IF NOT EXISTS original_check(
            sha text PRIMARY KEY, state text NOT NULL, checked timestamptz NOT NULL DEFAULT now())""")
        db.execute("ALTER TABLE capture ADD COLUMN IF NOT EXISTS relative_path text")
        db.execute("""CREATE TABLE IF NOT EXISTS collected_link(id uuid PRIMARY KEY,url text NOT NULL,
            normalized text NOT NULL,created timestamptz NOT NULL DEFAULT now());
            CREATE TABLE IF NOT EXISTS link_attempt(id bigserial PRIMARY KEY,link uuid REFERENCES collected_link,
            raw bytea,title text,paragraphs jsonb,error text,created timestamptz NOT NULL DEFAULT now());
            CREATE TABLE IF NOT EXISTS link_note(id bigserial PRIMARY KEY,link uuid REFERENCES collected_link,
            body text NOT NULL,created timestamptz NOT NULL DEFAULT now())""")
        db.execute("""ALTER TABLE extract_job ADD COLUMN IF NOT EXISTS token uuid,
            ADD COLUMN IF NOT EXISTS expires timestamptz,ADD COLUMN IF NOT EXISTS generation integer NOT NULL DEFAULT 1;
            CREATE TABLE IF NOT EXISTS extraction(version uuid REFERENCES original_version,
            generation integer, result jsonb NOT NULL,PRIMARY KEY(version,generation))""")
        db.execute("ALTER TABLE original_version ADD COLUMN IF NOT EXISTS trashed_at timestamptz")
        db.execute("ALTER TABLE original_version ADD COLUMN IF NOT EXISTS declared_mime text")
        db.execute(Path(__file__).with_name("search.sql").read_text())
        db.execute(Path(__file__).with_name("map.sql").read_text())
        db.execute(Path(__file__).with_name("planner.sql").read_text())
        db.execute(Path(__file__).with_name("retention.sql").read_text())
