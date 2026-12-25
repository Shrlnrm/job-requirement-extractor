import { createHash } from 'node:crypto';
import { POST_PAPERS, allConcepts, getConcept, onConceptsChange } from './concepts.js';
import { explainedShorts, settleShort } from './short-terms.js';
import { segment, hasHeadings, type Sentence } from './segment.js';
import type { JobReqs, Req, ReqType, Strength } from './types.js';

// Deterministic rules + taxonomy requirement extractor (EN, MS, ZH).
// Every emitted requirement includes a verbatim substring quote from the job ad.
export const RULES_VERSION = 17;

export interface ExtractInput {
  title?: string;
  description: string;
  cc?: 'MY' | 'SG' | string;
}

interface Token {
  /** Lower-case form, compared with alias tokens. */
  k: string;
  /** As written. */
  raw: string;
  start: number;
  end: number;
}

// A word (letters/digits with inner . + # ' joins: "node.js", "c++", "c#"), a leading-dot word
// (".net"), "&", or one CJK character. Hyphens and slashes split words on both sides.
const W = String.raw`(?:(?![㐀-鿿])[\p{L}\p{N}])`;
const TOKEN = new RegExp(String.raw`\.?${W}+(?:[.'’+#](?:${W}|[+#])+)*[+#]*|&|[㐀-鿿]`, 'gu');

const BRIT_IS = /^(optim|visual|organ|standard|priorit|special|steril|sanit|virtual|container|synchron|custom|util|modern|central|decentral|character|minim|maxim|stabil|local|global|normal|serial|categor|digit|monet|summar|author|recogn|mobil)is(ation|ations|ing|ed|e|es)$/;
const BRIT_EXACT: Record<string, string> = {
  modelling: 'modeling',
  labelling: 'labeling',
  counselling: 'counseling',
  catalogue: 'catalog',
  catalogues: 'catalogs',
};

function normTok(k: string): string {
  const exact = BRIT_EXACT[k];
  if (exact) return exact;
  const m = BRIT_IS.exec(k);
  if (m) return `${m[1]}iz${m[2]}`;
  const ma = /^analys(ing|ed|e|es)$/.exec(k);
  if (ma) return `analyz${ma[1]}`;
  return k;
}

function tokenize(s: string): Token[] {
  const out: Token[] = [];
  for (const m of s.matchAll(TOKEN)) {
    let raw = m[0];
    // A sentence-final "Excel." is not ".": only a leading dot is kept (".NET").
    raw = raw.replace(/\.$/, '');
    out.push({ k: normTok(raw.toLowerCase().replace(/’/g, "'")), raw, start: m.index!, end: m.index! + raw.length });
  }
  return out;
}

interface Entry {
  id: string;
  t: ReqType;
  toks: string[];
  /** Exact forms when the alias is case-sensitive ("Excel", "POS"). */
  cs?: string[];
  block?: string[];
  proof?: true;
  /** A short term: the words that must, and must not, share its line. */
  short?: { need?: RegExp; not?: RegExp };
}

const anyWord = (words?: string[]) =>
  words?.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'iu') : undefined;

let INDEX: Map<string, Entry[]> | null = null;
onConceptsChange(() => {
  INDEX = null;
});

function index(): Map<string, Entry[]> {
  if (INDEX) return INDEX;
  INDEX = new Map();
  const seenEntries = new Set<string>();
  const pushEntry = (e: Entry) => {
    const key = `${e.id}\0${e.toks.join('\0')}`;
    if (seenEntries.has(key)) return;
    seenEntries.add(key);
    const list = INDEX!.get(e.toks[0]) || [];
    list.push(e);
    INDEX!.set(e.toks[0], list);
  };
  for (const c of allConcepts()) {
    const all: Array<[string, boolean]> = [...(c.aliases || []).map((a): [string, boolean] => [a, false]), ...(c.proof || []).map((a): [string, boolean] => [a, true])];
    for (const [alias, proof] of all) {
      const toks = tokenize(alias).map((t) => t.k);
      if (!toks.length) continue;
      const cs = toks.length === 1 ? (c.cs || []).filter((f) => f.toLowerCase() === toks[0]) : [];
      const base: Entry = { id: c.id, t: c.t, toks, ...(cs.length ? { cs } : {}), ...(c.block?.length ? { block: c.block } : {}), ...(proof ? { proof } : {}) };
      pushEntry(base);
      if (toks.length >= 2) {
        const last = toks[toks.length - 1];
        if (/^[a-z]{4,}$/.test(last) && !/(?:s|ing|ed|er|framework)$/.test(last)) {
          const plural = last.endsWith('y') && !/[aeiou]y$/.test(last) ? `${last.slice(0, -1)}ies` : `${last}s`;
          pushEntry({ id: c.id, t: c.t, toks: [...toks.slice(0, -1), plural], ...(c.block?.length ? { block: c.block } : {}), ...(proof ? { proof } : {}) });
        }
      }
    }
  }
  for (const c of allConcepts()) {
    for (const s of c.short || []) {
      const toks = tokenize(s.f);
      const [need, not] = [anyWord(s.need), anyWord(s.not)];
      pushEntry({ id: c.id, t: c.t, toks: toks.map((t) => t.k), cs: [s.f], ...(s.p ? { proof: true as const } : {}), short: { ...(need ? { need } : {}), ...(not ? { not } : {}) } });
    }
  }
  for (const list of INDEX.values()) list.sort((a, b) => b.toks.length - a.toks.length);
  return INDEX;
}

/**
 * Words that mean something else in their sentence: "Chinese cuisine" is food, not a language; "tailoring support
 * to each child" is no sewing; working in a cold room is not repairing one. `b` reads what comes before, `a` what follows.
 */
const OTHER_SENSE: Record<string, { word: RegExp; b?: RegExp; a?: RegExp }> = {
  'skill:garment-sewing-and-tailoring': { word: /^tailoring$/i, a: /^\s+(?!(?:and|or|skills?|experience|work|shops?|house|trade|industry|services?|business|background|alterations?|techniques?|machines?|department)\b)[a-z]/i },
  'skill:commercial-refrigeration': { word: /^cold room$/i, b: /\b(?:work\w*|comfortable|in|inside|into|enter\w*|from|to|at)\s+(?:in\s+)?(?:an?\s+|the\s+|our\s+)?$/i, a: /^\s*(?:\(|environments?|conditions?|temperatures?|storage|inventory|safety|area|setting|allowance|packer|or\b|and\b)/i },
  'skill:recruitment': { word: /^recruitment$/i, a: /^\s+(?:cent(?:er|re)s?|agenc\w*|express|fairs?|drives?|day|exercise|purposes?)\b/i },
  'skill:security-patrol': { word: /^access control$/i, b: /\b(?:data|cloud|network|identity|cyber\w*|information|database|system|software|api)\b/i, a: /^\s*(?:polic\w*|and security best|models?|lists?|matri\w*)/i },
  // "Follow standard operating procedures", "in compliance with accounting policies": rules to keep, not a skill to have.
  'skill:sop-development': { word: /^standard operating/i, b: /\b(?:adher\w*|follow\w*|compl(?:y|ies|ying|iance)|accordance|according|abide|mematuhi|mengikut|patuh)\b[^.;]{0,60}$/i, a: /^s?\b(?!\s*(?:writing|development|drafting))/i },
  'skill:accounting': { word: /./, b: /\b(?:in accordance|in compliance|complying|comply|following) with[^.;]{0,50}$/i },
  'skill:quality-assurance': { word: /./, b: /\bcomply with\s*$/i },
  'skill:auditing': { word: /./, b: /\b(?:follow|comply with)\b[^.;]{0,30}$/i },
  'skill:beauty-treatment': { word: /^facials?$/i, a: /^\s+(?:features?|recognition|expressions?|images?|id)\b/i },
  'skill:power-distribution': { word: /^mcc$/i, b: /\b(?:gcc|cloud|azure|aws)\b.{0,30}$/i },
  'skill:google-cloud-platform': { word: /^gcp$/i, b: /(?:临床|药物|clinical|ich).{0,40}$/i },
  'skill:diagnostic-radiography-ct-mri-pacs': { word: /./, b: /\b(?:security|screening|baggage|cargo)\b.{0,60}$/i, a: /^\s*(?:machines?|scanners?|screening)\b.{0,40}\b(?:baggage|cargo|security)\b/i },
  'skill:interior-fitout': { word: /./, b: /\bor\s*$/i },
  'skill:spc-quality': { word: /^spc$/i, b: /pharmac/i },
  'skill:public-relations': { word: /^pr$/i, b: /\b(?:singaporeans?|citizens?|sg|sc)\s*(?:[/&,]|and|or)?\s*$/i, a: /^s?\s*(?:only|status|holders?)\b/i },
  'skill:welding-procedure-wps-pqr': { word: /^wps$/i, b: /\b(?:excel|word|office)\b.{0,15}$/i, a: /^\s*(?:office|spreadsheets?|excel)\b/i },
  'skill:agile': { word: /^agile$/i, a: /^\s*(?:thinkers?|mindset|and (?:adaptable|flexible)|personality|learners?)\b/i },
  'permit:my-sho': { word: /^jkkp$/i, b: /\bboiler\w*\b.{0,60}$/i },
  'skill:google-forms': { word: /./, b: /\bapply\b.{0,80}$/i },
  'skill:nursing': { word: /^护理$/, b: /(?:脸部|面部|皮肤|肌肤|美容|头发|身体|美甲)\s*$/ },
  'skill:unity': { word: /^unity$/i, a: /^\s+catalog/i },
  'skill:picking-packing': { word: /^packing$/i, a: /^\s+house/i },
  'skill:microsoft-teams': { word: /teams$/i, b: /\b(?:interview|session|briefing)\b.{0,60}$/i },
  'skill:due-diligence': { word: /./, b: /\b(?:vetting|online|background)\b.{0,40}$/i, a: /^\s+(?:search\w*|checks?)\b/i },
  'skill:campaign-management': { word: /^marketing campaigns$/i, a: /^\s+to life\b/i },
  'skill:housekeeping': { word: /^linens?$/i, b: /\b(?:chinaware|flatware|glassware|tableware|cutlery|crockery|table|napkins?)\b.{0,30}$/i },
};
/** "Italian or general cuisine", "Chinese, Indian and Western dishes": a kitchen, not a language. */
const FOOD_AFTER = /^(?:\s*(?:,|and|or|&|\/)\s*[\w-]+){0,4}\s+(?:cuisines?|foods?|dish(?:es)?|cook(?:ing|s)?|chefs?|kitchens?|restaurants?|culinary|medicines?|new year|teas?|pastr\w*|noodles?|herb\w*|banquets?|wok|roast\w*|bbq)\b/i;
/** "Coordinate with Purchasing, Production and Logistics departments": who they work with, not what they can do. */
const DEPARTMENTS = /\b(?:with|between|across|to|assist(?:ing)?|support(?:ing)?)\s+((?:(?:the|our|other|internal|relevant|various|different|cross-functional)\s+)*(?:[\w&/-]+(?:\s+[\w&/-]+){0,2}\s*(?:,\s*(?:and\s+)?|\band\s+|&\s*))+[\w&/-]+(?:\s+[\w&/-]+){0,2}|(?:the|our)\s+[\w&/-]+(?:\s+[\w&/-]+){0,2})\s+(?:departments?|teams?|divisions?|colleagues|personnel)\b/gi;
function departmentSpans(s: string): Span[] {
  if (!/\b(?:departments?|teams?|divisions?|colleagues|personnel)\b/i.test(s)) return [];
  return [...s.matchAll(DEPARTMENTS)].map((m) => [m.index + m[0].indexOf(m[1]), m.index + m[0].indexOf(m[1]) + m[1].length] as Span);
}
/** "Work closely with the Safety & Health Officer", "help the chargeman": the paper is that person's, unless the line talks of papers. */
const HOLDER_BEFORE = /\b(?:assist(?:s|ing)?|help(?:s|ing)?|support(?:s|ing)?|report(?:s|ing)?(?: directly)? to|liais\w+|coordinat\w+|work(?:s|ing)?(?: closely)? with|accompany(?:ing)?|(?:in the )?absence of|under(?: the)?(?: supervision| guidance| instructions?)(?: of)?|membantu|bantu|bersama|di bawah)\b[^.;•\n]{0,45}$/i;
const OF_PAPERS = /\b(?:cert\w*|licen[cs]e\w*|sijil|lesen|lessen|competen\w*|kekompetenan|registered|registration|berdaftar|card|kad|act as|as an?)\b/i;
const otherSense = (id: string, s: string, start: number, end: number): boolean => {
  if (POST_PAPERS.has(id) && !OF_PAPERS.test(s) && HOLDER_BEFORE.test(s.slice(0, start))) return true;
  if (id.startsWith('language:') && FOOD_AFTER.test(s.slice(end))) return true;
  const o = OTHER_SENSE[id];
  return Boolean(o && o.word.test(s.slice(start, end)) && (o.b?.test(s.slice(0, start)) || o.a?.test(s.slice(end))));
};

export interface Hit {
  id: string;
  t: ReqType;
  start: number;
  end: number;
}

const OFFICE_CTX = /\b(?:ms\s+office|microsoft\s+office|office\s+suite|microsoft\s+365|office\s*365|power\s?point|ms\s+excel|ms\s+word|word\s*,\s*excel|excel\s*,\s*word|access\s*,\s*word|word\s*,\s*excel\s*,\s*outlook)\b/i;
const OFFICE_IDS = new Set(['skill:microsoft-excel', 'skill:microsoft-word', 'skill:microsoft-powerpoint']);
const DB_CTX = /\b(?:sql|database|databases|rdbms|dbms|postgresql|postgres|mysql|mssql|sql\s+server|mongodb|mariadb|pl\/sql|nosql)\b/i;
const LEVEL_LETTER_BEFORE = /\b(?:level|class|kelas|grade|gred|vitamin|hepatitis|tier|cat(?:egory)?|part|section|group|team|crew|zone|bay|line|block|dock|aisle|rack|unit|gate|hall|building|wing|plant|site|lot|store|warehouse|depot|option|type|module|stage|phase|shift)\s+(?:[A-Z]\s*(?:,|or|and|\/)\s*)*$/i;

/**
 * Longest alias match at each position; matches never overlap. `proof` reads the names that only show what
 * the work is instead (`Concept.proof`), so they can never take a word away from an ask.
 */
/** "http://www.contoh.my" names no skill; blanks keep every place in the line where it was. */
const WEB_ADDRESS = /\b(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+/gi;

export function dictionaryHits(line: string, shouting = false, names?: Set<string>, proof = false, shorts?: ReadonlyMap<string, string>): Hit[] {
  const s = line.replace(WEB_ADDRESS, (m) => ' '.repeat(m.length));
  const toks = tokenize(s);
  const idx = index();
  const lower = s.toLowerCase();
  const officeCtx = OFFICE_CTX.test(s);
  const hits: Hit[] = [];
  for (let i = 0; i < toks.length; ) {
    let best: Entry | null = null;
    for (const e of idx.get(toks[i].k) || []) {
      if (Boolean(e.proof) !== proof || i + e.toks.length > toks.length) continue;
      if (!e.toks.every((t, j) => toks[i + j].k === t)) continue;
      // Adjacent tokens only: "pick & pack" yes, "pick ... pack" no (CJK has no spaces).
      if (e.toks.some((_, j) => j > 0 && toks[i + j].start - toks[i + j - 1].end > 3)) continue;
      if (!e.short && e.cs && !e.cs.includes(toks[i].raw) && !(shouting && toks[i].raw === toks[i].raw.toUpperCase()) && !(officeCtx && OFFICE_IDS.has(e.id) && !(e.id === 'skill:microsoft-excel' && /^\s+(?:in|at)\b/i.test(s.slice(toks[i].end, toks[i].end + 10))))) continue;
      if (e.short) {
        const end = toks[i + e.toks.length - 1].end;
        const written = s.slice(toks[i].start, end);
        if (written !== e.cs![0] && written !== `${e.cs![0]}s`) continue;
        const rest = `${s.slice(0, toks[i].start)} ${s.slice(end)}`;
        if ((e.short.need && !e.short.need.test(rest)) || e.short.not?.test(rest) || otherSense(e.id, s, toks[i].start, end)) continue;
        const settled = shorts?.size ? settleShort(e.id, shorts.get(e.cs![0])) : e.id;
        if (!settled) continue;
        best = settled === e.id ? e : { ...e, id: settled, t: getConcept(settled)!.t };
        break;
      }
      if (e.block?.some((b) => lower.includes(b))) continue;
      if (otherSense(e.id, s, toks[i].start, toks[i + e.toks.length - 1].end)) continue;
      // Bare "MCP" means Model Context Protocol only in AI/LLM/agent contexts, not electrical/machinery certs.
      if (e.id === 'skill:model-context-protocol' && e.toks.length === 1 && !/\b(llm|ai|agent\w*|anthropic|claude|openai|cursor|prompt|tool[- ]?call|rag|vector|embedding|langchain|copilot|model context)\b/i.test(s)) continue;
      // A one-letter name glued to another word or following a level/grade word ("Level B or C") is not a language/skill.
      if (e.toks.length === 1 && toks[i].raw.length === 1 && /^[A-Za-z]$/.test(toks[i].raw) && (/[&/°\d-]/.test(s[toks[i].start - 1] || '') || /[&/-]/.test(s[toks[i].end] || '') || LEVEL_LETTER_BEFORE.test(s.slice(Math.max(0, toks[i].start - 35), toks[i].start)) || /^\s+(?:class|grade|level|grey)\b/i.test(s.slice(toks[i].end, toks[i].end + 8)))) continue;
      // A company's own name ("Acme Express Pte Ltd", "GMP Technologies") is not a skill.
      if (names?.size && toks.slice(i, i + e.toks.length).every((t) => names.has(t.raw))) continue;
      best = e;
      break;
    }
    if (best) {
      hits.push({ id: best.id, t: best.t, start: toks[i].start, end: toks[i + best.toks.length - 1].end });
      i += best.toks.length;
    } else i++;
  }
  if (proof) return hits;
  if (officeCtx && !hits.some((h) => h.id === 'skill:microsoft-teams')) {
    const tm = /\bTeams\b/.exec(s);
    if (tm && !hits.some((h) => tm.index < h.end && tm.index + tm[0].length > h.start)) {
      hits.push({ id: 'skill:microsoft-teams', t: 'skill', start: tm.index, end: tm.index + tm[0].length });
    }
  }
  if (officeCtx && !hits.some((h) => h.id === 'skill:microsoft-access')) {
    const am = /(?:\b(?:Word|Excel|PowerPoint|Outlook)\b[^.;]{0,20}\bAccess\b|\bAccess\b[^.;]{0,20}\b(?:Word|Excel|PowerPoint|Outlook)\b)/.exec(s);
    if (am) {
      const idxA = s.indexOf('Access', am.index);
      if (idxA >= 0 && !hits.some((h) => idxA < h.end && idxA + 6 > h.start)) {
        hits.push({ id: 'skill:microsoft-access', t: 'skill', start: idxA, end: idxA + 6 });
      }
    }
  }
  if (DB_CTX.test(s) && !hits.some((h) => h.id === 'skill:oracle-database')) {
    const om = /\bOracle\b(?!\s+(?:ERP|Cloud|Fusion|NetSuite|Financials|HCM|EBS|E-Business|Apps?)\b)/.exec(s);
    if (om && !hits.some((h) => om.index < h.end && om.index + om[0].length > h.start)) {
      hits.push({ id: 'skill:oracle-database', t: 'skill', start: om.index, end: om.index + om[0].length });
    }
  }
  const biZh = /中英文|中巫文/.exec(s);
  if (biZh) {
    if (!hits.some((h) => h.id === 'language:mandarin')) {
      hits.push({ id: 'language:mandarin', t: 'language', start: biZh.index, end: biZh.index + 1 });
    }
    if (biZh[0] === '中巫文' && !hits.some((h) => h.id === 'language:malay')) {
      hits.push({ id: 'language:malay', t: 'language', start: biZh.index + 1, end: biZh.index + 3 });
    }
  }
  return hits;
}

const PREFERRED = /\b(?:highly valued|(?:is|are|will be) valued|(?:would be |is )?beneficial|an asset|advantage(?:ous)?|added advantage|an advantage|preferred|preferably|preferable|a plus|is a plus|plus point|bonus|nice[\s-]to[\s-]have|good[\s-]to[\s-]have|desirable|desired|ideally|would be great|not mandatory|optional|diutamakan|kelebihan|digalakkan|lebih baik|encouraged to apply|preference (?:will be given|for|to))\b|\badvantag\w*…|优先|加分|者佳|优势|加分项|为佳/i;
const NEGATED = /\b(?:no|not|non|tidak|tak|tanpa|without|never)\b[^.;]{0,40}?\b(?:required|needed|necessary|needed|a must|perlu|diperlukan|wajib|mandatory)\b|\b(?:no need (?:for|to have)|don(?:'|’)?t need|do not need|not required|not necessary|no (?:prior )?(?:experience|licen[cs]e|qualifications?) (?:required|needed|necessary))\b|无需|不需要|不需|不必|不限/i;
const CANDIDATE = /\b(?:must|required|requirement|candidates?|applicants?|you (?:have|must|should|will need|need)|need(?:s|ed)? to|should (?:have|be|possess)|ability to|able to|minimum|at least|posses+|hold(?:s|ing)? a|mandatory|compulsory|essential|familiar|knowledge of|experience (?:in|with)|proficien\w*|fluen\w*|wajib|mesti|perlu|harus|boleh|mampu|mempunyai|memiliki|calon|必须|需要|需|要求|能够|会)\b/i;
const COMPANY_OR_BENEFIT = /\b(?:we are|we're|we have|our (?:company|team|client|mission|products?|people|culture|office|values?)|we offer|we provide|you will (?:get|enjoy|receive|be rewarded)|benefits?|allowances?|epf|socso|kwsp|perkeso|eis|cpf|medical (?:benefits?|card|coverage|insurance|leave)|annual leave|bonus(?:es)?|commissions?|incentives?|salary|gaji|elaun|insurance coverage|free (?:meals?|parking|lunch)|(?:accommodation|hostel|transport(?:ation)?|meals?|uniforms?) (?:is |are |will be )?provided|provided by (?:the )?company|disediakan|equal opportunit|apply now|send (?:your )?(?:resume|cv)|whatsapp|call us|contact us|(?:sdn\.?\s*bhd|pte\.?\s*ltd|berhad|ltd|inc|plc|group|company|firm|agency|organi[sz]ation)\.?\s+(?:is|was|has|offers?|provides?|specialises|specializes|operates|serves|was founded|has been)|(?:founded|established|headquartered) in|leading (?:provider|company|supplier|manufacturer)|(?:one of the|is a) (?:leading|largest|fastest)|(?:is|are) an? (?:national|established|global|regional|reputable|well-established|award-winning|non-profit)|^an? (?:established|leading|reputable|well-established) \w+ (?:company|firm|group|organi[sz]ation)|your journey begins)\b|福利|包吃|包住|提供住宿/i;
const SKILL_TYPES: ReadonlySet<ReqType> = new Set(['skill', 'tool']);
const LANGUAGE_CUE = /\b(?:speak(?:s|ing|ers?)?|spoken|written|write|writing|read(?:ing)?|fluen(?:t|cy)|proficien(?:t|cy)|command of|bilingual|trilingual|multilingual|languages?|communicat\w*|converse|conversant|native|bertutur|bercakap|berkomunikasi|fasih|penguasaan|bahasa)\b|语言|流利|会说|能说|沟通|口语|书写|通晓|双语|三语|中英文|中巫文/i;

/** Licence classes: read by pattern because a bare "D" or "3" means nothing. */
const MY_CLASS = String.raw`(?:B2|B|DA|D|E1|E2|E|GDL|PSV)`;
const SG_CLASS = String.raw`(?:2B|2A|2|3CA|3C|3A|3|4A|4|5)`;
// "B2, D, dan GDL": a comma may be followed by the joining word.
const JOIN = String.raw`\s*(?:(?:\/|,|&|\+)\s*(?:(?:and|or|atau|dan)\b)?|\band\b|\bor\b|\batau\b|\bdan\b|或)\s*`;
const LIC_WORD = String.raw`(?:driving\s+|driver(?:'|’)?s?\s+|memandu\s+|vocational\s+)?(?:licen[cs]e?s?|lesen)`;
const Q_OPT = String.raw`['"‘’“”]?`;
const MY_LIC_RE = new RegExp(
  String.raw`(?:\b(?:lesen|licen[cs]e?s?)\s*(?:memandu\s*)?(?:kelas\s*|class\s*)?:?\s*${Q_OPT}(${MY_CLASS}(?:${JOIN}${MY_CLASS})*)${Q_OPT}(?:\b|(?=['"‘’“”.,;\s)])))|(?:\b${Q_OPT}(${MY_CLASS}(?:${JOIN}${MY_CLASS})*)${Q_OPT}\s*(?:class\s*|kelas\s*)?${LIC_WORD}\b)|(?:\b(?:class|kelas)\s+${Q_OPT}(${MY_CLASS}(?:${JOIN}${MY_CLASS})*)${Q_OPT}\b)|(?:\b(?:lesen|licen[cs]e?s?)\b[^.;\n]{0,35}?\(\s*(${MY_CLASS}(?:${JOIN}${MY_CLASS})*)\s*\))|(?:\b(?:kereta|motosikal)\s*\(\s*(${MY_CLASS}(?:${JOIN}${MY_CLASS})*)\s*\))`,
  'gi'
);
const SG_LIC_RE = new RegExp(
  String.raw`(?:\b(?:class|cl\.?|cat(?:egory)?)\s*(${SG_CLASS}(?:${JOIN}(?:class\s*)?${SG_CLASS})*)\b(?=[^.;\n]{0,40}\b(?:licen[cs]e|driv|vocational|vehicle|lorr|truck|van|car|bus|motor)|[^.;\n]{0,15}(?:驾照|执照|驾驶)|\s*$|\s*[,.;)）]))|(?:(?:第\s*)?(${SG_CLASS})\s*[类号]\s*(?:驾驶)?执照)`,
  'gi'
);

export function licenceHits(s: string, cc: string): Array<{ ids: string[]; or: boolean; start: number; end: number }> {
  const out: Array<{ ids: string[]; or: boolean; start: number; end: number }> = [];
  const tryMy = cc !== 'SG';
  const trySg = cc !== 'MY';
  if (tryMy) {
    for (const m of s.matchAll(MY_LIC_RE)) {
      const list = m[1] || m[2] || m[3] || m[4] || m[5];
      const classes = list.split(new RegExp(JOIN, 'i')).map((x) => x.trim()).filter(Boolean);
      // The classes must be written in capitals ("a d licence" is not licence D).
      if (classes.some((c) => c !== c.toUpperCase())) continue;
      const ids = classes.map((c) => (c === 'GDL' ? 'licence:my-gdl' : c === 'PSV' ? 'licence:my-psv' : `licence:my-${c.toLowerCase()}`)).filter((id) => getConcept(id));
      if (ids.length) out.push({ ids, or: /\/|\bor\b|\batau\b|或/i.test(list), start: m.index!, end: m.index! + m[0].length });
    }
  }
  if (trySg) {
    for (const m of s.matchAll(SG_LIC_RE)) {
      const list = m[1] || m[2];
      const classes = list.split(new RegExp(JOIN, 'i')).map((x) => x.replace(/class\s*/i, '').trim().toUpperCase()).filter(Boolean);
      const ids = classes.map((c) => `licence:sg-${c.toLowerCase()}`).filter((id) => getConcept(id));
      if (ids.length) out.push({ ids, or: /\/|\bor\b|或/i.test(list), start: m.index!, end: m.index! + m[0].length });
    }
  }
  return out;
}

const PROFILE_CONCEPT_TYPES: ReadonlySet<ReqType> = new Set(['licence', 'permit_cert', 'skill', 'tool']);
const PROFILE_CONCEPT_CACHE = new Map<string, string[]>();
const PROFILE_CONCEPT_CACHE_MAX = 200;

/**
 * Extracts verified concept IDs from a user's redacted resume text / work history using the
 * same case-sensitive (`cs`), context-block (`block`), negation, and MY/SG licence rules as
 * requirement extraction. Used by `buildReqProfile()` instead of raw substring checks.
 */
export function extractProfileConcepts(text: string, cc = ''): Set<string> {
  const src = String(text || '').slice(0, 20_000);
  if (!src.trim()) return new Set();
  const cacheKey = createHash('sha256').update(cc).update('\0').update(src).digest('hex');
  const cached = PROFILE_CONCEPT_CACHE.get(cacheKey);
  if (cached) return new Set(cached);

  const out = new Set<string>();
  for (const rawLine of src.split(/\r?\n|\r|[.;•]+/)) {
    const s = rawLine.trim();
    if (s.length < 2) continue;
    const shouting = (s.match(/[A-Z]/g) || []).length > 0.7 * (s.match(/[A-Za-z]/g) || []).length;
    for (const lh of licenceHits(s, cc)) {
      if (negatedAt(s, lh.start)) continue;
      for (const id of lh.ids) out.add(id);
    }
    for (const h of [...dictionaryHits(s, shouting), ...dictionaryHits(s, shouting, undefined, true)]) {
      if (!PROFILE_CONCEPT_TYPES.has(h.t)) continue;
      if (getConcept(h.id)?.soft) continue;
      if (negatedAt(s, h.start)) continue;
      out.add(h.id);
    }
  }
  if (PROFILE_CONCEPT_CACHE.size >= PROFILE_CONCEPT_CACHE_MAX) PROFILE_CONCEPT_CACHE.clear();
  PROFILE_CONCEPT_CACHE.set(cacheKey, [...out]);
  return out;
}

/**
 * Splits a sentence's hits into OR-groups. A run of hits of one kind joined only by
 * commas and "or" ("PMP, PRINCE2, or equivalent", "English or Mandarin") is one group: any member
 * meets it. "and"/"&"/"dan" means all of them. A slash means "or" for licences, languages and
 * permits ("Class 3/3A") but "and" for skills ("Excel/PowerPoint" asks for both). Returns
 * single-item runs for everything else.
 */
const KIND: Record<ReqType, string> = { skill: 's', tool: 's', permit_cert: 's', licence: 'l', language: 'g', condition: 'c', education: 'e', experience: 'x' };
function alternativeRuns(s: string, hits: Hit[]): Hit[][] {
  const runs: Hit[][] = [];
  let run: Hit[] = [];
  let orish = false;
  let andish = false;
  const close = (next: number) => {
    const tail = s.slice(run[run.length - 1]?.end ?? next, (run[run.length - 1]?.end ?? next) + 30);
    if (run.length > 1 && /^\s*,?\s*(?:or|atau)\s+(?:equivalent|similar|other|related|any)/i.test(tail)) orish = true;
    if (run.length > 1 && orish && !andish) runs.push(run);
    else runs.push(...run.map((h) => [h]));
    run = [];
    orish = andish = false;
  };
  for (const h of hits) {
    const prev = run[run.length - 1];
    if (prev && KIND[prev.t] === KIND[h.t]) {
      const sep = s.slice(prev.end, h.start);
      const slashOr = KIND[h.t] !== 's' || h.t === 'permit_cert';
      if (/^\s*(?:,|、|，)?\s*(?:or|atau|或)\s*$/i.test(sep) || (slashOr && /^\s*\/\s*$/.test(sep))) {
        orish = true;
        run.push(h);
        continue;
      }
      if (/^\s*(?:,|、|，)\s*$/.test(sep)) {
        run.push(h);
        continue;
      }
      if (/^\s*(?:,\s*)?(?:and|&|dan|和|及|\/|\+)\s*$/i.test(sep)) {
        andish = true;
        run.push(h);
        continue;
      }
    }
    if (run.length) close(h.start);
    run = [h];
  }
  if (run.length) close(s.length);
  return runs;
}

/** Up to ~200 chars of `s` around [start, end), cut at word boundaries; a substring of `s`. */
function quoteAround(s: string, start: number, end: number, max = 200): string {
  if (s.length <= max) return s.trim();
  const pad = Math.max(0, Math.floor((max - (end - start)) / 2));
  let a = Math.max(0, start - pad);
  let b = Math.min(s.length, end + pad);
  if (a > 0) a = s.indexOf(' ', a) + 1 || a;
  if (b < s.length) b = s.lastIndexOf(' ', b) > end ? s.lastIndexOf(' ', b) : b;
  return s.slice(a, b).trim();
}

export const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The hard rule: a quote must be found in the ad, whitespace aside. */
export function quoteInAd(quote: string, ad: string): boolean {
  const q = collapse(quote).replace(/^\.{3}|\.{3}$/g, '').trim();
  return q.length >= 2 && collapse(ad).includes(q);
}

const MALAY_WORDS = /\b(?:dan|untuk|dengan|kerja|pekerja|gaji|syarat|diperlukan|mampu|boleh|yang|tidak|dalam|calon|mempunyai|sekurang-kurangnya|pengalaman|bekerja)\b/gi;

function adLanguage(text: string): JobReqs['l'] {
  const zh = (text.match(/[㐀-鿿]/g) || []).length;
  const letters = (text.match(/[A-Za-z]/g) || []).length;
  const ms = (text.match(MALAY_WORDS) || []).length;
  const words = Math.max(1, (text.match(/[A-Za-z]+/g) || []).length);
  if (zh > 20 && zh * 3 > letters) return 'zh';
  if (zh > 20) return 'mixed';
  if (ms / words > 0.08) return ms / words > 0.15 ? 'ms' : 'mixed';
  return 'en';
}

export interface ReadableSentence extends Sentence {
  strength: Strength;
}

/**
 * The sentences requirements may come from, with their strength. The span model
 * and the LLM tail read exactly these, so no stage can take an item from a benefit
 * line or an "About us" block that the rules would skip.
 */
export function requirementSentences(text: string): ReadableSentence[] {
  const sentences = segment(text);
  return readable(sentences, hasHeadings(sentences));
}

/**
 * A job board's skill-tag dump ("Accepting Feedback, Accounting Policies, Active Listening, Artificial
 * Intelligence (AI) Platform, Auditing, …"): ten or more short Title Case items and no ask. It lists
 * the board's taxonomy, not what the ad requires.
 */
function tagDump(s: string): boolean {
  const parts = s.split(/\s*,\s*/);
  if (parts.length < 10) return false;
  const tags = parts.filter((p) => p.split(/\s+/).length <= 5 && /^[A-Z(]/.test(p.trim()));
  return tags.length >= 0.8 * parts.length && !CANDIDATE.test(s);
}

function readable(sentences: Sentence[], structured: boolean): ReadableSentence[] {
  const out: ReadableSentence[] = [];
  for (const sen of sentences) {
    if (sen.kind === 'skip') continue;
    const s = sen.text;
    if (NEGATED.test(s)) continue;
    if (tagDump(s)) continue;
    // "🤖 Mechatronics", "🩺 FIRST AID / MEDICAL TRAINING": an emoji-led field or perk list, not an ask.
    if (/^\p{Extended_Pictographic}/u.test(s) && s.split(/\s+/).length <= 6 && !CANDIDATE.test(s) && !ASKS.test(s)) continue;
    // Company blurbs and benefits say "we offer transport" or "medical card"; never requirements.
    if (sen.kind !== 'req' && sen.kind !== 'pref' && COMPANY_OR_BENEFIT.test(s)) continue;
    // A structured ad's intro (before the first heading) only counts when it asks something.
    // "Bachelor's Degree or equivalent", "Strong knowledge of SQL" under a heading the rules missed still ask.
    if (
      sen.kind === 'none' &&
      structured &&
      !CANDIDATE.test(s) &&
      !ASKS.test(s) &&
      !licenceHits(s, '').length &&
      !EDU_STRONG.some(([, re]) => new RegExp(re.source, re.flags.replace('g', '')).test(s))
    ) {
      if (
        SHIFT_PATTERN.test(s) ||
        DUAL_SHIFT_RE.test(s) ||
        TRAVEL_REQ_RE.test(s) ||
        WEEKEND_NONE_RE.test(s) ||
        hasSignificantWeight(s) ||
        STANDING_RE.test(s) ||
        OUTDOOR_RE.test(s) ||
        OT_LONG_HOURS_RE.test(s) ||
        EXTRA_COND.some(([, re]) => re.test(s))
      ) {
        out.push({ ...sen, kind: 'cond', strength: strengthOf(sen) });
      }
      continue;
    }
    out.push({ ...sen, strength: strengthOf(sen) });
  }
  return out;
}

/** Words that ask something of the candidate beyond CANDIDATE: "Strong hands-on capability in", "Comfortable with", "skilled in". */
const ASKS = /\b(?:(?:strong|good|solid|excellent|sound|basic|working|hands-on|proven|deep|in-depth|thorough|significant|extensive|demonstrated|prior|previous|relevant|some)\s+(?:[\w-]+\s+)?(?:knowledge|understanding|experience|expertise|capabilit(?:y|ies)|skills?|command|grasp|background|track record|exposure|familiarity|proficiency)|comfortable (?:with|using|working)|skilled|expertise|experienced|competen(?:t|ce|cy)|conversant|well[\s-]versed|understanding of|exposure to|background in|track record|proficiency|literate|certified|qualified|knowledgeable|years? of|key skills|mahir|berpengalaman|pengetahuan|kemahiran)\b|具备|熟悉|掌握|熟练|精通|懂/i;
/** Between a category and its examples: " tools such as ", " software (", " systems, e.g. ". */
const EXAMPLES = /^\s*(?:[\w-]+\s+){0,2}?(?:tools?|software|systems?|platforms?|technolog(?:y|ies)|frameworks?|applications?|programs?|suites?|solutions?|methodolog(?:y|ies)|languages?)?\s*,?\s*(?:\(\s*(?:e\.?g\.?|i\.?e\.?|such as|like|including|especially|particularly)|(?:such as|e\.?g\.?|eg|i\.e\.|like|including|especially|particularly|namely))(?:\s+(?:use\s+of|in|with|on))?[\s:,.]*$/i;

/**
 * Lines whose skills are not asked for: physical ability ("Physically fit to handle loading"),
 * interest ("Passionate in wealth management", "berminat di CNC"), and a job-title field ("职位: 木工CAD绘图员").
 */
const STRIP_BEFORE_EXAMPLES = new Set(['skill:accounting', 'tool:accounting-software', 'skill:version-control', 'skill:computer-aided-design', 'skill:relational-databases']);

const PHYSICAL_NOT_SKILL = /\bphysical(?:ly)?\s+(?:fit|able|capable|strong|stamina|ability|demands?|requirements?)\b|\bstamina\b/i;
const NOT_A_SKILL_ASK = /\bphysical(?:ly)?\s+(?:fit|able|capable|strong|stamina|ability|demands?|requirements?)\b|\bstamina\b|\b(?:passion(?:ate)?|interest(?:ed)?|keen|berminat|minat)\s+(?:in|for|about|on|to|di|dalam)\b|^\s*(?:job title|position|jawatan|职位|岗位)\s*[:：]/i;

export const notAnAsk = (s: string) => NOT_A_SKILL_ASK.test(s);

/** Clause-scoped only for interest phrases so "Physically fit to handle loading" stays fully blocked for skills. */
export function notAnAskAt(s: string, start: number): boolean {
  if (!NOT_A_SKILL_ASK.test(s)) return false;
  if (PHYSICAL_NOT_SKILL.test(s) || /^\s*(?:job title|position|jawatan|职位|岗位)\s*[:：]/i.test(s)) return true;
  let lo = 0;
  let hi = s.length;
  for (const m of s.matchAll(/[,;]|\band\b/gi)) {
    const mEnd = m.index! + m[0].length;
    if (mEnd <= start) lo = mEnd;
    else if (m.index! >= start) {
      hi = m.index!;
      break;
    }
  }
  const clause = s.slice(lo, hi);
  if (NOT_A_SKILL_ASK.test(clause)) return true;
  return !(CANDIDATE.test(clause) || ASKS.test(clause) || /\b(?:comfortable\s+with|need(?:s|ed)?\s+[a-z])/i.test(clause));
}

/**
 * A skill named as an attitude, not a skill: "a customer-service mindset", "customer oriented",
 * "a passion for customer service", "a focus on customer service".
 */
export function softUse(s: string, start: number, end: number): boolean {
  return /^\s*-?\s*(?:mindset|attitude|oriented|orientation|culture|spirit|industry|industries|sector|sectors|firm|firms|cycles?)\b/i.test(s.slice(end)) || /\b(?:focus(?:ed)? on|passion for|passionate about|commitment to|committed to|dedication to|dedicated to|love for)\s+(?:the\s+|a\s+)?$/i.test(s.slice(0, start));
}

/** "Load goods when required", "as needed": a duty's own wording, not an ask of the candidate. */
const AS_NEEDED = /\b(?:as|when|where|if|whenever)\s+(?:and\s+when\s+)?(?:required|needed|necessary|applicable|requested|instructed|assigned)\b/gi;
/**
 * A sentence that tells the candidate what they get or who the company is ("You'll get hands-on
 * exposure to …", "We share a devotion to patient care", "At Kyndryl, …"): no skill in it is asked.
 */
const OFFER = /^(?:we\b|our\b|if you (?:enjoy|love|thrive)\b|[^.;]{0,80},\s+we (?:use|combine|offer|provide|build|help|operate|deliver)\b|at [A-Z]\w+,|this dedication|join\b|opportunity\b|your journey begins|tools provided|you(?:'|’)?ll (?:get|gain|have|receive|enjoy|join|learn|grow|be part)|you will (?:get|gain|have the|receive|enjoy|join|learn|grow|be part)|if you need|all official)|\b(?:opportunit(?:y|ies) to (?:work|join|gain|learn|grow|lead|develop|build|explore|be|deepen|expand|take)|this role offers|we(?:'|’)?(?:ll| will) (?:train|teach) you|get hands-on experience|gain (?:valuable )?exposure|tools provided|rewards? (?:&|and) benefits|while (?:expanding|growing|developing) your|(?:foundation|opportunity|chance|program(?:me)?)\s+to\s+(?:develop|build|learn)\s+(?:[\w-]+\s+){0,2}skills?|(?:our|the) client (?:is|specialises|specializes)|believes? that|is driven by|we are driven by|you have the opportunity|chance to (?:work|learn|gain)|gain (?:exposure|knowledge) (?:to|of))\b|公司业务涵盖|有兴趣学习/i;
const OFFER_EXEMPT = /\b(?:looking for|seeking (?:a|an|someone|candidates?|individuals?) (?:with|who)|must|required|requirement)\b/i;
export const isOffer = (s: string) => OFFER.test(s.replace(/^[\s\-–•*]+/, '')) && !OFFER_EXEMPT.test(s);
const SKILL_LIST_PREFIX = /^(?:programming|data|software|tools?|frameworks?|cloud|databases?|systems?|languages?|other)\s*[:：]\s*\S/i;
/** A duty line that asks nothing of the candidate ("Maintain records in SAP", not "Must know SAP"). */
export function isDutyOnly(sen: Pick<Sentence, 'kind' | 'text'>): boolean {
  // A line that opens with a task asks only when it says so outright ("Operate a forklift; must hold …").
  if (DUTY_VERB.test(sen.text)) return !OUTRIGHT.test(sen.text);
  if (sen.kind === 'none' && SKILL_LIST_PREFIX.test(sen.text) && dictionaryHits(sen.text, false).filter((h) => SKILL_TYPES.has(h.t)).length >= 2) return false;
  return (sen.kind === 'duty' || sen.kind === 'none') && !CANDIDATE.test(sen.text.replace(AS_NEEDED, '')) && !ASKS.test(sen.text);
}
/** The same for Malay and Chinese ads ("Membuat kerja kimpalan", "负责收银"). */
const DUTY_VERB_MS_ZH = /^[\s\-–•*\d.)]*(?:(?:untuk|dan)\s+)?(?:meng?\w{4,}|mem\w{4,}|men\w{4,}|melaku\w+|melayan\w*|bertanggungjawab|berkhidmat|jaga|buat|bantu|sedia\w*|susun|cuci|kemas|masak|hantar|angkat|pandu|urus\w*|pasang|baiki|ambil|periksa|kendali\w*|kawal)\b|^[\s\-–•*\d.)、]*(?:负责|协助|处理|管理|执行|操作|维护|安排|准备|检查|进行|制作|接待|提供|跟进|维修|安装|清洁|清理|包装|驾驶|送货|招呼|收银)/iu;
/** "• Cash handling", "2. Wiring of panels": a listed task without a verb we know. */
const LISTED = /^\s*(?:[-–•*▪●✔✅➢]|\(?\d{1,2}[.)])\s*/u;
/**
 * Task lines before an ad's first heading. Ads from job portals often have no heading of their own, only the
 * portal's "Job details" block at the end, so `readable` leaves all their tasks out.
 */
function looseDuties(sentences: Sentence[], structured: boolean): string[] {
  if (!structured) return [];
  return sentences
    .filter((x) => x.kind === 'none' && !COMPANY_OR_BENEFIT.test(x.text) && !isOffer(x.text) && !NEGATED.test(x.text) && !tagDump(x.text))
    .filter((x) => DUTY_VERB.test(x.text.replace(LISTED, '')) || DUTY_VERB_MS_ZH.test(x.text) || (x.bullet && x.text.split(/\s+/).length <= 14))
    .map((x) => x.text);
}
const OUTRIGHT = /\b(?:must|able to|ability to|proficien\w*|knowledge (?:of|in)|familiar(?:ity)? with|experience (?:in|with)|experienced in|skilled in|mampu|wajib|mesti)\b|必须|熟悉|掌握/i;
/** A line that opens with what the job does ("Maintain records in the ATS", "To perform housekeeping", "Ensuring service"), in any section. */
const DUTY_VERBS = 'maintain manage provide prepare perform ensure handle assist support coordinate conduct carry/out monitor oversee lead develop design build implement operate use utilise utilize apply employ leverage take deliver source attract process collect clean cook serve check inspect liaise report review respond plan organise organize execute attend track update record drive load unload pack pick arrange contribute participate administer install repair greet answer create draft generate analyse analyze evaluate identify resolve train guide supervise schedule negotiate promote sell achieve meet replenish receive store dispatch issue verify investigate collaborate partner advise assemble capture enforce assess wear collate undertake host facilitate compile'.split(' ');
/** "maintain" → maintain|maintains|maintained|maintaining; "ensure" → ensure|ensures|ensured|ensuring; "carry/out" → carry out, carries out … */
const verbForms = (v: string) => {
  const [w, tail] = v.split('/');
  const stem = w.endsWith('e') ? `${w.slice(0, -1)}(?:e|es|ed|ing)` : w.endsWith('y') && !/[aeiou]y$/.test(w) ? `${w.slice(0, -1)}(?:y|ies|ied|ying)` : `${w}(?:s|es|ed|ing)?`;
  return tail ? String.raw`${stem}\s+${tail}` : stem;
};
/** "The successful candidate will be involved in …", "You will work closely with …": what the job does, whatever section it sits in. "You will need / have / be able to …" still asks. */
const PERSON_WILL = String.raw`(?:(?:in addition|additionally|as an? [\w -]{3,40}),?\s+)?(?:the\s+|our\s+)?(?:(?:successful|ideal|selected|chosen|right|suitable|appointed)\s+)?(?:candidate|applicant|incumbent|appointee|person|hire|you)(?:\(s\))?(?:\s+(?:will|would|shall)|['’]ll)\s+(?:also\s+|then\s+|primarily\s+|mainly\s+)?`;
const WILL_DO = String.raw`(?:be\s+(?:also\s+|mainly\s+|primarily\s+|fully\s+)?(?:responsible|involved|in charge|tasked|accountable|assigned|exposed|based|part of|the (?:main|first|key|primary)|(?!having|possessing|holding|being)\w{3,}ing\b)|play\b|work\b|join\b|help\b|report to\b|act as\b|own\b|teach\b|spend\b|focus\b)`;
const DUTY_ADV = '(?:(?:always|strictly|safely|regularly|actively|accurately|effectively|consistently|proactively|promptly|independently)\\s+)?';
const DUTY_VERB = new RegExp(
  String.raw`^[\s\-–•*]*(?:(?:to|and)\s+)?${DUTY_ADV}(?:${DUTY_VERBS.map(verbForms).join('|')})\b|^[\s\-–•*]*(?:to\s+)?(?:(?:coach|mentor|brainstorm|represent|advocate|follow)\s|work on\b|(?:accurately|properly|promptly)\s+(?:document|file|post|enter)\b)|^[\s\-–•*]*(?:the|this) (?:role|job|position|job scope) (?:\w+ )?(?:involves|includes|requires you to|provides|supports|manages|reports|leads|oversees|handles)\b|^[\s\-–•*]*job scopes? (?:include|involve)s?\b|^[\s\-–•*]*(?:(?:the|this) (?:role|job|position) is |you will be |will be )?responsible for\b|^[\s\-–•*]*${PERSON_WILL}(?:${WILL_DO}|(?:${DUTY_VERBS.map((v) => v.replace('/', String.raw`\s+`)).join('|')})\b)`,
  'i'
);

/** "Degree in Accounting and/or ACCA, CPA": either will do, so they are one choice. "Degree in Accounting, with ACCA" asks for both. */
const ACCOUNTING_BODY = new Set(['permit:acca', 'permit:cpa', 'permit:cima', 'permit:mia', 'permit:icaew', 'permit:cfa']);
/** "Primary, Secondary Maths" is who is taught, not what the person finished. */
const TAUGHT_LEVEL = /\b(?:maths?|mathematics|science|english|olympiad|syllabus|students?|pupils?|children|tuition|tutor\w*|teach\w*)\b/i;
const STUDY_NAME = String.raw`(?:degree|bachelor\S*|diploma|ijazah)`;
const BODY_NAME = String.raw`(?:ACCA|CPA|CIMA|MICPA|MIA|ICAEW|CFA)`;
const OR_ELSE = String.raw`(?:\band\s*\/\s*or\b|\bor\b|\/)\s*(?:(?:an?|any|other|equivalent|recogni[sz]ed|relevant|full|partial|similar)\s+)*`;
const DEGREE_OR_BODY = new RegExp(
  String.raw`\b${STUDY_NAME}\b(?:(?!\b(?:with|plus|and(?!\s*\/)|hold\w*|possess\w*)\b)[^.;]){0,80}?${OR_ELSE}(?:professional\b[\w\s]{0,45}|equivalent\s*)?[\s(:,]*(?:(?:such as|e\.g\.?,?|like|i\.e\.?,?)\s*)?\(?${BODY_NAME}\b|\b${STUDY_NAME}\b(?:(?!\b(?:with|plus|and|hold\w*|possess\w*)\b)[^.;]){0,60},\s*${BODY_NAME}\b[^.;]{0,30}\bor\b|\b${BODY_NAME}\b[^.;]{0,40}?${OR_ELSE}(?:\w+\s+){0,2}${STUDY_NAME}\b`,
  'i',
);

/** Markers that cover what comes after them: "preferably in M&E", "Ideally, …", "Preferred: …". */
const PREF_FORWARD = /\b(?:(?:preferably|preferable|ideally|bonus(?: points?)? if|(?:strong\s+)?preference (?:will be given to|for|to)|plus point if|diutamakan\s+(?:yang|calon|mereka)|lebih baik jika)(?!\w)|(?:advantage|a plus|bonus|preferred|nice[\s-]to[\s-]haves?|good[\s-]to[\s-]haves?)\s*(?:[:：]|\s*[-–—]\s*))/gi;
/** Markers that cover what comes before them: "… is an advantage", "Lesen D diutamakan", "…者优先". */
const PREF_BACKWARD = /\b(?:highly valued|(?:is|are|will be) valued|(?:is|are|will be|would be) (?:very |particularly |especially )?(?:useful|helpful)|beneficial|an asset|advantage(?:ous|s)?|preferred|preferable|a plus|(?:big|strong|huge|major|definite) plus|plus point|bonus|nice[\s-]to[\s-]have|good[\s-]to[\s-]have|desirable|desired|would be great|not mandatory|optional|diutamakan|kelebihan|digalakkan|lebih baik|encouraged to apply)\b|(?<=[(（]\s*)plus(?=\s*[)）])|\badvantag\w*…|优先|加分|者佳/gi;
/** Brackets whose leading word marks the parenthetical as a preference ("(preferred to enhance ...)"). */
const BRACKET_PREF_LEAD = /^\s*(?:preferred|preferable|advantage(?:ous)?|a plus|plus|optional|bonus|desirable|nice[\s-]to[\s-]have|good[\s-]to[\s-]have)\b/i;
/** Words that may sit between list items and the marker without starting a new clause. */
const LIST_GLUE = /^(?:and|or|&|\/|is|are|an|a|will|would|be|considered|as|added|also|very|much|definitely|highly|strongly|the|in|of|related|relevant|fields?|disciplines?|equivalent|any|etc|similar|others?|certifications?|certificates?|qualifications?|knowledge|skills?|tools?|software|systems?|platforms?|frameworks?|dan|atau|adalah|akan|dalam|satu|suatu|such|like|including|e\.?g\.?|i\.?e\.?|etc\.?)$/i;

/** "… is an added advantage.", "… would be advantageous!", "… considered a plus", "… adalah satu kelebihan". */
const PREF_END = /\b(?:is|are|will be|would be|considered|deemed|adalah|merupakan)?\s*(?:an?\s+|satu\s+)?(?:added\s+|big\s+|strong\s+|definite\s+|huge\s+|major\s+)?(?:advantage(?:ous|s)?|a plus|plus|preferred|preferable|desirable|ideal|beneficial|useful|helpful|highly valued|valued|an asset|kelebihan|diutamakan|(?:also\s+|strongly\s+)?(?:encouraged|welcomed?)(?:\s+to\s+apply)?)\s*[)）]?\s*[.!;；]*\s*$|\badvantag\w*…\s*$|(?:(?:者)?优先|(?:将是|是|为)?(?:巨大|很大)?优势|加分项|(?:者)?为佳)[。.]?\s*$/i;
const HARD = /\b(?:must|required|mandatory|minimum|min\.?|at least|essential|compulsory|wajib|mesti)\b|必须/i;
const REQ_EXPLICIT = /\b(?:required|mandatory|essential|compulsory|must|wajib|mesti)\b|必须/i;
/** The sentence ends in a preference marker that speaks for all of it (not "English, any other language is a plus"). */
function closesPreferred(s: string): boolean {
  const m = PREF_END.exec(s);
  if (!m) return false;
  // "…, and equipment (preferred).": the bracket holds only the marker.
  const before = /[)）]/.test(m[0]) ? s.slice(0, m.index).replace(/[(（]\s*$/, '') : s.slice(0, m.index);
  if (HARD.test(before) || /[;；]|\s[-–—]\s/.test(before)) return false;
  if ((before.match(/[(（]/g) || []).length > (before.match(/[)）]/g) || []).length) return false;
  const clause = before.split(/[,，:：]/).pop() || '';
  const commas = (before.match(/[,，]/g) || []).length;
  if (/，/.test(before) && /^\s*(?:有|具备|熟悉|会|懂)/.test(clause)) return false;
  // "Fluent in English, proficiency of other language(s) will be an advantage" and "spoken English,
  // and written is preferred" put the marker on a clause of its own; "A, B, and shop drawings will be
  // an advantage" is one list (an Oxford comma).
  if (before.length > clause.length && (/^\s*[\w-]+\s+(?:of|in)\s+(?:an?\s+|any\s+)?(?:other|additional|further|extra|another)\b/i.test(clause) || /^\s*(?:but|while)\s+(?!or\b)/i.test(clause) || (commas < 2 && /^\s*and\s+[\w-]+\s*$/i.test(clause)))) return false;
  return !/^\s*(?:(?:any|an?|the)\s+)?(?:other|additional|further|more|extra|another)\b/i.test(clause);
}

const clauseBefore = (s: string, at: number): number => Math.max(...[',', ';', ':', '，', '；', '：'].map((c) => s.lastIndexOf(c, at - 1))) + 1;

type Span = [number, number];
const MARKER_ONLY = /^\s*(?:(?:is|are|will be|would be)\s+)?(?:an?\s+)?(?:added\s+|big\s+)?(?:advantage(?:ous)?|preferred|preferable|plus|a plus|optional|bonus|desirable|nice to have|good to have|diutamakan|kelebihan|if any|if applicable|优先)\s*$/i;

/** True when the text between two clause marks is only items (`spans`) and joining words. */
function onlyItems(s: string, a: number, b: number, spans: Span[]): boolean {
  let t = s.slice(a, b);
  for (const [x, y] of spans) {
    const [p, q] = [Math.max(x, a), Math.min(y, b)];
    if (p < q) t = t.slice(0, p - a) + ' '.repeat(q - p) + t.slice(q - a);
  }
  // Names the dictionary does not know still read as items: "PROMIS", "DeltaV", "Delta Lake".
  const words = t.split(/[\s,，、()]+/).filter(Boolean);
  return words.every((w, k) => LIST_GLUE.test(w) || /^[A-Z][a-z]*[A-Z0-9]/.test(w) || (/^[A-Z]/.test(w) && /^[A-Z]/.test(words[k + 1] || words[k - 1] || '')));
}

/**
 * Required or preferred for the item at [start, end) of a sentence.
 * The sentence-wide test this replaces made "Minimum 3 years in X, preferably in Y" preferred and
 * "English (additional languages are an advantage)" preferred. Rules:
 *  - a preferred section, or a marker opening the sentence ("Preferred: …", "Advantage: …"), covers all;
 *  - a marker inside brackets covers only that bracket;
 *  - "preferably / ideally" covers what follows it;
 *  - "… is a plus / advantage / diutamakan" covers its own comma-clause, and earlier clauses only
 *    while they are a plain list of items ("A, B and C is an advantage").
 */
export function strengthAt(sen: Pick<Sentence, 'kind' | 'text'>, start: number, end: number, spans: Span[] = []): Strength {
  // "Knowledge in Mandarin is essential" under a "Preferred" heading still says it is a must.
  if (sen.kind === 'pref' && !/\b(?:must|essential|mandatory|compulsory|required)\b/i.test(sen.text)) return 'p';
  const s = sen.text;
  // Brackets: an item inside one only hears markers inside it; markers inside one reach nothing outside.
  let open = -1;
  const brackets: Span[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(' || s[i] === '（') open = i;
    else if ((s[i] === ')' || s[i] === '）') && open >= 0) {
      // "Class 3 Driving Licence (advantage)": a bracket holding only the marker speaks for its clause.
      // "(e.g., JMP, SQL)" is part of the list it gives examples for: it hears the sentence's markers.
      const inner = s.slice(open + 1, i);
      if (!MARKER_ONLY.test(inner) && !BRACKET_PREF_LEAD.test(inner) && !/^\s*(?:e\.?g\.?|i\.?e\.?|such as|like|including)(?!\w)/i.test(inner)) brackets.push([open, i + 1]);
      open = -1;
    }
  }
  const inside = brackets.find(([a, b]) => start >= a && end <= b);
  const lo = inside ? inside[0] : 0;
  const hi = inside ? inside[1] : s.length;
  const visible = (i: number) => (inside ? true : !brackets.some(([a, b]) => i >= a && i < b));
  const all = [[start, end] as Span, ...spans];

  // "… or inventory management is an advantage.": a marker closing the sentence covers all of it,
  // unless the sentence also states a hard requirement ("Minimum 3 years …, SAP is a plus").
  // A bracket with no marker of its own ("procurement systems (SAP, Ariba, or similar) will be an
  // advantage", "Certified ScrumMaster (CSM) … is an advantage") belongs to the sentence it sits in.
  if (closesPreferred(s) && (!inside || !(PREFERRED.test(s.slice(inside[0], inside[1])) || HARD.test(s.slice(inside[0], inside[1]))))) return 'p';
  // Neutral bracket followed directly by preference ("(CPA, ACCA, or equivalent) preferred").
  if (inside && !PREFERRED.test(s.slice(inside[0], inside[1])) && !HARD.test(s.slice(inside[0], inside[1]))) {
    const bm = new RegExp(`^\\s*(?:(?:is|are|will be|would be)\\s+)?(?:an?\\s+)?(?:${PREF_BACKWARD.source})`, 'i').exec(s.slice(inside[1]));
    if (bm) return 'p';
  }
  for (const m of s.matchAll(PREF_FORWARD)) {
    const i = m.index!;
    if (i < lo || i >= hi || !visible(i)) continue;
    if (i < start) return 'p';
  }
  for (const m of s.matchAll(PREF_BACKWARD)) {
    const i = m.index!;
    if (i < lo || i >= hi || !visible(i)) continue;
    // "Preferred: …" / "Advantage: …" / "Diutamakan …" at the start covers the sentence.
    if (/^[\s\-–•*]*$/.test(s.slice(lo, i).replace(/^[(（]/, ''))) return 'p';
    if (i < end) continue;
    // "English, preferable one other language": a marker opening its clause covers what follows.
    const clauseStart = Math.max(lo, ...[...s.slice(0, i).matchAll(/[,;:，；：]/g)].map((x) => x.index! + 1));
    if (/^[\s(（]*$/.test(s.slice(clauseStart, i)) && /^\s*\p{L}/u.test(s.slice(i + m[0].length))) continue;
    // Clause marks between the item and the marker.
    const marks: number[] = [];
    for (let j = end; j < i; j++) if (/[,;:，；：]/.test(s[j]) && visible(j)) marks.push(j);
    if (marks.some((j) => /[;:；：]/.test(s[j]))) continue;
    if (!marks.length) {
      const afterItem = s.slice(end, i).split(/\b(?:and|while|but)\b/i)[0] || '';
      if (REQ_EXPLICIT.test(afterItem) && /\b(?:and|while|but)\b/i.test(s.slice(end, i))) continue;
      return 'p';
    }
    // "Minimum 2 years with SAP, and SQL is a plus": a clause that sets a minimum is no part of the wish after it.
    if (/\b(?:minimum|min\.?|at least)\s/i.test(s.slice(clauseBefore(s, start), start))) continue;
    // Every clause between the item and the marker's clause must be a plain list of items, and
    // the item must end its own clause ("Knowledge of A, B and C is a plus" covers A).
    const bounds = [end, ...marks];
    let list = true;
    for (let k = 0; k < bounds.length - 1; k++) {
      // "…, or connections within the events sector, would be advantageous": an alternative runs on to the marker.
      if (/^\s*(?:or|and\/or|as well as|atau)\b/i.test(s.slice(bounds[k] + 1, bounds[k + 1]))) break;
      if (!onlyItems(s, bounds[k], bounds[k + 1], all)) list = false;
    }
    const last = marks[marks.length - 1];
    if (list && onlyItems(s, last + 1, i, all)) return 'p';
  }
  return 'r';
}

/** "p" in a preferred section or with a preference word anywhere, else "r" (whole-sentence fallback). */
export function strengthOf(sen: Pick<Sentence, 'kind' | 'text'>): Strength {
  return sen.kind === 'pref' || PREFERRED.test(sen.text) ? 'p' : 'r';
}

/** "no night shifts", "not primarily account management", "tanpa lesen". */
const NEG_BEFORE = /(?:\b(?:no|not|non|without|tidak|tanpa|bukan|never)(?:[\s-]+[\p{L}']+){0,2}[\s-]*|(?:无|不|没有|无需)\s*)$/iu;
const NEG_EXEMPT = /\b(?:not (?:only|just|limited|necessarily|afraid)|no (?:later|less|more|fewer|longer)|non-stop|no\.)\b[^,;]*$/i;
export function negatedAt(s: string, start: number): boolean {
  const before = s.slice(Math.max(0, start - 40), start);
  const clause = before.split(/[,;:()，；：]/).pop() || '';
  return NEG_BEFORE.test(clause) && !NEG_EXEMPT.test(clause);
}

/**
 * The subject list of a qualification: "Degree in Computer Science, Information Technology or
 * related" names fields of study, not skills the candidate must have (labelling rule).
 */
// Also an industry list ("Experience across industries, such as retail, logistics and telecommunications").
const SUBJECT_OPEN = /\b(?:degree|diploma|bachelor(?:'|’)?s?|master(?:'|’)?s?|ph\.?d|doctorate|nitec|graduate|major(?:ing)?|qualifications?|ijazah|sijil|certificate|b\.?sc|m\.?sc|b\.?eng|m\.?eng|b\.?tech|m\.?tech|b\.?comp|m\.?comp|b\.?com|bba)\b[^.;:]{0,50}?\b(?:in|of|dalam)\b|\b(?:students?|undergraduates?|graduates?)\s+(?:pursuing|studying|majoring in|in|of|from)\b|\bcurrently (?:pursuing|studying)\b|\bstudies (?:in|involving)\b|\b(?:ph\.d|b\.sc|m\.sc|b\.eng|m\.eng)\.\s+(?:degree\s+)?in\b|\b(?:industries|sectors)\b[\s,]{0,3}(?:such as|including|like|e\.g\.)/gi;
const SUBJECT_OPEN_CS = /(?<![A-Za-z])(?:B\.?S\.?|M\.?S\.?|B\.?A\.?|M\.?A\.?|B\.?E\.?)(?![A-Za-z])(?!\s+(?:Excel|Word|Office|SQL|Project|Access|Teams|Dynamics|PowerPoint|Visio|SharePoint|Azure|Windows|365|Exchange|Server|Outlook|OneNote|Power\s*BI|Fabric|Intune|Defender|Sentinel|Copilot|DOS)\b)[^.;:]{0,35}?\b(?:in|of)\b/g;
const SUBJECT_CLOSE = /[.;:]|\b(?:with|having|who|plus|and (?:at least|minimum|min\.?|\d)|experience|knowledge|years?)\b/i;
/** "Accounting or Business Administration qualifications", "Accounting diploma or degree": the subject comes first. */
const SUBJECT_BEFORE = /^[\s\-–•*]*((?:[A-Z][\w&]*(?:\s+(?:or|and|&|\/)\s+|\s+|\s*\/\s*)){1,5})(?:[Dd]iploma|[Dd]egree|[Bb]achelor(?:'|’)?s?|[Mm]aster(?:'|’)?s?|[Qq]ualifications?|[Gg]raduates?)\b/;
export function subjectSpans(s: string): Span[] {
  const out: Span[] = [];
  // "(e.g., Computer, Electrical, Mechatronics)": the dots of "e.g." do not end the list.
  const t = s.replace(/\b(?:e\.g|i\.e)\./gi, (m) => m.replace(/\./g, '_'));
  for (const m of t.matchAll(SUBJECT_OPEN)) {
    const a = m.index! + m[0].length;
    const rest = t.slice(a);
    const c = SUBJECT_CLOSE.exec(rest);
    out.push([a, a + (c ? c.index : rest.length)]);
  }
  for (const m of t.matchAll(SUBJECT_OPEN_CS)) {
    const a = m.index! + m[0].length;
    const rest = t.slice(a);
    const c = SUBJECT_CLOSE.exec(rest);
    out.push([a, a + (c ? c.index : rest.length)]);
  }
  const b = SUBJECT_BEFORE.exec(s);
  if (b) out.push([b.index, b.index + b[0].length]);
  return out;
}

/*
 * Names of the companies an ad mentions, as words: "GMP Technologies (S) Pte Ltd" → GMP,
 * Technologies; "Meridian Capital Partners (MCP) is …" -> MCP; "part of the ABC International" -> ABC.
 */
const NAME_WORD = String.raw`[A-Z][\w&.'’-]*`;
const COMPANY_RE = new RegExp(String.raw`((?:${NAME_WORD}\s+){0,3}${NAME_WORD})\s+(?:\((?:S|M|Singapore|Malaysia)\)\s+)?(?:Pte\.?\s*Ltd|Sdn\.?\s*Bhd|Berhad|PLT|LLP|Pte|Ltd|Inc|PAC|Holdings|Technologies|Recruitment|Resources)\b`, 'g');
const ACRONYM_RE = /\b((?:[A-Z][\w&]*\s+){1,5})\(([A-Z]{2,6})\)\s+(?:is|was|has|are)\b/g;
const PART_OF_RE = /\b(?:part of|member of|subsidiary of|member firm of)\s+(?:the\s+)?((?:[A-Z][\w&]*\s*){1,3})/g;
const GENERIC = new Set(['The', 'A', 'An', 'At', 'Our', 'Join', 'And', 'Of', 'In', 'For', 'With', 'By', 'As', 'We', 'You', 'Services', 'Solutions', 'International', 'Global', 'Asia', 'Pacific', 'Singapore', 'Malaysia', 'Group', 'Holdings', 'Company', 'Limited', 'Ltd', 'Pte', 'Sdn', 'Bhd', 'Berhad', 'Technologies', 'Recruitment', 'Resources']);
export function companyNames(text: string): Set<string> {
  const out = new Set<string>();
  const addWords = (s: string) => {
    for (const w of s.split(/\s+/)) if (w && !GENERIC.has(w) && /^[A-Z]/.test(w)) out.add(w.replace(/[.,]$/, ''));
  };
  for (const m of text.matchAll(COMPANY_RE)) addWords(m[1]);
  for (const m of text.matchAll(ACRONYM_RE)) {
    const initials = m[1].trim().split(/\s+/).map((w) => w[0]).join('');
    if (initials.includes(m[2]) || m[2].startsWith(initials.slice(0, 2))) out.add(m[2]);
  }
  for (const m of text.matchAll(PART_OF_RE)) addWords(m[1]);
  // Company names like "Acme Express" also add each word so bare "Express" is ignored.
  return out;
}

/** "shift" as a working pattern, not "end of shift" or "priorities shift". */
const SHIFT_PATTERN = /\b(?:shifts?\s+(?:work|duty|duties|basis|pattern|rotation|schedule|system|hours?)|rotat\w*\s+shifts?|work(?:ing)?\s+(?:in\s+|on\s+|rotating\s+|rotational\s+)?shifts?|(?:day|night|morning|evening|afternoon|split|graveyard|overnight|midnight|alternate|am|pm|\d+[\s-]?(?:hours?|hrs?|h))\s+shifts?|accept\s+(?:day|night|rotating)[\s/]+(?:night|day)?\s*shifts?|shift\s+(?:work|duty|duties|allowance|hours)|(?:do|doing|take|on)\s+shifts?|\d\s*shifts?|5d\s+rotate\s+shift|work\s+shift\s*:|kerja syif|bekerja syif|syif|bergilir)\b|轮班|倒班|夜班|三班|两班|早班|晚班/i;
const DUAL_SHIFT_RE = /(?:morning|day|1st|shift\s*1|am)\s*(?:shift)?\s*\([^)]{3,30}\)\s*(?:&|and|\/|,)\s*(?:afternoon|evening|night|2nd|shift\s*2|pm)|\b\d{1,2}(?:[.:]\d{2})?\s*am\s*(?:-|to)\s*\d{1,2}(?:[.:]\d{2})?\s*pm\s*\/\s*\d{1,2}(?:[.:]\d{2})?\s*pm\s*(?:-|to)\s*\d{1,2}(?:[.:]\d{2})?\s*am\b/i;
const NOT_A_SHIFT = /\b(?:(?:entire|whole|full) (?:work )?shift|(?:end|start|beginning) of (?:every |each |the |a |their |your )?(?:work )?shifts?|(?:other|all|each|every|next|previous) shifts|shift (?:summary|report|readiness|handover|log|leader|supervisor|manager|in charge)|handovers?|priorities shift|shift (?:in|of|towards|from|to) |no split shift)\b/i;
/** Hours that run past midnight ("7pm - 3am", "10.30pm to 7.30am"). */
const TIME_RANGE = /(\d{1,2})(?:[.:]\d{2})?\s*(am|pm)\s*(?:-|–|—|to|until|till|hingga|sehingga)\s*(\d{1,2})(?:[.:]\d{2})?\s*(am|pm)/gi;
function overnight(s: string): Span | null {
  if (/\b(?:uk|us|est|pst|gmt|bst)\s+hours?\b/i.test(s)) return null;
  for (const m of s.matchAll(TIME_RANGE)) {
    const [h1, a1, h2, a2] = [Number(m[1]) % 12, m[2].toLowerCase(), Number(m[3]) % 12, m[4].toLowerCase()];
    const from = h1 + (a1 === 'pm' ? 12 : 0);
    const to = h2 + (a2 === 'pm' ? 12 : 0);
    if ((a1 === 'pm' && a2 === 'am' && to > 0 && to < from) || (a2 === 'pm' && to >= 23) || (a1 === 'am' && from < 5 && from !== 0)) return [m.index!, m.index! + m[0].length];
  }
  return null;
}
const CONDITION_CUE = /\b(?:willing|able|ability|must|required|requires?|need(?:ed)?|expected|prepared|available|ready|commit|flexible|work(?:ing)?\s+(?:on|in|during|at|shifts?|rotating|overtime|weekends?)|sanggup|boleh|bersedia|mampu|perlu)\b|愿意|能够|必须|需要/i;
const DUTY_COND_ALLOWED = new Set(['condition:night-shift', 'condition:travel', 'condition:outdoor', 'condition:standing', 'condition:heavy-lifting']);
/** "Permanent day and/or night shift available": a choice, not a night-shift requirement. */
const DAY_OR_NIGHT = /\b(?:day|morning)\s*(?:and\/or|or|\/)\s*night\b|早班\s*(?:或|\/)\s*晚班/i;
const CHOICE_CUE = /\b(?:permanent|available|choice|option|prefer(?:red)?)\b|早班\s*或\s*晚班/i;
const NIGHT_WEEKEND_RE = /\bnights?\s+(?:and|&)\s+weekends?\b/i;
const WEEKEND_NONE_RE = /\b(?:weekends?\s+(?:and|&|\/)\s+public\s+holidays?|nights?\s+(?:and|&)\s+weekends?|work(?:ing)?\s+(?:on\s+|during\s+)?(?:weekends?|public\s+holidays?)|alternate\s+saturdays?|(?:six|6)[\s-]?days?\s*(?:work\s*week|a\s*week|per\s*week)|5\.5[\s-]?days?|alt\s+sat|hujung\s+minggu|cuti\s+(?:umum|am))\b|周末|公共假期|每周六天|五天半|六天制|周六上班/i;
/** Travel obligation expressions ("travel to client sites", "willing/expected/required to travel"). */
const TRAVEL_REQ_RE = /\b(?:travel(?:ling|ing)?\s+(?:to|between|across|around|within)\s+(?:[\w'-]+\s+){0,3}(?:sites?|locations?|clinics?|branches?|offices?|stores?|outlets?|homes?|hospitals?|venues?|areas?|regions?|territories?|countries|overseas|clients?|customers?|patients?)|(?:willing|able|expected|required|comfortable|prepared|open|available|need(?:ed)?|occasionally|frequently|regularly)\s+(?:to\s+)?(?:[\w-]+\s+){0,2}travel(?:ling|ing)?|travel(?:ling|ing)?\s+(?:is\s+)?(?:required|needed|expected|necessary|involved|up\s+to\s+\d+%)|(?:domestic|regional|international|overseas|interstate)\s+travel(?:ling|ing)?|globally\s+mobile|go(?:ing)?\s+outstation|outstation\s+(?:work|trips?|dut(?:y|ies)|travel))\b|出差/i;
const TRAVEL_CONTEXT_BLOCK = /\b(?:before\s+travel|paid\s+travel|claimable)\b/i;
/** Explicit lifting weight ("carry up to 30 lbs", "unload parts (up to 70kg each)"); >= 10kg or >= 20 lbs. */
const LIFT_WEIGHT_RE = /\b(?:lift(?:ing)?|carry(?:ing)?|load(?:ing)?|unload(?:ing)?|push(?:ing)?|pull(?:ing)?|move|moving)\b[^.;]{0,85}?\b(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*(kg|kgs|kilograms?|lbs?|pounds?)\b/i;
function liftWeightSpan(s: string): Span | null {
  const m = LIFT_WEIGHT_RE.exec(s);
  if (!m) return null;
  const val = Number(m[2] ?? m[1]);
  const heavy = m[3].toLowerCase().startsWith('k') ? val >= 10 : val >= 20;
  return heavy ? [m.index, m.index + m[0].length] : null;
}
const hasSignificantWeight = (s: string) => liftWeightSpan(s) !== null;
const STANDING_RE = /\bstand(?:ing)?\b[^.;]{0,35}\bfor\s+(?:an?\s+)?(?:extended|long|prolonged)\s+(?:period|periods|time|hours?)\b|\bprolonged\s+standing\b|\b(?:boleh\s+bekerja\s+berdiri|berdiri\s+lama)\b|站立工作|长时间站立/i;
const OUTDOOR_RE = /\b(?:work(?:ing)?\s+outdoors?|outdoor\s+(?:work|environment|weather|settings?|conditions?)|under\s+the\s+sun|kerja\s+luar|(?:based|located)(?:\/located)?\s+(?:at|on)\s+(?:a\s+)?construction\s+sites?|aktiviti\s+jualan\s*\(outdoor\))\b|户外/i;
const OT_LONG_HOURS_RE = /\b(?:willing|able|commit(?:ted)?|work(?:ing)?)\s+(?:to\s+)?(?:work\s+)?long\s+hours\b/i;
/** Plain-language asks the alias list cannot hold without stealing words ("搬运重物", "shift allowance"). */
const EXTRA_COND: Array<[string, RegExp]> = [
  ['condition:heavy-lifting', /搬运重物|搬重物|提重物/],
  ['condition:physically-fit', /良好的体力|体力好|体力佳/],
  ['condition:shift', /\bshift\s+allowance\b|\bday\s*\/\s*night\s+shifts\b/i],
  ['condition:own-transport', /\b(?:ada|mempunyai|memiliki)\s+kenderaan\s+sendiri\b|自备交通/i],
  ['condition:overtime', /\bkerja\s+lebih\s+masa\b|加班|配合加班/i],
];

const CONTRACT_COORD_RE = /\b((?:draft(?:ing)?|review(?:ing)?|negotiat(?:e|ing))(?:\s*(?:,|&|\band\b|\bor\b|\/)\s*(?:draft(?:ing)?|review(?:ing)?|negotiat(?:e|ing)))+)\s+(?:[\w-]+\s+){0,2}contracts?\b/gi;
const CONTRACT_VERB_ID: Record<string, string> = { draft: 'skill:contract-drafting', review: 'skill:contract-review', negotiat: 'skill:contract-negotiation' };
function coordinatedSkillHits(s: string, existing: Hit[], taken: Span[]): Hit[] {
  const added = coordinatedEngineeringHits(s, existing, taken);
  const push = (id: string, start: number, end: number) => {
    if (!getConcept(id) || existing.some((h) => h.id === id) || added.some((h) => h.id === id)) return;
    if (taken.some(([a, b]) => start < b && end > a)) return;
    added.push({ id, t: 'skill', start, end });
  };
  for (const m of s.matchAll(CONTRACT_COORD_RE)) {
    const start = m.index!;
    const end = start + m[0].length;
    for (const [stem, id] of Object.entries(CONTRACT_VERB_ID)) {
      if (new RegExp(`\\b${stem}`, 'i').test(m[1])) push(id, start, end);
    }
  }
  const restM = /\bREST(?:ful)?(?:\s*\/\s*[\w-]+)?\s+APIs?\b/i.exec(s);
  if (restM) push('skill:rest-api', restM.index, restM.index + restM[0].length);
  const intTestM = /\bintegration\s*(?:&|and|\/)\s*[\w-]+\s+testing\b/i.exec(s);
  if (intTestM) push('skill:integration-testing', intTestM.index, intTestM.index + intTestM[0].length);
  const sapMmM = /\bSAP\b[^.;]{0,40}\bMM\b/.exec(s);
  if (sapMmM) push('skill:sap-mm-materials-management', sapMmM.index, sapMmM.index + sapMmM[0].length);
  const prepSafetyM = /\bfood\s+(?:preparation|handling|hygiene)\s*(?:&|and|\/)\s*safety\b/i.exec(s);
  if (prepSafetyM) push('skill:food-safety', prepSafetyM.index, prepSafetyM.index + prepSafetyM[0].length);
  return added;
}

const ENG_COORD_RE = /\b((?:electrical|electronics?|mechanical|civil|chemical|industrial)(?:\s*(?:\/|,|&|\band\b|\bor\b)\s*(?:electrical|electronics?|mechanical|civil|chemical|industrial))+)\s+engineering\b/gi;
function coordinatedEngineeringHits(s: string, existing: Hit[], taken: Span[]): Hit[] {
  const added: Hit[] = [];
  for (const m of s.matchAll(ENG_COORD_RE)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (taken.some(([a, b]) => start < b && end > a)) continue;
    for (const wm of m[1].matchAll(/[a-z]+/gi)) {
      const w = wm[0].toLowerCase();
      if (w === 'and' || w === 'or') continue;
      const slug = w === 'electronic' ? 'electronics' : w;
      const id = `skill:${slug}-engineering`;
      if (!getConcept(id)) continue;
      if (existing.some((h) => h.id === id) || added.some((h) => h.id === id)) continue;
      added.push({ id, t: 'skill', start, end });
    }
  }
  return added;
}

/**
 * Education mentions and their tier 1–5. A list of levels asks for the LOWEST one
 * ("Diploma / Degree / Masters" → diploma, "Min Dip / Degree" → diploma),
 * and A level, STPM, Nitec, ITE, GCE N/O level, SKM and "Sijil" are secondary-level (1).
 */
const EDU_STRONG: Array<[number, RegExp]> = [
  [5, /\bph\.?\s?d\b\.?(?:\s+degree\b)?|\bdoctorate\b(?:\s+degree\b)?|\bdoctoral\s+degree\b|博士/gi],
  [4, /\bmaster(?:'|’)?s\b(?!\s+of\s+(?:their|our|your|his|her|its|the\s+(?:craft|trade|art\b)))(?:\s+degree)?|\bmaster(?:\s+degree|\s+of\s+(?:science|arts|engineering|business|technology|computer|information|finance|management|public|laws?|education|data)\b|\s+in\b)|\bmba\b|\bm\.sc\b|\bmsc\b|\bm\.\s?eng\b|\bpost-?\s?graduate degree\b|\bsarjana(?! muda)\b|硕士|研究生/gi],
  [3, /\b(?:post-?\s?)?graduate diploma\b|\bbachelor(?:'|’)?s?(?:\s+degree)?|\bundergraduate degree\b|\bundergraduate\b(?=\s+(?:or|\/)\s+post-?\s?graduate\s+degree)|\b(?:university|tertiary) (?:degree|graduates?)\b|\buniversity graduate\b|\btertiary (?:education(?!\s+institution)|qualifications?)\b|\bb\.?sc\b|\bb\.?eng\b|\bijazah(?: sarjana muda)?\b|\bsarjana muda\b|本科|学士|\bdegree\b|大学学位|本科学位|学位/gi],
  [2, /\b(?:advanced\s+|higher\s+)?diploma\b|\bdi\s*ploma\b|\bassociate(?:'|’)?s? degree\b|\bassociate\b(?=\s+or\s+bachelor)|\b(?:2|two)[\s-]year degree\b|\bpolytechnic\b(?!\s*\)?\s*(?:environments?|campus(?:es)?|premises|sites?)\b)|\bdip\b\.?|\bDKM\b|\bDVM\b|\bDLKM\b|大专|专科|大专文凭|专科文凭|(?:相关(?:科系|专业)|专业|科系)文凭|理工学院/gi],
  // Lower secondary and primary: every adult here has it or is not asked for more, so such a line asks for no schooling.
  [0, /\b(?:pt3|pmr|upsr|psle|primary (?:school|education))\b|\bprimary\b(?=\s*(?:or|\/|,|&)\s*(?:lower\s+)?secondary)|\b(?:form|tingkatan)\s*(?:3|three|tiga)\b(?!\s*(?:-|–|to|&|and|\/|hingga)\s*(?:form\s*|tingkatan\s*)?(?:4|5|6))|初中/gi],
  [1, /\b(?:spmv?|stpm|skm)\b|\b(?:higher\s+)?nitec\b|\bhigh school\b(?!\s+(?:students?|pupils?|teach))(?:\s+(?:diploma|graduate|certificate))?|\bsecondary\s*(?:school|education|level|4|5|or higher|and above)\b(?!\s+(?:students?|pupils?|teach))|\bmatriculation\b|\bfoundation (?:studies|programme|program|course|year)\b|\bprofessional certificate\b|高中|中学(?!习)|中专/gi],
  // Capitals only: short degree acronyms (avoid MS Excel/Word/SQL, BE A GREAT FIT, BE and MOBILE).
  [4, /(?<![A-Za-z])(?:M\.S\.(?=\s|[,;/)]|$)|M\.S(?=\s*[,;/):]|\s+(?:in|of|or|degree)\b|$)|MS(?=\s*(?:\/|,?\s*\bor\b)\s*(?:Ph\.?D|BS|B\.S\.?|BA|B\.A\.?|MBA)\b|\s+(?:in|of)\s+(?!Excel\b|Word\b|Office\b|SQL\b|Project\b|Access\b|Teams\b|Dynamics\b|PowerPoint\b|Visio\b|SharePoint\b|Azure\b|Windows\b|365\b|Exchange\b|Server\b|Outlook\b|OneNote\b|Power\s*BI\b|Fabric\b|Intune\b|Defender\b|Sentinel\b|Copilot\b|DOS\b|Apps?\b|List\b)[A-Z]|\s+[Dd]egree\b)|M\.A\.(?=\s|[,;/)]|$)|MEng(?![A-Za-z])|M\.?Tech\.?(?![A-Za-z])|M\.?Comp\.?(?![A-Za-z])|M\.?Phil\.?(?![A-Za-z]))/g],
  [3, /(?<![A-Za-z])(?:B\.S\.(?=\s|[,;/)]|$)|B\.S(?=\s*[,;/):]|\s+(?:in|of|or|and|degree|holder|from)\b|$)|BS(?=\s*(?:\/|,?\s*\bor\b)\s*(?:MS|M\.S\.?|BA|B\.A\.?|M\.?Sc|B\.?Sc|equivalent)\b|\s+(?:in|of)\s+[A-Z]|\s+[Dd]egree\b|\s+holder\b|\s*,\s*or\s+MS\b)|BA\s*\/\s*BS(?![A-Za-z])|BS\s*\/\s*BA(?![A-Za-z])|B\.A\.(?=\s|[,;/)]|$)|B\.E\.(?=\s|[,;/)]|$)|BE(?=\s*(?:\/|\bor\b)\s*(?:ME|M\.E\.?|M\.?Eng\.?|M\.?Tech)\b)|B\.?Tech\.?(?![A-Za-z])|B\.?Comp\.?(?![A-Za-z])|B\.?CS(?![A-Za-z])|B\.?IT(?=\s+(?:in|of|degree|holder|from)\b|\s*\/)|BBA(?![A-Za-z])|B\.?Com\.?(?![A-Za-z]))/g],
  // Capitals only: "A Level" is a qualification, "a level of" is not. Quoted forms: “O” Level, "O" Levels.
  [1, /\b(?:GCE|G\.C\.E)\b\.?(?:\s*['‘’"“”]?[OAN](?:\s*\/\s*[OAN])?['‘’"“”]?\s*[-\s]?[Ll]evels?)?|(?:^|(?<![A-Za-z0-9]))['‘’"“”]?[OAN](?:\s*\/\s*[OAN])?['‘’"“”]?\s*[-\s]?[Ll]evels?\b(?!\s+(?:of\b|[A-F]\s+academic|\d))|\bITE\b|\bNTC\b/g],
];
/** Weak words that count only inside a list of levels ("SPM / Certificate / Diploma") or after "at least". */
const EDU_WEAK = /\b(?:certificate|secondary|sijil)\b/gi;
const NOT_EDU = /\b(?:master(?:'|’)?s? certificate of competency|degree of\b|(?:high|great|significant|reasonable|fair|some|certain|moderate|to a)\s+degree|(?:360|180)\s*[- ]?degree|\d+\s*degrees?\b|degree (?:students?|programmes?|courses?) (?:at|from)|accredited degree (?:programmes?|programs?)|scrum master|skm (?:software|power\s*tools?|ptw)|dip (?:the|it|in|into|fried|food|chicken|ice|sauces?)\b|master (?:data|plan|schedule|file|list|record|class|chef|craftsman|of ceremonies|planner|scheduler|trainer|technician)|mastering|mastery|diploma (?:students?|programmes?) (?:at|from)|\bIB diploma\b|international baccalaureate(?:\s*\(IB\))?\s+diploma\b|admissions?\b.{0,40}\bmatriculation|matriculation (?:matters|to graduation|ceremon(?:y|ies)|numbers?|exercise))/gi;

/** Studies the employer pays for are a perk: "Financial assistance for graduate and MBA programs". */
const STUDY_PERK = /\b(?:financial (?:assistance|support|aid)|tuition (?:assistance|reimbursement|support|fees?)|education(?:al)? (?:assistance|sponsorship|reimbursement|subsid(?:y|ies)))\b/i;
/** "Fresh degree holders welcome to apply" invites, it does not demand. */
const HOLDERS_WELCOME = /\b(?:polytechnic\s+graduates?|(?:degree|diploma)\s+(?:holders?|graduates?))\b[^.;]{0,30}\bwelcomed?\b/i;

/**
 * A line about what is taught, or about a school, names the school: "teach at secondary level", "reports to the High School
 * Principal", "Name of Authority: Dunman High School". It asks for that schooling only beside a word for the paper itself.
 */
const TAUGHT = /\b(?:teach\w*|taught|tutor\w*|lecturer|lecturing|lessons?|curricul(?:um|a)|syllab(?:us|i)|igcse|ibdp|coaching|name of authority|reports? to|school (?:vice )?principals?|vice principal|university advisor|school (?:leadership )?team)\b/i;
const PAPER_BEFORE = /\b(?:min(?:imum)?\b\.?|at least|possess\w*|completed|holds?|holding|obtained|pass(?:ed)?|qualifications?|education(?: level)?\s*:|sekurang[\w-]*)(?!\s*(?:of\s+)?\(?(?:\d|one|two|three|four|five)\b)[^.;]{0,30}$/i;
const PAPER_AFTER = /^['’”"]?\s*(?:\/\s*\w+\s*)?(?:certificates?|cert\b|diploma|or (?:its )?(?:equivalent|above|higher)|and above|&\s*above|leavers?|holders?|qualifications?|graduates?|education|results?|students? (?:are )?(?:welcome|waiting))\b/i;
const LIST_GAP = /^\s*(?:\/|,|or\b|atau\b)[\s/,]*(?:or\b|atau\b)?\s*(?:a\s+)?$/i;
/** "Teach GCE O and A Level", "tutor N / O Level students": a list of levels taught, not of papers asked. */
const TAUGHT_LIST = /\b(?:teach(?:es|ing)?|taught|tutor(?:ing)?|lessons?)\b[^.;]{0,60}\b(?:levels?|igcse|spm|stpm|school)\b/i;
/** "Teaching experience in diploma and degree programmes" says where, not what paper is asked. */
const TAUGHT_COURSES = /\b(?:foundation|diploma|degree|bachelor(?:'|’)?s?|undergraduate)(?:\s*(?:,|\/|and|&|or)\s*(?:diploma|degree|bachelor(?:'|’)?s?|postgraduate|master(?:'|’)?s?|undergraduate))*\s+(?:programmes?|programs?|courses?|students?|modules?|levels?)\b/gi;

interface EduHit { tier: number; start: number; end: number }

function educationHits(s: string): EduHit[] {
  const taught = TAUGHT.test(s);
  const blocked: Span[] = [...s.matchAll(NOT_EDU), ...(taught ? s.matchAll(TAUGHT_COURSES) : [])].map((m) => [m.index!, m.index! + m[0].length]);
  const hits: EduHit[] = [];
  const free = (a: number, b: number) => !hits.some((h) => a < h.end && b > h.start) && !blocked.some(([x, y]) => a < y && b > x);
  // Longest phrases first so "graduate diploma" (3) and "high school diploma" (1) win over "diploma".
  const found: EduHit[] = [];
  for (const [tier, re] of EDU_STRONG) for (const m of s.matchAll(re)) found.push({ tier, start: m.index!, end: m.index! + m[0].trimEnd().length });
  found.sort((a, b) => b.end - b.start - (a.end - a.start));
  // "PSLE holders, without O-Levels / N-Levels are welcome" does not ask for O level.
  for (const h of found) {
    if (!free(h.start, h.end) || negatedAt(s, h.start)) continue;
    if (taught && h.tier === 1 && !PAPER_BEFORE.test(s.slice(0, h.start)) && !PAPER_AFTER.test(s.slice(h.end))
      && !found.some((o) => o !== h && LIST_GAP.test(o.end <= h.start ? s.slice(o.end, h.start) : s.slice(h.end, o.start)) && !TAUGHT_LIST.test(s))) continue;
    hits.push(h);
  }
  // "Secondary or higher education" and "SPM / Certificate / Diploma" are levels; "Food handler certificate" is not.
  for (const m of s.matchAll(EDU_WEAK)) {
    const [a, b] = [m.index!, m.index! + m[0].length];
    if (!free(a, b)) continue;
    const near = hits.some((h) => {
      const gap = h.end <= a ? s.slice(h.end, a) : s.slice(b, h.start);
      return gap.trim() !== '' && /^\s*(?:[/,|]\s*)?(?:or|atau)?\s*$/i.test(gap);
    });
    const asked = /(?:at least|minimum|min\.?|possess)\s+(?:a\s+|an\s+)?(?:professional\s+)?$/i.test(s.slice(Math.max(0, a - 30), a));
    if (near || asked) hits.push({ tier: 1, start: a, end: b });
  }
  return hits.sort((a, b) => a.start - b.start);
}

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, lapan: 8, sembilan: 9, sepuluh: 10, 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const NUM = String.raw`(\d{1,2}(?:\.\d)?|${Object.keys(WORD_NUM).filter((k) => /^[a-z]+$/.test(k)).join('|')})`;
const NUM2 = NUM.replace('(', '(?:');
const ZH_NUM = '[一两二三四五六七八九十]';
const YEARS_RE = new RegExp(
  // "Minimum2 years", "six (6) years", "5 or more years", "between 1 and 5 years", "5-10年以上" (→ 5), "1 @ 2 tahun", "至少一年以上".
  String.raw`(?:\b|(?<=[a-z]))${NUM}\s*\)?\s*\+?\s*(?:(?:-|–|—|to|~|@|hingga|sehingga|and)\s*${NUM2}\s*\+?\s*)?-?\s*(?:or\s+more\s+)?(?:(?:years?|yrs?|yoe|tahun)\b|year\(s\))['’]?(?:\s+(?:or\s+(?:more|above)|and\s+above|ke atas))?|(\d{1,2}|${ZH_NUM})(?:\s*(?:-|–|~|至|到)\s*(?:\d{1,2}|${ZH_NUM}))?\s*年`,
  'gi'
);
const NOT_EXPERIENCE = /^\s*['’]?\s*(?:old|of age|ago|contract|bond|warranty|course|programme|program|degree|diploma|nitec|apprenticeship|lease|guarantee|tenure|commitment|period|duration|validity|stay|service|notice|internship|of (?:reputation|history|heritage|excellence|legacy|presence))\b/i;
const NOT_EXPERIENCE_BEFORE = /\b(?:aged?|umur|within|every|over the (?:next|past|last)|for (?:the )?(?:next|past|last)|in the (?:next|past|last)|first|established|founded|since|history of|track record of over|serving .{0,30} for|anniversary|contract of|renewable|probation)\s+(?:of\s+|for\s+|over\s+)?(?:the\s+)?(?:at least\s+|over\s+|more than\s+)?$/i;

interface YearsHit { n: number; start: number; end: number }

function yearsHits(s: string): YearsHit[] {
  const out: YearsHit[] = [];
  for (const m of s.matchAll(YEARS_RE)) {
    const raw = (m[1] ?? m[2] ?? '').toLowerCase();
    const n = /^\d/.test(raw) ? Math.floor(Number(raw)) : Object.hasOwn(WORD_NUM, raw) ? WORD_NUM[raw] : 0;
    if (!n || n > 30) continue;
    const before = s.slice(Math.max(0, m.index! - 40), m.index!);
    const after = s.slice(m.index! + m[0].length, m.index! + m[0].length + 30);
    if (NOT_EXPERIENCE_BEFORE.test(before) || NOT_EXPERIENCE.test(after)) continue;
    if (/\bup to\s*$/i.test(before)) continue;
    out.push({ n, start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}
/** Does the sentence talk about work experience at all (not "5 years warranty")? */
const EXPERIENCE_CUE = /\b(?:experience|exp\b|experienced|working|work(?:ed)?|in (?:a|an|the)\b|as (?:a|an)\b|selling|managing|leading|handling|driving|pengalaman|bekerja|berpengalaman)|\b(?:years?|yrs?)['’]?\s+(?:in|of|as|at|with|selling|managing|leading|handling|driving|hands-on|relevant|related|post)\b|\b(?:years?|yrs?)\s*\((?:required|preferred)\)|经验|工作/i;

/** At most this many skills that only show what the work is; they are saved in every public job file. */
const MAX_PROOF = 10;
const countsAsSkill = (s: string, h: Hit) =>
  SKILL_TYPES.has(h.t) && !getConcept(h.id)?.soft && !negatedAt(s, h.start) && !notAnAskAt(s, h.start) && !softUse(s, h.start, h.end);
/** Work named by `Concept.proof` words, where no known ask, licence or field of study already uses the same words. */
function proofIds(s: string, used: Span[], shorts: ReadonlyMap<string, string>): string[] {
  return dictionaryHits(s, false, undefined, true, shorts)
    .filter((h) => countsAsSkill(s, h) && !used.some(([a, b]) => h.start < b && h.end > a))
    .map((h) => h.id);
}

/** The learner and the helper of a paper holder need none. */
const HELPS_THE_HOLDER = /\b(?:intern(?:ship)?|trainees?|apprentices?|assistants?|helpers?|juniors?|pelatih|pembantu|penolong|perantis|praktikal|coordinator|recruiter|trainer|lecturer)\b/i;

export function extractRequirements(input: ExtractInput): JobReqs {
  const text = String(input.description || '');
  const cc = String(input.cc || '').toUpperCase();
  const sentences = segment(text);
  const structured = hasHeadings(sentences);
  const names = companyNames(text);
  const shorts = explainedShorts(text);
  const out = new Map<string, Req>();
  const outKind = new Map<string, Sentence['kind']>();
  let group = 0;

  const add = (r: Req, kind?: Sentence['kind']) => {
    const prev = out.get(r.id);
    const prevKind = outKind.get(r.id);
    // Required beats preferred; among two required mentions, a req-section quote beats duty/none.
    if (!prev) {
      out.set(r.id, r);
      if (kind) outKind.set(r.id, kind);
    } else if ((prev.s === 'p' && r.s === 'r') || (prev.s === 'r' && r.s === 'r' && prevKind !== 'req' && kind === 'req')) {
      out.set(r.id, { ...r, g: prev.g ?? r.g });
      if (kind) outKind.set(r.id, kind);
    }
  };

  // Skills a duty line names ("Handle cashiering duties", "Maintain records in SAP") are what
  // the job does, not what the ad asks; they are read after the rest.
  const duties: Req[] = [];
  const proofs: string[] = [];
  const edu: Array<{ tier: number; q: string; s: Strength; alt: number[]; g?: number }> = [];
  const yrs: Array<{ n: number; q: string; s: Strength }> = [];

  for (const sen of readable(sentences, structured)) {
    const s = sen.text;
    const conditionsOnly = sen.kind === 'cond';
    const shouting = (s.match(/[A-Z]/g) || []).length > 0.7 * (s.match(/[A-Za-z]/g) || []).length;

    const taken: Span[] = [];
    const licences = conditionsOnly ? [] : licenceHits(s, cc);
    for (const lh of licences) taken.push([lh.start, lh.end]);

    const dictHits = dictionaryHits(s, shouting, names, false, shorts).filter((h) => !taken.some(([a, b]) => h.start < b && h.end > a));
    const hits = conditionsOnly ? dictHits : [...dictHits, ...coordinatedSkillHits(s, dictHits, taken)];
    const subjects = subjectSpans(s);
    const departments = departmentSpans(s);
    if (!conditionsOnly && !isOffer(s)) proofs.push(...proofIds(s, [...taken, ...subjects, ...hits.map((h) => [h.start, h.end] as Span)], shorts));
    // A duty-section line still asks for education unless it is a task ("Train staff with a diploma …" is rare).
    const eduHits = conditionsOnly || (sen.kind === 'duty' && DUTY_VERB.test(s)) ? [] : educationHits(s);
    const yearHits = conditionsOnly || !EXPERIENCE_CUE.test(s) ? [] : yearsHits(s);
    const kept: Hit[] = [];
    const offer = isOffer(s);
    for (const h of hits) {
      if (offer && SKILL_TYPES.has(h.t)) continue;
      if (getConcept(h.id)?.soft) continue;
      if (SKILL_TYPES.has(h.t) && (notAnAskAt(s, h.start) || softUse(s, h.start, h.end))) continue;
      if (conditionsOnly && h.t !== 'condition') continue;
      if (negatedAt(s, h.start)) continue;
      if (h.t === 'language' && !LANGUAGE_CUE.test(s) && !(sen.bullet && s.length < 40 && (sen.kind === 'req' || sen.kind === 'pref'))) continue;
      // A licence named without a class ("driving licence") is skipped when a class was read.
      if (h.t === 'licence' && taken.length) continue;
      // 'SPM / O Level / SKM Level 1 … or Equivalent' lists education alternatives, not a permit ask.
      if (h.id === 'permit:skm' && (eduHits.length > 1 || /\b(?:SPM|O[\s-]?Levels?|Diploma)\b/i.test(s))) continue;
      // "Degree in Computer Science, Information Technology" names a field of study.
      if (h.t === 'skill' && [...subjects, ...departments].some(([a, b]) => h.start >= a && h.end <= b)) continue;
      // A duty that mentions overtime ("Monitor staff schedules, overtime") is not a condition of the job.
      if (h.t === 'condition' && sen.kind === 'duty' && !CONDITION_CUE.test(s) && !DUTY_COND_ALLOWED.has(h.id)) continue;
      if (h.id === 'condition:shift' && (NOT_A_SHIFT.test(s) || ((sen.kind === 'duty' || sen.kind === 'none') && !SHIFT_PATTERN.test(s)))) continue;
      if (h.id === 'condition:night-shift' && /\b(?:join(?:ing)?|sign[- ]on|retention)\s+bonus\b/i.test(s)) continue;
      if (h.id === 'condition:night-shift' && DAY_OR_NIGHT.test(s) && CHOICE_CUE.test(s)) {
        kept.push({ ...h, id: 'condition:shift' });
        continue;
      }
      kept.push(h);
    }
    const night = sen.kind !== 'duty' ? overnight(s) : null;
    if (night && !kept.some((h) => h.id === 'condition:night-shift')) kept.push({ id: 'condition:night-shift', t: 'condition', start: night[0], end: night[1] });
    const nw = !offer ? NIGHT_WEEKEND_RE.exec(s) : null;
    if (nw && !negatedAt(s, nw.index)) {
      if (!kept.some((h) => h.id === 'condition:night-shift')) kept.push({ id: 'condition:night-shift', t: 'condition', start: nw.index, end: nw.index + nw[0].length });
      const wBlock = getConcept('condition:weekend')?.block;
      if (!kept.some((h) => h.id === 'condition:weekend') && !(wBlock?.some((b) => s.toLowerCase().includes(b)))) {
        kept.push({ id: 'condition:weekend', t: 'condition', start: nw.index, end: nw.index + nw[0].length });
      }
    }
    const dualShift = !offer && !NOT_A_SHIFT.test(s) ? DUAL_SHIFT_RE.exec(s) : null;
    if (dualShift && !negatedAt(s, dualShift.index) && !kept.some((h) => h.id === 'condition:shift' || h.id === 'condition:night-shift')) {
      kept.push({ id: 'condition:shift', t: 'condition', start: dualShift.index, end: dualShift.index + dualShift[0].length });
    }
    const trav = !offer ? TRAVEL_REQ_RE.exec(s) : null;
    const tBlock = getConcept('condition:travel')?.block;
    if (trav && !negatedAt(s, trav.index) && !TRAVEL_CONTEXT_BLOCK.test(s) && !(tBlock?.some((b) => s.toLowerCase().includes(b))) && !kept.some((h) => h.id === 'condition:travel')) {
      kept.push({ id: 'condition:travel', t: 'condition', start: trav.index, end: trav.index + trav[0].length });
    }
    if (!offer && sen.heading && /\btravel\b/i.test(sen.heading) && /\b(?:[1-9]\d|\d{3})\s*%/.test(s) && !negatedAt(s, 0) && !kept.some((h) => h.id === 'condition:travel')) {
      kept.push({ id: 'condition:travel', t: 'condition', start: 0, end: Math.min(s.length, 40) });
    }
    const lift = !offer ? liftWeightSpan(s) : null;
    if (lift && !negatedAt(s, lift[0]) && !kept.some((h) => h.id === 'condition:heavy-lifting')) {
      kept.push({ id: 'condition:heavy-lifting', t: 'condition', start: lift[0], end: lift[1] });
    }
    const stand = !offer ? STANDING_RE.exec(s) : null;
    if (stand && !negatedAt(s, stand.index) && !kept.some((h) => h.id === 'condition:standing')) {
      kept.push({ id: 'condition:standing', t: 'condition', start: stand.index, end: stand.index + stand[0].length });
    }
    const outd = !offer ? OUTDOOR_RE.exec(s) : null;
    if (outd && !negatedAt(s, outd.index) && !kept.some((h) => h.id === 'condition:outdoor')) {
      kept.push({ id: 'condition:outdoor', t: 'condition', start: outd.index, end: outd.index + outd[0].length });
    }
    const ot = !offer ? OT_LONG_HOURS_RE.exec(s) : null;
    if (ot && !negatedAt(s, ot.index) && !kept.some((h) => h.id === 'condition:overtime')) {
      kept.push({ id: 'condition:overtime', t: 'condition', start: ot.index, end: ot.index + ot[0].length });
    }
    if (!offer) {
      for (const [id, re] of EXTRA_COND) {
        const m = re.exec(s);
        if (m && !negatedAt(s, m.index) && !kept.some((h) => h.id === id)) kept.push({ id, t: 'condition', start: m.index, end: m.index + m[0].length });
      }
    }
    kept.sort((a, b) => a.start - b.start);
    // "Version control tools such as Git", "CAD software (AutoCAD)", "accounting software (e.g. Xero)":
    // strip generic umbrella categories, while keeping real concepts
    let strippedExplicitOffice = false;
    for (let i = kept.length - 2; i >= 0; i--) {
      const h = kept[i];
      if (!SKILL_TYPES.has(h.t)) continue;
      const explicitOffice = h.id === 'skill:microsoft-office' && /\b(?:ms|microsoft)\s+office\b/i.test(s.slice(h.start, h.end));
      if (h.id === 'skill:microsoft-office' && !explicitOffice && strippedExplicitOffice) {
        kept.splice(i, 1);
        continue;
      }
      const next = kept.slice(i + 1).find((x) => SKILL_TYPES.has(x.t) && (h.id !== 'skill:microsoft-office' || x.id !== 'skill:microsoft-office'));
      if (!next) continue;
      const gap = s.slice(h.end, next.start);
      const isExamples = EXAMPLES.test(gap);
      const isNonOfficeComputerList =
        h.id === 'skill:microsoft-office' &&
        !explicitOffice &&
        !next.id.startsWith('skill:microsoft-') &&
        gap.length <= 55 &&
        /^\s*,?\s*(?:including|such as|e\.?g\.?)\b/i.test(gap);
      if (!isExamples && !isNonOfficeComputerList) continue;
      const stripOffice =
        h.id === 'skill:microsoft-office' &&
        (!next.id.startsWith('skill:microsoft-') ||
          (!explicitOffice && /\b(?:e\.?g\.?|i\.?e\.?|such as)\b/i.test(gap)) ||
          (explicitOffice &&
            /\b(?:especially|particularly)\b/i.test(gap) &&
            !/\bword\b/i.test(s)));
      if (STRIP_BEFORE_EXAMPLES.has(h.id) || stripOffice) {
        if (explicitOffice && stripOffice) strippedExplicitOffice = true;
        kept.splice(i, 1);
      }
    }

    const spans: Span[] = [...taken, ...kept.map((h) => [h.start, h.end] as Span), ...eduHits.map((h) => [h.start, h.end] as Span), ...subjects];
    for (const lh of licences) {
      const strength = strengthAt(sen, lh.start, lh.end, spans);
      const g = lh.or && lh.ids.length > 1 ? ++group : undefined;
      for (const id of lh.ids) add({ t: 'licence', id, q: quoteAround(s, lh.start, lh.end), s: strength, ...(g ? { g } : {}), src: 'rule' }, sen.kind);
    }
    // Alternatives joined by "or" / "/" / "atau" inside one sentence share a group
    // ("English or Mandarin", "forklift or reach truck licence").
    const dutyOnly = isDutyOnly(sen);
    const orDegree = eduHits.some((h) => h.tier >= 2) && kept.some((h) => ACCOUNTING_BODY.has(h.id)) && DEGREE_OR_BODY.test(s) ? ++group : undefined;
    for (const run of alternativeRuns(s, kept)) {
      const or = run.length > 1 ? ++group : undefined;
      for (const h of run) {
        const g = orDegree && ACCOUNTING_BODY.has(h.id) ? orDegree : or;
        // "Mandarin is an advantage for serving Mandarin-speaking clients" names it twice and asks for it once.
        const wish = kept.some((o) => o.id === h.id && strengthAt(sen, o.start, o.end, spans) === 'p');
        const r: Req = { t: h.t, id: h.id, q: quoteAround(s, h.start, h.end), s: wish ? 'p' : strengthAt(sen, h.start, h.end, spans), ...(g ? { g } : {}), src: 'rule' };
        if (dutyOnly && (SKILL_TYPES.has(h.t) || (h.t === 'permit_cert' && DUTY_VERB.test(s)))) duties.push(r);
        else add(r, sen.kind);
      }
    }

    if (eduHits.length && !STUDY_PERK.test(s) && !(HOLDERS_WELCOME.test(s) && !/\b(?:required|must|min(?:imum|\.)?|at least)\b/i.test(s))) {
      // "SPM/PMR with a Certificate or Diploma": school is not all they ask.
      const named = /\bwith\s+(?:an?\s+)?(?:cert|dip|degree)/i.test(s) && eduHits.some((h) => h.tier >= 2) ? eduHits.filter((h) => h.tier) : eduHits;
      const low = named.reduce((a, b) => (b.tier < a.tier ? b : a));
      if (low.tier) {
      const want = strengthAt(sen, low.start, low.end, spans);
      // A list of levels ("Diploma or Degree", "Minimum Nitec / Diploma", "Bachelor's or Master's")
      // names every accepted level, one group; a level the line only
      // prefers ("Degree; a Master's is a plus") is not one of them. A "Graduate Diploma" is not the degree option.
      const alt = [...new Set(eduHits.filter((h) => !/graduate diploma/i.test(s.slice(h.start, h.end)) && strengthAt(sen, h.start, h.end, spans) === want).map((h) => h.tier))].sort();
      edu.push({ tier: low.tier, q: s, s: want, alt: alt.length ? alt : [low.tier], g: orDegree });
      }
      // "PMR or SPM": PMR will do, so SPM is named but never missing.
      else if (eduHits.some((h) => h.tier === 1) && !TAUGHT_LEVEL.test(s)) edu.push({ tier: 1, q: s, s: 'p', alt: [1] });
    }
    if (yearHits.length) {
      // "8–12 years in IT with at least 5 in cloud" asks for 8; "5 years with a Bachelor's or 3 with a Master's" for 3.
      // The "or" must lead into the other number ("… or 3 with a Master's"), not sit in a field list
      // ("6–7 years of advertising or media sales experience, including a minimum of 2 years …").
      const alternatives = yearHits.slice(1).some((h, k) => /\b(?:or|OR)\b[^.;,]{0,25}$/.test(s.slice(yearHits[k].end, h.start)));
      const pick = yearHits.reduce((a, b) => ((alternatives ? b.n < a.n : b.n > a.n) ? b : a));
      const freshAlt = /\b(?:or\s+(?:open\s+to\s+)?fresh(?:\s+grad(?:uate[ds]?)?s?|ers|ies)|(?:fresh\s+grad(?:uate[ds]?)?s?|freshers|freshies)\s+(?:(?:are|is|also|may|can|will be|with (?![\w ]*experience)[\w ]{3,30})\s+){0,3}(?:welcomed?|encouraged|considered|apply|accepted|ok))\b/i.test(s);
      yrs.push({ n: pick.n, q: s, s: freshAlt ? 'p' : strengthAt(sen, pick.start, pick.end, spans) });
    }
  }

  for (const s of looseDuties(sentences, structured)) {
    const taken = licenceHits(s, cc).map((l) => [l.start, l.end] as Span);
    const subjects = subjectSpans(s);
    const found = dictionaryHits(s, false, names, false, shorts).filter((h) => ![...taken, ...subjects].some(([a, b]) => h.start < b && h.end > a));
    for (const h of found) if (countsAsSkill(s, h)) proofs.push(h.id);
    proofs.push(...proofIds(s, [...taken, ...subjects, ...found.map((h) => [h.start, h.end] as Span)], shorts));
  }

  for (const r of duties) if (!out.has(r.id)) add({ ...r, s: 'p' });

  // Education: the lowest level any required line accepts; else the lowest preferred one.
  for (const want of ['r', 'p'] as const) {
    const list = edu.filter((e) => e.s === want);
    if (!list.length) continue;
    const low = list.reduce((a, b) => (b.tier < a.tier ? b : a));
    const g = low.g ?? (low.alt.length > 1 ? ++group : undefined);
    for (const tier of low.alt) add({ t: 'education', id: `education:${EDU_LEVEL[tier]}`, q: low.q, s: want, n: tier, ...(g ? { g } : {}), src: 'rule' });
    break;
  }
  // Years: the highest required number ("10+ years of marketing … 3+ years managing a budget" → 10).
  for (const want of ['r', 'p'] as const) {
    const list = yrs.filter((e) => e.s === want);
    if (!list.length) continue;
    const top = list.reduce((a, b) => (b.n > a.n ? b : a));
    add({ t: 'experience', id: 'experience:years', q: top.q, s: want, n: top.n, src: 'rule' });
    break;
  }

  // "Wireman PW4", "CHARGEMAN A4", "Registered Counsellor": the title asks for the paper, whether or not the text says it again.
  const title = String(input.title || '');
  if (!HELPS_THE_HOLDER.test(title)) {
    const named = dictionaryHits(title, false, names).filter((h) => h.t === 'permit_cert' && (POST_PAPERS.has(h.id) || /\b(?:must|wajib|mesti)\b/i.test(title)));
    const ids = [...new Set(named.map((h) => h.id))].filter((id) => !out.has(id));
    const g = ids.length > 1 ? ++group : undefined;
    if (ids.length && !named.some((h) => out.has(h.id))) for (const id of ids) add({ t: 'permit_cert', id, q: collapse(title), s: 'r', ...(g ? { g } : {}), src: 'rule' });
  }

  const r = [...out.values()].filter((x) => quoteInAd(x.q, `${title}\n${text}`));
  let c = text.length < 200 ? 0.2 : structured ? 0.85 : 0.55;
  if (!r.length) c = Math.min(c, 0.15);
  else if (r.length === 1) c = Math.min(c, 0.45);
  const work = [...new Set(proofs)].filter((id) => !out.has(id)).slice(0, MAX_PROOF);
  return { v: RULES_VERSION, r, ...(work.length ? { w: work.map((id) => id.replace(/^skill:/, '')).join(',') } : {}), l: adLanguage(text), c: Math.round(c * 100) / 100 };
}

const EDU_LEVEL = ['', 'high_school', 'diploma', 'bachelor', 'master', 'doctorate'];
