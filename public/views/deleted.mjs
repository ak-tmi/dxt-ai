// Noise: posts marked as noise in My Data, kept 30 days so they can be restored. Ported from the canvas board (DeletedPosts.dc.html), on live data.
import { html, useApp, useData, api, useState, CHANNELS, CHANNEL_ORDER, CHANNEL_COLOR, SENT_TONE, initials, safeUrl } from '../lib.mjs';
import { Loading, ErrorBox, Avatar, CampTag, PostTime, LangTag } from '../components.mjs';
import { SubNav, useSideCounts } from './mydata.mjs';
import { ConfirmDialog } from './postactions.mjs';

const RESTORE_ICON = html`<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`;
const CHECK = (op) => html`<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" style=${`opacity: ${op}`}><path d="m5 12 5 5 9-10"/></svg>`;
const cb = (on) => ({ bd: on ? 'var(--cta)' : 'var(--label)', bg: on ? 'var(--cta)' : 'transparent', op: on ? 1 : 0 });

export function Deleted() {
  const { t, tz, notify, campaigns } = useApp();
  const { loading, data, error, reload } = useData('/api/deleted');
  const side = useSideCounts();
  const [chan, setChan] = useState('all');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState([]);
  const [confirm, setConfirm] = useState(false), [ask, setAsk] = useState(null);
  const list = data?.deleted || [];
  const days = data?.retentionDays || 30;
  const shown = list.filter((x) => (chan === 'all' || x.channelId === chan) && (!q || `${x.mention.title || ''} ${x.mention.text} ${x.author}`.toLowerCase().includes(q.toLowerCase())));
  const selShown = sel.filter((id) => shown.some((x) => x.id === id));
  const allSel = shown.length > 0 && shown.every((x) => sel.includes(x.id));
  const n = selShown.length;
  const fmt = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  const fmtD = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms));
  const campName = (id) => campaigns.find((c) => c.id === id)?.name || id;
  const after = () => { setSel([]); setConfirm(false); reload(); side.reloadCounts(); };
  const restore = async (ids) => { await api('/api/deleted/restore', { method: 'POST', body: { ids } }); notify({ msg: `${ids.length} ${ids.length === 1 ? 'post' : 'posts'} restored to My Data.` }); after(); };
  const purge = async () => { await api('/api/deleted/purge', { method: 'POST', body: { ids: selShown } }); notify({ msg: `${n} ${n === 1 ? 'post' : 'posts'} permanently deleted.` }); after(); };
  const chans = [['all', 'All channels', list.length], ...CHANNEL_ORDER.map((id) => [id, CHANNELS[id], list.filter((x) => x.channelId === id).length])];
  const ac = cb(allSel);
  const now = Date.now();

  return html`
  ${ask ? html`<${ConfirmDialog} title=${`Restore ${ask.length} ${ask.length === 1 ? 'post' : 'posts'}?`} text=${`Are you sure you want to restore ${ask.length === 1 ? 'this post' : 'these posts'} to My Data?`} yes=${t.restore} onYes=${() => restore(ask)} onClose=${() => setAsk(null)} />` : null}
  <div style="min-width: 0">
    <h1 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">${t.rawData}</h1>
  </div>
  <${SubNav} current="/my-data/deleted" counts=${{ excluded: side.excluded, deleted: side.deleted }} />
  <section class="glass" aria-labelledby="del-h" style="border-radius: 22px; padding: 20px; box-sizing: border-box; display: flex; flex-direction: column; gap: 16px">
    <div style="display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px">
      <div style="min-width: 0">
        <h2 id="del-h" style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 22px; letter-spacing: -0.02em">${t.delPosts}</h2>
        <p style="margin: 4px 0 0; font-size: 13px; color: var(--muted)">${t.delSub}</p>
      </div>
      <span style="height: 32px; padding: 0 12px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>Kept for ${days} days</span></span>
    </div>

    <div role="tablist" aria-label="Channel" style="display: flex; flex-wrap: wrap; gap: 6px">
      ${chans.map(([k, label, c]) => { const on = chan === k; return html`<button type="button" role="tab" aria-selected=${on} onClick=${() => { setChan(k); setSel([]); setConfirm(false); }} style=${`height: 34px; padding: 0 8px 0 14px; border-radius: 999px; border: 1px solid ${on ? 'var(--pill-bg)' : 'var(--border)'}; background: ${on ? 'var(--pill-bg)' : 'transparent'}; color: ${on ? 'var(--pill-text)' : (c ? 'var(--text)' : 'var(--label)')}; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 8px`}><span>${label}</span><span style=${`min-width: 20px; height: 20px; padding: 0 6px; box-sizing: border-box; border-radius: 999px; background: ${on ? 'rgba(12,27,52,.16)' : 'var(--chip)'}; font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums`}>${c}</span></button>`; })}
    </div>

    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px; min-height: 40px">
      <button type="button" role="checkbox" aria-checked=${allSel} onClick=${() => { setSel(allSel ? [] : shown.map((x) => x.id)); setConfirm(false); }} style="height: 36px; padding: 0 12px 0 8px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--muted); font-size: 13px; display: inline-flex; align-items: center; gap: 8px"><span aria-hidden="true" style=${`width: 18px; height: 18px; border-radius: 5px; border: 1.5px solid ${ac.bd}; background: ${ac.bg}; color: var(--on-cta); display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box`}>${CHECK(ac.op)}</span>Select all</button>
      <label style="display: flex; align-items: center; gap: 8px; height: 40px; width: 300px; max-width: 100%; padding: 0 14px; box-sizing: border-box; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--muted)">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
        <span class="sr">Search by keywords</span>
        <input type="search" value=${q} onInput=${(e) => setQ(e.currentTarget.value)} placeholder="Search by keywords" style="flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text); font: inherit; font-size: 13px" />
      </label>
      ${n ? html`<div style="margin-left: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 8px">
        <span style="font-size: 13px; font-weight: 600; color: var(--text)">${n} ${n === 1 ? 'post' : 'posts'} selected</span>
        <button type="button" onClick=${() => setAsk(selShown)} style="height: 36px; padding: 0 14px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 13px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px">${RESTORE_ICON}${t.restore}</button>
        <button type="button" onClick=${() => setConfirm(true)} style="height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--neg-text); background: transparent; color: var(--neg-text); font-size: 13px; font-weight: 700">Delete permanently</button>
      </div>` : list.length ? html`<span style="margin-left: auto; font-size: 12px; color: var(--label)">Showing ${shown.length} ${shown.length === 1 ? 'post' : 'posts'}${chan === 'all' ? '' : ` on ${CHANNELS[chan]}`} of ${list.length} marked as noise</span>` : null}
    </div>

    ${confirm && n ? html`<div role="alertdialog" aria-label="Confirm permanent delete" style="padding: 14px 16px; border-radius: 16px; background: var(--neg-soft); border: 1px solid var(--neg-text); display: flex; flex-wrap: wrap; align-items: center; gap: 12px">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex: none; color: var(--neg-text)"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
      <div style="flex: 1 1 320px; min-width: 0">
        <div style="font-weight: 700; color: var(--text)">Delete ${n} ${n === 1 ? 'post' : 'posts'} permanently?</div>
        <div style="font-size: 12px; color: var(--muted)">The saved copy is removed now and cannot be restored. The post stays hidden from this app until the ${days}-day window ends.</div>
      </div>
      <button type="button" onClick=${() => setConfirm(false)} style="height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 13px; font-weight: 600">Cancel</button>
      <button type="button" onClick=${purge} style="height: 36px; padding: 0 14px; border-radius: 999px; border: 0; background: var(--neg); color: #FFFFFF; font-size: 13px; font-weight: 700">Delete permanently</button>
    </div>` : null}

    ${error ? html`<${ErrorBox} error=${error} onRetry=${reload} />` : loading && !data ? html`<${Loading} />` : shown.length ? html`
      <div style="overflow-x: auto; border-radius: 16px; border: 1px solid var(--border)">
        <table class="rtable" style="width: 100%; min-width: 1080px; border-collapse: collapse; font-size: 13px">
          <thead><tr style="background: var(--surface2); text-align: left; color: var(--label); font-size: 12px">
            <th scope="col" style="padding: 10px 6px 10px 14px; width: 28px"><span class="sr">Select</span></th>
            <th scope="col" style="padding: 10px 14px; font-weight: 600">Mention</th><th scope="col" style="padding: 10px 14px; font-weight: 600; white-space: nowrap">Author and source</th>
            <th scope="col" style="padding: 10px 14px; font-weight: 600; white-space: nowrap">Marked by</th><th scope="col" style="padding: 10px 14px; font-weight: 600; white-space: nowrap">Marked on</th>
            <th scope="col" style="padding: 10px 14px; font-weight: 600; white-space: nowrap">Gone for good</th><th scope="col" style="padding: 10px 14px"><span class="sr">Actions</span></th></tr></thead>
          <tbody>${shown.map((x) => {
            const m = x.mention; const on = sel.includes(x.id); const c = cb(on);
            const left = Math.max(0, Math.ceil((x.purgeAt - now) / 864e5)); const leftC = left <= 7 ? 'var(--warn-text)' : 'var(--accent-text)';
            const tone = SENT_TONE[m.sentiment] || SENT_TONE.null;
            const camps = campaigns.filter((c) => (m.campaignIds || []).includes(c.id));
            return html`<tr style=${`border-top: 1px solid var(--border); vertical-align: top; background: ${on ? 'var(--cta-soft)' : 'transparent'}`}>
              <td style="padding: 16px 6px 14px 14px"><button type="button" role="checkbox" aria-checked=${on} aria-label=${`Select post by ${x.author}`} onClick=${() => { setSel(on ? sel.filter((s) => s !== x.id) : [...sel, x.id]); setConfirm(false); }} style=${`width: 22px; height: 22px; padding: 0; border-radius: 6px; border: 1.5px solid ${c.bd}; background: ${c.bg}; color: var(--on-cta); display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box`}>${CHECK(c.op)}</button></td>
              <td class="cell-wide" style="padding: 14px; min-width: 360px">
                <div style="font-size: 12px; color: var(--label); font-variant-numeric: tabular-nums">Posted <${PostTime} at=${m.publishedAt} tz=${tz} /> <${LangTag} m=${m} /></div>
                ${m.title ? html`<div style="margin-top: 4px; font-weight: 700; color: var(--text)">${m.title}</div>` : null}
                <p style="margin: 4px 0 0; color: var(--text); line-height: 1.55; white-space: pre-wrap; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden">${m.text}</p>
                ${safeUrl(m.url) ? html`<a href=${safeUrl(m.url)} target="_blank" rel="noopener noreferrer" style="display: block; margin-top: 6px; font-size: 12px; color: var(--info-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 420px">${m.url}</a>` : null}
                <div style="margin-top: 8px; display: flex; flex-wrap: wrap; gap: 6px">
                  ${camps.slice(0, 2).map((cp) => html`<${CampTag} c=${cp} />`)}${camps.length > 2 ? html`<span style="padding: 3px 8px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 600">+${camps.length - 2}</span>` : null}
                  <span style=${`padding: 3px 10px; border-radius: 999px; background: ${tone[0]}; color: ${tone[1]}; font-size: 11px; font-weight: 700`}>${m.sentiment ? t[m.sentiment] : '–'}</span>
                </div></td>
              <td style="padding: 14px; width: 210px"><div style="display: flex; align-items: center; gap: 10px">
                <${Avatar} name=${x.author} channelId=${x.channelId} src=${m.avatar} size=${32} />
                <div style="min-width: 0"><div style="font-weight: 700; color: var(--text)">${x.author}</div><div style="font-size: 12px; color: var(--label)">${CHANNELS[x.channelId]}${m.type ? ` · ${m.type}` : ''}</div></div></div></td>
              <td style="padding: 14px; width: 220px"><div style="color: var(--text); font-weight: 600; white-space: nowrap">${/^AI Noise: /.test(x.reason || '') ? 'AI Noise' : 'You'}</div>${x.reason ? html`<div style="margin-top: 4px; font-size: 12px; color: var(--muted); line-height: 1.45">${x.reason.replace(/^AI Noise: /, '')}</div>` : null}</td>
              <td style="padding: 14px; white-space: nowrap; color: var(--muted); font-variant-numeric: tabular-nums">${fmt(x.createdAt)}</td>
              <td style="padding: 14px; white-space: nowrap">
                <div style=${`font-weight: 700; color: ${leftC}; font-variant-numeric: tabular-nums`}>In ${left} ${left === 1 ? 'day' : 'days'}</div>
                <div style="margin-top: 2px; font-size: 12px; color: var(--label); font-variant-numeric: tabular-nums">On ${fmtD(x.purgeAt)}</div>
                <div aria-hidden="true" style="margin-top: 6px; width: 96px; height: 4px; border-radius: 999px; background: var(--track); overflow: hidden"><div style=${`width: ${Math.round((left / days) * 100)}%; height: 100%; background: ${leftC}`}></div></div></td>
              <td style="padding: 14px; text-align: right; white-space: nowrap"><button type="button" onClick=${() => restore([x.id])} style="height: 34px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--accent-text); font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px">${RESTORE_ICON}${t.restore}</button></td></tr>`;
          })}</tbody>
        </table>
      </div>` : html`
      <div style="padding: 48px 16px; border-radius: 16px; border: 1px dashed var(--border); display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center">
        <span aria-hidden="true" style="width: 56px; height: 56px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/></svg></span>
        <div style="font-family: var(--font-d); font-weight: 700; font-size: 17px">${list.length ? (q ? 'No posts match' : `No ${CHANNELS[chan]} posts marked as noise`) : 'No posts marked as noise'}</div>
        <p style="margin: 0; max-width: 420px; font-size: 13px; color: var(--muted)">${list.length ? 'Pick another channel or clear the search.' : `Posts you mark as noise in My Data wait here for ${days} days, so you can restore them.`}</p>
        <a href="/my-data" style="margin-top: 4px; height: 36px; padding: 0 14px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 13px; font-weight: 600; display: inline-flex; align-items: center">Back to My Data</a>
      </div>`}
  </section>`;
}
