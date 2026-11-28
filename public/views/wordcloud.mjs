// Word cloud drawn with d3: d3-cloud lays the words out so they do not overlap, a d3 square-root scale sets the
// type size from each word's count, and d3 draws them as SVG text. Both libraries are loaded only when a cloud
// is first drawn. Until they are ready, or if they cannot load or the layout fails, `fallback` is shown.
// Words are plain text nodes; nothing here is set as HTML.
import { html, useEffect, useRef, useState } from '../lib.mjs';

let libs = null;
// d3 ships its single-file build as a classic script (it sets window.d3); d3-cloud is a module.
function loadLibs() {
  libs ??= Promise.all([
    new Promise((resolve, reject) => {
      if (window.d3) return resolve(window.d3);
      const s = document.createElement('script');
      s.src = '/vendor/d3.min.js'; s.async = true;
      s.onload = () => (window.d3 ? resolve(window.d3) : reject(new Error('d3 did not load')));
      s.onerror = () => reject(new Error('d3 did not load'));
      document.head.append(s);
    }),
    import('d3-cloud'),
  ]).then(([d3, cloud]) => ({ d3, CloudLayout: cloud.default })).catch((e) => { libs = null; throw e; });
  return libs;
}

// words: [{ text, value, title }], largest first. Sizes run from `min` to `max` px.
export function WordCloud({ words, height = 340, min = 13, max = 54, label, fallback }) {
  const box = useRef(null), svg = useRef(null);
  const [width, setWidth] = useState(0);
  const [state, setState] = useState('loading'); // loading | ready | failed
  const [shown, setShown] = useState(0);
  const [drawnH, setDrawnH] = useState(height);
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
        const { d3, CloudLayout } = await loadLibs();
        // The layout measures text on a canvas, so the display font must be loaded first.
        const family = getComputedStyle(box.current).fontFamily;
        try { await Promise.all([document.fonts.load(`700 ${max}px ${family}`), document.fonts.ready]); } catch { /* measure with what is there */ }
        if (!live || !svg.current) return;
        const top = words[0].value, low = words[words.length - 1].value;
        const size = d3.scaleSqrt().domain([low, Math.max(top, low + 1)]).range([min, max]);
        const layout = new CloudLayout().size([width, height]).overflow(false);
        const placed = [];
        for (const [i, w] of words.entries()) {
          const sprite = layout.getSprite(w.text, { size: Math.round(size(w.value)), font: family, weight: 700, padding: 3, rotate: 0, datum: { ...w, rank: i } });
          const at = sprite && layout.place(sprite);
          if (at) placed.push(at);
        }
        if (!live || !svg.current) return;
        // Frame the cloud by what was placed and let it grow to fill the space (up to 1.7 times), so a wide card
        // is not left mostly empty.
        const b = layout.bounds(), m = 8;
        const bw = b ? b[1].x - b[0].x + 2 * m : width, bh = b ? b[1].y - b[0].y + 2 * m : height;
        const scale = Math.min(width / bw, height / bh, 1.7);
        const root = d3.select(svg.current).attr('viewBox', b ? `${b[0].x - m} ${b[0].y - m} ${bw} ${bh}` : `${-width / 2} ${-height / 2} ${width} ${height}`);
        setDrawnH(Math.round(bh * scale));
        root.selectAll('text').data(placed, (d) => d.datum.text).join('text')
          .attr('text-anchor', 'middle')
          .attr('font-size', (d) => d.size)
          .attr('font-weight', 700)
          .attr('transform', (d) => `translate(${d.x},${d.y}) rotate(${d.rotate})`)
          .style('font-family', family)
          .style('fill', (d) => (d.datum.rank < 5 ? 'var(--accent-text)' : d.datum.rank < 20 ? 'var(--text)' : 'var(--muted)'))
          .text((d) => d.datum.text)
          .each(function title(d) { d3.select(this).selectAll('title').data([d.datum.title || d.datum.text]).join('title').text((x) => x); });
        setShown(placed.length); setState('ready');
      } catch { if (live) setState('failed'); }
    })();
    return () => { live = false; };
  }, [sig]);
  return html`<div ref=${box} style="min-width: 0; font-family: var(--font-d)">
    <svg ref=${svg} role="img" aria-label=${label} style=${`display: ${state === 'ready' ? 'block' : 'none'}; width: 100%; height: ${drawnH}px`}></svg>
    ${state === 'ready' ? (shown < words.length ? html`<p style="margin: 4px 0 0; font-size: 11px; color: var(--label)">${shown} of ${words.length} words fit; the rest are the least common.</p>` : null) : fallback}
  </div>`;
}
