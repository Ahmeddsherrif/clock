/**
 * Analog Clock server (Google Apps Script), one deployment per Google account. Three files:
 *   Code.gs      entry point, API-key login, routes, setup   (this file)
 *   Store.gs     saved data (Drive file + revision + cache) and the sync exchange
 *   Calendar.gs  OPTIONAL add-on, one-way copy clock -> Google Calendar. Delete this file and nothing else changes.
 *                It only reads what Store.gs saved; nothing in the clock calls into it except the checks in route_() and setup().
 *
 * LOGIN: one unique API key per deployment (ACCESS_KEY in Script Properties), made by setup(). It is the whole login.
 *   Other people clone the repository and run their own copy in their own Google account, with their own key.
 *   Every browser on any machine that uses the same API line shares the same clock.
 *
 * API: POST <web app url>?path=<route> with a JSON body {key, ...}. Answer: {ok, status, data} or {ok:false, status, error, data}.
 *   health                          current revisions
 *   sync          {pushes, known}   push changes, receive what is newer
 *   watch         {known}           held open (up to ~20 s) and answers the moment any revision differs from `known`: this is what makes
 *                                   other machines see a change almost instantly. It only reads the cache and never takes the lock.
 *   calendar/status|sync|kick       only with Calendar.gs (sync also works as a GET bookmark: ?key=...&path=calendar/sync)
 */
function doGet(e) { return handle_(e); }
function doPost(e) { return handle_(e); }

function handle_(e) {
  try {
    const query = e.parameter || {};
    const body = parseBody_(e);
    const expected = PropertiesService.getScriptProperties().getProperty('ACCESS_KEY') || '';
    if (expected.length < 16 || String(query.key || body.key || '') !== expected) throw httpError_(401, 'Not authorized');
    const path = String(query.path || e.pathInfo || 'health').replace(/^\/+|\/+$/g, '');
    return json_({ ok: true, status: 200, data: route_(path, query, body) });
  } catch (err) {
    if (!err.status) console.error(err.stack || err);
    return json_({ ok: false, status: err.status || 500, error: err.message, data: err.data });
  }
}

function route_(path, query, body) {
  switch (path) {
    case 'health': return { service: 'analog-clock', revs: Store.revisions(), time: new Date().toISOString() };
    case 'watch': return Store.watch(body.known || {});
    case 'sync': return Store.exchange(body.pushes === undefined ? [] : body.pushes, body.known === undefined ? {} : body.known);
    default:
      // optional add-on: Calendar.gs. Without that file the clock runs exactly the same and calendar/* answers 404.
      if (path.indexOf('calendar/') === 0 && typeof calendarRoute === 'function') return calendarRoute(path.slice(9), query, body);
      throw httpError_(404, 'Unknown route: ' + path);
  }
}

function httpError_(status, message, data) {
  const err = new Error(message);
  err.status = status;
  err.data = data;
  return err;
}

function parseBody_(e) {
  if (!e.postData || !e.postData.contents) return {};
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (x) { throw httpError_(400, 'Body must be valid JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw httpError_(400, 'Body must be a JSON object');
  return body;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ------------------------------------------------------------------ run from the editor

/** Run once: makes the key (never changes an existing one), asks for permissions, starts the calendar trigger, prints the API line. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ACCESS_KEY')) props.setProperty('ACCESS_KEY', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  DriveApp.getRootFolder();
  if (typeof calendarSetup === 'function') calendarSetup();   // only when Calendar.gs is present
  return apiLine();
}

/**
 * Prints what you need, labelled:
 *   API KEY   the unique key (the secret, a 64-character code)
 *   WEB APP   the server address (not secret by itself)
 *   API LINE  address + "?key=" + key, in one piece: this is what you paste into the page's API field or after "#api=".
 * A new key: delete ACCESS_KEY in Script Properties and run setup().
 */
function apiLine() {
  const key = PropertiesService.getScriptProperties().getProperty('ACCESS_KEY');
  if (!key) throw new Error('No API key yet. Run setup() first.');
  const url = String(ScriptApp.getService().getUrl() || '').replace(/\/dev$/, '/exec') || 'DEPLOY-FIRST/exec';
  const line = url + '?key=' + key;
  console.log('API KEY  (your secret):\n' + key + '\n\nWEB APP  (address only):\n' + url + '\n\nAPI LINE  (address + key: paste THIS into the API field of the page):\n' + line);
  return line;
}