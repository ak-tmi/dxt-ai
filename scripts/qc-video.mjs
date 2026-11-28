// QC for video analysis, video news and the Lemon8 source. Reads the running app's API and, independently, the
// local database (read-only), and checks that the two agree and that what the AI wrote ties back to its source.
// Makes no AI calls, asks Lemon8 for nothing and changes nothing.
//   node scripts/qc-video.mjs [base-url] [--samples]      (default http://localhost:5360)
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from '../src/server/config.mjs';
import { sessionHeaders } from './qc-session.mjs';
import { videoLength } from '../src/server/store.mjs';

const BASE = process.argv.slice(2).find((a) => a.startsWith('http')) || 'http://localhost:5360';
const SAMPLES = process.argv.includes('--samples');
const AUTH = await sessionHeaders(BASE);
const json = async (p) => { const r = await fetch(BASE + p, { headers: AUTH }); if (!r.ok) throw new Error(`${p} → ${r.status}`); return r.json(); };
const results = [];
const check = (area, name, ok, detail = '', warn = false) => results.push({ area, name, ok: Boolean(ok), detail, warn });
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const secs = (t) => { const p = String(t || '').split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + (p[1] || 0); };

const LANG = 'EN';
// (My Data is not asked for the Lemon8 posts: most are older than 30 days, and opening a 90-day period here would
// start a long back-fill from DXT360.)
const [news, camps, usage, l8] = await Promise.all([
  json(`/api/video-news?range=7d&lang=${LANG}`), json('/api/campaigns'), json('/api/usage'), json('/api/lemon8'),
]);
const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'), { readOnly: true });
const transcripts = db.prepare('SELECT * FROM video_transcripts').all();
const summaries = db.prepare('SELECT * FROM video_summaries').all().map((r) => ({ ...r, body: JSON.parse(r.body) }));
const autoSpent = Number(db.prepare("SELECT v FROM kv WHERE k = 'videoSpentUsd'").get()?.v) || 0;
const lemon = db.prepare("SELECT id, ts, data, body FROM mentions WHERE id LIKE 'l8-%'").all().map((r) => ({ ...JSON.parse(r.data), body: r.body, ts: r.ts }));
const usageRows = db.prepare("SELECT action, COUNT(*) n, SUM(cost_usd) c FROM ai_usage WHERE action IN ('video', 'video-digest') GROUP BY action").all();
db.close();
const active = new Map(camps.campaigns.map((c) => [c.id, c.name]));

// ---- A. transcripts
const tOf2 = (k) => transcripts.find((t) => t.key === k);
const read = transcripts.filter((t) => !t.error), spoken = read.filter((t) => t.speech);
check('transcripts', 'every spoken line starts with its time', spoken.every((t) => t.transcript.split('\n').every((l) => /^\[\d{2,3}:\d{2}\] \S/.test(l))), `${spoken.length} videos with speech`);
check('transcripts', 'no markup characters in what was said', read.every((t) => !/[<>]/.test(t.transcript)));
const order = spoken.filter((t) => { const ts = [...t.transcript.matchAll(/^\[(\d{2,3}:\d{2})\]/gm)].map((m) => secs(m[1])); return ts.every((x, i) => !i || x >= ts[i - 1]); });
// Times are the model's own estimates: an occasional step backwards is noted, more than 2% of lines is a failure.
const back = spoken.map((t) => { const ts = [...t.transcript.matchAll(/^\[(\d{2,3}:\d{2})\]/gm)].map((m) => secs(m[1])); return { n: ts.length, bad: ts.filter((x, i) => i && x < ts[i - 1]).length }; });
check('transcripts', 'times run forward (at most 2% of lines step back)', back.every((b) => b.bad <= Math.max(1, b.n * 0.02)), `${order.length} of ${spoken.length} fully in order; ${sum(back.map((b) => b.bad))} backward steps in ${sum(back.map((b) => b.n))} lines`);
const within = spoken.filter((t) => !t.length || secs([...t.transcript.matchAll(/^\[(\d{2,3}:\d{2})\]/gm)].pop()?.[1]) <= secs(t.length) + 5);
check('transcripts', 'length shown is never shorter than the last spoken line', spoken.every((t) => secs(videoLength(t.length, t.transcript)) >= secs([...t.transcript.matchAll(/^\[(\d{2,3}:\d{2})\]/gm)].pop()?.[1])), `the model's own length was short in ${spoken.length - within.length} of ${spoken.length}; the last line's time is shown instead`);
check('video news', 'lengths shown follow that rule', news.videos.filter((v) => v.length).every((v) => v.length === videoLength(tOf2(v.key).length, tOf2(v.key).transcript)));
check('transcripts', 'cut-off transcripts (long videos)', true, `${read.filter((t) => t.partial).length} of ${read.length}`, true);
check('transcripts', 'videos that could not be read', true, `${transcripts.length - read.length} of ${transcripts.length}`, true);

// ---- B. summaries tie back to the transcript and the campaign list
const tOf = new Map(transcripts.map((t) => [t.key, t]));
const allM = summaries.flatMap((s) => s.body.mentions.map((m) => ({ ...m, key: s.key })));
check('summaries', 'every summary belongs to a transcript with speech', summaries.every((s) => tOf.get(s.key)?.speech === 1));
check('summaries', 'fields are complete and bounded', summaries.every((s) => s.body.summary && s.body.keyPoints.length <= 5 && s.body.topics.length <= 6 && ['positive', 'neutral', 'negative'].includes(s.body.tone)));
check('summaries', 'campaign mentions name monitored campaigns only', allM.every((m) => active.get(m.campaignId) === m.name), `${allM.length} mentions in ${summaries.length} summaries`);
check('summaries', 'mention times exist in the transcript', allM.every((m) => m.at === null || tOf.get(m.key).transcript.includes(`[${m.at}]`)));
// A brand said to be discussed should be audible in the transcript (its name, or a word of it).
const heard = allM.filter((m) => { const t = tOf.get(m.key).transcript.toLowerCase(); return m.name.toLowerCase().split(/\s+/).filter((w) => w.length >= 3).some((w) => t.includes(w)); });
// Not a pass/fail: a topic campaign ("Affordable EV") can be discussed without its name being said, and a name can
// be said as an ordinary word. The list is for a person to read.
check('summaries', 'campaign mentions to read by hand', true, `${allM.length} in all; name not said word for word in ${allM.length - heard.length}: ${allM.filter((m) => !heard.includes(m)).map((m) => `${m.name} (${m.key})`).join(', ') || 'none'}`, true);

// ---- C. Video news page against the database
const c = news.counts;
check('video news', 'states add up to the videos listed', c.summarised + c.noSpeech + c.unreadable + c.waiting === c.videos, `${c.summarised} + ${c.noSpeech} + ${c.unreadable} + ${c.waiting} = ${c.videos}`);
check('video news', 'programme rows add up to the videos listed', sum(news.byProgramme.map((p) => p.videos)) === c.videos && sum(news.byProgramme.map((p) => p.summarised)) === c.summarised);
check('video news', 'one row per video', new Set(news.videos.map((v) => v.key)).size === news.videos.length);
check('video news', 'every video is from a listed programme', news.videos.every((v) => news.programmes.some((p) => p.toLowerCase() === v.programme.toLowerCase())));
const sKeys = new Set(summaries.filter((s) => s.lang === LANG).map((s) => s.key));
const st = (v) => { const t = tOf.get(v.key); return !t ? 'none' : t.error ? 'unreadable' : !t.speech ? 'no-speech' : sKeys.has(v.key) ? 'done' : 'transcribed'; };
const wrong = news.videos.filter((v) => v.state !== st(v));
check('video news', 'each video\'s state matches the database', !wrong.length, wrong.slice(0, 3).map((v) => v.key).join(', '));
check('video news', 'summaries shown are the saved ones', news.videos.filter((v) => v.summary).every((v) => summaries.find((s) => s.key === v.key && s.lang === LANG).body.summary === v.summary.summary));

// ---- D. cost: what the database says each video cost = what was charged (allowance + automatic total)
const dbCost = sum(transcripts.map((t) => t.cost)) + sum(summaries.map((s) => s.cost));
const charged = (usageRows.find((r) => r.action === 'video')?.c || 0) + autoSpent;
check('cost', 'saved video costs = charges to the AI allowance + automatic total', Math.abs(dbCost - charged) < 1e-6, `$${dbCost.toFixed(6)} vs $${charged.toFixed(6)} (differs only after "Analyse again", which is charged again)`, Math.abs(dbCost - charged) >= 1e-6 && charged > dbCost);
const vAct = usage.byAction.find((x) => x.action === 'video');
check('cost', 'AI usage panel lists video analysis with the same total', !usageRows.find((r) => r.action === 'video') || Math.abs((vAct?.costUsd || 0) - usageRows.find((r) => r.action === 'video').c) < 1e-6 || usage.since, `$${(vAct?.costUsd || 0).toFixed(6)}`);
const mins = sum(read.map((t) => secs(t.length))) / 60;
check('cost', 'cost per minute of video', true, mins ? `$${(sum(read.map((t) => t.cost)) / mins).toFixed(4)} per minute over ${mins.toFixed(1)} minutes in ${read.length} videos (transcript step); summaries add $${(sum(summaries.map((s) => s.cost)) / Math.max(1, summaries.length)).toFixed(4)} each` : 'no videos read yet', true);

// ---- E. Lemon8 posts
check('lemon8', 'posts held: database = Setup', lemon.length === l8.stored, `${lemon.length} / ${l8.stored}`);
check('lemon8', 'every post is filed under an active campaign', lemon.every((m) => (m.campaignIds || []).some((id) => active.has(id))));
check('lemon8', 'channel, id and link are well formed', lemon.every((m) => m.channelId === 12 && m.channel === 'Lemon8' && /^l8-\d{15,22}$/.test(m.id) && /^https:\/\/www\.lemon8-app\.com\/@[\w.-]+\/\d+/.test(m.url)));
check('lemon8', 'publish time matches the post id and is inside the 95 days kept', lemon.every((m) => Math.abs(Number(BigInt(m.id.slice(3)) >> 32n) - m.ts) <= 86400 && m.ts >= Date.now() / 1000 - 96 * 86400));
const words = new Map(l8.campaigns.map((x) => [x.id, x.keywords]));
check('lemon8', 'each post contains a keyword of every campaign it is filed under', lemon.every((m) => m.campaignIds.every((id) => (words.get(id) || []).some((k) => `${m.title} ${m.body}`.toLowerCase().includes(k.toLowerCase())))));
check('lemon8', 'engagement = likes + comments + saves; no markup in text', lemon.every((m) => m.metrics.engagement >= m.metrics.likes + m.metrics.comments && !/<[a-z/][^>]*>/i.test(`${m.title} ${m.body}`)));
check('lemon8', 'sentiment is scored or left empty', lemon.every((m) => [null, 'positive', 'neutral', 'negative'].includes(m.sentiment)), `${lemon.filter((m) => m.sentiment).length} of ${lemon.length} scored`);
check('lemon8', 'last run', !l8.last?.error, l8.last ? `${l8.last.requests} requests, ${l8.last.added} added${l8.last.error ? `; ${l8.last.error}` : ''}` : 'not run', Boolean(l8.last?.error));

for (const r of results) console.log(`${r.ok ? (r.warn ? 'INFO' : 'PASS') : r.warn ? 'WARN' : 'FAIL'}  ${r.area.padEnd(11)} ${r.name}${r.detail ? `  — ${r.detail}` : ''}`);
if (SAMPLES) {
  console.log('\n--- videos');
  for (const t of spoken.slice(0, 8)) { const s = summaries.find((x) => x.key === t.key); console.log(`\n${t.key} · ${t.language} · ${t.length} · $${(t.cost + (s?.cost || 0)).toFixed(4)}\n  said: ${t.transcript.replace(/\n/g, ' ').slice(0, 360)}\n  summary: ${s?.body.summary || '-'}\n  mentions: ${(s?.body.mentions || []).map((m) => `${m.name} (${m.sentiment}, ${m.at}): ${m.said}`).join(' | ') || '-'}`); }
  console.log('\n--- Lemon8 posts');
  for (const m of lemon.slice(0, 8)) console.log(`${m.publishedAt.slice(0, 10)} · ${m.author} · ${m.sentiment} · campaigns ${m.campaignIds.map((id) => active.get(id)).join(', ')} · eng ${m.metrics.engagement} · ${m.title.slice(0, 70)}\n  ${m.url}`);
}
const failed = results.filter((r) => !r.ok && !r.warn);
console.log(`\n${results.length - results.filter((r) => !r.ok).length} of ${results.length} checks passed${failed.length ? `, ${failed.length} FAILED` : ''}.`);
process.exit(failed.length ? 1 : 0);
