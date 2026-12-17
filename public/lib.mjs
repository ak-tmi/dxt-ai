// Shared helpers: rendering (preact + htm), API calls, formatting, safe text rendering.
import { h, createContext } from 'preact';
import { useContext, useEffect, useState, useCallback, useRef, useMemo } from 'preact/hooks';
import htm from 'htm';

export const html = htm.bind(h);
export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

// ---- storage (per-browser conveniences only; never secrets)
export const pref = {
  get(k, d) { try { const v = localStorage.getItem('dxo.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dxo.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ---- API
export class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }

// AI generations spend from the allowance; the header gauge listens for this event to refresh.
const isAiPath = (p) => p.startsWith('/api/ai/') || p === '/api/reports';
export const aiUsed = () => dispatchEvent(new Event('ai-usage'));

export async function api(path, { method = 'GET', body, signal } = {}) {
  if (method === 'POST' && isAiPath(path)) {
    try { return await apiRaw(path, { method, body, signal }); } finally { aiUsed(); }
  }
  return apiRaw(path, { method, body, signal });
}
async function apiRaw(path, { method, body, signal }) {
  const res = await fetch(path, {
    method, signal, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  // A request cancelled while its answer was still arriving is cancelled, not an empty answer.
  const data = await res.json().catch((e) => { if (signal?.aborted) throw e; return {}; });
  signal?.throwIfAborted();
  // Signed out (or the session ran out): tell the app shell, which shows the login page.
  if (res.status === 401 && path !== '/api/login') dispatchEvent(new Event('signed-out'));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data;
}

export const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v)])).toString();

// Fetch-on-change hook with cancellation and a manual reload.
export function useData(path, deps = []) {
  const [state, set] = useState({ loading: true, data: null, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    const ctl = new AbortController();
    set((s) => ({ ...s, loading: true, error: null }));
    api(path, { signal: ctl.signal })
      .then((data) => set({ loading: false, data, error: null }))
      .catch((e) => { if (!ctl.signal.aborted) set({ loading: false, data: null, error: e }); });
    return () => ctl.abort();
  }, [path, tick, ...deps]);
  return { ...state, reload: useCallback(() => setTick((t) => t + 1), []) };
}

// Max height for a sticky panel: from where it sits on screen to the bottom of the window, kept up to date on
// scroll and resize, so a panel that starts lower down the page still fits.
export function useFitHeight(ref, deps = []) {
  const [h, setH] = useState(null);
  useEffect(() => {
    // Measured right in the handler (cheap; React skips the update when the value is unchanged).
    const fit = () => { const el = ref.current; if (el) setH(Math.max(260, Math.floor(innerHeight - Math.max(16, el.getBoundingClientRect().top) - 16))); };
    fit();
    addEventListener('scroll', fit, { passive: true }); addEventListener('resize', fit);
    return () => { removeEventListener('scroll', fit); removeEventListener('resize', fit); };
  }, deps);
  return h;
}

// Server-sent events over POST (the chat endpoint streams text chunks).
export async function streamChat(body, opts) {
  try { return await streamChatRaw(body, opts); } finally { aiUsed(); }
}
const streamChatRaw = (body, { onMeta, onChunk, signal }) => streamEvents('/api/ai/chat', body, { signal, on: (ev, d) => { if (ev === 'meta') onMeta?.(d); else if (ev === 'chunk') onChunk(d.t); } });
// Any route that answers with server-sent events; an "error" event is thrown.
export async function streamEvents(path, body, { on, signal }) {
  const res = await fetch(path, { method: 'POST', signal, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (res.status === 401) dispatchEvent(new Event('signed-out'));
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new ApiError(d.error || `Request failed (${res.status})`, res.status); }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (!ev || !data) continue;
      const d = JSON.parse(data);
      if (ev === 'error') throw new ApiError(d.message, 502);
      on(ev, d);
    }
  }
}

// ---- formatting
const nf = new Intl.NumberFormat('en-US');
export const fmtN = (n) => nf.format(Math.round(n || 0));
// Dollars: cents for normal amounts, more precision for the tiny cost of a single generation.
export { dmy, summaryText } from './text.mjs';
import { dmy } from './text.mjs';
export { fmtCredits, creditsNumber, toCredits, fromCredits } from './credits.mjs';
export function fmtCompact(n) {
  n = Number(n) || 0;
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e10 ? 0 : 2).replace(/\.0+$/, '') + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.0+$/, '') + 'M';
  if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n));
}
export const pct = (part, total) => (total ? ((part / total) * 100).toFixed(1).replace(/\.0$/, '') + '%' : '0%');

export function fmtTime(iso, tz, { date = true, time = true } = {}) {
  if (!iso) return '–';
  const o = { timeZone: tz, hourCycle: 'h23' };
  if (date) Object.assign(o, { day: 'numeric', month: 'short', year: 'numeric' });
  if (time) Object.assign(o, { hour: '2-digit', minute: '2-digit' });
  return new Intl.DateTimeFormat('en-GB', o).format(new Date(iso));
}
export const fmtDateMs = (ms, tz) => fmtTime(new Date(ms).toISOString(), tz, { time: false });

export const RANGE_KEYS = [['today', 'today'], ['7d', 'd7'], ['30d', 'd30'], ['60d', 'd60'], ['90d', 'd90']];
export const SENT_TONE = {
  positive: ['var(--pos-soft)', 'var(--pos-text)'], neutral: ['var(--neu-soft)', 'var(--neu-text)'],
  negative: ['var(--neg-soft)', 'var(--neg-text)'], null: ['var(--chip)', 'var(--label)'],
};
export const CHANNEL_COLOR = {
  1: '#27303F', 2: '#1877F2', 3: '#5563E6', 4: '#0E7490', 5: '#B45309', 6: '#C13584', 7: '#E62117', 8: '#475569', 9: '#0F766E', 10: '#7C3AED', 11: '#111827', 12: '#C9A200',
};
export const CHANNELS = { 1: 'X (Twitter)', 2: 'Facebook', 3: 'Online Media', 4: 'Forum', 5: 'Blogs', 6: 'Instagram', 7: 'YouTube', 8: 'Printed Media', 9: 'Radio', 10: 'TV', 11: 'TikTok', 12: 'Lemon8' };
export const CHANNEL_ORDER = [1, 2, 6, 11, 12, 7, 3, 5, 4, 8, 10, 9];

export const initials = (s) => String(s || '?').replace(/[^\p{L}\p{N} .]/gu, '').split(/[ .]/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
export const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);

// AI replies are plain text with "## " headings and "- " bullets. Rendered as vnodes: no HTML is ever injected.
export function RichText({ text }) {
  const blocks = [];
  let list = null;
  for (const raw of dmy(text).split('\n')) {
    const line = raw.trimEnd();
    if (/^\s*[-*•]\s+/.test(line)) { (list ||= []).push(line.replace(/^\s*[-*•]\s+/, '')); continue; }
    if (list) { blocks.push(html`<ul class="rt-list">${list.map((li) => html`<li>${inline(li)}</li>`)}</ul>`); list = null; }
    if (!line.trim()) continue;
    const hm = /^#{1,4}\s+(.*)$/.exec(line);
    blocks.push(hm ? html`<h4 class="rt-h">${inline(hm[1])}</h4>` : html`<p class="rt-p">${inline(line)}</p>`);
  }
  if (list) blocks.push(html`<ul class="rt-list">${list.map((li) => html`<li>${inline(li)}</li>`)}</ul>`);
  return html`<div class="rt">${blocks}</div>`;
}
function inline(s) {
  return s.split(/(\*\*[^*]+\*\*)/g).map((part) => (/^\*\*[^*]+\*\*$/.test(part) ? html`<strong>${part.slice(2, -2)}</strong>` : part));
}

export function useOutside(ref, onOut, active) {
  useEffect(() => {
    if (!active) return undefined;
    const fn = (e) => { if (ref.current && !ref.current.contains(e.target)) onOut(); };
    const key = (e) => { if (e.key === 'Escape') onOut(); };
    document.addEventListener('mousedown', fn); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', fn); document.removeEventListener('keydown', key); };
  }, [active]);
}
// True on phone-sized screens (matches the CSS breakpoint used for the mobile layout).
export function useNarrow(q = '(max-width: 760px)') {
  const [n, setN] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const on = () => setN(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, [q]);
  return n;
}

export { useRef, useState, useEffect, useCallback, useMemo };
