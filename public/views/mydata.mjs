// My Data, ported from the canvas list board (Main.dc.html): filter rail, hero strip, toolbar, mention rows, pager.
import { html, useApp, useData, qs, api, fmtN, fmtCompact, useState, useEffect, useRef, useMemo, useOutside, CHANNELS, safeUrl, SENT_TONE, pref, useFitHeight } from '../lib.mjs';
import { Loading, ErrorBox, Empty, Avatar, DataNote, CampTag, roleStyle, ROLE_LABEL, PostTime, LangTag, AiTags, ENTITY_GROUP } from '../components.mjs';
import { toParagraphs } from '../text.mjs';
import { highlightRegExp } from '../search.mjs';
import { VideoAnalysis } from './video.mjs';
import { Translation } from './translate.mjs';
import { SentimentDialog, SentimentButton } from './sentiment.mjs';
import { ICONS, RowMenu, SelectionBar, ExcludeManyDialog, PostActivity, FollowBadge, usePostActions, isFollowed, isSocial, sourceWord, askText } from './postactions.mjs';

// A mention's campaigns as objects, in campaign order (own brand first, then competitors, then topics).
const campsOf = (m, campaigns) => campaigns.filter((c) => m.campaignIds.includes(c.id));

const CHEV = html`<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;
const SRC_GROUPS = [['Social media', [1, 6, 2, 11, 12, 7]], ['Digital media', [5, 4, 3]], ['Traditional media', [10, 9, 8]]];
const CH_ICON = { 3: html`<svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/></svg>` };

export function SubNav({ current, counts = {} }) {
  const { t, campaigns } = useApp();
  const item = (href, label, n, first) => {
    const on = href === current;
    return html`<a href=${href} aria-current=${on ? 'page' : null} style=${`font-size: 13px; font-weight: 600; color: ${on ? 'var(--text)' : 'var(--muted)'}; padding-bottom: 10px; ${on ? 'border-bottom: 2px solid var(--cta); margin-bottom: -1px;' : ''} display: inline-flex; gap: 6px; align-items: center`}>
      <span>${label}</span>${n !== undefined ? html`<span style=${`padding: 1px 8px; border-radius: 999px; background: ${on || first ? 'var(--cta-soft)' : 'var(--chip)'}; font-weight: 600; font-size: 11px; color: ${on || first ? 'var(--accent-text)' : 'var(--label)'}`}>${n}</span>` : null}</a>`;
  };
  return html`<nav aria-label="My Data sections" style="display: flex; flex-wrap: wrap; align-items: center; gap: 20px; border-bottom: 1px solid var(--border)">
    ${item('/my-data', t.rawData, `${campaigns.length} campaigns`, true)}${item('/my-data/excluded', t.exAcc, counts.excluded)}${item('/my-data/deleted', t.delPosts, counts.deleted)}</nav>`;
}

export function useSideCounts() {
  const ex = useData('/api/excluded');
  const del = useData('/api/deleted');
  return { excluded: ex.data?.excluded.length, deleted: del.data?.deleted.length, reloadCounts: () => { ex.reload(); del.reload(); } };
}

function Highlight({ text, q }) {
  const re = highlightRegExp(q);
  if (!re) return text;
  return String(text).split(re).map((part, i) => (i % 2 ? html`<mark class="mk">${part}</mark>` : part));
}

function ExcludeDialog({ mention, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useOutside(ref, onClose, true);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const { key } = await api('/api/excluded', { method: 'POST', body: { channelId: mention.channelId, author: mention.author, handle: mention.handle, reason, mentionId: mention.id } });
      onDone({ key });
    } catch (err) { onDone({ error: err }); }
  };
  return html`<div class="modal-wrap"><form class="modal glass" ref=${ref} onSubmit=${submit} aria-labelledby="exd-h">
    <h3 id="exd-h">Exclude ${mention.author}?</h3>
    <p class="muted small">All ${mention.channel} posts from this ${sourceWord(mention)}, including ones already collected, stop showing in My Data, dashboards, reports and the agent. DXT360 itself is not changed. You can include it again from Excluded accounts.</p>
    <label class="field">Reason (optional)<input value=${reason} maxlength="300" onInput=${(e) => setReason(e.currentTarget.value)} placeholder="For example: spam, property ads, off-topic" /></label>
    <div class="row-end"><button type="button" class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-cta" disabled=${busy}>Exclude ${sourceWord(mention)}</button></div>
  </form></div>`;
}

// Metrics on a row depend on the channel, like DXT360: media value for news, engagement for social.
function metricsFor(m) {
  const x = m.metrics;
  const news = [3, 4, 5, 8, 9, 10].includes(m.channelId);
  return news
    ? [['Ad value', x.adValue ? `IDR ${fmtCompact(x.adValue)}` : '–'], ['PR value', x.prValue ? `IDR ${fmtCompact(x.prValue)}` : '–'], ['Monthly page views', x.pageViews ? fmtCompact(x.pageViews) : '–'], ['Potential reach', x.reach ? fmtCompact(x.reach) : '–'], ['Engagement', fmtCompact(x.engagement)], ['Views', x.views ? fmtCompact(x.views) : '–']]
    : [['Engagement', fmtCompact(x.engagement)], ['Likes', fmtCompact(x.likes)], ['Comments', fmtCompact(x.comments)], ['Shares', fmtCompact(x.shares)], ['Views', x.views ? fmtCompact(x.views) : '–'], [m.channelId === 2 ? 'Page likes' : 'Followers', x.followers ? fmtCompact(x.followers) : '–']];
}


// ---- Gallery mode, ported from the canvas board (RawDataGallery.dc.html)
const isNews = (m) => [3, 4, 5, 8, 9, 10].includes(m.channelId);
function cardMetrics(m) {
  const x = m.metrics;
  return isNews(m)
    ? [['Ad (IDR)', x.adValue ? fmtCompact(x.adValue) : '–'], ['PR (IDR)', x.prValue ? fmtCompact(x.prValue) : '–'], ['Views', x.pageViews ? fmtCompact(x.pageViews) : '–'], ['Reach', x.reach ? fmtCompact(x.reach) : '–']]
    : [['Engage', fmtCompact(x.engagement)], ['Likes', fmtCompact(x.likes)], ['Views', x.views ? fmtCompact(x.views) : '–'], [m.channelId === 2 ? 'Page likes' : 'Followers', x.followers ? fmtCompact(x.followers) : '–']];
}
// `foot`: what lies over the bottom edge of the picture (the gallery card puts its campaign and sentiment there).
function Thumb({ m, ratio = '4 / 3', big, foot }) {
  const [broken, setBroken] = useState(false);
  const img = safeUrl(m.image) || safeUrl(m.media?.video?.poster) || safeUrl(m.media?.images?.[0]);
  const chip = html`<span style=${`position: absolute; left: 8px; top: 8px; z-index: 1; display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; background: ${img && !broken ? 'rgba(5, 10, 22, 0.72)' : 'var(--chip)'}; color: ${img && !broken ? '#F3F5FF' : 'var(--muted)'}; font-size: 10px; font-weight: 700`}>${CH_ICON[m.channelId] || null}${m.channel}</span>`;
  if (img && !broken) {
    return html`<span style=${`position: relative; display: block; aspect-ratio: ${ratio}; border-radius: 16px; overflow: hidden; background: var(--chip)`}>${chip}
      <img src=${img} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${() => setBroken(true)} style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover" />
      ${m.media?.video || videoFromUrl(m) ? html`<span aria-label="Video" style=${`position: absolute; right: 8px; ${foot ? 'top: 40px' : 'bottom: 8px'}; width: 28px; height: 28px; border-radius: 999px; background: rgba(5, 10, 22, .72); display: flex; align-items: center; justify-content: center`}><svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span>` : null}
      ${foot ? html`<span class="thumb-foot">${foot}</span>` : null}</span>`;
  }
  if (big) return null;
  return html`<span style=${`position: relative; display: flex; flex-direction: column; justify-content: center; aspect-ratio: ${ratio}; border-radius: 16px; background: linear-gradient(160deg, var(--surface2), var(--chip)); padding: ${foot ? '30px 18px 44px' : '30px 18px 16px'}; box-sizing: border-box; overflow: hidden`}>${chip}
    <span aria-hidden="true" style="position: absolute; right: 12px; bottom: -14px; font-family: var(--font-d); font-size: 64px; line-height: 1; color: var(--label); opacity: 0.35">”</span>
    <span style="position: relative; font-size: 14px; font-weight: 700; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: ${foot ? 3 : 4}; -webkit-box-orient: vertical; overflow: hidden">${m.title || m.text}</span>${foot ? html`<span class="thumb-foot plain">${foot}</span>` : null}</span>`;
}

function GalleryCard({ m, q, tq, on, onPick, checked, onCheck, onSentiment }) {
  const { tz, campaigns, t } = useApp();
  const tone = SENT_TONE[m.sentiment] || SENT_TONE.null;
  const camps = campsOf(m, campaigns);
  const hasImg = Boolean(safeUrl(m.image));
  return html`<article class="glass card" style=${`position: relative; border-radius: 20px; display: flex; outline: ${on ? 2 : checked ? 1 : 2}px solid ${on || checked ? 'var(--accent-text)' : 'transparent'}`}>
    <label class="card-check" title="Select"><input type="checkbox" aria-label=${`Select post by ${m.author}`} checked=${checked} onChange=${onCheck} /></label>
    <button type="button" onClick=${onPick} aria-pressed=${on} style="flex: 1; min-width: 0; text-align: left; background: transparent; border: 0; color: inherit; padding: 10px; border-radius: 20px; display: flex; flex-direction: column; gap: 8px">
      <${Thumb} m=${m} foot=${html`<span style="flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: 4px; overflow: hidden">${camps[0] ? html`<${CampTag} c=${camps[0]} />` : '–'}${camps.length > 1 ? html`<span title=${camps.slice(1).map((c) => c.name).join(', ')} style="color: var(--muted); font-weight: 600">+${camps.length - 1}</span>` : null}</span>`} />
      <span style="display: flex; align-items: center; gap: 6px; min-width: 0; padding: 0 2px">
        <${Avatar} name=${m.author} channelId=${m.channelId} src=${m.avatar} size=${22} />
        <span style="font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${m.author}</span>
        <span style="margin-left: auto; flex: none; display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums"><${FollowBadge} m=${m} /><${LangTag} m=${m} /><${PostTime} at=${m.publishedAt} tz=${tz} /></span>
      </span>
      ${hasImg && (m.title || m.text) ? html`<span style="font-size: 13px; font-weight: 700; line-height: 1.35; padding: 0 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden"><${Highlight} text=${m.title || m.text} q=${q} /></span>` : null}
      ${m.title && m.text ? html`<span style="font-size: 12px; line-height: 1.45; color: var(--muted); padding: 0 2px; white-space: pre-wrap; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden"><${Highlight} text=${m.text} q=${q} /></span>` : null}
      ${m.aiTags ? html`<span style="display: flex; gap: 4px; overflow: hidden; padding: 0 2px"><${AiTags} m=${m} max=${2} q=${tq} /></span>` : null}
      <span style="margin-top: auto; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; border-top: 1px solid var(--border); padding-top: 7px; text-align: center; font-variant-numeric: tabular-nums">
        ${cardMetrics(m).map(([k, v]) => html`<span><span style="display: block; font-size: 12px; font-weight: 600">${v}</span><span style="display: block; font-size: 10px; color: var(--muted)">${k}</span></span>`)}
      </span>
      <span style="display: flex; justify-content: flex-end; font-size: 11px; padding: 0 2px">
        <${SentimentButton} m=${m} t=${t} onOpen=${onSentiment} style=${`flex: none; padding: 2px 6px 2px 8px; border-radius: 999px; font-weight: 700; background: ${tone[0]}; color: ${tone[1]}`} />
      </span>
    </button>
  </article>`;
}

// Post media in the detail panel. Videos show a poster first; the player (and anything from the video site)
// loads only when the user presses play. Images can be switched when a post has several.
const SITE = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', file: 'X' };
function playerFor(v) {
  const frame = (src, ratio, extra = '') => html`<iframe src=${src} title="Post video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" style=${`display: block; width: 100%; aspect-ratio: ${ratio}; border: 0; border-radius: 16px; background: #000; ${extra}`}></iframe>`;
  if (v.kind === 'youtube') return frame(`https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.id)}?autoplay=1&rel=0`, '16 / 9');
  if (v.kind === 'file') return html`<video src=${v.src} poster=${v.poster || undefined} controls autoplay playsinline preload="metadata" style="display: block; width: 100%; max-height: 520px; border-radius: 16px; background: #000"></video>`;
  if (v.kind === 'tiktok') return frame(`https://www.tiktok.com/embed/v2/${encodeURIComponent(v.id)}`, '9 / 16', 'max-height: 620px; width: auto; max-width: 100%; margin: 0 auto');
  if (v.kind === 'instagram') return frame(`https://www.instagram.com/${v.type}/${encodeURIComponent(v.code)}/embed`, '4 / 5', 'max-height: 640px; background: #fff');
  if (v.kind === 'facebook') return frame(`https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(v.href)}&show_text=false`, v.reel ? '9 / 16' : '16 / 9', v.reel ? 'max-height: 620px; width: auto; max-width: 100%; margin: 0 auto' : '');
  return null;
}
// The player from the post's own link, for posts whose stored media hasn't been refreshed yet.
function videoFromUrl(m) {
  const u = String(m.url || '');
  let x;
  if ((x = /tiktok\.com\/@[\w.-]+\/video\/(\d{8,25})/.exec(u))) return { kind: 'tiktok', id: x[1], poster: null };
  if ((x = /(?:[?&]v=|youtu\.be\/|\/shorts\/)([\w-]{11})/.exec(u)) && /youtu/.test(u)) return { kind: 'youtube', id: x[1], poster: `https://i.ytimg.com/vi/${x[1]}/hqdefault.jpg` };
  if ((x = /instagram\.com\/(reel|tv)\/([\w-]{5,40})/.exec(u))) return { kind: 'instagram', type: x[1], code: x[2], poster: null };
  if (/^https:\/\/(www\.|m\.)?facebook\.com\/.*\/(reel|videos)\//.test(u) || /^https:\/\/(www\.)?facebook\.com\/reel\//.test(u)) return { kind: 'facebook', href: u.replace(/^https:\/\/m\./, 'https://www.'), reel: /\/reel\//.test(u), poster: null };
  return null;
}
function Media({ m }) {
  const base = m.media || (safeUrl(m.image) ? { images: [m.image], video: null } : null);
  const fallback = base?.video ? null : videoFromUrl(m);
  const md = fallback ? { images: base?.images || (safeUrl(m.image) ? [m.image] : []), video: fallback } : base;
  const [play, setPlay] = useState(false);
  const [i, setI] = useState(0);
  const [bad, setBad] = useState({});
  useEffect(() => { setPlay(false); setI(0); setBad({}); }, [m.id]);
  if (!md) return null;
  const imgs = (md.images || []).filter((u) => safeUrl(u) && !bad[u]);
  const v = md.video;
  // flex: none: the panel is a height-limited flex column, and shrinking would collapse these to zero height.
  if (v && play) return html`<div style="flex: none">${playerFor(v)}<div style="margin-top: 6px; font-size: 11px; color: var(--label)">Playing from ${SITE[v.kind]}.</div></div>`;
  if (v) {
    const poster = [v.poster, ...imgs].find((u) => safeUrl(u) && !bad[u]);
    return html`<button type="button" onClick=${() => setPlay(true)} aria-label=${`Play video from ${SITE[v.kind]}`} style="flex: none; position: relative; display: block; width: 100%; aspect-ratio: 16 / 9; padding: 0; border: 0; border-radius: 16px; overflow: hidden; background: #000; cursor: pointer">
      ${poster ? html`<img src=${poster} alt="" referrerpolicy="no-referrer" onError=${() => setBad({ ...bad, [poster]: true })} style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: .85" />` : null}
      <span aria-hidden="true" style="position: absolute; left: 50%; top: 50%; width: 60px; height: 60px; margin: -30px 0 0 -30px; border-radius: 999px; background: rgba(5, 10, 22, .72); display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 2px rgba(255,255,255,.5)"><svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span>
      <span style="position: absolute; left: 10px; bottom: 10px; padding: 3px 9px; border-radius: 999px; background: rgba(5, 10, 22, .72); color: #fff; font-size: 11px; font-weight: 700">Video · ${SITE[v.kind]}</span>
    </button>`;
  }
  if (!imgs.length) return null;
  const cur = imgs[Math.min(i, imgs.length - 1)];
  return html`<div style="flex: none; display: flex; flex-direction: column; gap: 6px">
    <a href=${cur} target="_blank" rel="noopener noreferrer" title="Open the full image" style="display: block; border-radius: 16px; overflow: hidden; background: var(--chip)">
      <img src=${cur} alt="" referrerpolicy="no-referrer" onError=${() => setBad({ ...bad, [cur]: true })} style="display: block; width: 100%; max-height: 380px; object-fit: contain" /></a>
    ${imgs.length > 1 ? html`<div role="group" aria-label="Images" style="display: flex; gap: 6px">${imgs.map((u, k) => html`<button type="button" aria-label=${`Image ${k + 1} of ${imgs.length}`} aria-pressed=${u === cur} onClick=${() => setI(k)} style=${`width: 56px; height: 42px; padding: 0; border-radius: 8px; overflow: hidden; border: 2px solid ${u === cur ? 'var(--accent-text)' : 'transparent'}; background: var(--chip)`}><img src=${u} alt="" referrerpolicy="no-referrer" onError=${() => setBad({ ...bad, [u]: true })} style="width: 100%; height: 100%; object-fit: cover" /></button>`)}</div>` : null}
  </div>`;
}

function Detail({ m, q, tq, onClose, onNoise, onExclude, actions, rev, onSentiment }) {
  const { tz, campaigns, t, notify, openAgent } = useApp();
  const tone = SENT_TONE[m.sentiment] || SENT_TONE.null;
  const camps = campsOf(m, campaigns);
  const url = safeUrl(m.url);
  const copy = async () => { try { await navigator.clipboard.writeText(m.url); notify({ msg: 'Link copied.' }); } catch { notify({ msg: 'Copy failed.' }); } };
  const act = 'height: 34px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; box-sizing: border-box';
  const tile = 'border-radius: 16px; background: var(--surface2); border: 1px solid var(--border); padding: 12px 14px; min-width: 0';
  const ref = useRef(null);
  const maxH = useFitHeight(ref, [m.id]);
  // List pages carry a text preview; the whole post is fetched when it is opened.
  const [fullText, setFullText] = useState(null);
  useEffect(() => {
    setFullText(null);
    if (!(m.textLen > (m.text || '').length)) return undefined;
    let live = true;
    api(`/api/mentions/${encodeURIComponent(m.id)}`).then((r) => { if (live) setFullText(r.mention.text); }).catch(() => {});
    return () => { live = false; };
  }, [m.id]);
  const text = fullText ?? m.text;
  const paras = useMemo(() => toParagraphs(text), [text]);
  // While the panel is open, the floating "Ask the agent" button moves to sit just left of it, over the list.
  useEffect(() => {
    const root = document.documentElement.style;
    const place = () => { const el = ref.current; if (el) root.setProperty('--agent-right', `${Math.max(24, Math.round(innerWidth - el.getBoundingClientRect().left + 16))}px`); };
    place(); addEventListener('resize', place);
    return () => { removeEventListener('resize', place); root.removeProperty('--agent-right'); };
  }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('[role=alertdialog], dialog[open]')) onClose(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);
  // Docked beside the mentions, as in the canvas (RawDataGallery board). It sticks to the top while the page
  // scrolls, and its height follows its place on screen, so the bottom is never cut off; it scrolls on its own.
  return html`<aside ref=${ref} class="glass rail-float detail-panel" aria-label="Mention detail" style=${`flex: 1 1 420px; max-width: 540px; min-width: 0; border-radius: 22px; padding: 18px; box-sizing: border-box; position: sticky; top: 16px; ${maxH ? `max-height: ${maxH}px;` : ''} overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 14px; border-color: var(--cta-soft)`}>
    <div style="display: flex; align-items: center; gap: 10px">
      <${Avatar} name=${m.author} channelId=${m.channelId} src=${m.avatar} size=${40} />
      <div style="min-width: 0; flex: 1">
        <div style="font-size: 15px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${m.author}</div>
        <div style="font-size: 12px; color: var(--label)">${m.handle ? `${m.handle} · ` : ''}<${PostTime} at=${m.publishedAt} tz=${tz} none="No time" exact /></div>
      </div>
      <button type="button" onClick=${onClose} aria-label="Close detail" style="flex: none; width: 40px; height: 40px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); display: inline-flex; align-items: center; justify-content: center"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
    </div>
    <div style="display: flex; flex-wrap: wrap; gap: 6px">
      ${url ? html`<a href=${url} target="_blank" rel="noopener noreferrer" style="height: 34px; padding: 0 12px; border-radius: 999px; background: var(--cta); color: var(--on-cta); font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px"><svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>Open source</a>
        <button type="button" onClick=${copy} style=${act}>Copy URL</button>` : null}
      <button type="button" onClick=${() => openAgent(askText(m))} style=${act}>Ask the agent</button>
      ${isSocial(m) ? html`<button type="button" disabled=${Boolean(actions.job)} onClick=${() => actions.engagement([m.id])} style=${act}>Update engagements</button>
      <button type="button" disabled=${Boolean(actions.job)} onClick=${() => actions.comments([m.id])} style=${act}>Retrieve comments</button>
      <button type="button" disabled=${Boolean(actions.job)} onClick=${() => (isFollowed(m) ? actions.unfollow([m.id]) : actions.follow([m.id]))} style=${act}>${isFollowed(m) ? 'Stop following' : 'Follow post'}</button>` : null}
      <button type="button" onClick=${onExclude} style=${act}>Exclude ${sourceWord(m)}</button>
      <button type="button" onClick=${onNoise} style=${`${act}; color: var(--neg-text)`}>Mark Noise</button>
    </div>
    <${Media} m=${m} />
    <${VideoAnalysis} m=${m} />
    <div style="display: flex; flex-wrap: wrap; gap: 6px">
      <span style="display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 600">${CH_ICON[m.channelId] || null}${m.channel}</span>
      ${m.type ? html`<span style="padding: 3px 10px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 600">${m.type}</span>` : null}
      <${LangTag} m=${m} full pill />
      ${(m.ownTags || []).map((x) => html`<span style="padding: 3px 10px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 11px; font-weight: 700">${x}</span>`)}
    </div>
    <${Translation} m=${m} />
    ${m.title ? html`<h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 21px; letter-spacing: -0.02em; line-height: 1.3"><${Highlight} text=${m.title} q=${q} /></h2>` : null}
    <div style="display: flex; flex-direction: column; gap: 10px">${paras.map((para) => html`<p style="margin: 0; font-size: 15px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere"><${Highlight} text=${para} q=${q} /></p>`)}</div>
    ${url ? html`<div style="font-size: 12px; color: var(--info-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${m.url}</div>` : null}
    <${AiTags} m=${m} q=${tq} />
    <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px">
      <div style=${tile}><div style="font-size: 12px; color: var(--muted)">${t.sentiment}</div><div style="margin-top: 6px"><${SentimentButton} m=${m} t=${t} onOpen=${onSentiment} style=${`padding: 3px 10px 3px 12px; border-radius: 999px; font-size: 13px; font-weight: 700; background: ${tone[0]}; color: ${tone[1]}`} /></div></div>
      <div style=${tile}><div style="font-size: 12px; color: var(--muted)">${camps.length > 1 ? t.campaigns : 'Campaign'}</div><div style="margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px">${camps.map((c) => html`<${CampTag} c=${c} size="md" />`)}</div></div>
    </div>
    <dl style="margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px">
      ${metricsFor(m).map(([k, v]) => html`<div style=${tile}><dt style="font-size: 12px; color: var(--muted)">${k}</dt><dd style="margin: 4px 0 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis" title=${v}>${v}</dd></div>`)}
    </dl>
    <${PostActivity} m=${m} rev=${rev} actions=${actions} />
  </aside>`;
}

// Infinite scroll: load 25 mentions at a time and append as the user nears the end of the list.
const PAGE = 25;
function useInfinite(baseParams) {
  const [st, set] = useState({ rows: [], page: 0, pages: 1, total: 0, startTotal: 0, counts: {}, sent: null, meta: null, loading: true, fresh: true, error: null });
  const gen = useRef(0);
  const busy = useRef(false);
  const ctl = useRef(null);
  const load = async (page, reset) => {
    const g = gen.current;
    busy.current = true;
    ctl.current?.abort(); const c = new AbortController(); ctl.current = c;
    // fresh: the first page for new filters, while the list on screen still shows the old ones.
    set((s) => ({ ...s, loading: true, fresh: !!reset, error: null }));
    try {
      const d = await api(`/api/mentions?${baseParams}&page=${page}&size=${PAGE}`, { signal: c.signal });
      if (g !== gen.current) return;
      set((s) => {
        const seen = new Set(reset ? [] : s.rows.map((r) => r.id));
        return { rows: [...(reset ? [] : s.rows), ...d.mentions.filter((m) => !seen.has(m.id))], page: d.page, pages: d.pages, total: d.total, startTotal: reset ? d.total : s.startTotal, counts: d.channelCounts, sent: d.sentimentCounts, meta: d.meta, loading: false, fresh: false, error: null };
      });
    } catch (e) { if (g === gen.current && !c.signal.aborted) set((s) => ({ ...s, loading: false, fresh: false, error: e })); }
    finally { if (g === gen.current) busy.current = false; }
  };
  const reset = () => { gen.current++; busy.current = false; load(1, true); };
  // Stops waiting for the page being read (the caller then changes the filters, which loads again).
  const cancel = () => { gen.current++; busy.current = false; ctl.current?.abort(); set((s) => ({ ...s, loading: false, fresh: false })); };
  useEffect(() => () => ctl.current?.abort(), []);
  useEffect(() => { reset(); }, [baseParams]);
  const stRef = useRef(st); stRef.current = st;
  const more = () => { const s = stRef.current; if (!busy.current && !s.error && s.page < s.pages) load(s.page + 1, false); };
  const retry = () => { const s = stRef.current; if (!busy.current) load(s.page + 1, false); };
  // Remove deleted rows locally and keep the totals in step.
  const drop = (ids) => set((s) => {
    const gone = s.rows.filter((r) => ids.includes(r.id));
    const sent = s.sent ? { ...s.sent } : null;
    if (sent) for (const r of gone) { const k = r.sentiment in sent ? r.sentiment : 'unscored'; sent[k] = Math.max(0, sent[k] - 1); }
    const counts = { ...s.counts };
    for (const r of gone) if (counts[r.channelId]) counts[r.channelId]--;
    return { ...s, rows: s.rows.filter((r) => !ids.includes(r.id)), total: Math.max(0, s.total - gone.length), sent, counts };
  });
  // Put updated posts in place, without moving or reloading the list.
  const patch = (map) => set((s) => ({ ...s, rows: s.rows.map((r) => (map.has(r.id) ? { ...r, ...map.get(r.id) } : r)) }));
  return { ...st, more, retry, reset, cancel, drop, patch };
}

// Shown while a search reads the period: a long period can take a while on a large database, so the time so far
// and a way out are on screen instead of the old list.
function Searching({ q, range, onCancel }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => { const t0 = Date.now(); const id = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 1000); return () => clearInterval(id); }, [q, range]);
  return html`<div class="glass" role="status" aria-live="polite" style="display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 18px 20px; border-radius: 18px">
    <span class="spinner" aria-hidden="true"></span>
    <div style="flex: 1; min-width: 200px">
      <div style="font-weight: 700; overflow-wrap: anywhere">Searching for “${q}”…</div>
      <div style="margin-top: 2px; font-size: 13px; color: var(--muted)">${secs ? `${secs} s` : 'Starting'}${secs >= 5 ? ' · a long period can take up to a minute' : ''}</div>
    </div>
    <button type="button" class="btn" onClick=${onCancel}>Cancel search</button>
  </div>`;
}

// Re-observes whenever \`dep\` changes, so a load that leaves the marker on screen still triggers the next one.
function Sentinel({ onVisible, active, dep }) {
  const ref = useRef(null);
  const cb = useRef(onVisible); cb.current = onVisible;
  useEffect(() => {
    if (!active || !ref.current) return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) cb.current(); }, { rootMargin: '800px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [active, dep]);
  return html`<div ref=${ref} aria-hidden="true" style="height: 1px"></div>`;
}

// A filter-rail section with a header that folds it away; the folded state is remembered per section.
// Sections start folded unless \`defaultOpen\` (the period and sentiment stay open).
// AI tag filter: search the people, places, products and picture objects the AI found in this period, and pick
// any number; posts must carry all the picked tags. Values are "e:<name>" (entity) or "o:<label>" (object).
function AiTagFilter({ range, campaignIds, value, onChange }) {
  const [draft, setDraft] = useState('');
  const [s, setS] = useState('');
  useEffect(() => { const id = setTimeout(() => setS(draft.trim()), 250); return () => clearTimeout(id); }, [draft]);
  const d = useData(`/api/ai-tags?${qs({ campaigns: campaignIds, range, q: s, limit: 18 })}`);
  const on = new Set(value.map((x) => x.toLowerCase()));
  const label = (k) => k.slice(2);
  const pill = 'height: 30px; max-width: 100%; padding: 0 10px; border-radius: 999px; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; min-width: 0';
  const dot = (r) => (r.kind === 'entity' ? html`<span aria-hidden="true" style=${`flex: none; width: 7px; height: 7px; border-radius: 50%; background: ${(ENTITY_GROUP[r.group] || ENTITY_GROUP.MISC)[1]}`}></span>` : html`<svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex: none"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/></svg>`);
  const rows = (d.data?.rows || []).filter((r) => !on.has(r.key.toLowerCase()));
  return html`<div style="display: flex; flex-direction: column; gap: 10px">
    ${value.length ? html`<div role="group" aria-label="Picked AI tags" style="display: flex; flex-wrap: wrap; gap: 6px">
      ${value.map((k) => html`<button type="button" aria-label=${`Remove ${label(k)}`} onClick=${() => onChange(value.filter((x) => x !== k))} style=${`${pill}; border: 1px solid var(--accent-text); background: var(--cta-soft); color: var(--accent-text)`}><span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${label(k)}</span><span aria-hidden="true">×</span></button>`)}
      ${value.length > 1 ? html`<button type="button" onClick=${() => onChange([])} style="height: 30px; padding: 0 6px; border: 0; background: transparent; color: var(--muted); font-size: 12px; font-weight: 600; text-decoration: underline">Clear</button>` : null}
    </div>` : null}
    <label style="display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--muted)">
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
      <span class="sr">Search AI tags</span>
      <input type="search" value=${draft} maxlength="80" onInput=${(e) => setDraft(e.currentTarget.value)} placeholder="Search people, places, products…" style="flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text); font: inherit; font-size: 13px" />
    </label>
    ${d.error ? html`<p role="alert" style="margin: 0; font-size: 12px; color: var(--neg-text)">${d.error.message}</p>`
      : !d.data ? html`<${Loading} label="Reading the tags" />`
      : !rows.length ? html`<p style="margin: 0; font-size: 12px; color: var(--muted)">${s ? `No AI tags match “${s}” in this period.` : d.data.coverage.tagged ? 'No more tags in this period.' : 'No posts in this period are tagged yet.'}</p>`
      : html`<div role="group" aria-label=${s ? `AI tags matching ${s}` : 'Most common AI tags'} style="display: flex; flex-wrap: wrap; gap: 6px">
        ${rows.map((r) => html`<button type="button" title=${`${r.kind === 'entity' ? (ENTITY_GROUP[r.group] || ENTITY_GROUP.MISC)[0] : 'In the picture'}: ${r.name} · ${fmtN(r.posts)} ${r.posts === 1 ? 'post' : 'posts'}`} onClick=${() => onChange([...value, r.key])} style=${`${pill}; border: 1px solid var(--border); background: transparent; color: var(--text)`}>${dot(r)}<span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${r.name}</span><span style="color: var(--muted); font-weight: 500; font-variant-numeric: tabular-nums">${fmtCompact(r.posts)}</span></button>`)}
      </div>`}
    ${d.data ? html`<p style="margin: 0; font-size: 11px; line-height: 1.5; color: var(--label)">${d.data.matches > rows.length + value.length && rows.length ? `Showing the ${rows.length} most common of ${fmtN(d.data.matches)}. ` : ''}Posts must carry every tag you pick. Covers the ${fmtN(d.data.coverage.tagged)} of ${fmtN(d.data.coverage.total)} posts tagged so far.</p>` : null}
  </div>`;
}

function RailSection({ id, title, extra, first, defaultOpen = false, children }) {
  const [open, setOpen] = useState(pref.get(`rail2.${id}`, defaultOpen));
  const toggle = () => { setOpen(!open); pref.set(`rail2.${id}`, !open); };
  return html`<div style=${`${first ? '' : 'border-top: 1px solid var(--border); padding-top: 12px;'} display: flex; flex-direction: column; gap: 10px`}>
    <div style="display: flex; align-items: center; gap: 8px">
      <button type="button" onClick=${toggle} aria-expanded=${open} style="flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; background: transparent; border: 0; padding: 2px 0; color: var(--text); text-align: left">
        <span style="font-size: 15px; font-weight: 600">${title}</span>${extra || null}
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style=${`margin-left: auto; color: var(--muted); transition: transform .15s; transform: rotate(${open ? 0 : 180}deg)`}><path d="m18 15-6-6-6 6"/></svg>
      </button>
    </div>
    ${open ? children : null}
  </div>`;
}

// Export menu: Summary (AI report), PDF (print view), XLS (Excel workbook), CSV.
function ExportMenu({ hrefs, onSummary, summaryState }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const { busy, can, why } = summaryState;
  const item = (icon, label, sub, extra = {}) => {
    const body = html`<span style="flex: none; width: 34px; height: 34px; border-radius: 10px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 800">${icon}</span>
      <span style="flex: 1; min-width: 0"><span style="display: block; font-size: 14px; font-weight: 700; color: var(--text)">${label}</span><span style="display: block; font-size: 12px; color: var(--muted); line-height: 1.4">${sub}</span></span>`;
    const st = `width: 100%; display: flex; align-items: center; gap: 12px; padding: 10px; border-radius: 12px; border: 0; background: transparent; text-align: left; ${extra.disabled ? 'opacity: .5; cursor: default;' : ''}`;
    return extra.href ? html`<a role="menuitem" href=${extra.href} download=${extra.download} target=${extra.target} rel=${extra.target ? 'noopener' : null} onClick=${() => setOpen(false)} style=${st}>${body}</a>`
      : html`<button type="button" role="menuitem" disabled=${extra.disabled} title=${extra.title} onClick=${() => { setOpen(false); extra.onClick(); }} style=${st}>${body}</button>`;
  };
  return html`<div style="position: relative" ref=${ref}>
    <button type="button" aria-haspopup="menu" aria-expanded=${open} onClick=${() => setOpen(!open)} style="height: 44px; padding: 0 16px 0 20px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 600; display: inline-flex; align-items: center; gap: 8px">
      ${busy ? html`<span class="spinner" aria-hidden="true" style="width: 14px; height: 14px; border-top-color: var(--on-cta)"></span>` : html`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>`}
      ${busy ? 'Writing summary…' : 'Export'}
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style=${`transition: transform .15s; transform: rotate(${open ? 180 : 0}deg)`}><path d="m6 9 6 6 6-6"/></svg>
    </button>
    ${open ? html`<div role="menu" aria-label="Export" style="position: absolute; right: 0; top: calc(100% + 10px); z-index: 40; width: 320px; padding: 6px; border-radius: 18px; border: 1px solid var(--border); background: var(--pop); box-shadow: var(--glass-shadow); display: flex; flex-direction: column; gap: 2px">
      <div style="padding: 8px 10px 4px; font-size: 12px; color: var(--label)">Exports what the current filters show</div>
      ${item(html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>`, 'Summary', can ? 'An AI-written report on these mentions, saved in Reports.' : why, { onClick: onSummary, disabled: !can, title: why })}
      ${item('PDF', 'PDF', 'A printable page of these mentions; choose Save as PDF.', { href: hrefs.pdf, target: '_blank' })}
      ${item('XLS', 'XLS', 'An Excel workbook, one row per mention with metrics.', { href: hrefs.xlsx, download: true })}
      ${item('CSV', 'CSV', 'Plain comma-separated text for any tool.', { href: hrefs.csv, download: true })}
    </div>` : null}
  </div>`;
}

export function MyData() {
  const { t, tz, lang, status, campaigns, campaignIds, setCampaignIds, range, setRange, notify, openAgent, navigate } = useApp();
  // A link from a dashboard can open this page already filtered: a search (?q=), a sentiment, and one day or hour
  // (?at=YYYY-MM-DD, or an hour of today 0-23), the point a chart marker stands for.
  const fromUrl = useMemo(() => { const u = new URLSearchParams(location.search); const at = u.get('at') || '', sn = u.get('sentiment');
    const ch = Number(u.get('channel')), chs = (u.get('channels') || '').split(',').map(Number).filter((n) => CHANNELS[n]);
    return { q: (u.get('q') || '').slice(0, 200), at: /^\d{4}-\d{2}-\d{2}$|^\d{1,2}$/.test(at) ? at : '', sentiment: ['positive', 'neutral', 'negative'].includes(sn) ? sn : 'all',
      channel: CHANNELS[ch] ? ch : 'all', channels: chs, scope: ['authors', 'mentions', 'tags'].includes(u.get('scope')) ? u.get('scope') : 'all',
      sort: ['newest', 'oldest', 'reach', 'engagement'].includes(u.get('sort')) ? u.get('sort') : 'newest' }; }, []);
  const [f, setF] = useState({ channel: fromUrl.channel, channels: fromUrl.channels, sentiment: fromUrl.sentiment, q: fromUrl.q, scope: fromUrl.scope, sort: fromUrl.sort, at: fromUrl.at, tag: '', ai: [], media: [] });
  const ownTags = useData('/api/checks/tags').data?.items || [];
  const [qDraft, setQDraft] = useState(fromUrl.q);
  // A link from a report carries its period (?range=); the page then shows that period.
  useEffect(() => { const r = new URLSearchParams(location.search).get('range'); if (['today', '7d', '30d'].includes(r) && r !== range) setRange(r); }, []);
  const [sel, setSel] = useState([]);
  const [exFor, setExFor] = useState(null);
  const [sentFor, setSentFor] = useState(null);
  const [exMany, setExMany] = useState(null);
  const [menu, setMenu] = useState(null); // { m, at: the button that opened it }
  const initialView = ['list', 'gallery'].includes(new URLSearchParams(location.search).get('view')) ? new URLSearchParams(location.search).get('view') : pref.get('mydataView', 'list');
  const [view, setViewRaw] = useState(initialView);
  // On a phone the filters start closed, so the mentions are the first thing on screen.
  const [railOpen, setRailOpen] = useState(initialView === 'list' && !matchMedia('(max-width: 760px)').matches);
  const [openId, setOpenId] = useState(null);
  // One post at a time opens beside the list or the gallery. In the list, the filters fold away to make room and
  // come back when the post is closed.
  const railWas = useRef(null);
  const openPost = (id) => {
    if (id && view === 'list' && railWas.current === null) { railWas.current = railOpen; setRailOpen(false); }
    if (!id && railWas.current !== null) { setRailOpen(railWas.current); railWas.current = null; }
    setOpenId(id);
  };
  // The page moves when the panel opens: keep the post that was picked on screen.
  useEffect(() => { if (openId && view === 'list') requestAnimationFrame(() => document.querySelector('article.row[aria-current=true]')?.scrollIntoView({ block: 'nearest' })); }, [openId]);
  const [gen, setGen] = useState(false);
  const setView = (v) => { setViewRaw(v); pref.set('mydataView', v); setRailOpen(v === 'list'); railWas.current = null; setOpenId(null); history.replaceState(null, '', v === 'gallery' ? '/my-data?view=gallery' : '/my-data'); };
  const side = useSideCounts();
  const params = qs({ campaigns: campaignIds, range, ...f, channels: f.channels, ai: f.ai.join(','), media: f.media.join(',') });
  const tagQ = f.scope === 'all' || f.scope === 'tags' ? f.q : '';
  const inf = useInfinite(params);
  const { loading, error } = inf;
  const reload = inf.reset;
  const data = inf.meta ? { total: inf.total, channelCounts: inf.counts, sentimentCounts: inf.sent, meta: inf.meta, mentions: inf.rows } : null;
  useEffect(() => setSel([]), [params]);
  // The day or hour filter belongs to the period it was opened in: changing the period drops it.
  const firstRange = useRef(range);
  useEffect(() => { if (firstRange.current !== range && f.at) set({ at: '' }); firstRange.current = range; }, [range]);
  const atLabel = !f.at ? '' : /^\d{1,2}$/.test(f.at) ? `today ${f.at.padStart(2, '0')}:00–${f.at.padStart(2, '0')}:59` : new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${f.at}T00:00:00Z`));
  const set = (patch) => setF({ ...f, ...patch });

  // Figures, comments and follows of posts on screen. `rev` makes the open detail panel read its activity again.
  const [rev, setRev] = useState(0);
  const refollow = async () => {
    try { const by = new Map((await api('/api/posts/status')).follows.map((x) => [x.id, x])); inf.patch(new Map(inf.rows.map((m) => [m.id, { follow: by.get(m.id) }]))); } catch { /* the badge shows on the next load */ }
  };
  const actions = usePostActions({ patch: inf.patch, onChanged: (follows) => { setRev((n) => n + 1); if (follows) refollow(); } });
  const toggle = (id) => setSel((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const noise = async (ids) => {
    try {
      const r = { returned: 0 };
      for (let i = 0; i < ids.length; i += 1000) r.returned += (await api('/api/deleted', { method: 'POST', body: { ids: ids.slice(i, i + 1000) } })).returned || 0;
      dispatchEvent(new Event('quota-changed'));
      notify({ msg: `${ids.length} ${ids.length === 1 ? 'post' : 'posts'} marked as noise.${r.returned ? ` ${fmtN(r.returned)} ${r.returned === 1 ? 'message' : 'messages'} returned to your quota.` : ''}`, undo: async () => { for (let i = 0; i < ids.length; i += 1000) await api('/api/deleted/restore', { method: 'POST', body: { ids: ids.slice(i, i + 1000) } }); dispatchEvent(new Event('quota-changed')); reload(); side.reloadCounts(); } });
      inf.drop(ids); setSel((cur) => cur.filter((x) => !ids.includes(x))); side.reloadCounts();
    } catch (e) { notify({ msg: e.message }); }
  };
  const afterExclude = async ({ key, error: err }) => {
    const m = exFor; setExFor(null);
    if (err) return notify({ msg: err.message });
    notify({ msg: `${m.author} is excluded.`, undo: async () => { await api(`/api/excluded/${encodeURIComponent(key)}`, { method: 'DELETE' }); reload(); side.reloadCounts(); } });
    reload(); side.reloadCounts();
  };
  const afterExcludeMany = async ({ keys, error: err }) => {
    setExMany(null);
    if (err) return notify({ msg: err.message });
    dispatchEvent(new Event('quota-changed'));
    const w = exMany.every(isSocial) ? 'account' : exMany.some(isSocial) ? 'source' : 'publisher';
    notify({ msg: `${keys.length} ${keys.length === 1 ? `${w} is` : `${w}s are`} excluded.`, undo: async () => { await api('/api/excluded/remove', { method: 'POST', body: { keys } }); dispatchEvent(new Event('quota-changed')); reload(); side.reloadCounts(); } });
    setSel([]); openPost(null); reload(); side.reloadCounts();
  };
  // Everything that can be done to one post, for the three-dot menu.
  const menuItems = (m) => [
    { icon: ICONS.detail, label: 'View details', run: () => openPost(m.id) },
    isSocial(m) && { icon: ICONS.stats, label: 'Update engagements', run: () => actions.engagement([m.id]) },
    isSocial(m) && { icon: ICONS.comments, label: 'Retrieve comments', run: () => actions.comments([m.id], { onOne: openPost }) },
    isSocial(m) && (isFollowed(m) ? { icon: ICONS.follow, label: 'Stop following', run: () => actions.unfollow([m.id]) } : { icon: ICONS.follow, label: 'Follow post (3 days)', run: () => actions.follow([m.id]) }),
    '-',
    safeUrl(m.url) && { icon: ICONS.open, label: 'Open original', href: safeUrl(m.url) },
    { icon: ICONS.ask, label: 'Ask the agent about it', run: () => openAgent(askText(m)) },
    { icon: ICONS.sentiment, label: 'Change sentiment', run: () => setSentFor(m) },
    '-',
    { icon: ICONS.exclude, label: `Exclude ${sourceWord(m)}`, run: () => setExFor(m) },
    { icon: ICONS.noise, label: 'Mark Noise', tone: 'var(--neg-text)', run: () => noise([m.id]) },
  ];

  const counts = data?.channelCounts || {};
  const totalAll = Object.values(counts).reduce((a, b) => a + b, 0);
  const rows = data?.mentions || [];
  const allSel = rows.length > 0 && rows.every((m) => sel.includes(m.id));
  const expQs = qs({ campaigns: campaignIds, range, channel: f.channel, channels: f.channels, sentiment: f.sentiment, q: f.q, scope: f.scope, sort: f.sort, at: f.at, tag: f.tag, ai: f.ai.join(','), media: f.media.join(',') });
  const hrefs = { csv: `/api/export.csv?${expQs}`, xlsx: `/api/export.xlsx?${expQs}`, pdf: `/print/my-data?${expQs}` };
  const active = [f.q, f.sentiment !== 'all', f.channels.length, f.channel !== 'all', campaignIds.length, f.at, f.tag, f.ai.length, f.media.length].filter(Boolean).length;
  // Sentiment of every mention that matches the filters (counted on the server), not only the loaded rows.
  const pageSent = data?.sentimentCounts || { positive: 0, neutral: 0, negative: 0, unscored: 0 };
  const rangeLbl = { today: 'Mentions today', '7d': 'Mentions, last 7 days', '30d': 'Mentions, last 30 days', '60d': 'Mentions, last 60 days', '90d': 'Mentions, last 90 days' }[range];
  const allSources = Object.keys(CHANNELS).length;
  const toggleSrc = (id) => {
    const cur = f.channels.length ? f.channels : Object.keys(CHANNELS).map(Number);
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    set({ channels: next.length === allSources ? [] : next });
  };
  const srcOn = (id) => !f.channels.length || f.channels.includes(id);
  const glassBtn = 'height: 36px; padding: 0 14px; border-radius: 999px; color: var(--text); font-size: 13px; font-weight: 500; display: inline-flex; align-items: center; gap: 6px; position: relative';
  const selectOverlay = 'position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%';

  // Generate report: an AI report on exactly the mentions the current filters show.
  const genReport = async (refresh = false) => {
    setGen(true);
    try {
      const { report, saved, savedAt } = await api('/api/reports', { method: 'POST', body: { template: 'mydata', range, campaigns: campaignIds, lang, refresh,
        filters: { channel: f.channel, channels: f.channels.join(','), sentiment: f.sentiment, q: f.q, scope: f.scope, tag: f.tag, ai: f.ai.join(',') } } });
      notify(saved
        ? { msg: `Opened the summary saved at ${new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(savedAt))} for these filters.`, undo: () => genReport(true), undoLabel: 'Regenerate' }
        : { msg: 'Summary ready.' });
      navigate(`/reports/view?id=${report.id}`);
    } catch (e) { notify({ msg: e.message }); setGen(false); }
  };
  const aiOn = status?.openrouter?.configured;
  const canGen = aiOn && data?.meta?.complete && data.total > 0 && !gen;
  const openM = rows.find((m) => m.id === openId) || null;
  const viewBtn = (v, label) => html`<button type="button" aria-pressed=${view === v} onClick=${() => setView(v)} style=${`height: 36px; padding: 0 16px; border-radius: 999px; border: 0; display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: ${view === v ? 600 : 500}; background: ${view === v ? 'var(--pill-bg)' : 'transparent'}; color: ${view === v ? 'var(--pill-text)' : 'var(--muted)'}`}>${label}</button>`;

  return html`
  <div style="display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px">
    <h1 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15">${t.rawData}</h1>
    <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center">
      <div role="group" aria-label="View" class="glass" style="display: inline-flex; padding: 4px; border-radius: 999px">
        ${viewBtn('list', html`<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>List`)}
        ${viewBtn('gallery', html`<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>Gallery`)}
      </div>
      <${ExportMenu} hrefs=${hrefs} onSummary=${() => genReport()} summaryState=${{ busy: gen, can: canGen, why: !aiOn ? 'Needs an AI key.' : !data?.meta?.complete ? 'Waiting for the period to finish loading.' : data?.total ? '' : 'No mentions match these filters.' }} />
    </div>
  </div>
  <${SubNav} current="/my-data" counts=${{ excluded: side.excluded, deleted: side.deleted }} />
  ${data && !data.meta.complete ? html`<${DataNote} meta=${data.meta} onPoll=${reload} />` : null}

  <div style="display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-start">
    ${railOpen ? html`<aside class="glass rail-float" aria-label="Filters" style="flex: 1 1 264px; max-width: 320px; border-radius: 22px; padding: 16px; box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; position: sticky; top: 16px; max-height: calc(100vh - 32px); overflow-y: auto; overscroll-behavior: contain">
      <div style="display: flex; align-items: center; gap: 8px">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: var(--accent-text)"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg>
        <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em">Filter</h2>
        ${active ? html`<span style="padding: 2px 8px; border-radius: 999px; background: var(--cta-soft); font-size: 11px; font-weight: 700; color: var(--accent-text); white-space: nowrap; flex: none">${active} active</span>` : null}
        <button type="button" onClick=${() => { setQDraft(''); setCampaignIds([]); setF({ channel: 'all', channels: [], sentiment: 'all', q: '', scope: 'all', sort: 'newest', at: '', tag: '', ai: [], media: [] }); }} style="margin-left: auto; background: transparent; border: 0; color: var(--accent-text); font-size: 13px; font-weight: 600; padding: 6px">Reset</button>
        <button type="button" aria-label="Collapse filters" title="Collapse filters" onClick=${() => setRailOpen(false)} style="background: transparent; border: 0; color: var(--muted); padding: 6px; display: inline-flex"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18M15 9l-2 3 2 3"/></svg></button>
      </div>

      <${RailSection} id="period" title="Data capture period" first=${true} defaultOpen=${true}>
        <div role="group" aria-label="Data capture period" style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: 16px; background: var(--chip)">
          ${[['today', 'Today'], ['7d', 'Last 7D'], ['30d', 'Last 30D'], ['60d', 'Last 60D'], ['90d', 'Last 90D']].map(([k, l]) => html`<button type="button" aria-pressed=${range === k} onClick=${() => setRange(k)} style=${`height: 32px; border-radius: 999px; border: 0; background: ${range === k ? 'var(--pill-bg)' : 'transparent'}; color: ${range === k ? 'var(--pill-text)' : 'var(--muted)'}; font-size: 12px; font-weight: ${range === k ? 600 : 500}`}>${l}</button>`)}
          <button type="button" disabled title="Custom dates are not in this prototype" style="height: 32px; border-radius: 999px; border: 0; background: transparent; color: var(--label); font-size: 12px; font-weight: 500; opacity: .6">Custom</button>
        </div>
      </${RailSection}>

      <${RailSection} id="search" title="Search my data" extra=${f.q ? html`<span style="padding: 2px 8px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 11px; font-weight: 700">on</span>` : null}>
        <form onSubmit=${(e) => { e.preventDefault(); set({ q: qDraft.trim() }); }} style="display: flex; flex-direction: column; gap: 10px">
          <label style="display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--muted)">
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
            <span class="sr">Search keyword</span>
            <input type="search" value=${qDraft} maxlength="200" onInput=${(e) => setQDraft(e.currentTarget.value)} placeholder="Enter your keyword" style="flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text); font: inherit; font-size: 13px" />
          </label>
          <div role="group" aria-label="Search scope" style="display: flex; flex-wrap: wrap; gap: 6px">
            ${[['all', 'All'], ['authors', 'Authors'], ['mentions', 'Mentions'], ['tags', 'Tags']].map(([k, l]) => html`<button type="button" aria-pressed=${f.scope === k} onClick=${() => set({ scope: k, q: qDraft.trim() })} style=${`height: 32px; padding: 0 14px; border-radius: 999px; border: ${f.scope === k ? '0' : '1px solid var(--border)'}; background: ${f.scope === k ? 'var(--pill-bg)' : 'transparent'}; color: ${f.scope === k ? 'var(--pill-text)' : 'var(--muted)'}; font-size: 12px; font-weight: ${f.scope === k ? 600 : 500}`}>${l}</button>`)}
          </div>
          <p style="margin: 0; font-size: 11px; line-height: 1.5; color: var(--label)">Keywords are combined with OR. Use quotation marks for a phrase, for example "very good". Wildcards: * stands for any letters (elec* finds electric, electrification), ? for exactly one (c?r finds car); a word with a wildcard matches whole words. Tags searches the AI tags (names, places, products and what is in the picture) for whole words, so "car" finds "car" and "sports car"; All includes them too. Press Enter to search.</p>
        </form>
      </${RailSection}>

      <${RailSection} id="campaigns" title=${t.campaigns} extra=${html`<span style="min-width: 22px; height: 22px; padding: 0 6px; box-sizing: border-box; border-radius: 999px; background: var(--cta); color: var(--on-cta); font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center">${campaignIds.length || campaigns.length}</span>`}>
        ${[['own', 'Your brand'], ['competitor', 'Competitors'], [null, 'Topics']].map(([role, label]) => {
          const list = campaigns.filter((c) => (c.role || null) === role);
          if (!list.length) return null;
          return html`<div role="group" aria-label=${label}>
            <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">${label}</div>
            <div style="display: flex; flex-wrap: wrap; gap: 6px">
              ${list.map((c) => { const on = !campaignIds.length || campaignIds.includes(c.id); return html`<button type="button" aria-pressed=${on} title=${ROLE_LABEL[c.role] ? `${c.name} · ${ROLE_LABEL[c.role]}` : c.name} onClick=${() => { const cur = campaignIds.length ? campaignIds : campaigns.map((x) => x.id); const next = cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id]; setCampaignIds(next.length === campaigns.length || !next.length ? [] : next); }} style=${`height: 28px; padding: 0 10px; border-radius: 999px; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; ${on ? roleStyle(c.role) : 'border: 1px solid var(--border); background: transparent; color: var(--muted)'}`}>${c.role === 'own' ? '★ ' : c.role === 'competitor' ? html`<span style="font-size: 9px; font-weight: 800; opacity: .75">VS</span>` : null}${c.name}</button>`; })}
            </div>
          </div>`;
        })}
        <a href="/setup#brand" style="align-self: flex-start; font-size: 12px; font-weight: 600; color: var(--accent-text)">Change brand roles</a>
      </${RailSection}>

      <${RailSection} id="sources" title="Sources" extra=${html`<span style="padding: 2px 8px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 11px; font-weight: 700; white-space: nowrap">${f.channels.length || allSources} of ${allSources}</span>`}>
        ${f.channels.length ? html`<button type="button" onClick=${() => set({ channels: [] })} style="align-self: flex-start; background: transparent; border: 0; color: var(--accent-text); font-size: 12px; font-weight: 600; padding: 0">Select all sources</button>` : null}
        ${SRC_GROUPS.map(([name, ids]) => html`<div role="group" aria-label=${name}>
          <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">${name}</div>
          <div style="display: flex; flex-wrap: wrap; gap: 6px">
            ${ids.map((id) => { const on = srcOn(id); return html`<button type="button" aria-pressed=${on} onClick=${() => toggleSrc(id)} style=${`height: 30px; padding: 0 10px 0 8px; border-radius: 999px; border: ${on ? '0' : '1px solid var(--border)'}; background: ${on ? 'var(--cta-soft)' : 'transparent'}; color: ${on ? 'var(--accent-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 5px`}>${on ? html`<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>` : null}${CHANNELS[id]}</button>`; })}
          </div>
        </div>`)}
      </${RailSection}>

      <${RailSection} id="categorization" title="Categorization" defaultOpen=${true} extra=${f.sentiment !== 'all' || f.media.length ? html`<span style="padding: 2px 8px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 11px; font-weight: 700">${[f.sentiment !== 'all' ? t[f.sentiment] : '', f.media.length ? `${f.media.length} media` : ''].filter(Boolean).join(' · ')}</span>` : null}>
        <div role="group" aria-label=${t.sentiment}>
          <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">${t.sentiment}</div>
          <div style="display: flex; flex-wrap: wrap; gap: 6px">
            ${[['positive', 'var(--pos-text)'], ['negative', 'var(--neg-text)'], ['neutral', 'var(--neu-text)']].map(([k, c]) => html`<button type="button" aria-pressed=${f.sentiment === k} onClick=${() => set({ sentiment: f.sentiment === k ? 'all' : k })} style=${`height: 30px; padding: 0 12px; border-radius: 999px; border: 1px solid ${f.sentiment === k ? c : 'var(--border)'}; background: ${f.sentiment === k ? SENT_TONE[k][0] : 'transparent'}; color: ${c}; font-size: 12px; font-weight: 600`}>${t[k]}</button>`)}
          </div>
        </div>
        <div role="group" aria-label="Media type">
          <div style="font-size: 12px; color: var(--muted); margin: 12px 0 6px">Media type</div>
          <div style="display: flex; flex-wrap: wrap; gap: 6px">
            ${[['photo', 'Photos'], ['video', 'Videos'], ['text', 'Text only']].map(([k, l]) => { const on = f.media.includes(k); return html`<button type="button" aria-pressed=${on} onClick=${() => set({ media: on ? f.media.filter((x) => x !== k) : [...f.media, k] })} style=${`height: 30px; padding: 0 12px; border-radius: 999px; border: 1px solid ${on ? 'var(--accent-text)' : 'var(--border)'}; background: ${on ? 'var(--cta-soft)' : 'transparent'}; color: ${on ? 'var(--accent-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`}>${l}</button>`; })}
          </div>
        </div>
        ${ownTags.length ? html`<div role="group" aria-label="Your tags">
          <div style="font-size: 12px; color: var(--muted); margin-bottom: 6px">Your tags</div>
          <div style="display: flex; flex-wrap: wrap; gap: 6px">${ownTags.map((x) => { const on = f.tag === x.id; return html`<button type="button" aria-pressed=${on} onClick=${() => set({ tag: on ? '' : x.id })} style=${`height: 30px; padding: 0 12px; border-radius: 999px; border: 1px solid ${on ? 'var(--accent-text)' : 'var(--border)'}; background: ${on ? 'var(--cta-soft)' : 'transparent'}; color: ${on ? 'var(--accent-text)' : 'var(--muted)'}; font-size: 12px; font-weight: 600`}>${x.name}</button>`; })}</div>
        </div>` : null}
      </${RailSection}>

      <${RailSection} id="aitags" title="AI tags" extra=${f.ai.length ? html`<span style="padding: 2px 8px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 11px; font-weight: 700">${f.ai.length}</span>` : null}>
        <${AiTagFilter} range=${range} campaignIds=${campaignIds} value=${f.ai} onChange=${(ai) => set({ ai })} />
      </${RailSection}>
      ${data ? html`<div style="text-align: center; font-size: 12px; color: var(--label)">${fmtN(data.total)} ${data.total === 1 ? 'entry' : 'entries'}</div>` : null}
    </aside>` : html`<button type="button" class="glass rail-float rail-collapsed" aria-expanded="false" aria-label=${`Open filters${active ? `, ${active} active` : ''}`} onClick=${() => setRailOpen(true)} style="flex: none; width: 52px; min-height: 220px; border-radius: 22px; border-color: var(--cta-soft); color: var(--text); padding: 14px 0; display: flex; flex-direction: column; align-items: center; gap: 12px; position: sticky; top: 16px">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18M13 9l2 3-2 3"/></svg>
      <span style="writing-mode: vertical-rl; font-size: 13px; font-weight: 600; letter-spacing: 0.01em">Filter${active ? html` <span style="color: var(--accent-text)">· ${active} active</span>` : ''}</span>
    </button>`}

    <section aria-label=${t.mentions} class=${openM && view === 'list' ? 'beside' : ''} style="flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 14px">
      <div class="glass" style="border-radius: 20px; padding: 16px 18px; display: flex; flex-wrap: wrap; align-items: center; gap: 14px 22px; background: var(--hero)">
        <div>
          <div style="font-size: 13px; color: var(--muted)">${rangeLbl}</div>
          <div style="font-family: var(--font-d); font-weight: 700; font-size: 32px; letter-spacing: -0.03em; line-height: 1.1; font-variant-numeric: tabular-nums">${data ? fmtN(data.total) : '–'}</div>
        </div>
        <div style="flex: 0 1 230px; min-width: 180px">
          <div style="font-size: 12px; color: var(--muted)">Sentiment · all ${data ? fmtN(data.total) : '–'} mentions</div>
          <div role="img" aria-label=${`${pageSent.positive} positive, ${pageSent.neutral} neutral, ${pageSent.negative} negative`} style="display: flex; gap: 2px; height: 10px; border-radius: 999px; overflow: hidden; margin-top: 7px; background: var(--track)">
            ${pageSent.positive ? html`<span style=${`background: var(--pos); flex: ${pageSent.positive} 0 0`}></span>` : null}
            ${pageSent.neutral ? html`<span style=${`background: var(--neu); flex: ${pageSent.neutral} 0 0`}></span>` : null}
            ${pageSent.negative ? html`<span style=${`background: var(--neg); flex: ${pageSent.negative} 0 0`}></span>` : null}
          </div>
          <div style="display: flex; gap: 12px; margin-top: 6px; font-size: 12px; font-variant-numeric: tabular-nums">
            <span style="color: var(--pos-text); font-weight: 600">${fmtN(pageSent.positive)} positive</span>
            <span style="color: var(--neu-text)">${fmtN(pageSent.neutral)} neutral</span>
            <span style="color: var(--neg-text); font-weight: 600">${fmtN(pageSent.negative)} negative</span>
            ${pageSent.unscored ? html`<span style="color: var(--label)">${fmtN(pageSent.unscored)} unscored</span>` : null}
          </div>
        </div>
        <div role="group" aria-label="Channel" style="flex: 1 1 420px; min-width: 0; display: flex; flex-wrap: wrap; gap: 6px">
          ${[['all', 'All', totalAll], ...Object.keys(counts).map(Number).sort((a, b) => counts[b] - counts[a]).map((id) => [id, CHANNELS[id], counts[id]])].map(([k, l, n]) => {
            const on = String(f.channel) === String(k);
            return html`<button type="button" aria-pressed=${on} onClick=${() => set({ channel: k })} style=${`height: 32px; padding: 0 14px; border-radius: 999px; border: 0; background: ${on ? 'var(--pill-bg)' : 'var(--chip)'}; color: ${on ? 'var(--pill-text)' : 'var(--muted)'}; font-size: 13px; font-weight: ${on ? 600 : 500}`}>${l} <span style="opacity: .75; font-variant-numeric: tabular-nums">${fmtN(n)}</span></button>`;
          })}
        </div>
      </div>

      ${f.at || fromUrl.q && f.q === fromUrl.q ? html`<div role="status" style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 4px; font-size: 13px; color: var(--muted)">
        <span>Opened from the dashboard:</span>
        ${f.at ? html`<span style="display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 6px 0 12px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-weight: 600">Only ${atLabel}<button type="button" aria-label="Remove the time filter" onClick=${() => set({ at: '' })} style="width: 22px; height: 22px; border-radius: 999px; border: 0; background: transparent; color: inherit; font-size: 15px; line-height: 1">×</button></span>` : null}
        ${fromUrl.q && f.q === fromUrl.q ? html`<span style="display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 6px 0 12px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-weight: 600; max-width: 100%"><span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${/^"[^"]+"$/.test(f.q) ? 'Posts with' : 'Posts with any of:'} ${f.q}</span><button type="button" aria-label="Remove the search" onClick=${() => { setQDraft(''); set({ q: '' }); }} style="flex: none; width: 22px; height: 22px; border-radius: 999px; border: 0; background: transparent; color: inherit; font-size: 15px; line-height: 1">×</button></span>` : null}
      </div>` : null}
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 0 4px">
        ${rows.length ? html`<label style="display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); margin-right: 6px"><input type="checkbox" checked=${allSel} onChange=${() => setSel(allSel ? [] : rows.map((m) => m.id))} style="width: 16px; height: 16px; margin: 0; accent-color: var(--cta)" />Select all</label>` : null}
        <span class="glass" style=${glassBtn}><span style="color: var(--label)">Sort by</span> ${{ newest: 'Time', oldest: 'Time', reach: 'Reach', engagement: 'Engagement', confidence_low: 'Sentiment confidence', confidence_high: 'Sentiment confidence' }[f.sort]} ${CHEV}
          <select aria-label="Sort by" value=${f.sort === 'oldest' ? 'newest' : f.sort === 'confidence_high' ? 'confidence_low' : f.sort} onChange=${(e) => set({ sort: e.currentTarget.value })} style=${selectOverlay}><option value="newest">Time</option><option value="reach">Reach</option><option value="engagement">Engagement</option><option value="confidence_low">Sentiment confidence</option></select></span>
        ${f.sort.startsWith('confidence') ? html`<button type="button" class="glass" onClick=${() => set({ sort: f.sort === 'confidence_low' ? 'confidence_high' : 'confidence_low' })} title="Lowest first shows the labels most worth checking" style=${glassBtn}>${f.sort === 'confidence_low' ? 'Lowest first' : 'Highest first'} ${CHEV}</button>` : null}
        ${f.sort === 'newest' || f.sort === 'oldest' ? html`<button type="button" class="glass" onClick=${() => set({ sort: f.sort === 'newest' ? 'oldest' : 'newest' })} style=${glassBtn}>${f.sort === 'newest' ? 'Newest' : 'Oldest'} ${CHEV}</button>` : null}
        ${inf.total > inf.startTotal ? html`<button type="button" onClick=${() => { window.scrollTo(0, 0); reload(); }} style="margin-left: auto; height: 32px; padding: 0 14px; border-radius: 999px; border: 0; background: var(--cta-soft); color: var(--accent-text); font-size: 12px; font-weight: 700">${fmtN(inf.total - inf.startTotal)} new · Show newest</button>` : null}
      </div>
      <${SelectionBar} posts=${rows.filter((m) => sel.includes(m.id))} actions=${actions} onNoise=${noise} onExclude=${() => setExMany(rows.filter((m) => sel.includes(m.id)))} onClear=${() => setSel([])} />

      ${error ? html`<${ErrorBox} error=${error} onRetry=${reload} />` : loading && inf.fresh && f.q ? html`<${Searching} q=${f.q} range=${range} onCancel=${() => { inf.cancel(); setQDraft(''); set({ q: '' }); }} />` : loading && !data ? html`<${Loading} />` : !rows.length ? html`<${Empty} title=${t.noData} body="Change the filters, the period or the campaigns." />` : view === 'gallery' ? html`<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); gap: 14px">${rows.map((m) => html`<${GalleryCard} m=${m} q=${f.q} tq=${tagQ} on=${m.id === openId} onPick=${() => openPost(m.id === openId ? null : m.id)} checked=${sel.includes(m.id)} onCheck=${() => toggle(m.id)} onSentiment=${setSentFor} />`)}</div>` : rows.map((m) => {
        const tone = SENT_TONE[m.sentiment] || SENT_TONE.null;
        const camps = campsOf(m, campaigns);
        // Clicking a row (not one of its links, buttons or the checkbox) opens it in the detail panel.
        const pick = (e) => { if (e.target.closest('a, button, input, select, label, [role=menu]')) return; openPost(m.id === openId ? null : m.id); };
        return html`<article class="glass row" tabindex="0" aria-current=${m.id === openId ? 'true' : null} onClick=${pick} onKeyDown=${(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openPost(m.id === openId ? null : m.id); }} style=${`border-radius: 20px; padding: 16px; display: flex; flex-wrap: wrap; gap: 14px 18px; align-items: flex-start; cursor: pointer; ${m.id === openId ? 'outline: 2px solid var(--accent-text);' : sel.includes(m.id) ? 'outline: 1px solid var(--accent-text);' : ''}`}>
          <input type="checkbox" aria-label=${`Select post by ${m.author}`} checked=${sel.includes(m.id)} onChange=${() => toggle(m.id)} style="width: 16px; height: 16px; margin: 3px 0 0; accent-color: var(--cta)" />
          <div style="flex: 999 1 320px; min-width: 0; display: flex; flex-direction: column; gap: 7px">
            <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; font-size: 12px; color: var(--label)">
              <${Avatar} name=${m.author} channelId=${m.channelId} src=${m.avatar} size=${24} />
              <span style="font-size: 13px; font-weight: 700; color: var(--text)">${m.author}</span>
              ${m.handle ? html`<span>${m.handle}</span>` : null}
              <span style="display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 500">${CH_ICON[m.channelId] || null}${m.channel}</span>
              <${LangTag} m=${m} /><${FollowBadge} m=${m} />
              <span style="margin-left: auto; font-variant-numeric: tabular-nums"><${PostTime} at=${m.publishedAt} tz=${tz} none="No time" /></span>
            </div>
            ${m.title ? html`<button type="button" onClick=${() => openPost(m.id === openId ? null : m.id)} style="padding: 0; border: 0; background: transparent; text-align: left; font: inherit; font-size: 15px; font-weight: 700; line-height: 1.35; color: var(--text)"><${Highlight} text=${m.title} q=${f.q} /></button>` : null}
            <p style="margin: 0; font-size: 13px; line-height: 1.6; color: var(--muted); white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden"><${Highlight} text=${m.text} q=${f.q} /></p>
            ${safeUrl(m.url) ? html`<a href=${safeUrl(m.url)} target="_blank" rel="noopener noreferrer" style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--info-text); min-width: 0">
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex: none"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>
              <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${m.url}</span></a>` : null}
            ${m.type || m.ownTags || m.aiTags ? html`<div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px">${m.type ? html`<span style="padding: 3px 10px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 600">${m.type}</span>` : null}${(m.ownTags || []).map((x) => html`<span style="padding: 3px 10px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 11px; font-weight: 700">${x}</span>`)}<${AiTags} m=${m} max=${5} q=${tagQ} /></div>` : null}
          </div>
          <div style="flex: 0 0 184px; display: flex; flex-direction: column; gap: 10px">
            <div>
              <div style="font-size: 11px; color: var(--label); margin-bottom: 4px">Campaign</div>
              <div style="display: flex; flex-wrap: wrap; gap: 4px">${camps.slice(0, 2).map((c) => html`<${CampTag} c=${c} />`)}${camps.length > 2 ? html`<span title=${camps.slice(2).map((c) => c.name).join(', ')} style="padding: 3px 8px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 12px; font-weight: 600">+${camps.length - 2}</span>` : null}</div>
            </div>
            <div>
              <div style="font-size: 11px; color: var(--label); margin-bottom: 4px">${t.sentiment}</div>
              <${SentimentButton} m=${m} t=${t} onOpen=${setSentFor} style=${`height: 32px; padding: 0 10px 0 12px; border-radius: 999px; background: ${tone[0]}; color: ${tone[1]}; font-size: 12px; font-weight: 700`} />
            </div>
          </div>
          <dl style="flex: 1 1 264px; max-width: 300px; margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 8px; border-left: 1px solid var(--border); padding-left: 16px; box-sizing: border-box">
            ${metricsFor(m).map(([k, val]) => html`<div style="min-width: 0"><dd style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 15px; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis" title=${val}>${val}</dd><dt style="font-size: 11px; color: var(--label)">${k}</dt></div>`)}
          </dl>
          <div class="row-acts">
            <button type="button" aria-label=${`View details of post by ${m.author}`} title="View details" aria-pressed=${m.id === openId} onClick=${() => openPost(m.id === openId ? null : m.id)} style=${`width: 36px; height: 36px; border-radius: 999px; border: 1px solid ${m.id === openId ? 'var(--accent-text)' : 'var(--border)'}; background: ${m.id === openId ? 'var(--cta-soft)' : 'transparent'}; color: ${m.id === openId ? 'var(--accent-text)' : 'var(--muted)'}; display: inline-flex; align-items: center; justify-content: center`}>${ICONS.detail}</button>
            <button type="button" aria-label=${`Mark post by ${m.author} as noise`} title="Mark Noise" onClick=${() => noise([m.id])} style="width: 36px; height: 36px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--muted); display: inline-flex; align-items: center; justify-content: center">${ICONS.noise}</button>
            <button type="button" aria-label=${`More actions for post by ${m.author}`} aria-haspopup="menu" aria-expanded=${menu?.m.id === m.id} onClick=${(e) => setMenu(menu?.m.id === m.id ? null : { m, at: e.currentTarget })} style="width: 36px; height: 36px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--muted); display: inline-flex; align-items: center; justify-content: center"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg></button>
          </div>
        </article>`;
      })}

      ${data && rows.length && !(inf.loading && inf.fresh && f.q) ? html`<${Sentinel} active=${inf.page < inf.pages && !inf.loading && !inf.error} dep=${rows.length} onVisible=${inf.more} />
        <div role="status" style="display: flex; justify-content: center; align-items: center; gap: 10px; padding: 8px; font-size: 13px; color: var(--muted)">
          ${inf.loading ? html`<span class="spinner" aria-hidden="true" style="width: 16px; height: 16px"></span>Loading more…`
            : inf.error ? html`<span style="color: var(--neg-text)">Couldn't load more.</span><button type="button" class="btn btn-sm" onClick=${inf.retry}>Try again</button>`
            : inf.page < inf.pages ? html`<button type="button" class="btn btn-sm" onClick=${inf.more}>Load more</button>`
            : rows.length >= data.total ? html`<span>All ${fmtN(data.total)} mentions loaded</span>`
            : html`<span>${fmtN(rows.length)} of ${fmtN(data.total)} loaded. ${fmtN(data.total - rows.length)} newer ${data.total - rows.length === 1 ? 'mention' : 'mentions'} arrived while you scrolled.</span><button type="button" class="btn btn-sm" onClick=${() => { window.scrollTo(0, 0); reload(); }}>Show newest</button>`}
        </div>` : null}
      ${data?.meta?.complete && data.meta.syncedAt ? html`<p style="margin: 0; font-size: 12px; color: var(--label)">Data: DXT360 My Data, synced ${new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(data.meta.syncedAt))} ${tz === 'Asia/Jakarta' ? 'WIB' : tz}.</p>` : null}
    </section>
    ${openM ? html`<${Detail} m=${openM} q=${f.q} tq=${tagQ} onClose=${() => openPost(null)} onNoise=${() => { noise([openM.id]); openPost(null); }} onExclude=${() => setExFor(openM)} actions=${actions} rev=${rev} onSentiment=${setSentFor} />` : null}
  </div>
  ${menu ? html`<${RowMenu} at=${menu.at} label=${`Actions for post by ${menu.m.author}`} items=${menuItems(menu.m)} onClose=${() => setMenu(null)} />` : null}
  ${actions.dialog}
  ${exMany ? html`<${ExcludeManyDialog} posts=${exMany} onClose=${() => setExMany(null)} onDone=${afterExcludeMany} />` : null}
  ${exFor ? html`<${ExcludeDialog} mention=${exFor} onClose=${() => setExFor(null)} onDone=${afterExclude} />` : null}
  ${sentFor ? html`<${SentimentDialog} m=${sentFor} onClose=${() => setSentFor(null)} onSaved=${(s, verified) => { inf.patch(new Map([[sentFor.id, { sentiment: s, verified: verified || undefined }]])); setRev((n) => n + 1); }} />` : null}`;
}
