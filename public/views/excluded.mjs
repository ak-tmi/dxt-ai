// Excluded accounts, ported from the canvas board (ExcludedAccounts.dc.html), on live data.
import { html, useApp, useData, api, useState, CHANNELS, CHANNEL_COLOR, initials } from '../lib.mjs';
import { Loading, ErrorBox, Avatar, PostTime, LangTag } from '../components.mjs';
import { SubNav, useSideCounts } from './mydata.mjs';
import { SOCIAL } from './postactions.mjs';

const EX_CHANNELS = [2, 1, 6, 11, 7, 3];
const word = (channelId) => (SOCIAL.includes(Number(channelId)) ? 'account' : 'publisher');
const PH = { 2: 'Page or profile name as it appears in DXT360', 1: 'Account name as it appears in DXT360', 6: 'Account name', 11: 'Account name', 7: 'Channel name', 3: 'Outlet name, for example KUMPARAN' };
const INPUT = 'height: 40px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: 13px; outline: 0';

export function Excluded() {
  const { t, tz, notify, campaigns } = useApp();
  const { loading, data, error, reload } = useData('/api/excluded');
  const side = useSideCounts();
  const [chan, setChan] = useState('all');
  const [q, setQ] = useState('');
  const [add, setAdd] = useState(null);
  const list = data?.excluded || [];
  const shown = list.filter((x) => (chan === 'all' || x.channelId === chan) && (!q || x.author.toLowerCase().includes(q.toLowerCase())));
  const fmt = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  const campName = (id) => campaigns.find((c) => c.id === id)?.name || id;

  const include = async (x) => {
    await api(`/api/excluded/${encodeURIComponent(x.key)}`, { method: 'DELETE' });
    notify({ msg: `${x.author} will be collected again.`, undo: async () => { await api('/api/excluded', { method: 'POST', body: { channelId: x.channelId, author: x.author, handle: x.handle, reason: x.reason } }); reload(); side.reloadCounts(); } });
    reload(); side.reloadCounts();
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!add.author.trim()) return;
    try {
      await api('/api/excluded', { method: 'POST', body: { channelId: add.channelId, author: add.author.trim(), reason: add.reason } });
      notify({ msg: `${add.author.trim()} is excluded.` });
      setAdd(null); reload(); side.reloadCounts();
    } catch (err) { notify({ msg: err.message }); }
  };
  const chans = [['all', 'All channels', list.length], ...EX_CHANNELS.map((id) => [id, CHANNELS[id], list.filter((x) => x.channelId === id).length])];

  return html`
  <div style="min-width: 0">
    <h1 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">${t.rawData}</h1>
  </div>
  <${SubNav} current="/my-data/excluded" counts=${{ excluded: side.excluded, deleted: side.deleted }} />
  <section class="glass" aria-labelledby="exa-h" style="border-radius: 22px; padding: 20px; box-sizing: border-box; display: flex; flex-direction: column; gap: 16px">
    <div style="display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px">
      <div style="min-width: 0">
        <h2 id="exa-h" style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 22px; letter-spacing: -0.02em">${t.exAcc}</h2>
        <p style="margin: 4px 0 0; font-size: 13px; color: var(--muted)">${t.exSub}</p>
      </div>
      <button type="button" onClick=${() => setAdd(add ? null : { channelId: 2, author: '', reason: '' })} aria-expanded=${!!add} style="height: 40px; padding: 0 16px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 13px; font-weight: 700; display: inline-flex; align-items: center; gap: 8px"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 8h5"/></svg>Exclude an account</button>
    </div>

    ${add ? html`<form onSubmit=${submit} style="border-radius: 18px; border: 1px solid var(--accent-text); background: var(--surface2); padding: 16px; display: flex; flex-direction: column; gap: 14px">
      <div>
        <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Channel</div>
        <div role="radiogroup" aria-label="Channel" style="display: flex; flex-wrap: wrap; gap: 6px">
          ${EX_CHANNELS.map((id) => { const on = add.channelId === id; return html`<button type="button" role="radio" aria-checked=${on} onClick=${() => setAdd({ ...add, channelId: id })} style=${`height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid ${on ? 'var(--accent-text)' : 'var(--border)'}; background: ${on ? 'var(--cta-soft)' : 'transparent'}; color: ${on ? 'var(--accent-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`}>${CHANNELS[id]}</button>`; })}
        </div>
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px">
        <label style="display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--muted)">${word(add.channelId) === 'publisher' ? 'Publisher' : 'Account'}
          <input type="text" required maxlength="200" value=${add.author} onInput=${(e) => setAdd({ ...add, author: e.currentTarget.value })} placeholder=${PH[add.channelId]} style=${INPUT} /></label>
        <label style="display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--muted)">Reason (optional)
          <input type="text" maxlength="300" value=${add.reason} onInput=${(e) => setAdd({ ...add, reason: e.currentTarget.value })} placeholder="For example: spam, property ads, off-topic" style=${INPUT} /></label>
      </div>
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
        <p style="margin: 0; flex: 1 1 280px; font-size: 12px; color: var(--label)">Matched by ${word(add.channelId)} name and channel, ignoring capitals. All its posts, including ones already collected, stop showing in this app. DXT360 itself is not changed. You can include it again at any time.</p>
        <button type="button" onClick=${() => setAdd(null)} style="height: 38px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 13px; font-weight: 600">Cancel</button>
        <button style="height: 38px; padding: 0 16px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 13px; font-weight: 700">Exclude ${word(add.channelId)}</button>
      </div>
    </form>` : null}

    <div role="tablist" aria-label="Channel" style="display: flex; flex-wrap: wrap; gap: 6px">
      ${chans.map(([k, label, n]) => { const on = chan === k; return html`<button type="button" role="tab" aria-selected=${on} onClick=${() => setChan(k)} style=${`height: 34px; padding: 0 8px 0 14px; border-radius: 999px; border: 1px solid ${on ? 'var(--pill-bg)' : 'var(--border)'}; background: ${on ? 'var(--pill-bg)' : 'transparent'}; color: ${on ? 'var(--pill-text)' : (n ? 'var(--text)' : 'var(--label)')}; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 8px`}><span>${label}</span><span style=${`min-width: 20px; height: 20px; padding: 0 6px; box-sizing: border-box; border-radius: 999px; background: ${on ? 'rgba(12,27,52,.16)' : 'var(--chip)'}; font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums`}>${n}</span></button>`; })}
    </div>

    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
      <label style="display: flex; align-items: center; gap: 8px; height: 40px; width: 300px; max-width: 100%; padding: 0 14px; box-sizing: border-box; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--muted)">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
        <span class="sr">Search by account or publisher</span>
        <input type="search" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} placeholder="Search by account or publisher" style="flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text); font: inherit; font-size: 13px" />
      </label>
      ${list.length ? html`<span style="margin-left: auto; font-size: 12px; color: var(--label)">Showing ${shown.length} ${shown.length === 1 ? (chan === 'all' ? 'source' : word(chan)) : (chan === 'all' ? 'sources' : `${word(chan)}s`)}${chan === 'all' ? '' : ` on ${CHANNELS[chan]}`} of ${list.length} excluded</span>` : null}
    </div>

    ${error ? html`<${ErrorBox} error=${error} onRetry=${reload} />` : loading && !data ? html`<${Loading} />` : shown.length ? html`
      <div style="overflow-x: auto; border-radius: 16px; border: 1px solid var(--border)">
        <table class="rtable" style="width: 100%; min-width: 900px; border-collapse: collapse; font-size: 13px">
          <thead><tr style="background: var(--surface2); text-align: left; color: var(--label); font-size: 12px">
            <th scope="col" style="padding: 10px 14px; font-weight: 600">Account or publisher</th><th scope="col" style="padding: 10px 14px; font-weight: 600">Why it was excluded</th>
            <th scope="col" style="padding: 10px 14px; font-weight: 600; white-space: nowrap">Excluded by</th><th scope="col" style="padding: 10px 14px; font-weight: 600; white-space: nowrap">Date excluded</th>
            <th scope="col" style="padding: 10px 14px"><span class="sr">Actions</span></th></tr></thead>
          <tbody>${shown.map((x) => html`<tr style="border-top: 1px solid var(--border); vertical-align: top">
            <td style="padding: 14px; width: 260px"><div style="display: flex; align-items: center; gap: 10px">
              <${Avatar} name=${x.author} channelId=${x.channelId} src=${x.flaggedMention?.avatar} size=${36} />
              <div style="min-width: 0"><div style="font-weight: 700; color: var(--text)">${x.author}</div><div style="font-size: 12px; color: var(--label)">${CHANNELS[x.channelId]}${x.handle ? ` · ${x.handle}` : ''}</div></div></div></td>
            <td style="padding: 14px"><div style="color: var(--text); font-weight: 500">${x.reason || html`<span style="color: var(--label)">No reason given</span>`}</div>
              ${x.flaggedMention ? html`<div style="margin-top: 6px; padding: 8px 10px; border-radius: 10px; background: var(--chip); font-size: 12px; color: var(--muted); line-height: 1.45"><span style="color: var(--label)">Flagged post · <${PostTime} at=${x.flaggedMention.publishedAt} tz=${tz} />${x.flaggedMention.campaignIds?.length ? ` · ${campName(x.flaggedMention.campaignIds[0])}` : ''} <${LangTag} m=${x.flaggedMention} /></span><br /><span>${x.flaggedMention.title}</span></div>` : null}</td>
            <td style="padding: 14px; white-space: nowrap; color: var(--muted)">You</td>
            <td style="padding: 14px; white-space: nowrap; color: var(--muted); font-variant-numeric: tabular-nums">${fmt(new Date(x.createdAt).toISOString())}</td>
            <td style="padding: 14px; text-align: right; white-space: nowrap"><button type="button" onClick=${() => include(x)} style="height: 34px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--accent-text); font-size: 12px; font-weight: 700">${t.includeAgain}</button></td></tr>`)}</tbody>
        </table>
      </div>` : html`
      <div style="padding: 48px 16px; border-radius: 16px; border: 1px dashed var(--border); display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center">
        <span aria-hidden="true" style="width: 56px; height: 56px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 8h5"/></svg></span>
        <div style="font-family: var(--font-d); font-weight: 700; font-size: 17px">${list.length ? (q ? 'Nothing matches' : `No excluded ${CHANNELS[chan]} ${word(chan)}s`) : 'No excluded accounts'}</div>
        <p style="margin: 0; max-width: 420px; font-size: 13px; color: var(--muted)">${list.length ? 'Pick another channel or clear the search.' : 'Every account and publisher is being collected. Exclude one from a mention’s ⋮ menu in My Data, or with Exclude an account above.'}</p>
        <a href="/my-data" style="margin-top: 4px; height: 36px; padding: 0 14px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 13px; font-weight: 600; display: inline-flex; align-items: center">Open My Data</a>
      </div>`}
  </section>`;
}
