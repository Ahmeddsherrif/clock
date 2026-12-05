/** The whole API surface. To add an endpoint, add one line here. */
const Routes = {
  list() {
    const H = HealthController, D = DocumentController, S = SyncController, C = CalendarController;
    return [
      ['GET', 'health', H.health],

      // the saved data: one JSON document per kind (config, running, done)
      ['GET', 'documents', D.list],
      ['GET', 'documents/:kind', D.read],
      ['PUT', 'documents/:kind', D.save],

      // one round trip for everything the page needs: push changes, learn what is newer
      ['POST', 'sync', S.exchange],

      // optional one-way copy to Google Calendar (Calendar.gs)
      ['GET', 'calendar/status', C.status],
      ['POST', 'calendar/sync', C.sync]
    ];
  }
};
