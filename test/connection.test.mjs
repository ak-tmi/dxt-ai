// The DXT360 key in Settings: shown redacted, changed by an admin only, and every change resets the data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startMock } from '../scripts/mock-dxt360.mjs';
import { createServer } from '../src/server/index.mjs';
import { openStore, RESET_TABLES } from '../src/server/store.mjs';
import { redactKey, redactUser, connectionView, keyChanged, keyMark } from '../src/server/connection.mjs';
import { writeEnvFile, readEnvFile, appEnv, envFilePath } from '../src/server/secrets.mjs';
import { createSessions } from '../src/server/session.mjs';

const KEY1 = 'first-key-0123456789-abcdef', KEY2 = 'second-key-9876543210-fedcba';
// What the DXT360 connection holds in these tests (made up).
const login = (DXT360_API_KEY, DXT360_USERNAME = 'mock-user', DXT360_PASSWORD = ['mock', 'pass'].join('-')) => ({ DXT360_API_KEY, DXT360_USERNAME, DXT360_PASSWORD });
const port = 41000 + Math.floor(Math.random() * 8000);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dxo-'));

test('redaction: enough to recognise a key, never enough to use it', () => {
  assert.equal(redactKey(KEY1), 'firs••••••••cdef'); assert.equal(redactKey('abcdefghijkl'), '••••••••jkl'); assert.equal(redactKey('short'), '••••••••'); assert.equal(redactKey(''), null);
  assert.equal(redactUser('someone@example.com'), 'so••••••••@example.com'); assert.equal(redactUser('abc'), '••••••••'); assert.equal(redactUser(undefined), null);
  const v = connectionView(login(KEY1), { DXT360_API_KEY: 'key' + 'chain' });
  assert.deepEqual(v, { apiKey: 'firs••••••••cdef', username: 'mo••••••••', password: '••••••••', editable: true });
  assert.equal(connectionView({}, { DXT360_API_KEY: 'env' }).editable, false, 'a key from the environment is changed there');
});

test('every table is either removed or kept on purpose when the key changes', () => {
  const dir = tmp(), file = path.join(dir, 'a.db'); openStore(file).close();
  const db = new DatabaseSync(file), all = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_fts_%'").all().map((r) => r.name); db.close(); // search_fts_*: the text index's own internal tables
  assert.deepEqual(all.filter((t) => !RESET_TABLES.includes(t)).sort(), ['ai_usage', 'kv', 'report_templates'], 'a new table must be added to RESET_TABLES or here');
  fs.rmSync(dir, { recursive: true });
});

test('env file: changing one name keeps the others and the comments; keys are not read as settings', () => {
  const dir = tmp();
  fs.writeFileSync(envFilePath(dir), '# Admin\nADMIN_USER="admin"\nLOGIN_USER=demo\n', { mode: 0o600 });
  writeEnvFile(dir, { DXT360_API_KEY: KEY1, LOGIN_USER: 'someone' });
  assert.equal(fs.readFileSync(envFilePath(dir), 'utf8'), `# Admin\nADMIN_USER="admin"\nLOGIN_USER="someone"\n${'DXT360_API_KEY'}="${KEY1}"\n`);
  assert.equal(fs.statSync(envFilePath(dir)).mode & 0o777, 0o600);
  assert.deepEqual(appEnv(dir, { LOGIN_USER: 'from-process' }), { ADMIN_USER: 'admin', LOGIN_USER: 'from-process' });
  writeEnvFile(dir, { DXT360_API_KEY: null });
  assert.deepEqual(readEnvFile(dir), { ADMIN_USER: 'admin', LOGIN_USER: 'someone' });
  fs.rmSync(dir, { recursive: true });
});

test('accounts: the admin is the only admin; without one the default user is; one name is one account', () => {
  const store = openStore(':memory:'), mk = (c) => createSessions({ store, config: { loginEnabled: true, sessionDays: 7, loginUser: 'demo', loginPassword: 'u', adminUser: 'admin', adminPassword: 'a', ...c } });
  const two = mk({}); assert.deepEqual([two.role('demo'), two.role('admin'), two.role(null)], ['user', 'admin', 'user']);
  assert.deepEqual([two.check('demo', 'u'), two.check('admin', 'a'), two.check('demo', 'a'), two.check('admin', 'u')], [true, true, false, false]);
  const one = mk({ adminPassword: '' }); assert.equal(one.role('demo'), 'admin'); assert.equal(one.check('admin', ''), false);
  const same = mk({ adminUser: 'demo' }); assert.deepEqual([same.check('demo', 'a'), same.check('demo', 'u'), same.role('demo')], [true, false, 'admin']);
  const none = mk({ loginPassword: '', adminPassword: '' }); assert.equal(none.ready, false); assert.equal(none.check('demo', ''), false);
  store.close();
});

test('changing the key: admin only, confirmed, tried first; then all data goes, settings stay, and a key changed elsewhere holds the app', async () => {
  const dir = tmp(), storeFile = path.join(dir, 'app.db'), mock = await startMock(port + 1), saved = [], open = [];
  const b = `http://127.0.0.1:${port}`, texts = [], was = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(was)) console[k] = (...a) => texts.push(a.join(' '));
  const start = async (key, saveSecrets = async (v) => { saved.push(v); }) => {
    const a = await createServer({ storeFile, saveSecrets, secrets: { values: { ...login(key), OPENROUTER_API_KEY: 'x' }, sources: {} },
      env: { PORT: String(port), SYNC_PAGE_DELAY_MS: '0', TAG_ENABLED: '0', LOGIN_USER: 'demo', LOGIN_PASSWORD: 'user-pw', ADMIN_USER: 'boss', ADMIN_PASSWORD: 'admin-pw', DXT360_BASE_URL: `http://127.0.0.1:${port + 1}`, OPENROUTER_BASE_URL: `http://127.0.0.1:${port + 1}/openrouter` } });
    await new Promise((r) => a.server.listen(port, '127.0.0.1', r)); open.push(a); return a;
  };
  const call = async (p, cookie, body) => { const r = await fetch(b + p, { method: body ? 'POST' : 'GET', headers: { Cookie: cookie, Origin: b, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); const t = await r.text(); texts.push(t); return { status: r.status, j: JSON.parse(t), cookie: r.headers.get('set-cookie')?.split(';')[0] }; };
  const fill = async (a, cookie) => { for (let i = 0; i < 40; i++) { if ((await call('/api/overview?range=7d', cookie)).j.meta?.complete) return; await a.sync.run(); } };
  try {
    let a = await start(KEY1);
    const user = (await call('/api/login', '', { username: 'demo', password: 'user-pw' })).cookie, admin = (await call('/api/login', '', { username: 'boss', password: 'admin-pw' })).cookie;
    await fill(a, admin);
    a.store.kvSet('accountName', 'Kept name'); a.store.kvSet('brandRoles', '{"own":[101]}'); a.store.addUsage({ action: 'summary', costUsd: 0.5 });
    await call('/api/webhooks', admin, { url: 'https://example.com/hook', events: ['mention.created'] }); await call('/api/keys', admin, { name: 'Old key' });
    const c = (await call('/api/connection', user)).j;
    assert.equal(c.apiKey, 'firs••••••••cdef'); assert.equal(c.admin, false); assert.equal(c.impact.posts, 360); assert.equal(c.impact.keys, 1);
    // Nothing happens without an admin, the typed word, or a key that works.
    const good = { apiKey: KEY2, confirm: 'RESET' };
    assert.equal((await call('/api/connection/key', user, good)).status, 403);
    assert.equal((await call('/api/connection/key', admin, { apiKey: KEY2 })).status, 400);
    assert.equal((await call('/api/connection/key', admin, { apiKey: KEY2, confirm: 'reset' })).status, 400);
    assert.equal((await call('/api/connection/key', admin, { apiKey: KEY1, confirm: 'RESET' })).status, 400, 'the key in use');
    assert.equal((await call('/api/connection/key', admin, { ...good, username: 'only' })).status, 400);
    assert.equal((await call('/api/connection/key', admin, { apiKey: 'refused-key-0123456789-zz', confirm: 'RESET' })).status, 400);
    assert.equal((await call('/api/connection/reset', admin, { confirm: 'RESET' })).status, 409, 'nothing to confirm');
    assert.deepEqual([saved.length, a.store.mentionCount()], [0, 360]);
    // The change.
    const done = await call('/api/connection/key', admin, good);
    assert.equal(done.status, 200); assert.equal(done.j.removed.posts, 360); assert.deepEqual(saved, [{ DXT360_API_KEY: KEY2 }]);
    assert.deepEqual(a.store.resetCounts(), { posts: 0, reports: 0, dashboards: 0, summaries: 0, exports: 0, noise: 0, excluded: 0, keys: 0, webhooks: 0 });
    assert.equal(a.store.kvGet('accountName'), 'Kept name'); assert.equal(a.store.kvGet('brandRoles'), null); assert.equal(a.store.usageSince(0).tot.n, 1, 'credits used stay');
    assert.equal((await call('/api/connection', admin)).j.apiKey, 'seco••••••••dcba', 'still signed in, and the new key is shown');
    await fill(a, admin); assert.equal(a.store.mentionCount(), 360, 'posts are collected again with the new key');
    // The same key after a restart: nothing to ask.
    await a.close(); open.pop(); a = await start(KEY2); assert.equal(a.held, false); await a.close(); open.pop();
    // A key changed outside the app: the data is neither shown nor removed until an admin confirms.
    a = await start(KEY1); assert.equal(a.held, true);
    assert.equal((await call('/api/session', admin)).j.held, true); assert.equal((await call('/api/session', '')).j.held, false, 'not told to someone who is signed out');
    for (const p of ['/api/overview?range=7d', '/api/mentions?range=7d', '/api/reports', '/api/v1/campaigns']) assert.equal((await call(p, admin)).status, 409, p);
    assert.equal((await call('/api/connection/reset', user, { confirm: 'RESET' })).status, 403); assert.equal((await call('/api/connection/reset', admin, {})).status, 400);
    assert.equal(a.store.mentionCount(), 360);
    assert.equal((await call('/api/connection/reset', admin, { confirm: 'RESET' })).status, 200);
    assert.equal(a.held, false); assert.equal(a.store.mentionCount(), 0); assert.equal((await call('/api/status', admin)).status, 200);
    await a.close(); open.pop();
    // A key that cannot be saved changes nothing.
    a = await start(KEY1, async () => { throw new Error('locked'); }); await fill(a, admin);
    assert.equal((await call('/api/connection/key', admin, good)).status, 500); assert.equal(a.store.mentionCount(), 360);
    assert.equal((await call('/api/connection', admin)).j.apiKey, 'firs••••••••cdef');
    for (const s of [KEY1, KEY2, 'mock-pass', 'refused-key']) assert.ok(!texts.some((t) => t.includes(s)), 'no key or password in an answer or the log');
  } finally { for (const a of open) await a.close(); mock.close(); Object.assign(console, was); fs.rmSync(dir, { recursive: true }); }
});

test('the first key seen is taken as the data’s own', () => {
  const store = openStore(':memory:');
  assert.equal(keyChanged(store, ''), false); assert.equal(store.kvGet('dxtKeyMark'), null);
  assert.equal(keyChanged(store, KEY1), false); assert.equal(store.kvGet('dxtKeyMark'), keyMark(KEY1));
  assert.equal(keyChanged(store, KEY2), false, 'no data yet: nothing to protect'); store.close();
});
