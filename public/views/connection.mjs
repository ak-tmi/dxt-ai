// The DXT360 connection in Settings: the saved details, redacted by the server (the full values never reach the
// browser), and the change of key. A new key means another account's data, so everything collected is deleted first:
// the dialog says exactly what goes and asks for a typed word. KeyChanged is the same question when the key was changed
// outside the app.
import { Loading } from '../components.mjs';
import { html, api, useApp, useData, fmtN, pref, useState, useEffect, useRef } from '../lib.mjs';

const n_ = (n, one, many = `${one}s`) => `${fmtN(n)} ${n === 1 ? one : many}`;
const WARN = html`<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex: none"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>`;

// What goes and what stays, in the numbers of this installation.
function Impact({ impact: x, download = false }) {
  return html`<div class="critical" id="critical">
    <div class="critical-head">${WARN}<b>Critical: all data in the app will be deleted</b></div>
    <p>An API key belongs to one DXT360 account. Data from two accounts must not mix, so changing the key deletes:</p>
    <ul>
      <li><b>${n_(x.posts, 'post')}</b> with their tags, comments, engagement history and noise marks</li>
      <li><b>${n_(x.reports, 'report')}</b>, <b>${n_(x.dashboards, 'dashboard')}</b>, <b>${n_(x.summaries, 'AI summary', 'AI summaries')}</b> and the export list</li>
      <li><b>${n_(x.keys, 'API key')}</b> and <b>${n_(x.webhooks, 'webhook')}</b>: tools connected to this app stop working</li>
      <li>Excluded accounts, brand roles and removed campaigns</li>
    </ul>
    <p>Kept: AI credits used and limits, your rules and prompts, report look and templates, account name and sign-in. Data in DXT360 itself is not changed.</p>
    <p><b>This cannot be undone.</b>${download ? ' Download the reports you need first.' : ''}</p>
  </div>`;
}
const Confirm = ({ word, value, onInput }) => html`<label class="field">Type ${word} to confirm<input name="confirm-reset" autocomplete="off" autocapitalize="characters" spellcheck="false" value=${value} onInput=${(e) => onInput(e.currentTarget.value.trim())} /></label>`;

function KeyDialog({ c, onClose }) {
  const ref = useRef(null);
  const [key, setKey] = useState(''), [more, setMore] = useState(!c.username), [user, setUser] = useState(''), [pass, setPass] = useState('');
  const [word, setWord] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(null), [done, setDone] = useState(null);
  // A native dialog: it lies over the whole page wherever it is drawn, keeps the focus inside and gives it back.
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  // Esc closes it, a click beside it does not: what was typed here is not lost by accident.
  const onCancel = (e) => { e.preventDefault(); if (!busy && !done) onClose(); };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { const r = await api('/api/connection/key', { method: 'POST', body: { apiKey: key, ...(more ? { username: user, password: pass } : {}), confirm: word } }); pref.set('campaigns', []); setKey(''); setPass(''); setDone(r.removed); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const ok = key.trim() && word === c.confirmWord && (!more || (user.trim() && pass));
  return html`<dialog class="modal-wrap modal-top" ref=${ref} role="alertdialog" aria-labelledby="key-h" aria-describedby="critical" onCancel=${onCancel}><form class="modal glass modal-tall" onSubmit=${submit}>
    ${done ? html`<h3 id="key-h">API key changed</h3>
      <p id="critical" role="status" style="margin: 0; line-height: 1.5">The new key works and is saved. ${n_(done.posts, 'post')} and everything made from them were deleted. The app is now collecting posts with the new key; the first ones appear within a minute.</p>
      <div class="row-end"><button type="button" class="btn btn-cta" onClick=${() => location.assign('/')}>Open Home</button></div>`
    : html`<h3 id="key-h">Change the DXT360 API key</h3>
      <${Impact} impact=${c.impact} download />
      <label class="field">New API key<input name="dxt360-new-key" type="password" autocomplete="off" spellcheck="false" maxlength="500" value=${key} onInput=${(e) => setKey(e.currentTarget.value)} /></label>
      ${c.username ? html`<label class="check-row"><input type="checkbox" checked=${more} onChange=${(e) => setMore(e.currentTarget.checked)} /> The new key has its own username and password</label>` : null}
      ${more ? html`<label class="field">DXT360 username<input name="dxt360-new-username" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="500" value=${user} onInput=${(e) => setUser(e.currentTarget.value)} /></label>
        <label class="field">DXT360 password<input name="dxt360-new-password" type="password" autocomplete="new-password" maxlength="500" value=${pass} onInput=${(e) => setPass(e.currentTarget.value)} /></label>` : null}
      <${Confirm} word=${c.confirmWord} value=${word} onInput=${setWord} />
      <p class="muted small" style="margin: 0">The new key is tested with DXT360 first. If it does not work, nothing is deleted.</p>
      ${error ? html`<p role="alert" class="field-error">${error}</p>` : null}
      <div class="row-end"><button type="button" class="btn" disabled=${busy} onClick=${onClose}>Cancel</button><button class="btn btn-risk" disabled=${!ok || busy}>${busy ? 'Testing the key…' : 'Change key and delete all data'}</button></div>`}
  </form></dialog>`;
}

// The saved details under "DXT360 data API" in Settings → Connection.
export function DxtKey() {
  const d = useData('/api/connection'), c = d.data, [open, setOpen] = useState(false);
  if (!c) return d.error ? html`<p class="field-error">${d.error.message}</p>` : html`<${Loading} />`;
  const row = (name, v) => html`<div class="secret"><dt>${name}</dt><dd>${v ? html`<code>${v}</code>` : 'Not set'}</dd></div>`;
  return html`<div class="secrets">
    <dl>${row('API key', c.apiKey)}${row('Username', c.username)}${row('Password', c.password)}</dl>
    <div class="secrets-foot">
      <p>${!c.editable ? 'These come from the server’s environment. Change them there and restart; the app then asks an admin to confirm the data reset.' : c.admin ? html`<b style="color: var(--neg-text)">Changing the key deletes all data in the app.</b> You will see what goes before you confirm.` : 'Only the admin can change the key, because that deletes all data in the app.'}</p>
      ${c.editable && c.admin ? html`<button type="button" class="btn btn-risk-line" onClick=${() => { d.reload(); setOpen(true); }}>${c.apiKey ? 'Change API key' : 'Add API key'}</button>` : null}
    </div>
    ${open ? html`<${KeyDialog} c=${c} onClose=${() => setOpen(false)} />` : null}
  </div>`;
}

// Shown instead of the app while the key in use is not the one the stored data came from.
export function KeyChanged({ session }) {
  const d = useData('/api/connection'), c = d.data;
  const [word, setWord] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const go = async (e) => { e.preventDefault(); setBusy(true); setError(null); try { await api('/api/connection/reset', { method: 'POST', body: { confirm: word } }); pref.set('campaigns', []); location.assign('/'); } catch (err) { setError(err.message); setBusy(false); } };
  const out = async () => { try { await api('/api/logout', { method: 'POST', body: {} }); } finally { dispatchEvent(new Event('signed-out')); } };
  return html`<main class="held"><form class="glass held-card" onSubmit=${go} aria-labelledby="held-h">
    <img src="/dxt360-logo.svg" alt="DXT360" style="height: 30px; width: auto; align-self: flex-start" />
    <h1 id="held-h">The DXT360 API key has changed</h1>
    <p>The key was changed outside the app, and the stored data came from the previous one. Nothing is shown or collected until this is settled.</p>
    ${d.error ? html`<p role="alert" class="field-error">${d.error.message}</p>` : !c ? null : c.admin ? html`<${Impact} impact=${c.impact} />
      <p>To keep the data, put the previous key back and restart the app.</p>
      <${Confirm} word=${c.confirmWord} value=${word} onInput=${setWord} />
      ${error ? html`<p role="alert" class="field-error">${error}</p>` : null}`
    : html`<p><b>An admin has to decide.</b> Ask them to sign in and confirm the data reset, or to put the previous key back.</p>`}
    <div class="row-end">${session.loginEnabled ? html`<button type="button" class="btn" onClick=${out}>Sign out</button>` : null}${c?.admin ? html`<button class="btn btn-risk" disabled=${busy || word !== c.confirmWord}>${busy ? 'Deleting…' : 'Delete all data and continue'}</button>` : null}</div>
  </form></main>`;
}
