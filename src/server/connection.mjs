// The DXT360 connection as Settings shows and changes it.
//
// A key belongs to one DXT360 account, so data collected with one key must never be mixed with data from another:
// changing the key removes everything collected with the old one (store.resetData). The app keeps a one-way mark of
// the key its data came from. If the key is changed elsewhere (npm run setup, an environment variable), the mark no
// longer matches at the next start, and the app holds still until an admin confirms the reset or the old key is back.
//
// The saved values never leave the server: the browser gets redacted forms only.
import crypto from 'node:crypto';
import { readJson, sendJson, HttpError } from './http.mjs';

export const DXT_FIELDS = ['DXT360_USERNAME', 'DXT360_PASSWORD', 'DXT360_API_KEY'];
export const CONFIRM_WORD = 'RESET';
const DOTS = '••••••••';

// First four and last four characters of a long key; less for a shorter one; none for a very short one. The number
// of dots is fixed, so the length is not given away.
export function redactKey(v) {
  const s = String(v || ''); if (!s) return null;
  return s.length >= 24 ? `${s.slice(0, 4)}${DOTS}${s.slice(-4)}` : s.length >= 12 ? `${DOTS}${s.slice(-3)}` : DOTS;
}
export function redactUser(v) {
  const s = String(v || ''); if (!s) return null;
  const at = s.lastIndexOf('@'), name = at > 0 ? s.slice(0, at) : s;
  return `${name.length > 3 ? name.slice(0, 2) : ''}${DOTS}${at > 0 ? s.slice(at) : ''}`;
}
export const keyMark = (key) => crypto.createHash('sha256').update(`dxt360-key:${key}`).digest('hex');

// True when the stored data was collected with another key. The first key ever seen is taken as the data's own.
export function keyChanged(store, key) {
  if (!key) return false;
  const mark = keyMark(key), had = store.kvGet('dxtKeyMark');
  if (had === mark) return false;
  if (had && store.mentionCount()) return true;
  store.kvSet('dxtKeyMark', mark);
  return false;
}

export function connectionView(secrets, sources) {
  const fixed = DXT_FIELDS.filter((k) => sources[k] === 'env');
  return { apiKey: redactKey(secrets.DXT360_API_KEY), username: redactUser(secrets.DXT360_USERNAME), password: secrets.DXT360_PASSWORD ? DOTS : null,
    // Values from the environment win at every start, so changing them here would not last.
    editable: !fixed.length };
}

// `changeKey(creds)` and `reset()` are done by the server itself (index.mjs), which rebuilds everything around them.
export function registerConnection(r, { store, secrets, sources, isAdmin, held, changeKey, reset }) {
  const admin = (req) => { if (!isAdmin(req)) throw new HttpError(403, 'Only an admin can change the DXT360 connection'); };
  const confirmed = (b) => { if (b.confirm !== CONFIRM_WORD) throw new HttpError(400, `Type ${CONFIRM_WORD} to confirm`); };
  const field = (x, name) => { const s = String(x ?? '').trim(); if (s.length > 500 || /[\u0000-\u001f\u007f]/.test(s)) throw new HttpError(400, `That ${name} is not valid`); return s; };

  r.get('/api/connection', async (req, res) => sendJson(res, 200, { ...connectionView(secrets, sources), held, admin: isAdmin(req), confirmWord: CONFIRM_WORD, impact: store.resetCounts() }));

  r.post('/api/connection/key', async (req, res) => {
    admin(req);
    if (!connectionView(secrets, sources).editable) throw new HttpError(409, 'The DXT360 key is set in the server’s environment. Change it there and restart the app.');
    const b = await readJson(req); confirmed(b);
    const apiKey = field(b.apiKey, 'API key'), username = field(b.username, 'username'), password = field(b.password, 'password');
    if (!apiKey) throw new HttpError(400, 'Enter the new API key');
    if (apiKey === secrets.DXT360_API_KEY && !held) throw new HttpError(400, 'That is the key in use now. Nothing was changed.');
    if (Boolean(username) !== Boolean(password)) throw new HttpError(400, 'Enter both the username and the password, or leave both empty');
    sendJson(res, 200, await changeKey({ DXT360_API_KEY: apiKey, ...(username ? { DXT360_USERNAME: username, DXT360_PASSWORD: password } : {}) }));
  });

  // The key was changed outside the app: start again with it.
  r.post('/api/connection/reset', async (req, res) => {
    admin(req); confirmed(await readJson(req));
    if (!held) throw new HttpError(409, 'The API key has not changed, so there is nothing to reset');
    sendJson(res, 200, await reset());
  });
}
