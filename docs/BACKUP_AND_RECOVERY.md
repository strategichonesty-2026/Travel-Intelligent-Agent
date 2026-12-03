# Backup and recovery (pre-launch Phase B, 2026-12)

All customer data (accounts, trips, share links, search history, feedback) lives in one file:
`DATA_DIR/advisor.local.json` (on Railway, `/data/advisor.local.json` on the 1 GB volume).
The Test Center keeps its own append-only files in `/data/test-center/`.

## What happens automatically (free)

| When | What | Where |
|---|---|---|
| Every write | Written to a temp file, then renamed, so a crash cannot leave half a file | `advisor.local.json` |
| Before a data format change | A copy of the old file | `advisor.local.json.backup-v<N>` |
| 5 minutes after start, then daily | A checked copy (must be valid JSON with users, trips, sessions, shares, searches). The newest 7 are kept. A damaged file is never copied over good copies. | `/data/backups/advisor-<time>.json` |
| At start-up, if the file is unreadable | The damaged file is kept aside (never deleted) and the newest good daily copy is used. The admin page shows a warning. With no copy, the app starts empty. | `advisor.local.json.unreadable-<time>` |

Daily copies live on the same volume. They protect against a damaged or wrongly changed file,
**not** against losing the volume itself.

## What the owner should do

- **Download a copy now and then** from the advisor admin page (`/advisor/admin`, "Download a
  backup now"). It holds customer data: keep it private (for example, an encrypted folder).
  Every download is logged in `/data/admin-access.jsonl` and listed on the admin page.
- Optional, paid, needs approval: Railway volume backups (Railway's own feature, billed by storage).
  Not turned on; Gopu said no paid backup services without approval.

## How to restore

On the server (Railway shell) or locally with `DATA_DIR` set:

```
npm run data:backups              # list daily copies
npm run data:restore              # restore the newest good copy
npm run data:restore -- <name>    # restore a named daily copy
npm run data:restore -- /path/to/advisor-backup-2026-12-03.json   # a downloaded copy
```

The restore checks the copy first and refuses a broken one. The current file is kept as
`advisor.local.json.before-restore-<time>`, never deleted. Restart the service afterwards.

Lost file (deleted volume contents): restore from the newest daily copy if the volume still has
it, otherwise upload a downloaded copy to the volume and restore it by path.

## Privacy and backups

Deleted accounts and trips leave the live file at once. They stay in daily copies until those roll
off (7 days); the privacy page says so. Downloaded copies are the owner's responsibility.

## Tested

REQ-48, TC-BAK-001 to 010 (`test/prelaunch/backup.test.js`) on temporary storage: daily copy and
pruning, refusing to copy a damaged file, recovery from a corrupted file at start-up, restore of a
lost file, refusing a broken backup, keeping the current file aside, the restore command,
owner-only download, the access log, and start-up with no backup at all.
