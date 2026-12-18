// Guided tour of the main functions and what can be customised. It moves between pages, lights up one part at a time
// and explains it. Starts by itself once (first visit in this browser) and again from Help → Take the tour.
// Steps find their part on the page by what is already there (labels, roles), so the pages need no tour markup;
// a step whose part is not on screen is shown in the middle instead.
import { html, pref, useState, useEffect, useRef } from './lib.mjs';

const $ = (s) => document.querySelector(s);
const byText = (sel, re) => [...document.querySelectorAll(sel)].find((el) => re.test(el.textContent.trim()));
const label = (re) => [...document.querySelectorAll('header [aria-label], main [aria-label], body > * [aria-label]')].find((el) => re.test(el.getAttribute('aria-label')));

export const STEPS = [
  { path: '/', title: 'Welcome to DXT360', body: 'This short tour shows the main functions and what you can make your own. Use the arrow keys or the buttons; Esc ends it. You can take it again any time from Help.' },
  { path: '/', find: () => $('header nav'), title: 'Three places to work', body: 'Dashboards to see what is happening, My Data for every post, and Reports for decks to share. The Dashboards menu also lists dashboards you build yourself.' },
  { path: '/', find: () => $('[role=group][aria-label=Period]')?.parentElement, title: 'Period and campaigns', body: 'Pick today, 7 or 30 days, and which campaigns to include: your brand, competitors and topics. The choice carries over to every dashboard, list and export.' },
  { path: '/', find: () => byText('main section, main [role=region], main .glass', /^AI summary/)?.closest('section, [role=region], .glass'), title: 'AI summary', body: 'A short read of the period: what people talk about and how they feel, with the sentiment split. It is written from the posts on screen.' },
  { path: '/', find: () => $('main [role=tablist]'), title: 'Dashboards', body: 'Home, Key Influencers, Comparison with competitors, Entities (people, places, products) and Video news. Choose + New dashboard to build your own by describing what you want to see.' },
  { path: '/my-data', find: () => $('aside[aria-label=Filters]'), title: 'Filter your data', body: 'Search, sources, campaigns and categories narrow the list. Excluded accounts and Noise, the tabs above, keep posts you do not want out of every figure.' },
  { path: '/my-data', find: () => $('main article.row') || $('main article'), title: 'Every post', body: 'Click a post to see its details. Tick several to act on them together. The ⋮ menu updates engagements, retrieves comments, follows a post for 3 days, changes its sentiment, excludes its source or marks it as noise.' },
  { path: '/my-data', find: () => $('main .sent-btn'), title: 'Sentiment you can check', body: 'Click a sentiment to see why it was given, with the AI confidence. Change it when it is wrong: the post is then marked Human verified, everywhere. Sort by Sentiment confidence, lowest first, to check the doubtful ones.' },
  { path: '/my-data', find: () => byText('main button[aria-haspopup=menu]', /^Export/), title: 'Export', body: 'Take the list as Excel, CSV or PDF, or as an AI summary. Finished exports wait in Reports → Exports and in the notifications.' },
  { path: '/my-data', find: () => [label(/^AI credits/), label(/^Total data/)], title: 'Credits and data', body: 'AI credits show what is left for AI writing: summaries, the agent and reports. Total data shows how much of your plan the stored posts use.' },
  { path: '/my-data', find: () => label(/Sync now|Syncing/), title: 'Always up to date', body: 'New posts arrive from DXT360 every minute. Click here to fetch the newest right now; the page refreshes when they are in.' },
  { path: '/my-data', find: () => label(/^Notifications/), title: 'Notifications', body: 'Finished exports and reports appear here. The number shows how many are new since you last looked.' },
  { path: '/reports', find: () => $('main a[href="/reports/new"]'), title: 'Reports', body: 'Make a client-ready deck from a template or by asking the agent. Revise it by typing what to change, and keep a change for every report from then on. Download it as PDF, editable PowerPoint or Google Slides.' },
  { path: '/setup', find: () => $('main [role=list][aria-label="Setup functions"]'), title: 'Make it yours', body: 'Settings holds what you can customise: campaigns and brand roles, AI tagging and your own tags, Noise rules, your own sentiment instructions, the report template, webhooks and MCP, and the connection to DXT360.' },
  { path: '/setup', find: () => label(/^Account menu$/), title: 'Language and theme', body: 'Switch between English, Bahasa Indonesia, Bahasa Melayu and Thai, change between dark and light, or sign out.' },
  { path: '/setup', find: () => byText('button', /^Ask the agent$/), title: 'Ask the agent', body: 'Ask anything about your data in plain words: what is trending, why sentiment moved, or a draft for your team. It answers from the posts in your period.' },
  { path: '/', title: 'That’s the tour', body: 'You can take it again from Help (the ? button) whenever you like.' },
];

// Where the card goes: below the part if it fits, else above, else beside it; always inside the window.
function place(r, card) {
  const W = innerWidth, H = innerHeight, cw = Math.min(360, W - 24), ch = card?.offsetHeight || 220, gap = 14;
  if (!r) return { left: (W - cw) / 2, top: Math.max(12, (H - ch) / 2), width: cw };
  const left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), W - cw - 12);
  if (r.bottom + gap + ch <= H - 12) return { left, top: r.bottom + gap, width: cw };
  if (r.top - gap - ch >= 12) return { left, top: r.top - gap - ch, width: cw };
  const side = r.right + gap + cw <= W - 12 ? r.right + gap : Math.max(12, r.left - gap - cw);
  return { left: side, top: Math.min(Math.max(12, r.top), H - ch - 12), width: cw };
}

export function Tour({ onClose, navigate }) {
  const [i, setI] = useState(0), [rect, setRect] = useState(null), [ready, setReady] = useState(false);
  const card = useRef(null), el = useRef(null);
  const step = STEPS[i], last = i === STEPS.length - 1;
  const end = () => { pref.set('tourSeen', true); onClose(); };

  // Go to the step's page, wait for its part (pages load their data first), then light it up.
  useEffect(() => {
    let alive = true; setReady(false); el.current = null;
    if (location.pathname !== step.path) navigate(step.path);
    const t0 = Date.now();
    const look = () => {
      if (!alive) return;
      // A step may light up several parts at once (an array): the light covers them all.
      const got = step.find?.(), found = Array.isArray(got) ? (got.every(Boolean) ? got : null) : got;
      if (step.find && !found && Date.now() - t0 < 4000) { setTimeout(look, 120); return; }
      el.current = found || null;
      // A part taller than half the window is brought to the top, so its start shows with room for the card below.
      const first = found && [found].flat()[0], tall = first && first.getBoundingClientRect().height > innerHeight / 2;
      if (found) first.scrollIntoView({ block: tall ? 'start' : 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      setTimeout(() => { if (alive) { measure(); setReady(true); card.current?.focus(); } }, found ? 380 : 0);
    };
    setTimeout(look, 60);
    return () => { alive = false; };
  }, [i]);
  const measure = () => {
    const rs = el.current ? [el.current].flat().map((x) => x.getBoundingClientRect()).filter((x) => x.width) : [];
    const r = rs.length ? { left: Math.min(...rs.map((x) => x.left)), top: Math.min(...rs.map((x) => x.top)), right: Math.max(...rs.map((x) => x.right)), bottom: Math.max(...rs.map((x) => x.bottom)) } : null;
    if (r) { r.width = r.right - r.left; r.height = r.bottom - r.top; }
    setRect(r && r.width ? { left: r.left - 6, top: r.top - 6, width: r.width + 12, height: r.height + 12, right: r.right + 6, bottom: r.bottom + 6 } : null); };
  useEffect(() => {
    addEventListener('resize', measure); addEventListener('scroll', measure, true);
    return () => { removeEventListener('resize', measure); removeEventListener('scroll', measure, true); };
  }, []);
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); end(); }
      else if (e.key === 'ArrowRight' && !e.target.closest?.('input, textarea')) { e.preventDefault(); if (last) end(); else setI((n) => n + 1); }
      else if (e.key === 'ArrowLeft' && !e.target.closest?.('input, textarea')) { e.preventDefault(); setI((n) => Math.max(0, n - 1)); }
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [last]);

  // When neither the card nor the part can move out of each other's way (a tall part on a small screen), only the
  // top of the part is lit and the card sits under that.
  let shown = rect;
  if (rect) {
    const ch = card.current?.offsetHeight || 240, room = innerHeight - ch - 14 - 12;
    const fits = rect.bottom + 14 + ch <= innerHeight - 12 || rect.top - 14 - ch >= 12 || rect.right + 14 + Math.min(360, innerWidth - 24) <= innerWidth - 12 || rect.left - 14 - Math.min(360, innerWidth - 24) >= 12;
    if (!fits) { const top = Math.max(rect.top, 8), bottom = Math.min(rect.bottom, Math.max(top + 48, room)); shown = { ...rect, top, bottom, height: bottom - top }; }
  }
  const pos = place(shown, card.current);
  return html`<div class="tour" aria-live="polite">
    <div class="tour-block" onClick=${(e) => e.stopPropagation()}></div>
    <div class=${`tour-spot${shown ? '' : ' none'}`} style=${shown ? `left: ${shown.left}px; top: ${shown.top}px; width: ${shown.width}px; height: ${shown.height}px` : ''}></div>
    <section ref=${card} class=${`tour-card glass${ready ? ' on' : ''}`} role="dialog" aria-modal="true" aria-labelledby="tour-h" aria-describedby="tour-b" tabindex="-1" style=${`left: ${pos.left}px; top: ${pos.top}px; width: ${pos.width}px`}>
      <div class="tour-count">${i + 1} of ${STEPS.length}</div>
      <h2 id="tour-h">${step.title}</h2>
      <p id="tour-b">${step.body}</p>
      <div class="tour-dots" aria-hidden="true">${STEPS.map((_, k) => html`<i class=${k === i ? 'on' : k < i ? 'done' : ''}></i>`)}</div>
      <div class="tour-foot">
        ${last ? null : html`<button type="button" class="tour-skip" onClick=${end}>Skip tour</button>`}
        <span style="flex: 1"></span>
        ${i > 0 ? html`<button type="button" class="btn" onClick=${() => setI(i - 1)}>Back</button>` : null}
        <button type="button" class="btn btn-cta" onClick=${() => (last ? end() : setI(i + 1))}>${last ? 'Finish' : i === 0 ? 'Start' : 'Next'}</button>
      </div>
    </section>
  </div>`;
}
