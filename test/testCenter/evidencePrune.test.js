const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { Buffer } = require('buffer');
const os = require('os');
const path = require('path');
const { createStore } = require('../../src/testCenter/store');
const { pruneOldEvidenceFiles } = require('../../src/testCenter/ingest');

test('Test Center keeps evidence files only for the newest runs and never touches records', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-prune-'));
  const store = createStore({ dir });
  store.ensureDir();
  ['test_runs', 'evidence'].forEach((t) => store.ensureTable(t));
  const runs = [1, 2, 3].map((n) => ({ id: `run${n}`, finishedAt: `2026-12-0${n}T00:00:00Z` }));
  store.append('test_runs', runs);
  const ev = runs.map((r) => ({ id: `ev_${r.id}`, runId: r.id, storedFile: store.saveEvidenceFile(`ev_${r.id}`, 'png', Buffer.from('x'.repeat(100))) }));
  store.append('evidence', ev);
  const out = pruneOldEvidenceFiles(store, { keepRuns: 2 });
  assert.equal(out.files, 1);
  assert.deepEqual(store.listEvidenceFiles().sort(), ['ev_run2.png', 'ev_run3.png']);
  assert.equal(store.readLog('evidence').length, 3);
  assert.equal(store.readLog('test_runs').length, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});
