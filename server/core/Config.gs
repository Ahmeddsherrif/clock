/** Settings. The access key lives in Script Properties (Project Settings > Script Properties), never in code. */
const Config = {
  KINDS: ['config', 'running', 'done'],   // config = everything you set up, running = running timers, done = today's checked-off events
  MAX_JSON: 8 * 1024 * 1024,              // refuse absurd payloads
  MAX_BATCH: 10,                          // pushes per sync call
  LOCK_MS: 20000,
  CACHE_TTL: 21600,                       // seconds (the maximum CacheService allows)
  CACHE_CHUNK: 30000,                     // characters per cache entry (entries are limited to 100 KB)
  FILE_PREFIX: 'AnalogClock-sync-',       // Drive file name = prefix + kind + .json (Drive keeps its version history)

  props() { return PropertiesService.getScriptProperties(); },
  accessKey() { return this.props().getProperty('ACCESS_KEY') || ''; },
  isKind(k) { return this.KINDS.indexOf(k) >= 0; }
};
