import starterData from './starter-taxonomy.json' with { type: 'json' };
import type { ReqType } from './types.js';

export interface Concept {
  id: string;
  t: ReqType;
  label: string;
  aliases?: string[];
  // Holding this concept satisfies asks for any concept listed here.
  broader?: string[];
  // Holding this concept implies holding the listed concepts (for example MY licence D implies DA).
  implies?: string[];
  // Exact-case forms an alias must appear in ("Excel", "POS").
  cs?: string[];
  // Phrases that suppress a match in the same sentence ("data cleaning").
  block?: string[];
  cc?: 'MY' | 'SG';
  // Soft skill or catch-all label excluded from extraction.
  soft?: boolean;
}

export interface TaxonomyBundle {
  v?: number;
  concepts: Concept[];
}

const DEFAULT_CONCEPTS: Concept[] = (starterData as TaxonomyBundle).concepts;

let concepts: Concept[] = DEFAULT_CONCEPTS;
let conceptsVersion: number = (starterData as TaxonomyBundle).v ?? 1;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

let byId = new Map<string, Concept>();
let byAlias = new Map<string, string>();
let byLabel = new Map<string, string>();
const listeners = new Set<() => void>();

function rebuildIndexes(): void {
  byId = new Map(concepts.map((c) => [c.id, c]));
  byAlias = new Map<string, string>();
  byLabel = new Map<string, string>();
  for (const c of concepts) {
    byLabel.set(norm(c.label), c.id);
    for (const a of c.aliases || []) byAlias.set(a, c.id);
  }
  for (const fn of listeners) fn();
}

rebuildIndexes();

/** Internal hook used by extract.ts to invalidate its compiled alias table when taxonomy changes. */
export function onConceptsChange(fn: () => void): void {
  listeners.add(fn);
}

/** Replace the active taxonomy at runtime with your own concept list. */
export function configureConcepts(input: Concept[] | TaxonomyBundle): void {
  if (Array.isArray(input)) {
    concepts = input;
    conceptsVersion = 1;
  } else {
    concepts = input.concepts;
    conceptsVersion = input.v ?? 1;
  }
  rebuildIndexes();
}

/** Restore the bundled starter taxonomy. */
export function resetConcepts(): void {
  concepts = DEFAULT_CONCEPTS;
  conceptsVersion = (starterData as TaxonomyBundle).v ?? 1;
  rebuildIndexes();
}

export function conceptsVersionOf(): number {
  return conceptsVersion;
}

export function getConcept(id: string): Concept | undefined {
  return byId.get(id);
}

export function labelOf(id: string): string {
  return byId.get(id)?.label ?? id.replace(/^[a-z_]+:/, '').replace(/-/g, ' ');
}

const EDU_LABEL: Record<number, string> = {
  1: 'SPM / O level or higher',
  2: 'Diploma or higher',
  3: "Bachelor's degree or higher",
  4: "Master's degree or higher",
  5: 'Doctorate',
};

export function reqLabel(r: { id: string; t: string; n?: number; x?: string }): string {
  if (r.x) return r.x;
  if (r.t === 'experience') return r.n ? `${r.n}+ ${r.n === 1 ? 'year' : 'years'} experience` : 'Experience';
  if (r.t === 'education') return EDU_LABEL[r.n ?? 0] ?? labelOf(r.id);
  return labelOf(r.id);
}

export function allConcepts(): readonly Concept[] {
  return concepts;
}

/** Exact label, alias, or id lookup (case-insensitive). Returns null for unmapped free text. */
export function resolveConcept(text: string, types?: ReadonlySet<ReqType>): string | null {
  const key = norm(text);
  const id = byAlias.get(key) ?? byLabel.get(key) ?? (byId.has(text) ? text : null);
  if (!id) return null;
  return !types || types.has(byId.get(id)!.t) ? id : null;
}

/** Transitive closure of concepts satisfied by holding `ids` via `broader` and `implies`. */
export function heldClosure(ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  const stack = [...ids];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    const c = byId.get(id);
    if (c) stack.push(...(c.broader || []), ...(c.implies || []));
  }
  return out;
}

export function isBroaderThan(broad: string, narrow: string): boolean {
  return broad !== narrow && heldClosure([narrow]).has(broad);
}

export function searchConcepts(q: string, opts: { types?: ReadonlySet<ReqType>; cc?: 'MY' | 'SG'; limit?: number } = {}): Concept[] {
  const key = norm(q);
  const limit = opts.limit ?? 12;
  if (!key) return [];
  const scored: Array<[number, Concept]> = [];
  for (const c of concepts) {
    if (opts.types && !opts.types.has(c.t)) continue;
    if (opts.cc && c.cc && c.cc !== opts.cc) continue;
    const label = norm(c.label);
    let score = label === key ? 0 : label.startsWith(key) ? 1 : -1;
    if (score < 0) {
      const aliasHit = (c.aliases || []).find((a) => a === key || a.startsWith(key));
      score = aliasHit === key ? 1 : aliasHit ? 2 : label.includes(key) ? 3 : (c.aliases || []).some((a) => a.includes(key)) ? 4 : -1;
    }
    if (score >= 0) scored.push([score * 1000 + label.length, c]);
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, c]) => c);
}
