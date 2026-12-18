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
  // A copy still being uploaded, or a damaged one, is left where it is and the current database stays. The check is
  // quick on purpose (a full check of a few GB takes minutes, and the app does not answer until it is done): the file
  // must be a database whose size is the one its header states, with the posts table. Run a full check by hand after
  // uploading: sqlite3 import/app.db "PRAGMA quick_check".
  let ok = false;
  try {
    const head = Buffer.alloc(100), fd = fs.openSync(src, 'r');
    try { fs.readSync(fd, head, 0, 100, 0); } finally { fs.closeSync(fd); }
    const pageSize = head.readUInt16BE(16) === 1 ? 65536 : head.readUInt16BE(16), pages = head.readUInt32BE(28);
    if (head.toString('latin1', 0, 16) !== 'SQLite format 3\0') throw new Error('not a database file');
    if (pageSize * pages !== fs.statSync(src).size) throw new Error('the file is not complete (still uploading?)');
    const db = new DatabaseSync(src, { readOnly: true });
    try { ok = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'mentions'").get() != null; } finally { db.close(); }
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
