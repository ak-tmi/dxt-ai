// Translation of one post, in the post detail panel: pick a language, translate on request, show the saved result.
import { html, useApp, api, qs, fmtCredits, useState, useEffect, useMemo, useRef } from '../lib.mjs';
import { toParagraphs, langInfo } from '../text.mjs';

// Interface languages a post can be translated into, with the code a post's language tag shows for each.
const TARGETS = [['EN', 'English', 'EN'], ['ID', 'Bahasa Indonesia', 'ID'], ['MY', 'Bahasa Melayu', 'MS'], ['TH', 'Thai', 'TH']];
const LABEL = 'font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--label)';
const LINK = 'padding: 0; border: 0; background: none; color: var(--accent-text); font-size: 11px; font-weight: 700';
const cents = (n) => (n < 0.01 ? 'under 1 credit' : fmtCredits(n));

export function Translation({ m }) {
  const { lang } = useApp();
  // Starts on the interface language; the choice is kept while moving between posts.
  const [to, setTo] = useState(TARGETS.some((x) => x[0] === lang) ? lang : 'EN');
  const [d, setD] = useState(null);       // the translation shown, or null
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => { setTo(TARGETS.some((x) => x[0] === lang) ? lang : 'EN'); }, [lang]);
  // A translation made earlier is shown straight away; looking it up asks nothing of the AI.
  useEffect(() => {
    setD(null); setErr(null); setBusy(false); setHidden(false);
    let live = true;
    api(`/api/translate/${encodeURIComponent(m.id)}?${qs({ lang: to })}`).then((r) => { if (live) setD(r.translation); }).catch(() => {});
    return () => { live = false; };
  }, [m.id, to]);
  const paras = useMemo(() => (d?.text ? toParagraphs(d.text) : []), [d]);
  if (!m.title && !m.text) return null;
  const target = TARGETS.find((x) => x[0] === to);
  const already = !d && langInfo(m.lang, m.channelId)?.code === target[2];
  // The panel is reused from post to post: a reply that arrives after another post or language was opened is dropped.
  const shown = useRef('');
  shown.current = `${m.id}:${to}`;
  const run = async (refresh) => {
    const asked = shown.current, mine = () => shown.current === asked;
    setBusy(true); setErr(null);
    try { const r = await api(`/api/ai/translate/${encodeURIComponent(m.id)}`, { method: 'POST', body: { lang: to, refresh } }); if (mine()) { setD(r.translation); setHidden(false); } } catch (e) { if (mine()) setErr(e.message); } finally { if (mine()) setBusy(false); }
  };
  const box = 'flex: none; border-radius: 16px; background: var(--surface2); border: 1px solid var(--border); padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; min-width: 0';
  return html`<section aria-label="Translation" style=${box}>
    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px">
      <label style=${`${LABEL}; flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px`}><span style="flex: none">${d ? 'Translated to' : 'Translate to'}</span>
        <select value=${to} disabled=${busy} onChange=${(e) => setTo(e.target.value)} style="flex: 0 1 170px; min-width: 0; height: 32px; padding: 0 8px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; font-size: 12px; font-weight: 600; letter-spacing: 0; text-transform: none">
          ${TARGETS.map(([id, name]) => html`<option value=${id}>${name}</option>`)}
        </select>
      </label>
      ${d ? html`<button type="button" aria-expanded=${!hidden} onClick=${() => setHidden(!hidden)} style=${`${LINK}; font-size: 12px`}>${hidden ? 'Show' : 'Hide'}</button>`
      : html`<button type="button" class="btn btn-sm btn-cta" disabled=${busy || already} title=${already ? `This post is tagged as ${target[1]} already. Pick another language to translate it.` : ''} style=${busy || already ? 'opacity: .55; cursor: default' : ''} onClick=${() => run(false)}>${already ? `Already in ${target[1]}` : 'Translate'}</button>`}
    </div>
    ${busy ? html`<p role="status" style="margin: 0; font-size: 13px; color: var(--muted)"><span class="spinner" style="display: inline-block; vertical-align: -2px; width: 12px; height: 12px"></span> Translating into ${target[1]}…</p>` : null}
    ${d && !hidden && !busy ? html`
      ${d.same ? html`<p style="margin: 0; font-size: 12px; color: var(--muted)">This post is already in ${d.toName}.</p>` : null}
      ${d.title ? html`<div lang=${target[2].toLowerCase()} style="font-family: var(--font-d); font-weight: 700; font-size: 17px; letter-spacing: -0.01em; line-height: 1.35; overflow-wrap: anywhere">${d.title}</div>` : null}
      <div lang=${target[2].toLowerCase()} style="display: flex; flex-direction: column; gap: 8px">${paras.map((p) => html`<p style="margin: 0; font-size: 14px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere">${p}</p>`)}</div>
      ${d.partial ? html`<p style="margin: 0; font-size: 12px; color: var(--warn-text)">Only the first part of this post is translated: it is longer than one translation covers.</p>` : null}
      <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 11px; color: var(--label)">
        <span>Translated by AI${d.fromName && !d.same ? ` from ${d.fromName}` : ''}; check names, figures and tone against the original before quoting. Cost ${cents(d.costUsd)}.</span>
        <button type="button" onClick=${() => run(true)} style=${LINK}>Translate again</button>
      </div>` : null}
    ${err ? html`<p role="alert" style="margin: 0; font-size: 12px; color: var(--neg-text)">${err}</p>` : null}
  </section>`;
}
