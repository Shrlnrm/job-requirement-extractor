import { getConcept, resolveConcept } from './concepts.js';

/**
 * Short terms an ad explains itself: "Root Cause Analysis (RCA)", "MSA (Master Service Agreement)".
 * The same letters mean different things in different ads, so the ad's own words beat the word list.
 */
const LONG_SHORT = /((?:\p{L}[\p{L}'’&/-]*[ -]){1,7}\p{L}[\p{L}'’-]*)\s?\(([A-Z][A-Za-z&/-]{0,7}[A-Z])s?\)/gu;
const SHORT_LONG = /\b([A-Z]{2,8})\s?\(((?:\p{L}[\p{L}'’&/-]*[ -]){1,7}\p{L}[\p{L}'’-]*)\)/gu;
const SMALL = new Set(['of', 'and', 'for', 'the', 'in', 'to', 'on', 'dan', 'untuk', 'di', '&', 'with', 'or', 'a', 'by']);

/** The end of `long` whose first letters spell `short`, or null. */
export function longFor(long: string, short: string): string | null {
  const want = short.replace(/[^A-Za-z]/g, '').toUpperCase();
  if (want.length < 2) return null;
  const words = long.split(/[\s/-]+/).filter(Boolean);
  for (let from = words.length - 1; from >= 0; from--) {
    const part = words.slice(from);
    if (SMALL.has(part[0].toLowerCase())) continue;
    const letters = (list: string[]) => list.map((w) => w[0].toUpperCase()).join('');
    if (letters(part) === want || letters(part.filter((w) => !SMALL.has(w.toLowerCase()))) === want) return part.join(' ');
  }
  return null;
}

/** Every short term `text` explains, in capitals as written → its long name. */
export function explainedShorts(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const put = (long: string, short: string) => {
    const l = out.has(short) ? null : longFor(long, short);
    if (l) out.set(short, l);
  };
  for (const m of text.matchAll(LONG_SHORT)) put(m[1], m[2]);
  for (const m of text.matchAll(SHORT_LONG)) put(m[2], m[1]);
  return out;
}

/** What a short term read as `id` really is, given the ad's own long name for it: the same id, another one, or nothing. */
export function settleShort(id: string, long: string | undefined): string | null {
  if (!long) return id;
  const own = resolveConcept(long);
  if (own) return own;
  const c = getConcept(id);
  const names = [c?.label, ...(c?.aliases || []), ...(c?.proof || [])].join(' ').toLowerCase();
  return long.toLowerCase().split(/[\s/-]+/).some((w) => w.length >= 5 && names.includes(w.slice(0, 5))) ? id : null;
}
