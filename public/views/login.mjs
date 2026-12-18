// Sign-in page: a slow picture of what the product does (posts from every channel circling the brand) beside the form.
// All movement is CSS (styles.css, "Sign-in"), only moves and fades, and stops for people who ask for less motion.
// With LOGIN_PREVIEW=1 the page shows the default user (and can fill it in), so a reviewer can get in.
// With Google sign-in set up, "Sign in with Google" comes first; a refused Google sign-in comes back as ?google=<code>.
// The username form only signs in after a person has pressed a key, clicked or tapped on the page: a password manager
// that fills in and submits saved logins as the page loads (scripted events, which the browser marks as not trusted)
// signed the shared account straight back in after every sign-out (seen on 18 Dec 2026).
import { html, api, pref, useState, useEffect, useRef } from '../lib.mjs';

const ic = (d, size = 20) => html`<svg aria-hidden="true" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const G = {
  chat: html`<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z"/>`, photo: html`<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 17 5-5 4 4 3-3 4 4"/>`,
  play: html`<rect x="3" y="5" width="18" height="14" rx="4"/><path d="m10.5 9 4.5 3-4.5 3z"/>`, news: html`<path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 13h7M7 16h4"/>`,
  heart: html`<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>`, mic: html`<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>`,
  share: html`<circle cx="6" cy="12" r="2.5"/><circle cx="17" cy="6" r="2.5"/><circle cx="17" cy="18" r="2.5"/><path d="m8.3 10.8 6.5-3.6M8.3 13.2l6.5 3.6"/>`,
  eye: html`<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`, eyeOff: html`<path d="M4 4l16 16M9.9 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.8M6.2 6.7A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 4.8-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2"/>`,
};
// Each ring: its size, how long one turn takes, which way, and what sits on it (angle, picture, mood colour).
const RINGS = [
  ['46%', 70, 1, [[20, 'chat', 'pos'], [200, 'heart', 'neu']]],
  ['72%', 110, -1, [[60, 'photo', 'neu'], [175, 'play', 'pos'], [290, 'news', 'neg']]],
  ['98%', 160, 1, [[10, 'mic', 'neu'], [130, 'share', 'pos'], [235, 'chat', 'neg']]],
];
// Cities that light up on the map behind the orbit, in the units of sea-map.svg (500 × 405): Yangon, Bangkok, Hanoi,
// Ho Chi Minh City, Kuala Lumpur, Singapore, Jakarta, Manila.
const CITIES = [[47, 122], [90, 152], [143, 80], [151, 182], [102, 259], [123, 276], [153, 352], [295, 144]];
// Google's own "G", as its sign-in button guidelines ask.
const GLOGO = html`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
const GOOGLE_ERR = {
  cancelled: 'Google sign-in was cancelled.',
  domain: (d) => `That Google account cannot sign in here. Use your work account on ${d}.`,
  expired: 'The Google sign-in took too long or was started in another tab. Try again.',
  failed: 'Google sign-in did not work. Try again.',
  busy: 'Too many tries. Wait a minute and try again.',
};
const orList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}`);

function Orbit() {
  return html`<div class="orbit" aria-hidden="true">
    <div class="sea"><div class="sea-dots"></div>${CITIES.map(([x, y], i) => html`<i class="sea-city" style=${`left: ${x / 5}%; top: ${y / 4.05}%; --at: ${i * 1.1}s`}></i>`)}</div>
    <i class="orbit-pulse"></i><i class="orbit-pulse late"></i>
    ${RINGS.map(([size, secs, dir, on]) => html`<div class="orbit-ring" style=${`width: ${size}; height: ${size}; --turn: ${secs}s; --dir: ${dir > 0 ? 'normal' : 'reverse'}`}>
      ${on.map(([a, g, mood]) => html`<span class="orbit-arm" style=${`transform: rotate(${a}deg)`}><span class="orbit-node" style=${`--back: ${-a}deg`}><span class=${`orbit-tile mood-${mood}`}>${ic(G[g])}</span></span></span>`)}
    </div>`)}
    <div class="orbit-core"><img src="/dxt360-logo.svg" alt="" /></div>
  </div>`;
}

export function Login({ session, onSignedIn }) {
  const [username, setUsername] = useState(''), [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(null), [seen, setSeen] = useState(false);
  const g = session.google;
  // Has a person done anything on this page yet? Only real input counts (isTrusted), never a script's.
  const person = useRef(false);
  useEffect(() => {
    const on = (e) => { if (e.isTrusted) person.current = true; };
    const kinds = ['pointerdown', 'keydown', 'click'];
    kinds.forEach((k) => addEventListener(k, on, true));
    return () => kinds.forEach((k) => removeEventListener(k, on, true));
  }, []);
  // Set by Sign out, so the page can say so (once).
  const [signedOut] = useState(() => { const v = sessionStorage.getItem('dx-signed-out') === '1'; sessionStorage.removeItem('dx-signed-out'); return v; });
  // A refused Google sign-in: show why once, and take the code out of the address.
  useEffect(() => {
    const code = new URLSearchParams(location.search).get('google');
    if (!code) return;
    history.replaceState(null, '', location.pathname);
    const m = GOOGLE_ERR[code] || GOOGLE_ERR.failed;
    setError({ text: typeof m === 'function' ? m(orList(g?.domains || [])) : m, at: Date.now() });
  }, []);
  // The theme chosen in the app also applies here (the app itself is not running yet).
  useEffect(() => { document.body.className = 'dx' + (pref.get('theme', 'dark') === 'light' ? ' light' : ''); }, []);
  const p = session.preview;
  const submit = async (e) => {
    e.preventDefault();
    // A submit nobody made (a password manager's automatic one) is ignored; the person can still press Sign in.
    if (busy || !person.current) return;
    setBusy(true); setError(null);
    try { await api('/api/login', { method: 'POST', body: { username, password } }); onSignedIn(); }
    catch (err) { setError({ text: err.status === 429 ? 'Too many tries. Wait a minute and try again.' : err.status === 401 ? 'That username or password is not right.' : err.message, at: Date.now() }); setBusy(false); }
  };
  return html`<main class="login">
    <section class="login-scene">
      <${Orbit} />
      <div class="login-words"><h2>Every conversation about your brand, in one place</h2><p>Posts from social media, news, video and forums, sorted by who said it, how they feel and how far it went.</p></div>
    </section>
    <section class="login-side">
      <div class="login-box">
        <h1 id="login-h">Sign in</h1>
        ${signedOut && !error ? html`<p role="status" class="login-note">You are signed out.</p>` : null}
        ${g ? html`<a class="btn login-google" href="/api/auth/google" onClick=${() => setBusy(true)}>${GLOGO}<span>Sign in with Google</span></a>
          ${error && !username ? html`<p role="alert" class="login-error" key=${error.at}>${error.text}</p>` : null}
          <div class="login-or"><span>or with a username</span></div>` : null}
        ${session.ready === false ? html`<p role="alert" class="login-error">No account is set up yet. Add LOGIN_USER and LOGIN_PASSWORD to .env.local on the server, then restart the app.</p>` : html`
        <form onSubmit=${submit} aria-labelledby="login-h">
          <label>Username<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus=${!g} value=${username} onInput=${(e) => setUsername(e.currentTarget.value)} /></label>
          <label>Password<span class="login-pass"><input name="password" type=${seen ? 'text' : 'password'} autocomplete="current-password" required value=${password} onInput=${(e) => setPassword(e.currentTarget.value)} />
            <button type="button" aria-label=${seen ? 'Hide password' : 'Show password'} aria-pressed=${seen} onClick=${() => setSeen(!seen)}>${ic(seen ? G.eyeOff : G.eye, 18)}</button></span></label>
          ${error && (!g || username) ? html`<p role="alert" class="login-error" key=${error.at}>${error.text}</p>` : null}
          <button class="btn btn-cta login-go" disabled=${busy}>${busy ? html`<span class="spinner" aria-hidden="true"></span>Signing in…` : 'Sign in'}</button>
        </form>`}
        ${p ? html`<section class="login-preview" aria-label="Preview access">
          <div><b>Preview access</b><div>Username <code>${p.username}</code> · Password <code>${p.password}</code></div></div>
          <button type="button" class="btn" onClick=${() => { setUsername(p.username); setPassword(p.password); setError(null); }}>Fill in</button>
        </section>` : null}
      </div>
    </section>
  </main>`;
}
