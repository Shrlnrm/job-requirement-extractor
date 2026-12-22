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
  eduStudying?: number;
  years: number;
  /** Answered working conditions (condition id → can do it). Missing = not answered. */
  conditions: Map<string, boolean>;
}

const asList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((x) => String(typeof x === 'object' && x ? (x as { name?: string }).name ?? '' : x).trim()).filter(Boolean);

const IN_PROGRESS_EDU_RE =
  /\b(?:expected|anticipated|est\.?|estimated|ongoing|current(?:ly)?|present|in[\s-]?progress|pursuing|candidate|final[\s-]?year|upcoming|starting|commencing|intake|enrolled|studying|undergraduate|student|to\s+be\s+conferred|sekarang|kini|sedang|dalam\s+pengajian|jangkaan)\b|在读|预计|至今|在學|預計/i;
const EDU_MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, mac: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogo: 8, sep: 9, sept: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12,
};
const EDU_MONTH_WORDS = '(?:jan(?:uary|uari)?|feb(?:ruary|ruari)?|mar(?:ch)?|mac|apr(?:il)?|may|mei|jun(?:e)?|jul(?:y|ai)?|aug(?:ust)?|ogos?|sep(?:t(?:ember)?)?|oct(?:ober)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?|dis(?:ember)?)';
const EDU_TOKEN_RE = new RegExp(
  `\\b(present|current|now|ongoing|till\\s+date|to\\s+date|sekarang|kini|hingga\\s+kini|semasa)\\b|(至今|现在)|\\b(${EDU_MONTH_WORDS})\\.?\\,?\\s+'?((?:19|20)\\d\\d)\\b|((?:19|20)\\d\\d)\\s*年\\s*(\\d{1,2})\\s*月?|\\b((?:19|20)\\d\\d)\\s*[-/.]\\s*(\\d{1,2})\\b|\\b(\\d{1,2})\\s*[-/.]\\s*((?:19|20)\\d\\d)\\b|\\b((?:19|20)\\d\\d)\\b`,
  'gi'
);
const EDU_SECTION_HEAD_RE = /^(education|academic(background|qualifications?|s)?|qualifications?|pendidikan|latarbelakangpendidikan|kelayakanakademik|教育背景|学历|教育经历)$/i;
const NON_EDU_SECTION_HEAD_RE = /^(work|professional|relevant|employment|career)?(experience|history|employment)$|^(workhistory|internships?|pengalamankerja|pengalamanbekerja|sejarahpekerjaan|latihanindustri|工作经验|工作经历|职业经历|实习经历)$|^(key|personal|academic|selected|side)?projects?$|^(projek|项目经历|项目经验)$|^(technical|core|key|hard|soft)?(skills?|competenc(y|ies)|expertise)(andtools|summary)?$|^(toolsandtechnologies|kemahiran|kemahiranteknikal|kebolehan|专业技能|技能|个人技能|技术栈)$|^(languages?(spoken)?|bahasa|penguasaanbahasa|语言|语言能力)$|^(certifications?|certificates?|licen[cs]es?(andcertifications)?|certificationsandlicen[cs]es|awardsandcertifications|sijil|lesen|sijildanlesen|kelayakanprofesional|证书|资格证书|执照|专业资格)$|^(summary|profile|about(me)?|objective|careerobjective|professionalsummary|ringkasan|profil|objektifkerjaya|tentangsaya|个人简介|自我评价|职业目标)$|^(references?|hobbies|interests|awards?|activities|achievements|extracurricular(activities)?|volunteering|rujukan|hobi)$/i;
const EDU_TIER_LINE_RES: ReadonlyArray<readonly [number, RegExp]> = [
  [5, /\b(?:ph\.?\s?d|doctorate|doctoral|d\.?phil)\b|博士/i],
  [4, /\b(?:master(?:'|’)?s?|m\.?sc|m\.?eng|m\.?tech|m\.?comp|m\.?phil|mba|ijazah\s+sarjana(?!\s+muda))\b|硕士|研究生/i],
  [3, /\b(?:bachelor(?:'|’)?s?|b\.?sc|b\.?eng|b\.?tech|b\.?comp|b\.?com|b\.?s\.?|b\.?a\.?|bba|ijazah\s+sarjana\s+muda|undergraduate\s+degree|honours?|hons)\b|\bdegree\b|本科|学士/i],
  [2, /\b(?:diploma|polytechnic|politeknik|dkm|dlkm|dvm|associate(?:'|’)?s?\s+degree)\b|大专|专科/i],
  [1, /\b(?:spm|stpm|uec|igcse|o[\s-]?levels?|a[\s-]?levels?|n[\s-]?levels?|high\s+school|secondary|foundation|matriculation|matrikulasi|asasi|nitec|skm|sijil)\b|高中|中学/i],
];

function isFutureEduText(raw: string, now: Date): boolean {
  const tokens: Array<{ year: number | null; month: number | null; present: boolean }> = [];
  for (const m of raw.matchAll(EDU_TOKEN_RE)) {
    const okY = (y: number) => y >= 1950 && y <= now.getFullYear() + 10;
    if (m[1] || m[2]) tokens.push({ year: null, month: null, present: true });
    else if (m[3] && m[4]) {
      const y = Number(m[4]);
      const key = m[3].toLowerCase().slice(0, m[3].toLowerCase().startsWith('sept') ? 4 : 3);
      const mo = EDU_MONTHS[key];
      if (okY(y) && mo >= 1 && mo <= 12) tokens.push({ year: y, month: mo, present: false });
    } else if (m[5] && m[6]) {
      const y = Number(m[5]);
      const mo = Number(m[6]);
      if (okY(y) && mo >= 1 && mo <= 12) tokens.push({ year: y, month: mo, present: false });
    } else if (m[7] && m[8]) {
      const y = Number(m[7]);
      const mo = Number(m[8]);
      if (okY(y) && mo >= 1 && mo <= 12) tokens.push({ year: y, month: mo, present: false });
    } else if (m[9] && m[10]) {
      const mo = Number(m[9]);
      const y = Number(m[10]);
      if (okY(y) && mo >= 1 && mo <= 12) tokens.push({ year: y, month: mo, present: false });
    } else if (m[11]) {
      const y = Number(m[11]);
      if (okY(y)) tokens.push({ year: y, month: null, present: false });
    }
  }
  if (!tokens.length) return false;
  const last = tokens[tokens.length - 1];
  if (last.present) return true;
  if (last.year === null) return false;
  if (last.month !== null) return last.year * 12 + last.month > now.getFullYear() * 12 + (now.getMonth() + 1);
  return last.year > now.getFullYear();
}

function tierOfEduLine(line: string): number {
  for (const [tier, re] of EDU_TIER_LINE_RES) if (re.test(line)) return tier;
  return 0;
}

function isEducationInProgress(entry: Record<string, unknown>, now: Date, sourceText: string): boolean {
  const status = String(entry.status ?? '').trim().toLowerCase();
  if (/^(in[_ -]?progress|ongoing|pursuing|planned|upcoming|expected|current)$/.test(status)) return true;
  const meta = [entry.year, entry.level, entry.field, entry.grade].filter((v) => typeof v === 'string' && v).join(' ');
  if (IN_PROGRESS_EDU_RE.test(meta)) return true;
  if (entry.year !== undefined && entry.year !== null && String(entry.year).trim() !== '' && isFutureEduText(String(entry.year), now)) return true;
  if (status === 'completed' || !sourceText.trim()) return false;
  const lines = sourceText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return false;
  let scope = lines;
  const headingIdx = lines.findIndex((l) => l.length <= 40 && EDU_SECTION_HEAD_RE.test(l.replace(/:$/, '').toLowerCase().replace(/[^a-z\u4e00-\u9fff]/g, '')));
  if (headingIdx >= 0) {
    let endIdx = lines.length;
    for (let i = headingIdx + 1; i < lines.length; i++) {
      if (lines[i].length <= 40 && NON_EDU_SECTION_HEAD_RE.test(lines[i].replace(/:$/, '').toLowerCase().replace(/[^a-z\u4e00-\u9fff]/g, ''))) {
        endIdx = i;
        break;
      }
    }
    if (endIdx > headingIdx + 1) scope = lines.slice(headingIdx + 1, endIdx);
  }
  const entryTier = tierOfEduLine(`${String(entry.level || '')} ${String(entry.field || '')}`);
  const fieldNorm = String(entry.field || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim();
  const fieldWords = fieldNorm.split(' ').filter((w) => w.length >= 4 && !/^(with|from|and|the|honours?|hons|science|studies|general|management)$/.test(w));
  const instNorm = String(entry.institution || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim();
  const instWords = instNorm.split(' ').filter((w) => w.length >= 4 && !/^(universiti|university|college|kolej|school|institut|institute|polytechnic|politeknik|academy|malaysia|singapore|sdn|bhd|pte|ltd)$/.test(w));
  let bestIdx = -1;
  let bestScore = 0;
  for (let i = 0; i < scope.length; i++) {
    const line = scope[i];
    const lineLower = line.toLowerCase();
    const lineTier = tierOfEduLine(line);
    if (entryTier > 0 && lineTier > 0 && lineTier !== entryTier) continue;
    let sc = entryTier > 0 && lineTier === entryTier ? 4 : 0;
    if (fieldNorm.length >= 4 && lineLower.includes(fieldNorm)) sc += 5;
    else sc += Math.min(4, fieldWords.filter((w) => lineLower.includes(w)).length * 2);
    if (instNorm.length >= 4 && lineLower.includes(instNorm)) sc += 2;
    else if (instWords.some((w) => lineLower.includes(w))) sc += 1;
    if (entryTier > 0 && lineTier !== entryTier && sc < 4) continue;
    if (sc > bestScore) { bestScore = sc; bestIdx = i; }
  }
  if (bestIdx < 0 || bestScore < 4) return false;
  let snippet = scope[bestIdx];
  const next = scope[bestIdx + 1];
  if (next && (tierOfEduLine(next) === 0 || tierOfEduLine(next) === entryTier)) snippet += ` ${next}`;
  return IN_PROGRESS_EDU_RE.test(snippet) || isFutureEduText(snippet, now);
}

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
  const now = new Date();
  const sourceText = typeof p.source?.text === 'string' ? p.source.text : '';
  const eduEntries = Array.isArray(p.educationList) ? p.educationList.filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object')) : [];
  let eduTier = 0;
  let eduStudying = 0;
  for (const e of eduEntries) {
    const [tier] = getCandidateEducationTier('', [e]);
    if (!tier) continue;
    if (isEducationInProgress(e, now, sourceText)) eduStudying = Math.max(eduStudying, tier);
    else eduTier = Math.max(eduTier, tier);
  }
  if (!eduEntries.length && typeof p.education === 'string' && p.education.trim()) {
    const [tier] = getCandidateEducationTier(p.education, []);
    if (isEducationInProgress({ level: p.education }, now, sourceText)) eduStudying = tier;
    else eduTier = tier;
  }
  const years = typeof p.yearsOfExperience === 'number' && p.yearsOfExperience >= 0 ? p.yearsOfExperience : 0;
  return { ids, free, eduTier, eduStudying, years, conditions };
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
