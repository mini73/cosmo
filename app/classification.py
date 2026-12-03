"""Apply owner rules both at extraction completion and when publishing model labels."""


def label_policy(db, version):
    row = db.execute("SELECT fields FROM annotations WHERE version=%s", (version,)).fetchone()
    fields = row[0] if row else {}
    aliases = dict(db.execute("SELECT alias,canonical FROM tag_alias"))
    canonical = lambda name: aliases.get(name, name)
    pinned = {canonical(name) for name in fields.get("classification", [])}
    excluded = {canonical(name) for name in fields.get("excluded", [])}
    rules = db.execute("""SELECT label,excluded,reason FROM classification_rule WHERE
        (scope='document' AND owner_version=%s) OR (scope='classification' AND match_class=ANY(%s::text[]))
        ORDER BY id""", (version, fields.get("classification", [])))
    labels = {}
    for name, deny, reason in rules:
        if deny:
            excluded.add(canonical(name))
        else:
            labels[canonical(name)] = ("rule",reason)
    return aliases, pinned, excluded, labels


def store_labels(db, version, generation, suggestions=()):
    aliases, pinned, excluded, labels = label_policy(db, version)
    for name, quote in suggestions:
        labels.setdefault(aliases.get(name,name), ("ai",quote))
    db.execute("DELETE FROM suggested_label WHERE version=%s AND generation=%s",(version,generation))
    for label, (origin, reason) in labels.items():
        if label not in pinned | excluded:
            db.execute("INSERT INTO suggested_label VALUES(%s,%s,%s,%s,%s)",(version,generation,label,origin,reason))


def refresh_labels(db, version, match_class=None):
    jobs = db.execute("""SELECT j.version,j.generation FROM extract_job j
        LEFT JOIN annotations a ON a.version=j.version
        WHERE j.status IN ('partial','ready') AND
        (j.version=%s OR (%s::text IS NOT NULL AND (a.fields->'classification') ? %s))
        ORDER BY j.version FOR UPDATE OF j""", (version, match_class, match_class)).fetchall()
    for owner, gen in jobs:
        suggestions = db.execute("""SELECT label,reason FROM suggested_label
            WHERE version=%s AND generation=%s AND origin='ai'""", (owner, gen)).fetchall()
        store_labels(db, owner, gen, suggestions)
