/** Input checks for /documents. */
const DocumentController = {
  list() {
    return { documents: SyncService.list() };
  },
  read(req) {
    return SyncService.read(DocumentController.kind(req.params.kind));
  },
  save(req) {
    const kind = DocumentController.kind(req.params.kind);
    DocumentController.checkJson(req.body.json);
    return SyncService.save(kind, req.body.json, req.body.base);
  },
  kind(name) {
    if (!Config.isKind(name)) throw Errors.notFound('Unknown document: ' + name + '. Use one of: ' + Config.KINDS.join(', '));
    return name;
  },
  checkJson(json) {
    if (typeof json !== 'string') throw Errors.badRequest('json must be a string');
    if (json.length > Config.MAX_JSON) throw Errors.tooLarge('json is larger than ' + Config.MAX_JSON + ' characters');
  }
};
