// Reading uploaded tables: CSV (comma, semicolon or tab, quoted fields) and Excel .xlsx (the first sheet). No
// library: an .xlsx file is a zip of XML parts, and only the shared strings and the first sheet are read. Old binary
// .xls files are refused with a plain message. Everything comes back as rows of strings; the first row is the header.
// Empty rows are kept (as empty arrays) so a row's place matches the row number the person sees in their file.
import zlib from 'node:zlib';

export class SheetError extends Error {}

export function parseCsv(text) {
  const s = String(text).replace(/^\uFEFF/, '');
  const first = s.slice(0, s.search(/\r?\n|$/));
  const count = (ch) => first.split(ch).length - 1;
  const sep = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  while (rows.length && !rows[rows.length - 1].some((x) => x.trim() !== '')) rows.pop();
  return rows;
}

// The entries of a zip file by name (stored or deflated), read from its central directory.
function unzip(buf, wanted) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new SheetError('The file is not a valid .xlsx file');
  const n = buf.readUInt16LE(eocd + 10), out = new Map();
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < n && p + 46 <= buf.length; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), note = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extra + note;
    if (!wanted(name)) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28), data = buf.subarray(start, start + size);
    if (method === 0) out.set(name, data.toString('utf8'));
    else if (method === 8) out.set(name, zlib.inflateRawSync(data, { maxOutputLength: 64 * 1024 * 1024 }).toString('utf8'));
  }
  return out;
}
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
const textOf = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

export function readXlsx(buf) {
  const parts = unzip(buf, (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml' || n === 'xl/styles.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  if (!parts.has('xl/workbook.xml')) throw new SheetError('The file is not a valid .xlsx file');
  // The first sheet in the workbook's order, through its relationship id.
  const rid = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(parts.get('xl/workbook.xml'))?.[1];
  const target = rid && new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(parts.get('xl/_rels/workbook.xml.rels') || '')?.[1];
  const sheet = parts.get(target ? `xl/${target.replace(/^\/?xl\//, '')}` : 'xl/worksheets/sheet1.xml') || parts.get('xl/worksheets/sheet1.xml');
  if (!sheet) throw new SheetError('The workbook has no sheet to read');
  const shared = [...(parts.get('xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  // Cells styled as dates hold a day number; those are turned into ISO dates.
  const fmts = [...(parts.get('xl/styles.xml') || '').matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].reduce((a, m) => a.set(Number(m[1]), m[2]), new Map());
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(parts.get('xl/styles.xml') || '')?.[1] || '';
  const dateStyle = [...xfs.matchAll(/<xf\b[^>]*>/g)].map((m) => { const id = Number(/numFmtId="(\d+)"/.exec(m[0])?.[1] || 0); return (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dmyh]/i.test((fmts.get(id) || '').replace(/"[^"]*"|\[[^\]]*\]/g, '')); });
  const rows = [];
  for (const r of sheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const row = [], at = Number(/\br="(\d+)"/.exec(r[1])?.[1]) - 1;
    for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], inner = c[2] || '';
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1], type = /\bt="(\w+)"/.exec(attrs)?.[1], style = Number(/\bs="(\d+)"/.exec(attrs)?.[1] || 0);
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let val = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? textOf(inner) : v !== undefined ? unxml(v) : '';
      if (!type && v !== undefined && dateStyle[style] && Number.isFinite(Number(v))) val = new Date(Math.round((Number(v) - 25569) * 864e5)).toISOString();
      row[ref ? colIndex(ref) : row.length] = val;
    }
    rows[at >= 0 && at < 1_000_000 ? at : rows.length] = Array.from(row, (x) => x ?? '');
  }
  const out = Array.from(rows, (x) => x || []);
  while (out.length && !out[out.length - 1].some((x) => String(x).trim() !== '')) out.pop();
  while (out.length && !out[0].some((x) => String(x).trim() !== '')) out.shift();
  return out;
}

// An uploaded file by name and bytes → rows. Known wrong formats get a message that says what to do.
export function readTable(name, buf) {
  const ext = (/\.([a-z0-9]+)$/i.exec(String(name || '')) || [])[1]?.toLowerCase();
  const zip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50, ole = buf.length > 8 && buf.readUInt32LE(0) === 0xe011cfd0;
  if (ext === 'xls' || ole) throw new SheetError('Old Excel files (.xls) cannot be read. Open the file in Excel and save it as .xlsx or .csv, then upload it again.');
  if (ext === 'xlsx' || (zip && ext !== 'csv')) { if (!zip) throw new SheetError('The file is named .xlsx but is not an Excel workbook'); return readXlsx(buf); }
  if (ext === 'csv' || ext === 'txt' || ext === 'tsv') {
    const text = buf.toString('utf8');
    if (text.includes('\u0000')) throw new SheetError('The file is not a text CSV file');
    return parseCsv(text);
  }
  throw new SheetError('Only .csv and .xlsx files can be uploaded');
}
