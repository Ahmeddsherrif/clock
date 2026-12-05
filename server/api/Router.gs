/** Matches "METHOD path" against the route table and calls the handler with {params, query, body}. */
const Router = {
  dispatch(req) {
    const parts = req.path.replace(/^\/+|\/+$/g, '').split('/').map(decodeURIComponent);
    const allowed = [];
    for (const [method, pattern, handler] of Routes.list()) {
      const params = this.match(pattern.split('/'), parts);
      if (!params) continue;
      if (method !== req.method) { allowed.push(method); continue; }
      return handler(Object.assign({ params: params }, req));
    }
    if (allowed.length) throw new ApiError(405, req.method + ' is not allowed here. Use: ' + allowed.join(', '));
    throw Errors.notFound('Unknown route: ' + req.method + ' /' + parts.join('/'));
  },
  match(pattern, parts) {
    if (pattern.length !== parts.length) return null;
    const params = {};
    const ok = pattern.every((seg, i) => {
      if (seg.charAt(0) !== ':') return seg === parts[i];
      params[seg.slice(1)] = parts[i];
      return parts[i] !== '';
    });
    return ok ? params : null;
  }
};
