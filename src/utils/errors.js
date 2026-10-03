// An Error that carries an HTTP status, so the error handler knows what to send.
// Use it anywhere: throw new HttpError(404, "Workout not found");
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Any URL that no router matched.
const notFound = (req, res) => {
  res.status(404).json({ message: `Not found: ${req.method} ${req.originalUrl}` });
};

// Express 5 sends every thrown error (even from async routes) here,
// so routes don't need try/catch.
const errorHandler = (err, req, res, next) => {
  // A bad id in the URL, like /api/workouts/abc
  if (err.name === "CastError") return res.status(400).json({ message: "Invalid id" });
  // A duplicate value in a unique field, like an email that already exists
  if (err.code === 11000) return res.status(409).json({ message: "That already exists" });

  const status = err.status || 500;
  if (status === 500) console.error(err);
  // Never send raw error text for unexpected errors: it can leak internals.
  res.status(status).json({ message: status === 500 ? "Something went wrong" : err.message });
};

module.exports = { HttpError, notFound, errorHandler };
