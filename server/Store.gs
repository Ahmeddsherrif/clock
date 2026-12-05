/**
 * Saved data. Three kinds per user (config = everything set up, running = running timers, done = today's checked-off events).
 * JSON lives in a Drive file, the revision number in Script Properties (rev_<kind>), a cache copy makes reads fast.
 * A push carries the revision it was based on; if someone else saved in between it is refused and their copy is sent back,
 * the page merges and sends again. Nothing is lost.
 */
const Store = {
  KINDS: ['config', 'running', 'done'],
  MAX_JSON: 8 * 1024 * 1024,
  MAX_PUSHES: 10,
  LOCK_MS: 20000,
  WATCH_MS: 20000,       // how long a watch request is held open
  WATCH_STEP_MS: 250,    // how often it looks at the cache
  CACHE_TTL: 21600,
  CACHE_CHUNK: 30000,

  props_() { return PropertiesService.getScriptProperties(); },

  /** Current revisions. A poll with nothing new costs one cache read (no Script Properties scan); the cache is only a speed-up. */
  revisions() {
    try {
      const c = CacheService.getScriptCache().get('revs');
      if (c) { const r = JSON.parse(c); if (this.KINDS.every((k) => typeof r[k] === 'number')) return r; }
    } catch (e) { /* fall through */ }
    const props = this.props_(), revs = {};
    this.KINDS.forEach((k) => { revs[k] = Number(props.getProperty('rev_' + k)) || 0; });
    this.cacheRevs_(revs);
    return revs;
  },
  cacheRevs_(revs) {
    try { CacheService.getScriptCache().put('revs', JSON.stringify(revs), this.CACHE_TTL); } catch (e) { /* ignore */ }
  },

  /** The json saved at revision `rev` (cache first, Drive on a miss), or null. Calendar.gs reads through here too. */
  read(kind, rev) {
    const cached = this.cacheGet_(kind, rev);
    if (cached !== null) return cached;
    const file = this.file_(kind);
    const json = file ? file.getBlob().getDataAsString('UTF-8') : null;
    if (json !== null) this.cachePut_(kind, rev, json);
    return json;
  },

  /**
   * Readers are told FIRST (data + revision go to the cache, so watching machines wake up at once), then the Drive file and the
   * revision property follow. If Drive fails the cache is rolled back and the push is refused, so the pushing page simply retries.
   */
  write_(kind, json, rev) {
    const before = this.revisions();
    this.cachePut_(kind, rev, json);
    const next = Object.assign({}, before); next[kind] = rev; this.cacheRevs_(next);
    try { this.persist_(kind, json, rev); } catch (err) { this.cacheRevs_(before); throw err; }
  },
  persist_(kind, json, rev) {
    let file = this.file_(kind);
    if (file) file.setContent(json);
    else {
      file = DriveApp.createFile('AnalogClock-sync-' + kind + '.json', json, MimeType.PLAIN_TEXT);
      this.props_().setProperty('file_' + kind, file.getId());
    }
    this.props_().setProperty('rev_' + kind, String(rev));
  },

  /**
   * One round trip. pushes [{k, json, base}], known {config, running, done} = revisions the page holds.
   * Returns {revs, data (json of every kind newer than known), accepted, conflicts, ts}.
   */
  exchange(pushes, known) {
    if (!Array.isArray(pushes)) throw httpError_(400, 'pushes must be a list');
    if (pushes.length > this.MAX_PUSHES) throw httpError_(400, 'pushes is limited to ' + this.MAX_PUSHES);
    if (!known || typeof known !== 'object' || Array.isArray(known)) throw httpError_(400, 'known must be an object');
    pushes.forEach((p) => {
      if (!p || this.KINDS.indexOf(p.k) < 0) throw httpError_(400, 'Every push needs k: ' + this.KINDS.join(', '));
      if (typeof p.json !== 'string') throw httpError_(400, 'json must be a string');
      if (p.json.length > this.MAX_JSON) throw httpError_(413, 'json is too large');
    });
    const accepted = [], conflicts = [];
    let revs;
    if (pushes.length) {
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(this.LOCK_MS)) throw httpError_(503, 'Busy, retry shortly');
      try {
        revs = this.revisions();
        pushes.forEach((p) => {
          const base = Number(p.base) > 0 ? Math.floor(Number(p.base)) : 0;
          if (base === revs[p.k]) { revs[p.k]++; this.write_(p.k, p.json, revs[p.k]); accepted.push(p.k); }
          else if (revs[p.k] > 0 && this.read(p.k, revs[p.k]) === p.json) accepted.push(p.k);   // somebody saved exactly this
          else conflicts.push(p.k);
        });
      } finally { lock.releaseLock(); }
    } else revs = this.revisions();
    const data = {};
    this.KINDS.forEach((k) => {
      const have = Number(known[k]) > 0 ? Math.floor(Number(known[k])) : 0;
      if (accepted.indexOf(k) < 0 && revs[k] > 0 && have !== revs[k]) {
        const json = this.read(k, revs[k]);
        if (json !== null) data[k] = json;
      }
    });
    return { revs: revs, data: data, accepted: accepted, conflicts: conflicts, ts: Date.now() };
  },

  /** Long poll: returns as soon as a revision differs from `known` (or after WATCH_MS). Cache reads only: no lock, no Drive. */
  watch(known) {
    const have = (k) => (Number(known[k]) > 0 ? Math.floor(Number(known[k])) : 0);
    const end = Date.now() + this.WATCH_MS;
    for (;;) {
      const revs = this.revisions();
      if (this.KINDS.some((k) => revs[k] > 0 && revs[k] !== have(k))) return { changed: true, revs: revs };
      if (Date.now() >= end) return { changed: false, revs: revs };
      Utilities.sleep(this.WATCH_STEP_MS);
    }
  },

  file_(kind) {
    const id = this.props_().getProperty('file_' + kind);
    if (!id) return null;
    try { const f = DriveApp.getFileById(id); return f.isTrashed() ? null : f; } catch (e) { return null; }
  },

  cachePut_(kind, rev, json) {
    try {
      const n = Math.ceil(json.length / this.CACHE_CHUNK) || 1, base = this.cacheBase_(kind, rev), entries = {};
      entries[base + 'n'] = String(n);
      for (let i = 0; i < n; i++) entries[base + i] = json.substr(i * this.CACHE_CHUNK, this.CACHE_CHUNK);
      CacheService.getScriptCache().putAll(entries, this.CACHE_TTL);
    } catch (e) { /* only a speed-up */ }
  },
  cacheGet_(kind, rev) {
    try {
      const cache = CacheService.getScriptCache(), base = this.cacheBase_(kind, rev), n = Number(cache.get(base + 'n'));
      if (!n) return null;
      const keys = [];
      for (let i = 0; i < n; i++) keys.push(base + i);
      const got = cache.getAll(keys);
      let out = '';
      for (let j = 0; j < n; j++) { if (typeof got[base + j] !== 'string') return null; out += got[base + j]; }
      return out;
    } catch (e) { return null; }
  },
  cacheBase_(kind, rev) { return 'c_' + kind + '_' + rev + '_'; }
};
