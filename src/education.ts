// Maps candidate education levels (ISCED 2011 plus MY/SG national exams) to tiers 0-5:
// 1 = secondary / pre-u / vocational, 2 = diploma, 3 = bachelor's, 4 = master's, 5 = doctorate.

export interface EducationLevelOption {
  value: string;
  tier: number;
}

export const EDUCATION_LEVEL_OPTIONS: readonly EducationLevelOption[] = [
  { value: 'No Formal Education', tier: 0 },
  { value: 'Primary School (UPSR / PSLE)', tier: 0 },
  { value: 'Lower Secondary (PT3 / PMR)', tier: 0 },
  { value: 'High School Diploma', tier: 1 },
  { value: 'Malaysian Certificate of Education (SPM)', tier: 1 },
  { value: 'O-Level / IGCSE / GCSE', tier: 1 },
  { value: 'GCE N-Level', tier: 1 },
  { value: 'Unified Examination Certificate (UEC)', tier: 1 },
  { value: 'Malaysian Higher School Certificate (STPM)', tier: 1 },
  { value: 'A-Level', tier: 1 },
  { value: 'International Baccalaureate (IB) Diploma', tier: 1 },
  { value: 'Foundation / Matriculation', tier: 1 },
  { value: 'Malaysian Skills Certificate (SKM Level 1-3)', tier: 1 },
  { value: 'ITE Nitec / Higher Nitec', tier: 1 },
  { value: 'WSQ Certificate', tier: 1 },
  { value: 'Vocational / Skills Certificate', tier: 1 },
  { value: 'Diploma / Associate Degree', tier: 2 },
  { value: 'Polytechnic Diploma', tier: 2 },
  { value: 'ITE Diploma', tier: 2 },
  { value: 'Malaysian Skills Diploma (DKM / DLKM / DVM)', tier: 2 },
  { value: 'WSQ Diploma / Specialist Diploma', tier: 2 },
  { value: 'Advanced / Higher National Diploma', tier: 2 },
  { value: "Bachelor's Degree", tier: 3 },
  { value: 'Postgraduate Certificate / Diploma', tier: 3 },
  { value: "Master's Degree", tier: 4 },
  { value: 'Doctorate (PhD)', tier: 5 },
  { value: 'Professional Certification', tier: 0 },
  { value: 'Micro-credential / Short Course', tier: 0 },
];

const TIER_BY_VALUE = new Map(EDUCATION_LEVEL_OPTIONS.map((o) => [o.value.toLowerCase(), o.tier]));

const TIER_LABELS: Record<number, string> = {
  1: 'Secondary school',
  2: 'Diploma',
  3: "Bachelor's Degree",
  4: "Master's Degree",
  5: 'Doctorate / PhD',
};

const DOCTORATE_RE = /\b(ph\.?d|doctorate|doctoral|d\.?phil|ed\.?d|md\b|m\.?d\.)\b/i;
const MASTER_RE = /\b(master'?s?|m\.?sc|m\.?eng|m\.?a\.?\b|mba|m\.?phil|postgraduate|post-grad|sarjana(?!\s+muda))\b/i;
const MASTER_FALSE_POSITIVE = /\b(scrum\s+master|master\s+data|master\s+of\s+ceremon|webmaster|postmaster|master\s+plan|mastery|mastering|mastered|master\s+class|masterclass|master\s+schedule|master\s+list)\b/i;
const BACHELOR_RE = /\b(bachelor'?s?|b\.?sc|b\.?eng|b\.?a\.?\b|b\.?tech|b\.?comp|b\.?biz|b\.?bus|b\.?comm|b\.?acc|b\.?it|llb|b\.?pharm|mbbs|bds|doctor\s+of\s+(?:veterinary|medicine|dental)|honours|honors|undergraduate|ijazah|sarjana\s+muda|degree)\b/i;
const DIPLOMA_RE = /\b(diploma|associate'?s?\s+degree|hnd|advanced\s+diploma|polytechnic|dkm|dlkm|dvm)\b/i;
const HIGH_SCHOOL_RE = /\b(spm|stpm|o[\s-]?level|a[\s-]?level|n[\s-]?level|igcse|gcse|uec|high\s+school|secondary\s+school|skm|nitec|wsq|sijil|matriculation|foundation|vocational)\b/i;

export function educationLevelTier(level: unknown): number | null {
  const t = TIER_BY_VALUE.get(String(level ?? '').trim().toLowerCase());
  return t === undefined ? null : t;
}

function tierFromText(text: string): number {
  const s = text.toLowerCase();
  if (DOCTORATE_RE.test(s)) return 5;
  if (MASTER_RE.test(s) && !MASTER_FALSE_POSITIVE.test(s)) return 4;
  if (BACHELOR_RE.test(s)) return 3;
  if (DIPLOMA_RE.test(s)) return 2;
  if (HIGH_SCHOOL_RE.test(s)) return 1;
  return 0;
}

export interface EducationEntry {
  level?: unknown;
  degree?: unknown;
}

/** Resolve the candidate's highest education tier (0-5) and label. */
export function getCandidateEducationTier(
  educationText = '',
  educationList: EducationEntry[] = []
): [number, string] {
  let bestTier = 0;
  let bestLabel = 'None specified';
  let structuredLevel = false;

  // Exact option names win over regexes so "High School Diploma" stays tier 1 and "Postgraduate Diploma" stays tier 3.
  if (Array.isArray(educationList)) {
    for (const entry of educationList) {
      if (!entry || typeof entry !== 'object') continue;
      const exactTier = educationLevelTier(entry.level || entry.degree);
      if (exactTier !== null) {
        structuredLevel = true;
        if (exactTier > bestTier) {
          bestTier = exactTier;
          bestLabel = TIER_LABELS[exactTier] || bestLabel;
        }
        continue;
      }
      const t = tierFromText(String(entry.level || entry.degree || ''));
      if (t > bestTier) {
        bestTier = t;
        bestLabel = TIER_LABELS[t] || bestLabel;
      }
    }
  }

  if (educationText && bestTier < 3 && !structuredLevel) {
    const t = tierFromText(educationText);
    if (t > bestTier) {
      bestTier = t;
      bestLabel = TIER_LABELS[t] || bestLabel;
    }
  }

  return [bestTier, bestLabel];
}
