// Report pages → .pptx, with no dependencies. Everything is native and editable: text boxes and title placeholders,
// tables, shapes, pictures, and (for PowerPoint) real charts with their data sheet inside.
// `forSlides: true` writes the Google Slides edition, where charts are drawn from shapes.
import { buildXlsx, zip, colName } from '../xlsx.mjs';
import { flatten } from './shapes.mjs';
import { int, pc } from './text.mjs';
import { TINTS } from './theme.mjs';
import { plainFrame } from './look.mjs';

const NS = 'http://schemas.openxmlformats.org';
const XA = `xmlns:a="${NS}/drawingml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships" xmlns:p="${NS}/presentationml/2006/main"`;
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const R = `${NS}/officeDocument/2006/relationships`;
const CT = 'application/vnd.openxmlformats-officedocument';
const esc = (s) => String(s ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const emu = (n) => Math.round(n * 914400);

// Colour name → theme slot, so recolouring the theme in PowerPoint or Google Slides restyles the whole deck.
const SLOT = { ink: 'tx1', white: 'bg1', muted: 'tx2', soft: 'bg2', primary: 'accent1', grey: 'accent2', neutral: 'accent3', pos: 'accent4', neg: 'accent5', line: 'accent6' };
// A template's artwork and the words on it carry colours of their own, written "#RRGGBB". On a dark page the paler steps
// and the colour of words on a filled shape are no theme slots either.
let T = null; // the theme of the file being written; buildPptx is synchronous
const rgb = (hex, a = 1) => `<a:srgbClr val="${hex.replace('#', '')}">${a < 1 ? `<a:alpha val="${Math.round(a * 100000)}"/>` : ''}</a:srgbClr>`;
const clr = (c) => String(c).startsWith('#') ? rgb(c) : c === 'bg' ? '<a:schemeClr val="bg1"/>' : T?.look && (c === 'white' || (T.dark && TINTS[c])) ? rgb(T.colors[c]) : TINTS[c] ? `<a:schemeClr val="accent1"><a:lumMod val="${TINTS[c] * 1000}"/><a:lumOff val="${(100 - TINTS[c]) * 1000}"/></a:schemeClr>` : `<a:schemeClr val="${SLOT[c] || 'tx1'}"/>`;
const fill = (c) => (c ? `<a:solidFill>${clr(c)}</a:solidFill>` : '<a:noFill/>');
const xfrm = (e, tag = 'a:xfrm') => `<${tag}><a:off x="${emu(e.x)}" y="${emu(e.y)}"/><a:ext cx="${emu(e.w)}" cy="${emu(e.h)}"/></${tag}>`;
const rels = (list) => `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships">${list.map(([id, type, target, ext]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${esc(target)}"${ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const safeHref = (u) => { try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x.href : null; } catch { return null; } };

export function buildPptx({ slides, theme, assets, title, frame = plainFrame(assets.logo || null), forSlides = false }) {
  T = theme;
  const pages = forSlides ? flatten(slides) : slides;
  const files = [], types = [], media = new Map();
  const put = (name, xml, type) => { files.push([name, xml]); if (type) types.push([`/${name}`, type]); };
  // Only pictures that are on a page go in: a report may keep those of templates it had before.
  const used = new Set(), note = (e) => { for (const k of [e?.asset, e?.fill?.asset]) if (k) used.add(k); e?.els?.forEach(note); };
  for (const f of [frame.cover, frame.page]) { note({ asset: f.bg?.asset }); f.els.forEach(note); } if (frame.page.logo) used.add('logo'); for (const p of pages) p.els.forEach(note);
  for (const [key, a] of Object.entries(assets)) if (a?.body && used.has(key)) { const name = `image${media.size + 1}.${a.type === 'png' ? 'png' : 'jpeg'}`; media.set(key, name); files.push([`ppt/media/${name}`, a.body]); }
  let chartNo = 0;

  // ---- one slide part (also used for the layouts)
  function part(dir) {
    let id = 2; const rel = [];
    const link = (type, target, ext) => { const hit = rel.find((x) => x[1] === type && x[2] === target); if (hit) return hit[0]; const rid = `rId${rel.length + 1}`; rel.push([rid, type, target, ext]); return rid; };
    const nv = (e, kind) => `<p:cNvPr id="${id++}" name="${esc(e.name || kind)}"${e.alt ? ` descr="${esc(e.alt)}"` : ''}>${e.href && safeHref(e.href) ? `<a:hlinkClick r:id="${link('hyperlink', safeHref(e.href), true)}"/>` : ''}</p:cNvPr>`;
    const run = (r, p) => { const href = r.href && safeHref(r.href); return `<a:r><a:rPr lang="en-US" sz="${Math.round((r.size || p.size) * 100)}" b="${r.bold || p.bold ? 1 : 0}" dirty="0">${fill(r.color || p.color)}${href ? `<a:hlinkClick r:id="${link('hyperlink', href, true)}"/>` : ''}</a:rPr><a:t>${esc(r.text)}</a:t></a:r>`; };
    const body = (e, o = {}) => e.paras.map((p) => `<a:p><a:pPr algn="${{ left: 'l', right: 'r', center: 'ctr' }[e.align] || 'l'}">${T.look ? `<a:lnSpc><a:spcPts val="${Math.round(Math.max(p.size, ...(p.runs || []).map((r) => r.size || 0)) * 117)}"/></a:lnSpc>` : '<a:lnSpc><a:spcPct val="100000"/></a:lnSpc>'}<a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="${Math.round((p.after || 0) * 100)}"/></a:spcAft></a:pPr>${(p.runs || [{ text: p.text }]).filter((r) => r.text !== '' && r.text !== undefined).map((r) => run(r, p)).join('')}<a:endParaRPr lang="en-US" sz="${Math.round(p.size * 100)}"/></a:p>`).join('') || '<a:p/>';
    const bodyPr = (e) => `<a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${{ top: 't', middle: 'ctr', bottom: 'b' }[e.valign] || 't'}"><a:noAutofit/></a:bodyPr><a:lstStyle/>`;
    // Artwork of a template: outlines, gradients, see-through fills and pictures in any outline.
    const paint = (f) => { if (!f) return '<a:noFill/>'; if (f.color) return `<a:solidFill>${rgb(f.color, f.a)}</a:solidFill>`;
      if (f.grad) return `<a:gradFill rotWithShape="1"><a:gsLst>${f.grad.stops.map((g) => `<a:gs pos="${Math.round(g.at * 100000)}">${rgb(g.color, g.a)}</a:gs>`).join('')}</a:gsLst>${f.grad.radial ? '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' : `<a:lin ang="${((f.grad.angle % 360) + 360) % 360 * 60000}" scaled="0"/>`}</a:gradFill>`;
      return media.has(f.asset) ? blipOf(f, 'a') : '<a:noFill/>'; };
    const blipOf = (f, ns) => { const c = f.crop || {}, p5 = (x) => Math.round((x || 0) * 100000); return `<${ns}:blipFill><a:blip r:embed="${link('image', `../media/${media.get(f.asset)}`)}">${(f.a ?? 1) < 1 ? `<a:alphaModFix amt="${p5(f.a)}"/>` : ''}</a:blip><a:srcRect l="${p5(c.l)}" t="${p5(c.t)}" r="${p5(c.r)}" b="${p5(c.b)}"/><a:stretch><a:fillRect/></a:stretch></${ns}:blipFill>`; };
    const outline = (e) => { if (e.geom === 'path') { const K = 100000, pt = (x, y) => `<a:pt x="${Math.round(x * K)}" y="${Math.round(y * K)}"/>`; return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${K}" h="${K}">${e.d.map(([c, ...n]) => (c === 'M' ? `<a:moveTo>${pt(...n)}</a:moveTo>` : c === 'L' ? `<a:lnTo>${pt(...n)}</a:lnTo>` : c === 'C' ? `<a:cubicBezTo>${pt(n[0], n[1])}${pt(n[2], n[3])}${pt(n[4], n[5])}</a:cubicBezTo>` : '<a:close/>')).join('')}</a:path></a:pathLst></a:custGeom>`; }
      const av = e.geom === 'round' ? `<a:avLst><a:gd name="adj" fmla="val ${Math.round((e.r / Math.min(e.w, e.h)) * 100000) || 0}"/></a:avLst>` : '<a:avLst/>'; return `<a:prstGeom prst="${{ round: 'roundRect', ellipse: 'ellipse', line: 'line' }[e.geom] || 'rect'}">${av}</a:prstGeom>`; };
    const turned = (e) => xfrm(e).replace('<a:xfrm>', `<a:xfrm${e.rot ? ` rot="${((e.rot % 360) + 360) % 360 * 60000}"` : ''}${e.flipH ? ' flipH="1"' : ''}${e.flipV ? ' flipV="1"' : ''}>`);
    const draw = (e) => {
      if (e.t === 'deco') {
        const ln = `<a:ln${e.line ? ` w="${Math.round(e.line.w * 12700)}"` : ''}>${e.line ? `<a:solidFill>${rgb(e.line.color, e.line.a)}</a:solidFill>` : '<a:noFill/>'}</a:ln>`;
        if (e.fill?.asset) return media.has(e.fill.asset) ? `<p:pic><p:nvPicPr>${nv(e, 'Picture')}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr userDrawn="1"/></p:nvPicPr>${blipOf(e.fill, 'p')}<p:spPr>${turned(e)}${outline(e)}${ln}</p:spPr></p:pic>` : '';
        return `<p:sp><p:nvSpPr>${nv(e, 'Shape')}<p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${turned(e)}${outline(e)}${e.geom === 'line' ? '' : paint(e.fill)}${ln}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`;
      }
      if (e.t === 'text') return `<p:sp><p:nvSpPr>${nv(e, 'Text')}<p:cNvSpPr${e.ph ? '><a:spLocks noGrp="1"/></p:cNvSpPr>' : ' txBox="1"/>'}<p:nvPr>${e.ph ? `<p:ph type="${e.ph}"/>` : ''}</p:nvPr></p:nvSpPr><p:spPr>${xfrm(e)}${e.ph ? '' : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>'}</p:spPr><p:txBody>${bodyPr(e)}${body(e)}</p:txBody></p:sp>`;
      if (e.t === 'rect') return `<p:sp><p:nvSpPr>${nv(e, 'Shape')}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(e)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill(e.fill)}<a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`;
      if (e.t === 'group') return `<p:grpSp><p:nvGrpSpPr>${nv(e, 'Chart')}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${emu(e.x)}" y="${emu(e.y)}"/><a:ext cx="${emu(e.w)}" cy="${emu(e.h)}"/><a:chOff x="${emu(e.x)}" y="${emu(e.y)}"/><a:chExt cx="${emu(e.w)}" cy="${emu(e.h)}"/></a:xfrm></p:grpSpPr>${e.els.map(draw).join('')}</p:grpSp>`;
      if (e.t === 'image') {
        const a = assets[e.asset]; if (!a || !media.has(e.asset)) return '';
        const box = e.w / e.h, pic = a.w / a.h; let place = e, crop = '';
        if (e.fit === 'contain') { const w = pic > box ? e.w : e.h * pic; place = { ...e, w, h: w / pic }; } else if (pic > box) { const cut = 1 - box / pic; crop = `<a:srcRect l="${Math.round(cut * 50000)}" r="${Math.round(cut * 50000)}"/>`; } else { const cut = 1 - pic / box, f = e.focus ?? 0.5; crop = `<a:srcRect t="${Math.round(cut * f * 100000)}" b="${Math.round(cut * (1 - f) * 100000)}"/>`; }
        return `<p:pic><p:nvPicPr>${nv(e, 'Picture')}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${link('image', `../media/${media.get(e.asset)}`)}"/>${crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(place)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
      }
      if (e.t === 'table') {
        const border = (c) => ['lnL', 'lnR', 'lnT'].map((x) => `<a:${x} w="0"><a:noFill/></a:${x}>`).join('') + `<a:lnB w="9525">${fill(c)}</a:lnB>`;
        const cell = (c, head) => { const k = typeof c === 'string' ? { text: c } : c; return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${body({ align: k.align || 'left', paras: [{ ...(k.href ? { runs: [{ text: k.text, href: k.href }] } : { text: k.text }), size: head ? e.size - 1 : e.size, bold: head || k.bold, color: head ? 'muted' : k.color || 'ink' }] })}</a:txBody><a:tcPr marL="${emu(k.pad || 0)}" marR="${emu(0.06)}" marT="${emu(0.04)}" marB="${emu(0.04)}" anchor="ctr">${border(head ? 'muted' : k.fill ? 'bg' : 'line')}${fill(k.fill)}</a:tcPr></a:tc>`; };
        const rowsX = [e.head, ...e.rows].map((r, i) => `<a:tr h="${emu(e.rowH)}">${r.map((c) => cell(c, i === 0)).join('')}</a:tr>`).join('');
        return `<p:graphicFrame><p:nvGraphicFramePr>${nv(e, 'Table')}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${xfrm({ ...e, h: e.rowH * (e.rows.length + 1) }, 'p:xfrm')}<a:graphic><a:graphicData uri="${NS}/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${e.cols.map((w) => `<a:gridCol w="${emu(w)}"/>`).join('')}</a:tblGrid>${rowsX}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
      }
      if (e.t === 'chart') {
        const n = ++chartNo;
        files.push([`ppt/embeddings/Microsoft_Excel_Sheet${n}.xlsx`, buildXlsx(['', ...e.series.map((s) => s.name)], e.cats.map((c, i) => [c.replace(/\n/g, ' '), ...e.series.map((s) => r1(s.values[i]))]), { sheet: 'Data', widths: [32, 22, 22, 22] })]);
        put(`ppt/charts/chart${n}.xml`, chartXml(e), `${CT}.drawingml.chart+xml`);
        files.push([`ppt/charts/_rels/chart${n}.xml.rels`, rels([['rId1', 'package', `../embeddings/Microsoft_Excel_Sheet${n}.xlsx`]])]);
        return `<p:graphicFrame><p:nvGraphicFramePr>${nv(e, 'Chart')}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${xfrm(e, 'p:xfrm')}<a:graphic><a:graphicData uri="${NS}/drawingml/2006/chart"><c:chart xmlns:c="${NS}/drawingml/2006/chart" r:id="${link('chart', `../charts/chart${n}.xml`)}"/></a:graphicData></a:graphic></p:graphicFrame>`;
      }
      return '';
    };
    const tree = (els, extra = '', bg = null) => `<p:cSld>${bg ? `<p:bg><p:bgPr>${paint(bg)}<a:effectLst/></p:bgPr></p:bg>` : ''}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${els.map(draw).join('')}${extra}</p:spTree></p:cSld>`;
    const write = (n, xml, type) => { put(`ppt/${dir}/${n}.xml`, xml, type); files.push([`ppt/${dir}/_rels/${n}.xml.rels`, rels(rel)]); };
    return { tree, link, write, nextId: () => id++ };
  }

  // ---- layouts: the cover, and the page with its title, logo, footer and page number
  const foot = pages.find((s) => s.foot)?.foot || '';
  const P = frame.page;
  const sldNum = (id) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Page number"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="12"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm({ ...P.num, h: 0.22 })}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"/><a:lstStyle><a:lvl1pPr algn="r"><a:defRPr sz="${Math.round(P.num.size * 100)}">${fill(P.num.color || 'muted')}</a:defRPr></a:lvl1pPr></a:lstStyle><a:p><a:pPr algn="r"/><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-US" sz="${Math.round(P.num.size * 100)}">${fill(P.num.color || 'muted')}</a:rPr><a:t>‹#›</a:t></a:fld></a:p></p:txBody></p:sp>`;
  const titlePh = ({ x, y, w, h, size, color = 'ink' }, t) => `<p:sp><p:nvSpPr><p:cNvPr id="${t}" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm({ x, y, w, h })}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle><a:lvl1pPr algn="l"><a:defRPr sz="${size * 100}" b="1">${fill(color)}</a:defRPr></a:lvl1pPr></a:lstStyle><a:p><a:r><a:rPr lang="en-US"/><a:t>Headline: say the finding</a:t></a:r></a:p></p:txBody></p:sp>`;
  const layout = (n, name, els, extra, bg) => { const L = part('slideLayouts'); L.link('slideMaster', '../slideMasters/slideMaster1.xml'); const xml = L.tree(els, extra(L), bg); L.write(`slideLayout${n}`, `${HEAD}<p:sldLayout ${XA} preserve="1">${xml.replace('<p:cSld>', `<p:cSld name="${esc(name)}">`)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`, `${CT}.presentationml.slideLayout+xml`); };
  const ct = pages.find((s) => s.layout === 'cover')?.els.find((e) => e.ph === 'title');
  layout(1, 'Cover', frame.cover.els, () => titlePh({ x: 0.6, y: 2.5, w: 5.75, h: 1.5, size: 42, ...(theme.look && ct ? { x: ct.x, y: ct.y, w: ct.w, h: ct.h, size: Math.round(ct.paras[0].size), color: ct.paras[0].color } : {}) }, 90), frame.cover.bg);
  layout(2, 'Page', [...P.els, ...(P.logo && assets.logo ? [{ t: 'image', asset: 'logo', ...P.logo, fit: 'contain', name: 'Logo', alt: `${theme.name} logo` }] : []), { t: 'text', ...P.foot, h: 0.22, align: 'left', name: 'Footer', paras: [{ text: foot, size: P.foot.size, color: P.foot.color || 'muted' }] }], () => titlePh(P.title, 90) + sldNum(91), P.bg);

  pages.forEach((s, i) => {
    const S = part('slides'); S.link('slideLayout', `../slideLayouts/slideLayout${s.layout === 'cover' ? 1 : 2}.xml`);
    const xml = S.tree(s.els, s.layout === 'cover' ? '' : sldNum(9000));
    S.write(`slide${i + 1}`, `${HEAD}<p:sld ${XA}>${xml}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`, `${CT}.presentationml.slide+xml`);
  });

  // ---- master, theme, presentation
  const lvl = (sz, b = 0) => `<a:lvl1pPr algn="l"><a:defRPr sz="${sz}" b="${b}">${fill('ink')}<a:latin typeface="+m${b ? 'j' : 'n'}-lt"/></a:defRPr></a:lvl1pPr>`;
  put('ppt/slideMasters/slideMaster1.xml', `${HEAD}<p:sldMaster ${XA}><p:cSld><p:bg><p:bgPr>${fill('bg')}<a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${titlePh(P.title, 2)}${sldNum(3)}</p:spTree></p:cSld><p:clrMap ${theme.dark ? 'bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2"' : 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2"'} accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${lvl(2800, 1)}</p:titleStyle><p:bodyStyle>${lvl(1400)}</p:bodyStyle><p:otherStyle>${lvl(1400)}</p:otherStyle></p:txStyles></p:sldMaster>`, `${CT}.presentationml.slideMaster+xml`);
  files.push(['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'slideLayout', '../slideLayouts/slideLayout2.xml'], ['rId3', 'theme', '../theme/theme1.xml']])]);
  const k = theme.colors, hex = (n, v) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
  // The family tells PowerPoint to stand in another font of the same kind where this one is not installed.
  const font = (f) => `<a:latin typeface="${esc(f)}" pitchFamily="${/serif(?! )|georgia|times|garamond|merriweather|playfair|lora|didot|palatino|cambria/i.test(f.replace(/sans.?serif/i, '')) ? 18 : 34}" charset="0"/><a:ea typeface=""/><a:cs typeface=""/>`;
  const line = '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>', solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', fx = '<a:effectStyle><a:effectLst/></a:effectStyle>';
  put('ppt/theme/theme1.xml', `${HEAD}<a:theme xmlns:a="${NS}/drawingml/2006/main" name="${esc(theme.name)} report"><a:themeElements><a:clrScheme name="${esc(theme.name)}">${theme.dark ? hex('dk1', k.bg) + hex('lt1', k.ink) + hex('dk2', k.soft) + hex('lt2', k.muted) : hex('dk1', k.ink) + hex('lt1', k.bg || k.white) + hex('dk2', k.muted) + hex('lt2', k.soft)}${hex('accent1', k.primary)}${hex('accent2', k.grey)}${hex('accent3', k.neutral)}${hex('accent4', k.pos)}${hex('accent5', k.neg)}${hex('accent6', k.line)}${hex('hlink', k.primary)}${hex('folHlink', k.muted)}</a:clrScheme><a:fontScheme name="${esc(theme.name)}"><a:majorFont>${font(theme.head || theme.font)}</a:majorFont><a:minorFont>${font(theme.font)}</a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${fx.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`, `${CT}.theme+xml`);
  const n = pages.length;
  put('ppt/presentation.xml', `${HEAD}<p:presentation ${XA} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${pages.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, `${CT}.presentationml.presentation.main+xml`);
  files.push(['ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...pages.map((_, i) => [`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`]), [`rId${n + 2}`, 'theme', 'theme/theme1.xml'], [`rId${n + 3}`, 'presProps', 'presProps.xml'], [`rId${n + 4}`, 'viewProps', 'viewProps.xml'], [`rId${n + 5}`, 'tableStyles', 'tableStyles.xml']])]);
  put('ppt/presProps.xml', `${HEAD}<p:presentationPr ${XA}/>`, `${CT}.presentationml.presProps+xml`);
  put('ppt/viewProps.xml', `${HEAD}<p:viewPr ${XA}/>`, `${CT}.presentationml.viewProps+xml`);
  put('ppt/tableStyles.xml', `${HEAD}<a:tblStyleLst xmlns:a="${NS}/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`, `${CT}.presentationml.tableStyles+xml`);
  const at = new Date().toISOString().replace(/\.\d+Z/, 'Z');
  put('docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="${NS}/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${at}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${at}</dcterms:modified></cp:coreProperties>`, 'application/vnd.openxmlformats-package.core-properties+xml');
  put('docProps/app.xml', `${HEAD}<Properties xmlns="${NS}/officeDocument/2006/extended-properties"><Slides>${n}</Slides></Properties>`, `${CT}.extended-properties+xml`);
  files.push(['_rels/.rels', `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="${NS}/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${R}/extended-properties" Target="docProps/app.xml"/></Relationships>`]);
  files.unshift(['[Content_Types].xml', `${HEAD}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="xlsx" ContentType="${CT}.spreadsheetml.sheet"/>${types.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join('')}</Types>`]);
  return zip(files);
}

// ---- a native bar or column chart
const r1 = (v) => Math.round(v * 10) / 10; // tidy figures in the chart's data sheet
function chartXml(e) {
  const n = e.cats.length, col = e.kind === 'columns', tot = e.cats.map((_, i) => e.series.reduce((s, x) => s + x.values[i], 0));
  const top = e.stacked ? Math.max(...tot) : Math.max(...e.series.flatMap((s) => s.values));
  const code = e.format === 'pct' ? '0"%"' : '#,##0';
  const txt = (size, color, bold = 0) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${Math.round(size * (e.scale?.f || 1) * 100)}" b="${bold}">${fill(color)}<a:latin typeface="+mn-lt"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  const flags = (v) => `<c:showLegendKey val="0"/><c:showVal val="${v}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>`;
  const cats = `<c:cat><c:strRef><c:f>Data!$A$2:$A$${n + 1}</c:f><c:strCache><c:ptCount val="${n}"/>${e.cats.map((c, i) => `<c:pt idx="${i}"><c:v>${esc(c)}</c:v></c:pt>`).join('')}</c:strCache></c:strRef></c:cat>`;
  const ser = e.series.map((s, k) => {
    const L = colName(k + 1);
    // Labels that would not fit their segment, and small percentages that "0%" would misstate, are handled per point.
    const per = s.values.map((v, i) => {
      const small = e.stacked && v < top * (col ? 0.06 : 0.07);
      if (small) return `<c:dLbl><c:idx val="${i}"/><c:delete val="1"/></c:dLbl>`;
      if (e.format === 'pct' && v > 0 && v < 1) return `<c:dLbl><c:idx val="${i}"/><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1100">${fill(s.label)}</a:rPr><a:t>${esc(pc(v))}</a:t></a:r></a:p></c:rich></c:tx><c:dLblPos val="outEnd"/>${flags(1)}</c:dLbl>`;
      return '';
    }).join('');
    return `<c:ser><c:idx val="${k}"/><c:order val="${k}"/><c:tx><c:strRef><c:f>Data!$${L}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${esc(s.name)}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:spPr>${fill(s.color)}${e.stacked ? `<a:ln w="12700">${fill('bg')}</a:ln>` : '<a:ln><a:noFill/></a:ln>'}</c:spPr><c:invertIfNegative val="0"/>${e.labels ? `<c:dLbls>${per}<c:numFmt formatCode="${esc(code)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txt(11, s.label)}<c:dLblPos val="${e.stacked ? 'ctr' : 'outEnd'}"/>${flags(1)}</c:dLbls>` : ''}${cats}<c:val><c:numRef><c:f>Data!$${L}$2:$${L}$${n + 1}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${n}"/>${s.values.map((v, i) => `<c:pt idx="${i}"><c:v>${r1(v)}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:val></c:ser>`;
  }).join('');
  return `${HEAD}<c:chartSpace xmlns:c="${NS}/drawingml/2006/chart" xmlns:a="${NS}/drawingml/2006/main" xmlns:r="${R}"><c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/><c:barChart><c:barDir val="${col ? 'col' : 'bar'}"/><c:grouping val="${e.stacked ? 'stacked' : 'clustered'}"/><c:varyColors val="0"/>${ser}<c:gapWidth val="${e.stacked ? 52 : 42}"/><c:overlap val="${e.stacked ? 100 : -6}"/><c:axId val="111"/><c:axId val="222"/></c:barChart><c:catAx><c:axId val="111"/><c:scaling><c:orientation val="${col ? 'minMax' : 'maxMin'}"/></c:scaling><c:delete val="0"/><c:axPos val="${col ? 'b' : 'l'}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525">${col ? fill('line') : '<a:noFill/>'}</a:ln></c:spPr>${txt(col ? 11 : 12, 'ink')}<c:crossAx val="222"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx><c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/>${e.stacked && e.format === 'pct' ? '<c:max val="100"/>' : ''}<c:min val="0"/></c:scaling><c:delete val="1"/><c:axPos val="${col ? 'l' : 't'}"/><c:numFmt formatCode="${esc(code)}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="none"/><c:crossAx val="111"/><c:crosses val="autoZero"/></c:valAx><c:spPr><a:noFill/></c:spPr></c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txt(11, 'ink')}<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`;
}
