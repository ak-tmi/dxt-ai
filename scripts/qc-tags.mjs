// QC for AI tagging (entities and image objects). Reads the running app's API and, independently, the local
// database (read-only), and checks that the two agree and that the tags are grounded in the posts.
// Makes no AI calls and changes nothing.
//   node scripts/qc-tags.mjs [base-url] [--samples]      (default http://localhost:5360)
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from '../src/server/config.mjs';
import { sessionHeaders } from './qc-session.mjs';

const BASE = process.argv.slice(2).find((a) => a.startsWith('http')) || 'http://localhost:5360';
const SAMPLES = process.argv.includes('--samples');
const AUTH = await sessionHeaders(BASE);
const json = async (p) => { const r = await fetch(BASE + p, { headers: AUTH }); if (!r.ok) throw new Error(`${p} → ${r.status}`); return r.json(); };
const results = [];
const check = (area, name, ok, detail = '', warn = false) => results.push({ area, name, ok: Boolean(ok), detail, warn });
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ');

async function snapshot() {
  const [ents, objs, tagging, overview, camps] = await Promise.all([
    json('/api/entities?range=today&limit=200'), json('/api/objects?range=today&limit=200'), json('/api/tagging'), json('/api/overview?range=today'), json('/api/campaigns'),
  ]);
  const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'), { readOnly: true });
  const active = new Set(camps.campaigns.map((c) => c.id));
  const excluded = new Set(db.prepare('SELECT key FROM excluded').all().map((r) => r.key));
  const deleted = new Set(db.prepare('SELECT id FROM deleted').all().map((r) => r.id));
  const rows = db.prepare('SELECT m.id, m.data, m.body, t.ents, t.objs FROM mentions m LEFT JOIN tags t ON t.id = m.id WHERE m.ts >= ? ORDER BY m.ts DESC').all(ents.meta.startTs);
  db.close();
  const posts = rows.map((r) => ({ ...JSON.parse(r.data), body: r.body, ents: r.ents == null ? undefined : JSON.parse(r.ents), objs: r.objs == null ? undefined : JSON.parse(r.objs) }))
    .filter((m) => !deleted.has(m.id) && !excluded.has(`${m.channelId}:${String(m.author).trim().toLowerCase()}`) && (m.campaignIds || []).some((id) => active.has(id)));
  return { ents, objs, tagging, overview, posts };
}

let s = await snapshot();
// New posts arrive all the time; if the API and the database were read either side of one, read again.
for (let i = 0; i < 3 && s.posts.length !== s.ents.coverage.total; i++) s = await snapshot();
const { ents, objs, tagging, overview, posts } = s;

// ---- A. tallies inside the API answers
check('tallies', 'groups add up to the distinct entity count', sum(Object.values(ents.groups)) === ents.distinct, `${sum(Object.values(ents.groups))} vs ${ents.distinct}`);
check('tallies', 'nine entity groups', Object.keys(ents.groupNames).length === 9 && Object.keys(ents.groups).length === 9);
check('tallies', 'sentiment parts add up to messages for every entity', ents.rows.every((r) => r.positive + r.neutral + r.negative + r.unscored === r.messages));
check('tallies', 'net sentiment follows its formula', ents.rows.every((r) => Math.abs(r.net - Math.round(((r.positive - r.negative) / r.messages) * 1000) / 10) < 1e-9));
check('tallies', 'rows are ranked by messages', ents.rows.every((r, i) => !i || ents.rows[i - 1].messages >= r.messages));
for (const g of Object.keys(ents.groupNames)) {
  const one = await json(`/api/entities?range=today&limit=200&group=${g}`);
  check('tallies', `group filter ${g}`, one.rows.every((r) => r.group === g) && one.rows.length === Math.min(200, ents.groups[g]) && one.distinct === ents.distinct, `${one.rows.length} rows, group total ${ents.groups[g]}`);
}
const byEng = await json('/api/entities?range=today&limit=200&sort=engagement');
check('tallies', 'engagement ranking is ranked by engagement', byEng.rows.every((r, i) => !i || byEng.rows[i - 1].engagement >= r.engagement));

// ---- B. the same figures counted again from the database
const tagged = posts.filter((m) => m.ents !== undefined);
check('recount', 'posts today: database = Entities page = Home', posts.length === ents.coverage.total && ents.coverage.total === overview.overview.total, `${posts.length} / ${ents.coverage.total} / ${overview.overview.total}`);
check('recount', 'posts tagged: database = Entities page', tagged.length === ents.coverage.tagged, `${tagged.length} / ${ents.coverage.tagged}`);
const mine = new Map();
for (const m of tagged) for (const [g, n] of m.ents) { const k = `${g}|${n.toLowerCase()}`; const x = mine.get(k) || { messages: 0, engagement: 0, positive: 0, negative: 0 }; x.messages++; x.engagement += m.metrics?.engagement || 0; if (m.sentiment === 'positive') x.positive++; if (m.sentiment === 'negative') x.negative++; mine.set(k, x); }
check('recount', 'distinct entities', mine.size === ents.distinct, `${mine.size} / ${ents.distinct}`);
const diffs = ents.rows.filter((r) => { const x = mine.get(`${r.group}|${r.name.toLowerCase()}`); return !x || x.messages !== r.messages || x.engagement !== r.engagement || x.positive !== r.positive || x.negative !== r.negative; });
check('recount', `all ${ents.rows.length} listed entities: messages, engagement, positive, negative`, !diffs.length, diffs.slice(0, 3).map((r) => r.name).join(', '));
const img = posts.filter((m) => /^https:\/\//i.test(m.image || m.media?.images?.[0] || ''));
const imgTagged = img.filter((m) => m.objs !== undefined);
check('recount', 'posts with a picture', img.length === objs.coverage.withImage, `${img.length} / ${objs.coverage.withImage}`);
check('recount', 'pictures analysed', imgTagged.length === objs.coverage.tagged, `${imgTagged.length} / ${objs.coverage.tagged}`);
const objMine = new Map(); for (const m of imgTagged) for (const l of m.objs) objMine.set(l, (objMine.get(l) || 0) + 1);
const od = objs.rows.filter((r) => objMine.get(r.label) !== r.images);
check('recount', `all ${objs.rows.length} listed objects: image counts`, !od.length, od.slice(0, 3).map((r) => r.label).join(', '));

// ---- C. are the tags grounded in the posts?
const text = (m) => norm(`${m.title || ''} ${m.body ?? m.text ?? ''}`);
let named = 0, found = 0; const perGroup = {}, loose = [];
for (const m of tagged) { const t = text(m), flat = t.replace(/[\s#@_.-]/g, ''); for (const [g, n] of m.ents) { named++; perGroup[g] ??= [0, 0]; perGroup[g][1]++; const hit = t.includes(norm(n)) || flat.includes(norm(n).replace(/[\s#@_.-]/g, '')); if (hit) { found++; perGroup[g][0]++; } else if (loose.length < 12) loose.push(`${g} "${n}"`); } }
const share = named ? found / named : 1;
check('grounding', 'entity names appear in their post', share >= 0.95, `${found} of ${named} (${(share * 100).toFixed(1)}%)`);
check('grounding', 'at most 12 entities per post, known groups only', tagged.every((m) => m.ents.length <= 12 && m.ents.every(([g]) => ents.groupNames[g])));
check('grounding', 'object labels are short plain words, at most 8 per picture', imgTagged.every((m) => m.objs.length <= 8 && m.objs.every((l) => /^[\p{L}\p{N} -]{2,30}$/u.test(l))));
const empty = tagged.filter((m) => !m.ents.length).length;
check('grounding', 'posts with no entity found', true, `${empty} of ${tagged.length} (${tagged.length ? ((empty / tagged.length) * 100).toFixed(1) : 0}%)`, true);
const noObj = imgTagged.filter((m) => !m.objs.length).length;
check('grounding', 'pictures with no object listed', true, `${noObj} of ${imgTagged.length}`, true);

// ---- D. pipeline status and spend
check('pipeline', 'tagged + waiting = total (entities)', tagging.entities.tagged + tagging.entities.pending === tagging.entities.total);
check('pipeline', 'tagged + waiting = total (pictures)', tagging.objects.tagged + tagging.objects.pending === tagging.objects.total);
check('pipeline', 'spend stays within the AI credits left (one round of slack)', tagging.creditsLeftUsd >= -0.02, `$${tagging.spentUsd.toFixed(4)} spent on tagging, $${tagging.creditsLeftUsd.toFixed(2)} of AI credits left, ${tagging.calls} requests`);
check('pipeline', 'no pipeline error', !tagging.error, tagging.error || '');
check('pipeline', 'answers that could not be used', true, `${tagging.failed} since the server started`, true);

for (const r of results) console.log(`${r.ok ? (r.warn ? 'INFO' : 'PASS') : 'FAIL'}  ${r.area.padEnd(10)} ${r.name}${r.detail ? `  — ${r.detail}` : ''}`);
console.log('\nGrounding by group: ' + Object.entries(perGroup).map(([g, [a, b]]) => `${g} ${a}/${b}`).join(' · '));
if (loose.length) console.log('Not found word for word (first 12): ' + loose.join(' · '));
if (SAMPLES) {
  const pick = (xs, n) => xs.filter((_, i) => i % Math.max(1, Math.floor(xs.length / n)) === 0).slice(0, n);
  console.log('\n--- sample posts and their entities');
  for (const m of pick(tagged.filter((x) => x.ents.length), 12)) console.log(`\n[${m.channel}] ${text(m).slice(0, 260)}\n  → ${m.ents.map(([g, n]) => `${g}:${n}`).join(' | ')}`);
  console.log('\n--- sample pictures and their objects');
  for (const m of pick(imgTagged.filter((x) => x.objs.length), 12)) console.log(`${m.image || m.media.images[0]}\n  → ${m.objs.join(', ')}`);
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed${failed.length ? `, ${failed.length} FAILED` : ''}.`);
process.exit(failed.length ? 1 : 0);
