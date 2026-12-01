/**
 * TEST DATA ONLY. Starts the app on a throw-away Test Center storage directory so Test Center
 * tests never touch real results. Reports built here are labelled "TEST DATA" and are never
 * sent to a deployed site.
 */
const fs = require('fs');
const { Buffer } = require('buffer');
const os = require('os');
const path = require('path');
const { createApp } = require('../../src/app');

const ADMIN_PASSWORD = 'test-only-admin-password';
const INGEST_TOKEN = 'test-only-ingest-token-0123456789';

function useTestSecrets() {
  process.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
  process.env.TEST_CENTER_INGEST_TOKEN = INGEST_TOKEN;
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tia-test-center-'));
}

async function startApp({ dataDir = tempDir(), pollMs, env } = {}) {
  const app = createApp({ testCenter: { dataDir, pollMs, env } });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    dataDir,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const adminHeader = () => ({ Authorization: `Basic ${Buffer.from(`admin:${ADMIN_PASSWORD}`).toString('base64')}` });

let seq = 0;
function makeReport({ id, commit = 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0', branch = 'test-branch', finishedAt, results, evidence = [], kind = 'automated', reviewer } = {}) {
  seq += 1;
  const end = finishedAt || new Date(Date.UTC(2026, 11, 1, 10, 0, seq)).toISOString();
  return {
    format: 'tia-test-report/v1',
    run: {
      id: id || `test-data-run-${process.pid}-${seq}`,
      kind,
      reviewer,
      source: 'local',
      environment: 'TEST DATA (automated test)',
      commit,
      branch,
      startedAt: new Date(Date.parse(end) - 1000).toISOString(),
      finishedAt: end,
    },
    results,
    evidence,
  };
}

async function ingest(base, report, headers = { Authorization: `Bearer ${INGEST_TOKEN}` }) {
  const res = await fetch(`${base}/api/test-center/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/vnd.tia-test-report+json', ...headers },
    body: JSON.stringify(report),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function getText(base, url, headers = {}) {
  const res = await fetch(`${base}${url}`, { headers });
  return { status: res.status, text: await res.text() };
}

async function getJson(base, url, headers = {}) {
  const res = await fetch(`${base}${url}`, { headers });
  return { status: res.status, body: await res.json().catch(() => null) };
}

function requirementIdsInPage(html) {
  return [...html.matchAll(/<details class="req" id="([A-Z]+-\d{2})"/g)].map((m) => m[1]);
}

module.exports = {
  ADMIN_PASSWORD, INGEST_TOKEN, useTestSecrets, tempDir, startApp, adminHeader, makeReport, ingest,
  getText, getJson, requirementIdsInPage,
};
