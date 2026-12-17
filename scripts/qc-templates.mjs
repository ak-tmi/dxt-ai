// QC of report templates: reads every PowerPoint file in a folder as the app would, puts the saved reports on it and
// looks for text that is hard to read, sits on artwork or leaves the page, and for files that cannot be built.
// Nothing is saved. The colours of pictures are read with Python's Pillow here (the app reads them in the browser).
//   node scripts/qc-templates.mjs <folder with .pptx files> [report id ...]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/server/store.mjs';
import { createDecks } from '../src/server/deck/index.mjs';
import { covers, fullPictures, gridOf, reads, under } from '../src/server/deck/look.mjs';

const [dir, ...only] = process.argv.slice(2); if (!dir) { console.error('Give a folder with .pptx files'); process.exit(2); }
const root = path.resolve(import.meta.dirname, '..'), db = new DatabaseSync(path.join(root, 'data/app.db'), { readOnly: true });
const store = openStore(':memory:'), decks = createDecks({ store, ai: {}, config: {}, log: { warn() {} } });
const brand = db.prepare("SELECT v FROM kv WHERE k = 'reportBrand'").get(); if (brand) store.kvSet('reportBrand', brand.v);
const reports = db.prepare("SELECT * FROM reports WHERE json_extract(params, '$.format') = 'deck'").all().filter((r) => !only.length || only.some((x) => r.id.startsWith(x)))
  .map((r) => ({ title: r.title, template: r.template, params: JSON.parse(r.params), model: r.model, body: r.body, assets: Object.fromEntries(db.prepare('SELECT * FROM report_assets WHERE report_id = ?').all(r.id).map((a) => [a.key, { type: a.type, w: a.w, h: a.h, body: Buffer.from(a.body) }])) }));
const READ = "import sys;sys.path=[p for p in sys.path if p];import io;from PIL import Image;print(Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGBA').resize((32,18),Image.BOX).tobytes().hex().upper(),end='')";
const tone = (body) => { const r = spawnSync('python3', ['-c', READ], { input: body }); if (r.status) throw new Error(`Pillow could not read a picture: ${String(r.stderr).trim().split('\n').at(-1)}`); return r.stdout.toString(); };

let bad = 0, texts = 0;
for (const f of fs.readdirSync(dir).filter((x) => /\.pptx$/i.test(x)).sort()) {
  const found = new Map(), note = (k, t) => found.set(k, [...(found.get(k) || []), t]);
  let id; try { id = decks.addTemplate(fs.readFileSync(path.join(dir, f)), { name: f }); } catch (e) { console.log(`✗ ${f}: ${e.message}`); bad++; continue; }
  const want = fullPictures(store.listTemplates().find((t) => t.id === id).look); let tones = {};
  if (want.length) { tones = Object.fromEntries(want.map((k) => [k, tone(Buffer.from(decks.templateAsset(id, k).body))])); decks.setTones(id, tones); }
  for (const r of reports) {
    const rid = store.addReport(r), rep = store.getReport(rid);
    try {
      const t = decks.retemplate(rep, id); store.reviseReport(rid, { user: null, prompt: 'x', reply: '', changes: ['x'], refused: [], before: t.before, title: rep.title, body: t.body, assets: t.assets });
      const v = decks.view(store.getReport(rid)), hex = (c) => { const x = String(c || 'ink').replace('#', ''); return (/^[0-9A-F]{6}$/i.test(x) ? x : String(v.theme.colors[x] || '')).toUpperCase().replace('#', ''); };
      for (const s of v.slides) {
        // The template's own pictures go by a longer key in a report (tpl-<id>-a0), so their colours can be looked up here too.
        const frame = s.layout === 'cover' ? v.frame.cover : v.frame.page, key = (k) => String(k).replace(/^tpl-[^-]+-/, ''), clean = (x) => (x?.asset ? { ...x, asset: key(x.asset) } : x);
        const cells = gridOf({ bg: clean(frame.bg), els: (frame.els || []).map((e) => ({ ...e, fill: clean(e.fill) })) }, tones), sheet = (frame.els || []).some((e) => e.name === 'Sheet'), unseen = cells ? 0 : note('not checked, a picture was not read', s.id), art = sheet ? [] : (frame.els || []).filter((e) => e.t === 'deco' && e.fill?.color && (e.fill.a ?? 1) > 0.6 && e.name !== 'Sheet' && !(e.w > 11.3 && e.h > 6.4));
        s.els.forEach((e, i) => {
          if (e.x < -0.01 || e.y < -0.01 || e.x + e.w > 13.35 || e.y + (e.h || 0) > 7.52) note('off the page', `${s.id} ${e.t} ${e.name || ''}`);
          if (e.t !== 'text' || !e.paras?.length) return; texts++;
          // What the words stand on: the last shape under them on the page itself, or else the template.
          const under1 = s.els.slice(0, i).filter((q) => ['rect', 'deco', 'image'].includes(q.t) && covers(q, e.x + 0.05, e.y + 0.05)).at(-1); if (under1?.t === 'image') return;
          const on = under1 && hex(under1.fill?.color || under1.fill), spot = on ? [on] : cells ? under(cells, { x: e.x, y: e.y, w: e.w, h: Math.max(0.2, e.h) }, 0.05) : [];
          for (const p of e.paras) for (const q of p.runs || [p]) { const c = hex(q.color || p.color), size = q.size || p.size || 12, n = spot.length ? reads(c, spot) : 21; if (String(q.text || '').trim() && n < (size >= 18 ? 2.9 : 3.2)) note('hard to read', `${s.id} "${String(q.text).slice(0, 28)}" ${n.toFixed(1)}`); }
          if (s.layout !== 'cover' && art.some((a) => { const ins = [0.1, 0.5, 0.9].flatMap((u) => [0.1, 0.5, 0.9].map((w) => covers(a, e.x + u * e.w, e.y + w * e.h))); return ins.some(Boolean) && !ins.every(Boolean); })) note('across the edge of artwork', `${s.id} ${e.name || String(e.paras[0].text).slice(0, 24)}`);
        });
      }
      for (const forSlides of [false, true]) decks.file(store.getReport(rid), forSlides);
    } catch (e) { note('FAILED', `${r.template}: ${e.message}`); }
    store.deleteReport(rid);
  }
  store.deleteTemplate(id);
  console.log(`${found.size ? '✗' : '✓'} ${f}${[...found].map(([k, l]) => `\n    ${k}: ${l.length}, such as ${[...new Set(l)].slice(0, 4).join(' | ')}`).join('')}`); if (found.size) bad++;
}
console.log(`\n${texts.toLocaleString('en-US')} pieces of text checked on ${reports.length} reports; ${bad} files with something to look at`);
process.exitCode = bad ? 1 : 0;
