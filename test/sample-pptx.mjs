// A small PowerPoint file made from parts, so the template reader can be tested on every kind of design.
import { zip } from '../src/server/xlsx.mjs';

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', E = (n) => Math.round(n * 914400);
const rels = (list) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${to}"/>`).join('')}</Relationships>`;
const xfrm = ([x, y, w, h]) => `<a:xfrm><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(w)}" cy="${E(h)}"/></a:xfrm>`;
const solid = (c) => (c ? `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>` : '');
let n = 10;
export const shape = (box, fill, { text = '', size = 18, color = '000000', font = '', ph = '' } = {}) => `<p:sp><p:nvSpPr><p:cNvPr id="${++n}" name="s${n}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${box ? xfrm(box) : ''}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${solid(fill)}</p:spPr><p:txBody><a:bodyPr/><a:p>${text ? `<a:r><a:rPr lang="en" sz="${size * 100}">${solid(color)}${font ? `<a:latin typeface="${font}"/>` : ''}</a:rPr><a:t>${text}</a:t></a:r>` : ''}</a:p></p:txBody></p:sp>`;
export const title = (text, box = [0.6, 0.5, 9, 0.8], o = {}) => shape(box, null, { text, size: 28, ph: '<p:ph type="title"/>', ...o });
export const picture = (box) => `<p:pic><p:nvPicPr><p:cNvPr id="${++n}" name="pic"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId9"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
export const png = (w = 1600, h = 900) => { const b = Buffer.alloc(64); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };

// slides: [{ bg, els }]; master: shapes every slide shows; extra: [[name, text]] put in the file as they are.
export function samplePptx({ slides, master = '', bg = 'FFFFFF', ink = '222222', accent = '7A1FA2', font = 'Georgia', size = [13.333, 7.5], extra = [] } = {}) {
  const tree = (els) => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${els}</p:spTree>`;
  const back = (c) => (c ? `<p:bg><p:bgPr>${solid(c)}<a:effectLst/></p:bgPr></p:bg>` : '');
  const scheme = Object.entries({ dk1: ink, lt1: bg, dk2: ink, lt2: bg, accent1: accent, accent2: '00897B', accent3: 'F9A825', accent4: '3949AB', accent5: '6D4C41', accent6: '546E7A', hlink: accent, folHlink: accent }).map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join('');
  return zip([
    ['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']])],
    ['ppt/presentation.xml', `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="1" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((s, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 10}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${E(size[0])}" cy="${E(size[1])}"/></p:presentation>`],
    ['ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ...slides.map((s, i) => [`rId${i + 10}`, 'slide', `slides/slide${i + 1}.xml`])])],
    ['ppt/slideMasters/slideMaster1.xml', `<p:sldMaster ${NS}><p:cSld>${back(bg)}${tree(master)}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml'], ['rId9', 'image', '../media/image1.png']])],
    ['ppt/slideLayouts/slideLayout1.xml', `<p:sldLayout ${NS} type="titleOnly"><p:cSld>${tree('')}</p:cSld></p:sldLayout>`],
    ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])],
    ['ppt/theme/theme1.xml', `<a:theme ${NS} name="T"><a:themeElements><a:clrScheme name="T">${scheme}</a:clrScheme><a:fontScheme name="T"><a:majorFont><a:latin typeface="${font}"/></a:majorFont><a:minorFont><a:latin typeface="${font}"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`],
    ...slides.flatMap((s, i) => [[`ppt/slides/slide${i + 1}.xml`, `<p:sld ${NS}><p:cSld>${back(s.bg)}${tree(s.els)}</p:cSld></p:sld>`], [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId9', 'image', '../media/image1.png']])]]),
    ['ppt/media/image1.png', png()], ...extra,
  ]);
}
// A usual design: a dark cover, and white pages with a bar of colour at the foot.
export const usual = (o = {}) => samplePptx({ master: shape([0, 7.1, 13.333, 0.4], 'accent' in o ? o.accent : '7A1FA2'), slides: [{ bg: '2A0A3C', els: title('Old report title', [0.8, 2.6, 8, 1.4], { color: 'FFFFFF', size: 44 }) }, ...['One', 'Two', 'Three'].map((t) => ({ els: title(`${t} headline`) + shape([1, 2, 6, 3], null, { text: 'Old words of the old report', color: '333333' }) }))], ...o });
