import { getConcept, heldClosure, isBroaderThan, reqLabel, resolveConcept } from './concepts.js';
import { extractProfileConcepts } from './extract.js';
import { getCandidateEducationTier } from './education.js';
import type { JobReqs, Req, ReqType, Strength } from './types.js';

// Set-based profile-to-job requirement matcher with broader/implies closure and OR-group support.
// Per item: held, possible (broader concept only, not scored), missing, check (unanswered condition),
// unlinked (no taxonomy concept, not scored), or dismissed (user override).
export interface RawProfile {
  skills?: unknown;
  languages?: unknown;
  certifications?: unknown;
  licences?: unknown;
  ownTransport?: unknown;
  shiftOk?: unknown;
  nightShiftOk?: unknown;
  weekendOk?: unknown;
  education?: unknown;
  educationList?: unknown;
  yearsOfExperience?: unknown;
  experienceList?: unknown;
  projects?: unknown;
  source?: { text?: unknown };
}

export interface ReqProfile {
  /** Every concept the profile names (skills, certifications, licences, languages). */
  ids: Set<string>;
  /** Profile skills that name no concept. Kept and shown, not scored. */
  free: string[];
  eduTier: number;
  years: number;
  /** Answered working conditions (condition id → can do it). Missing = not answered. */
  conditions: Map<string, boolean>;
}

const asList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((x) => String(typeof x === 'object' && x ? (x as { name?: string }).name ?? '' : x).trim()).filter(Boolean);

export function buildReqProfile(p: RawProfile, cc = ''): ReqProfile {
  const ids = new Set<string>();
  const free: string[] = [];
  for (const s of asList(p.skills)) {
    const id = resolveConcept(s);
    if (id) ids.add(id);
    else free.push(s);
  }
  for (const s of [...asList(p.languages), ...asList(p.certifications)]) {
    const id = resolveConcept(s);
    if (id) ids.add(id);
  }
  for (const s of asList(p.licences)) if (getConcept(s)?.t === 'licence') ids.add(s);

  // Pull structured concepts (case-sensitive skills, permits, MY/SG driving licences) from
  // the user's resume text and job titles so trades/driver resumes match with heldClosure.
  const expText = Array.isArray(p.experienceList)
    ? p.experienceList
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e) => [e.role, e.title, e.summary].filter((x) => typeof x === 'string').join(' '))
        .join('\n')
    : '';
  const resumeText = [
    typeof p.source?.text === 'string' ? p.source.text : '',
    expText,
    typeof p.projects === 'string' ? p.projects : '',
  ]
    .filter(Boolean)
    .join('\n');
  if (resumeText.trim()) {
    for (const id of extractProfileConcepts(resumeText, cc)) ids.add(id);
  }

  const conditions = new Map<string, boolean>();
  const yesNo = (v: unknown) => (v === true || v === false ? v : null);
  const set = (id: string, v: unknown) => {
    const b = yesNo(v);
    if (b !== null) conditions.set(id, b);
  };
  set('condition:own-transport', p.ownTransport);
  set('condition:shift', p.shiftOk);
  set('condition:night-shift', p.nightShiftOk);
  set('condition:weekend', p.weekendOk);
  const [eduTier] = getCandidateEducationTier(typeof p.education === 'string' ? p.education : '', Array.isArray(p.educationList) ? p.educationList : []);
  const years = typeof p.yearsOfExperience === 'number' && p.yearsOfExperience >= 0 ? p.yearsOfExperience : 0;
  return { ids, free, eduTier, years, conditions };
}

export type ItemState = 'held' | 'missing' | 'possible' | 'check' | 'unlinked' | 'dismissed';

// Per-job user overrides mapping requirement id to 'have' or 'not_required'.
export type Corrections = ReadonlyMap<string, 'have' | 'not_required'>;

export interface MatchItem {
  id: string;
  t: ReqType;
  label: string;
  /** The ad's words this came from (shown on hover / tap). */
  q: string;
  s: Strength;
  g?: number;
  n?: number;
  state: ItemState;
  /** Set when the state comes from the user's own correction for this job (so the UI offers Undo). */
  own?: true;
}

export interface ReqMatch {
  v: 2;
  /** 0–100, or null when the ad says too little to score ("not enough detail"). */
  score: number | null;
  items: MatchItem[];
  /** Why there is no score. */
  reason?: 'thin';
}

const TYPE_WEIGHT: Record<ReqType, number> = { skill: 3, tool: 3, licence: 3, permit_cert: 2, language: 2, education: 2, experience: 2, condition: 1 };
const PREFERRED_WEIGHT = 0.35;
/** Fewer scored requirements than this, or a low-confidence read, and the score is withheld. */
const MIN_SCORED = 2;
const MIN_CONFIDENCE = 0.3;

function stateOf(r: Req, p: ReqProfile, held: Set<string>, fix?: Corrections): { state: ItemState; credit: number } {
  // "Not actually required" leaves the score; "I have this" counts as held, for this job only.
  const own = fix?.get(r.id);
  if (own === 'not_required') return { state: 'dismissed', credit: 0 };
  if (own === 'have') return { state: 'held', credit: 1 };
  if (r.id.startsWith('x:')) return { state: 'unlinked', credit: 0 };
  if (r.t === 'education') {
    const need = r.n ?? 1;
    return p.eduTier >= need ? { state: 'held', credit: 1 } : { state: 'missing', credit: p.eduTier === need - 1 ? 0.5 : 0 };
  }
  if (r.t === 'experience') {
    const need = r.n ?? 0;
    if (p.years >= need) return { state: 'held', credit: 1 };
    return { state: 'missing', credit: need ? Math.max(0, p.years / need) : 0 };
  }
  if (r.t === 'condition') {
    // An answer counts for its own condition; a yes also counts for the broader one (OK with night
    // shifts → OK with shift work), a no does not (no nights can still mean day shifts).
    const exact = p.conditions.get(r.id);
    if (exact !== undefined) return exact ? { state: 'held', credit: 1 } : { state: 'missing', credit: 0 };
    for (const [id, ok] of p.conditions) if (ok && isBroaderThan(r.id, id)) return { state: 'held', credit: 1 };
    return { state: 'check', credit: 0 };
  }
  if (held.has(r.id)) return { state: 'held', credit: 1 };
  for (const id of p.ids) if (isBroaderThan(id, r.id)) return { state: 'possible', credit: 0 };
  return { state: 'missing', credit: 0 };
}

export function matchRequirements(p: ReqProfile, job: JobReqs, fix?: Corrections): ReqMatch {
  const held = heldClosure(p.ids);
  const items: MatchItem[] = job.r.map((r) => {
    const { state } = stateOf(r, p, held, fix);
    return { id: r.id, t: r.t, label: reqLabel(r), q: r.q, s: r.s, ...(r.g ? { g: r.g } : {}), ...(r.n !== undefined ? { n: r.n } : {}), state, ...(fix?.has(r.id) ? { own: true as const } : {}) };
  });

  // Score per unit: a single requirement, or an OR-group (best member counts).
  const units = new Map<string, { w: number; credit: number; scored: boolean; required: boolean }>();
  job.r.forEach((r, i) => {
    const { state, credit } = stateOf(r, p, held, fix);
    const key = r.g ? `g${r.g}` : `i${i}`;
    const scored = state === 'held' || state === 'missing';
    const w = TYPE_WEIGHT[r.t] * (r.s === 'p' ? PREFERRED_WEIGHT : 1);
    const prev = units.get(key);
    if (!prev) units.set(key, { w, credit: scored ? credit : 0, scored, required: r.s === 'r' });
    else units.set(key, { w: Math.max(prev.w, w), credit: Math.max(prev.credit, scored ? credit : 0), scored: prev.scored || scored, required: prev.required || r.s === 'r' });
  });
  // In an OR-group that is met, the members the profile lacks are alternatives, not gaps.
  const groupMet = new Set(items.filter((x) => x.g && x.state === 'held').map((x) => x.g));
  for (const it of items) if (it.g && groupMet.has(it.g) && it.state === 'missing') it.state = 'held';

  const scoredUnits = [...units.values()].filter((u) => u.scored);
  const requiredScored = scoredUnits.filter((u) => u.required).length;
  if (requiredScored < MIN_SCORED || job.c < MIN_CONFIDENCE) return { v: 2, score: null, items, reason: 'thin' };
  const den = scoredUnits.reduce((a, u) => a + u.w, 0);
  const num = scoredUnits.reduce((a, u) => a + u.w * u.credit, 0);
  return { v: 2, score: den ? Math.round((100 * num) / den) : null, items };
}
