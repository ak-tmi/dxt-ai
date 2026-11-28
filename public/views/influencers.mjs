// Key Influencers, ported from the canvas board (KeyInfluencers.dc.html), counted from the loaded mentions.
import { html, useApp, useData, qs, api, fmtN, fmtCompact, useState, useEffect, CHANNELS, CHANNEL_COLOR, initials, pref, safeUrl, SENT_TONE } from '../lib.mjs';
import { Loading, ErrorBox, Empty, DataNote, Avatar, CampTag } from '../components.mjs';
import { FilterBar, DashTabs } from '../header.mjs';

const LOCALE = { EN: 'en-GB', ID: 'id-ID', MY: 'ms-MY', TH: 'th-TH' };
const hm = (iso, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
const dm = (iso, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short' }).format(new Date(iso));
const H2 = 'margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em';
const SUB = 'margin: 3px 0 0; font-size: 13px; color: var(--muted)';
const CARD = 'border-radius: 20px; padding: 18px; min-width: 0';
const av = (a, size = 32) => html`<${Avatar} name=${a.author} channelId=${a.channelId} src=${a.avatar} size=${size} />`;
const sbar = (a, width) => {
  const sc = a.positive + a.neutral + a.negative;
  return html`<span role="img" aria-label=${`${a.positive} positive, ${a.neutral} neutral, ${a.negative} negative`} style=${`display: flex; gap: 2px; height: ${width > 80 ? 10 : 8}px; border-radius: 999px; overflow: hidden; width: ${width}px; background: var(--track)`}>
    ${sc ? html`${a.positive ? html`<span style=${`background: var(--pos); flex: ${a.positive} 0 0`}></span>` : null}${a.neutral ? html`<span style=${`background: var(--neu); flex: ${a.neutral} 0 0`}></span>` : null}${a.negative ? html`<span style=${`background: var(--neg); flex: ${a.negative} 0 0`}></span>` : null}` : null}</span>`;
};

// One post of an account, shown on its card: title and the start of the text, with when it was posted, its
// sentiment and engagement. It opens the post at its source. `label` says why this post was chosen.
function SamplePost({ id, label }) {
  const { tz, t } = useApp();
  const [m, setM] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setM(null); setFailed(false); let live = true; api(`/api/mentions/${encodeURIComponent(id)}`).then((r) => { if (live) setM(r.mention); }).catch(() => { if (live) setFailed(true); }); return () => { live = false; }; }, [id]);
  const box = 'display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: 14px; background: var(--surface2); border: 1px solid var(--border); min-width: 0; color: var(--text)';
  if (failed) return html`<div style=${`${box}; font-size: 12px; color: var(--muted)`}>The post could not be loaded.</div>`;
  if (!m) return html`<div style=${`${box}; min-height: 96px; font-size: 12px; color: var(--muted)`} role="status">Loading the post…</div>`;
  const tone = SENT_TONE[m.sentiment] || SENT_TONE.null;
  const when = m.publishedAt ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(m.publishedAt)) : '';
  const text = String(m.text || '').replace(/\s+/g, ' ').trim(), title = String(m.title || '').trim();
  // A title that only repeats the start of the text is shown once.
  const body = title && text.toLowerCase().replace(/^["“' ]+/, '').startsWith(title.toLowerCase().slice(0, 40)) ? '' : text;
  const url = safeUrl(m.url);
  const inner = html`
    <span style="font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--label)">${label}</span>
    ${title ? html`<span style="font-size: 13px; font-weight: 700; line-height: 1.4; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere">${title}</span>` : null}
    ${body || !title ? html`<span style=${`font-size: 13px; line-height: 1.5; color: var(--muted); overflow: hidden; display: -webkit-box; -webkit-line-clamp: ${title ? 2 : 4}; -webkit-box-orient: vertical; overflow-wrap: anywhere`}>${body || text || 'No text in this post.'}</span>` : null}
    <span style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; font-size: 11px; color: var(--label); font-variant-numeric: tabular-nums">
      <span>${when}</span>
      ${m.sentiment ? html`<span style=${`padding: 1px 8px; border-radius: 999px; font-weight: 700; background: ${tone[0]}; color: ${tone[1]}`}>${t[m.sentiment] || m.sentiment}</span>` : null}
      ${m.metrics?.engagement ? html`<span>${fmtN(m.metrics.engagement)} engagements</span>` : null}
      ${m.metrics?.views ? html`<span>${fmtCompact(m.metrics.views)} views</span>` : null}
    </span>`;
  return url ? html`<a href=${url} target="_blank" rel="noopener noreferrer" title="Open this post at its source" style=${`${box}; text-decoration: none`}>${inner}</a>` : html`<div style=${box}>${inner}</div>`;
}

function ReadOut({ campaignIds, range, ready, total }) {
  const { lang, status, tz } = useApp();
  const [s, set] = useState({ loading: false, data: null, error: null });
  const aiOn = status?.openrouter?.configured;
  const run = (refresh = false) => {
    set({ loading: true, data: null, error: null });
    api('/api/ai/summary', { method: 'POST', body: { campaigns: campaignIds, range, lang, focus: 'influencers', refresh } })
      .then((data) => set({ loading: false, data, error: null })).catch((error) => set({ loading: false, data: null, error }));
  };
  useEffect(() => { if (aiOn && ready && total > 0) run(); }, [campaignIds.join(','), range, lang, ready, aiOn]);
  return html`<section class="glass" style="border-radius: 22px; padding: 20px; background: var(--hero); display: flex; flex-direction: column; gap: 10px">
    <div style="display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted)">
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent-text)"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/></svg>
      AI read-out · who is shaping the conversation${s.data?.savedAt ? ` · ${s.data.saved ? 'saved' : 'written'} ${new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(s.data.savedAt))}${s.data.basis ? ` from ${fmtN(s.data.basis.total)} mentions` : ''}` : ''}
      ${s.data ? html`<button type="button" class="link-btn" style="margin-left: auto" onClick=${() => run(true)}>Regenerate</button>` : null}
    </div>
    ${!aiOn ? html`<p style="margin: 0; font-size: 15px; color: var(--muted)">Add an AI key with <code>npm run setup</code> for an AI read-out.</p>`
      : !ready ? html`<p style="margin: 0; font-size: 15px; color: var(--muted)">Written once the mentions for this period have loaded.</p>`
      : s.loading ? html`<${Loading} label="Reading the authors…" />`
      : s.error ? html`<${ErrorBox} error=${s.error} onRetry=${() => run()} />`
      : s.data ? html`${s.data.headline ? html`<h2 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 22px; letter-spacing: -0.025em; line-height: 1.3">${s.data.headline}</h2>` : null}
          <p style="margin: 0; font-size: 15px; line-height: 1.65">${s.data.text}</p>` : null}
  </section>`;
}

export function Influencers() {
  const { t, tz, lang, campaignIds, range, status, campaigns, openAgent, notify } = useApp();
  // The page is split in three: personal accounts (people and creators), media accounts (news outlets and
  // publishers) and official accounts (brands, companies and organisations). Every author is in exactly one.
  const [group, setGroupRaw] = useState(['personal', 'media', 'official'].includes(pref.get('infGroup', 'personal')) ? pref.get('infGroup', 'personal') : 'personal');
  const setGroup = (g) => { setGroupRaw(g); pref.set('infGroup', g); setCh('all'); };
  const ready = status?.dxt360?.configured;
  const { loading, data, error, reload } = useData(ready ? `/api/influencers?${qs({ campaigns: campaignIds, range })}` : null);
  const [ch, setCh] = useState('all');
  const [sort, setSort] = useState('reach');
  // While AI is still sorting accounts into the two groups, refresh so the lists settle.
  useEffect(() => { if (!data?.sorting?.running) return undefined; const id = setTimeout(reload, 4000); return () => clearTimeout(id); }, [data]);
  const date = new Intl.DateTimeFormat(LOCALE[lang], { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  const tzName = tz === 'Asia/Jakarta' ? 'WIB' : tz;
  const span = data?.earliest && data?.latest ? (range === 'today' ? `Today · ${hm(data.earliest, tz)}–${hm(data.latest, tz)} ${tzName}` : `${dm(data.earliest, tz)} – ${dm(data.latest, tz)}`) : null;
  const campName = (id) => campaigns.find((c) => c.id === id)?.name || id;
  const csv = `/api/export.csv?${qs({ campaigns: campaignIds, range, name: `Key influencers mentions ${range}` })}`;

  const head = html`
    <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
      <div style="min-width: 0">
        <div style="font-size: 13px; color: var(--muted)">${date}</div>
        <h1 style="margin: 2px 0 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">${t.keyInf}</h1>
      </div>
      <div style="display: flex; flex-wrap: wrap; gap: 10px">
        <a href=${csv} download style="height: 44px; padding: 0 20px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 600; display: inline-flex; align-items: center; gap: 8px">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>
          Export
        </a>
      </div>
    </div>
    <${DashTabs} current="/dashboards/key-influencers" />
    <${FilterBar} spanLabel=${span} />`;

  if (!ready) return html`${head}<${Empty} icon="key" title="Connect DXT360 first" body="Run npm run setup in the project folder." />`;
  if (loading && !data) return html`${head}<${Loading} />`;
  if (error) return html`${head}<${ErrorBox} error=${error} onRetry=${reload} />`;
  const G = data.groups;
  const inf = G ? G[group] : data.influencers;
  const n = G ? inf.mentions : data.total;
  const GROUPS = [['personal', 'Personal accounts', 'People and creators'], ['media', 'Media accounts', 'News outlets and publishers'], ['official', 'Official accounts', 'Brands, companies and organisations']];
  const TYPE = { personal: 'person', media: 'media', official: 'org' };
  const gName = Object.fromEntries(GROUPS.map(([k, label]) => [k, label])), gWord = { personal: 'personal', media: 'media', official: 'official' }[group];
  const move = async (a, type) => { try { await api('/api/account-type', { method: 'POST', body: { channelId: a.channelId, author: a.author, type } }); notify({ msg: `${a.author} moved to ${gName[Object.keys(TYPE).find((k) => TYPE[k] === type)]}.` }); reload(); } catch (e) { notify({ msg: e.message }); } };
  const switcher = !G ? null : html`<div role="tablist" aria-label="Account group" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 14px">
    ${GROUPS.map(([k, label, about]) => { const on = group === k, g = G[k]; return html`<button type="button" role="tab" aria-selected=${on} onClick=${() => setGroup(k)} class="glass" style=${`text-align: left; border-radius: 20px; padding: 16px 18px; display: flex; align-items: center; gap: 14px; color: var(--text); cursor: pointer; border: 2px solid ${on ? 'var(--cta)' : 'transparent'}; background: ${on ? 'var(--cta-soft)' : ''}`}>
      <span style="flex: 1; min-width: 0"><span style="display: block; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em">${label}</span><span style="display: block; font-size: 12px; color: var(--muted)">${about}</span></span>
      <span style="flex: none; text-align: right; font-variant-numeric: tabular-nums"><span style="display: block; font-family: var(--font-d); font-weight: 700; font-size: 22px">${fmtN(g.totalAuthors)}</span><span style="display: block; font-size: 11px; color: var(--label)">authors · ${fmtN(g.mentions)} mentions</span></span>
    </button>`; })}
  </div>`;
  if (!data.total) return html`${head}<${DataNote} meta=${data.meta} onPoll=${reload} />${data.meta.complete ? html`<${Empty} title=${t.noData} body="Try a longer period." />` : null}`;

  // Influencers to act on: picked by simple, stated rules, one card per author.
  const used = new Set();
  const pick = (cands) => { const a = cands.find((x) => x && !used.has(`${x.channelId}:${x.author}`)); if (a) used.add(`${a.channelId}:${a.author}`); return a || null; };
  const byReach = [...inf.pool].sort((a, b) => b.reach - a.reach);
  const wide = pick(byReach), critic = pick(inf.criticsTop), active = pick([...inf.pool].sort((a, b) => b.mentions - a.mentions || b.reach - a.reach)), eng = pick(inf.social);
  const actions = [
    wide && { tag: 'Widest reach', tb: 'var(--cta-soft)', tc: 'var(--accent-text)', a: wide, why: `Reaches ${fmtCompact(wide.reach)} people and posted ${fmtN(wide.mentions)} ${wide.mentions === 1 ? 'time' : 'times'}; ${wide.negative ? `${wide.negative} negative` : 'no negative'} mentions.`, cta: 'Brief the agent' },
    critic && { tag: 'Biggest critic', tb: 'var(--neg-soft)', tc: 'var(--neg-text)', a: critic, why: `${fmtN(critic.negative)} negative of ${fmtN(critic.mentions)} mentions, with ${critic.reach ? `${fmtCompact(critic.reach)} reach` : 'no reach figure'}.`, cta: 'Draft a response' },
    active && { tag: 'Most active', tb: 'rgba(117,132,255,.18)', tc: 'var(--info-text)', a: active, why: `${fmtN(active.mentions)} mentions in this period: ${active.positive} positive, ${active.neutral} neutral, ${active.negative} negative.`, cta: 'See what they posted' },
    eng && { tag: 'Top social engager', tb: 'var(--pos-soft)', tc: 'var(--pos-text)', a: eng, why: `${fmtN(eng.engagement)} engagements across ${fmtN(eng.mentions)} ${eng.channel} ${eng.mentions === 1 ? 'post' : 'posts'}.`, cta: 'Ask about this account' },
  ].filter(Boolean);
  // The post on each card: the critic's most engaged negative post; for the others their most engaged post
  // (the newest when nothing was engaged with, as for news sources).
  const postFor = (x) => { const neg = x.tag === 'Biggest critic' && x.a.topNegPost; const p = neg || x.a.topPost; if (!p) return null;
    const many = x.a.mentions > 1; return { id: p.id, label: neg ? (p.engagement && x.a.negative > 1 ? 'Most engaged negative post' : x.a.negative > 1 ? 'Latest negative post' : 'Their negative post') : !many ? 'Their post in this period' : p.engagement ? 'Most engaged post' : 'Latest post' }; };
  const tierMax = Math.max(1, ...inf.tiers.map((x) => x.mentions));
  const tierColor = ['var(--cta)', 'color-mix(in srgb, var(--cta) 75%, transparent)', 'color-mix(in srgb, var(--cta) 55%, transparent)', 'color-mix(in srgb, var(--cta) 38%, transparent)', 'color-mix(in srgb, var(--cta) 24%, transparent)', 'var(--neu)'];
  const chans = ['all', ...[...new Set(inf.pool.map((a) => a.channelId))].sort((a, b) => a - b)];
  const key = { reach: (a) => a.reach, mentions: (a) => a.mentions, engagement: (a) => a.engagement }[sort];
  const board = inf.pool.filter((a) => ch === 'all' || a.channelId === ch).sort((a, b) => key(b) - key(a) || b.mentions - a.mentions).slice(0, 10);
  const pill = (on) => `height: 30px; padding: 0 12px; border-radius: 999px; border: 0; background: ${on ? 'var(--pill-bg)' : 'transparent'}; color: ${on ? 'var(--pill-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`;
  // Own brand first, then competitors, then topics (the campaign list is already in that order).
  const campChips = (raw, max = 2) => { const ids = campaigns.filter((c) => raw.includes(c.id)).map((c) => c.id); return html`<span style="display: inline-flex; flex-wrap: wrap; gap: 4px">${ids.slice(0, max).map((cp) => html`<${CampTag} c=${campaigns.find((c) => c.id === cp)} />`)}${ids.length > max ? html`<span style="padding: 1px 8px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 600">+${ids.length - max}</span>` : null}</span>`; };
  const tile = (label, value, sub, color) => html`<div class="glass" style=${CARD}>
    <div style="font-size: 13px; color: var(--muted)">${label}</div>
    <div style=${`font-family: var(--font-d); font-weight: 700; font-size: 32px; letter-spacing: -0.03em; line-height: 1.2; font-variant-numeric: tabular-nums; margin-top: 2px; ${color ? `color: ${color}` : ''}`}>${value}</div>
    <div style="font-size: 12px; color: var(--label); margin-top: 2px">${sub}</div></div>`;
  const listRow = (a, badge, tone) => html`<div style="display: flex; align-items: center; gap: 10px; padding: 8px 0; border-top: 1px solid var(--border)">
    <span style="flex: 1; min-width: 0; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap" title=${`${a.author} · ${a.channel}`}>${a.author}</span>
    <span style="flex: none; font-size: 12px; color: var(--label); font-variant-numeric: tabular-nums">${a.reach ? fmtCompact(a.reach) : '–'}</span>
    <span style=${`flex: none; min-width: 26px; padding: 1px 8px; box-sizing: border-box; border-radius: 999px; background: var(--${tone}-soft); color: var(--${tone}-text); font-size: 12px; font-weight: 700; text-align: center`}>${badge}</span></div>`;

  const sortNote = !G ? null : html`<p role="status" style="margin: 0; font-size: 12px; line-height: 1.5; color: var(--label)">
    News sites, print, TV, radio and blogs are media accounts. Social accounts are sorted into personal, media or official by their name, profile and followers${data.sorting.byAi ? `, ${fmtN(data.sorting.byAi)} of them checked by AI` : ''}${data.sorting.byUser ? `, ${fmtN(data.sorting.byUser)} moved by hand` : ''}.
    ${data.sorting.running ? html` <span class="spinner" style="display: inline-block; vertical-align: -2px; width: 11px; height: 11px; border-width: 1.5px"></span> AI is checking ${fmtN(data.sorting.sorting)} more; the lists may still shift.` : !data.sorting.aiOn ? ' AI checking is off or out of budget, so social accounts are sorted by name only.' : ''}
    Wrong group? Use the arrows on an account in the leaderboard to move it.</p>`;
  if (G && !n) return html`${head}
  <${DataNote} meta=${data.meta} onPoll=${reload} />
  ${switcher}
  <${Empty} title=${`No ${gWord} accounts in this period`} body="Try another group, a longer period or more campaigns." />
  ${sortNote}`;
  return html`${head}
  <${DataNote} meta=${data.meta} onPoll=${reload} />
  <${ReadOut} campaignIds=${campaignIds} range=${range} ready=${data.meta.complete} total=${data.total} />
  ${switcher}
  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); gap: 14px">
    ${tile(t.authors, fmtN(inf.totalAuthors), `behind ${fmtN(n)} mentions`)}
    ${tile('1M+ reach authors', fmtN(inf.million.authors), `${fmtN(inf.million.mentions)} mentions between them`, 'var(--accent-text)')}
    ${tile('Recurring voices', fmtN(inf.repeatAuthors), 'posted 2 or more times')}
    ${tile('Critical voices', fmtN(inf.critics), 'authors with a negative mention', 'var(--neg-text)')}
  </div>

  <section aria-labelledby="act-h" style="min-width: 0">
    <h2 id="act-h" style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em">${G ? `${gName[group]} to act on` : 'Influencers to act on'}</h2>
    <p style="margin: 4px 0 0; font-size: 13px; color: var(--muted)">Picked from this period by reach, sentiment, activity and engagement, each with its most important post</p>
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr)); gap: 14px; margin-top: 12px">
      ${actions.map((x) => html`<article class="glass" style="border-radius: 20px; padding: 18px; display: flex; flex-direction: column; gap: 8px">
        <span style=${`align-self: flex-start; padding: 2px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: ${x.tb}; color: ${x.tc}`}>${x.tag}</span>
        <div style="display: flex; align-items: center; gap: 10px">${av(x.a, 36)}
          <div style="min-width: 0"><div style="font-size: 15px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${x.a.author}</div>
            <div style="font-size: 12px; color: var(--label)">${x.a.channel} · ${x.a.reach ? `${fmtCompact(x.a.reach)} reach` : 'no reach figure'} · ${fmtN(x.a.mentions)} ${x.a.mentions === 1 ? 'post' : 'posts'}${x.tag === 'Biggest critic' ? `, ${fmtN(x.a.negative)} negative` : ''}</div></div>
        </div>
        ${postFor(x) ? html`<${SamplePost} id=${postFor(x).id} label=${postFor(x).label} />` : html`<p style="margin: 0; font-size: 13px; line-height: 1.5; color: var(--muted)">${x.why}</p>`}
        <button type="button" onClick=${() => openAgent(`${x.cta}: ${x.a.author} (${x.a.channel}). What have they posted in this period, and what should we do about it?`)} style="margin-top: auto; align-self: flex-start; height: 34px; padding: 0 14px; border-radius: 999px; border: 0; background: var(--cta-soft); color: var(--accent-text); font-size: 12px; font-weight: 700">${x.cta}</button>
      </article>`)}
    </div>
  </section>

  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 520px), 1fr)); gap: 14px; align-items: start">
    <section class="glass" aria-label="Reach tiers" style=${CARD}>
      <h2 style=${H2}>Where the reach sits</h2>
      <p style=${SUB}>Authors by their potential reach, and how many mentions each tier produced</p>
      <div style="display: grid; grid-template-columns: minmax(70px, 120px) minmax(0, 1fr) minmax(44px, 96px); gap: 8px 12px; align-items: center; margin-top: 14px">
        <span></span><span style="font-size: 11px; color: var(--label)">${t.mentions}</span><span style="font-size: 11px; color: var(--label); text-align: right">${t.authors}</span>
        ${inf.tiers.map((r, i) => html`
          <span style="font-size: 13px; font-weight: 600; color: var(--muted); text-align: right">${r.name}</span>
          <span style="display: flex; align-items: center; gap: 8px"><span style=${`display: block; height: 16px; border-radius: 999px; background: ${tierColor[i]}; width: ${Math.max(r.mentions ? 2 : 0, (r.mentions / tierMax) * 85)}%`}></span><span style="font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums">${fmtN(r.mentions)}</span></span>
          <span style="font-size: 13px; font-weight: 700; text-align: right; font-variant-numeric: tabular-nums">${fmtN(r.authors)}</span>`)}
      </div>
      <p style="margin: 12px 0 0; font-size: 12px; color: var(--label)">Reach is the highest potential reach DXT360 gives for the author's posts. Some channels, such as forums, carry no reach figure.</p>
    </section>
    <section class="glass" aria-label="Advocates and critics" style=${CARD}>
      <h2 style=${H2}>Advocates and critics</h2>
      <p style=${SUB}>Positive voices ranked by positive mentions then reach; critics by reach</p>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 16px; margin-top: 12px">
        <div><h3 style="margin: 0 0 6px; font-size: 13px; font-weight: 700; color: var(--pos-text)">Advocates</h3>${inf.advocates.length ? inf.advocates.map((a) => listRow(a, a.positive, 'pos')) : html`<p style="margin: 0; font-size: 12px; color: var(--muted)">No positive mentions.</p>`}</div>
        <div><h3 style="margin: 0 0 6px; font-size: 13px; font-weight: 700; color: var(--neg-text)">Critics</h3>${inf.criticsTop.length ? inf.criticsTop.map((a) => listRow(a, a.negative, 'neg')) : html`<p style="margin: 0; font-size: 12px; color: var(--muted)">No negative mentions.</p>`}</div>
      </div>
    </section>
  </div>

  <section class="glass" aria-label="Influencer leaderboard" style=${CARD}>
    <div style="display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px">
      <div><h2 style=${H2}>${G ? `${gName[group].replace(' accounts', ' account')} leaderboard` : 'Influencer leaderboard'}</h2>
        <p style=${SUB}>Top 10 ${G ? `${gWord} ` : ''}${ch === 'all' ? 'accounts' : `${CHANNELS[ch]} accounts`}, ranked by ${{ reach: 'reach', mentions: 'mentions', engagement: 'engagements' }[sort]}</p></div>
      <div style="display: flex; flex-wrap: wrap; gap: 8px">
        <div role="group" aria-label="Channel" style="display: inline-flex; flex-wrap: wrap; gap: 4px; padding: 4px; border-radius: 999px; background: var(--chip)">
          ${chans.map((c) => html`<button type="button" aria-pressed=${ch === c} onClick=${() => setCh(c)} style=${pill(ch === c)}>${c === 'all' ? 'All' : CHANNELS[c]}</button>`)}
        </div>
        <div role="group" aria-label="Rank by" style="display: inline-flex; gap: 4px; padding: 4px; border-radius: 999px; background: var(--chip)">
          ${[['reach', 'Reach'], ['mentions', 'Mentions'], ['engagement', 'Engagements']].map(([k, l]) => html`<button type="button" aria-pressed=${sort === k} onClick=${() => setSort(k)} style=${pill(sort === k)}>${l}</button>`)}
        </div>
      </div>
    </div>
    <div style="overflow-x: auto; margin-top: 12px">
      <table class="rtable" style="width: 100%; min-width: 820px; border-collapse: collapse; font-size: 13px">
        <thead><tr style="text-align: left; color: var(--label); font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase">
          <th scope="col" style="padding: 8px 6px; font-weight: 600; width: 32px">#</th><th scope="col" style="padding: 8px 6px; font-weight: 600">Author</th>
          <th scope="col" style="padding: 8px 6px; font-weight: 600">${t.campaigns}</th><th scope="col" style="padding: 8px 6px; font-weight: 600; width: 140px">${t.sentiment}</th>
          <th scope="col" style="padding: 8px 6px; font-weight: 600; text-align: right">${t.mentions}</th><th scope="col" style="padding: 8px 6px; font-weight: 600; text-align: right">Engagements</th>
          <th scope="col" style="padding: 8px 6px; font-weight: 600; text-align: right">${t.reach}</th></tr></thead>
        <tbody>${board.map((r, i) => html`<tr style="border-top: 1px solid var(--border)">
          <td style="padding: 10px 6px; color: var(--label); font-weight: 700; font-variant-numeric: tabular-nums">${i + 1}</td>
          <td style="padding: 10px 6px"><span style="display: flex; align-items: center; gap: 10px; min-width: 0">${av(r)}
            <span style="min-width: 0"><span style="display: block; font-weight: 700; max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${r.author}</span><span style="display: block; font-size: 12px; color: var(--label)">${r.channel}${r.typeSource === 'user' ? ' · moved by hand' : ''}</span></span>
            ${G && ![3, 5, 8, 9, 10].includes(r.channelId) ? html`<span title="Move to another group" style="flex: none; margin-left: auto; position: relative; width: 30px; height: 30px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); display: inline-flex; align-items: center; justify-content: center"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4"/></svg><select aria-label=${`Move ${r.author} to another group`} value="" onChange=${(e) => { const to = e.currentTarget.value; e.currentTarget.value = ''; if (to) move(r, TYPE[to]); }} style="position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer"><option value="">Move to…</option>${GROUPS.filter(([k]) => k !== group).map(([k, label]) => html`<option value=${k}>${label}</option>`)}</select></span>` : null}</span></td>
          <td style="padding: 10px 6px">${campChips(r.campaigns)}</td>
          <td style="padding: 10px 6px">${sbar(r, 120)}</td>
          <td style="padding: 10px 6px; text-align: right; font-weight: 700; font-variant-numeric: tabular-nums">${fmtN(r.mentions)}</td>
          <td style=${`padding: 10px 6px; text-align: right; font-variant-numeric: tabular-nums; color: ${r.social ? 'var(--text)' : 'var(--label)'}`}>${r.social ? fmtN(r.engagement) : '–'}</td>
          <td style="padding: 10px 6px; text-align: right; font-weight: 600; font-variant-numeric: tabular-nums">${r.reach ? fmtCompact(r.reach) : '–'}</td></tr>`)}</tbody>
      </table>
    </div>
    <div style="display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; font-size: 12px; color: var(--muted)">
      <span style="display: inline-flex; align-items: center; gap: 6px"><span aria-hidden="true" style="width: 10px; height: 10px; border-radius: 3px; background: var(--pos)"></span>${t.positive}</span>
      <span style="display: inline-flex; align-items: center; gap: 6px"><span aria-hidden="true" style="width: 10px; height: 10px; border-radius: 3px; background: var(--neu)"></span>${t.neutral}</span>
      <span style="display: inline-flex; align-items: center; gap: 6px"><span aria-hidden="true" style="width: 10px; height: 10px; border-radius: 3px; background: var(--neg)"></span>${t.negative}</span>
      <span>News and other non-social sources don't report engagements (shown as –).</span>
    </div>
  </section>

  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 520px), 1fr)); gap: 14px; align-items: start">
    <section class="glass" aria-label="Recurring voices" style=${CARD}>
      <h2 style=${H2}>Recurring voices</h2>
      <p style=${SUB}>Authors who posted more than once in this period</p>
      <div style="margin-top: 10px">${inf.repeaters.length ? inf.repeaters.map((r) => html`<div style="display: flex; align-items: center; gap: 10px; padding: 9px 0; border-top: 1px solid var(--border)">
        <span style="flex: none; min-width: 30px; height: 26px; padding: 0 8px; box-sizing: border-box; border-radius: 999px; background: var(--chip); font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center">${r.mentions}×</span>
        <span style="flex: 1; min-width: 0; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap" title=${r.channel}>${r.author}</span>
        <span style="flex: none">${campChips(r.campaigns, 1)}</span>${sbar(r, 60)}</div>`) : html`<p style="margin: 0; font-size: 13px; color: var(--muted)">Nobody posted more than once.</p>`}</div>
    </section>
    <section class="glass" aria-label="Social engagers" style=${CARD}>
      <h2 style=${H2}>Social accounts drawing engagement</h2>
      <p style=${SUB}>${fmtN(inf.socialPosts)} social posts in this period, by engagements</p>
      <div style="margin-top: 10px">${inf.social.length ? inf.social.map((r) => html`<div style="display: flex; align-items: center; gap: 10px; padding: 9px 0; border-top: 1px solid var(--border)">${av(r, 30)}
        <span style="flex: 1; min-width: 0"><span style="display: block; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${r.author}</span><span style="display: block; font-size: 12px; color: var(--label)">${r.channel} · ${campName(r.campaigns[0])} · ${r.reach ? fmtCompact(r.reach) : '–'} reach</span></span>
        <span style="flex: none; text-align: right"><span style="display: block; font-family: var(--font-d); font-weight: 700; font-size: 16px; font-variant-numeric: tabular-nums">${fmtN(r.engagement)}</span><span style="display: block; font-size: 11px; color: var(--label)">engagements</span></span></div>`)
        : html`<p style="margin: 0; font-size: 13px; color: var(--muted)">No social engagement in this period.</p>`}</div>
    </section>
  </div>
  ${sortNote}
  <p style="margin: 0; font-size: 12px; color: var(--label)">Data: DXT360 My Data, ${fmtN(n)} mentions${G ? ` from ${gWord} accounts (${fmtN(data.total)} in all)` : ''}${span ? ` (${span.replace(/^Today · /, 'today ')})` : ''}, synced ${data.meta.syncedAt ? hm(data.meta.syncedAt, tz) : '–'} ${tzName}.</p>`;
}
