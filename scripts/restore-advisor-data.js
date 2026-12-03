#!/usr/bin/env node
/**
 * Restore the advisor data file from a backup (docs/BACKUP_AND_RECOVERY.md).
 *
 *   npm run data:backups               list the daily copies in DATA_DIR/backups
 *   npm run data:restore               restore the newest good copy
 *   npm run data:restore -- <name|path> restore a named copy, or a downloaded file
 *
 * The current file is never deleted: it is kept as advisor.local.json.before-restore-<time>.
 * Stop the app (or redeploy) after restoring so it reads the restored file.
 */
require('dotenv').config({ quiet: true });
const backup = require('../src/advisor/backup');

const args = process.argv.slice(2);
if (args[0] === '--list') {
  const list = backup.listBackups();
  if (!list.length) console.log(`No backups in ${backup.backupDir()}`);
  for (const b of list) console.log(`${b.name}  ${Math.round(b.bytes / 1024)} KB  ${b.modifiedAt}`);
  process.exit(0);
}
const result = backup.restore({ from: args[0] || null });
if (!result.ok) {
  console.error(`Restore failed: ${result.error}`);
  process.exit(1);
}
console.log(`Restored from ${result.from}: ${result.users} accounts, ${result.trips} trips.${result.keptAside ? ` Previous file kept as ${result.keptAside}.` : ''}`);
