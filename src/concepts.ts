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
  // Names that only show what the work is ("PTW" for safety work). Read into `JobReqs.w`, never as an ask.
  proof?: string[];
  // Exact-case forms an alias must appear in ("Excel", "POS").
  cs?: string[];
  // Phrases that suppress a match in the same sentence ("data cleaning").
  block?: string[];
  // Short terms: `f` in capitals as written, only beside a `need` word and never beside a `not` word; `p` = proof only.
  short?: Array<{ f: string; p?: 1; need?: string[]; not?: string[] }>;
  cc?: 'MY' | 'SG';
  // Soft skill or catch-all label excluded from extraction.
  soft?: boolean;
}

/** Skills that vouch for each other: how far in percent, then their ids. */
export type SkillLink = [percent: number, ...ids: string[]];

export interface TaxonomyBundle {
  v?: number;
  concepts: Concept[];
  links?: SkillLink[];
}

const DEFAULT_CONCEPTS: Concept[] = (starterData as TaxonomyBundle).concepts;

let concepts: Concept[] = DEFAULT_CONCEPTS;
let conceptsVersion: number = (starterData as TaxonomyBundle).v ?? 1;
let links: SkillLink[] = (starterData as TaxonomyBundle).links ?? [];
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

let byId = new Map<string, Concept>();
let byAlias = new Map<string, string>();
let byLabel = new Map<string, string>();
let linksOf = new Map<string, SkillLink[]>();
const listeners = new Set<() => void>();

function rebuildIndexes(): void {
  byId = new Map(concepts.map((c) => [c.id, c]));
  byAlias = new Map<string, string>();
  byLabel = new Map<string, string>();
  for (const c of concepts) {
    byLabel.set(norm(c.label), c.id);
    for (const a of c.aliases || []) byAlias.set(a, c.id);
  }
  for (const c of concepts) {
    for (const a of c.proof || []) if (!byAlias.has(a)) byAlias.set(a, c.id);
    for (const s of c.short || []) if (!s.need && !byAlias.has(norm(s.f))) byAlias.set(norm(s.f), c.id);
  }
  linksOf = new Map();
  for (const link of links) for (const id of link.slice(1) as string[]) linksOf.set(id, [...(linksOf.get(id) || []), link]);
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
    links = [];
  } else {
    concepts = input.concepts;
    conceptsVersion = input.v ?? 1;
    links = input.links ?? [];
  }
  rebuildIndexes();
}

/** Restore the bundled starter taxonomy. */
export function resetConcepts(): void {
  concepts = DEFAULT_CONCEPTS;
  conceptsVersion = (starterData as TaxonomyBundle).v ?? 1;
  links = (starterData as TaxonomyBundle).links ?? [];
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

/** Like `resolveConcept`, but not through a name that is only proof of the work: such a name is not an ask. */
export function resolveAsk(name: string): string | null {
  const id = resolveConcept(name);
  const c = id ? getConcept(id) : undefined;
  if (!c) return null;
  const key = norm(name);
  return c.proof?.includes(key) || c.short?.some((s) => s.p && norm(s.f) === key) ? null : id;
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
  if (broad === narrow) return false;
  // A car licence is no step towards a goods licence, though every goods driver holds one.
  if (narrow.startsWith('licence:')) return Boolean(byId.get(narrow)?.broader?.some((b) => b === broad || isBroaderThan(broad, b)));
  return heldClosure([narrow]).has(broad);
}

/** Knowing only the wide skill ("welding") is half of a narrow one ("TIG welding"). */
const FROM_WIDER = 0.5;

/**
 * How far a set of held skills covers other skills: 1 for held, implied and wider ones, part credit for close
 * ones (`TaxonomyBundle.links`). One step only, so a chain of neighbours never adds up to a claim.
 */
export function skillCover(held: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  const put = (id: string, v: number) => {
    if (v > (out.get(id) ?? 0)) out.set(id, v);
  };
  for (const id of held) {
    put(id, 1);
    for (const [percent, ...ids] of linksOf.get(id) || []) for (const other of ids) put(other, percent / 100);
  }
  for (const c of concepts) if (c.broader?.some((b) => held.has(b))) put(c.id, FROM_WIDER);
  return out;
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
      const aliasHit = [...(c.aliases || []), ...(c.proof || [])].find((a) => a === key || a.startsWith(key));
      score = aliasHit === key ? 1 : aliasHit ? 2 : label.includes(key) ? 3 : (c.aliases || []).some((a) => a.includes(key)) ? 4 : -1;
    }
    if (score >= 0) scored.push([score * 1000 + label.length, c]);
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, c]) => c);
}

/** Papers that make the post: nobody is hired as a chargeman, a LEW or a registered counsellor without them. */
export const POST_PAPERS: ReadonlySet<string> = new Set([
  'my-chargeman', 'my-wireman', 'sg-lew', 'boilerman', 'my-sho', 'sg-wsho', 'my-counsellor', 'sg-counsellor', 'sg-psychologist', 'sg-rto', 'sg-pe', 'my-doe', 'plumber', 'welder-cert', 'sg-sss', 'sg-fsm',
].map((id) => `permit:${id}`));
