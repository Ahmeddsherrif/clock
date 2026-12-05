/** An error that carries the HTTP-style status the client should see. `data` is sent along (a conflict returns the current copy). */
class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

const Errors = {
  badRequest: (m) => new ApiError(400, m),
  unauthorized: (m) => new ApiError(401, m),
  notFound: (m) => new ApiError(404, m),
  conflict: (m, data) => new ApiError(409, m, data),
  tooLarge: (m) => new ApiError(413, m),
  busy: () => new ApiError(503, 'Busy, retry shortly')
};
