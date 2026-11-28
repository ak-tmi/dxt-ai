// Sign-in page. One shared account gates the app's pages. While the built-in preview credentials are in use the
// page shows them (and can fill them in), so a reviewer can get in; with your own credentials set it does not.
import { html, api, useState } from '../lib.mjs';

const INPUT = 'height: 46px; padding: 0 14px; border-radius: 14px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font: inherit; font-size: 15px; width: 100%; box-sizing: border-box';
const LABEL = 'display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600; color: var(--muted)';

export function Login({ session, onSignedIn }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const p = session.preview;
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try { await api('/api/login', { method: 'POST', body: { username, password } }); onSignedIn(); }
    catch (err) { setError(err.status === 429 ? 'Too many tries. Wait a minute and try again.' : err.status === 401 ? 'That username or password is not right.' : err.message); setBusy(false); }
  };
  return html`<main style="min-height: 100vh; min-height: 100dvh; display: flex; align-items: center; justify-content: center; padding: 24px 16px; box-sizing: border-box">
    <div style="width: 100%; max-width: 400px; display: flex; flex-direction: column; gap: 18px">
      <div style="display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center">
        <img src="/dxt360-logo.svg" alt="DXT360" style="height: 38px; width: auto" />
        ${session.accountName ? html`<div style="font-size: 14px; font-weight: 600; color: var(--muted)">${session.accountName}</div>` : null}
      </div>
      <form class="glass" onSubmit=${submit} aria-labelledby="login-h" style="border-radius: 24px; padding: 24px; display: flex; flex-direction: column; gap: 16px">
        <h1 id="login-h" style="margin: 0; font-family: var(--font-d); font-weight: 800; font-size: 26px; letter-spacing: -0.025em">Sign in</h1>
        <label style=${LABEL}>Username
          <input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required value=${username} onInput=${(e) => setUsername(e.currentTarget.value)} style=${INPUT} /></label>
        <label style=${LABEL}>Password
          <input name="password" type="password" autocomplete="current-password" required value=${password} onInput=${(e) => setPassword(e.currentTarget.value)} style=${INPUT} /></label>
        ${error ? html`<p role="alert" style="margin: 0; font-size: 13px; font-weight: 600; color: var(--neg-text)">${error}</p>` : null}
        <button class="btn btn-cta" disabled=${busy} style="height: 46px; font-size: 15px; justify-content: center">${busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      ${p ? html`<section aria-label="Preview access" style="border-radius: 18px; padding: 14px 16px; border: 1px dashed var(--accent-text); background: var(--cta-soft); display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 13px; line-height: 1.5">
        <div style="flex: 1 1 200px; min-width: 0">
          <div style="font-weight: 700; color: var(--accent-text)">Preview access</div>
          <div>Username <b style="font-variant-ligatures: none">${p.username}</b> · Password <b style="font-variant-ligatures: none">${p.password}</b></div>
        </div>
        <button type="button" class="btn" onClick=${() => { setUsername(p.username); setPassword(p.password); setError(null); }}>Fill in</button>
      </section>` : null}
    </div>
  </main>`;
}
