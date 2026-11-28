// The agent, ported from the canvas board (Agent.dc.html): conversations, thread, composer, context panel.
// Also the floating widget used on every other page. Chats stream from the AI service through the server.
import { html, useApp, useData, qs, streamChat, RichText, useState, useRef, useEffect, fmtN, pref } from '../lib.mjs';
import { Icon } from '../components.mjs';
import { FilterBar } from '../header.mjs';

const SPARK = (size = 16) => html`<svg aria-hidden="true" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/></svg>`;
const RANGE_LBL = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', '60d': 'Last 60 days', '90d': 'Last 90 days' };
const hmNow = (tz, ms = Date.now()) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));

// Conversations are kept in this browser only (per-viewer convenience), newest first, capped.
const loadChats = () => pref.get('chats', []);
const saveChats = (c) => pref.set('chats', c.slice(0, 20));

function useChat(initial) {
  const { campaignIds, range, lang } = useApp();
  const [msgs, setMsgs] = useState(initial?.msgs || []);
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState(null);
  const ctl = useRef(null);
  const send = async (text) => {
    const q = String(text || '').trim();
    if (!q || busy) return;
    const next = [...msgs, { role: 'user', content: q, at: Date.now() }];
    setMsgs([...next, { role: 'assistant', content: '', at: Date.now() }]);
    setBusy(true); setError(null);
    ctl.current = new AbortController();
    let acc = '';
    try {
      await streamChat({ campaigns: campaignIds, range, lang, messages: next.slice(-20).map(({ role, content }) => ({ role, content })) }, {
        signal: ctl.current.signal, onMeta: setMeta,
        onChunk: (c) => { acc += c; setMsgs([...next, { role: 'assistant', content: acc, at: Date.now() }]); },
      });
    } catch (e) {
      if (e.name !== 'AbortError') { setError(e.message); setMsgs(acc ? [...next, { role: 'assistant', content: acc, at: Date.now() }] : next); }
    } finally { setBusy(false); }
  };
  const stop = () => ctl.current?.abort();
  return { msgs, setMsgs, busy, meta, error, send, stop };
}

function Bubble({ m, tz, rangeLbl }) {
  if (m.role === 'user') {
    return html`<div style="align-self: flex-end; max-width: 72%; display: flex; flex-direction: column; align-items: flex-end; gap: 4px">
      <div style="padding: 12px 16px; border-radius: 18px 18px 4px 18px; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 600; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere">${m.content}</div>
      <span style="font-size: 11px; color: var(--label)">You · ${hmNow(tz, m.at)}</span></div>`;
  }
  return html`<div style="display: flex; gap: 12px; max-width: 92%">
    <span aria-hidden="true" style="flex: none; width: 32px; height: 32px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center">${SPARK()}</span>
    <div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; font-size: 14px; line-height: 1.6">
      ${m.content ? html`<${RichText} text=${m.content} />` : html`<span class="typing" aria-label="Thinking"><i></i><i></i><i></i></span>`}
      <span style="font-size: 11px; color: var(--label)">Agent · ${hmNow(tz, m.at)} · Sources: My Data, ${rangeLbl.toLowerCase()}</span>
    </div></div>`;
}

function Composer({ chat, sugg, big }) {
  const { t } = useApp();
  const [v, setV] = useState('');
  const submit = (e) => { e.preventDefault(); chat.send(v); setV(''); };
  return html`<div style="display: flex; flex-direction: column; gap: 10px">
    ${sugg?.length ? html`<div style="display: flex; flex-wrap: wrap; gap: 6px">${sugg.map((q) => html`<button type="button" onClick=${() => chat.send(q)} style="height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 12px; font-weight: 600">${q}</button>`)}</div>` : null}
    <form onSubmit=${submit} style="display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 16px; border-radius: 999px; border: 1px solid var(--accent-text); background: var(--surface2)">
      <label style="flex: 1; min-width: 0; display: flex"><span class="sr">${t.agentPh}</span><input type="text" value=${v} maxlength="4000" onInput=${(e) => setV(e.currentTarget.value)} placeholder=${t.agentPh} style=${`flex: 1; min-width: 0; height: ${big ? 40 : 34}px; background: transparent; border: 0; outline: 0; color: var(--text); font: inherit; font-size: ${big ? 15 : 14}px`} /></label>
      ${chat.busy ? html`<button type="button" onClick=${chat.stop} style="flex: none; height: 40px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 13px; font-weight: 600">Stop</button>`
        : html`<button aria-label=${t.send} disabled=${!v.trim()} style=${`flex: none; width: ${big ? 44 : 38}px; height: ${big ? 44 : 38}px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); display: inline-flex; align-items: center; justify-content: center; opacity: ${v.trim() ? 1 : 0.5}`}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/></svg></button>`}
    </form></div>`;
}

export function AgentPage() {
  const { t, tz, status, campaignIds, campaigns, range } = useApp();
  const [chats, setChats] = useState(loadChats);
  const [activeId, setActiveId] = useState(null);
  const [search, setSearch] = useState('');
  const active = chats.find((c) => c.id === activeId);
  const chat = useChat(active);
  const ov = useData(status?.dxt360?.configured ? `/api/overview?${qs({ campaigns: campaignIds, range })}` : null);
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat.msgs]);
  // Persist the conversation whenever a reply finishes.
  useEffect(() => {
    if (chat.busy || !chat.msgs.length) return;
    const id = activeId || `c${Date.now()}`;
    const entry = { id, title: chat.msgs[0].content.slice(0, 60), at: Date.now(), msgs: chat.msgs.slice(-40) };
    const next = [entry, ...chats.filter((c) => c.id !== id)];
    setChats(next); saveChats(next);
    if (!activeId) setActiveId(id);
  }, [chat.busy, chat.msgs.length]);
  const open = (c) => { chat.stop(); setActiveId(c?.id || null); chat.setMsgs(c?.msgs || []); };
  const rangeLbl = RANGE_LBL[range];
  const o = ov.data?.overview;
  if (!status?.openrouter?.configured) return html`<div class="empty"><div class="empty-title">Add an AI key to use the agent</div><p class="muted small">Run <code>npm run setup</code>, then restart the app.</p></div>`;
  const day = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short' }).format(new Date(ms));
  const todayKey = day(Date.now());
  const shown = chats.filter((c) => !search || c.title.toLowerCase().includes(search.toLowerCase()));
  const groups = [['Today', shown.filter((c) => day(c.at) === todayKey)], ['Earlier', shown.filter((c) => day(c.at) !== todayKey)]].filter(([, l]) => l.length);
  const span = o?.earliest && o?.latest ? `${hmNow(tz, Date.parse(o.earliest))}–${hmNow(tz, Date.parse(o.latest))}` : '';

  return html`<div style="display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-start">
    <aside class="glass" aria-label="Conversations" style="flex: 1 1 240px; max-width: 280px; border-radius: 22px; padding: 14px; box-sizing: border-box; display: flex; flex-direction: column; gap: 12px">
      <button type="button" onClick=${() => open(null)} style="height: 42px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; gap: 8px"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>New chat</button>
      <label style="display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--muted)">
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
        <span class="sr">Search conversations</span>
        <input type="search" value=${search} onInput=${(e) => setSearch(e.currentTarget.value)} placeholder="Search conversations" style="flex: 1; min-width: 0; background: transparent; border: 0; outline: 0; color: var(--text); font: inherit; font-size: 13px" />
      </label>
      ${!groups.length ? html`<p style="margin: 0; padding: 4px 6px; font-size: 12px; color: var(--label)">Your conversations appear here. They are kept in this browser only.</p>` : null}
      ${groups.map(([label, list]) => html`
        <div style="font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--label); padding: 4px 6px 0">${label}</div>
        ${list.map((c) => html`<button type="button" aria-current=${c.id === activeId ? 'page' : null} onClick=${() => open(c)} style=${`padding: 10px 12px; border-radius: 14px; border: 0; text-align: left; background: ${c.id === activeId ? 'var(--cta-soft)' : 'transparent'}; color: var(--text); display: flex; flex-direction: column; gap: 2px`}>
          <span style=${`font-size: 13px; font-weight: ${c.id === activeId ? 700 : 600}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap`}>${c.title}</span>
          <span style="font-size: 12px; color: var(--muted)">${c.msgs.filter((m) => m.role === 'user').length} questions · ${label === 'Today' ? hmNow(tz, c.at) : day(c.at)}</span></button>`)}`)}
    </aside>

    <section class="glass" aria-label="Conversation" style="flex: 999 1 560px; min-width: 0; min-height: 70vh; border-radius: 22px; padding: 0; box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden">
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 16px 20px; border-bottom: 1px solid var(--border)">
        <span aria-hidden="true" style="flex: none; width: 40px; height: 40px; border-radius: 999px; background: var(--cta); color: var(--on-cta); display: inline-flex; align-items: center; justify-content: center">${SPARK(20)}</span>
        <div style="flex: 1; min-width: 0">
          <h1 style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 20px; letter-spacing: -0.02em">${t.agentTitle}</h1>
          <div style="font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${active?.title || chat.msgs[0]?.content || t.agentSub}</div>
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 6px">
          <span style="height: 28px; padding: 0 10px; border-radius: 999px; background: var(--chip); font-size: 12px; display: inline-flex; align-items: center">DXT360 Analytics</span>
          <span style="height: 28px; padding: 0 10px; border-radius: 999px; background: var(--chip); font-size: 12px; display: inline-flex; align-items: center"><span>${rangeLbl} · ${o ? fmtN(o.total) : '–'} mentions</span></span>
          <span style="height: 28px; padding: 0 10px; border-radius: 999px; background: var(--chip); font-size: 12px; display: inline-flex; align-items: center">${campaignIds.length || campaigns.length} campaigns</span>
        </div>
      </div>
      <div aria-live="polite" style="flex: 1; padding: 20px; display: flex; flex-direction: column; gap: 18px; overflow-y: auto; max-height: 62vh">
        ${!chat.msgs.length ? html`<div style="display: flex; gap: 12px; max-width: 92%">
          <span aria-hidden="true" style="flex: none; width: 32px; height: 32px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); display: inline-flex; align-items: center; justify-content: center">${SPARK()}</span>
          <p style="margin: 0; font-size: 14px; line-height: 1.6">${t.agentGreet} I read the ${o ? fmtN(o.total) : ''} mentions for ${rangeLbl.toLowerCase()} across your selected campaigns.</p></div>` : null}
        ${chat.msgs.map((m) => html`<${Bubble} m=${m} tz=${tz} rangeLbl=${rangeLbl} />`)}
        ${chat.error ? html`<p role="alert" style="margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--neg-soft); color: var(--neg-text); font-size: 13px">${chat.error}</p>` : null}
        <div ref=${end}></div>
      </div>
      <div style="margin-top: auto; padding: 14px 20px 18px; border-top: 1px solid var(--border)">
        <${Composer} chat=${chat} sugg=${chat.msgs.length ? [] : t.sugg} big=${true} />
      </div>
    </section>

    <aside class="glass" aria-label="Context" style="flex: 1 1 260px; max-width: 320px; border-radius: 22px; padding: 16px; box-sizing: border-box; display: flex; flex-direction: column; gap: 14px">
      <h2 style="margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 15px; letter-spacing: -0.02em">What the agent can see</h2>
      <dl style="margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 8px 12px; font-size: 13px">
        <dt style="color: var(--muted)">Project</dt><dd style="margin: 0; font-weight: 600">DXT360 Analytics</dd>
        <dt style="color: var(--muted)">Period</dt><dd style="margin: 0; font-weight: 600">${rangeLbl}${span ? `, ${span}` : ''}</dd>
        <dt style="color: var(--muted)">Mentions</dt><dd style="margin: 0; font-weight: 600; font-variant-numeric: tabular-nums">${o ? fmtN(o.total) : '–'}</dd>
        <dt style="color: var(--muted)">Read in full</dt><dd style="margin: 0; font-weight: 600; font-variant-numeric: tabular-nums">${chat.meta ? `${chat.meta.sample} newest and widest-reach` : 'up to 60 per question'}</dd>
        <dt style="color: var(--muted)">Campaigns</dt><dd style="margin: 0; font-weight: 600">${campaignIds.length || campaigns.length}</dd>
        <dt style="color: var(--muted)">Channels</dt><dd style="margin: 0; font-weight: 600">${o ? o.channels.length : '–'}</dd>
      </dl>
      <div style="border-top: 1px solid var(--border); padding-top: 12px; display: flex; flex-direction: column; gap: 8px">
        <h3 style="margin: 0; font-size: 13px; font-weight: 700">Change scope</h3>
        <${FilterBar} compact=${true} />
      </div>
      <div style="border-top: 1px solid var(--border); padding-top: 12px">
        <h3 style="margin: 0 0 8px; font-size: 13px; font-weight: 700">Quick actions</h3>
        <div style="display: flex; flex-direction: column; gap: 6px">
          <a href="/my-data/excluded" style="min-height: 38px; padding: 0 12px; border-radius: 12px; background: var(--surface); display: flex; align-items: center; font-size: 13px; font-weight: 600">Exclude a noisy account</a>
          <a href="/reports" style="min-height: 38px; padding: 0 12px; border-radius: 12px; background: var(--surface); display: flex; align-items: center; font-size: 13px; font-weight: 600">Write a report</a>
          <a href="/exports" style="min-height: 38px; padding: 0 12px; border-radius: 12px; background: var(--surface); display: flex; align-items: center; font-size: 13px; font-weight: 600">Export mentions</a>
        </div>
      </div>
      <p style="margin: 0; font-size: 11px; color: var(--label)">Answers use only the loaded mentions. Check important figures in My Data.</p>
    </aside>
  </div>`;
}

// Floating widget, as on the canvas boards.
export function AgentWidget({ open, setOpen, seed, clearSeed }) {
  const { t, tz, range } = useApp();
  const chat = useChat();
  const end = useRef(null);
  useEffect(() => { if (open && seed) { chat.send(seed); clearSeed(); } }, [open, seed]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat.msgs, open]);
  return html`<div data-agent-widget class="agent-dock" style="position: fixed; right: 24px; bottom: 24px; z-index: 60; display: flex; flex-direction: column; align-items: flex-end; gap: 12px">
    ${open ? html`<section role="dialog" aria-label=${t.agentTitle} class="glass" style="width: 380px; max-width: calc(100vw - 48px); max-height: min(640px, calc(100vh - 120px)); border-radius: 22px; padding: 16px; box-sizing: border-box; background: var(--pop); display: flex; flex-direction: column; gap: 12px">
      <div style="display: flex; align-items: center; gap: 10px">
        <span aria-hidden="true" style="flex: none; width: 36px; height: 36px; border-radius: 999px; background: var(--cta); color: var(--on-cta); display: inline-flex; align-items: center; justify-content: center">${SPARK(18)}</span>
        <div style="flex: 1; min-width: 0">
          <div style="font-family: var(--font-d); font-weight: 700; font-size: 15px; letter-spacing: -0.02em">${t.agentTitle}</div>
          <div style="font-size: 12px; color: var(--muted)">${t.agentSub}</div>
        </div>
        <a href="/agent" aria-label=${t.expand} title=${t.expand} onClick=${() => setOpen(false)} style="flex: none; width: 36px; height: 36px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); display: inline-flex; align-items: center; justify-content: center"><${Icon} name="expand" size=${15} /></a>
        <button type="button" onClick=${() => setOpen(false)} aria-label=${t.close} style="flex: none; width: 36px; height: 36px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--muted); display: inline-flex; align-items: center; justify-content: center"><${Icon} name="x" size=${15} /></button>
      </div>
      <div aria-live="polite" style="flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; min-height: 60px">
        ${!chat.msgs.length ? html`<p style="margin: 0; padding: 12px 14px; border-radius: 4px 16px 16px 16px; background: var(--chip); font-size: 14px; line-height: 1.5">${t.agentGreet}</p>` : null}
        ${chat.msgs.map((m) => (m.role === 'user'
          ? html`<div style="align-self: flex-end; max-width: 85%; padding: 10px 14px; border-radius: 16px 16px 4px 16px; background: var(--cta); color: var(--on-cta); font-size: 14px; font-weight: 600; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere">${m.content}</div>`
          : html`<div style="align-self: flex-start; max-width: 92%; padding: 10px 14px; border-radius: 4px 16px 16px 16px; background: var(--chip); font-size: 14px; line-height: 1.55">${m.content ? html`<${RichText} text=${m.content} />` : html`<span class="typing" aria-label="Thinking"><i></i><i></i><i></i></span>`}</div>`))}
        ${chat.error ? html`<p role="alert" style="margin: 0; padding: 10px 14px; border-radius: 14px; background: var(--neg-soft); color: var(--neg-text); font-size: 13px">${chat.error}</p>` : null}
        <div ref=${end}></div>
      </div>
      ${!chat.msgs.length ? html`<div style="display: flex; flex-direction: column; gap: 6px">${t.sugg.map((q) => html`<button type="button" onClick=${() => chat.send(q)} style="min-height: 40px; padding: 8px 12px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 13px; text-align: left">${q}</button>`)}</div>` : null}
      <${Composer} chat=${chat} />
      <span style="font-size: 11px; color: var(--label)">Reads My Data for ${RANGE_LBL[range].toLowerCase()} · ${hmNow(tz)}</span>
    </section>` : null}
    <button type="button" class="agent-launch" aria-label=${t.askAgent} onClick=${() => setOpen(!open)} aria-expanded=${open} style="height: 52px; padding: 0 20px 0 14px; border-radius: 999px; border: 0; background: var(--cta); color: var(--on-cta); font-size: 15px; font-weight: 700; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 18px 40px -16px rgba(0,0,0,.6)">${SPARK(18)}<span class="agent-label">${t.askAgent}</span></button>
  </div>`;
}
