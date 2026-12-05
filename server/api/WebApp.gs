/**
 * HTTP entry points. Apps Script web apps only see GET and POST and always answer 200, so:
 *   - the route goes in the query:   <WEB_APP_URL>?path=documents/config
 *   - PUT / PATCH / DELETE are sent as POST with "_method" in the JSON body
 *   - the answer is always {ok, status, data} or {ok:false, status, error}
 *   - the one access key (ACCESS_KEY) goes in the JSON body ("key"); ?key= also works for GET, for a bookmark or curl
 */
function doGet(e) { return WebApp.handle(e, 'GET'); }
function doPost(e) { return WebApp.handle(e, 'POST'); }

const WebApp = {
  handle(e, verb) {
    try {
      const query = Object.assign({}, e.parameter);
      const body = this.parseBody(e);
      this.authenticate(query.key || body.key);
      const method = verb === 'POST' ? String(query._method || body._method || 'POST').toUpperCase() : 'GET';
      const path = String(query.path || e.pathInfo || 'health');
      delete body.key;
      delete body._method;
      const data = Router.dispatch({ method: method, path: path, query: query, body: body });
      return this.json({ ok: true, status: 200, data: data });
    } catch (err) {
      const status = err.status || 500;
      if (!err.status) console.error(err.stack || err);
      return this.json({ ok: false, status: status, error: err.message, data: err.data });
    }
  },
  authenticate(key) {
    const expected = Config.accessKey();
    if (expected.length < 16 || String(key || '') !== expected) throw Errors.unauthorized('Not authorized');
  },
  parseBody(e) {
    if (!e.postData || !e.postData.contents) return {};
    let body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (x) {
      throw Errors.badRequest('Body must be valid JSON');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Errors.badRequest('Body must be a JSON object');
    return body;
  },
  json(obj) {
    return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
  }
};
