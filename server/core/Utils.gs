const Utils = {
  require(obj, fields) {
    fields.forEach((f) => {
      if (!obj || obj[f] === undefined || obj[f] === '') throw Errors.badRequest('Missing field: ' + f);
    });
  },
  /** The revision a change was based on: a whole number, 0 when the client never saw the kind. */
  revision(v) {
    const n = Number(v);
    return isFinite(n) && n > 0 ? Math.floor(n) : 0;
  },
  /** Re-entrant script lock: writes never overlap. Calendar.gs uses the user lock, so the two never wait for each other. */
  withLock(fn) {
    if (Utils.locked_) return fn();
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(Config.LOCK_MS)) throw Errors.busy();
    Utils.locked_ = true;
    try {
      return fn();
    } finally {
      Utils.locked_ = false;
      lock.releaseLock();
    }
  }
};
