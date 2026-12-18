import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { adoptImport } from '../src/server/dbimport.mjs';

const quiet = { info() {}, error() {} };
const make = (file, n) => { const db = new DatabaseSync(file); db.exec('CREATE TABLE mentions (id TEXT)'); for (let i = 0; i < n; i++) db.prepare('INSERT INTO mentions VALUES (?)').run(String(i)); db.close(); };
const count = (file) => { const db = new DatabaseSync(file, { readOnly: true }); try { return db.prepare('SELECT count(*) n FROM mentions').get().n; } finally { db.close(); } };

test('database import: a copy waiting in import/ replaces the database at start; the old one is kept; a bad copy is ignored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbimport-'));
  try {
    assert.equal(adoptImport(dir, quiet), null, 'nothing waiting');
    make(path.join(dir, 'app.db'), 1); fs.writeFileSync(path.join(dir, 'app.db-wal'), 'stale');
    fs.mkdirSync(path.join(dir, 'import')); make(path.join(dir, 'import', 'app.db'), 5);
    assert.deepEqual(adoptImport(dir, quiet), { used: true });
    assert.equal(count(path.join(dir, 'app.db')), 5);
    assert.equal(fs.existsSync(path.join(dir, 'app.db-wal')), false, "the old database's write-ahead file is gone");
    assert.equal(fs.existsSync(path.join(dir, 'import', 'app.db')), false);
    const kept = fs.readdirSync(dir).find((f) => f.startsWith('app.db.replaced-'));
    assert.ok(kept); assert.equal(count(path.join(dir, kept)), 1);
    // A broken or half-uploaded copy leaves the current database alone.
    fs.writeFileSync(path.join(dir, 'import', 'app.db'), 'not a database');
    assert.equal(adoptImport(dir, quiet).used, false);
    assert.equal(count(path.join(dir, 'app.db')), 5);
    // A copy cut short in the upload is refused by its size.
    make(path.join(dir, 'whole.db'), 3000); const buf = fs.readFileSync(path.join(dir, 'whole.db'));
    fs.writeFileSync(path.join(dir, 'import', 'app.db'), buf.subarray(0, buf.length - 4096));
    assert.match(adoptImport(dir, quiet).reason, /not complete/);
    assert.equal(count(path.join(dir, 'app.db')), 5);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
