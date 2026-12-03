CREATE TABLE IF NOT EXISTS planner_source(version uuid PRIMARY KEY REFERENCES original_version,
 allowed boolean NOT NULL, last_generation integer NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS proposal(
 id uuid PRIMARY KEY,version uuid NOT NULL REFERENCES original_version,generation integer NOT NULL,
 fingerprint text NOT NULL,origin text NOT NULL,facts jsonb NOT NULL, draft jsonb NOT NULL,
 state text NOT NULL DEFAULT 'discovered',revision integer NOT NULL DEFAULT 1, created timestamptz NOT NULL DEFAULT now(),
 UNIQUE(version,fingerprint));
CREATE TABLE IF NOT EXISTS planner_item(
 id uuid PRIMARY KEY,proposal uuid UNIQUE REFERENCES proposal,fields jsonb NOT NULL,revision integer NOT NULL DEFAULT 1,
 removed boolean NOT NULL DEFAULT false,created timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS planner_action(key uuid PRIMARY KEY, fingerprint text NOT NULL,item uuid NOT NULL REFERENCES planner_item);
CREATE TABLE IF NOT EXISTS planner_approval(proposal uuid PRIMARY KEY REFERENCES proposal,item uuid UNIQUE REFERENCES planner_item,
 revision integer NOT NULL,confirmed jsonb NOT NULL,created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS planner_chat(id bigserial PRIMARY KEY,domain text NOT NULL,question text NOT NULL,
 response text NOT NULL,proposal uuid REFERENCES proposal, created timestamptz DEFAULT now());
