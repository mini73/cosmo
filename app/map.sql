CREATE TABLE IF NOT EXISTS map_layout(id integer PRIMARY KEY CHECK(id=1),generation integer NOT NULL,previous integer,sequence integer NOT NULL);
INSERT INTO map_layout VALUES(1,1,NULL,1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS map_position(
 node uuid NOT NULL,layout integer NOT NULL,x double precision NOT NULL,y double precision NOT NULL,z double precision NOT NULL,
 PRIMARY KEY(node,layout));
CREATE TABLE IF NOT EXISTS map_edge(
 source uuid NOT NULL,target uuid NOT NULL,kind text NOT NULL,source_version uuid NOT NULL,target_version uuid NOT NULL,
 generation integer NOT NULL,block integer NOT NULL,reason text NOT NULL,method text NOT NULL,calculation text NOT NULL,
 PRIMARY KEY(source,target,kind,source_version,target_version,generation,block));
CREATE OR REPLACE FUNCTION add_map_position(node_id uuid,layout_id integer) RETURNS void LANGUAGE sql AS $$
 INSERT INTO map_position SELECT node_id,layout_id,
 (get_byte(d,0)-127.5)/12,(get_byte(d,1)-127.5)/12,(get_byte(d,2)-127.5)/12
 FROM (SELECT decode(md5(node_id::text||':'||layout_id::text),'hex') d)s ON CONFLICT DO NOTHING
$$;
CREATE OR REPLACE FUNCTION map_new_node() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM add_map_position(NEW.id,generation) FROM map_layout WHERE id=1 FOR SHARE;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER map_document AFTER INSERT ON document FOR EACH ROW EXECUTE FUNCTION map_new_node();
CREATE OR REPLACE TRIGGER map_link AFTER INSERT ON collected_link FOR EACH ROW EXECUTE FUNCTION map_new_node();
SELECT add_map_position(n.id,l.generation) FROM (SELECT id FROM document UNION SELECT id FROM collected_link)n CROSS JOIN map_layout l
 WHERE NOT EXISTS(SELECT 1 FROM map_position p WHERE p.node=n.id AND p.layout=l.generation);
CREATE OR REPLACE FUNCTION map_references(ver uuid,gen integer,blocks jsonb) RETURNS void LANGUAGE sql AS $$
 INSERT INTO map_edge(source,target,kind,source_version,target_version,generation,block,reason,method,calculation)
 SELECT DISTINCT sv.document_id,target.document_id,'reference',ver,target.id,gen,b.i,b.val->>'text','명시 문서 링크','ref-1'
 FROM original_version sv CROSS JOIN jsonb_array_elements(blocks) WITH ORDINALITY b(val,i)
 CROSS JOIN LATERAL regexp_matches(b.val->>'text','\[\[([^][\n]+)\]\]','g') m
 JOIN LATERAL (SELECT min(v.document_id::text)::uuid document_id FROM original_version v WHERE normalize(v.name, NFC)=normalize(m[1], NFC) AND v.trashed_at IS NULL
               HAVING count(DISTINCT v.document_id)=1) match ON true
 JOIN LATERAL (SELECT id,document_id FROM original_version WHERE document_id=match.document_id ORDER BY created DESC,id DESC LIMIT 1) target ON true
 WHERE sv.id=ver AND target.document_id<>sv.document_id ON CONFLICT DO NOTHING
$$;
CREATE OR REPLACE FUNCTION map_extract_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM map_references(NEW.version,NEW.generation,NEW.result->'blocks'); RETURN NEW; END $$;
CREATE OR REPLACE TRIGGER map_extract AFTER INSERT ON extraction FOR EACH ROW EXECUTE FUNCTION map_extract_trigger();
SELECT map_references(version,generation,result->'blocks') FROM extraction WHERE result::text LIKE '%[[%';

CREATE TABLE IF NOT EXISTS map_relation_snapshot(
 id integer PRIMARY KEY CHECK(id=1), signature text NOT NULL
);
