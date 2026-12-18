// Moving a database from one computer to another (e.g. the local data onto a hosted disk).
//
// The running app keeps its database open, so a copy cannot simply be put over it. Instead the copy is placed at
// <data dir>/import/app.db and the app is restarted: before the database is opened, the copy is checked and put in
// place. The database it replaces is kept as app.db.replaced-<time> until it is deleted by hand.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function adoptImport(dataDir, log = console) {
  const src = path.join(dataDir, 'import', 'app.db'), dest = path.join(dataDir, 'app.db');
  if (!fs.existsSync(src)) return null;
  // A copy still being uploaded, or a damaged one, is left where it is and the current database stays.
  let ok = false;
  try {
    const db = new DatabaseSync(src, { readOnly: true });
    try { ok = db.prepare('PRAGMA quick_check').get()?.quick_check === 'ok' && db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'mentions'").get() != null; } finally { db.close(); }
  } catch (e) { log.error(`Imported database not used: ${e.message}`); return { used: false, reason: e.message }; }
  if (!ok) { log.error('Imported database not used: it failed its check'); return { used: false, reason: 'check failed' }; }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (fs.existsSync(dest)) fs.renameSync(dest, `${dest}.replaced-${stamp}`);
  // The old database's write-ahead files must not be applied to the new one.
  for (const x of ['-wal', '-shm']) fs.rmSync(dest + x, { force: true });
  fs.renameSync(src, dest);
  for (const x of ['-wal', '-shm']) if (fs.existsSync(src + x)) fs.renameSync(src + x, dest + x);
  log.info(`Imported database put in place (${(fs.statSync(dest).size / 1e9).toFixed(2)} GB); the previous one is app.db.replaced-${stamp}`);
  return { used: true };
}
