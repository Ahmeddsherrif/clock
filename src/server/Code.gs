/**
 * Analog Clock: Apps Script back end.
 *
 * Files in the project:  Code.gs (this file)  [+ index.html if the page is also hosted here]
 *
 * The page keeps three kinds of data in sync across every device and tab:
 *   config  = everything you set up (events, categories, gauges, timers, templates, week plans, settings)
 *   running = running countdown timers
 *   done    = today's checked-off events
 *
 * Each kind is stored as a JSON file in the owner's Drive (all inside one Drive folder, "Analog Clock - Cloud Sync Data ...", see below; Drive keeps its
 * version history) with a revision number in Script Properties. A short-lived copy sits in CacheService so
 * reads are fast. The page calls exchange() about once a second; when nothing changed that costs one tiny
 * read of the revision numbers.
 *
 * Deploy:  1. Store your password (the access key) in Script Properties, not in the code: Project Settings > Script Properties >
 *             Add property, name ACCESS_KEY, value = your existing key.
 *          2. Deploy > New deployment > Web app
 *             Execute as: Me      Who has access: Anyone   (no Google sign-in; the key is what protects your data)
 *          3. Open  <web app URL>?key=<your key>   for the hosted page. A copy of the page hosted elsewhere (GitHub Pages)
 *             talks to the same web app through doPost below, using the same key.
 *          After changing this file use Deploy > Manage deployments > edit > New version.
 */

var KEY_PROP = 'ACCESS_KEY';   // the name of the Script Property that holds the password

var KINDS = ['config', 'running', 'done', 'notes'];   // notes = the Notebook (sections, pages, pen strokes)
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
  if (action === 'ping') return ContentService.createTextOutput(JSON.stringify({ ok: true, kinds: KINDS, doPost: true })).setMimeType(ContentService.MimeType.JSON);   // diagnose: <web app URL>?key=KEY&action=ping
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

function accessKey_() {
  return String(PropertiesService.getScriptProperties().getProperty(KEY_PROP) || '');
}

function keyOk_(key) {
  var good = accessKey_();
  if (good.length < 16 || good === 'CHANGE-ME-to-a-long-random-string' || key.length !== good.length) return false;
  var diff = 0;                                   // compare every character, so the time taken does not reveal how much matched
  for (var i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ key.charCodeAt(i);
  return diff === 0;
}

/**
 * One round trip for everything the page needs.
 *
 * @param {Array}  pushes  [{k, json, base}]: changes to save; `base` is the revision the change was made on.
 * @param {Object} known   {config, running, done}: the revisions the page already holds.
 * @param {string} key     the access key from the page address (compared with the ACCESS_KEY Script Property).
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
  try { migrateHome_(props); } catch (err) { /* retried on the next call */ }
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

  accepted.forEach(function (k) { try { snapshot_(props, k, revs[k]); } catch (err) { /* history is a bonus: never break syncing */ } });
  var data = {};
  KINDS.forEach(function (k) {
    var wasAccepted = accepted.indexOf(k) >= 0;
    if (!wasAccepted && revs[k] > 0 && (Number(known[k]) || 0) !== revs[k]) {
      var json = readKind_(props, k, revs[k]);
      if (json !== null) data[k] = json;
    }
  });
  try { mirrorNotes_(props, revs.notes); } catch (err) { /* the Drive mirror is a bonus: never break syncing */ }
  return { revs: revs, data: data, accepted: accepted, conflicts: conflicts, ts: Date.now() };
}

/** Optional: run this once from the editor to grant Drive access before the first deployment. */
function authorize() {
  homeFolder_(PropertiesService.getScriptProperties());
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
    file = homeFolder_(props).createFile(KIND_FILE[k], json, MimeType.PLAIN_TEXT);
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

// ------------------------------------------------------------------ Drive mirror of the Notebook
/**
 * The synced notebook is also laid out in Drive as real folders you can browse, share and back up:
 *
 *   <sync folder> / Notebooks (pages as SVG, ...) / <Notebook> / <Section> / <Page title>.svg
 *
 * Each page is an SVG picture of its ink (opens in Drive's preview) with the page data embedded in a <metadata>
 * element, so nothing is lost. Create, rename, move and delete in the app are mirrored: pages and folders are
 * renamed/moved in place, and removed ones go to the Drive trash. The sync files stay the source of truth;
 * this tree is rebuilt incrementally (only changed pages are written) and is never read back.
 */
var NOTES_ROOT = 'Notebooks (pages as SVG, organised by notebook and section)';
var MIRROR_BUDGET_MS = 6000;   // kept short: the mirror runs inside a sync call, and the page gives up after 30 s

function mirrorNotes_(props, rev) {
  if (!rev || Number(props.getProperty('mirror_rev')) === rev) return;
  var lock = LockService.getUserLock();             // NOT the script lock: exchange() takes that one to save, and a slow Drive mirror must never make other devices' saves wait
  if (!lock.tryLock(500)) return;                    // another call is mirroring: it will finish or the next call retries
  try {
    var t0 = Date.now();
    var json = readKind_(props, 'notes', rev);
    if (json === null) return;
    var data = JSON.parse(json);
    var idx = loadIndex_(props);
    var root = ensureFolder_(idx, 'root', NOTES_ROOT, homeFolder_(props), null);
    var nbs = data.notebooks && data.notebooks.length ? data.notebooks : [{ id: 'nb-main', name: 'My Notebook' }];
    var secs = data.sections || [];
    var nbById = {}, secById = {};
    nbs.forEach(function (n) { nbById[n.id] = n; });
    secs.forEach(function (s) { secById[s.id] = s; });
    var pages = data.pages || {};
    var complete = true;

    Object.keys(pages).forEach(function (id) {
      if (id === 'pg-draft' || !complete) return;
      if (Date.now() - t0 > MIRROR_BUDGET_MS) { complete = false; return; }
      var p = pages[id], sec = secById[p.sec] || secs[0] || { id: 'sec-quick', name: 'Quick notes', nb: 'nb-main' };
      var nb = nbById[sec.nb] || nbs[0];
      var hash = [p.title || '', p.t || 0, p.arch ? 1 : 0, p.pin ? 1 : 0, p.bg || '', p.paper || '', (p.strokes || []).length, sec.id, sec.name, nb.id, nb.name].join('|');
      var rec = idx.pages[id];
      if (rec && rec.h === hash) return;
      var nbF = ensureFolder_(idx, 'nb:' + nb.id, nb.name, root, nb.id);
      var secF = ensureFolder_(idx, 'sec:' + sec.id + ':' + nb.id, sec.name, nbF, sec.id);
      var folder = p.arch ? ensureFolder_(idx, 'arch:' + sec.id, 'Archive', secF, sec.id) : secF;
      var name = safeName_(p.title || pageDate_(p)) + (p.arch ? '' : '') + '.svg';
      var svg = pageSvg_(p);
      var file = null;
      if (rec) { try { file = DriveApp.getFileById(rec.f); if (file.isTrashed()) file = null; } catch (e) { file = null; } }
      if (file) {
        if (file.getName() !== name) file.setName(name);
        file.setContent(svg);
        var parents = file.getParents();
        if (!parents.hasNext() || parents.next().getId() !== folder.getId()) file.moveTo(folder);
      } else {
        file = folder.createFile(name, svg, 'image/svg+xml');
      }
      idx.pages[id] = { f: file.getId(), h: hash };
    });

    if (complete) {
      Object.keys(idx.pages).forEach(function (id) {   // pages deleted in the app
        if (pages[id] && id !== 'pg-draft') return;
        try { DriveApp.getFileById(idx.pages[id].f).setTrashed(true); } catch (e) {}
        delete idx.pages[id];
      });
      Object.keys(idx.folders).forEach(function (key) {   // notebooks / sections deleted in the app
        if (key === 'root') return;
        var f = idx.folders[key], parts = key.split(':'), alive = false;
        if (parts[0] === 'nb') alive = !!nbById[parts[1]];
        else if (parts[0] === 'sec' || parts[0] === 'arch') alive = !!secById[parts[1]] && (parts[0] === 'arch' || (nbById[secById[parts[1]].nb] && secById[parts[1]].nb === parts[2]));
        if (alive) return;
        try { var d = DriveApp.getFolderById(f.id); if (!d.getFiles().hasNext()) d.setTrashed(true); } catch (e) {}
        delete idx.folders[key];
      });
      props.setProperty('mirror_rev', String(rev));
    }
    saveIndex_(props, idx);
  } finally {
    lock.releaseLock();
  }
}

function ensureFolder_(idx, key, name, parent, srcId) {
  name = safeName_(name);
  var rec = idx.folders[key], folder = null;
  if (rec) { try { folder = DriveApp.getFolderById(rec.id); if (folder.isTrashed()) folder = null; } catch (e) { folder = null; } }
  if (folder) {
    if (folder.getName() !== name) folder.setName(name);
    var ps = folder.getParents();
    if (!ps.hasNext() || ps.next().getId() !== parent.getId()) folder.moveTo(parent);
  } else {
    folder = parent.createFolder(name);
  }
  idx.folders[key] = { id: folder.getId() };
  return folder;
}

function loadIndex_(props) {
  var id = props.getProperty('file_notesindex');
  if (id) { try { var f = DriveApp.getFileById(id); if (!f.isTrashed()) { var o = JSON.parse(f.getBlob().getDataAsString('UTF-8')); o.pages = o.pages || {}; o.folders = o.folders || {}; return o; } } catch (e) {} }
  return { pages: {}, folders: {} };
}

function saveIndex_(props, idx) {
  var id = props.getProperty('file_notesindex'), body = JSON.stringify(idx), f = null;
  if (id) { try { f = DriveApp.getFileById(id); if (f.isTrashed()) f = null; } catch (e) { f = null; } }
  if (f) f.setContent(body);
  else props.setProperty('file_notesindex', homeFolder_(props).createFile(INDEX_FILE, body, MimeType.PLAIN_TEXT).getId());
}

function safeName_(s) { return String(s || 'Untitled').replace(/[\\\/:*?"<>|\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled'; }
function pageDate_(p) { return Utilities.formatDate(new Date(p.c || p.t || Date.now()), Session.getScriptTimeZone(), 'MM-dd-yyyy'); }   // Drive names cannot hold "/"
function esc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

/** An SVG picture of the page's ink, with the page itself embedded for safekeeping. */
function pageSvg_(p) {
  var st = p.strokes || [], x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  st.forEach(function (s) { (s.pts || []).forEach(function (q) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }); });
  if (!st.length) { x0 = 0; y0 = 0; x1 = 600; y1 = 400; }
  var pad = 30, w = Math.max(200, Math.ceil(x1 - x0) + pad * 2), h = Math.max(120, Math.ceil(y1 - y0) + pad * 2);
  var light = p.paper === 'light', out = [];
  out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="' + Math.floor(x0 - pad) + ' ' + Math.floor(y0 - pad) + ' ' + w + ' ' + h + '">');
  out.push('<title>' + esc_(p.title || 'Untitled') + '</title>');
  out.push('<rect x="' + Math.floor(x0 - pad) + '" y="' + Math.floor(y0 - pad) + '" width="' + w + '" height="' + h + '" fill="' + (light ? '#fbfbf7' : '#14171c') + '"/>');
  st.forEach(function (s) {
    var P = s.pts || []; if (!P.length) return;
    var hl = s.k === 'hl', d = 'M' + P[0][0] + ' ' + P[0][1];
    if (P.length === 1) d += 'l0 0'; else for (var i = 1; i < P.length; i++) d += 'L' + P[i][0] + ' ' + P[i][1];
    out.push('<path d="' + d + '" fill="none" stroke="' + esc_(s.c || '#fff') + '" stroke-width="' + (hl ? (s.w || 3) * 4 + 6 : (s.w || 3) * 1.1) + '" stroke-linecap="round" stroke-linejoin="round"' + (hl ? ' stroke-opacity=".4"' : '') + '/>');
  });
  (p.tags || []).forEach(function (t) { out.push('<text x="' + t.x + '" y="' + (t.y - 6) + '" font-family="sans-serif" font-size="12" fill="#9b6bff">' + esc_(t.t) + '</text>'); });
  out.push('<metadata id="analog-clock-page"><![CDATA[' + JSON.stringify(p).replace(/]]>/g, ']]]]><![CDATA[>') + ']]></metadata>');
  out.push('</svg>');
  return out.join('');
}

// ------------------------------------------------------------------ one home folder for everything
/**
 * Everything this app keeps in Drive lives in ONE folder, so it is easy to find, back up and share:
 *
 *   Analog Clock - Cloud Sync Data (app data: do not rename, move or delete)
 *     Sync data - Settings, events, categories, templates and gauges.json
 *     Sync data - Running timers.json
 *     Sync data - Checked-off events of today.json
 *     Sync data - Notebooks (sections, pages and pen strokes).json
 *     Sync data - Notebook mirror index (internal).json
 *     Notebooks (pages as SVG, organised by notebook and section) / <Notebook> / <Section> / <Page>.svg
 *
 *     Version history (automatic snapshots) / ...   (see "version history" below)
 *
 * Files created by earlier versions in the top of My Drive are moved and renamed here the first time this runs.
 */
var HOME_NAME = 'Analog Clock - Cloud Sync Data (app data: do not rename, move or delete)';
var HOME_VERSION = '2';
var KIND_FILE = {
  config: 'Sync data - Settings, events, categories, templates and gauges.json',
  running: 'Sync data - Running timers.json',
  done: 'Sync data - Checked-off events of today.json',
  notes: 'Sync data - Notebooks (sections, pages and pen strokes).json'
};
var INDEX_FILE = 'Sync data - Notebook mirror index (internal).json';

function homeFolder_(props) {
  var id = props.getProperty('folder_home');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var f2 = DriveApp.getRootFolder().createFolder(HOME_NAME);
  props.setProperty('folder_home', f2.getId());
  return f2;
}

function inFolder_(file, folder) {
  var ps = file.getParents();
  if (!ps.hasNext() || ps.next().getId() !== folder.getId()) file.moveTo(folder);
}

/** One time: pull files made by earlier versions into the home folder. */
function migrateHome_(props) {
  if (props.getProperty('home_v') === HOME_VERSION) return;
  var home = homeFolder_(props);
  KINDS.forEach(function (k) {
    var f = getFile_(props, k);
    if (f) { f.setName(KIND_FILE[k]); inFolder_(f, home); }
  });
  var iid = props.getProperty('file_notesindex');
  if (iid) { try { var fi = DriveApp.getFileById(iid); fi.setName(INDEX_FILE); inFolder_(fi, home); } catch (e) {} }
  historyFolder_(props);
  props.setProperty('mirror_rev', '0');   // the notebook tree is re-checked and moved into the home folder on the next pass
  props.setProperty('home_v', HOME_VERSION);
}

// ------------------------------------------------------------------ version history
/**
 * Version control for the home folder.
 *
 *  1. Drive keeps a revision list for every sync file (right-click > Manage versions).
 *     Drive itself prunes those after about 30 days, so on top of that:
 *  2. A snapshot of the settings/events and of the notebooks is saved into the sub-folder
 *     "Version history (automatic snapshots)" whenever they change (at most one every 30 minutes per kind).
 *     Retention is a fixed-size ring (it never grows): all snapshots of the last 6 hours, then one per hour for 2 days,
 *     one per day for 2 weeks, one per week for 8 weeks, one per month for 6 months; anything older is trashed.
 *     That is about 80 files per kind at most, and a 300 MB hard cap on top.
 *     The running timers and today's checked-off events are throw-away data and are not snapshotted.
 *
 *  To go back in time: open the history folder, pick the snapshot you want, copy its file id (the long text in its
 *  address) and run  restoreSnapshot('<file id>')  once from the Apps Script editor. Every device then follows.
 *  The state you replaced is snapshotted first, so a restore can itself be undone.
 */
var HISTORY_NAME = 'Version history (automatic snapshots)';
var SNAP_KINDS = { config: 'Settings and events', notes: 'Notebooks' };
var SNAP_EVERY_MS = 30 * 60 * 1000;

function historyFolder_(props) {
  var home = homeFolder_(props), id = props.getProperty('folder_history');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) { inFolder_(f, home); return f; } } catch (e) {} }
  var f2 = home.createFolder(HISTORY_NAME);
  props.setProperty('folder_history', f2.getId());
  return f2;
}

function snapshot_(props, k, rev, force) {
  if (!SNAP_KINDS[k]) return;
  var now = Date.now(), last = Number(props.getProperty('snap_t_' + k)) || 0;
  if (!force && now - last < SNAP_EVERY_MS) return;
  var json = readKind_(props, k, rev);
  if (json === null) return;
  var stamp = Utilities.formatDate(new Date(now), Session.getScriptTimeZone(), 'yyyy-MM-dd HH.mm.ss');
  historyFolder_(props).createFile(SNAP_KINDS[k] + ' - ' + stamp + ' (revision ' + rev + ').json', json, MimeType.PLAIN_TEXT);
  props.setProperty('snap_t_' + k, String(now));
  if (now - (Number(props.getProperty('snap_prune')) || 0) > 30 * 60 * 1000) { props.setProperty('snap_prune', String(now)); pruneHistory_(props); }
}

function pruneHistory_(props) {
  // Cyclic (grandfather-father-son) retention: the history is a fixed-size ring that keeps recent snapshots densely and old
  // ones sparsely, and the oldest tier rolls off. Per kind that is at most about 12 + 42 + 12 + 6 + 6 = 78 files, whatever the editing.
  var now = Date.now(), tz = Session.getScriptTimeZone(), H = 3600 * 1000, D = 24 * H, keep = {}, list = [], files = historyFolder_(props).getFiles();
  while (files.hasNext()) { var f = files.next(); list.push({ f: f, t: f.getDateCreated().getTime(), n: f.getName(), size: f.getSize() }); }
  list.sort(function (a, b) { return b.t - a.t; });   // newest first: the newest snapshot of each hour / day / week / month is the one kept
  var kept = [];
  list.forEach(function (x) {
    var age = now - x.t, kind = x.n.split(' - ')[0], slot = null;
    if (age <= 6 * H) slot = null;                                                                  // last 6 hours: all of them
    else if (age <= 48 * H) slot = kind + 'h' + Utilities.formatDate(new Date(x.t), tz, 'yyyyMMddHH');   // last 2 days: one per hour
    else if (age <= 14 * D) slot = kind + 'd' + Utilities.formatDate(new Date(x.t), tz, 'yyyyMMdd');    // last 2 weeks: one per day
    else if (age <= 56 * D) slot = kind + 'w' + Math.floor(x.t / (7 * D));                              // last 8 weeks: one per week
    else if (age <= 183 * D) slot = kind + 'm' + Utilities.formatDate(new Date(x.t), tz, 'yyyyMM');     // last 6 months: one per month
    else { try { x.f.setTrashed(true); } catch (e) {} return; }                                        // older: rolled off the ring
    if (slot) { if (keep[slot]) { try { x.f.setTrashed(true); } catch (e) {} return; } keep[slot] = true; }
    kept.push(x);
  });
  // safety net: never let the history grow past 300 MB, whatever the data looks like (oldest go first)
  var total = 0; kept.forEach(function (x) { total += x.size; });
  for (var i = kept.length - 1; i >= 0 && total > 300 * 1024 * 1024; i--) { try { kept[i].f.setTrashed(true); } catch (e) {} total -= kept[i].size; }
}

/** Run from the editor: put a saved snapshot back as the live copy (see the notes above). */
function restoreSnapshot(fileId) {
  var props = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var file = DriveApp.getFileById(String(fileId)), name = file.getName(), k = null;
    Object.keys(SNAP_KINDS).forEach(function (x) { if (name.indexOf(SNAP_KINDS[x] + ' - ') === 0) k = x; });
    if (!k) throw new Error('That file is not a snapshot made by this app.');
    var json = file.getBlob().getDataAsString('UTF-8'); JSON.parse(json);   // refuse anything unreadable
    var revs = readRevs_(props);
    snapshot_(props, k, revs[k], true);                                      // keep what is being replaced
    revs[k] = revs[k] + 1;
    writeKind_(props, k, json, revs[k]);
    if (k === 'notes') props.setProperty('mirror_rev', '0');                 // rebuild the Drive notebook tree
    return 'Restored "' + name + '" as revision ' + revs[k];
  } finally { lock.releaseLock(); }
}

/** Run from the editor: list the available snapshots (newest first) in the execution log. */
function listSnapshots() {
  var files = historyFolder_(PropertiesService.getScriptProperties()).getFiles(), rows = [];
  while (files.hasNext()) { var f = files.next(); rows.push({ t: f.getDateCreated().getTime(), s: f.getName() + '   id: ' + f.getId() }); }
  rows.sort(function (a, b) { return b.t - a.t; });
  rows.forEach(function (r) { Logger.log(r.s); });
  return rows.length + ' snapshots';
}
