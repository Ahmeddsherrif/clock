/**
 * Analog Clock: Apps Script back end.
 *
 * Files in the project:  Code.gs (this file)  +  index.html
 *
 * The page keeps three kinds of data in sync across every device and tab:
 *   config  = everything you set up (events, categories, gauges, timers, templates, week plans, settings)
 *   running = running countdown timers
 *   done    = today's checked-off events
 *
 * Each kind is stored as a JSON file in the owner's Drive ("AnalogClock-sync-<kind>.json", Drive keeps its
 * version history) with a revision number in Script Properties. A short-lived copy sits in CacheService so
 * reads are fast. The page calls exchange() about once a second; when nothing changed that costs one tiny
 * read of the revision numbers.
 *
 * Deploy:  1. Set ACCESS_KEY below to a long random string (letters and digits only).
 *          2. Deploy > New deployment > Web app
 *             Execute as: Me      Who has access: Anyone   (no Google sign-in; the key is what protects your data)
 *          3. Open  <web app URL>?key=<your ACCESS_KEY>   for the hosted page. A copy of the page hosted elsewhere (GitHub Pages)
 *             talks to the same web app through doPost below, using the same key.
 *          After changing this file use Deploy > Manage deployments > edit > New version.
 */

var ACCESS_KEY = 'CHANGE-ME-to-a-long-random-string';

var KINDS = ['config', 'running', 'done'];
var MAX_JSON = 8 * 1024 * 1024;   // refuse absurd payloads
var CACHE_TTL = 21600;            // seconds (the maximum CacheService allows)
var CHUNK = 30000;                // characters per cache entry (entries are limited to 100 KB)

function doGet(e) {
  var key = e && e.parameter && e.parameter.key ? String(e.parameter.key) : '';
  if (!keyOk_(key)) {
    return HtmlService.createHtmlOutput('<p style="font:16px sans-serif;margin:24px">Not authorized. Open this address with <code>?key=YOUR_ACCESS_KEY</code> at the end.</p>')
      .setTitle('Analog Clock');
  }
  var action = e.parameter.action ? String(e.parameter.action) : '';
  if (action === 'calsync' || action === 'calstatus') return calendarWebAction_(action, e.parameter);   // Calendar.gs: the manual calendar-sync "button"
  var page = null;
  try { page = HtmlService.createHtmlOutputFromFile('index').getContent(); } catch (err) { /* no index file: this project is only the sync server */ }
  if (page === null) {
    return HtmlService.createHtmlOutput('<p style="font:16px sans-serif;margin:24px">The Analog Clock sync server is running. Open the clock page from where it is hosted (GitHub Pages).</p>')
      .setTitle('Analog Clock');
  }
  // optional: this project also hosts the page. Hand the key to it so its calls to exchange() are allowed.
  var inject = '<script>window.__ACCESS_KEY=' + JSON.stringify(key).replace(/</g, '\\u003c') + ';</script>';
  return HtmlService.createHtmlOutput(page.replace('<head>', '<head>' + inject))
    .setTitle('Analog Clock')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Sync entry point for a copy of the page hosted elsewhere (GitHub Pages, Lively): called with fetch(). */
function doPost(e) {
  var out;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = exchange(body.pushes, body.known, body.key);
  } catch (err) {
    out = { error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function keyOk_(key) {
  return ACCESS_KEY.length >= 16 && ACCESS_KEY !== 'CHANGE-ME-to-a-long-random-string' && key === ACCESS_KEY;
}

/**
 * One round trip for everything the page needs.
 *
 * @param {Array}  pushes  [{k, json, base}]: changes to save; `base` is the revision the change was made on.
 * @param {Object} known   {config, running, done}: the revisions the page already holds.
 * @param {string} key     the ACCESS_KEY from the page address.
 * @return {Object} {revs, data, accepted, conflicts, ts}
 *   revs      current revision of every kind
 *   data      json of every kind that is newer than `known` (including kinds whose push was refused)
 *   accepted  kinds whose push was saved
 *   conflicts kinds whose push was refused because someone saved in between (their copy is in `data`)
 */
function exchange(pushes, known, key) {
  if (!keyOk_(String(key || ""))) throw new Error("Not authorized");
  pushes = Array.isArray(pushes) ? pushes : [];
  known = known && typeof known === 'object' ? known : {};
  var props = PropertiesService.getScriptProperties();
  var accepted = [];
  var conflicts = [];
  var revs;

  if (pushes.length) {
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      revs = readRevs_(props);
      pushes.forEach(function (p) {
        if (!p || KINDS.indexOf(p.k) < 0 || typeof p.json !== 'string' || p.json.length > MAX_JSON) return;
        var k = p.k;
        if ((Number(p.base) || 0) === revs[k]) {
          revs[k] = revs[k] + 1;
          writeKind_(props, k, p.json, revs[k]);
          accepted.push(k);
        } else if (revs[k] > 0 && readKind_(props, k, revs[k]) === p.json) {
          accepted.push(k);                      // somebody saved exactly the same thing: nothing to do
        } else {
          conflicts.push(k);                     // the page will merge with the data returned below and push again
        }
      });
    } finally {
      lock.releaseLock();
    }
  } else {
    revs = readRevs_(props);
  }

  var data = {};
  KINDS.forEach(function (k) {
    var wasAccepted = accepted.indexOf(k) >= 0;
    if (!wasAccepted && revs[k] > 0 && (Number(known[k]) || 0) !== revs[k]) {
      var json = readKind_(props, k, revs[k]);
      if (json !== null) data[k] = json;
    }
  });
  return { revs: revs, data: data, accepted: accepted, conflicts: conflicts, ts: Date.now() };
}

/** Optional: run this once from the editor to grant Drive access before the first deployment. */
function authorize() {
  DriveApp.getRootFolder();
  CalendarApp.getDefaultCalendar();   // Calendar.gs: also asks for Calendar access (one-way sync app -> Google Calendar)
  return 'ok';
}

// ------------------------------------------------------------------ storage

function readRevs_(props) {
  var all = props.getProperties();
  var revs = {};
  KINDS.forEach(function (k) { revs[k] = Number(all['rev_' + k]) || 0; });
  return revs;
}

function writeKind_(props, k, json, rev) {
  var file = getFile_(props, k);
  if (file) {
    file.setContent(json);
  } else {
    file = DriveApp.createFile('AnalogClock-sync-' + k + '.json', json, MimeType.PLAIN_TEXT);
    props.setProperty('file_' + k, file.getId());
  }
  cachePut_(k, rev, json);
  props.setProperty('rev_' + k, String(rev));    // last: the data is safely stored before anybody is told about it
}

function readKind_(props, k, rev) {
  var cached = cacheGet_(k, rev);
  if (cached !== null) return cached;
  var file = getFile_(props, k);
  if (!file) return null;
  var json = file.getBlob().getDataAsString('UTF-8');
  cachePut_(k, rev, json);
  return json;
}

function getFile_(props, k) {
  var id = props.getProperty('file_' + k);
  if (!id) return null;
  try {
    var file = DriveApp.getFileById(id);
    return file.isTrashed() ? null : file;
  } catch (e) {
    return null;
  }
}

function cachePut_(k, rev, json) {
  try {
    var cache = CacheService.getScriptCache();
    var n = Math.ceil(json.length / CHUNK) || 1;
    var entries = {};
    var base = 'c_' + k + '_' + rev + '_';
    entries[base + 'n'] = String(n);
    for (var i = 0; i < n; i++) entries[base + i] = json.substr(i * CHUNK, CHUNK);
    cache.putAll(entries, CACHE_TTL);
  } catch (e) { /* the cache is only a speed-up */ }
}

function cacheGet_(k, rev) {
  try {
    var cache = CacheService.getScriptCache();
    var base = 'c_' + k + '_' + rev + '_';
    var n = Number(cache.get(base + 'n'));
    if (!n) return null;
    var keys = [];
    for (var i = 0; i < n; i++) keys.push(base + i);
    var got = cache.getAll(keys);
    var out = '';
    for (var j = 0; j < n; j++) {
      var part = got[base + j];
      if (typeof part !== 'string') return null;
      out += part;
    }
    return out;
  } catch (e) {
    return null;
  }
}
