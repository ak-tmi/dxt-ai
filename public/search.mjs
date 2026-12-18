// Search terms, shared by the server (which finds the posts) and the page (which highlights what matched).
// A query is words or "quoted phrases", combined with OR, case ignored. Wildcards: * stands for any letters or
// digits within a word (none or many), ? for exactly one. A term with a wildcard matches whole words: elec* finds
// "electric", *tric finds "electric", c?r finds "car" but not "card". Terms that are only wildcards are ignored.

const WORD = '[\\p{L}\\p{N}]';
const esc = (s) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');

export function searchTerms(q) {
  const terms = [];
  String(q || '').replace(/"([^"]+)"|([^\s,]+)/g, (_, a, b) => { terms.push((a || b).toLowerCase()); return ''; });
  return terms.filter((t) => /[^*?\s]/.test(t)).slice(0, 20);
}
export const hasWildcard = (t) => /[*?]/.test(t);

// Regular expression source for one term. `whole`: match whole words even without a wildcard (AI tags do).
export function termSource(t, { whole = false } = {}) {
  const body = esc(t).replace(/\*/g, `${WORD}*`).replace(/\?/g, WORD);
  return whole || hasWildcard(t) ? `(?<!${WORD})${body}(?!${WORD})` : body;
}
// The literal pieces of a wildcard term, in order, so a database can narrow the candidates before the exact test.
export const literalParts = (t) => t.split(/[*?]+/).filter(Boolean);

// Tests a text against the whole query; null when the query has no terms.
export function queryMatcher(q, { whole = false } = {}) {
  const terms = searchTerms(q);
  if (!terms.length) return null;
  const re = new RegExp(terms.map((t) => termSource(t, { whole })).join('|'), 'iu');
  return (s) => re.test(String(s ?? ''));
}
// For highlighting: a global expression with one capture group, for String.split.
export function highlightRegExp(q) {
  const terms = searchTerms(q);
  return terms.length ? new RegExp(`(${terms.map((t) => termSource(t)).join('|')})`, 'giu') : null;
}
