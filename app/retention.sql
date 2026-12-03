ALTER TABLE collected_link ADD COLUMN IF NOT EXISTS trashed_at timestamptz;
CREATE TABLE IF NOT EXISTS deletion_job(
 target uuid PRIMARY KEY,state text NOT NULL CHECK(state IN ('queued','cleanup','done')),
 blobs text[] NOT NULL DEFAULT '{}', created timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS deleted_source(id uuid PRIMARY KEY);
CREATE OR REPLACE VIEW visible_version AS
 WITH RECURSIVE hidden(id) AS (
 SELECT id FROM original_version WHERE trashed_at IS NOT NULL
 UNION SELECT d.version FROM hidden h JOIN ai_record a ON a.sources @> jsonb_build_array(jsonb_build_object('version',h.id::text))
 JOIN derived_source d ON d.record=a.id)
 SELECT v.* FROM original_version v WHERE NOT EXISTS(SELECT 1 FROM hidden h WHERE h.id=v.id);
CREATE TABLE IF NOT EXISTS rebuild_queue(id uuid PRIMARY KEY,link boolean NOT NULL);
ALTER TABLE proposal ALTER COLUMN version DROP NOT NULL;
