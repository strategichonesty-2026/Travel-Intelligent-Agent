const { REQUIREMENTS } = require('./catalog/requirements');
const { TEST_CASES } = require('./catalog/testCases');
const { FIXTURES } = require('./catalog/fixtures');
const { DEFINITION_TABLES, LOG_TABLES } = require('./store');

/**
 * Schema migrations for Test Center storage. Every migration is additive: it may create files
 * or add/refresh definition records, but never deletes, truncates or rewrites history. Each
 * applied migration is recorded once in schema_migrations.jsonl; re-running is a no-op.
 */

const MIGRATIONS = [
  {
    id: '001_create_test_center_tables',
    description: 'Create requirements, test cases, fixtures, test runs, test results, evidence and app versions tables.',
    up(store) {
      store.ensureDir();
      for (const t of [...DEFINITION_TABLES, ...LOG_TABLES]) store.ensureTable(t);
    },
  },
  {
    id: '002_seed_acceptance_requirements_and_test_cases',
    description: 'Seed the 12 Definition of Done requirements, the Test Center requirement and their test case definitions. Seeds no results: everything starts as NOT RUN.',
    up(store) {
      syncCatalog(store);
    },
  },
  {
    id: '003_seed_msp_january_2027_fixture',
    description: 'Seed the January 2027 MSP benchmark as a labelled test fixture.',
    up(store) {
      store.upsertDefinitions('fixtures', FIXTURES);
    },
  },
  {
    id: '004_create_manual_results',
    description: 'Create the append-only table for the owner\'s Manual Test Center results (scenarios A to H).',
    up(store) {
      store.ensureTable('manual_results');
    },
  },
];

// Definitions come from code, so they are refreshed at every start. History is never touched.
function syncCatalog(store) {
  store.upsertDefinitions('requirements', REQUIREMENTS);
  store.upsertDefinitions('test_cases', TEST_CASES);
  store.upsertDefinitions('fixtures', FIXTURES);
}

function migrate(store) {
  store.ensureDir();
  store.ensureTable('schema_migrations');
  const applied = new Set(store.readLog('schema_migrations').map((m) => m.id));
  const ran = [];
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    m.up(store);
    store.append('schema_migrations', { id: m.id, description: m.description, appliedAt: new Date().toISOString() });
    ran.push(m.id);
  }
  syncCatalog(store);
  return { ran, total: MIGRATIONS.length };
}

module.exports = { migrate, syncCatalog, MIGRATIONS };
