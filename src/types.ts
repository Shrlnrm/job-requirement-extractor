export type ReqType = 'skill' | 'tool' | 'licence' | 'permit_cert' | 'language' | 'education' | 'experience' | 'condition';

// Required ('r') or preferred ('p').
export type Strength = 'r' | 'p';

export type ReqSource = 'rule' | 'span' | 'llm';

export interface Req {
  t: ReqType;
  // Concept id from the loaded taxonomy, or `x:<slug>` for unlinked items.
  id: string;
  // Verbatim phrase from the ad (whitespace-collapsed).
  q: string;
  s: Strength;
  // OR-group id: items sharing a group number are alternatives ("B2 or D licence").
  g?: number;
  // Minimum years (experience) or education tier 1-5 (education).
  n?: number;
  // Display label for unlinked items (`x:` prefix).
  x?: string;
  src?: ReqSource;
}

export interface JobReqs {
  v: number;
  r: Req[];
  l: 'en' | 'ms' | 'zh' | 'mixed';
  // Confidence in [0, 1] based on detected headings and text length.
  c: number;
  o?: string;
}

export const REQ_TYPE_LABELS: Record<ReqType, string> = {
  skill: 'Skills',
  tool: 'Tools',
  licence: 'Driving licence',
  permit_cert: 'Permits & certificates',
  language: 'Languages',
  education: 'Education',
  experience: 'Experience',
  condition: 'Working conditions',
};

export const FACTUAL_TYPES: ReadonlySet<ReqType> = new Set(['licence', 'permit_cert', 'language', 'education', 'experience']);
