/** Input checks for POST /sync. */
const SyncController = {
  exchange(req) {
    const pushes = req.body.pushes === undefined ? [] : req.body.pushes;
    const known = req.body.known === undefined ? {} : req.body.known;
    if (!Array.isArray(pushes)) throw Errors.badRequest('pushes must be a list');
    if (pushes.length > Config.MAX_BATCH) throw Errors.badRequest('pushes is limited to ' + Config.MAX_BATCH);
    if (!known || typeof known !== 'object' || Array.isArray(known)) throw Errors.badRequest('known must be an object');
    pushes.forEach((p) => {
      if (!p || !Config.isKind(p.k)) throw Errors.badRequest('Every push needs k: ' + Config.KINDS.join(', '));
      DocumentController.checkJson(p.json);
    });
    return SyncService.exchange(pushes, known);
  }
};
