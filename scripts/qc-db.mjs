// QC: the headline figures on every page, counted again straight from the local database (read-only).
// For Today, 7 days and 30 days it checks that Home, My Data, Key Influencers and Entities all show the number of
// mentions the database holds (not deleted, not from an excluded account, in an active campaign), that the parts
// on each page add up to their total, and that the header's data gauge equals the stored total.
// Makes no AI calls and changes nothing. It never opens a period longer than 30 days (that would start a back-fill).
//   node scripts/qc-db.mjs [base-url]      (default http://localhost:5360)
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from '../src/server/config.mjs';
import { sessionHeaders } from './qc-session.mjs';

const BASE = process.argv.slice(2).find((a) => a.startsWith('http')) || 'http://localhost:5360';
const AUTH = await sessionHeaders(BASE);
const json = async (p) => { const r = await fetch(BASE + p, { headers: AUTH }); if (!r.ok) throw new Error(`${p} → ${r.status}`); return r.json(); };
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const results = [];
const check = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? `  — ${JSON.stringify(got)}` : `  — got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`}`); };

async function run() {
  const active = new Set((await json('/api/campaigns')).campaigns.map((c) => c.id));
  const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'), { readOnly: true });
  const deleted = new Set(db.prepare('SELECT id FROM deleted').all().map((r) => r.id));
  const excluded = new Set(db.prepare('SELECT key FROM excluded').all().map((r) => r.key));
  const recount = (startTs) => {
    let n = 0;
    for (const r of db.prepare('SELECT data FROM mentions WHERE ts >= ?').iterate(startTs)) {
      const m = JSON.parse(r.data);
      if (deleted.has(m.id) || excluded.has(`${m.channelId}:${String(m.author).trim().toLowerCase()}`) || !(m.campaignIds || []).some((c) => active.has(c))) continue;
      n++;
    }
    return n;
  };
  const snapshot = async (range) => {
    const [ov, md, inf, ent] = await Promise.all([json(`/api/overview?range=${range}`), json(`/api/mentions?range=${range}&size=1`), json(`/api/influencers?range=${range}`), json(`/api/entities?range=${range}&limit=1`)]);
    return { ov, md, inf, ent, n: recount(ov.meta.startTs) };
  };
  for (const range of ['today', '7d', '30d']) {
    // New mentions arrive all the time: if the pages and the database were read either side of one, read again.
    let s = await snapshot(range);
    for (let i = 0; i < 3 && new Set([s.n, s.ov.overview.total, s.md.total, s.inf.total, s.ent.coverage.total]).size > 1; i++) s = await snapshot(range);
    const { ov, md, inf, ent, n } = s;
    check(`${range}: Home, My Data, Key Influencers, Entities = database`, [ov.overview.total, md.total, inf.total, ent.coverage.total], [n, n, n, n]);
    const g = Object.values(inf.groups);
    check(`${range}: personal + media + official accounts = all (mentions, authors)`, [sum(g.map((x) => x.mentions)), sum(g.map((x) => x.totalAuthors))], [inf.total, inf.influencers.totalAuthors]);
    check(`${range}: reach tiers add up in each account group`, g.map((x) => sum(x.tiers.map((t) => t.mentions))), g.map((x) => x.mentions));
    check(`${range}: sentiment parts = total`, sum(Object.values(md.sentimentCounts)), md.total);
    check(`${range}: channel counts = total`, sum(Object.values(md.channelCounts)), md.total);
    check(`${range}: trend buckets (+ posts without a time) = total`, sum(ov.overview.trend.buckets.map((b) => b.total)) + (ov.overview.totals.untimed || 0), ov.overview.total);
    check(`${range}: campaign shares cover every mention at least once`, sum(ov.overview.campaigns.map((c) => c.count)) >= ov.overview.total, true);
  }
  let q = await json('/api/quota'), all = recount(0);
  for (let i = 0; i < 3 && q.messages.used !== all; i++) { q = await json('/api/quota'); all = recount(0); }
  check('header data gauge = plan quota used = database (everything stored and shown)', q.messages.used, all);
  check('plan quota: used + remaining = limit', q.messages.used + q.messages.remaining, q.messages.limit);
  const u = await json('/api/usage');
  check('AI allowance: spent + left = allowance (to a millionth of a dollar)', Math.round((u.spentUsd + u.remainingUsd) * 1e6), Math.round(u.budgetUsd * 1e6));
  check('AI allowance: actions add up to spend', Math.round(sum(u.byAction.map((a) => a.costUsd)) * 1e6), Math.round(u.spentUsd * 1e6));
  db.close();
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed} of ${results.length} checks passed${failed ? `, ${failed} FAILED` : ''}.`);
  process.exit(failed ? 1 : 0);
}
run();
