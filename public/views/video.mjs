// Video: what is said in a video (the block in a post's detail panel), and the Video news page, which lists the
// videos of the news programmes chosen in Setup with their summaries and a written briefing.
import { html, useApp, useData, qs, api, fmtN, fmtCredits, creditsNumber, useState, useEffect, useRef, safeUrl, SENT_TONE, summaryText } from '../lib.mjs';
import { Loading, ErrorBox, Empty, DataNote, CampTag, PostTime, LangTag } from '../components.mjs';
import { FilterBar, DashTabs } from '../header.mjs';
import { runPool } from '../pool.mjs';
import { ConfirmDialog } from './postactions.mjs';
import { render } from 'preact';

// Draws its children at the end of the page: the detail panel's glass effect makes position: fixed relative to the
// panel, so a dialog drawn inside it would sit far down the page instead of over it.
function Portal({ children }) {
  const el = useRef(null);
  if (!el.current) el.current = document.createElement('div');
  useEffect(() => { document.body.appendChild(el.current); return () => { render(null, el.current); el.current.remove(); }; }, []);
  useEffect(() => { render(children, el.current); });
  return null;
}

const SITE = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', file: 'X' };
const H1 = 'margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 36px; letter-spacing: -0.025em; line-height: 1.15';
const H2 = 'margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.02em';
const CARD = 'border-radius: 20px; padding: 18px; min-width: 0; display: flex; flex-direction: column; gap: 12px';
const LABEL = 'font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--label)';
const chip = (tone) => { const c = SENT_TONE[tone] || SENT_TONE.null; return `padding: 2px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: ${c[0]}; color: ${c[1]}; white-space: nowrap`; };
const cents = (n) => (n < 0.01 ? 'under 1 credit' : fmtCredits(n));
const SUMMARISE_PARALLEL = 3; // videos worked on together by "Summarise all"

// The summary of one analysed video: paragraph, key points, what is said about monitored campaigns, topics.
function Summary({ s, t, campaigns = [], compact = false }) {
  const byId = new Map(campaigns.map((c) => [c.id, c]));
  return html`<div style="display: flex; flex-direction: column; gap: 10px; min-width: 0">
    <p style="margin: 0; font-size: 14px; line-height: 1.6; overflow-wrap: anywhere">${summaryText(s.summary)} <span style=${chip(s.tone)}>${t[s.tone] || s.tone} tone</span></p>
    ${s.mentions.length ? html`<div style="display: flex; flex-direction: column; gap: 6px">
      <div style=${LABEL}>About your campaigns</div>
      ${s.mentions.map((x) => html`<div style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; font-size: 13px; line-height: 1.5">
        ${byId.get(x.campaignId) ? html`<${CampTag} c=${byId.get(x.campaignId)} />` : html`<b>${x.name}</b>`}
        <span style=${chip(x.sentiment)}>${t[x.sentiment] || x.sentiment}</span>
        <span style="flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere">${x.said}${x.at ? html` <span style="color: var(--label); font-variant-numeric: tabular-nums">at ${x.at}</span>` : null}</span>
      </div>`)}
    </div>` : null}
    ${!compact && s.keyPoints.length ? html`<div><div style=${LABEL}>Key points</div><ul style="margin: 6px 0 0; padding-left: 18px; font-size: 13px; line-height: 1.55">${s.keyPoints.map((k) => html`<li style="overflow-wrap: anywhere">${summaryText(k)}</li>`)}</ul></div>` : null}
    ${s.topics.length ? html`<div style="display: flex; flex-wrap: wrap; gap: 6px">${s.topics.map((k) => html`<span style="padding: 2px 10px; border-radius: 999px; background: var(--chip); color: var(--muted); font-size: 11px; font-weight: 600">${k}</span>`)}</div>` : null}
  </div>`;
}

// Download the post's video to this computer: what would be saved is read from the platform first and shown in a
// confirmation; the file then comes through the server (videodl.mjs) as a normal browser download.
const clock = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`; };
function VideoDownload({ m }) {
  const [state, setState] = useState(null); // null | 'checking' | { info } | 'started'
  const [err, setErr] = useState(null);
  useEffect(() => { setState(null); setErr(null); }, [m.id]);
  const check = async () => {
    setState('checking'); setErr(null);
    try {
      const info = await api(`/api/video/${encodeURIComponent(m.id)}/download-info`);
      if (!info.available) { setErr(info.reason); setState(null); } else if (info.tooBig) { setErr(`The video is about ${Math.round(info.sizeBytes / 1e6)} MB, more than the ${info.maxMb} MB download limit.`); setState(null); } else setState({ info });
    } catch (e) { setErr(e.message); setState(null); }
  };
  const go = () => {
    const a = document.createElement('a');
    a.href = `/api/video/${encodeURIComponent(m.id)}/download?confirm=1`; a.download = state.info.file;
    document.body.appendChild(a); a.click(); a.remove();
    setState('started');
  };
  const i = state?.info;
  const facts = i ? [i.platform, i.duration ? clock(i.duration) : null, i.height ? `${i.height}p` : null, i.sizeBytes ? `about ${(i.sizeBytes / 1e6).toFixed(1)} MB` : 'size not given by the platform'].filter(Boolean).join(' · ') : '';
  return html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-size: 12px">
    <button type="button" class="btn btn-sm" disabled=${state === 'checking'} onClick=${check}>${state === 'checking' ? html`<span class="spinner" aria-hidden="true" style="width: 12px; height: 12px"></span> Checking the video…` : 'Download video'}</button>
    ${state === 'started' ? html`<span role="status" style="color: var(--muted)">Download started: your browser shows its progress.</span>` : null}
    ${err ? html`<span role="alert" style="color: var(--neg-text); flex: 1 1 200px; overflow-wrap: anywhere">${err}</span>` : null}
    ${i ? html`<${Portal}><${ConfirmDialog} title="Download this video?" text=${`${i.title ? `“${i.title}”` : 'This video'} will be saved to this computer as ${i.file}.`} yes="Download" onYes=${go} onClose=${() => setState(null)}>
      <p style="margin: 0; font-size: 13px; color: var(--text)">${facts}</p>
      <p style="margin: 0; font-size: 12px; line-height: 1.5; color: var(--muted)">It comes from ${i.platform} as it is now. Check that you may keep it: the platform's terms may not allow downloading.</p>
    </${ConfirmDialog}></${Portal}>` : null}
  </div>`;
}

// In a post's detail panel: analyse on request, then show the saved result.
export function VideoAnalysis({ m }) {
  const { lang, t, campaigns } = useApp();
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(false);
  const kind = m.media?.video?.kind;
  useEffect(() => {
    setD(null); setErr(null); setBusy(false); setOpen(false);
    if (!kind) return undefined;
    let live = true;
    api(`/api/video/${encodeURIComponent(m.id)}?${qs({ lang })}`).then((r) => { if (live) setD(r); }).catch(() => {});
    return () => { live = false; };
  }, [m.id, lang]);
  if (!kind) return null;
  const box = 'flex: none; border-radius: 16px; background: var(--surface2); border: 1px solid var(--border); padding: 14px; display: flex; flex-direction: column; gap: 10px; min-width: 0';
  if (!d) return html`<div style=${box}><${Loading} label="Checking the video" /></div>`;
  if (!d.supported) return html`<div style=${`${box}; font-size: 12px; color: var(--muted)`}><div style=${LABEL}>What is said in the video</div>Not available for ${SITE[kind] || 'this platform'}: it does not give out the video file, so the sound cannot be analysed here. YouTube and X videos can.${kind !== 'youtube' ? html`<${VideoDownload} m=${m} />` : null}</div>`;
  const run = async (refresh) => {
    setBusy(true); setErr(null);
    try { setD(await api(`/api/ai/video/${encodeURIComponent(m.id)}`, { method: 'POST', body: { lang, refresh } })); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const a = d.analysis;
  return html`<section aria-label="What is said in the video" style=${box}>
    <div style="display: flex; align-items: center; gap: 8px">
      <div style=${`${LABEL}; flex: 1`}>What is said in the video</div>
      ${a ? html`<span style="font-size: 11px; color: var(--label)">${[a.language, a.length].filter(Boolean).join(' · ')}</span>` : null}
    </div>
    ${kind !== 'youtube' ? html`<${VideoDownload} m=${m} />` : null}
    ${busy ? html`<p role="status" style="margin: 0; font-size: 13px; color: var(--muted)"><span class="spinner" style="display: inline-block; vertical-align: -2px; width: 12px; height: 12px"></span> Listening to the video and writing it up. A few minutes of video take about half a minute.</p>`
    : !a ? html`
      ${d.error ? html`<p style="margin: 0; font-size: 12px; color: var(--muted)">An earlier try could not read this video. You can try again.</p>` : null}
      <button type="button" class="btn btn-cta" style="align-self: flex-start" onClick=${() => run(false)}>Analyse Video</button>`
    : !a.speech ? html`<p style="margin: 0; font-size: 13px; color: var(--muted)">Nobody speaks in this video${a.transcript ? html` (${a.transcript.replace(/^\[[\d:]+\]\s*/, '').slice(0, 120)})` : ''}.</p>`
    : html`
      ${a.summary ? html`<${Summary} s=${a.summary} t=${t} campaigns=${campaigns} />` : html`<button type="button" class="btn btn-cta" style="align-self: flex-start" onClick=${() => run(false)}>Write the summary in this language</button>`}
      <div>
        <button type="button" aria-expanded=${open} onClick=${() => setOpen(!open)} style="padding: 0; border: 0; background: none; color: var(--accent-text); font-size: 12px; font-weight: 700">${open ? 'Hide' : 'Show'} what was said${a.partial ? ' (cut off: long video)' : ''}</button>
        ${open ? html`<div style="margin-top: 8px; max-height: 320px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; font-size: 13px; line-height: 1.55">${a.transcript.split('\n').map((line) => { const x = line.match(/^\[([\d:]+)\]\s*(.*)$/); return html`<div style="display: flex; gap: 8px"><span style="flex: none; width: 44px; color: var(--label); font-variant-numeric: tabular-nums">${x ? x[1] : ''}</span><span style="min-width: 0; overflow-wrap: anywhere">${x ? x[2] : line}</span></div>`; })}</div>` : null}
      </div>
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 11px; color: var(--label)">
        <span>Written by AI from the sound of the video; names and figures can be misheard and times are approximate. Cost ${cents(a.costUsd)}.</span>
        <button type="button" onClick=${() => run(true)} style="padding: 0; border: 0; background: none; color: var(--accent-text); font-size: 11px; font-weight: 700">Analyse again</button>
      </div>`}
    ${err ? html`<p role="alert" style="margin: 0; font-size: 12px; color: var(--neg-text)">${err}</p>` : null}
  </section>`;
}

const STATE = { none: ['Not summarised', null], transcribed: ['Summary missing in this language', null], done: ['Summarised', 'positive'], 'no-speech': ['No speech', null], unreadable: ['Could not be read', 'negative'] };

export function VideoNews() {
  const { campaignIds, campaigns, range, lang, t, tz, notify } = useApp();
  const r = ['today', '7d', '30d'].includes(range) ? range : 'today';
  const v = useData(`/api/video-news?${qs({ campaigns: campaignIds, range: r, lang })}`);
  const [digest, setDigest] = useState(null);
  const [dBusy, setDBusy] = useState(false);
  const [job, setJob] = useState(null); // { done, total }
  const [busyId, setBusyId] = useState(null);
  const stop = useRef(false);
  const d = v.data;
  // The saved briefing for this exact set of summaries, if one was written before (no AI call).
  const sig = d ? `${r}|${lang}|${campaignIds.join(',')}|${d.counts.summarised}` : '';
  useEffect(() => {
    setDigest(null);
    if (!d || !d.counts.summarised) return undefined;
    let live = true;
    api('/api/ai/video-news/digest', { method: 'POST', body: { range: r, campaigns: campaignIds, lang, peek: true } }).then((x) => { if (live && x.text) setDigest(x); }).catch(() => {});
    return () => { live = false; };
  }, [sig]);
  // While automatic summaries are working through today's videos, refresh.
  useEffect(() => { if (!d?.auto?.enabled || !d.auto.running) return undefined; const id = setTimeout(v.reload, 6000); return () => clearTimeout(id); }, [d]);

  const head = html`<h1 style=${H1}>Video news</h1><${DashTabs} current="/dashboards/video-news" />`;
  if (v.error) return html`${head}<${ErrorBox} error=${v.error} onRetry=${v.reload} />`;
  if (!d) return html`${head}<${FilterBar} /><${Loading} />`;
  const waiting = d.videos.filter((x) => x.state === 'none' || x.state === 'transcribed');
  const one = async (id) => { await api(`/api/ai/video/${encodeURIComponent(id)}`, { method: 'POST', body: { lang } }); };
  const summarise = async (id) => { setBusyId(id); try { await one(id); } catch (e) { notify({ msg: e.message }); } finally { setBusyId(null); v.reload(); } };
  // Three videos at a time: each worker takes the next video as soon as it is free, so one long video does not
  // hold the others up. Stop, a used-up allowance, a rate limit or a missing key ends all three.
  const all = async () => {
    stop.current = false;
    const total = waiting.length;
    setJob({ done: 0, total });
    let done = 0, failed = 0;
    await runPool(waiting, SUMMARISE_PARALLEL, async (x) => {
      try { await one(x.id); } catch (e) { failed++; if ((e.status === 402 || e.status === 429 || e.status === 503) && !stop.current) { stop.current = true; notify({ msg: e.message }); } }
      done++; setJob({ done, total });
    }, () => stop.current);
    setJob(null); v.reload();
    notify({ msg: `${fmtN(done - failed)} ${done - failed === 1 ? 'video' : 'videos'} summarised${failed ? `, ${fmtN(failed)} could not be read` : ''}.` });
  };
  const writeDigest = async (refresh) => { setDBusy(true); try { setDigest(await api('/api/ai/video-news/digest', { method: 'POST', body: { range: r, campaigns: campaignIds, lang, refresh } })); } catch (e) { notify({ msg: e.message }); } finally { setDBusy(false); } };
  const kpi = (label, n, sub) => html`<div class="glass" style="flex: 1 1 150px; min-width: 0; border-radius: 18px; padding: 14px 16px"><div style="font-size: 12px; color: var(--muted)">${label}</div><div style="font-family: var(--font-d); font-weight: 700; font-size: 26px; letter-spacing: -0.03em; font-variant-numeric: tabular-nums">${fmtN(n)}</div>${sub ? html`<div style="font-size: 11px; color: var(--label)">${sub}</div>` : null}</div>`;
  const byId = new Map(campaigns.map((c) => [c.id, c]));

  return html`${head}
  <${FilterBar} />
  ${d.meta && !d.meta.complete ? html`<${DataNote} meta=${d.meta} onPoll=${v.reload} />` : null}
  ${!d.programmes.length ? html`<${Empty} title="No news programmes chosen yet" body="Pick the YouTube news programmes to follow. Their videos that match your campaigns are listed here and can be summarised."><a class="btn btn-cta" href="/setup#video-news">Choose programmes in Setup</a></${Empty}>` : html`
  <div style="display: flex; flex-wrap: wrap; gap: 12px">
    ${kpi('Videos from your programmes', d.counts.videos, `${fmtN(d.byProgramme.length)} of ${fmtN(d.programmes.length)} programmes had a matching video`)}
    ${kpi('Summarised', d.counts.summarised)}
    ${kpi('Waiting', d.counts.waiting)}
    ${kpi('No speech or unreadable', d.counts.noSpeech + d.counts.unreadable, d.counts.unreadable ? `${fmtN(d.counts.unreadable)} could not be read` : null)}
  </div>
  <p role="status" style="margin: 0; font-size: 12px; line-height: 1.5; color: var(--muted)">
    ${d.auto.enabled ? html`Automatic summaries are on for today's videos (${fmtCredits(d.auto.spentUsd)} of your AI credits used)${d.auto.capReached ? '; your AI credits are used up, so they are paused' : d.auto.error ? html`; <span style="color: var(--neg-text)">stopped: ${d.auto.error}</span>` : d.auto.running ? '; working now' : ''}.` : 'Automatic summaries are off; videos are summarised when you ask.'}
    ${' '}<a href="/setup#video-news" style="color: var(--accent-text); font-weight: 600">Programmes and automatic summaries</a>
  </p>

  <section class="glass" aria-label="Briefing" style=${CARD}>
    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
      <div style="flex: 1; min-width: 200px"><h2 style=${H2}>Briefing</h2><p style="margin: 3px 0 0; font-size: 13px; color: var(--muted)">What the programmes said, written from the ${fmtN(d.counts.summarised)} summarised ${d.counts.summarised === 1 ? 'video' : 'videos'}</p></div>
      ${d.counts.summarised ? html`<button type="button" class="btn ${digest ? '' : 'btn-cta'}" disabled=${dBusy} onClick=${() => writeDigest(Boolean(digest))}>${dBusy ? 'Writing…' : digest ? 'Write again' : 'Write briefing'}</button>` : null}
    </div>
    ${digest ? html`<div style="display: flex; flex-direction: column; gap: 8px">${summaryText(digest.text).split(/\n+/).filter((x) => x.trim()).map((line) => (/^\s*[-•]\s+/.test(line) ? html`<div style="display: flex; gap: 8px; font-size: 14px; line-height: 1.6"><span aria-hidden="true" style="color: var(--accent-text)">•</span><span style="min-width: 0; overflow-wrap: anywhere">${line.replace(/^\s*[-•]\s+/, '')}</span></div>` : html`<p style="margin: 0; font-size: 14px; line-height: 1.65; overflow-wrap: anywhere">${line}</p>`))}
      <p style="margin: 0; font-size: 11px; color: var(--label)">Written by AI from ${fmtN(digest.videos)} video ${digest.videos === 1 ? 'summary' : 'summaries'}${digest.saved ? '; saved earlier' : ''}. Check the video before quoting it.</p></div>`
    : html`<p style="margin: 0; font-size: 13px; color: var(--muted)">${d.counts.summarised ? 'No briefing written for this set of videos yet. Writing one counts against the AI allowance (well under a cent).' : 'Summarise some videos first; the briefing is written from their summaries.'}</p>`}
  </section>

  <section class="glass" aria-label="Videos" style=${CARD}>
    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
      <div style="flex: 1; min-width: 200px"><h2 style=${H2}>Videos</h2><p style="margin: 3px 0 0; font-size: 13px; color: var(--muted)">Newest first. A video is listed once, even when it matches several campaigns.</p></div>
      ${job ? html`<span role="status" style="font-size: 13px; color: var(--muted)"><span class="spinner" style="display: inline-block; vertical-align: -2px; width: 12px; height: 12px"></span> ${fmtN(job.done)} of ${fmtN(job.total)}</span><button type="button" class="btn" onClick=${() => { stop.current = true; }}>Stop</button>`
        : waiting.length ? html`<button type="button" class="btn btn-cta" onClick=${all}>Summarise ${fmtN(waiting.length)} waiting</button>` : null}
    </div>
    ${waiting.length && !job ? html`<p style="margin: 0; font-size: 11px; color: var(--label)">Each video counts against the AI allowance, roughly a fifth of a credit per minute of video. Video lengths are not known before they are read.</p>` : null}
    ${!d.videos.length ? html`<${Empty} title="No videos from your programmes in this period" body="Try a longer period, or add programmes in Setup." />`
    : html`<div style="display: flex; flex-direction: column; gap: 12px">${d.videos.map((x) => { const st = STATE[x.state] || STATE.none; return html`<article style="display: flex; flex-wrap: wrap; gap: 14px; padding: 14px; border-radius: 16px; background: var(--surface2); border: 1px solid var(--border); min-width: 0">
        <a href=${safeUrl(x.url) || '#'} target="_blank" rel="noopener noreferrer" aria-label=${`Open on YouTube: ${x.title}`} style="flex: 0 0 168px; max-width: 100%; aspect-ratio: 16 / 9; border-radius: 12px; overflow: hidden; background: #000; display: block; position: relative">
          ${safeUrl(x.poster) ? html`<img src=${x.poster} alt="" loading="lazy" referrerpolicy="no-referrer" style="width: 100%; height: 100%; object-fit: cover" />` : null}
          ${x.length ? html`<span style="position: absolute; right: 6px; bottom: 6px; padding: 1px 6px; border-radius: 6px; background: rgba(5, 10, 22, .78); color: #fff; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums">${x.length}</span>` : null}
        </a>
        <div style="flex: 1 1 300px; min-width: 0; display: flex; flex-direction: column; gap: 8px">
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; color: var(--label)"><b style="color: var(--text)">${x.programme}</b>${x.publishedAt ? html`<${PostTime} at=${x.publishedAt} tz=${tz} />` : null}<${LangTag} m=${x} /><span style=${chip(st[1])}>${st[0]}</span>${x.campaigns.map((c) => (byId.get(c.id) ? html`<${CampTag} c=${byId.get(c.id)} />` : null))}</div>
          <h3 style="margin: 0; font-size: 15px; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere">${x.title || 'Untitled video'}</h3>
          ${x.summary ? html`<${Summary} s=${x.summary} t=${t} campaigns=${campaigns} compact=${true} />`
            : x.state === 'none' || x.state === 'transcribed' ? html`<button type="button" class="btn" style="align-self: flex-start" disabled=${Boolean(job) || busyId === x.id} onClick=${() => summarise(x.id)}>${busyId === x.id ? 'Listening…' : 'Summarise'}</button>`
            : x.state === 'unreadable' ? html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: var(--muted)">The video could not be read (private, removed, restricted or too long).<button type="button" class="btn" disabled=${Boolean(job) || busyId === x.id} onClick=${() => summarise(x.id)}>${busyId === x.id ? 'Listening…' : 'Try again'}</button></div>`
            : html`<p style="margin: 0; font-size: 12px; color: var(--muted)">Nobody speaks in this video.</p>`}
        </div>
      </article>`; })}</div>`}
  </section>`}`;
}
