/**
 * Per-request context for the shared page shell (header, active page, admin link). Pages are
 * rendered by plain functions that do not receive the request, so the shared header reads the
 * request from here instead of every view call passing it along. Presentation only: nothing here
 * changes what a route does or returns.
 */

const { AsyncLocalStorage } = require('async_hooks');

const storage = new AsyncLocalStorage();

function middleware(req, res, next) {
  storage.run({ req }, next);
}

function currentRequest() {
  return storage.getStore()?.req || null;
}

module.exports = { middleware, currentRequest };
