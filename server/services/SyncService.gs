/** The revision rules. Callers validate input (controllers); this file decides what is saved and what is refused. */
const SyncService = {
  /** Every kind with its current revision. */
  list() {
    const revs = DocumentRepo.revisions();
    return Config.KINDS.map((k) => ({ kind: k, rev: revs[k] }));
  },

  /** One kind as saved, or {rev: 0, json: null} when nothing was saved yet. */
  read(kind) {
    const rev = DocumentRepo.revisions()[kind];
    return { kind: kind, rev: rev, json: rev > 0 ? DocumentRepo.read(kind, rev) : null };
  },

  /**
   * Save `json` if it was made on the current revision. If somebody saved in between the change is refused with a 409
   * that carries their copy: the page merges and sends again. Nothing is lost.
   */
  save(kind, json, base) {
    const result = Utils.withLock(() => this.apply_(DocumentRepo.revisions(), kind, json, base));
    if (result === 'conflict') throw Errors.conflict('Changed by another device. Merge and send again.', this.read(kind));
    return { kind: kind, rev: DocumentRepo.revisions()[kind] };
  },

  /**
   * One round trip for a polling page.
   * @param {Array}  pushes  [{k, json, base}]
   * @param {Object} known   {config, running, done}: the revisions the page already holds
   * @return {Object} {revs, data, accepted, conflicts, ts}
   *   revs      current revision of every kind
   *   data      json of every kind that is newer than `known` (including kinds whose push was refused)
   *   accepted  kinds whose push was saved
   *   conflicts kinds whose push was refused because someone saved in between (their copy is in `data`)
   */
  exchange(pushes, known) {
    const accepted = [];
    const conflicts = [];
    let revs;
    if (pushes.length) {
      revs = Utils.withLock(() => {
        const current = DocumentRepo.revisions();
        pushes.forEach((p) => {
          const outcome = this.apply_(current, p.k, p.json, p.base);
          (outcome === 'conflict' ? conflicts : accepted).push(p.k);
        });
        return current;
      });
    } else {
      revs = DocumentRepo.revisions();
    }
    const data = {};
    Config.KINDS.forEach((k) => {
      if (accepted.indexOf(k) < 0 && revs[k] > 0 && Utils.revision(known[k]) !== revs[k]) {
        const json = DocumentRepo.read(k, revs[k]);
        if (json !== null) data[k] = json;
      }
    });
    return { revs: revs, data: data, accepted: accepted, conflicts: conflicts, ts: Date.now() };
  },

  /** Inside the lock. Updates `revs` when it saves. Returns 'saved', 'same' or 'conflict'. */
  apply_(revs, kind, json, base) {
    if (Utils.revision(base) === revs[kind]) {
      revs[kind] = revs[kind] + 1;
      DocumentRepo.write(kind, json, revs[kind]);
      return 'saved';
    }
    if (revs[kind] > 0 && DocumentRepo.read(kind, revs[kind]) === json) return 'same';   // somebody saved exactly this: nothing to do
    return 'conflict';
  }
};
