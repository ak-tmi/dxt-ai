// QC for the My Data actions: engagement updates, comments and followed posts, on the running app and its data.
// Each answer is checked against the local database, read independently. It updates the engagement of a sample of
// posts (free: one DXT360 page per post at most) and follows nothing. No live comment lookup is made, so no cost.
//   node scripts/qc-posts.mjs [base-url] [posts per channel]      (default http://localhost:5360, 4)
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from '../src/server/config.mjs';
import { normalizeItem } from '../src/server/normalize.mjs';
import { sessionHeaders } from './qc-session.mjs';

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith('http')) || 'http://localhost:5360';
const N = Number(args.find((a) => /^\d+$/.test(a))) || 4;
const AUTH = await sessionHeaders(BASE);
const call = async (p, body) => {
  const init = body ? { method: 'POST', headers: { ...AUTH, 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify(body) } : { headers: AUTH };
  const r = await fetch(BASE + p, init);
  if (!r.ok) throw new Error(`${p} → ${r.status} ${await r.text()}`);
  return r.json();
};
const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'), { readOnly: true });
const unpack = (raw) => JSON.parse(zlib.inflateRawSync(raw).toString());
const rawOf = (id) => { const r = db.prepare('SELECT raw FROM mentions WHERE id = ?').get(id)?.raw; return r ? unpack(r) : null; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let fails = 0;
const check = (name, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

// A spread of posts per channel over the last seven days, oldest to newest.
const pick = [];
for (const ch of [1, 2, 6, 7, 11, 3, 4]) {
  const all = [];
  for (let p = 1; p <= 4; p++) { const r = await call(`/api/mentions?range=7d&channel=${ch}&size=500&page=${p}`); all.push(...r.mentions); if (p >= r.pages) break; }
  const own = all.filter((m) => !m.follow), n = Math.min(N, own.length);
  for (let i = 0; i < n; i++) pick.push(own[Math.floor((i + 0.5) * own.length / n)]);
}
const tally = {}, changes = [], t0 = Date.now();
let wrong = 0;
for (let i = 0; i < pick.length; i += 10) {
  const { results } = await call('/api/posts/engagement', { ids: pick.slice(i, i + 10).map((m) => m.id) });
  for (const r of results) {
    const m = pick.find((x) => x.id === r.id), t = tally[m.channel] ??= { updated: 0, same: 0, gone: 0, error: 0 };
    t[r.status]++;
    if (r.status === 'error' || r.status === 'gone') { console.log('  ', m.channel, m.id, m.publishedAt, r.status, r.error || ''); continue; }
    const raw = rawOf(r.id), stored = JSON.parse(db.prepare('SELECT data FROM mentions WHERE id = ?').get(r.id).data);
    const stats = db.prepare('SELECT metrics FROM post_stats WHERE post_id = ? ORDER BY at').all(r.id).map((x) => JSON.parse(x.metrics));
    const now = r.mention.metrics;
    if (!same(now, normalizeItem(raw).metrics) || !same(stored.metrics, now) || !same(stats.at(-1), now) || !same(r.before, m.metrics) || (r.asOf && r.asOf !== raw.updated_ts_l * 1000)) { wrong++; console.log('   figures differ for', r.id); }
    if (r.status === 'updated') changes.push(`${m.channel}: engagement ${r.before.engagement} → ${now.engagement}, views ${r.before.views} → ${now.views}`);
  }
}
console.log(`${pick.length} posts read again in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.table(tally);
for (const c of changes.slice(0, 12)) console.log('  ', c);
check('every post was found again', Object.values(tally).every((t) => !t.gone && !t.error));
check('answer, stored post, kept API item and history all give the same figures', wrong === 0);

// Comments: what the app links to a post = what the kept API items say, for the posts with most replies.
const links = new Map();
for (const r of db.prepare('SELECT id, raw FROM mentions WHERE raw IS NOT NULL').iterate()) {
  const o = unpack(r.raw);
  if (o.__src) continue;
  const p = [o.engaged_uuid_s, o.origin_post_uuid_s].find((x) => x && x !== o.uuid_s);
  if (p) links.set(p, (links.get(p) || []).concat(r.id));
}
const indexed = db.prepare('SELECT COUNT(*) n FROM post_links').get().n, expected = [...links.values()].reduce((n, l) => n + l.length, 0);
check('replies indexed = replies in the kept API items', db.prepare("SELECT v FROM kv WHERE k = 'linksIndexed'").get()?.v === 'done' && Math.abs(indexed - expected) <= 20, `${indexed} indexed, ${expected} counted; the sync may add a few meanwhile`);
const hidden = new Set(db.prepare('SELECT id FROM deleted').all().map((r) => r.id)), ex = new Set(db.prepare('SELECT key FROM excluded').all().map((r) => r.key));
const has = db.prepare('SELECT data FROM mentions WHERE id = ?');
const shown = (id) => { const r = has.get(id); if (!r) return false; const m = JSON.parse(r.data); return !hidden.has(id) && !ex.has(`${m.channelId}:${String(m.author).trim().toLowerCase()}`); };
const top = [...links].filter(([p]) => shown(p)).sort((a, b) => b[1].length - a[1].length).slice(0, 12);
let agree = 0;
for (const [p, kids] of top) {
  const a = await call(`/api/posts/${p}/activity`), want = kids.filter(shown).sort(), got = a.comments.items.filter((c) => c.source === 'dxt').map((c) => c.id).sort();
  if (same(got, want)) agree++; else console.log(`   replies under ${p}: ${got.length} shown, ${want.length} expected`);
}
check('replies shown under a post = replies linked to it', agree === top.length, `${agree} of ${top.length} posts, most replies ${top[0]?.[1].length}`);

const st = await call('/api/posts/status');
check('followed posts listed = followed posts stored', st.follows.length === db.prepare('SELECT COUNT(*) n FROM follows').get().n, `${st.follows.length}`);
const bad = st.follows.filter((f) => f.day > 3 || f.updates > 4 || (f.status === 'active') !== Boolean(f.nextAt));
check('every follow runs for three days at most', bad.length === 0);
console.log(`Live comment lookup: ${st.platforms.map((p) => `${p.platform} ${p.ready ? 'set up' : 'no key'}`).join(', ')}; $${st.spentUsd.toFixed(4)} of $${st.capUsd.toFixed(2)} spent`);
console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll checks passed');
process.exitCode = fails ? 1 : 0;
