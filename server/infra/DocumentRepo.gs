/**
 * Saved documents: the JSON lives in a Drive file (FileStore), the revision number in Script Properties (rev_<kind>),
 * and a cache copy (CacheStore) makes reads fast. Calendar.gs reads through here too.
 */
const DocumentRepo = {
  revisions() {
    const all = Config.props().getProperties();
    const revs = {};
    Config.KINDS.forEach((k) => { revs[k] = Number(all['rev_' + k]) || 0; });
    return revs;
  },
  /** The json saved at revision `rev` (cache first, Drive on a miss), or null. */
  read(kind, rev) {
    const cached = CacheStore.get(kind, rev);
    if (cached !== null) return cached;
    const json = FileStore.read(kind);
    if (json !== null) CacheStore.put(kind, rev, json);
    return json;
  },
  /** Save `json` as revision `rev`. The revision is stored last: the data is safe before anybody is told about it. */
  write(kind, json, rev) {
    FileStore.write(kind, json);
    CacheStore.put(kind, rev, json);
    Config.props().setProperty('rev_' + kind, String(rev));
  }
};
