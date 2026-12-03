CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE IF NOT EXISTS annotations(
    version uuid PRIMARY KEY REFERENCES original_version,
    revision integer NOT NULL, fields jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS edit_history(
    version uuid REFERENCES original_version, revision integer NOT NULL,
    before_value jsonb NOT NULL, after_value jsonb NOT NULL,
    actor text NOT NULL DEFAULT 'owner', changed timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(version,revision)
);
CREATE TABLE IF NOT EXISTS search_passage(
    source uuid NOT NULL, generation bigint NOT NULL, block integer NOT NULL,
    kind text NOT NULL, body text NOT NULL, anchor jsonb NOT NULL DEFAULT '{}',
    PRIMARY KEY(source,kind,block)
);
CREATE INDEX IF NOT EXISTS passage_words_nfc ON search_passage USING gin(lower(normalize(body, NFC)) gin_trgm_ops);
DROP INDEX IF EXISTS passage_words;
CREATE TABLE IF NOT EXISTS search_feedback(
    id bigserial PRIMARY KEY, query text NOT NULL, source uuid NOT NULL,
    judgement text NOT NULL CHECK(judgement IN ('wrong','correct')), created timestamptz DEFAULT now()
);
CREATE OR REPLACE FUNCTION refresh_file_index(s uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e extraction; a jsonb; v original_version;
BEGIN
    SELECT * INTO v FROM original_version WHERE id=s FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    SELECT fields INTO a FROM annotations WHERE version=s;
    SELECT * INTO e FROM extraction WHERE version=s AND result->>'status' IN ('partial','ready')
        ORDER BY generation DESC LIMIT 1;
    DELETE FROM search_passage WHERE source=s;
    INSERT INTO search_passage(source,generation,block,kind,body) VALUES(s,coalesce(e.generation,0),0,'name',v.name);
    INSERT INTO search_passage(source,generation,block,kind,body)
        SELECT s,coalesce(e.generation,0),0,key,value FROM jsonb_each_text(a)
        WHERE key IN ('title','tags','classification','note','summary','ocr','topics','courses','projects','document_kind','bundles') AND value<>'';
    INSERT INTO search_passage(source,generation,block,kind,body,anchor)
        SELECT s,e.generation,b.i,'body',b.val->>'text',coalesce(b.val->'anchor','{}')
        FROM jsonb_array_elements(e.result->'blocks') WITH ORDINALITY b(val,i)
        WHERE coalesce(b.val->>'text','')<>'';
END $$;
CREATE OR REPLACE FUNCTION index_version_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME='original_version' THEN PERFORM refresh_file_index(NEW.id);
    ELSE PERFORM refresh_file_index(NEW.version); END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER index_new_original AFTER INSERT ON original_version FOR EACH ROW EXECUTE FUNCTION index_version_trigger();
CREATE OR REPLACE TRIGGER index_new_extraction AFTER INSERT ON extraction FOR EACH ROW EXECUTE FUNCTION index_version_trigger();
CREATE OR REPLACE TRIGGER index_annotation AFTER INSERT OR UPDATE ON annotations FOR EACH ROW EXECUTE FUNCTION index_version_trigger();
SELECT refresh_file_index(v.id) FROM original_version v WHERE NOT EXISTS(
    SELECT 1 FROM search_passage s WHERE s.source=v.id AND s.kind='name');
CREATE OR REPLACE FUNCTION refresh_link_index(s uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE snapshot link_attempt;
BEGIN
    PERFORM id FROM collected_link WHERE id=s FOR UPDATE;
    SELECT * INTO snapshot FROM link_attempt WHERE link=s AND raw IS NOT NULL ORDER BY id DESC LIMIT 1;
    DELETE FROM search_passage WHERE source=s;
    INSERT INTO search_passage(source,generation,block,kind,body)
      SELECT s,coalesce(snapshot.id,0),0,'url',url FROM collected_link WHERE id=s;
    IF snapshot.id IS NOT NULL THEN
      INSERT INTO search_passage(source,generation,block,kind,body) VALUES(s,snapshot.id,0,'title',coalesce(snapshot.title,''));
      INSERT INTO search_passage(source,generation,block,kind,body)
        SELECT s,snapshot.id,i,'paragraph',p FROM jsonb_array_elements_text(snapshot.paragraphs) WITH ORDINALITY b(p,i);
    END IF;
    INSERT INTO search_passage(source,generation,block,kind,body)
      SELECT s,0,row_number() OVER (ORDER BY id),'link_note',body FROM link_note WHERE link=s;
END $$;
CREATE OR REPLACE FUNCTION index_link_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME='collected_link' THEN PERFORM refresh_link_index(NEW.id);
    ELSE PERFORM refresh_link_index(NEW.link); END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER index_link AFTER INSERT ON collected_link FOR EACH ROW EXECUTE FUNCTION index_link_trigger();
CREATE OR REPLACE TRIGGER index_snapshot AFTER INSERT ON link_attempt FOR EACH ROW EXECUTE FUNCTION index_link_trigger();
CREATE OR REPLACE TRIGGER index_link_note AFTER INSERT ON link_note FOR EACH ROW EXECUTE FUNCTION index_link_trigger();
SELECT refresh_link_index(id) FROM collected_link l WHERE NOT EXISTS(SELECT 1 FROM search_passage WHERE source=l.id AND kind='url');
CREATE EXTENSION IF NOT EXISTS vector;
CREATE SEQUENCE IF NOT EXISTS passage_epoch;
ALTER TABLE search_passage ADD COLUMN IF NOT EXISTS epoch bigint NOT NULL DEFAULT nextval('passage_epoch');
CREATE UNIQUE INDEX IF NOT EXISTS passage_identity ON search_passage(epoch);
CREATE TABLE IF NOT EXISTS passage_vector(epoch bigint REFERENCES search_passage(epoch) ON DELETE CASCADE,
 model text NOT NULL,embedding vector(384) NOT NULL,PRIMARY KEY(epoch,model));
CREATE TABLE IF NOT EXISTS tag_alias(alias text PRIMARY KEY,canonical text NOT NULL);
CREATE TABLE IF NOT EXISTS classification_rule(
 id bigserial PRIMARY KEY, owner_version uuid NOT NULL REFERENCES original_version,
 scope text NOT NULL CHECK(scope IN ('document','classification')), match_class text NOT NULL,
 label text NOT NULL, excluded boolean NOT NULL, reason text NOT NULL, created timestamptz DEFAULT now(),
 UNIQUE(owner_version,scope,match_class,label)
);
CREATE TABLE IF NOT EXISTS assistant_settings(id integer PRIMARY KEY CHECK(id=1), paused boolean NOT NULL DEFAULT false,
 policy_revision bigint NOT NULL DEFAULT 1);
INSERT INTO assistant_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ai_permission(version uuid REFERENCES original_version,generation integer NOT NULL,
 purpose text NOT NULL,material text NOT NULL,background boolean NOT NULL,allowed boolean NOT NULL,
 PRIMARY KEY(version,generation,purpose,material,background));
CREATE TABLE IF NOT EXISTS ai_record(id uuid PRIMARY KEY,created timestamptz NOT NULL DEFAULT now(),
 purpose text NOT NULL,question text NOT NULL,model text NOT NULL,policy_revision bigint NOT NULL,
 sources jsonb NOT NULL,answer jsonb NOT NULL,cache_key text NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS derived_source(version uuid PRIMARY KEY REFERENCES original_version,record uuid NOT NULL REFERENCES ai_record);
CREATE TABLE IF NOT EXISTS ai_run(
 id uuid PRIMARY KEY, status text NOT NULL, priority integer NOT NULL, purpose text NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), completed timestamptz
);
ALTER TABLE assistant_settings ADD COLUMN IF NOT EXISTS wait_reason text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS suggested_label(version uuid REFERENCES original_version, generation integer NOT NULL,
 label text NOT NULL,origin text NOT NULL,reason text NOT NULL,PRIMARY KEY(version,generation,label));
ALTER TABLE ai_run ADD COLUMN IF NOT EXISTS request_key text;
CREATE UNIQUE INDEX IF NOT EXISTS ai_run_request_key ON ai_run(request_key);
ALTER TABLE ai_run ADD COLUMN IF NOT EXISTS dispatches integer NOT NULL DEFAULT 0;
UPDATE ai_run SET status='interrupted',completed=now() WHERE status IN ('queued','running');
