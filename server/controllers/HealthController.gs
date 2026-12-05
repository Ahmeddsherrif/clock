const HealthController = {
  health() {
    return { service: 'analog-clock-sync', kinds: Config.KINDS, revs: DocumentRepo.revisions(), time: new Date().toISOString() };
  }
};
