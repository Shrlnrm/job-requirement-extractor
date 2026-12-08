import { getConcept, resolveConcept } from './concepts.js';
import { collapse, dictionaryHits, isDutyOnly, isOffer, notAnAsk, quoteInAd, requirementSentences, softUse, strengthAt, subjectSpans } from './extract.js';
import type { JobReqs, Req, ReqType, Strength } from './types.js';

// Merges offline model or verifier outputs into deterministic rule requirements.
// Rules own factual types (licences, languages, education, experience); every added item must
// quote verbatim text from a readable section and name the linked concept in its quote.
export interface VerifyAction {
  id: string;
  action: 'drop' | 'demote_p' | 'promote_r';
}

export interface VerifyAdd {
  id: string;
  t: ReqType;
  s: Strength;
  q: string;
}

export interface VerifyResult {
  actions?: VerifyAction[];
  add?: VerifyAdd[];
}

export interface ModelItem {
  /** The words of the ad it came from (a whole sentence or a part of one). */
  quote: string;
  /** Linked concept, or null when linking was not confident (kept as unlinked, shown not scored). */
  id: string | null;
  /** The span text, used as the label of an unlinked item. */
  label: string;
  src: 'span' | 'llm';
  t?: ReqType;
  s?: Strength;
}

const MAX_UNLINKED = 6;
const RULES_ONLY: ReadonlySet<ReqType> = new Set(['licence', 'language', 'education', 'experience']);
const VERIFY_MUTABLE: ReadonlySet<ReqType> = new Set(['skill', 'tool']);
const VERIFY_ADDABLE: ReadonlySet<ReqType> = new Set(['skill', 'tool', 'condition']);
const PLAIN = new Set(['and', 'the', 'for', 'with', 'skills', 'skill', 'knowledge', 'experience', 'ability', 'basic', 'good', 'strong', 'management', 'operation', 'operations', 'system', 'systems', 'work', 'working', 'general', 'service', 'services', 'handling', 'maintenance', 'safety', 'certificate', 'licence', 'license', 'training', 'design', 'software', 'engineering', 'logistics']);
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}+#]+/u).filter((w) => w.length >= 4 && !PLAIN.has(w));

/** Is the concept named in the quote? */
function grounded(id: string, quote: string): boolean {
  const c = getConcept(id);
  if (!c) return false;
  if (!c.aliases?.length) return false;
  if (dictionaryHits(quote, true).some((h) => h.id === id)) return true;
  const q = quote.toLowerCase();
  // Exact-alias substring (covers forms the tokenizer splits differently, CJK without spaces).
  if ((c.aliases || []).some((a) => a.length >= 3 && q.includes(a.toLowerCase()))) return true;
  // Conditions and permits are short, fixed phrases: the alias rule above is the whole test.
  if (c.t === 'condition' || c.t === 'permit_cert') return false;
  return q.includes(c.label.toLowerCase()) || words(c.label).some((w) => q.includes(w));
}

const SOFT_UNLINKED = /^(?:detail-oriented|confident|highly-self-motivated|results-driven|self-motivated|diploma|keupayaan|hardworking|punctual|teamwork|communication|interpersonal|adaptability|initiative|integrity)$/;

export function mergeModelItems(base: JobReqs, ad: string, items: ModelItem[], verify?: VerifyResult | null): JobReqs {
  const hasVerify = Boolean(verify?.actions?.length || verify?.add?.length);
  if (!items.length && !hasVerify) return base;

  const sentences = requirementSentences(ad).map((s) => ({ ...s, key: collapse(s.text) }));
  const dropped = new Set<string>();
  let reqs = [...base.r];

  if (verify?.actions?.length) {
    const actionById = new Map(verify.actions.map((a) => [a.id, a.action]));
    const nextReqs: Req[] = [];
    for (const r of reqs) {
      const act = actionById.get(r.id);
      if (!act || !VERIFY_MUTABLE.has(r.t)) {
        nextReqs.push(r);
        continue;
      }
      if (act === 'drop') {
        dropped.add(r.id);
        continue;
      }
      if (act === 'demote_p' && r.s === 'r') nextReqs.push({ ...r, s: 'p' });
      else if (act === 'promote_r' && r.s === 'p') nextReqs.push({ ...r, s: 'r' });
      else nextReqs.push(r);
    }
    reqs = nextReqs;
  }

  const have = new Set(reqs.map((r) => r.id));
  const hasLicence = () => [...have].some((x) => x.startsWith('licence:'));
  const added: Req[] = [];

  if (verify?.add?.length) {
    for (const v of verify.add) {
      if (!quoteInAd(v.q, ad) || have.has(v.id) || dropped.has(v.id)) continue;
      const concept = getConcept(v.id);
      if (!concept || concept.soft || !VERIFY_ADDABLE.has(concept.t)) continue;
      const q = collapse(v.q);
      if (concept.t !== 'condition') {
        const sen = sentences.find((s) => s.key.includes(q) || q.includes(s.key));
        if (!sen || isOffer(sen.text) || notAnAsk(sen.text)) continue;
      }
      have.add(concept.id);
      added.push({
        t: concept.t,
        id: concept.id,
        q: q.length > 220 ? q.slice(0, 220) : q,
        s: v.s === 'p' ? 'p' : 'r',
        src: 'span',
      });
    }
  }

  let unlinked = 0;
  for (const it of items) {
    if (!quoteInAd(it.quote, ad)) continue;
    const q = collapse(it.quote);
    const sen = sentences.find((s) => s.key.includes(q) || q.includes(s.key));
    if (!sen) continue;
    // A model that could not link "MS Office" still named a concept exactly: use it.
    const concept = it.id ? getConcept(it.id) : resolveConcept(it.label) ? getConcept(resolveConcept(it.label)!) : undefined;
    if (concept && (RULES_ONLY.has(concept.t) || concept.soft || !grounded(concept.id, q))) continue;
    if (!concept && RULES_ONLY.has(it.t as ReqType)) continue;
    const id = concept ? concept.id : `x:${it.label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
    if (have.has(id) || dropped.has(id) || id === 'x:') continue;
    if (!concept && it.src === 'span') continue;
    if (!concept && SOFT_UNLINKED.test(id.slice(2))) continue;
    if (!concept) {
      // "Class 4 license", "SAP system", "MS Office application": the ad already has it.
      const named = dictionaryHits(it.label, true);
      if (named.some((h) => have.has(h.id) || (h.t === 'licence' && hasLicence())) || (/\b(?:class|kelas)\s*\w{1,3}\b.*\blicen[cs]e|\blesen\b/i.test(it.label) && hasLicence())) continue;
      if (++unlinked > MAX_UNLINKED) continue;
    }
    // Skills from plain duty lines stay preferred; company blurbs and offers are skipped.
    const t = concept?.t ?? it.t ?? 'skill';
    const skill = t === 'skill' || t === 'tool';
    if (skill && (isOffer(sen.text) || notAnAsk(sen.text))) continue;
    // Required vs preferred comes from the tested sentence rule, not the model's own call, at the
    // concept's own words when the quote is the whole sentence ("Reading drawings is an advantage").
    const hit = concept ? dictionaryHits(sen.key, true).find((h) => h.id === concept.id) : undefined;
    const at = hit ? hit.start : sen.key.indexOf(q);
    const len = hit ? hit.end - hit.start : q.length;
    // Same attitude test as the rules: "a passion for customer service" is not a skill ask.
    if (skill && at >= 0 && softUse(sen.key, at, at + len)) continue;
    // "Diploma in Accounting", "Degree in Software Engineering": a field of study, as in the rules.
    const subjects = t === 'skill' ? subjectSpans(sen.key) : [];
    if (t === 'skill' && hit && subjects.some(([a, b]) => hit.start >= a && hit.end <= b)) continue;
    if (t === 'skill' && !hit && concept && at >= 0) {
      const subHitIdx = sen.key.toLowerCase().indexOf(concept.label.toLowerCase(), at);
      if (subHitIdx >= 0 && subHitIdx < at + len && subjects.some(([a, b]) => subHitIdx >= a && subHitIdx + concept.label.length <= b)) continue;
    }
    const duty = skill && isDutyOnly(sen);
    have.add(id);
    const s = duty ? 'p' : at >= 0 ? strengthAt({ kind: sen.kind, text: sen.key }, at, at + len) : strengthAt({ kind: sen.kind, text: sen.key }, 0, sen.key.length);
    added.push({
      t,
      id,
      q: q.length > 220 ? sen.text.slice(0, 220) : q,
      s,
      ...(concept ? {} : { x: it.label.slice(0, 60) }),
      src: it.src,
    });
  }
  return reqs.length !== base.r.length || hasVerify || added.length ? { ...base, r: [...reqs, ...added] } : base;
}
