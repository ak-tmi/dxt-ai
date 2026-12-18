// The sentiment of one post: why it has the label it has (the reason DXT360 wrote, its confidence, or the user's own
// prompt, or a person who set it), and changing it by hand. Opened by clicking a sentiment label, or from a post's
// menu. A change is kept apart from the post, so a new sync from DXT360 does not undo it.
import { html, useApp, useData, api, fmtTime, SENT_TONE, useState, useEffect, useRef } from '../lib.mjs';

const SENTS = ['positive', 'neutral', 'negative'];
const Pill = ({ s, t, big }) => { const tone = SENT_TONE[s] || SENT_TONE.null; return html`<span style=${`display: inline-flex; align-items: center; padding: ${big ? '4px 14px' : '2px 10px'}; border-radius: 999px; font-size: ${big ? 14 : 12}px; font-weight: 700; background: ${tone[0]}; color: ${tone[1]}`}>${s ? t[s] : 'No sentiment'}</span>`; };

export function SentimentDialog({ m, onClose, onSaved }) {
  const { t, tz, notify } = useApp();
  const ref = useRef(null);
  const d = useData(`/api/posts/${encodeURIComponent(m.id)}/sentiment`), x = d.data;
  const [pick, setPick] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  useEffect(() => { const el = ref.current; el.showModal(); return () => el.close(); }, []);
  useEffect(() => { if (x) setPick(x.shown); }, [x?.shown]);
  const save = async (sentiment) => {
    setBusy(true); setError(null);
    try {
      const r = await api('/api/posts/sentiment', { method: 'POST', body: { ids: [m.id], sentiment } });
      const now = r.mentions[0]?.sentiment ?? null;
      onSaved?.(now, Boolean(sentiment));
      notify?.({ msg: sentiment ? `Sentiment changed to ${t[sentiment].toLowerCase()}.` : `Sentiment is automatic again: ${now ? t[now].toLowerCase() : 'none'}.`,
        undo: x.shown !== now ? async () => { const back = x.source === 'manual' ? x.manual.sentiment : null; const u = await api('/api/posts/sentiment', { method: 'POST', body: { ids: [m.id], sentiment: back } }); onSaved?.(u.mentions[0]?.sentiment ?? null, Boolean(back)); } : undefined });
      onClose();
    } catch (e) { setError(e.message); setBusy(false); }
  };
  const dx = x?.dxt360;
  const from = !x ? null : x.source === 'manual' ? html`<${Verified} /> by <b>${x.manual.by}</b>, ${fmtTime(x.manual.at, tz)}.`
    : x.source === 'custom' ? (x.customName === 'Brand perspective' ? html`Labelled from your brand's side by <b>Brand perspective</b> (Setup → Sentiment analysis).` : html`Labelled by your own sentiment prompt${x.customName ? html` <b>“${x.customName}”</b>` : ''} (Setup → Sentiment analysis).`)
    : 'Labelled by DXT360.';
  return html`<dialog class="modal-wrap modal-top" ref=${ref} aria-labelledby="sent-h" onCancel=${(e) => { e.preventDefault(); if (!busy) onClose(); }} onClick=${(e) => { if (e.target === ref.current && !busy) onClose(); }}>
    <div class="modal glass modal-tall" style="gap: 16px">
      <div><h3 id="sent-h">Sentiment</h3><p class="muted small" style="margin: 4px 0 0">Post by ${m.author}</p></div>
      ${d.error ? html`<p role="alert" class="field-error">${d.error.message}</p>` : !x ? html`<div class="spinner" role="status" aria-label="Loading"></div>` : html`
      <section aria-label="Current sentiment" style="display: flex; flex-direction: column; gap: 8px">
        <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap"><${Pill} s=${x.shown} t=${t} big /><span class="small" style="color: var(--muted)">${from}</span></div>
      </section>
      <section aria-labelledby="sent-why" class="sent-why">
        <h4 id="sent-why">Reason</h4>
        ${dx.pending ? html`<p>DXT360 is still analysing this post. The reason appears after the next sync.</p>`
          : dx.reason ? html`<blockquote>${dx.reason}</blockquote>`
          : dx.model === 'standard' ? html`<p>DXT360's standard model labelled this post. It gives a label without a written reason.</p>`
          : html`<p>DXT360 sent no reason for this post.</p>`}
        ${dx.confidence !== null ? html`<div class="sent-conf"><span>AI confidence</span><span class="sent-bar" aria-hidden="true"><i style=${`width: ${dx.confidence}%`}></i></span><b>${dx.confidence}%</b></div>` : null}
        ${x.source !== 'dxt360' && x.shown !== dx.sentiment ? html`<p class="small" style="margin: 0; color: var(--muted)">DXT360's label (${dx.sentiment ? t[dx.sentiment].toLowerCase() : 'none'}) is not used for this post.</p>` : null}
      </section>
      <fieldset class="sent-pick" disabled=${busy}>
        <legend>Change sentiment</legend>
        <div role="radiogroup" aria-label="Sentiment">${SENTS.map((s) => { const tone = SENT_TONE[s]; return html`<button type="button" role="radio" aria-checked=${pick === s} onClick=${() => setPick(s)} style=${pick === s ? `background: ${tone[0]}; color: ${tone[1]}; border-color: ${tone[1]}` : ''}>${t[s]}</button>`; })}</div>
        <p class="small" style="margin: 0; color: var(--muted)">The change shows everywhere at once: lists, dashboards, exports, the API and new reports. A new sync from DXT360 does not undo it.</p>
      </fieldset>
      ${error ? html`<p role="alert" class="field-error">${error}</p>` : null}
      <div class="row-end" style="flex-wrap: wrap">
        ${x.source === 'manual' ? html`<button type="button" class="btn" style="margin-right: auto" disabled=${busy} onClick=${() => save(null)}>Use automatic sentiment</button>` : null}
        <button type="button" class="btn" disabled=${busy} onClick=${onClose}>Cancel</button>
        <button type="button" class="btn btn-cta" disabled=${busy || !pick || pick === x.shown} onClick=${() => save(pick)}>${busy ? 'Saving…' : 'Save'}</button>
      </div>`}
    </div>
  </dialog>`;
}

const CHECK = html`<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>`;
// Shown next to a sentiment a person set or confirmed.
export const Verified = ({ small }) => html`<span class="verified" title="A person checked this sentiment" style=${small ? 'font-size: 10.5px; padding: 1px 7px' : ''}>${CHECK}Human verified</span>`;

// A sentiment label that opens the window above, with the AI's confidence, or "Human verified" when a person set it.
// `style` is the label's own look.
export const SentimentButton = ({ m, t, style, onOpen }) => {
  const conf = !m.verified && m.sentimentConfidence != null ? m.sentimentConfidence : null;
  const name = m.sentiment ? t[m.sentiment] : 'none';
  return html`<span style="display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap"><button type="button" class="sent-btn" onClick=${(e) => { e.stopPropagation(); onOpen(m); }} title=${`Why this sentiment? Click to see the reason or change it${conf !== null ? ` (AI confidence ${conf}%)` : ''}`} aria-label=${`Sentiment: ${name}${m.verified ? ', human verified' : conf !== null ? `, AI confidence ${conf}%` : ''}. See why or change it`} style=${style}>${m.sentiment ? t[m.sentiment] : '–'}${conf !== null ? html`<span class="sent-conf-n" aria-hidden="true">${conf}%</span>` : null}<svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button>${m.verified ? html`<${Verified} small />` : null}</span>`;
};
