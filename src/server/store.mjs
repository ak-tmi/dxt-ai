// Local state the DXT360 API does not hold for us: excluded accounts, deleted posts, export and report history.
// Uses Node's built-in SQLite (no dependency). The interface is small so it can move to Postgres later.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { searchTerms, hasWildcard, termSource, literalParts, queryMatcher } from '../../public/search.mjs';

// Mentions are stored split in two: a compact record (every field, text cut to a preview) that the app keeps in
// memory and slices per period, and the full text, which stays in SQLite and is read only for search, exports
// and an opened post. The raw API item is kept compressed so a mapping change can be re-applied locally.
const PREVIEW = 600;
const lite = (m) => ({ ...m, text: (m.text || '').length > PREVIEW ? m.text.slice(0, PREVIEW) : (m.text || ''), textLen: (m.text || '').length });
const searchTitle = (m) => (m.title || '').toLowerCase();
// A video's length as the speech model reported it, or the time of the last spoken line when that is later (the
// model's own figure is sometimes short of what it transcribed).
const secs = (t) => { const p = String(t || '').split(':').map(Number); return p.some((x) => !Number.isFinite(x)) ? 0 : p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + (p[1] || 0); };
export function videoLength(length, transcript) {
  const all = [...String(transcript || '').matchAll(/^\[(\d{2,3}:\d{2})\]/gm)];
  const last = all.length ? all[all.length - 1][1] : null;
  return last && secs(last) > secs(length) ? last : length || last || null;
}
const searchAuthor = (m) => `${m.author || ''} ${m.handle || ''}`.toLowerCase();

// What a change of DXT360 account removes (see resetData); every other table and setting stays.
export const RESET_TABLES = ['search_fts', 'mentions', 'post_links', 'post_stats', 'live_metrics', 'comments', 'comment_runs', 'follows', 'post_checks', 'tags', 'image_tags', 'account_types',
  'video_transcripts', 'video_summaries', 'deleted', 'excluded', 'exports', 'ai_summaries', 'dashboards', 'reports', 'report_assets', 'report_revisions', 'api_keys', 'webhooks', 'webhook_deliveries'];
const RESET_KV = ['coveredFrom', 'tailCursor', 'lastHead', 'backStopped', 'exhausted', 'linksIndexed', 'removedCampaigns', 'brandRoles', 'lemon8Last', 'lemon8Cursor', 'deckBegun', 'spikeHour'];

export function openStore(file, { retentionDays = 30, now = () => Date.now(), searchIndexFrom = 60_000 } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS excluded (
      key TEXT PRIMARY KEY, channel_id INTEGER NOT NULL, author TEXT NOT NULL, handle TEXT,
      reason TEXT, flagged_mention TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS deleted (
      id TEXT PRIMARY KEY, channel_id INTEGER NOT NULL, author TEXT NOT NULL, snapshot TEXT NOT NULL,
      reason TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS exports (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, params TEXT NOT NULL, rows INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mentions (id TEXT PRIMARY KEY, ts INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS mentions_ts ON mentions(ts);
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, template TEXT NOT NULL, params TEXT NOT NULL,
      body TEXT NOT NULL, model TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS report_assets (
      report_id TEXT NOT NULL, key TEXT NOT NULL, type TEXT NOT NULL, w INTEGER NOT NULL, h INTEGER NOT NULL, body BLOB NOT NULL, PRIMARY KEY (report_id, key));
    CREATE TABLE IF NOT EXISTS report_templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, source TEXT NOT NULL, url TEXT, hash TEXT NOT NULL, color TEXT, look TEXT NOT NULL, notes TEXT NOT NULL, user TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS report_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, report_id TEXT NOT NULL, at INTEGER NOT NULL, user TEXT, prompt TEXT NOT NULL, reply TEXT NOT NULL,
      changes TEXT NOT NULL, refused TEXT NOT NULL, before TEXT, undone INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS report_revisions_report ON report_revisions(report_id, id);
    CREATE TABLE IF NOT EXISTS ai_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, action TEXT NOT NULL, label TEXT, model TEXT,
      prompt_tokens INTEGER NOT NULL, completion_tokens INTEGER NOT NULL, cost_usd REAL NOT NULL, estimated INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS ai_usage_at ON ai_usage(at);
    CREATE TABLE IF NOT EXISTS ai_summaries (
      key TEXT PRIMARY KEY, kind TEXT NOT NULL, params TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, campaign_ids TEXT,
      created_at INTEGER NOT NULL, last_used_at INTEGER, revoked INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS webhooks (
      id TEXT PRIMARY KEY, url TEXT NOT NULL, secret TEXT NOT NULL, events TEXT NOT NULL, campaign_ids TEXT,
      active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT, webhook_id TEXT NOT NULL, event TEXT NOT NULL, at INTEGER NOT NULL,
      status INTEGER, ms INTEGER, attempt INTEGER NOT NULL, error TEXT);
    CREATE TABLE IF NOT EXISTS tags (id TEXT PRIMARY KEY, ents TEXT, ents_at INTEGER, objs TEXT, objs_at INTEGER);
    CREATE TABLE IF NOT EXISTS image_tags (url_hash TEXT PRIMARY KEY, labels TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS account_types (key TEXT PRIMARY KEY, type TEXT NOT NULL, source TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS video_transcripts (
      key TEXT PRIMARY KEY, mention_id TEXT, kind TEXT NOT NULL, speech INTEGER NOT NULL, language TEXT, length TEXT,
      transcript TEXT NOT NULL, partial INTEGER NOT NULL DEFAULT 0, model TEXT, cost REAL NOT NULL DEFAULT 0, error TEXT, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS video_summaries (
      key TEXT NOT NULL, lang TEXT NOT NULL, body TEXT NOT NULL, model TEXT, cost REAL NOT NULL DEFAULT 0, at INTEGER NOT NULL,
      PRIMARY KEY (key, lang));
    CREATE TABLE IF NOT EXISTS post_links (id TEXT PRIMARY KEY, parent TEXT NOT NULL, kind TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS post_links_parent ON post_links(parent);
    CREATE TABLE IF NOT EXISTS post_stats (
      post_id TEXT NOT NULL, at INTEGER NOT NULL, as_of INTEGER, metrics TEXT NOT NULL, PRIMARY KEY (post_id, at));
    CREATE TABLE IF NOT EXISTS live_metrics (id TEXT PRIMARY KEY, at INTEGER NOT NULL, metrics TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS comments (
      post_id TEXT NOT NULL, id TEXT NOT NULL, author TEXT, handle TEXT, text TEXT NOT NULL, likes INTEGER NOT NULL DEFAULT 0,
      replies INTEGER NOT NULL DEFAULT 0, published_at INTEGER, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, PRIMARY KEY (post_id, id));
    CREATE TABLE IF NOT EXISTS comment_runs (post_id TEXT PRIMARY KEY, at INTEGER NOT NULL, found INTEGER NOT NULL, added INTEGER NOT NULL, error TEXT);
    CREATE TABLE IF NOT EXISTS follows (
      id TEXT PRIMARY KEY, started_at INTEGER NOT NULL, slot INTEGER NOT NULL DEFAULT 0, next_at INTEGER, status TEXT NOT NULL,
      runs INTEGER NOT NULL DEFAULT 0, last_at INTEGER, error TEXT);
    CREATE TABLE IF NOT EXISTS post_checks (job TEXT NOT NULL, id TEXT NOT NULL, ver TEXT NOT NULL, v TEXT, at INTEGER NOT NULL, PRIMARY KEY (job, id));
    CREATE TABLE IF NOT EXISTS dashboards (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, spec TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  `);
  // Unicode-aware lowercase for full-text search (SQLite's lower() only folds A-Z, missing letters like Đ or Ö).
  const wres = new Map();
  db.function('wmatch', { deterministic: true }, (text, src) => {
    if (text == null) return 0;
    let re = wres.get(src);
    if (!re) { if (wres.size > 200) wres.clear(); re = new RegExp(src, 'iu'); wres.set(src, re); }
    return re.test(text) ? 1 : 0;
  });
  const LOWER = typeof db.function === 'function' ? (db.function('ulower', { deterministic: true }, (x) => (x == null ? x : String(x).toLowerCase())), 'ulower') : 'lower';
  // Columns added for the split storage; existing rows are converted once (see migrate below).
  // What a request to the report agent cost, and its wording as a change for every new report, once asked for (added later).
  const rcols = new Set(db.prepare('PRAGMA table_info(report_revisions)').all().map((c) => c.name));
  for (const [c, type] of [['cost_usd', 'REAL'], ['standing', 'TEXT']]) if (!rcols.has(c)) db.exec(`ALTER TABLE report_revisions ADD COLUMN ${c} ${type}`);
  const cols = new Set(db.prepare('PRAGMA table_info(mentions)').all().map((c) => c.name));
  for (const [c, type] of [['body', 'TEXT'], ['s_title', 'TEXT'], ['s_author', 'TEXT'], ['raw', 'BLOB']]) if (!cols.has(c)) db.exec(`ALTER TABLE mentions ADD COLUMN ${c} ${type}`);
  {
    const old = db.prepare('SELECT COUNT(*) n FROM mentions WHERE body IS NULL').get().n;
    if (old) {
      const sel = db.prepare('SELECT id, data FROM mentions WHERE body IS NULL LIMIT 2000');
      const upd = db.prepare('UPDATE mentions SET data = ?, body = ?, s_title = ?, s_author = ? WHERE id = ?');
      for (let rows = sel.all(); rows.length; rows = sel.all()) {
        db.exec('BEGIN');
        for (const r of rows) { const m = JSON.parse(r.data); upd.run(JSON.stringify(lite(m)), m.text || '', searchTitle(m), searchAuthor(m), r.id); }
        db.exec('COMMIT');
      }
    }
  }
  // ---- Text search index. Every post's text, lowercased, in an FTS5 table with the trigram tokenizer, so a search
  // for "electric" (which also finds "electricity") reads the index instead of every post in the period. The index
  // keeps its own copy of the text with the post's id and time, so a search never reads the large post rows (their
  // JSON and original record), which is what made it slow. detail=none keeps it small (about 1.5 GB for 357,000
  // posts); the trigram LIKE is exact. Triggers keep it current on every insert, change and delete; posts stored
  // before the index existed are added in the background (indexSearchBatch), and searches read the posts table
  // until that is done. Writes to the posts table need the ulower function, so they go through the app.
  let ftsReady = false;
  const ftsOn = (() => {
    try {
      db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(id UNINDEXED, ts UNINDEXED, body, tokenize='trigram', detail=none);
        CREATE TRIGGER IF NOT EXISTS search_fts_ai AFTER INSERT ON mentions BEGIN
          DELETE FROM search_fts WHERE rowid = new.rowid;
          INSERT INTO search_fts(rowid, id, ts, body) VALUES (new.rowid, new.id, new.ts, ${LOWER}(COALESCE(new.body, ''))); END;
        CREATE TRIGGER IF NOT EXISTS search_fts_au AFTER UPDATE OF ts, body ON mentions WHEN old.ts IS NOT new.ts OR old.body IS NOT new.body BEGIN
          DELETE FROM search_fts WHERE rowid = old.rowid;
          INSERT INTO search_fts(rowid, id, ts, body) VALUES (new.rowid, new.id, new.ts, ${LOWER}(COALESCE(new.body, ''))); END;
        CREATE TRIGGER IF NOT EXISTS search_fts_ad AFTER DELETE ON mentions BEGIN DELETE FROM search_fts WHERE rowid = old.rowid; END;`);
      return true;
    } catch { return false; } // SQLite without FTS5: searches read the posts table
  })();
  if (ftsOn) {
    ftsReady = db.prepare("SELECT v FROM kv WHERE k = 'searchIndex'").get()?.v === 'ready';
    if (!ftsReady && !db.prepare('SELECT 1 FROM mentions LIMIT 1').get()) { db.prepare("INSERT INTO kv (k, v) VALUES ('searchIndex', 'ready') ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(); ftsReady = true; }
  }
  const ftsFill = ftsOn && db.prepare(`INSERT OR REPLACE INTO search_fts(rowid, id, ts, body)
    SELECT rowid, id, ts, ${LOWER}(COALESCE(body, '')) FROM mentions WHERE rowid > ? ORDER BY rowid LIMIT ?`);
  // Which post a reply, quote or comment belongs to, as DXT360 links them (both are ids of mentions).
  const linkOf = (o) => {
    if (!o || o.__src || !o.uuid_s) return null;
    const parent = [o.engaged_uuid_s, o.origin_post_uuid_s].find((x) => typeof x === 'string' && x && x !== o.uuid_s);
    return parent ? { parent, kind: o.type_s === 'quote' ? 'quote' : o.type_s === 'reply' ? 'reply' : 'comment' } : null;
  };
  const putLink = db.prepare('INSERT INTO post_links (id, parent, kind) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET parent = excluded.parent, kind = excluded.kind');
  // Figures read from the platform itself stand until DXT360 has newer ones, so the sync does not turn them back.
  let liveMem = null;
  const liveOf = (id) => { if (!liveMem) liveMem = new Map(db.prepare('SELECT * FROM live_metrics').all().map((r) => [r.id, { at: r.at, metrics: JSON.parse(r.metrics) }])); return liveMem.get(id); };
  const withLive = (m, raw) => {
    const l = liveOf(m.id);
    if (!l || l.at <= (Number(raw?.updated_ts_l) || 0) * 1000) return m;
    const metrics = { ...m.metrics, ...l.metrics };
    metrics.engagement = metrics.likes + metrics.comments + metrics.shares;
    return { ...m, metrics };
  };
  // What the post checks (checks.mjs) found, per job. A custom sentiment stands in for the one DXT360 sent while it
  // is in use: the stored record keeps the original, and `sentiment0` carries it on the post shown.
  const readMem = new Map();
  let sentVer = null;
  const reads = (job) => { if (!readMem.has(job)) readMem.set(job, new Map(db.prepare('SELECT id, ver, v FROM post_checks WHERE job = ?').all(job).map((r) => [r.id, { ver: r.ver, v: r.v === null ? null : JSON.parse(r.v) }]))); return readMem.get(job); };
  const original = (m) => { if (m.sentiment0 === undefined) return m; const { sentiment0, verified, ...x } = m; return { ...x, sentiment: sentiment0 }; };
  // A sentiment a person set by hand (job 'sentiment_manual') wins over both: it is a correction of the label.
  const withSentiment = (m) => {
    const base = original(m), h = reads('sentiment_manual').get(m.id)?.v;
    if (h?.s) return { ...base, sentiment: h.s, sentiment0: base.sentiment, verified: true };
    const r = sentVer ? reads('sentiment').get(m.id) : null;
    return r?.v && r.ver === sentVer ? { ...base, sentiment: r.v, sentiment0: base.sentiment } : base;
  };
  let followMem = null;
  let commentMem = null, commentRev = 0;
  const followRow = (r) => ({ id: r.id, startedAt: r.started_at, slot: r.slot, nextAt: r.next_at, status: r.status, runs: r.runs, lastAt: r.last_at, error: r.error || null });
  const dayMs = 864e5;
  const accountKey = (channelId, author) => `${channelId}:${String(author).trim().toLowerCase()}`;
  // Deleted posts can be restored for `retentionDays`. After that the deletion becomes permanent: the snapshot is
  // dropped and a small tombstone keeps the post hidden (and out of the quota) for as long as the mention itself
  // can still be stored or re-read (mentions are kept 95 days), then the tombstone goes too.
  const TOMBSTONE_DAYS = Math.max(retentionDays, 100);
  const purge = () => {
    db.prepare("UPDATE deleted SET snapshot = '{}', reason = 'permanently deleted' WHERE snapshot != '{}' AND created_at < ?").run(now() - retentionDays * dayMs);
    db.prepare("DELETE FROM deleted WHERE snapshot = '{}' AND created_at < ?").run(now() - TOMBSTONE_DAYS * dayMs);
  };

  // In-memory index of compact records, newest first (items[i] has timestamp ts[i]); loaded on first use and
  // then kept up to date by upsert and prune, so reading a period never re-reads or re-parses the database.
  let mem = null, closed = false;
  let tagMem = null;
  let typeMem = null;
  // First position whose timestamp is older than `t` (binary search over the descending ts array).
  const firstOlder = (arr, t) => { let lo = 0, hi = arr.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] >= t) lo = mid + 1; else hi = mid; } return lo; };
  function memLoad() {
    if (!mem) {
      // Built in full before it is published: if loading fails part-way, the next reader starts again instead of
      // working from a half-built index (which showed posts twice once new ones arrived).
      try { while (!loadSome(5000)); } catch (e) { part = null; throw e; }
    }
    return mem;
  }
  // The index while it is being built in steps (loadInSteps). Posts written or removed meanwhile are noted and put
  // right at the end, as they may fall in a part that was read already.
  let part = null;
  function loadSome(n) {
    part ||= { items: [], ts: [], idx: new Map(), at: Number.MAX_SAFE_INTEGER, row: Number.MAX_SAFE_INTEGER, changed: new Set(), before: -Infinity, sentVer };
    const rows = q.some.all(part.at, part.at, part.row, n);
    for (const r of rows) { const m = withSentiment(JSON.parse(r.data)); part.items.push(m); part.ts.push(r.ts); part.idx.set(m.id, m); part.at = r.ts; part.row = r.row; }
    if (rows.length === n) return false;
    const p = part; part = null;
    if (p.changed.size || p.before > -Infinity) {
      const items = [], ts = [];
      for (let i = 0; i < p.items.length; i++) if (!p.changed.has(p.items[i].id) && p.ts[i] >= p.before) { items.push(p.items[i]); ts.push(p.ts[i]); } else p.idx.delete(p.items[i].id);
      p.items = items; p.ts = ts;
    }
    if (p.sentVer !== sentVer) for (let i = 0; i < p.items.length; i++) { const m = withSentiment(p.items[i]); p.items[i] = m; p.idx.set(m.id, m); }
    mem = { items: p.items, ts: p.ts, idx: p.idx };
    for (const id of p.changed) { const r = q.one.get(id); if (r) memPut(JSON.parse(r.data), r.ts); }
    return true;
  }
  function memPut(m, t) {
    if (!mem) { part?.changed.add(m.id); return; } // not loaded yet: it will read this row when it loads
    m = withSentiment(m);
    const old = mem.idx.get(m.id);
    if (old) {
      // Find the old record among those with its timestamp (they sit together in the sorted arrays).
      const ot = old.publishedAt ? Math.floor(Date.parse(old.publishedAt) / 1000) : 0;
      for (let i = firstOlder(mem.ts, ot + 1); i < mem.items.length && mem.ts[i] >= ot; i++) if (mem.items[i] === old) { mem.items.splice(i, 1); mem.ts.splice(i, 1); break; }
    }
    const at = firstOlder(mem.ts, t);
    mem.items.splice(at, 0, m); mem.ts.splice(at, 0, t); mem.idx.set(m.id, m);
  }
  // Put another record in the place of one that is already in the index.
  function swap(old, m) {
    const ot = old.publishedAt ? Math.floor(Date.parse(old.publishedAt) / 1000) : 0;
    for (let i = firstOlder(mem.ts, ot + 1); i < mem.items.length && mem.ts[i] >= ot; i++) if (mem.items[i] === old) { mem.items[i] = m; break; }
    mem.idx.set(m.id, m);
  }
  const q = {
    has: db.prepare('SELECT 1 FROM mentions WHERE id = ?'),
    upsert: db.prepare(`INSERT INTO mentions (id, ts, data, body, s_title, s_author, raw) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET ts = excluded.ts, data = excluded.data, body = excluded.body, s_title = excluded.s_title, s_author = excluded.s_author, raw = COALESCE(excluded.raw, mentions.raw)`),
    get: db.prepare('SELECT data, body FROM mentions WHERE id = ?'),
    body: db.prepare('SELECT body FROM mentions WHERE id = ?'),
    some: db.prepare('SELECT rowid row, ts, data FROM mentions WHERE ts <= ? AND (ts < ? OR rowid < ?) ORDER BY ts DESC, rowid DESC LIMIT ?'),
    one: db.prepare('SELECT ts, data FROM mentions WHERE id = ?'),
    kvGet: db.prepare('SELECT v FROM kv WHERE k = ?'),
    kvSet: db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'),
  };
  return {
    accountKey,
    // Posts without the ones marked as noise and those of excluded accounts.
    visible(items) {
      const ex = this.excludedKeys(), del = this.deletedIds(); if (!ex.size && !del.size) return items;
      return items.filter((m) => !del.has(m.id) && !(ex.size && ex.has(accountKey(m.channelId, m.author))));
    },
    close: () => { closed = true; db.close(); },
    closed: () => closed,
    // Adds up to `n` posts stored before the search index existed. Returns true once every post is in it (then
    // searches use it). Called in small steps so the app keeps answering while a large database is indexed.
    indexSearchBatch(n = 500) {
      if (!ftsOn || ftsReady || closed) return true;
      const after = Number(db.prepare("SELECT v FROM kv WHERE k = 'searchIndexAt'").get()?.v || 0);
      const top = db.prepare('SELECT rowid r FROM mentions WHERE rowid > ? ORDER BY rowid LIMIT 1 OFFSET ?').get(after, n - 1)?.r;
      const set = db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v');
      db.exec('BEGIN');
      try {
        ftsFill.run(after, n);
        if (top == null) { set.run('searchIndex', 'ready'); db.prepare("DELETE FROM kv WHERE k = 'searchIndexAt'").run(); }
        else set.run('searchIndexAt', String(top));
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      if (top == null) ftsReady = true;
      return ftsReady;
    },
    // Loads the stored posts into memory in small steps with a pause after each, so the app keeps answering: in one go
    // it took 51 s on Render (358,000 posts, 19 Dec 2026). Null when there is nothing left to wait for; otherwise a
    // promise of whether it finished (false: the store was closed, or it failed and the next reader loads it).
    loadInSteps(n = 250) {
      if (mem || loadSome(n)) return null;
      return new Promise((done) => {
        const next = () => {
          if (closed) return done(false);
          try { if (mem || loadSome(n)) return done(true); } catch { part = null; return done(false); }
          setImmediate(next);
        };
        setImmediate(next);
      });
    },
    // Reads the text of the posts from `from` to `to` (seconds) and returns how many there were. Nothing is kept: it
    // only brings them from the disk into the system's file cache, where a search of the period finds them quickly.
    readThrough: (from, to) => (closed ? 0 : db.prepare('SELECT COUNT(*) n, SUM(LENGTH(body)) c FROM mentions WHERE ts >= ? AND ts < ?').get(from, to).n),
    searchIndexStatus: () => ({ available: ftsOn, ready: ftsReady }),
    // ---- starting again with another DXT360 account: everything collected from DXT360 or made from it goes, and so do
    // the API keys and webhooks, which would otherwise pass the new account's posts to whoever had the old one's.
    // Settings stay: credits used and limits, rules and prompts, report look and templates, account name, sign-in.
    resetCounts() {
      const n = (sql) => db.prepare(sql).get().n;
      return { posts: n('SELECT COUNT(*) n FROM mentions'), reports: n('SELECT COUNT(*) n FROM reports'), dashboards: n('SELECT COUNT(*) n FROM dashboards'), summaries: n('SELECT COUNT(*) n FROM ai_summaries'),
        exports: n('SELECT COUNT(*) n FROM exports'), noise: n('SELECT COUNT(*) n FROM deleted'), excluded: n('SELECT COUNT(*) n FROM excluded'), keys: n('SELECT COUNT(*) n FROM api_keys WHERE revoked = 0'), webhooks: n('SELECT COUNT(*) n FROM webhooks') };
    },
    resetData(keyMark) {
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const t of RESET_TABLES) db.exec(`DELETE FROM ${t}`);
        db.prepare(`DELETE FROM kv WHERE k IN (${RESET_KV.map(() => '?').join(', ')}) OR k LIKE 'removedAt:%' OR k LIKE 'deckReading%'`).run(...RESET_KV);
        this.kvSet('dxtKeyMark', keyMark);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      // Give the space back, so the old posts are not left behind in the file either.
      if (file !== ':memory:') { try { db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* the data is gone; only the space is not back yet */ } }
    },

    // ---- synced DXT360 mentions
    hasMention: (id) => Boolean(q.has.get(id)),
    upsertMention(m, raw = null) {
      m = withLive(original(m), raw);
      const ts = m.publishedAt ? Math.floor(Date.parse(m.publishedAt) / 1000) : 0;
      const l = lite(m);
      q.upsert.run(m.id, ts, JSON.stringify(l), m.text || '', searchTitle(m), searchAuthor(m), raw ? zlib.deflateRawSync(JSON.stringify(raw)) : null);
      const link = linkOf(raw);
      if (link) putLink.run(m.id, link.parent, link.kind);
      memPut(l, ts);
    },
    // ---- replies, quotes and comments DXT360 has collected as posts of their own
    // One batch of the index over posts stored before it existed; returns false when there is nothing left to read.
    indexLinks(limit = 1000) {
      const after = this.kvGet('linksIndexed') ?? '';
      if (after === 'done') return false;
      const rows = db.prepare('SELECT id, raw FROM mentions WHERE raw IS NOT NULL AND id > ? ORDER BY id LIMIT ?').all(after, limit);
      db.exec('BEGIN');
      try {
        for (const r of rows) { const link = linkOf(JSON.parse(zlib.inflateRawSync(r.raw).toString())); if (link) putLink.run(r.id, link.parent, link.kind); }
        this.kvSet('linksIndexed', rows.length < limit ? 'done' : rows[rows.length - 1].id);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return rows.length === limit;
    },
    childrenOf(id) { return db.prepare('SELECT id, kind FROM post_links WHERE parent = ?').all(id); },
    liveOf,
    putLive(id, metrics, at = now()) {
      liveOf(id);
      db.prepare('INSERT INTO live_metrics (id, at, metrics) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at, metrics = excluded.metrics').run(id, at, JSON.stringify(metrics));
      liveMem.set(id, { at, metrics });
    },
    // ---- engagement history: the figures of a post each time they were read again
    addStats(id, metrics, asOf = null, at = now()) { db.prepare('INSERT OR REPLACE INTO post_stats (post_id, at, as_of, metrics) VALUES (?, ?, ?, ?)').run(id, at, asOf, JSON.stringify(metrics)); },
    statsOf(id) { return db.prepare('SELECT at, as_of, metrics FROM post_stats WHERE post_id = ? ORDER BY at').all(id).map((r) => ({ at: r.at, asOf: r.as_of, metrics: JSON.parse(r.metrics) })); },
    // ---- comments read from the platform itself (live lookup). Seeing a comment again updates it.
    putComments(postId, list) {
      const has = db.prepare('SELECT 1 FROM comments WHERE post_id = ? AND id = ?');
      const put = db.prepare(`INSERT INTO comments (post_id, id, author, handle, text, likes, replies, published_at, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(post_id, id) DO UPDATE SET text = excluded.text, likes = excluded.likes, replies = excluded.replies, last_seen = excluded.last_seen`);
      let added = 0;
      db.exec('BEGIN');
      try {
        for (const c of list) { if (!has.get(postId, c.id)) added++; put.run(postId, c.id, c.author || null, c.handle || null, c.text, c.likes || 0, c.replies || 0, c.publishedAt || null, now(), now()); }
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      if (added) { commentMem = null; commentRev++; }
      return added;
    },
    // How many platform comments each post holds, for the data quota; `both` are the posts that also have replies
    // DXT360 collected, where the same comment can be held twice. `commentRev` changes whenever the numbers may.
    commentCounts() {
      commentMem ||= { by: new Map(db.prepare('SELECT post_id, COUNT(*) AS n FROM comments GROUP BY post_id').all().map((r) => [r.post_id, r.n])) };
      return { by: commentMem.by, both: commentMem.by.size ? new Set(db.prepare('SELECT DISTINCT parent FROM post_links WHERE parent IN (SELECT post_id FROM comments)').all().map((r) => r.parent)) : new Set() };
    },
    commentRev: () => commentRev,
    commentsOf(postId) { return db.prepare('SELECT * FROM comments WHERE post_id = ?').all(postId).map((r) => ({ id: r.id, author: r.author, handle: r.handle, text: r.text, likes: r.likes, replies: r.replies, publishedAt: r.published_at, firstSeen: r.first_seen })); },
    putCommentRun(postId, { found, added, error = null }) { db.prepare('INSERT INTO comment_runs (post_id, at, found, added, error) VALUES (?, ?, ?, ?, ?) ON CONFLICT(post_id) DO UPDATE SET at = excluded.at, found = excluded.found, added = excluded.added, error = excluded.error').run(postId, now(), found, added, error); },
    commentRun(postId) { const r = db.prepare('SELECT * FROM comment_runs WHERE post_id = ?').get(postId); return r ? { at: r.at, found: r.found, added: r.added, error: r.error || null } : null; },
    // ---- followed posts (kept in memory too: every My Data page asks)
    follows() { if (!followMem) followMem = new Map(db.prepare('SELECT * FROM follows').all().map((r) => [r.id, followRow(r)])); return followMem; },
    putFollow(f) {
      db.prepare(`INSERT INTO follows (id, started_at, slot, next_at, status, runs, last_at, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET started_at = excluded.started_at, slot = excluded.slot, next_at = excluded.next_at, status = excluded.status, runs = excluded.runs, last_at = excluded.last_at, error = excluded.error`)
        .run(f.id, f.startedAt, f.slot, f.nextAt ?? null, f.status, f.runs, f.lastAt ?? null, f.error ?? null);
      this.follows().set(f.id, { error: null, lastAt: null, nextAt: null, ...f });
    },
    // The whole post, full text included (for an opened post, exclusions and deletions).
    getMention(id) { const r = q.get.get(id); if (!r) return null; const m = withSentiment(JSON.parse(r.data)); return { ...m, text: r.body ?? m.text }; },
    fullText(id) { return q.body.get(id)?.body ?? null; },
    // Compact records (text cut to a preview) from `ts` on, newest first, from memory: no database read.
    mentionsSince(ts) { const mm = memLoad(); return mm.items.slice(0, firstOlder(mm.ts, ts)); },
    // Where the stored posts end now, and the posts stored after such a mark (newest first). An update of a post keeps
    // its place, so only posts that arrived later count.
    storedMark() { return Number(db.prepare('SELECT MAX(rowid) n FROM mentions').get().n) || 0; },
    // Posts stored after a mark, newest first. A few: looked up and sorted; many: picked from the index, which is
    // already in date order (sorting hundreds of thousands by parsed dates took seconds).
    mentionsStoredAfter(mark) {
      const mm = memLoad(), rows = db.prepare('SELECT id FROM mentions WHERE rowid > ?').all(mark);
      if (rows.length > 2000) { const ids = new Set(rows.map((r) => r.id)); return mm.items.filter((m) => ids.has(m.id)); }
      return rows.map((r) => mm.idx.get(r.id)).filter(Boolean).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || 0);
    },
    // The newest compact records of one channel (for the Lemon8 list in Setup).
    channelItems(channelId, limit = 30) { const out = []; for (const m of memLoad().items) if (m.channelId === channelId) { out.push(m); if (out.length >= limit) break; } return out; },
    // ---- account types (person, media, org): decided by a person or by AI; everything else is guessed by rule
    accountTypes() {
      if (!typeMem) { typeMem = new Map(); for (const r of db.prepare('SELECT key, type, source FROM account_types').all()) typeMem.set(r.key, { type: r.type, source: r.source }); }
      return typeMem;
    },
    // A person's choice is never overwritten by the AI.
    setAccountType(key, type, source) {
      const cur = this.accountTypes().get(key);
      if (cur?.source === 'user' && source !== 'user') return false;
      db.prepare('INSERT INTO account_types (key, type, source, at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET type = excluded.type, source = excluded.source, at = excluded.at').run(key, type, source, now());
      typeMem.set(key, { type, source });
      return true;
    },
    clearAccountType(key) { db.prepare('DELETE FROM account_types WHERE key = ?').run(key); this.accountTypes().delete(key); },
    // The raw API item kept for a mention (profile text and other fields the compact record leaves out).
    rawOf(id) { const r = db.prepare('SELECT raw FROM mentions WHERE id = ?').get(id); if (!r?.raw) return null; try { return JSON.parse(zlib.inflateRawSync(r.raw).toString()); } catch { return null; } },
    countChannel(channelId) { let n = 0; for (const m of memLoad().items) if (m.channelId === channelId) n++; return n; },
    mentionCount() { return db.prepare('SELECT COUNT(*) AS n FROM mentions').get().n; },
    // Remove posts for good (an erased upload): the post, its figures, comments, follows, checks and AI tags.
    removeMentions(ids) {
      if (!ids.length) return 0;
      const gone = new Set(ids);
      let n = 0;
      db.exec('BEGIN');
      try {
        const del = db.prepare('DELETE FROM mentions WHERE id = ?');
        for (const id of gone) n += del.run(id).changes;
        for (const [t, c] of [['post_links', 'id'], ['post_stats', 'post_id'], ['live_metrics', 'id'], ['comments', 'post_id'], ['comment_runs', 'post_id'], ['follows', 'id'], ['post_checks', 'id'], ['tags', 'id']]) {
          const st = db.prepare(`DELETE FROM ${t} WHERE ${c} = ?`);
          for (const id of gone) st.run(id);
        }
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      followMem = null; liveMem = null; readMem.clear(); commentMem = null; commentRev++;
      if (tagMem) for (const id of gone) tagMem.delete(id);
      if (part) for (const id of gone) part.changed.add(id);
      if (mem) {
        const keep = [], ts = [];
        for (let i = 0; i < mem.items.length; i++) if (!gone.has(mem.items[i].id)) { keep.push(mem.items[i]); ts.push(mem.ts[i]); } else mem.idx.delete(mem.items[i].id);
        mem.items = keep; mem.ts = ts;
      }
      return n;
    },
    pruneMentions(beforeTs) {
      const n = db.prepare('DELETE FROM mentions WHERE ts < ?').run(beforeTs).changes;
      if (n) {
        for (const [t, c] of [['post_links', 'id'], ['post_stats', 'post_id'], ['live_metrics', 'id'], ['comments', 'post_id'], ['comment_runs', 'post_id'], ['follows', 'id'], ['post_checks', 'id']]) db.exec(`DELETE FROM ${t} WHERE ${c} NOT IN (SELECT id FROM mentions)`);
        followMem = null; liveMem = null; readMem.clear(); commentMem = null; commentRev++;
      }
      if (n && part) part.before = Math.max(part.before, beforeTs);
      if (n && mem) { const k = firstOlder(mem.ts, beforeTs); for (const x of mem.items.slice(k)) mem.idx.delete(x.id); mem.items.length = k; mem.ts.length = k; }
      return n;
    },
    // Keyword search over the full text in SQLite: OR of terms ("quoted phrases" match exactly), case-insensitive.
    // scope: all (authors, title and text, AI tags) | mentions (title and text) | authors | tags (AI tags only).
    // Returns the matching ids from `ts` on (tag matches may include older ids; callers intersect with a period).
    searchIds(ts, query, scope = 'all') {
      const terms = searchTerms(query);
      if (!terms.length) return null;
      const tagged = scope === 'all' || scope === 'tags' ? this.tagSearch(query) : null;
      if (scope === 'tags') return tagged;
      // The index finds a word across all stored posts and then keeps the period's, so it takes about 3 s for a common
      // word whatever the period. Reading a short period directly is quicker (7 days, 27,000 posts: 0.1-0.9 s); a long
      // one is not (90 days, 357,000 posts: 18-25 s), and once a period no longer fits in the disk cache (Render has
      // 2 GB of memory) neither is 30 days. Measured on 357,000 posts: index from 60,000 posts in the period (about 2 weeks).
      const inPeriod = mem ? firstOlder(mem.ts, ts) : db.prepare('SELECT COUNT(*) n FROM mentions WHERE ts >= ?').get(ts).n;
      if (ftsReady && inPeriod >= searchIndexFrom) {
        const ids = this.indexedSearch(ts, terms, scope);
        if (tagged) for (const id of tagged) ids.add(id);
        return ids;
      }
      // Title and author have small lowercase columns; the full text is lowercased at query time (the ts index
      // narrows it to the period first), which avoids storing a second copy of every post.
      // Plain-letter terms use SQLite's LIKE on the text (fast, case-insensitive for A-Z); terms with other
      // letters (Đ, Ö, Thai…) use the Unicode lowercase function, which is slower but exact.
      // Wildcard terms (* and ?) are tested with a regular expression; on the full text, LIKE on the term's literal
      // pieces narrows the candidates first so the expression runs on few posts.
      const parts = [], args = [];
      const like = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
      for (const t of terms) {
        if (hasWildcard(t)) {
          const src = termSource(t), lit = literalParts(t), ascii = /^[\x20-\x7e]*$/.test(t);
          if (scope !== 'mentions') { parts.push('wmatch(s_author, ?)'); args.push(src); }
          if (scope !== 'authors') {
            parts.push('wmatch(s_title, ?)'); args.push(src);
            if (ascii) { parts.push("(body LIKE ? ESCAPE '\\' AND wmatch(body, ?))"); args.push(`%${lit.map(like).join('%')}%`, src); }
            else { parts.push(`(instr(${LOWER}(body), ?) > 0 AND wmatch(body, ?))`); args.push(lit.sort((a, b) => b.length - a.length)[0], src); }
          }
          continue;
        }
        const ascii = /^[\x20-\x7e]*$/.test(t);
        if (scope !== 'mentions') { parts.push('instr(s_author, ?) > 0'); args.push(t); }
        if (scope !== 'authors') {
          parts.push('instr(s_title, ?) > 0'); args.push(t);
          if (ascii) { parts.push("body LIKE ? ESCAPE '\\'"); args.push(`%${like(t)}%`); }
          else { parts.push(`instr(${LOWER}(body), ?) > 0`); args.push(t); }
        }
      }
      const where = parts.join(' OR ');
      const ids = new Set(db.prepare(`SELECT id FROM mentions WHERE ts >= ? AND (${where})`).all(ts, ...args).map((r) => r.id));
      if (tagged) for (const id of tagged) ids.add(id);
      return ids;
    },
    // The search through the text index: authors and titles are matched in the posts kept in memory (they hold both
    // in full), the text through the index, so neither reads the large post rows. Same matches as the search on the
    // posts table: a plain term anywhere in the text, case ignored; * and ? as in termSource.
    indexedSearch(ts, terms, scope) {
      const ids = new Set();
      {
        const m = memLoad(), end = firstOlder(m.ts, ts);
        const tests = terms.map((t) => (hasWildcard(t) ? ((re) => (s) => re.test(s))(new RegExp(termSource(t), 'iu')) : (s) => s.includes(t)));
        for (let i = 0; i < end; i++) {
          const x = m.items[i];
          const author = scope !== 'mentions' ? `${x.author || ''} ${x.handle || ''}`.toLowerCase() : '';
          const title = scope !== 'authors' && x.title ? x.title.toLowerCase() : '';
          if (tests.some((f) => (author && f(author)) || (title && f(title)))) ids.add(x.id);
        }
      }
      if (scope === 'authors') return ids;
      const like = (s) => `%${s}%`;
      for (const t of terms) {
        let rows;
        if (hasWildcard(t)) {
          // The term's literal pieces narrow the posts through the index; the expression decides.
          const lit = literalParts(t).filter((x) => !/[\\%_]/.test(x));
          rows = db.prepare('SELECT id FROM search_fts WHERE body LIKE ? AND ts >= ? AND wmatch(body, ?)').all(lit.length ? like(lit.join('%')) : '%', ts, termSource(t));
        } else if (/[\\%_]/.test(t)) {
          rows = db.prepare('SELECT id FROM search_fts WHERE ts >= ? AND instr(body, ?) > 0').all(ts, t);
        } else rows = db.prepare('SELECT id FROM search_fts WHERE body LIKE ? AND ts >= ?').all(like(t), ts);
        for (const r of rows) ids.add(r.id);
      }
      return ids;
    },
    // Posts whose AI tags (entity names or objects in the picture) hold a term as whole words: "car" finds the
    // tags "car" and "sports car", not "carpet"; wildcards work as in the text search. Case is ignored.
    tagSearch(query) {
      const hit = queryMatcher(query, { whole: true });
      const out = new Set();
      if (!hit) return out;
      for (const [id, t] of this.tags()) if ((t.e || []).some(([, n]) => hit(n)) || (t.o || []).some(hit)) out.add(id);
      return out;
    },
    // Re-apply the mapping to every stored mention that has its raw API item kept. Returns how many were
    // re-mapped and how many have no raw item (stored before raw items were kept).
    remapFromRaw(normalize) {
      const withoutRaw = db.prepare('SELECT COUNT(*) n FROM mentions WHERE raw IS NULL').get().n;
      let remapped = 0, after = '';
      const sel = db.prepare('SELECT id, raw FROM mentions WHERE raw IS NOT NULL AND id > ? ORDER BY id LIMIT 1000');
      for (let rows = sel.all(after); rows.length; rows = sel.all(after)) {
        db.exec('BEGIN');
        for (const r of rows) {
          const o = JSON.parse(zlib.inflateRawSync(r.raw).toString());
          if (o.__src) continue; // not from the DXT360 API (for example Lemon8): its own collector maps it
          const m0 = normalize(o), m = m0 && withLive(m0, o);
          if (m && m.id === r.id) { const ts = m.publishedAt ? Math.floor(Date.parse(m.publishedAt) / 1000) : 0; const l = lite(m); q.upsert.run(m.id, ts, JSON.stringify(l), m.text || '', searchTitle(m), searchAuthor(m), null); memPut(l, ts); remapped++; }
        }
        db.exec('COMMIT');
        after = rows[rows.length - 1].id;
      }
      return { remapped, withoutRaw };
    },
    kvGet(k) { const r = q.kvGet.get(k); return r ? r.v : null; },
    // ---- AI usage: one row per AI generation the user started (summaries, chat answers, reports).
    addUsage({ action, label = null, model = null, promptTokens = 0, completionTokens = 0, costUsd = 0, estimated = false }) {
      db.prepare('INSERT INTO ai_usage (at, action, label, model, prompt_tokens, completion_tokens, cost_usd, estimated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(now(), action, label, model, Math.max(0, Math.round(promptTokens)), Math.max(0, Math.round(completionTokens)), Math.max(0, Number(costUsd) || 0), estimated ? 1 : 0);
    },
    // Rows after a given row id (the count restarts by remembering the last id, which is exact).
    usageSince(afterId = 0) {
      const tot = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(prompt_tokens),0) p, COALESCE(SUM(completion_tokens),0) c, COALESCE(SUM(cost_usd),0) cost, COALESCE(SUM(estimated),0) est FROM ai_usage WHERE id > ?').get(afterId);
      const by = db.prepare('SELECT action, COUNT(*) n, SUM(prompt_tokens) p, SUM(completion_tokens) c, SUM(cost_usd) cost FROM ai_usage WHERE id > ? GROUP BY action ORDER BY cost DESC').all(afterId);
      const recent = db.prepare('SELECT at, action, label, model, prompt_tokens p, completion_tokens c, cost_usd cost, estimated est FROM ai_usage WHERE id > ? ORDER BY id DESC LIMIT 15').all(afterId);
      return { tot, by, recent };
    },
    lastUsageId() { return db.prepare('SELECT COALESCE(MAX(id),0) id FROM ai_usage').get().id; },
    kvSet(k, v) { if (v === null || v === undefined) db.prepare('DELETE FROM kv WHERE k = ?').run(k); else q.kvSet.run(k, String(v)); },

    listExcluded() {
      return db.prepare('SELECT * FROM excluded ORDER BY created_at DESC').all().map((r) => ({
        key: r.key, channelId: r.channel_id, author: r.author, handle: r.handle, reason: r.reason,
        flaggedMention: r.flagged_mention ? JSON.parse(r.flagged_mention) : null, createdAt: r.created_at,
      }));
    },
    excludedKeys() { return new Set(db.prepare('SELECT key FROM excluded').all().map((r) => r.key)); },
    addExcluded({ channelId, author, handle = null, reason = null, flaggedMention = null }) {
      const key = accountKey(channelId, author);
      db.prepare(`INSERT INTO excluded (key, channel_id, author, handle, reason, flagged_mention, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET reason = excluded.reason`)
        .run(key, channelId, author, handle, reason, flaggedMention ? JSON.stringify(flaggedMention) : null, now());
      return key;
    },
    removeExcluded(key) { return db.prepare('DELETE FROM excluded WHERE key = ?').run(key).changes > 0; },

    listDeleted() {
      purge();
      return db.prepare("SELECT * FROM deleted WHERE snapshot != '{}' ORDER BY created_at DESC").all().map((r) => ({
        id: r.id, channelId: r.channel_id, author: r.author, reason: r.reason, createdAt: r.created_at,
        purgeAt: r.created_at + retentionDays * dayMs, mention: JSON.parse(r.snapshot),
      }));
    },
    deletedIds() { purge(); return new Set(db.prepare('SELECT id FROM deleted').all().map((r) => r.id)); },
    addDeleted(mention, reason = null) {
      db.prepare(`INSERT INTO deleted (id, channel_id, author, snapshot, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING`).run(mention.id, mention.channelId, mention.author, JSON.stringify(mention), reason, now());
    },
    restoreDeleted(ids) {
      const stmt = db.prepare('DELETE FROM deleted WHERE id = ?');
      let n = 0;
      // Someone says this is not noise: the AI does not mark it again.
      for (const id of ids) if (stmt.run(id).changes) { n++; this.setRead('noise', id, 'keep', null); }
      return n;
    },
    // Permanent delete: drop the snapshot, keep only a tombstone so the mention stays hidden for the retention window.
    purgeDeleted(ids) {
      const stmt = db.prepare("UPDATE deleted SET snapshot = '{}', reason = 'permanently deleted', created_at = created_at WHERE id = ?");
      let n = 0;
      for (const id of ids) n += stmt.run(id).changes;
      return n;
    },

    addExport({ name, params, rows }) {
      const id = crypto.randomUUID();
      db.prepare('INSERT INTO exports (id, name, params, rows, created_at) VALUES (?, ?, ?, ?, ?)').run(id, name, JSON.stringify(params), rows, now());
      return id;
    },
    listExports(limit = 50) {
      return db.prepare('SELECT * FROM exports ORDER BY created_at DESC LIMIT ?').all(limit)
        .map((r) => ({ id: r.id, name: r.name, params: JSON.parse(r.params), rows: r.rows, createdAt: r.created_at }));
    },

    addReport({ title, template, params, body, model, assets = {} }) {
      const id = crypto.randomUUID();
      for (const [key, a] of Object.entries(assets)) db.prepare('INSERT INTO report_assets (report_id, key, type, w, h, body) VALUES (?, ?, ?, ?, ?, ?)').run(id, key, a.type, a.w, a.h, a.body);
      db.prepare('INSERT INTO reports (id, title, template, params, body, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, title, template, JSON.stringify(params), body, model, now());
      return id;
    },
    // revisions: how many changes made through the report agent are in the report now (undone ones do not count).
    listReports(limit = 50) {
      return db.prepare(`SELECT id, title, template, params, model, created_at, (SELECT COUNT(*) FROM report_revisions v WHERE v.report_id = r.id AND v.before IS NOT NULL AND v.undone = 0) AS revisions,
        (SELECT MAX(at) FROM report_revisions v WHERE v.report_id = r.id AND v.before IS NOT NULL AND v.undone = 0) AS revised_at,
        (SELECT user FROM report_revisions v WHERE v.report_id = r.id AND v.before IS NOT NULL AND v.undone = 0 ORDER BY id DESC LIMIT 1) AS revised_by FROM reports r ORDER BY created_at DESC LIMIT ?`).all(limit)
        .map((r) => ({ id: r.id, title: r.title, template: r.template, params: JSON.parse(r.params), model: r.model, createdAt: r.created_at, revisions: r.revisions, revisedAt: r.revised_at, revisedBy: r.revised_by }));
    },
    getReport(id) {
      const r = db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
      return r ? { id: r.id, title: r.title, template: r.template, params: JSON.parse(r.params), body: r.body, model: r.model, createdAt: r.created_at } : null;
    },
    // ---- report templates: the look read from an uploaded PowerPoint file. Pictures are kept as "tpl:<id>".
    addTemplate({ name, source, url = null, hash, look, notes, user, assets }) {
      const id = crypto.randomUUID().slice(0, 8);
      for (const [key, a] of Object.entries(assets)) db.prepare('INSERT INTO report_assets (report_id, key, type, w, h, body) VALUES (?, ?, ?, ?, ?, ?)').run(`tpl:${id}`, key, a.type, a.w, a.h, a.body);
      db.prepare('INSERT INTO report_templates (id, name, source, url, hash, look, notes, user, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, name, source, url, hash, JSON.stringify(look), JSON.stringify(notes), user, now());
      return id;
    },
    listTemplates() { return db.prepare('SELECT * FROM report_templates ORDER BY created_at').all().map((r) => ({ id: r.id, name: r.name, source: r.source, url: r.url, hash: r.hash, color: r.color, look: JSON.parse(r.look), notes: JSON.parse(r.notes), by: r.user, createdAt: r.created_at })); },
    updateTemplate(id, { name, color }) { db.prepare('UPDATE report_templates SET name = ?, color = ? WHERE id = ?').run(name, color, id); },
    setTemplateLook(id, look) { db.prepare('UPDATE report_templates SET look = ? WHERE id = ?').run(JSON.stringify(look), id); },
    deleteTemplate(id) { db.prepare('DELETE FROM report_assets WHERE report_id = ?').run(`tpl:${id}`); return db.prepare('DELETE FROM report_templates WHERE id = ?').run(id).changes > 0; },
    // Pictures kept with a report: { key: { type, w, h, body } }.
    reportAssets(id, bodies = true) { return Object.fromEntries(db.prepare(`SELECT key, type, w, h${bodies ? ', body' : ''} FROM report_assets WHERE report_id = ?`).all(id).map((a) => [a.key, { type: a.type, w: a.w, h: a.h, ...(bodies ? { body: Buffer.from(a.body) } : {}) }])); },
    reportAsset(id, key) { const a = db.prepare('SELECT type, w, h, body FROM report_assets WHERE report_id = ? AND key = ?').get(id, key); return a ? { ...a, body: Buffer.from(a.body) } : null; },
    // ---- the report agent: every request, its answer, and what the report was before it (null when nothing changed).
    reviseReport(id, { user, prompt, reply, changes, refused, before = null, title, body, assets = {}, cost = null }) {
      for (const [key, a] of Object.entries(assets)) db.prepare('INSERT OR REPLACE INTO report_assets (report_id, key, type, w, h, body) VALUES (?, ?, ?, ?, ?, ?)').run(id, key, a.type, a.w, a.h, a.body);
      if (before) db.prepare('UPDATE reports SET title = ?, body = ? WHERE id = ?').run(title, body, id);
      db.prepare('INSERT INTO report_revisions (report_id, at, user, prompt, reply, changes, refused, before, cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, now(), user, prompt, reply, JSON.stringify(changes), JSON.stringify(refused), before ? JSON.stringify(before) : null, cost);
    },
    reportRevisions(id, limit = 40) {
      return db.prepare('SELECT * FROM report_revisions WHERE report_id = ? ORDER BY id DESC LIMIT ?').all(id, limit).reverse()
        .map((r) => ({ id: r.id, at: r.at, user: r.user, prompt: r.prompt, reply: r.reply, changes: JSON.parse(r.changes), refused: JSON.parse(r.refused), changed: r.before !== null, undone: r.undone === 1, costUsd: r.cost_usd }));
    },
    revision(id, rid) { const r = db.prepare('SELECT * FROM report_revisions WHERE report_id = ? AND id = ?').get(id, rid); return r ? { id: r.id, prompt: r.prompt, changes: JSON.parse(r.changes), before: r.before ? JSON.parse(r.before) : null, wording: r.standing ? JSON.parse(r.standing) : null } : null; },
    setRevisionWording(rid, w) { db.prepare('UPDATE report_revisions SET standing = ? WHERE id = ?').run(JSON.stringify(w), rid); },
    lastRevision(id) { const r = db.prepare('SELECT id, before FROM report_revisions WHERE report_id = ? AND before IS NOT NULL AND undone = 0 ORDER BY id DESC LIMIT 1').get(id); return r ? { id: r.id, before: JSON.parse(r.before) } : null; },
    undoRevision(id, revision, { title, body }) { db.prepare('UPDATE reports SET title = ?, body = ? WHERE id = ?').run(title, body, id); db.prepare('UPDATE report_revisions SET undone = 1 WHERE id = ? AND report_id = ?').run(revision, id); },
    deleteReport(id) { db.prepare('DELETE FROM report_assets WHERE report_id = ?').run(id); db.prepare('DELETE FROM report_revisions WHERE report_id = ?').run(id); return db.prepare('DELETE FROM reports WHERE id = ?').run(id).changes > 0; },
    // ---- API keys for the public API and the AI connector. Only a SHA-256 of the key is stored; the key itself
    // is shown once, when it is created.
    createApiKey({ name, campaignIds = null }) {
      const key = `dxt_${crypto.randomBytes(30).toString('base64url')}`;
      const id = crypto.randomUUID().slice(0, 13);
      db.prepare('INSERT INTO api_keys (id, name, prefix, hash, campaign_ids, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, name, key.slice(0, 10), crypto.createHash('sha256').update(key).digest('hex'), campaignIds?.length ? JSON.stringify(campaignIds) : null, now());
      return { id, key };
    },
    findApiKey(key) {
      if (typeof key !== 'string' || !/^dxt_[\w-]{30,60}$/.test(key)) return null;
      const r = db.prepare('SELECT * FROM api_keys WHERE hash = ? AND revoked = 0').get(crypto.createHash('sha256').update(key).digest('hex'));
      if (!r) return null;
      if (!r.last_used_at || now() - r.last_used_at > 60_000) db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now(), r.id);
      return { id: r.id, name: r.name, campaignIds: r.campaign_ids ? JSON.parse(r.campaign_ids) : null };
    },
    listApiKeys() {
      return db.prepare('SELECT * FROM api_keys WHERE revoked = 0 ORDER BY created_at DESC').all().map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, campaignIds: r.campaign_ids ? JSON.parse(r.campaign_ids) : null,
        createdAt: new Date(r.created_at).toISOString(), lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null }));
    },
    revokeApiKey(id) { return db.prepare('UPDATE api_keys SET revoked = 1 WHERE id = ?').run(id).changes > 0; },
    // ---- webhooks. The signing secret has to be kept readable (it signs every delivery); it stays in the
    // owner-only data folder and is never sent to the browser after creation.
    addWebhook({ url, events, campaignIds = null }) {
      const id = crypto.randomUUID().slice(0, 13), secret = `whsec_${crypto.randomBytes(24).toString('base64url')}`;
      db.prepare('INSERT INTO webhooks (id, url, secret, events, campaign_ids, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, url, secret, JSON.stringify(events), campaignIds?.length ? JSON.stringify(campaignIds) : null, now());
      return { id, secret };
    },
    webhooks({ withSecret = false } = {}) {
      return db.prepare('SELECT * FROM webhooks WHERE active = 1 ORDER BY created_at').all().map((r) => ({ id: r.id, url: r.url, events: JSON.parse(r.events), campaignIds: r.campaign_ids ? JSON.parse(r.campaign_ids) : null,
        createdAt: new Date(r.created_at).toISOString(), ...(withSecret ? { secret: r.secret } : {}) }));
    },
    removeWebhook(id) { return db.prepare('UPDATE webhooks SET active = 0 WHERE id = ?').run(id).changes > 0; },
    logDelivery({ webhookId, event, status = null, ms = null, attempt, error = null }) {
      db.prepare('INSERT INTO webhook_deliveries (webhook_id, event, at, status, ms, attempt, error) VALUES (?, ?, ?, ?, ?, ?, ?)').run(webhookId, event, now(), status, ms, attempt, error ? String(error).slice(0, 200) : null);
      db.prepare('DELETE FROM webhook_deliveries WHERE id < (SELECT MAX(id) FROM webhook_deliveries) - 500').run();
    },
    deliveries(limit = 30) {
      return db.prepare('SELECT * FROM webhook_deliveries ORDER BY id DESC LIMIT ?').all(limit).map((r) => ({ webhookId: r.webhook_id, event: r.event, at: new Date(r.at).toISOString(), status: r.status, ms: r.ms, attempt: r.attempt, error: r.error }));
    },
    // ---- post checks: what was found, and with which version of the prompts
    reads,
    setRead(job, id, ver, v) {
      const all = reads(job);
      db.prepare('INSERT INTO post_checks (job, id, ver, v, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(job, id) DO UPDATE SET ver = excluded.ver, v = excluded.v, at = excluded.at').run(job, id, ver, v === null ? null : JSON.stringify(v), now());
      all.set(id, { ver, v });
      if ((job === 'sentiment' || job === 'sentiment_manual') && mem) { const m = mem.idx.get(id); if (m) swap(m, withSentiment(m)); }
      else if (job === 'sentiment' || job === 'sentiment_manual') part?.changed.add(id);
    },
    // Set the sentiment of posts by hand (null = automatic again). Kept apart from the post, so a re-sync from DXT360
    // does not undo it; removed with the rest of the data when the API key changes.
    setSentiment(ids, sentiment, by) {
      const at = now();
      db.exec('BEGIN');
      try { for (const id of ids) this.setRead('sentiment_manual', id, 'v1', sentiment ? { s: sentiment, by: by || null, at } : null); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    // Where the sentiment shown for a post comes from, and the reason DXT360 gave for its own label.
    sentimentInfo(id) {
      const m = this.getMention(id);
      if (!m) return null;
      const raw = this.rawOf(id) || {}, h = reads('sentiment_manual').get(id)?.v || null;
      const c = sentVer ? reads('sentiment').get(id) : null, custom = c?.v && c.ver === sentVer ? c.v : null;
      const info = String(raw.sentiment_info_s || '').replace(/\s+/g, ' ').trim();
      // "Transformers model" is not a reason: DXT360's standard model labels without writing one.
      const standard = info === 'Transformers model' || /^transformers?\b/i.test(raw.sentiment_model_s || '');
      const conf = Number(raw.nlp_confidence_score_f);
      return {
        shown: m.sentiment || null,
        source: h?.s ? 'manual' : custom ? 'custom' : 'dxt360',
        manual: h?.s ? { sentiment: h.s, by: h.by, at: new Date(h.at).toISOString() } : null,
        custom,
        dxt360: { sentiment: (m.sentiment0 === undefined ? m.sentiment : m.sentiment0) || null, reason: info && !standard ? info.slice(0, 600) : null, model: standard ? 'standard' : info ? 'ai' : null, confidence: Number.isFinite(conf) && conf > 0 && conf <= 1 ? Math.round(conf * 100) : null, pending: raw.is_analyzing_sentiment_b === true },
      };
    },
    // Use the sentiment of one version of the user's prompt; null goes back to the sentiment DXT360 sent.
    useSentiment(ver) {
      if (ver === sentVer) return;
      sentVer = ver;
      if (mem) for (let i = 0; i < mem.items.length; i++) { const m = withSentiment(mem.items[i]); mem.items[i] = m; mem.idx.set(m.id, m); }
    },
    // ---- AI tags per mention: named entities ([[group, name], …]) and objects seen in its image (["car", …]).
    // Kept in memory after first use (small), so aggregating a period needs no database read.
    tags() {
      if (!tagMem) {
        tagMem = new Map();
        for (const r of db.prepare('SELECT id, ents, objs FROM tags').iterate()) tagMem.set(r.id, { e: r.ents === null ? undefined : JSON.parse(r.ents), o: r.objs === null ? undefined : JSON.parse(r.objs) });
      }
      return tagMem;
    },
    setEntities(id, ents) {
      db.prepare('INSERT INTO tags (id, ents, ents_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET ents = excluded.ents, ents_at = excluded.ents_at').run(id, JSON.stringify(ents), now());
      const t = this.tags().get(id) || {}; t.e = ents; tagMem.set(id, t);
    },
    setObjects(id, labels) {
      db.prepare('INSERT INTO tags (id, objs, objs_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET objs = excluded.objs, objs_at = excluded.objs_at').run(id, JSON.stringify(labels), now());
      const t = this.tags().get(id) || {}; t.o = labels; tagMem.set(id, t);
    },
    // The same picture is often carried by many posts (syndicated news): its labels are worked out once.
    imageLabels(url) { const r = db.prepare('SELECT labels FROM image_tags WHERE url_hash = ?').get(crypto.createHash('sha256').update(url).digest('hex')); return r ? JSON.parse(r.labels) : null; },
    setImageLabels(url, labels) { db.prepare('INSERT INTO image_tags (url_hash, labels, at) VALUES (?, ?, ?) ON CONFLICT(url_hash) DO UPDATE SET labels = excluded.labels, at = excluded.at').run(crypto.createHash('sha256').update(url).digest('hex'), JSON.stringify(labels), now()); },
    // Title and text (cut to `max` characters) for a set of mentions, for tagging.
    texts(ids, max = 2000) {
      const out = new Map(), get = db.prepare('SELECT substr(body, 1, ?) AS body FROM mentions WHERE id = ?');
      for (const id of ids) { const r = get.get(max, id); if (r) out.set(id, r.body || ''); }
      return out;
    },
// ---- video: what is said in a video (one transcript per video), and its summary per interface language
    // `cost` is everything spent on that video's transcript or summary so far, so analysing again adds to it.
    videoTranscript(key) {
      const r = db.prepare('SELECT * FROM video_transcripts WHERE key = ?').get(key);
      return r ? { key: r.key, mentionId: r.mention_id, kind: r.kind, speech: Boolean(r.speech), language: r.language, length: videoLength(r.length, r.transcript), transcript: r.transcript, partial: Boolean(r.partial), model: r.model, costUsd: r.cost, error: r.error || null, at: r.at } : null;
    },
    putVideoTranscript(t) {
      db.prepare('INSERT INTO video_transcripts (key, mention_id, kind, speech, language, length, transcript, partial, model, cost, error, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET mention_id = excluded.mention_id, speech = excluded.speech, language = excluded.language, length = excluded.length, transcript = excluded.transcript, partial = excluded.partial, model = excluded.model, cost = video_transcripts.cost + excluded.cost, error = excluded.error, at = excluded.at')
        .run(t.key, t.mentionId || null, t.kind, t.speech ? 1 : 0, t.language || null, t.length || null, t.transcript || '', t.partial ? 1 : 0, t.model || null, Number(t.costUsd) || 0, t.error || null, now());
    },
    videoSummary(key, lang) {
      const r = db.prepare('SELECT * FROM video_summaries WHERE key = ? AND lang = ?').get(key, lang);
      return r ? { ...JSON.parse(r.body), model: r.model, costUsd: r.cost, at: r.at } : null;
    },
    putVideoSummary(key, lang, body, { model, costUsd } = {}) {
      db.prepare('INSERT INTO video_summaries (key, lang, body, model, cost, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(key, lang) DO UPDATE SET body = excluded.body, model = excluded.model, cost = video_summaries.cost + excluded.cost, at = excluded.at')
        .run(key, lang, JSON.stringify(body), model || null, Number(costUsd) || 0, now());
    },
    // Which of these videos have a transcript, and which a summary in this language.
    videoState(keys, lang) {
      const out = new Map();
      const t = db.prepare('SELECT speech, language, length, transcript, partial, error, at FROM video_transcripts WHERE key = ?'), sm = db.prepare('SELECT body, at FROM video_summaries WHERE key = ? AND lang = ?');
      for (const k of keys) { const r = t.get(k); if (!r) continue; const b = sm.get(k, lang); out.set(k, { speech: Boolean(r.speech), language: r.language, length: videoLength(r.length, r.transcript), partial: Boolean(r.partial), error: r.error || null, at: r.at, summary: b ? JSON.parse(b.body) : null, summaryAt: b ? b.at : null }); }
      return out;
    },
    // ---- saved AI summaries, keyed by everything that defines them (kind, period, campaigns, language, filters)
    getSummary(key) {
      const r = db.prepare('SELECT * FROM ai_summaries WHERE key = ?').get(key);
      return r ? { body: JSON.parse(r.body), params: JSON.parse(r.params), createdAt: new Date(r.created_at).toISOString() } : null;
    },
    putSummary(key, kind, params, body) {
      db.prepare('INSERT INTO ai_summaries (key, kind, params, body, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET params = excluded.params, body = excluded.body, created_at = excluded.created_at')
        .run(key, kind, JSON.stringify(params), JSON.stringify(body), now());
    },
    // ---- custom dashboards (spec = title, objective, background, range, widgets)
    addDashboard(spec) {
      const id = crypto.randomUUID().slice(0, 13);
      db.prepare('INSERT INTO dashboards (id, title, spec, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, spec.title, JSON.stringify(spec), now(), now());
      return id;
    },
    updateDashboard(id, spec) { return db.prepare('UPDATE dashboards SET title = ?, spec = ?, updated_at = ? WHERE id = ?').run(spec.title, JSON.stringify(spec), now(), id).changes > 0; },
    getDashboard(id) {
      const r = db.prepare('SELECT * FROM dashboards WHERE id = ?').get(id);
      return r ? { id: r.id, ...JSON.parse(r.spec), createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString() } : null;
    },
    listDashboards() { return db.prepare('SELECT id, title, created_at, updated_at FROM dashboards ORDER BY created_at').all().map((r) => ({ id: r.id, title: r.title, createdAt: new Date(r.created_at).toISOString() })); },
    deleteDashboard(id) { return db.prepare('DELETE FROM dashboards WHERE id = ?').run(id).changes > 0; },
  };
}
