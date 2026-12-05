/** A short-lived copy of each saved document, so reads do not wait for Drive. Only a speed-up: every failure is ignored. */
const CacheStore = {
  put(kind, rev, json) {
    try {
      const n = Math.ceil(json.length / Config.CACHE_CHUNK) || 1;
      const base = this.base(kind, rev);
      const entries = {};
      entries[base + 'n'] = String(n);
      for (let i = 0; i < n; i++) entries[base + i] = json.substr(i * Config.CACHE_CHUNK, Config.CACHE_CHUNK);
      CacheService.getScriptCache().putAll(entries, Config.CACHE_TTL);
    } catch (e) { /* ignore */ }
  },
  get(kind, rev) {
    try {
      const cache = CacheService.getScriptCache();
      const base = this.base(kind, rev);
      const n = Number(cache.get(base + 'n'));
      if (!n) return null;
      const keys = [];
      for (let i = 0; i < n; i++) keys.push(base + i);
      const got = cache.getAll(keys);
      let out = '';
      for (let j = 0; j < n; j++) {
        const part = got[base + j];
        if (typeof part !== 'string') return null;
        out += part;
      }
      return out;
    } catch (e) {
      return null;
    }
  },
  base(kind, rev) { return 'c_' + kind + '_' + rev + '_'; }
};
