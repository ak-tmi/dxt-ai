// Setup → Upload content: add posts by hand from pasted links or a CSV / Excel file (up to 500 rows an upload).
// Uploads wait in a queue on the server and run one at a time; each row shows what happened to it. An upload can be
// cancelled while it runs, and erased afterwards (its posts leave the data again).
import { html, useApp, useData, api, useState, useEffect, fmtN, fmtCredits, safeUrl } from '../lib.mjs';
import { LoadingCard, Loading } from '../components.mjs';
import { ConfirmDialog } from './postactions.mjs';

const H2 = 'margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em';
const SUB = 'margin: 4px 0 0; font-size: 13px; color: var(--muted)';
const SECTION = 'border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 14px; min-width: 0';
const INPUT = 'height: 38px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; min-width: 0';
const WEB = [3, 4, 5, 8, 9, 10];
const STATUS = { queued: ['Waiting in the queue', 'var(--muted)'], running: ['Reading', 'var(--accent-text)'], done: ['Finished', 'var(--pos-text)'], cancelled: ['Cancelled', 'var(--neg-text)'], stopped: ['Stopped', 'var(--neg-text)'] };
const ROW = { added: ['Added', 'var(--pos-text)'], held: ['Already in your data', 'var(--muted)'], duplicate: ['Repeated in this upload', 'var(--muted)'], error: ['Not added', 'var(--neg-text)'], erased: ['Erased', 'var(--label)'], waiting: ['Waiting', 'var(--label)'] };

const toBase64 = (file) => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => fail(new Error('The file could not be read')); r.readAsDataURL(file); });

export function Uploads() {
  const { campaigns, notify, tz } = useApp();
  const d = useData('/api/uploads');
  const [mode, setMode] = useState('links');
  const [links, setLinks] = useState('');
  const [file, setFile] = useState(null);
  const [camp, setCamp] = useState(null);
  const [web, setWeb] = useState(3);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(null);
  const [erase, setErase] = useState(null);
  const data = d.data;
  const active = data?.uploads.some((u) => u.status === 'queued' || u.status === 'running');
  useEffect(() => { if (!active) return undefined; const id = setTimeout(d.reload, 2000); return () => clearTimeout(id); }, [data]);
  if (d.error) return html`<section class="glass" style=${SECTION}><p role="alert" style="margin: 0; color: var(--neg-text)">${d.error.message}</p></section>`;
  if (!data) return html`<${LoadingCard} label="Loading uploads" />`;

  const campaign = camp ?? (campaigns.find((c) => c.role === 'own') || campaigns[0])?.id ?? null;
  const webs = data.channels.filter((c) => WEB.includes(c.id));
  const n = links.split(/[\r\n]+/).map((x) => x.trim()).filter(Boolean).length;
  const when = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  const submit = async (e) => {
    e.preventDefault(); setErr(null);
    if (!campaign) return setErr('Choose the campaign the posts belong to.');
    if (mode === 'links' && !n) return setErr('Paste at least one link.');
    if (mode === 'links' && n > data.maxRows) return setErr(`That is ${fmtN(n)} links; the limit is ${data.maxRows} per upload.`);
    if (mode === 'file' && !file) return setErr('Choose a .csv or .xlsx file.');
    if (mode === 'file' && file.size > data.maxFileMb * 1048576) return setErr(`The file is larger than ${data.maxFileMb} MB.`);
    setBusy(true);
    try {
      const body = mode === 'links' ? { kind: 'links', text: links } : { kind: 'file', name: file.name, data: await toBase64(file) };
      const { upload } = await api('/api/uploads', { method: 'POST', body: { ...body, campaign, web } });
      notify({ msg: `${upload.name}: ${fmtN(upload.total)} ${upload.total === 1 ? 'row' : 'rows'} added to the queue.` });
      setLinks(''); setFile(null); setOpen(upload.id); d.reload();
      const input = document.getElementById('up-file'); if (input) input.value = '';
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const cancel = async (u) => { try { await api(`/api/uploads/${u.id}/cancel`, { method: 'POST', body: {} }); notify({ msg: `${u.name} is cancelled.` }); d.reload(); } catch (x) { notify({ msg: x.message }); } };
  const doErase = async (u) => {
    setErase(null);
    try { const r = await api(`/api/uploads/${u.id}`, { method: 'DELETE' }); notify({ msg: `${fmtN(r.removed)} ${r.removed === 1 ? 'post' : 'posts'} erased from your data.` }); dispatchEvent(new Event('quota-changed')); d.reload(); }
    catch (x) { notify({ msg: x.message }); }
  };
  const tab = (k, l) => html`<button type="button" role="tab" aria-selected=${mode === k} onClick=${() => { setMode(k); setErr(null); }} style=${`height: 34px; padding: 0 16px; border-radius: 999px; border: 0; background: ${mode === k ? 'var(--pill-bg)' : 'transparent'}; color: ${mode === k ? 'var(--pill-text)' : 'var(--muted)'}; font-size: 13px; font-weight: 600`}>${l}</button>`;
  const paid = data.channels.filter((c) => c.costUsd);
  const missing = data.channels.filter((c) => !c.ready);

  return html`
  <section id="upload" class="glass" aria-labelledby="up-h" style=${SECTION}>
    <div><h2 id="up-h" style=${H2}>Upload content</h2><p style=${SUB}>Add posts by hand: paste links to posts and articles, or upload a CSV or Excel (.xlsx) file. Each link is read from its platform; a file row that has its own text is added as written. Up to ${data.maxRows} links or rows per upload. Uploads wait in a queue and run one after another.</p></div>
    <div>
      <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Channels in this workspace (only these can be uploaded)</div>
      <ul aria-label="Channels in this workspace" style="list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px">
        ${data.channels.map((c) => html`<li title=${!c.ready ? `Reading these links needs ${c.needs}` : c.costUsd ? `About ${fmtCredits(c.costUsd)} per link, from the live lookup allowance` : 'Free to read'} style=${`padding: 4px 10px; border-radius: 999px; background: var(--chip); font-size: 12px; font-weight: 600; color: ${c.ready ? 'var(--text)' : 'var(--label)'}`}>${c.name}${!c.ready ? ' · needs a key' : ''}</li>`)}
      </ul>
      <p style="margin: 6px 0 0; font-size: 12px; line-height: 1.5; color: var(--label)">
        ${paid.length ? `${paid.map((c) => c.name).join(', ')} links cost about ${paid.map((c) => `${fmtCredits(c.costUsd)} (${c.name})`).join(', ')} each, from the live lookup allowance; the others are free. ` : ''}${missing.length ? `${missing.map((c) => c.name).join(', ')} links need a key that is not set; rows with their own text still work. ` : ''}Printed media, TV and radio come from a file, with the text written in the row.
      </p>
    </div>
    <form onSubmit=${submit} style="display: flex; flex-direction: column; gap: 12px">
      <div role="tablist" aria-label="How to add posts" style="display: inline-flex; align-self: flex-start; gap: 4px; padding: 4px; border-radius: 999px; background: var(--chip)">${tab('links', 'Paste links')}${tab('file', 'Upload a file')}</div>
      ${mode === 'links' ? html`<label style="display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600">Links, one per line
          <textarea value=${links} onInput=${(e) => setLinks(e.currentTarget.value)} rows="7" placeholder=${'https://www.instagram.com/p/…\nhttps://www.tiktok.com/@account/video/…\nhttps://www.news-site.com/article…'} style="padding: 10px 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; font-weight: 400; resize: vertical"></textarea>
          <span aria-live="polite" style=${`font-size: 12px; font-weight: 500; color: ${n > data.maxRows ? 'var(--neg-text)' : 'var(--label)'}`}>${fmtN(n)} of ${data.maxRows} links</span>
        </label>`
      : html`<div style="display: flex; flex-direction: column; gap: 8px">
          <label style="display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600">File (.csv or .xlsx, up to ${data.maxFileMb} MB)
            <input id="up-file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange=${(e) => setFile(e.currentTarget.files[0] || null)} style="font-size: 13px; font-weight: 400" />
          </label>
          <p style="margin: 0; font-size: 12px; line-height: 1.55; color: var(--muted)">The first row names the columns. <b>url</b>: a link to read. Or write the post out: <b>text</b> (required then), <b>title</b>, <b>author</b>, <b>date</b> (2026-12-18 09:30), <b>channel</b> (for example Printed Media), <b>sentiment</b> (positive, neutral or negative). A file of bare links with no header works too. <a href="/api/uploads/template.csv" download style="color: var(--accent-text); font-weight: 600">Download the template</a></p>
        </div>`}
      <div style="display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: end">
        <label style="display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600">Campaign
          <select value=${campaign ?? ''} onChange=${(e) => setCamp(Number(e.currentTarget.value))} style=${`${INPUT}; min-width: 200px`}>${campaigns.map((c) => html`<option value=${c.id}>${c.name}${c.role === 'own' ? ' (your brand)' : c.role === 'competitor' ? ' (competitor)' : ''}</option>`)}</select>
        </label>
        ${webs.length ? html`<label style="display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600">News and other web links count as
          <select value=${web} onChange=${(e) => setWeb(Number(e.currentTarget.value))} style=${`${INPUT}; min-width: 170px`}>${webs.map((c) => html`<option value=${c.id}>${c.name}</option>`)}</select>
        </label>` : null}
        <button class="btn" disabled=${busy} style="height: 38px; background: var(--cta); color: var(--on-cta); border: 0; font-weight: 700">${busy ? 'Adding…' : 'Add to the queue'}</button>
      </div>
      ${err ? html`<p role="alert" style="margin: 0; font-size: 13px; color: var(--neg-text)">${err}</p>` : null}
    </form>
  </section>

  <section class="glass" aria-labelledby="uq-h" style=${SECTION}>
    <div><h2 id="uq-h" style=${H2}>Upload queue</h2><p style=${SUB}>The latest ${data.uploads.length ? fmtN(data.uploads.length) : ''} uploads, newest first. Open one to see each row; erase an upload to take the posts it added out of your data again.</p></div>
    ${!data.uploads.length ? html`<p style="margin: 0; font-size: 13px; color: var(--muted)">Nothing uploaded yet.</p>` : html`<ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px">
      ${data.uploads.map((u) => { const [label, color] = STATUS[u.status] || STATUS.done; const c = u.counts, doneRows = u.total - c.waiting, pct = u.total ? Math.round((doneRows / u.total) * 100) : 0; const live = u.status === 'queued' || u.status === 'running';
        return html`<li style="border: 1px solid var(--border); border-radius: 16px; padding: 12px 14px; background: var(--surface2); display: flex; flex-direction: column; gap: 8px">
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px">
            <b style="font-size: 14px">${u.name}</b>
            <span style=${`font-size: 12px; font-weight: 700; color: ${color}`}>${u.erasedAt ? 'Erased' : label}${u.status === 'running' ? ` · ${fmtN(doneRows)} of ${fmtN(u.total)}` : ''}</span>
            <span style="font-size: 12px; color: var(--label)">${when(u.createdAt)}${u.by ? ` · by ${u.by}` : ''} · ${campaigns.find((x) => x.id === u.campaignIds[0])?.name || 'Campaign'}</span>
            <span style="margin-left: auto; display: inline-flex; gap: 6px">
              <button type="button" class="btn btn-sm" aria-expanded=${open === u.id} onClick=${() => setOpen(open === u.id ? null : u.id)}>${open === u.id ? 'Hide rows' : 'Show rows'}</button>
              ${live ? html`<button type="button" class="btn btn-sm" onClick=${() => cancel(u)}>Cancel</button>` : null}
              ${!live && !u.erasedAt && c.added ? html`<button type="button" class="btn btn-sm" onClick=${() => setErase(u)} style="color: var(--neg-text)">Erase ${fmtN(c.added)} ${c.added === 1 ? 'post' : 'posts'}</button>` : null}
            </span>
          </div>
          ${live ? html`<div role="progressbar" aria-label=${`${u.name} progress`} aria-valuenow=${pct} aria-valuemin="0" aria-valuemax="100" style="height: 6px; border-radius: 999px; background: var(--track); overflow: hidden"><span style=${`display: block; height: 100%; width: ${pct}%; background: var(--cta); transition: width .3s`}></span></div>` : null}
          <div style="display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--muted)">
            <span><b style="color: var(--pos-text)">${fmtN(c.added)}</b> added</span>
            ${c.erased ? html`<span><b>${fmtN(c.erased)}</b> erased</span>` : null}
            <span><b>${fmtN(c.held)}</b> already in your data</span>
            ${c.duplicate ? html`<span><b>${fmtN(c.duplicate)}</b> repeated</span>` : null}
            <span><b style=${c.error ? 'color: var(--neg-text)' : ''}>${fmtN(c.error)}</b> not added</span>
            ${c.waiting ? html`<span><b>${fmtN(c.waiting)}</b> waiting</span>` : null}
          </div>
          ${u.note ? html`<p style="margin: 0; font-size: 12px; color: var(--neg-text)">${u.note}</p>` : null}
          ${open === u.id ? html`<${UploadRows} id=${u.id} rev=${`${doneRows}|${u.status}|${u.erasedAt}`} />` : null}
        </li>`; })}
    </ul>`}
  </section>
  ${erase ? html`<${ConfirmDialog} title=${`Erase ${fmtN(erase.counts.added)} uploaded ${erase.counts.added === 1 ? 'post' : 'posts'}?`} text=${`The posts "${erase.name}" added leave your data for good, with their figures, comments and AI tags. Posts that were already in your data are not touched.`} yes="Erase" danger=${true} onYes=${() => doErase(erase)} onClose=${() => setErase(null)} />` : null}`;
}

function UploadRows({ id, rev }) {
  const d = useData(`/api/uploads/${encodeURIComponent(id)}?r=${encodeURIComponent(rev)}`);
  const [only, setOnly] = useState(false);
  if (!d.data) return d.error ? html`<p role="alert" style="margin: 0; font-size: 12px; color: var(--neg-text)">${d.error.message}</p>` : html`<${Loading} label="Loading the rows" />`;
  const rows = d.data.upload.rows.filter((r) => !only || r.status === 'error');
  return html`<div style="display: flex; flex-direction: column; gap: 6px">
    <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted)"><input type="checkbox" checked=${only} onChange=${() => setOnly(!only)} />Only rows not added</label>
    <div style="overflow-x: auto; max-height: 420px; overflow-y: auto"><table class="rtable" style="width: 100%; min-width: 560px; border-collapse: collapse; font-size: 12px">
      <thead><tr style="color: var(--label); text-align: left"><th scope="col" style="padding: 6px 8px; font-weight: 600; width: 40px">Row</th><th scope="col" style="padding: 6px 8px; font-weight: 600">Link or post</th><th scope="col" style="padding: 6px 8px; font-weight: 600; width: 34%">Result</th></tr></thead>
      <tbody>${rows.map((r) => { const [label, color] = ROW[r.status] || ROW.waiting; return html`<tr style="border-top: 1px solid var(--border); vertical-align: top">
        <td style="padding: 6px 8px; color: var(--label); font-variant-numeric: tabular-nums">${r.n}</td>
        <td style="padding: 6px 8px; overflow-wrap: anywhere">${safeUrl(r.url) ? html`<a href=${safeUrl(r.url)} target="_blank" rel="noopener noreferrer" style="color: var(--info-text)">${r.label}</a>` : r.label || '–'}</td>
        <td style="padding: 6px 8px"><b style=${`color: ${color}`}>${label}</b>${r.message ? html`<span style="color: var(--muted)">: ${r.message}</span>` : null}</td>
      </tr>`; })}</tbody>
    </table></div>
  </div>`;
}
