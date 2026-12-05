/**
 * Analog Clock: one-way sync  APP -> GOOGLE CALENDAR   (nothing is ever read back from the calendar).
 *
 * Files in the project:  Code.gs (API + login), Store.gs (saved data), Calendar.gs (this file)
 * The page (index.html) is NOT touched and knows nothing about this file.
 *
 * How it stays out of the way of the app's own sync
 *   - PRIORITY: the device sync (POST sync) always goes first. It saves and answers on its own; the calendar only starts from the
 *     stored result afterwards (about a minute at most, ~2 s while you keep editing) and never runs inside a page request.
 *   - This file only READS the stored config (cache first) and writes to Google Calendar.
 *   - It runs from a 1-minute time trigger (calendarTick), never inside a page request, and it takes the
 *     UserLock, not the ScriptLock that the device sync uses, so the two can never wait for each other.
 *   - A second, manual "button": open  <web app URL>?key=<ACCESS_KEY>&path=calendar/sync   (add &full=1 to also
 *     repair anything somebody changed by hand in the calendar). Bookmark it on your phone.
 *
 * What goes to the calendar
 *   - One calendar per category (every category has one, even an empty one), named "Clock · <category name>", coloured like the category
 *     (events without a category go to "Clock · No category"). Renaming / recolouring a category follows.
 *   - Deleting a category in the app deletes its calendar (its events move to "Clock · No category" first).
 *   - Every event of the day (events a template put on the day included), midnight to midnight.
 *     An event that runs past midnight is two entries on the SAME day (as on the dial): start->24:00 and 00:00->end.
 *   - An alarm (event with no length) is a 5 minute entry.
 *   - The notification (the countdown arc before the event) is the calendar's own pop-up reminder, set to the
 *     length of the arc (windowMin minutes before the start). An alarm, and an event whose chime is on, also get a
 *     pop-up at the start.
 *   - Deleting / moving / renaming an event in the app does the same in the calendar. Past days are never deleted
 *     (the app forgets days after 2 days; the calendar keeps your history).
 *
 * Speed
 *   - Only what changed is sent (a hash per event is kept), all requests of one sync go out in parallel
 *     (UrlFetchApp.fetchAll against the Calendar API), and event ids are derived from the app's event ids,
 *     so a retry can never create a duplicate.
 *   - While you are editing, the trigger run stays alive for up to ~50 s and re-syncs within ~2 s of each change.
 *
 * Set up: run calendarSetup() once from the editor (it asks for Calendar permission and creates the trigger).
 */

var CAL = {
  PREFIX: 'Clock · ',          // calendar name = PREFIX + category name
  NO_CAT_NAME: 'No category',
  ALARM_MIN: 5,                // an alarm is an event this long (minutes)
  EVENT_START_POPUP: true,     // events with chime on also get a pop-up at the start (alarms always do)
  TICK_MAX_S: 50,              // a trigger run lives at most this long
  TICK_LINGER_S: 15,           // ...and stays alive this long after the last change, to catch the next one
  POLL_MS: 1500,               // how often a lingering run looks for a new revision
  BATCH: 20,                   // parallel requests per fetchAll
  COLORS: { lavender: '1', sage: '2', grape: '3', flamingo: '4', banana: '5', tangerine: '6', peacock: '7', graphite: '8', blueberry: '9', basil: '10', tomato: '11' },   // event colour names, as in the calendar console
  KEEP_DAYS: 3                 // bookkeeping for older days is dropped (their calendar entries stay)
};

// ------------------------------------------------------------------ entry points

/** Run once from the editor: authorises Calendar, creates the 1-minute trigger, does the first sync. */
function calendarSetup() {
  CalendarApp.getDefaultCalendar();      // makes the Calendar permission part of the authorisation
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'calendarTick') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('calendarTick').timeBased().everyMinutes(1).create();
  return calendarSyncNow(false);
}

/** Stops the automatic sync (calendars and their entries are left as they are). */
function calendarStop() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'calendarTick') ScriptApp.deleteTrigger(t);
  });
}

/** Time trigger, every minute. Costs one tiny property read when nothing changed. */
function calendarTick() {
  var lock = LockService.getUserLock();          // NOT the script lock: the device sync must never wait for us
  if (!lock.tryLock(500)) return;                // a run is already going
  try {
    var t0 = Date.now(), lastActive = 0;
    for (;;) {
      var r;
      try { r = calSync_({}); }
      catch (err) { calNoteError_(err); break; }
      if (r.error) break;                            // failed: the next minute's run tries again (no retry storm every 1.5 s)
      if (r.synced) lastActive = Date.now();
      var now = Date.now();
      if (!lastActive || now - t0 > CAL.TICK_MAX_S * 1000 || now - lastActive > CAL.TICK_LINGER_S * 1000) break;
      Utilities.sleep(CAL.POLL_MS);
    }
  } finally {
    lock.releaseLock();
  }
}

/**
 * The manual button (also callable from the editor).
 * @param {boolean} full  also list what is in the calendars and repair differences (hand edits, deleted calendars).
 */
function calendarSyncNow(full) {
  var lock = LockService.getUserLock();
  lock.waitLock(30000);
  try {
    var r = calSync_({ ignoreRev: true, full: !!full, force: !!full });
    return r;
  } finally {
    lock.releaseLock();
  }
}

/** The one entry point Code.gs knows: calendar/<status|sync|kick>. */
function calendarRoute(sub, query, body) {
  if (sub === 'status') return calendarStatus_();
  if (sub === 'sync') return calendarSyncNow(String(query.full || body.full || '') === '1' || body.full === true);
  if (sub === 'kick') return calendarKick_();
  throw httpError_(404, 'Unknown route: calendar/' + sub);
}

/** The page asks for a sync right after its own save. Never waits for another run, and never blocks the device sync. */
function calendarKick_() {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(0)) return { synced: false, busy: true };     // a run is going: it will see this change too (it re-checks every ~1.5 s)
  try { return calSync_({}); }
  catch (err) { calNoteError_(err); return { synced: false, error: String(err && err.message || err) }; }
  finally { lock.releaseLock(); }
}

function calendarStatus_() {
  var st = calLoad_(PropertiesService.getScriptProperties().getProperties());
  return { lastRev: st.rev, calendars: Object.keys(st.cals).length, tracked: Object.keys(st.items).length, lastSync: st.at || null, lastError: st.err || null };
}

function calNoteError_(err) {
  try {
    var props = PropertiesService.getScriptProperties();
    var all = props.getProperties();
    var st = calLoad_(all);
    st.err = new Date().toISOString() + ' ' + String(err && err.message ? err.message : err).slice(0, 300);
    props.setProperty('cal_st', calHead_(st));
  } catch (e) { /* nothing more to do */ }
}

// ------------------------------------------------------------------ the sync

/**
 * @param {Object} opts  ignoreRev: sync even if the stored revision is the one already synced
 *                       full: also list the calendars and repair them   force: rewrite every event
 * @return {Object} {synced, created, updated, deleted, same, ms, note}
 */
function calSync_(opts) {
  var t0 = Date.now();
  var props = PropertiesService.getScriptProperties();
  var rev = Store.revisions().config;                // cheap (cache): the device sync has already stored this; the calendar only follows
  if (!rev) return { synced: false, note: 'The app has not saved anything yet.' };
  if (!opts.ignoreRev && !opts.full) {               // nothing to do: skip the heavy property scan below
    var head = props.getProperty('cal_st'), seen = 0;
    try { seen = head ? (JSON.parse(head).rev || 0) : 0; } catch (e) { seen = 0; }
    if (seen === rev) return { synced: false };
  }
  var all = props.getProperties();
  var st = calLoad_(all);

  var json = Store.read('config', rev);       // cache first, Drive only on a cache miss
  var cfg = null;
  try { cfg = JSON.parse(json); } catch (e) { cfg = null; }
  if (!cfg || !Array.isArray(cfg.labels) || !Array.isArray(cfg.categories)) throw new Error('The saved config could not be read.');

  var tz = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var oldest = calAddDays_(today, -2);

  // ---- what the calendar should hold
  var catById = {};
  cfg.categories.forEach(function (c) { if (c && typeof c.id === 'string' && c.id) catById[c.id] = c; });
  var desired = {}, usesNoCat = false;
  cfg.labels.forEach(function (l) {
    if (!l || l.tpl) return;                                       // template events are patterns, not scheduled events
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(l.time || '')) return;
    if (l.date < oldest) return;                                   // the app is about to forget it: leave the calendar alone
    var cat = catById[l.cat] ? l.cat : '';
    var ck = cat || '_';
    if (!cat) usesNoCat = true;
    var catName = cat ? String(catById[cat].name || '') : CAL.NO_CAT_NAME;
    calSegments_(l).forEach(function (seg, n) {
      var id = calEventId_(l.id, l.date, n);
      var body = {
        id: id, status: 'confirmed',
        summary: String(l.name || 'Event'),
        description: (l.notes ? String(l.notes) + '\n\n' : '') + 'Analog Clock · ' + catName + '\nOne-way sync: change it in the app, not here.',
        start: { dateTime: calDt_(l.date, seg[0]), timeZone: tz },
        end: { dateTime: calDt_(l.date, seg[1]), timeZone: tz },
        reminders: calReminders_(l, n),
        extendedProperties: { private: { clock: '1', src: String(l.id), seg: String(n) } }
      };
      if (l.location) body.location = String(l.location);
      if (CAL.COLORS[l.gcolor]) body.colorId = CAL.COLORS[l.gcolor];
      if (n === 0 && Array.isArray(l.guests) && l.guests.length) body.attendees = l.guests.map(function (m) { return { email: String(m) }; });   // added without an e-mail (sendUpdates=none)
      var h = calHash_([ck, body.summary, body.description, body.location || '', body.colorId || '', body.attendees || [], body.start.dateTime, body.end.dateTime, body.reminders]);
      desired[id] = { ck: ck, date: l.date, body: body, h: h };
    });
  });

  var token = ScriptApp.getOAuthToken();
  var notes = [];

  // ---- one calendar per category
  var cats = cfg.categories.filter(function (c) { return c && typeof c.id === 'string' && c.id; })
    .map(function (c) { return { key: c.id, name: CAL.PREFIX + String(c.name || 'Category').slice(0, 40), color: String(c.color || '#8a91a0') }; });
  if (usesNoCat || st.cals._) cats.push({ key: '_', name: CAL.PREFIX + CAL.NO_CAT_NAME, color: String(cfg.uncategorizedColor || '#8a91a0') });
  // EVERY category has its own calendar, even before it has events (they are made one at a time, see calEnsureCalendars_)
  calEnsureCalendars_(st, cats, token, tz, notes);
  // a category that was deleted in the app: its calendar is deleted too (after its events moved to "No category" below).
  // Safety: when the saved config has no categories at all, nothing is deleted unless you ask for a full sync (a bad read must never wipe calendars).
  var removed = Object.keys(st.cals).filter(function (k) { return k !== '_' && !catById[k]; });
  if (removed.length && !cfg.categories.length && !opts.full) { notes.push('Not deleting calendars: the saved config has no categories (run a full sync to confirm).'); removed = []; }

  // ---- plan
  var upserts = [], deletes = [], same = 0, waiting = 0;
  Object.keys(desired).forEach(function (id) {
    var d = desired[id], prev = st.items[id];
    if (!st.cals[d.ck]) { waiting++; return; }                     // its calendar could not be made: counted as an error below, so the next tick retries
    if (opts.force || !prev || prev[0] !== d.ck || prev[1] !== d.h) upserts.push(id); else same++;
  });
  Object.keys(st.items).forEach(function (id) {
    var prev = st.items[id], d = desired[id];
    var moved = d && d.ck !== prev[0];
    var gone = !d && prev[2] >= today;                             // days before today are history: never deleted
    if ((moved || gone) && st.cals[prev[0]] && removed.indexOf(prev[0]) < 0) deletes.push({ id: id, calId: st.cals[prev[0]].id, track: true });
    else if (!d && prev[2] < today) delete st.items[id];
  });

  // full repair: list what the calendars really hold and remove strays of today and later
  if (opts.full) {
    var keys = Object.keys(st.cals);
    var off = Utilities.formatDate(new Date(), tz, 'XXX');
    var q = 'privateExtendedProperty=' + encodeURIComponent('clock=1') + '&singleEvents=true&showDeleted=false&maxResults=2500' +
      '&fields=' + encodeURIComponent('items(id,start)') +
      '&timeMin=' + encodeURIComponent(calAddDays_(today, -1) + 'T00:00:00' + off) +
      '&timeMax=' + encodeURIComponent(calAddDays_(today, 3) + 'T00:00:00' + off);
    var lists = calRun_(keys.map(function (k) { return calReq_(token, 'GET', '/calendars/' + encodeURIComponent(st.cals[k].id) + '/events', null, q); }));
    lists.forEach(function (r, i) {
      if (r.code !== 200) return;
      var items = (calJson_(r.text).items) || [];
      items.forEach(function (ev) {
        var date = ev.start && ev.start.dateTime ? String(ev.start.dateTime).slice(0, 10) : '';
        var want = desired[ev.id];
        if (date >= today && (!want || want.ck !== keys[i])) deletes.push({ id: ev.id, calId: st.cals[keys[i]].id, track: false });
      });
    });
  }

  // ---- go: deletes and first attempts together, in parallel
  var errors = [], created = 0, updated = 0, deleted = 0;
  var wave1 = [], meta1 = [];
  deletes.forEach(function (d) {
    wave1.push(calReq_(token, 'DELETE', '/calendars/' + encodeURIComponent(d.calId) + '/events/' + d.id, null, 'sendUpdates=none'));
    meta1.push({ t: 'del', d: d });
  });
  upserts.forEach(function (id) {
    var dd = desired[id], prev = st.items[id];
    var put = !!prev && prev[0] === dd.ck && !opts.force;
    wave1.push(put ? calPut_(token, st, dd) : calPost_(token, st, dd));
    meta1.push({ t: put ? 'put' : 'post', id: id, dd: dd });
  });
  var res1 = calRun_(wave1), wave2 = [], meta2 = [];
  res1.forEach(function (r, i) {
    var m = meta1[i];
    if (m.t === 'del') {
      if (r.code === 204 || r.code === 200 || r.code === 404 || r.code === 410) { deleted++; if (m.d.track) delete st.items[m.d.id]; }
      else errors.push('delete ' + calErr_(r));
    } else if (r.code === 200) {
      (m.t === 'put' ? updated++ : created++); st.items[m.id] = [m.dd.ck, m.dd.h, m.dd.date];
    } else if (m.t === 'post' && r.code === 409) {                 // the id exists (an earlier try, or a deleted entry): update it
      wave2.push(calPut_(token, st, m.dd)); meta2.push({ id: m.id, dd: m.dd, kind: 'updated' });
    } else if (m.t === 'put' && r.code === 404) {                  // somebody removed it from the calendar: put it back
      wave2.push(calPost_(token, st, m.dd)); meta2.push({ id: m.id, dd: m.dd, kind: 'created' });
    } else if (m.t === 'post' && r.code === 404) {                 // the calendar itself is gone: make it again next time
      delete st.cals[m.dd.ck]; errors.push('calendar for ' + m.dd.ck + ' is missing, recreating');
    } else errors.push(m.t + ' ' + calErr_(r));
  });
  if (wave2.length) {
    calRun_(wave2).forEach(function (r, i) {
      var m = meta2[i];
      if (r.code === 200) { m.kind === 'created' ? created++ : updated++; st.items[m.id] = [m.dd.ck, m.dd.h, m.dd.date]; }
      else errors.push('write ' + calErr_(r));
    });
  }

  // ---- delete the calendars of deleted categories (their events are already copied to "No category")
  if (removed.length && !errors.length) {
    var delReqs = removed.map(function (k) { return calReq_(token, 'DELETE', '/calendars/' + encodeURIComponent(st.cals[k].id), null, ''); });
    calRun_(delReqs).forEach(function (r, i) {
      var k = removed[i];
      if (r.code === 204 || r.code === 200 || r.code === 404 || r.code === 410) {
        delete st.cals[k]; deleted++;
        Object.keys(st.items).forEach(function (id) { if (st.items[id][0] === k) delete st.items[id]; });
      } else errors.push('delete calendar ' + calErr_(r));
    });
  }

  if (waiting) errors.push(waiting + ' event(s) not synced yet: ' + (notes[0] || 'their calendar does not exist yet') + ' (retrying)');

  // ---- remember
  Object.keys(st.items).forEach(function (id) { if (st.items[id][2] < calAddDays_(today, -CAL.KEEP_DAYS)) delete st.items[id]; });
  if (!errors.length) st.rev = rev;                                // otherwise the next tick tries again (everything is idempotent)
  st.at = new Date().toISOString();
  st.err = errors.length ? errors.slice(0, 3).join('; ') : '';
  calSave_(props, all, st);
  var out = { synced: true, created: created, updated: updated, deleted: deleted, same: same, ms: Date.now() - t0 };
  if (errors.length) out.error = errors.slice(0, 3).join('; ');
  if (notes.length) out.note = notes.join(' ');
  return out;
}

// ------------------------------------------------------------------ calendars (one per category)

function calEnsureCalendars_(st, cats, token, tz, notes) {
  var MARK = 'Analog Clock category:';
  var need = cats.filter(function (c) { return !st.cals[c.key]; });
  if (need.length) {
    // after a lost bookkeeping the calendars may already exist: find them by their marker instead of duplicating them
    var listed = calRun_([calReq_(token, 'GET', '/users/me/calendarList', null, 'maxResults=250&fields=' + encodeURIComponent('items(id,description)'))])[0];
    var existing = listed.code === 200 ? (calJson_(listed.text).items || []) : [];
    need = need.filter(function (c) {
      for (var i = 0; i < existing.length; i++) {
        if (existing[i].description === MARK + c.key) { st.cals[c.key] = { id: existing[i].id, n: '', c: '' }; return false; }
      }
      return true;
    });
    // one at a time with a short pause: Google rejects a burst of calendar creations ("Calendar usage limits exceeded")
    for (var i = 0; i < need.length; i++) {
      if (i) Utilities.sleep(500);
      var r = calRun_([calReq_(token, 'POST', '/calendars', { summary: need[i].name, description: MARK + need[i].key, timeZone: tz })])[0];
      var id = r.code === 200 ? calJson_(r.text).id : '';
      if (id) st.cals[need[i].key] = { id: id, n: need[i].name, c: '' };
      else { notes.push('Could not create calendar "' + need[i].name + '": ' + calErr_(r)); break; }   // the rest would fail the same way: try again next tick
    }
  }
  // names and colours follow the categories
  var reqs = [], meta = [];
  cats.forEach(function (c) {
    var rec = st.cals[c.key];
    if (!rec) return;
    if (rec.n !== c.name) { reqs.push(calReq_(token, 'PATCH', '/calendars/' + encodeURIComponent(rec.id), { summary: c.name }, 'fields=id')); meta.push({ rec: rec, f: 'n', v: c.name }); }
    if (rec.c !== c.color && /^#[0-9a-f]{6}$/i.test(c.color)) {
      reqs.push(calReq_(token, 'PATCH', '/users/me/calendarList/' + encodeURIComponent(rec.id),
        { backgroundColor: c.color, foregroundColor: calContrast_(c.color), selected: true }, 'colorRgbFormat=true&fields=id'));
      meta.push({ rec: rec, f: 'c', v: c.color });
    }
  });
  if (reqs.length) calRun_(reqs).forEach(function (r, i) { if (r.code === 200) meta[i].rec[meta[i].f] = meta[i].v; });
}

function calContrast_(hex) {
  var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#000000' : '#ffffff';
}

// ------------------------------------------------------------------ events

/** [[startMin, endMin], ...] within one day (0..1440). Alarm = ALARM_MIN minutes. Past midnight = a second piece the same day. */
function calSegments_(l) {
  var p = String(l.time).split(':'), start = Number(p[0]) * 60 + Number(p[1]);
  if (l.alarm) return [[start, Math.min(start + CAL.ALARM_MIN, 1440)]];
  var dur = Math.max(1, Math.min(1440, Math.round(Number(l.durationMinutes) || 30)));
  var end = start + dur;
  return end <= 1440 ? [[start, end]] : [[start, 1440], [0, end - 1440]];
}

/** The notification (countdown arc) is the calendar's pop-up reminder, as many minutes before the start as the arc is long. */
function calReminders_(l, segIndex) {
  var o = [];
  if (segIndex === 0) {
    if (l.reminder) o.push({ method: 'popup', minutes: Math.max(5, Math.min(719, Math.round(Number(l.windowMin) || 60))) });   // same rule as the countdown arc in the page
    if (l.alarm || (CAL.EVENT_START_POPUP && l.chime !== false)) o.push({ method: 'popup', minutes: 0 });
  }
  return { useDefault: false, overrides: o };
}

function calReqEvents_(calId) { return '/calendars/' + encodeURIComponent(calId) + '/events'; }
function calPost_(token, st, dd) {
  return calReq_(token, 'POST', calReqEvents_(st.cals[dd.ck].id), dd.body, 'sendUpdates=none&fields=id');
}
function calPut_(token, st, dd) {
  return calReq_(token, 'PUT', calReqEvents_(st.cals[dd.ck].id) + '/' + dd.body.id, dd.body, 'sendUpdates=none&fields=id');
}

/** Stable id from the app's event id: hex is valid for Calendar ids, and a retry hits the same entry instead of adding one. */
function calEventId_(appId, date, seg) {
  return calMd5_('clk|' + appId + '|' + date + '|' + seg).slice(0, 26);
}
function calHash_(v) { return calMd5_(JSON.stringify(v)).slice(0, 10); }
function calMd5_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function calAddDays_(key, n) {
  var p = key.split('-');
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10);
}
function calDt_(date, min) {
  if (min >= 1440) return calAddDays_(date, 1) + 'T00:00:00';
  return date + 'T' + ('0' + Math.floor(min / 60)).slice(-2) + ':' + ('0' + (min % 60)).slice(-2) + ':00';
}

// ------------------------------------------------------------------ Calendar API, in parallel

function calReq_(token, method, path, body, qs) {
  var r = {
    url: 'https://www.googleapis.com/calendar/v3' + path + (qs ? '?' + qs : ''),
    method: method.toLowerCase(), muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token }
  };
  if (body) { r.contentType = 'application/json'; r.payload = JSON.stringify(body); }
  return r;
}

/** Sends the requests in parallel (CAL.BATCH at a time); rate-limit and server errors are retried with a growing pause. */
function calRun_(reqs) {
  var out = new Array(reqs.length);
  var pending = reqs.map(function (_, i) { return i; });
  for (var attempt = 0; attempt < 4 && pending.length; attempt++) {
    if (attempt) Utilities.sleep(700 * attempt * attempt);
    var retry = [];
    for (var s = 0; s < pending.length; s += CAL.BATCH) {
      var idx = pending.slice(s, s + CAL.BATCH);
      var resp = UrlFetchApp.fetchAll(idx.map(function (i) { return reqs[i]; }));
      resp.forEach(function (r, j) {
        var code = r.getResponseCode(), text = r.getContentText(), i = idx[j];
        out[i] = { code: code, text: text };
        if (code === 429 || code >= 500 || (code === 403 && /rateLimit|quota/i.test(text))) retry.push(i);
      });
    }
    pending = retry;
  }
  return out;
}
/** "403 Calendar API has not been used in project ..." etc. as one short readable line, with the fix for the usual cause. */
function calErr_(r) {
  var j = calJson_(r.text), m = (j.error && (j.error.message || (typeof j.error === 'string' ? j.error : ''))) || String(r.text || '');
  m = String(m).replace(/\s+/g, ' ').slice(0, 160);
  var hint = /has not been used|accessNotConfigured|SERVICE_DISABLED|is disabled/i.test(String(r.text))
    ? ' Turn on the Calendar advanced service (docs/SETUP.md, step 10) and deploy a new version.' : '';
  return r.code + ' ' + m + hint;
}
function calJson_(t) { try { return JSON.parse(t) || {}; } catch (e) { return {}; } }

// ------------------------------------------------------------------ bookkeeping (Script Properties)
// cal_st        {rev, cals:{categoryId|'_' : {id, n, c}}, at, err}
// cal_i_<date>_<n>  [[eventId, categoryKey, hash], ...]  (60 per property: a property holds at most 9 KB)

function calLoad_(all) {
  var st = { rev: 0, cals: {}, items: {}, at: '', err: '' };
  try {
    if (all.cal_st) { var s = JSON.parse(all.cal_st); st.rev = s.rev || 0; st.cals = s.cals || {}; st.at = s.at || ''; st.err = s.err || ''; }
  } catch (e) { /* start clean: calendars are found again by their marker */ }
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('cal_i_') !== 0) return;
    var date = k.slice(6, 16);
    try { JSON.parse(all[k]).forEach(function (r) { st.items[r[0]] = [r[1], r[2], date]; }); } catch (e) { /* ignore */ }
  });
  return st;
}
function calHead_(st) { return JSON.stringify({ rev: st.rev, cals: st.cals, at: st.at, err: st.err }); }

function calSave_(props, oldAll, st) {
  var out = { cal_st: calHead_(st) }, byDate = {};
  Object.keys(st.items).forEach(function (id) {
    var it = st.items[id];
    (byDate[it[2]] = byDate[it[2]] || []).push([id, it[0], it[1]]);
  });
  Object.keys(byDate).forEach(function (d) {
    for (var i = 0, n = 0; i < byDate[d].length; i += 60, n++) out['cal_i_' + d + '_' + n] = JSON.stringify(byDate[d].slice(i, i + 60));
  });
  Object.keys(oldAll).forEach(function (k) { if (k.indexOf('cal_i_') === 0 && !(k in out)) props.deleteProperty(k); });
  props.setProperties(out, false);
}