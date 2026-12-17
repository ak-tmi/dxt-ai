// Setup sections for the public API, MCP and webhooks. Keys and signing secrets are shown once,
// when created; after that only a short prefix (keys) or nothing (secrets) is shown.
import { html, fmtCredits, creditsNumber, toCredits, fromCredits, useApp, useData, api, useState, useEffect, fmtN } from '../lib.mjs';
import { PostTime, LangTag } from '../components.mjs';

const H2 = 'margin: 0; font-family: var(--font-d); font-weight: 700; font-size: 19px; letter-spacing: -0.02em';
const SUB = 'margin: 4px 0 0; font-size: 13px; color: var(--muted)';
const SECTION = 'border-radius: 22px; padding: 20px; display: flex; flex-direction: column; gap: 14px; min-width: 0';
const INPUT = 'height: 38px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; min-width: 0';
const CODE = 'margin: 0; padding: 10px 12px; border-radius: 12px; background: var(--chip); overflow-x: auto; font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere';
const EVENT_TEXT = { 'mentions.new': 'New mentions arrive', 'mention.negative': 'A new mention is negative', 'volume.spike': 'Volume spikes (2× the 24-hour average)' };

function Once({ label, value, note, onDone }) {
  const { notify } = useApp();
  const copy = async () => { try { await navigator.clipboard.writeText(value); notify({ msg: `${label} copied.` }); } catch { notify({ msg: 'Copy failed; select the text and copy it.' }); } };
  return html`<div role="status" style="padding: 12px 14px; border-radius: 14px; border: 1px solid var(--cta-soft); background: var(--cta-soft); display: flex; flex-direction: column; gap: 8px">
    <div style="font-size: 13px; font-weight: 700">${label}: copy it now. It will not be shown again.</div>
    <pre style=${CODE}>${value}</pre>
    ${note ? html`<div style="font-size: 12px; color: var(--muted)">${note}</div>` : null}
    <div style="display: flex; gap: 8px"><button type="button" class="btn btn-cta" onClick=${copy}>Copy</button><button type="button" class="btn" onClick=${onDone}>Done</button></div>
  </div>`;
}

function CampaignPick({ value, onChange }) {
  const { campaigns } = useApp();
  return html`<div role="group" aria-label="Campaigns" style="display: flex; flex-wrap: wrap; gap: 6px">
    <button type="button" aria-pressed=${!value.length} onClick=${() => onChange([])} style=${`height: 28px; padding: 0 10px; border-radius: 999px; font-size: 12px; font-weight: 600; border: ${!value.length ? '0' : '1px solid var(--border)'}; background: ${!value.length ? 'var(--pill-bg)' : 'transparent'}; color: ${!value.length ? 'var(--pill-text)' : 'var(--muted)'}`}>All campaigns</button>
    ${campaigns.map((c) => { const on = value.includes(c.id); return html`<button type="button" aria-pressed=${on} onClick=${() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])} style=${`height: 28px; padding: 0 10px; border-radius: 999px; font-size: 12px; font-weight: 600; border: ${on ? '0' : '1px solid var(--border)'}; background: ${on ? 'var(--cta-soft)' : 'transparent'}; color: ${on ? 'var(--accent-text)' : 'var(--muted)'}`}>${c.name}</button>`; })}
  </div>`;
}

// Making and revoking API keys. The API and MCP use the same keys, so both pages show them.
function Keys({ k, fresh, setFresh, example, after = null }) {
  const { notify, tz, campaigns } = useApp();
  const [name, setName] = useState('');
  const [scope, setScope] = useState([]);
  const [busy, setBusy] = useState(false);
  const fmt = (iso) => (iso ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : 'never');
  const create = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await api('/api/keys', { method: 'POST', body: { name: name.trim(), campaigns: scope } }); setFresh(r.key); setName(''); setScope([]); k.reload(); }
    catch (err) { notify({ msg: err.message }); } finally { setBusy(false); }
  };
  const revoke = async (key) => {
    if (!confirm(`Revoke the key “${key.name}”? Anything using it stops working at once.`)) return;
    try { await api(`/api/keys/${encodeURIComponent(key.id)}`, { method: 'DELETE' }); notify({ msg: 'Key revoked.' }); k.reload(); } catch (err) { notify({ msg: err.message }); }
  };
  const keys = k.data?.keys || [];
  return html`
    ${fresh ? html`<${Once} label="API key" value=${fresh} note="Keep it like a password. Revoke it here if it leaks." onDone=${() => setFresh(null)} />${after}` : null}
    <form onSubmit=${create} style="display: flex; flex-direction: column; gap: 10px">
      <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end">
        <label style="flex: 1 1 220px; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Key name
          <input type="text" value=${name} maxlength="60" placeholder=${example} onInput=${(e) => setName(e.currentTarget.value)} style=${INPUT} /></label>
        <button class="btn btn-cta" disabled=${busy || !name.trim()}>Create key</button>
      </div>
      <div style="font-size: 12px; color: var(--muted)">Can read</div>
      <${CampaignPick} value=${scope} onChange=${setScope} />
    </form>
    ${keys.length ? html`<div style="display: flex; flex-direction: column">${keys.map((x) => html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 10px 0; border-top: 1px solid var(--border); font-size: 13px">
      <span style="font-weight: 700">${x.name}</span><code>${x.prefix}…</code>
      <span style="color: var(--muted); font-size: 12px">${x.campaignIds ? x.campaignIds.map((id) => campaigns.find((c) => c.id === id)?.name || id).join(', ') : 'all campaigns'} · last used ${fmt(x.lastUsedAt)}</span>
      <button type="button" class="btn btn-sm" style="margin-left: auto" onClick=${() => revoke(x)}>Revoke</button></div>`)}</div>` : html`<p style="margin: 0; font-size: 13px; color: var(--muted)">No keys yet.</p>`}`;
}

export function ApiKeys() {
  const k = useData('/api/keys'), [fresh, setFresh] = useState(null), base = location.origin;
  return html`<section id="api" class="glass" aria-labelledby="api-h" style=${SECTION}>
    <div><h2 id="api-h" style=${H2}>API</h2><p style=${SUB}>Read your campaign data from your own systems. To ask an AI tool about it, see <a href="/setup#mcp">MCP</a>. Both use the same keys.</p></div>
    <${Keys} k=${k} fresh=${fresh} setFresh=${setFresh} example="e.g. BI dashboard" />
    <details>
      <summary style="cursor: pointer; font-size: 14px; font-weight: 700">API: ${k.data?.endpoints?.length || 10} endpoints, up to ${k.data?.maxMessages || 50} messages per call, no call quota</summary>
      <div style="display: flex; flex-direction: column; gap: 10px; margin-top: 10px">
        <pre style=${CODE}>curl -H "Authorization: Bearer ${fresh || 'dxt_YOUR_KEY'}" "${base}/api/v1/summary?range=7d"</pre>
        <div style="display: flex; flex-direction: column">${(k.data?.endpoints || []).map((e) => html`<div style="display: flex; flex-wrap: wrap; gap: 4px 10px; padding: 7px 0; border-top: 1px solid var(--border); font-size: 12.5px"><code style="font-weight: 700">${e.method} ${e.path}</code><span style="color: var(--muted)">${e.about}</span></div>`)}</div>
        <p style="margin: 0; font-size: 12px; color: var(--label)">Every endpoint takes range (today, 7d, 30d, 60d, 90d), campaigns (ids, comma-separated), channel and sentiment. Full reference: docs/API.md.</p>
      </div>
    </details>
  </section>`;
}

const TOOL_TEXT = { list_campaigns: 'Which campaigns there are: your brand and your competitors', campaign_summary: 'Volume by channel, sentiment, mentions per day, top hashtags, keywords and authors', search_messages: 'Posts and articles, newest first, by keyword, sentiment or channel', compare_campaigns: 'Share of voice and sentiment per campaign against the previous period', top_influencers: 'Authors and outlets by reach, engagement or number of mentions' };
function Snippet({ label, value }) {
  const { notify } = useApp();
  const copy = async () => { try { await navigator.clipboard.writeText(value); notify({ msg: `${label} copied.` }); } catch { notify({ msg: 'Copy failed; select the text and copy it.' }); } };
  return html`<div style="display: flex; flex-direction: column; gap: 6px; min-width: 0">
    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px"><span style="font-size: 12px; color: var(--muted)">${label}</span><button type="button" class="btn btn-sm" aria-label=${`Copy: ${label}`} onClick=${copy}>Copy</button></div>
    <pre style=${CODE}>${value}</pre></div>`;
}
// MCP: lets an AI tool read the campaign data itself, with a key from this page.
export function Mcp() {
  const k = useData('/api/keys'), [fresh, setKey] = useState(null), [check, setCheck] = useState(null), [busy, setBusy] = useState(false);
  const url = `${location.origin}/api/mcp`, key = fresh || 'dxt_YOUR_KEY', local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const setFresh = (x) => { setKey(x); setCheck(null); };
  // Speaks to the connector just as an AI tool does: say hello, then ask which tools there are.
  const run = async () => {
    setBusy(true);
    try {
      const call = async (id, method, params) => { const r = await fetch('/api/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fresh}` }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) }), j = await r.json().catch(() => null); if (!r.ok || !j?.result) throw new Error(j?.error?.message || j?.error || `The server answered ${r.status}`); return j.result; };
      await call(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'setup-check', version: '1' } });
      const { tools } = await call(2, 'tools/list', {}), { content, isError } = await call(3, 'tools/call', { name: 'list_campaigns', arguments: {} }); if (isError) throw new Error(content[0].text);
      const n = JSON.parse(content[0].text).data.length; setCheck({ ok: true, text: `It works: ${tools.length} tools, and this key reads ${n} ${n === 1 ? 'campaign' : 'campaigns'}.` }); k.reload();
    } catch (e) { setCheck({ ok: false, text: `The check failed: ${e.message}` }); } finally { setBusy(false); }
  };
  const step = (n, title, inner) => html`<div style="display: flex; flex-direction: column; gap: 12px; padding-top: 14px; border-top: 1px solid var(--border); min-width: 0"><h3 style="margin: 0; font-size: 14px; font-weight: 700">${n}. ${title}</h3>${inner}</div>`;
  return html`<section id="mcp" class="glass" aria-labelledby="mcp-h" style=${SECTION}>
    <div><h2 id="mcp-h" style=${H2}>MCP</h2><p style=${SUB}>Connect an AI tool to your campaign data and ask it questions there. It can read, never change anything, and uses no AI credits here.</p></div>
    ${step(1, 'Create a key', html`<${Keys} k=${k} fresh=${fresh} setFresh=${setFresh} example="e.g. My AI assistant" after=${html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px"><button type="button" class="btn" disabled=${busy} onClick=${run}>${busy ? 'Checking…' : 'Check the connection'}</button>${check ? html`<span role="status" style=${`font-size: 13px; font-weight: 600; color: ${check.ok ? 'var(--pos-text)' : 'var(--neg-text)'}`}>${check.text}</span>` : null}</div>`} />`)}
    ${step(2, 'Add it to your AI tool', html`<p style="margin: 0; font-size: 13px; line-height: 1.5; color: var(--muted)">Where the tool asks for a remote MCP server or a custom connector, give it the address and the header. Tools that are set up with a file take the block below.${fresh ? '' : ' Put your own key in place of dxt_YOUR_KEY.'}</p>
      <${Snippet} label="Address" value=${url} /><${Snippet} label="Header" value=${`Authorization: Bearer ${key}`} />
      <${Snippet} label="Settings file" value=${JSON.stringify({ mcpServers: { dxt360: { type: 'http', url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2)} />
      ${local ? html`<p style="margin: 0; font-size: 12px; color: var(--label)">This app runs on this computer, so only AI tools on this computer can reach it. Web-based ones need the app at a public https address.</p>` : null}`)}
    ${step(3, 'Ask', html`<p style="margin: 0; font-size: 13px; line-height: 1.5; color: var(--muted)">For example: “Summarise our brand this week”, “Compare us with our competitors over 30 days” or “What are today’s negative posts about?”</p>
      <div style="display: flex; flex-direction: column">${(k.data?.tools || []).map((x) => html`<div style="display: flex; flex-wrap: wrap; gap: 4px 10px; padding: 7px 0; border-top: 1px solid var(--border); font-size: 12.5px"><code style="font-weight: 700">${x}</code><span style="color: var(--muted)">${TOOL_TEXT[x] || ''}</span></div>`)}</div>`)}
  </section>`;
}

export function Webhooks() {
  const { notify, tz, campaigns } = useApp();
  const w = useData('/api/webhooks');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState(['mentions.new']);
  const [scope, setScope] = useState([]);
  const [fresh, setFresh] = useState(null);
  const [busy, setBusy] = useState(null);
  const fmt = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  const add = async (e) => {
    e.preventDefault(); setBusy('add');
    try { const r = await api('/api/webhooks', { method: 'POST', body: { url: url.trim(), events, campaigns: scope } }); setFresh(r.secret); setUrl(''); setScope([]); w.reload(); }
    catch (err) { notify({ msg: err.message }); } finally { setBusy(null); }
  };
  const test = async (hook) => {
    setBusy(hook.id);
    try { const r = await api(`/api/webhooks/${encodeURIComponent(hook.id)}/test`, { method: 'POST', body: {} }); notify({ msg: r.ok ? `Test delivered (answer ${r.status}).` : `Test failed: ${r.error}.` }); w.reload(); }
    catch (err) { notify({ msg: err.message }); } finally { setBusy(null); }
  };
  const remove = async (hook) => {
    if (!confirm(`Remove the webhook to ${hook.url}?`)) return;
    try { await api(`/api/webhooks/${encodeURIComponent(hook.id)}`, { method: 'DELETE' }); notify({ msg: 'Webhook removed.' }); w.reload(); } catch (err) { notify({ msg: err.message }); }
  };
  const hooks = w.data?.webhooks || [], log = w.data?.deliveries || [];
  return html`<section id="webhooks" class="glass" aria-labelledby="wh-h" style=${SECTION}>
    <div><h2 id="wh-h" style=${H2}>Webhooks</h2><p style=${SUB}>Get a signed message at your own address the moment something happens, instead of checking for it.</p></div>
    ${fresh ? html`<${Once} label="Signing secret" value=${fresh} note="Use it to check each delivery really came from DXT360 (see docs/WEBHOOKS.md)." onDone=${() => setFresh(null)} />` : null}
    <form onSubmit=${add} style="display: flex; flex-direction: column; gap: 10px">
      <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end">
        <label style="flex: 1 1 280px; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Send to
          <input type="url" value=${url} maxlength="500" placeholder="https://example.com/hooks/dxt360" onInput=${(e) => setUrl(e.currentTarget.value)} style=${INPUT} /></label>
        <button class="btn btn-cta" disabled=${busy === 'add' || !url.trim() || !events.length}>Add webhook</button>
      </div>
      <div role="group" aria-label="Events" style="display: flex; flex-wrap: wrap; gap: 6px 16px">${(w.data?.events || Object.keys(EVENT_TEXT)).map((ev) => html`<label style="display: inline-flex; align-items: center; gap: 6px; font-size: 13px"><input type="checkbox" checked=${events.includes(ev)} onChange=${() => setEvents(events.includes(ev) ? events.filter((x) => x !== ev) : [...events, ev])} style="accent-color: var(--cta)" />${EVENT_TEXT[ev] || ev}</label>`)}</div>
      <div style="font-size: 12px; color: var(--muted)">For</div>
      <${CampaignPick} value=${scope} onChange=${setScope} />
    </form>
    ${hooks.length ? html`<div style="display: flex; flex-direction: column">${hooks.map((h) => html`<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 10px 0; border-top: 1px solid var(--border); font-size: 13px">
      <span style="font-weight: 700; overflow-wrap: anywhere">${h.url}</span>
      <span style="color: var(--muted); font-size: 12px">${h.events.map((ev) => EVENT_TEXT[ev] || ev).join(' · ')} · ${h.campaignIds ? h.campaignIds.map((id) => campaigns.find((c) => c.id === id)?.name || id).join(', ') : 'all campaigns'}</span>
      <span style="margin-left: auto; display: flex; gap: 6px"><button type="button" class="btn btn-sm" disabled=${busy === h.id} onClick=${() => test(h)}>${busy === h.id ? 'Sending…' : 'Send test'}</button><button type="button" class="btn btn-sm" onClick=${() => remove(h)}>Remove</button></span></div>`)}</div>` : html`<p style="margin: 0; font-size: 13px; color: var(--muted)">No webhooks yet.</p>`}
    ${log.length ? html`<details>
      <summary style="cursor: pointer; font-size: 14px; font-weight: 700">Recent deliveries</summary>
      <div style="display: flex; flex-direction: column; margin-top: 8px; max-height: 240px; overflow-y: auto">${log.map((d) => html`<div style="display: flex; flex-wrap: wrap; gap: 4px 12px; padding: 6px 0; border-top: 1px solid var(--border); font-size: 12px; font-variant-numeric: tabular-nums">
        <span style=${`font-weight: 700; color: ${d.error ? 'var(--neg-text)' : 'var(--pos-text)'}`}>${d.error ? 'Failed' : 'Delivered'}</span><span>${d.event}</span><span style="color: var(--muted)">${fmt(d.at)} · try ${d.attempt}${d.status ? ` · answer ${d.status}` : ''}${d.ms != null ? ` · ${d.ms} ms` : ''}${d.error ? ` · ${d.error}` : ''}</span></div>`)}</div>
    </details>` : null}
    <p style="margin: 0; font-size: 12px; color: var(--label)">Deliveries are JSON, signed with HMAC-SHA256, and retried twice if your address does not answer 2xx within 5 seconds. Only https addresses (http works for localhost testing).</p>
  </section>`;
}

// Plan quota: messages held and active campaigns. Marking posts as noise or removing a campaign returns quota.
export const quotaChanged = () => dispatchEvent(new Event('quota-changed'));
export function useQuota() {
  const q = useData('/api/quota');
  useEffect(() => { const on = () => q.reload(); addEventListener('quota-changed', on); return () => removeEventListener('quota-changed', on); }, []);
  return q;
}
function Meter({ label, part, unit, note }) {
  const tone = part.full ? 'var(--neg)' : part.percent >= 90 ? '#F0A63A' : 'var(--cta)';
  return html`<div style="flex: 1 1 260px; min-width: 0; padding: 14px; border-radius: 16px; background: var(--surface2); border: 1px solid var(--border)">
    <div style="font-size: 12px; color: var(--muted)">${label}</div>
    <div style="display: flex; align-items: baseline; gap: 6px; margin-top: 2px; font-variant-numeric: tabular-nums"><span style="font-family: var(--font-d); font-size: 24px; font-weight: 700">${fmtN(part.used)}</span><span style="font-size: 13px; color: var(--muted)">of ${fmtN(part.limit)} ${unit}</span></div>
    <div role="img" aria-label=${`${part.percent}% used`} style="height: 8px; border-radius: 999px; background: var(--track); overflow: hidden; margin-top: 8px"><span style=${`display: block; height: 100%; width: ${Math.min(100, part.percent)}%; min-width: ${part.used ? 3 : 0}px; background: ${tone}`}></span></div>
    <div style="margin-top: 6px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums">${part.percent}% used · ${fmtN(part.remaining)} left</div>
    ${note ? html`<div style="margin-top: 2px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums">${note}</div>` : null}
  </div>`;
}
export function Quota() {
  const { notify } = useApp();
  const q = useQuota();
  const [edit, setEdit] = useState(null);
  const d = q.data;
  if (!d) return null;
  const save = async (e) => {
    e.preventDefault();
    try { await api('/api/quota', { method: 'POST', body: { messages: Number(edit.messages), campaigns: Number(edit.campaigns) } }); notify({ msg: 'Plan quota updated.' }); setEdit(null); quotaChanged(); }
    catch (err) { notify({ msg: err.message }); }
  };
  const INPUT = 'height: 36px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; width: 100%; box-sizing: border-box';
  return html`<section id="quota" class="glass" aria-labelledby="q-h" style=${SECTION}>
    <div><h2 id="q-h" style=${H2}>Plan and quota</h2><p style=${SUB}>Messages held (mentions and the comments you retrieve from the platforms) and active campaigns count against your plan. Marking posts as noise, excluding an account or removing a campaign returns quota at once.</p></div>
    ${d.messages.full ? html`<p role="alert" style="margin: 0; padding: 10px 12px; border-radius: 12px; background: var(--neg-soft); color: var(--neg-text); font-size: 13px; font-weight: 600">The message quota is full, so new mentions are not being collected. Mark posts as noise or remove a campaign to free space.</p>` : null}
    <div style="display: flex; flex-wrap: wrap; gap: 12px"><${Meter} label="Messages" part=${d.messages} unit="messages" note=${`${fmtN(d.messages.posts)} ${d.messages.posts === 1 ? 'mention' : 'mentions'} · ${fmtN(d.messages.comments)} retrieved ${d.messages.comments === 1 ? 'comment' : 'comments'}`} /><${Meter} label="Campaigns" part=${d.campaigns} unit="campaigns" /></div>
    <p style="margin: 0; font-size: 12px; color: var(--label)">Returned so far: ${fmtN(d.returned.deletedPosts)} ${d.returned.deletedPosts === 1 ? 'post' : 'posts'} marked as noise (kept 30 days under Noise, restorable) and ${fmtN(d.returned.removedCampaigns)} removed ${d.returned.removedCampaigns === 1 ? 'campaign' : 'campaigns'}. Messages counted are those this app holds now; periods you have not opened yet are not loaded.</p>
    ${edit ? html`<form onSubmit=${save} style="display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end">
      <label style="flex: 1 1 160px; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Message quota<input type="number" min="100" step="1" value=${edit.messages} onInput=${(e) => setEdit({ ...edit, messages: e.currentTarget.value })} style=${INPUT} /></label>
      <label style="flex: 1 1 160px; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Campaign quota<input type="number" min="1" step="1" value=${edit.campaigns} onInput=${(e) => setEdit({ ...edit, campaigns: e.currentTarget.value })} style=${INPUT} /></label>
      <button class="btn btn-cta">Save</button><button type="button" class="btn" onClick=${() => setEdit(null)}>Cancel</button>
    </form>` : html`<button type="button" class="btn" style="align-self: flex-start" onClick=${() => setEdit({ messages: d.messages.limit, campaigns: d.campaigns.limit })}>Change plan limits</button>`}
  </section>`;
}

// AI tagging: entities and image objects. A per-post cost with its own credit limit, apart from the AI allowance.
export function Tagging() {
  const { notify } = useApp();
  const t = useData('/api/tagging');
  const [cap, setCap] = useState(null);
  const d = t.data;
  useEffect(() => { if (!d?.enabled || d.capReached || d.error || !(d.running || d.entities?.pending || d.objects?.pending)) return undefined; const id = setTimeout(t.reload, 4000); return () => clearTimeout(id); }, [d]);
  if (!d || d.entities === undefined) return null;
  const set = async (body, msg) => { try { await api('/api/tagging', { method: 'POST', body }); notify({ msg }); setCap(null); t.reload(); } catch (e) { notify({ msg: e.message }); } };
  const used = d.capUsd ? Math.min(1, d.spentUsd / d.capUsd) : 1;
  const INPUT = 'height: 36px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px';
  const line = (label, p) => html`<div style="flex: 1 1 220px; min-width: 0; padding: 12px 14px; border-radius: 14px; background: var(--surface2); border: 1px solid var(--border)"><div style="font-size: 12px; color: var(--muted)">${label}</div><div style="font-family: var(--font-d); font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums">${fmtN(p.tagged)} <span style="font-size: 13px; font-weight: 500; color: var(--muted)">of ${fmtN(p.total)}</span></div><div style="font-size: 12px; color: var(--muted)">${p.pending ? `${fmtN(p.pending)} waiting` : 'all done'}</div></div>`;
  return html`<section id="tagging" class="glass" aria-labelledby="tg-h" style=${SECTION}>
    <div><h2 id="tg-h" style=${H2}>AI tagging</h2><p style=${SUB}>AI reads each post to find named entities, and looks at its picture to list what is in it. This is a cost per post, so it has its own credit limit, separate from the AI allowance in the header.</p></div>
    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px">
      <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700"><input type="checkbox" checked=${d.enabled} onChange=${() => set({ enabled: !d.enabled }, d.enabled ? 'AI tagging switched off.' : 'AI tagging switched on.')} style="width: 16px; height: 16px; accent-color: var(--cta)" />Tag posts with AI</label>
      <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted)">Posts from
        <select value=${d.window} onChange=${(e) => set({ window: e.currentTarget.value }, 'Tagging period updated.')} style=${INPUT}><option value="today">today</option><option value="7d">the last 7 days</option><option value="30d">the last 30 days</option></select></label>
    </div>
    <div>
      <div style="display: flex; align-items: baseline; gap: 6px; font-variant-numeric: tabular-nums"><span style="font-family: var(--font-d); font-size: 22px; font-weight: 700">${creditsNumber(d.spentUsd)}</span><span style="font-size: 13px; color: var(--muted)">of ${fmtCredits(d.capUsd)} used</span></div>
      <div role="img" aria-label=${`${Math.round(used * 100)}% of the tagging credit limit used`} style="height: 8px; border-radius: 999px; background: var(--track); overflow: hidden; margin-top: 8px"><span style=${`display: block; height: 100%; width: ${(used * 100).toFixed(1)}%; background: ${d.capReached ? 'var(--neg)' : 'var(--cta)'}`}></span></div>
    </div>
    ${d.error ? html`<p role="alert" style="margin: 0; font-size: 13px; color: var(--neg-text)">Tagging stopped: ${d.error}. It tries again by itself.</p>`
      : d.capReached ? html`<p role="status" style="margin: 0; font-size: 13px; color: var(--muted)">The limit is reached, so tagging is paused. Raise it to continue.</p>`
      : d.enabled && d.running ? html`<p role="status" style="margin: 0; font-size: 13px; color: var(--muted)"><span class="spinner" style="display: inline-block; vertical-align: -2px; width: 12px; height: 12px"></span> Tagging now…</p>` : null}
    <div style="display: flex; flex-wrap: wrap; gap: 12px">${line('Posts tagged for entities', d.entities)}${line('Images analysed', d.objects)}</div>
    ${cap === null ? html`<button type="button" class="btn" style="align-self: flex-start" onClick=${() => setCap(String(Math.round(toCredits(d.capUsd))))}>Change credit limit</button>`
      : html`<form onSubmit=${(e) => { e.preventDefault(); set({ capUsd: fromCredits(cap) }, 'Tagging credit limit updated.'); }} style="display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end">
        <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Credit limit (total)<input type="number" min="0" max="1000000" step="1" value=${cap} onInput=${(e) => setCap(e.currentTarget.value)} style=${INPUT} /></label>
        <button class="btn btn-cta">Save</button><button type="button" class="btn" onClick=${() => setCap(null)}>Cancel</button></form>`}
    <p style="margin: 0; font-size: 12px; color: var(--label)">The limit is a running total, not a monthly budget. A picture shared by many posts is analysed once. Results show under Dashboards → Entities.</p>
  </section>`;
}

// Video news: which YouTube news programmes to follow, and whether their new videos are summarised automatically.
export function VideoProgrammes() {
  const { notify, lang } = useApp();
  const p = useData('/api/video-news/programmes');
  const [name, setName] = useState('');
  const [cap, setCap] = useState(null);
  const d = p.data;
  if (!d) return null;
  const save = async (names, msg) => { try { await api('/api/video-news/programmes', { method: 'POST', body: { names } }); notify({ msg }); p.reload(); } catch (e) { notify({ msg: e.message }); } };
  const auto = async (body, msg) => { try { await api('/api/video-news/auto', { method: 'POST', body }); notify({ msg }); setCap(null); p.reload(); } catch (e) { notify({ msg: e.message }); } };
  const has = (n) => d.programmes.some((x) => x.toLowerCase() === n.toLowerCase());
  const add = (n) => { const v = n.trim(); if (!v || has(v)) return; save([...d.programmes, v], `${v} added.`); setName(''); };
  const a = d.auto, used = a.capUsd ? Math.min(1, a.spentUsd / a.capUsd) : 1;
  const INPUT = 'height: 36px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px';
  const open = d.suggestions.filter((x) => !x.listed).slice(0, 18);
  return html`<section id="video-news" class="glass" aria-labelledby="vn-h" style=${SECTION}>
    <div><h2 id="vn-h" style=${H2}>Video news programmes</h2><p style=${SUB}>The YouTube news programmes to follow. Their videos that match your campaigns appear under Dashboards → Video news, where AI writes down what is said and sums it up.</p></div>
    <div>
      <div style="font-size: 12px; font-weight: 700; color: var(--muted); margin-bottom: 6px">Following ${fmtN(d.programmes.length)} of up to 60</div>
      ${d.programmes.length ? html`<div style="display: flex; flex-wrap: wrap; gap: 6px">${d.programmes.map((n) => html`<span style="display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 6px 0 12px; border-radius: 999px; background: var(--cta-soft); color: var(--accent-text); font-size: 13px; font-weight: 600">${n}<button type="button" aria-label=${`Stop following ${n}`} onClick=${() => save(d.programmes.filter((x) => x !== n), `${n} removed.`)} style="width: 24px; height: 24px; border-radius: 999px; border: 0; background: transparent; color: inherit; font-size: 15px; line-height: 1">×</button></span>`)}</div>`
        : html`<p style="margin: 0; font-size: 13px; color: var(--muted)">None yet. Add from the channels below, or type a channel name exactly as YouTube shows it.</p>`}
    </div>
    <form onSubmit=${(e) => { e.preventDefault(); add(name); }} style="display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end">
      <label style="flex: 1 1 240px; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Add a programme by channel name<input value=${name} maxlength="120" onInput=${(e) => setName(e.currentTarget.value)} placeholder="Channel name on YouTube" style=${INPUT} /></label>
      <button class="btn" disabled=${!name.trim()}>Add</button>
    </form>
    ${open.length ? html`<div>
      <div style="font-size: 12px; font-weight: 700; color: var(--muted); margin-bottom: 6px">YouTube channels in your data, last 30 days (most videos first)</div>
      <div style="display: flex; flex-wrap: wrap; gap: 6px">${open.map((x) => html`<button type="button" onClick=${() => add(x.name)} title=${`Follow ${x.name}`} style="height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px">+ ${x.name} <span style="color: var(--label); font-variant-numeric: tabular-nums">${fmtN(x.videos)}</span></button>`)}</div>
    </div>` : null}
    <div style="border-top: 1px solid var(--border); padding-top: 14px; display: flex; flex-direction: column; gap: 10px">
      <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700"><input type="checkbox" checked=${a.enabled} onChange=${() => auto({ enabled: !a.enabled, lang }, a.enabled ? 'Automatic video summaries switched off.' : 'Automatic video summaries switched on.')} style="width: 16px; height: 16px; accent-color: var(--cta)" />Summarise today's new videos from these programmes automatically</label>
      <p style="margin: 0; font-size: 12px; color: var(--muted)">Off: a video is summarised when someone asks, against the AI allowance. On: new videos are summarised as they arrive, as a background cost with its own credit limit (roughly a fifth of a credit per minute of video; lengths are not known before a video is read).</p>
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 13px; font-variant-numeric: tabular-nums">
        <span><b>${creditsNumber(a.spentUsd)}</b> of ${fmtCredits(a.capUsd)} used</span>
        <span role="img" aria-label=${`${Math.round(used * 100)}% of the video credit limit used`} style="flex: 1 1 160px; height: 8px; border-radius: 999px; background: var(--track); overflow: hidden"><span style=${`display: block; height: 100%; width: ${(used * 100).toFixed(1)}%; background: ${a.capReached ? 'var(--neg)' : 'var(--cta)'}`}></span></span>
        <span style="color: var(--muted)">Today: ${fmtN(a.today.videos)} ${a.today.videos === 1 ? 'video' : 'videos'}, ${fmtN(a.today.pending)} waiting</span>
      </div>
      ${a.error ? html`<p role="alert" style="margin: 0; font-size: 13px; color: var(--neg-text)">Stopped: ${a.error}. It tries again by itself.</p>` : null}
      ${cap === null ? html`<button type="button" class="btn" style="align-self: flex-start" onClick=${() => setCap(String(Math.round(toCredits(a.capUsd))))}>Change credit limit</button>`
        : html`<form onSubmit=${(e) => { e.preventDefault(); auto({ capUsd: fromCredits(cap) }, 'Video credit limit updated.'); }} style="display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end">
          <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted)">Credit limit (total)<input type="number" min="0" max="1000000" step="1" value=${cap} onInput=${(e) => setCap(e.currentTarget.value)} style=${INPUT} /></label>
          <button class="btn btn-cta">Save</button><button type="button" class="btn" onClick=${() => setCap(null)}>Cancel</button></form>`}
    </div>
  </section>`;
}

// Lemon8: an extra source read from Lemon8's public pages, by keyword, into the campaigns.
export function Lemon8Source() {
  const { notify, tz } = useApp();
  const l = useData('/api/lemon8');
  const [words, setWords] = useState({});
  const [regions, setRegions] = useState(null);
  const d = l.data;
  useEffect(() => { if (!d?.running) return undefined; const id = setTimeout(l.reload, 4000); return () => clearTimeout(id); }, [d]);
  if (!d || !d.available) return null;
  const post = async (path, body, msg) => { try { await api(path, { method: 'POST', body }); if (msg) notify({ msg }); l.reload(); } catch (e) { notify({ msg: e.message }); } };
  const INPUT = 'height: 36px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 13px; min-width: 0';
  const saveWords = (c) => { const raw = words[c.id]; if (raw === undefined) return; const list = raw.split(',').map((x) => x.trim()).filter(Boolean); post('/api/lemon8', { keywords: { [c.id]: list } }, list.length ? `Lemon8 keywords saved for ${c.name}.` : `${c.name} is no longer collected from Lemon8.`); setWords(({ [c.id]: _, ...rest }) => rest); };
  const when = (iso) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  const last = d.last;
  return html`<section id="lemon8" class="glass" aria-labelledby="l8-h" style=${SECTION}>
    <div><h2 id="l8-h" style=${H2}>Lemon8 source</h2><p style=${SUB}>Lemon8 has no data service, so this reads its public hashtag and keyword pages for each campaign's keywords and adds the posts it finds as a Lemon8 channel. Each run asks for at most ${d.perRun.listPages} keyword pages and ${d.perRun.posts} posts, ${d.perRun.pauseSeconds} seconds apart, and it stops and waits if Lemon8 refuses.</p></div>
    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px">
      <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700"><input type="checkbox" checked=${d.enabled} onChange=${() => post('/api/lemon8', { enabled: !d.enabled }, d.enabled ? 'Lemon8 source switched off.' : `Lemon8 source switched on. It runs every ${Math.round(d.intervalMin / 60)} hours.`)} style="width: 16px; height: 16px; accent-color: var(--cta)" />Collect from Lemon8</label>
      <form onSubmit=${(e) => { e.preventDefault(); post('/api/lemon8', { regions: (regions ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) }, 'Lemon8 regions saved.'); setRegions(null); }} style="display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted)">
        <label style="display: inline-flex; align-items: center; gap: 8px">Regions<input value=${regions ?? d.regions.join(', ')} onInput=${(e) => setRegions(e.currentTarget.value)} aria-describedby="l8-reg" style=${`${INPUT}; width: 110px`} /></label>
        ${regions !== null ? html`<button class="btn">Save</button>` : null}
      </form>
      <button type="button" class="btn" disabled=${!d.enabled || d.running || Boolean(d.coolDownUntil)} onClick=${() => post('/api/lemon8/run', {}, 'Collecting from Lemon8…')}>${d.running ? 'Collecting…' : 'Collect now'}</button>
    </div>
    <p id="l8-reg" style="margin: 0; font-size: 12px; color: var(--label)">Regions are Lemon8's two-letter country codes, for example th, id, my, vn; up to four.</p>
    <div style="overflow-x: auto"><table class="rtable" style="width: 100%; min-width: 520px; border-collapse: collapse; font-size: 13px">
      <thead><tr style="color: var(--label); font-size: 12px; text-align: left"><th scope="col" style="padding: 8px 10px; font-weight: 600">Campaign</th><th scope="col" style="padding: 8px 10px; font-weight: 600">Lemon8 keywords (comma separated, up to five; empty = not collected)</th></tr></thead>
      <tbody>${d.campaigns.map((c) => html`<tr style="border-top: 1px solid var(--border)">
        <td style="padding: 8px 10px; font-weight: 700; white-space: nowrap">${c.name}</td>
        <td style="padding: 8px 10px"><form onSubmit=${(e) => { e.preventDefault(); saveWords(c); }} style="display: flex; gap: 8px">
          <input aria-label=${`Lemon8 keywords for ${c.name}`} value=${words[c.id] ?? c.keywords.join(', ')} onInput=${(e) => setWords({ ...words, [c.id]: e.currentTarget.value })} style=${`${INPUT}; flex: 1`} />
          ${words[c.id] !== undefined ? html`<button class="btn">Save</button>` : null}</form></td>
      </tr>`)}</tbody></table></div>
    <div style="font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums">
      <b style="color: var(--text)">${fmtN(d.stored ?? 0)}</b> Lemon8 ${d.stored === 1 ? 'post' : 'posts'} held.
      ${last ? html` Last run ${when(last.at)}: ${fmtN(last.seen)} posts listed on ${fmtN(last.listPages)} pages, ${fmtN(last.added)} added, ${fmtN(last.known)} already held, ${fmtN(last.tooOld)} older than 95 days, ${fmtN(last.offTopic)} without the keyword in their text; ${fmtN(last.requests)} page requests in ${fmtN(last.seconds)} s.` : ' Not run yet.'}
      ${d.enabled && d.nextRunAt ? html` Next run about ${when(d.nextRunAt)}.` : ''}
    </div>
    ${d.posts?.length ? html`<div>
      <div style="font-size: 12px; font-weight: 700; color: var(--muted); margin-bottom: 6px">Newest Lemon8 posts held</div>
      <div style="display: flex; flex-direction: column; gap: 6px">${d.posts.map((p) => html`<div style="display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; padding: 8px 12px; border-radius: 12px; background: var(--surface2); border: 1px solid var(--border); font-size: 13px">
        <span style="display: inline-flex; align-items: center; gap: 6px; color: var(--label); font-variant-numeric: tabular-nums; white-space: nowrap"><${PostTime} at=${p.publishedAt} tz=${tz} /><${LangTag} m=${{ lang: p.lang, channelId: 12 }} /></span>
        <a href=${/^https:\/\//.test(p.url || '') ? p.url : '#'} target="_blank" rel="noopener noreferrer" style="flex: 1 1 260px; min-width: 0; font-weight: 600; color: var(--text); overflow-wrap: anywhere">${p.title || 'Untitled post'}</a>
        <span style="color: var(--muted)">${p.author}</span>
        <span style="color: var(--muted)">${d.campaigns.filter((c) => p.campaignIds.includes(c.id)).map((c) => c.name).join(', ')}</span>
        <span style="color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap">${p.sentiment || 'unscored'} · ${fmtN(p.engagement)} engagement · ${fmtN(p.views)} reads</span>
      </div>`)}</div>
      <p style="margin: 6px 0 0; font-size: 12px; color: var(--label)">In My Data and the dashboards a Lemon8 post shows in the period it was published in. These are older than 30 days, so they appear only under Last 60D or Last 90D.</p>
    </div>` : null}
    ${last?.error ? html`<p role="alert" style="margin: 0; font-size: 13px; color: var(--neg-text)">${last.error}.${d.coolDownUntil ? ` Paused until about ${when(d.coolDownUntil)}.` : ''}</p>` : null}
    <p style="margin: 0; font-size: 12px; color: var(--label)">Lemon8's public pages show posts it relates to a keyword, not every new post, so this is a sample that leans to older posts, not full coverage. Check Lemon8's terms before using this for a client.</p>
  </section>`;
}
