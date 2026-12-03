/**
 * TEST DATA ONLY. Shared set-up for the pre-launch scenario tests: a throw-away DATA_DIR, the
 * app with MOCKED providers (test/fixtures/advisorFixtures.js) and a small cookie-keeping client.
 * Must be required before src/app so DATA_DIR points at the temporary folder.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

if (!process.env.TIA_PRELAUNCH_DATA_DIR) {
  process.env.TIA_PRELAUNCH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tia-prelaunch-'));
}
process.env.DATA_DIR = process.env.TIA_PRELAUNCH_DATA_DIR;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DUFFEL_ACCESS_TOKEN;
delete process.env.UNSPLASH_ACCESS_KEY;
delete process.env.PEXELS_API_KEY;

const { createApp } = require('../../src/app');
const { fakeFetch, TODAY } = require('../fixtures/advisorFixtures');

/** A request the advisor can plan without questions (TEST DATA). */
const PLANNABLE = 'TEST DATA: two adults from Minneapolis, warm beach week in January 2027, total budget $3,000, Cancun all-inclusive.';

async function startApp({ fetchOptions = {}, configure } = {}) {
  const app = createApp({ testCenter: { dataDir: path.join(process.env.DATA_DIR, 'test-center') } });
  app.locals.advisorFetch = fakeFetch(fetchOptions);
  app.locals.advisorToday = TODAY;
  if (configure) configure(app);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { app, base, close: () => new Promise((resolve) => server.close(resolve)) };
}

/** A visitor with its own cookie jar. Same-origin by default for POSTs. */
function visitor(base) {
  const jar = {};
  const cookieHeader = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  async function req(method, url, { form, json, headers = {}, origin = base, raw } = {}) {
    const h = { Cookie: cookieHeader(), ...headers };
    let body;
    if (form) {
      body = new URLSearchParams(form).toString();
      h['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (json !== undefined) {
      body = JSON.stringify(json);
      h['Content-Type'] = 'application/json';
    } else if (raw !== undefined) {
      body = raw;
      h['Content-Type'] = h['Content-Type'] || 'application/json';
    }
    if (method !== 'GET' && origin) h.Origin = origin;
    const res = await fetch(`${base}${url}`, { method, headers: h, body, redirect: 'manual' });
    const setCookies = res.headers.getSetCookie?.() || [];
    for (const c of setCookies) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      const v = kv.slice(i + 1);
      if (v === '') delete jar[kv.slice(0, i)];
      else jar[kv.slice(0, i)] = v;
    }
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { status: res.status, headers: res.headers, text, json: data, setCookies, location: res.headers.get('location') };
  }
  return { req, jar };
}

async function planTrip(v, request = PLANNABLE) {
  const r = await v.req('POST', '/api/advisor/plan', { json: { request } });
  if (!r.json?.trip) throw new Error(`plan failed: ${r.status} ${r.text.slice(0, 300)}`);
  return r.json.trip;
}

async function signUp(v, email, password = 'TEST-DATA-password-123') {
  return v.req('POST', '/advisor/signup', { form: { email, password, name: 'Test Data' } });
}

module.exports = { startApp, visitor, planTrip, signUp, PLANNABLE, TODAY };
