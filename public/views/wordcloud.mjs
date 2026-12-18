// Word cloud: d3-cloud lays the words out so they do not overlap, with the type size from the square root of each
// word's count. The layout code is loaded only when a cloud is first drawn. Until it is ready, or if it cannot load
// or the layout fails, `fallback` is shown.
// Words are plain text nodes; nothing here is set as HTML.
import { html, useEffect, useRef, useState } from '../lib.mjs';

// words: [{ text, value, title }], largest first. Sizes run from `min` to `max` px.
export function WordCloud({ words, height = 340, min = 13, max = 54, label, fallback }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [state, setState] = useState('loading'); // loading | ready | failed
  const [cloud, setCloud] = useState({ words: [], view: '', h: height, family: '' });
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el); setWidth(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  const sig = `${width}|${height}|${min}|${max}|${words.map((w) => `${w.text}:${w.value}`).join(',')}`;
  useEffect(() => {
    if (!width || !words.length) return undefined;
    let live = true;
    (async () => {
      try {
        const { default: CloudLayout } = await import('d3-cloud');
        // The layout measures text on a canvas, so the display font must be loaded first.
        const family = getComputedStyle(box.current).fontFamily;
        try { await Promise.all([document.fonts.load(`700 ${max}px ${family}`), document.fonts.ready]); } catch { /* measure with what is there */ }
        if (!live) return;
        const top = words[0].value, low = words[words.length - 1].value;
        const root = Math.sqrt, size = (v) => min + ((root(v) - root(low)) / (root(Math.max(top, low + 1)) - root(low))) * (max - min);
        const layout = new CloudLayout().size([width, height]).overflow(false);
        const placed = [];
        for (const [i, w] of words.entries()) {
          const sprite = layout.getSprite(w.text, { size: Math.round(size(w.value)), font: family, weight: 700, padding: 3, rotate: 0, datum: { ...w, rank: i } });
          const at = sprite && layout.place(sprite);
          if (at) placed.push(at);
        }
        if (!live) return;
        // Frame the cloud by what was placed and let it grow to fill the space (up to 1.7 times), so a wide card
        // is not left mostly empty.
        const b = layout.bounds(), m = 8;
        const bw = b ? b[1].x - b[0].x + 2 * m : width, bh = b ? b[1].y - b[0].y + 2 * m : height;
        const scale = Math.min(width / bw, height / bh, 1.7);
        setCloud({ words: placed, view: b ? `${b[0].x - m} ${b[0].y - m} ${bw} ${bh}` : `${-width / 2} ${-height / 2} ${width} ${height}`, h: Math.round(bh * scale), family });
        setState('ready');
      } catch { if (live) setState('failed'); }
    })();
    return () => { live = false; };
  }, [sig]);
  return html`<div ref=${box} style="min-width: 0; font-family: var(--font-d)">
    ${state === 'ready' ? html`<svg role="img" aria-label=${label} viewBox=${cloud.view} style=${`display: block; width: 100%; height: ${cloud.h}px`}>
      ${cloud.words.map((w) => html`<text key=${w.datum.text} text-anchor="middle" font-size=${w.size} font-weight="700" transform=${`translate(${w.x},${w.y}) rotate(${w.rotate})`}
        style=${`font-family: ${cloud.family}; fill: var(--${w.datum.rank < 5 ? 'accent-text' : w.datum.rank < 20 ? 'text' : 'muted'})`}>${w.datum.text}<title>${w.datum.title || w.datum.text}</title></text>`)}
    </svg>` : null}
    ${state === 'ready' ? (cloud.words.length < words.length ? html`<p style="margin: 4px 0 0; font-size: 11px; color: var(--label)">${cloud.words.length} of ${words.length} words fit; the rest are the least common.</p>` : null) : fallback}
  </div>`;
}
