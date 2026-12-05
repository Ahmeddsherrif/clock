/**
 * Analog Clock: Apps Script back end (REST API).
 *
 *   api/          doGet / doPost, route table, router
 *   controllers/  input validation
 *   services/     the revision rules
 *   infra/        Drive file, cache, Script Properties
 *   core/         config, errors, helpers
 *   Calendar.gs   optional one-way copy to Google Calendar
 *
 * Flow:  WebApp > Router > Controller > Service > DocumentRepo > Drive file
 *
 * THE ONLY SECRET is ACCESS_KEY, kept in Script Properties. Run setup() once: it makes the key, asks for the
 * permissions, and prints ONE line, the "API line" (web app address + key). Paste that line into the API field
 * of Desk Wallpaper. Nothing else holds a key or an address.
 */

/** Run once from the editor (after `clock.bat`). Safe to run again: it never changes an existing key. */
function setup() {
  let key = Config.accessKey();
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    Config.props().setProperty('ACCESS_KEY', key);
  }
  DriveApp.getRootFolder();
  CalendarApp.getDefaultCalendar();   // Calendar.gs: also asks for Calendar access
  return apiLine();
}

/** Prints the API line again (to paste into Desk Wallpaper). To change the key, delete ACCESS_KEY in Script Properties and run setup(). */
function apiLine() {
  const url = String(ScriptApp.getService().getUrl() || '').replace(/\/dev$/, '/exec');
  const line = (url || 'DEPLOY-FIRST/exec') + '?key=' + Config.accessKey();
  console.log('API line (paste into Desk Wallpaper):\n' + line);
  return line;
}
