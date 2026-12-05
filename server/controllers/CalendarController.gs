/** The optional one-way copy to Google Calendar. The work is in Calendar.gs. */
const CalendarController = {
  sync(req) {
    return calendarSyncNow(String(req.query.full || req.body.full || '') === '1' || req.body.full === true);
  },
  status() {
    return calendarStatus_();
  }
};
