// Splits a job ad into trimmed substring sentences tagged by section (EN, MS, ZH).
// Only req, pref, duty, and unstructured (none) sentences emit general requirements; cond emits
// working conditions only; skip (about us, benefits, apply boilerplate) emits nothing.
export type SectionKind = 'req' | 'pref' | 'duty' | 'cond' | 'skip' | 'none';

export interface Sentence {
  text: string;
  kind: SectionKind;
  /** True when the line was a bullet or numbered item. */
  bullet: boolean;
  /** Cleaned section or inline-field heading active for this sentence, when present. */
  heading?: string;
  /** Recruiter / legal boilerplate (kind 'skip'); not a heading, so it does not make an ad structured. */
  boiler?: true;
}

const H = (words: string) => new RegExp(`^(?:${words})$`, 'i');

// Matches compound heading templates like "Required competencies and qualifications".
const TOPIC = String.raw`(?:competenc(?:y|ies)|skill[\s-]?sets?|skills?|qualifications?|certifications?|knowledge|requirements?|(?:work\s+)?experience|capabilit(?:y|ies)|abilit(?:y|ies)|attributes?|qualities|education|languages?)`;
const TOPICS = String.raw`${TOPIC}(?:\s*(?:,\s*(?:and\s+)?|&|\band\b|\/)\s*${TOPIC})*`;

// Tested against the heading text with bullets, markdown, numbering and a trailing colon removed.
const HEADINGS: Array<[SectionKind, RegExp]> = [
  ['pref', H(String.raw`(?:optional\s+${TOPICS}|${TOPICS}\s*\((?:preferred|nice[\s-]to[\s-]haves?|good[\s-]to[\s-]haves?|optional|bonus|added\s+advantages?|advantages?)[^)]*\)|preferred ${TOPICS}|bonus points? for|candidates? should preferably (?:possess|have)|${TOPICS}\s+(?:recommended|preferred)|what (?:makes|will make|would make) you stand out\??|(?:you(?:'|’)?ll|you will) stand out (?:if|with).*|preferred|desired|desirable|bonus|nice[\s-]to[\s-]haves?|good[\s-]to[\s-]haves?|plus(?:es)?|added advantages?|advantages?|preferred (?:qualifications?|skills?|requirements?|experience)|it(?:'|’)?s a plus if.*|bonus points?(?: if.*)?|kelebihan|diutamakan|加分项|优先条件|优先)`)],
  ['req', H(String.raw`required ${TOPICS}|required (?:technical|core|key|essential|functional|job|role|behavio?ural)\s+${TOPICS}|(?:key|core|technical|job|essential|mandatory|basic|relevant)\s+${TOPICS}|${TOPICS}(?:\s+(?:required|needed|you must have|we(?:'|’)?re looking for|we are looking for))?|(?:minimum|mandatory|basic|essential|key)\s+(?:job\s+)?requirements?(?:\s+and\s+knowledge)?|(?:the\s+)?(?:successful\s+|ideal\s+|right\s+|suitable\s+)?(?:applicants?|candidates?|individuals?|person)(?:\s+(?:profile|requirements?|(?:will|should|must) (?:have|be|possess)(?:\s+the\s+following(?:\s+\w+){0,2})?))?|(?:the\s+)?ideal candidate profile|qualifications? you must have|what you(?:'|’)?ll bring to (?:the|this|our) (?:role|team)|what you know|you should (?:have|be)(?:\s*\/\s*(?:have|be))?|you have the following.*|the experience we(?:'|’)?re looking.*|what (?:we(?:'|’)?re|we are) looking for\s*\(.*\)|kelayakan(?: dan kemahiran| yang diperlukan)?|syarat keperluan|(?:work|education|academic|technical|other|additional|specific)(?:\s*(?:\/|&|and)\s*(?:work|education|academic|technical|experience))?\s+requirements?|education|traits|what (?:will|do|should) you bring\??|(?:(?:job|key|minimum|basic|essential|role|position|candidate|general|our|the)\s+)?(?:requirements?(?:\s*\(jr\))?|qualifications?|criteria|specifications?)(?:\s*(?:&|and)\s*(?:qualifications?|requirements?|skills?|experience))?|requirements?\s*/\s*qualifications?|(?:skills?|experience)(?:\s*(?:&|and|/)\s*(?:qualifications?|experience|skills?|knowledge|attributes?))*(?: required)?|what (?:we(?:'|’)?re|we are) looking for|what we look for|who (?:you are|we(?:'|’)?re looking for|we are looking for)|about you|you (?:have|bring|are|will need)|what you(?:'|’)?ll (?:need|bring)|what you (?:need|bring|will need|should have)(?: to succeed)?|what (?:you need|it takes)(?: to succeed)?|(?:the )?ideal candidate|(?:the )?ideal candidate (?:will|should) have|candidate profile|must[\s-]haves?|to be successful.*|(?:are you|is this you)\??|your (?:profile|skills|experience|background)|(?:job )?specification|competenc(?:y|ies)|eligibility|syarat(?:[\s-]syarat)?(?: kelayakan| permohonan| am| jawatan)?|kelayakan(?: minimum| minima| akademik)?|kemahiran(?: yang)? diperlukan|keperluan(?: jawatan)?|ciri[\s-]ciri calon|kriteria|(?:requirements?|qualifications?) (?:of|for) (?:the|our|this|an?) .{2,50}|what .{0,40}\byou(?:(?:'|’)ll| will)? (?:need|bring|have)\b.*|任职要求|任职资格|岗位要求|职位要求|应聘要求|招聘要求|入职要求|聘请条件|要求|资格|条件`)],
  ['duty', H(String.raw`get to know the (?:role|job|position)|(?:responsibilities|duties) (?:of|for) (?:the|our|this|an?) .{2,50}|(?:a\s+)?(?:partial\s+)?list of (?:responsibilities|duties)(?: and (?:skills|requirements))?(?: includes?)?|(?:(?:job|key|main|primary|core|role|your|the)\s+)?(?:responsibilit(?:y|ies)|duties|tasks|accountabilit(?:y|ies))(?:\s*(?:&|and)\s*(?:duties|responsibilities|accountabilities))?|job (?:description(?:\s*\(jd\))?|scopes?|summary|purpose|overview)|scope(?: of (?:work|role|responsibilit(?:y|ies)))?|role(?: (?:description|overview|summary|purpose))?|the role|about the (?:role|job|position|opportunity)|position (?:summary|overview|description)|what you(?:'|’)?ll (?:do|be doing|work on)|what you will (?:do|be doing)|the (?:part|role) you(?:'|’)?ll play|the (?:part|role) you will play|your (?:role|mission|day|impact)|a day in (?:(?:the|a) )?life.*|in this role.*|key (?:result areas?|tasks|activities)|success measures(?:\s*\(kpis?\))?|tugas(?:an)?(?: dan tanggungjawab| utama)?|tanggungjawab(?: kerja| jawatan| utama| dan skop)?|skop (?:kerja|tugas)|deskripsi (?:kerja|jawatan)|bidang tugas|岗位职责|工作职责|工作内容|职位描述|工作范围|职责`)],
  ['cond', H(String.raw`job (?:details|info(?:rmation)?|highlights)|other information|additional information|maklumat (?:kerja|jawatan)|(?:working|work|office|operating|business) (?:hours?|days?|schedule|arrangement|location|environment|conditions?)|schedule|shift(?: pattern| schedule|s)?|job type|employment type|location|waktu (?:kerja|bekerja|operasi)|hari (?:kerja|bekerja)|lokasi(?: kerja)?|jenis pekerjaan|工作时间|上班时间|工作地点|工作地址|工作详情`)],
  ['skip', H(String.raw`get to know us(?: first)?!?|about(?: us| the company| the team| our company| the organi[sz]ation| [A-Z].{0,64})?|who we are|our (?:company|story|mission|values|culture|team|client|benefits?)|company (?:overview|description|profile|background)|(?:employee |our |the )?benefits?(?: (?:&|and) perks)?|perks(?: (?:&|and) benefits)?|what we offer|what(?:'|’)?s in it for you|why (?:join|work (?:with|for)) (?:us|our team|[A-Z][\w&]*)\??|why you(?:'|’)?ll love (?:it|working here)|compensation(?: (?:&|and) benefits)?|remuneration(?: package)?|salary(?: (?:&|and) benefits| package| range)?|we offer|our offer|rewards?|how to apply|to apply|application(?: process)?|interested\??|equal (?:employment )?opportunit(?:y|ies).*|eeo.*|diversity.*|privacy.*|disclaimer|note|important|faedah(?: dan kemudahan)?|kemudahan|ganjaran|gaji(?: dan faedah)?|elaun|tentang (?:kami|syarikat)|mengenai (?:kami|syarikat)|cara memohon|cara mohon|permohonan|福利(?:待遇)?|待遇|薪资|公司简介|关于我们|申请方式|联系方式`)],
];

/**
 * Headings employers write in their own words. Tested after HEADINGS, on the same cleaned text, so a
 * heading named above keeps its section.
 */
const MORE_HEADINGS: Array<[SectionKind, RegExp]> = [
  ['pref', H(String.raw`(?:how|what) (?:(?:would|will|can|could) )?(?:you|help you|make you|set you)(?: will| would| can)? (?:stand out|apart)|what sets you apart|.{0,40}\b(?:help|make|makes) you stand out|(?:it(?:'|’)?ll|it would|it will|would) be great if you(?: also)?(?: have| are)?|ideally,? you(?:'|’)?(?:ll| will)?(?: also)? have|(?:the following|these) (?:would|will|are|is)(?: be)?(?: an?)? (?:added )?(?:advantage(?:ous|s)?|preferred|desirable|plus)|kelebihan tambahan|ciri[\s-]ciri tambahan`)],
  ['skip', H(String.raw`kelebihan (?:bekerja|kerja) .+|kelebihan\s*(?:&|dan|\/)\s*(?:benefits?|faedah|pakej ganjaran|kemudahan)|what(?:'|’)?s (?:on offer|in it for you)\??|(?:what|here(?:'|’)?s what) (?:do )?we (?:can )?(?:provide|offer)(?: you)?\??|what you(?:(?:'|’)?ll| will| can)? (?:get|gain|enjoy|expect(?: from us)?|look forward to)(?: in return)?|(?:work|staff|job|other) (?:benefits?|benifits?|perks)|salary\s*(?:&|and|\/)\s*(?:benefits?|package|allowances?)|why (?:join|choose|apply)(?: us| now)?\??|(?:our |company |the |brand )?(?:mission|vision|values|core values|beliefs)(?: (?:&|and) (?:mission|vision|values))?|visi|misi|visi (?:&|dan) misi|next steps?|interview process|posting statement|closing statement|learning opportunities|career (?:development|growth|progression)(?: opportunities)?`)],
  ['duty', H(String.raw`job (?:descriptions?|scope|responsibilit(?:y|ies)|duties|functions?|objectives?)(?:\s*(?:&|and|\/)\s*(?:responsibilit(?:y|ies)|duties|scope))?|(?:your |key |main |the )?roles?\s*(?:&|and|\/)\s*responsibilit(?:y|ies)|(?:essential|additional|other|main|general|primary|principal|major|specific|daily|your key|your main|key job|overall job|functional|functional \(job|detailed|core job|ai) (?:duties|responsibilit(?:y|ies)|accountabilit(?:y|ies)|functions|tasks|objectives)\)?(?:\s*(?:&|and)\s*(?:duties|responsibilit(?:y|ies)|tasks))?|responsibilit(?:y|ies)\s*(?:&|and)\s*tasks|jobscope|what (?:will )?you(?:(?:'|’)?ll| will)? (?:do|own|deliver|be doing|be working on|work on|be responsible for)\??|(?:the )?(?:critical |key )?tasks you will perform|(?:your|the) (?:day[\s-]to[\s-]day|job|work)|work you(?:'|’)?ll do|make an impact by|your role as an? .{3,30}|your role[,:]? key responsibilities.*|key deliverables|skop (?:tugas|kerja)\s*(?:&|dan)\s*tanggungjawab|senarai tugas(?:an)?|role purpose|purpose of the (?:role|job)`)],
  ['req', H(String.raw`essentials?|required|mandatory|compulsory|(?:other |job )?pre[\s-]?requisites?|must[\s-]haves? .{0,25}|what makes you (?:a good fit|a great fit|successful)|to qualify for (?:the|this) (?:role|position|job),? you must have|.{0,40}\bminimum qualifications?|what are we looking for\??|(?:our|the|your) ideal (?:candidate|profile)|what we (?:need from you|look for in you|need|expect(?: from you)?)|(?:skills|attributes|skills and attributes|qualities|what you need) for success|what will make you (?:successful|a good fit)|qualities we value|the (?:kind of \w+ we want|talent)|your profile.*|what (?:qualifications|skills)(?: or (?:qualifications|skills))? should you (?:have|possess).*|you(?:(?:'|’)?ll| will) (?:thrive|succeed|be a (?:good|great) fit)(?: here| in this role)? if(?: you)?|profile|syarat[\s-]syarat .{3,30}|calon (?:yang )?(?:sesuai|ideal)`)],
];

/**
 * A heading made only of "good to have" words and topic words: "Desirable Skills & Experience", "Good-to-Have
 * Requirements", "Highly desirable / preferred", "Knowledge and skills (advantageous)". A list that also says
 * "required" or "essential" holds both kinds, and stays a requirement.
 */
const PREF_WORD = /^(?:desir(?:able|ables|ed)|advantage(?:s|ous)?|prefer(?:red|able|ably)|optional|bonus|plus(?:es)?|recommended|beneficial|nice-to-haves?|good-to-haves?)$/;
const PREF_FILL = /^(?:highly|strongly|strong|additional|added|other|further|also|but|not|mandatory|compulsory|required|essential|necessary|points?|the|our|your|an?|of|and|or|for|in|with|if|any|technical|professional|academic|soft|job|candidate(?:['’]?s)?|background|traits?|characteristics?|profile|description|skill-?sets?|sets?|skills?|competenc(?:y|ies)|qualifications?|certifications?|certificates?|licen[cs]es?|licensing|knowledge|requirements?|experiences?|capabilit(?:y|ies)|abilit(?:y|ies)|attributes?|qualities|quality|education|languages?|tools?|criteria)$/;
function preferenceHeading(h: string): boolean {
  const words = h
    .toLowerCase()
    .replace(/\b(nice|good)[\s-]+to[\s-]+(haves?)\b/g, '$1-to-$2')
    .split(/[\s/&,()+–—|]+|-(?!to-|have)/)
    .filter(Boolean);
  if (!words.length || words.length > 9 || !words.some((w) => PREF_WORD.test(w))) return false;
  if (!words.every((w) => PREF_WORD.test(w) || PREF_FILL.test(w))) return false;
  return !words.some((w, i) => /^(?:required|essential|mandatory|compulsory|necessary)$/.test(w) && words[i - 1] !== 'not');
}

const ONLY_LIST = /\b(?:desired|recommended)\b/i;

const BULLET = /^\s*(?:[-*•·–—▪▫■□►▻✓✔➢➤>○●◦]|\(?\d{1,2}[.)]|\(?[a-zA-Z][.)](?=\s))\s*/;
const HEADING_LEAD = /^(?:required|essential|key|core|technical|preferred|behavio?ural)\b/i;

function cleanHeading(line: string): string {
  let h = line.replace(BULLET, '').replace(/[*_#`]+/g, '').replace(/\s+/g, ' ').trim();
  h = h.replace(/^[[【]\s*(.*?)\s*[\]】]$/, '$1');
  return h.replace(/\s*[:：\-–—.]+\s*$/, '').trim();
}

const GLUED_HEADINGS: Record<string, SectionKind> = {
  ABOUTUS: 'skip',
  JOBSUMMARY: 'duty',
  KEYRESPONSIBILITIES: 'duty',
  ROLESANDRESPONSIBILITIES: 'duty',
  JOBREQUIREMENTS: 'req',
  PREFERREDPROFILE: 'pref',
  WORKINGHOURS: 'cond',
};

/** The section a line names, or null when the line is content. */
export function headingKind(line: string): SectionKind | null {
  const isBullet = BULLET.test(line);
  const raw = line
    .replace(BULLET, '')
    .replace(/[*_#`]+/g, '')
    // "💼 Your Role", "🌟 Good to have": the picture is not part of the name.
    .replace(/^[^\p{L}\p{N}([【]+|[\p{So}\p{Sk}\u200d\ufe0f]+\s*$/gu, '')
    .replace(/(\p{L})\(s\)/gu, '$1s')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFKC')
    .replace(/^[[【]\s*(.*?)\s*[\]】]$/, '$1');
  const colon = /[:：]\s*$/.test(raw);
  const h = raw.replace(/\s*[:：\-–—.]+\s*$/, '').trim();
  if (!h || h.length > 70) return null;
  if (Object.hasOwn(GLUED_HEADINGS, h.toUpperCase())) return GLUED_HEADINGS[h.toUpperCase()];
  // "Requirements | 任职要求", "Tanggungjawab / Responsibilities": the same heading in two languages.
  const names = [h, ...(/[|｜]|\p{Script=Han}/u.test(h) ? h.split(/\s*[|｜/()（）]\s*|\s+(?=\p{Script=Han})|(?<=\p{Script=Han})\s+/u).filter(Boolean) : [])];
  for (const name of names) {
    if (preferenceHeading(name)) return 'pref';
    for (const [kind, re] of HEADINGS) if (re.test(name)) return kind;
    if (isBullet && !colon) continue;
    for (const [kind, re] of MORE_HEADINGS) if (re.test(name)) return kind;
  }
  // "Technical / Professional Qualifications", "Behavioural & Service Skillsets": a short title that
  // ends in a requirement topic. Title Case, trailing colon, or an explicit heading lead word, with no
  // digits, so a bullet such as "Minimum 4 years of related experience" or "• PMP Certification" stays content.
  const words = h.split(/\s+/);
  const titleOrLead =
    words.every((w) => !/^\p{Ll}/u.test(w) || /^(?:and|or|of|in|for|the|a|an|&)$/.test(w)) ||
    (!isBullet && words.length <= 5 && HEADING_LEAD.test(h));
  if ((!isBullet || colon) && words.length <= 6 && !/\d/.test(h) && (colon || titleOrLead) && TOPIC_END.test(h)) return 'req';
  return null;
}
const TOPIC_END = new RegExp(String.raw`\b${TOPIC}$`, 'i');

/** One-line fields that state a requirement ("Education: SPM", "Language: Malay"). */
const REQ_FIELD = /^(?:education(?: level)?|qualifications?|academic qualifications?|pendidikan|tahap pendidikan|licen[cs]es?|lesen|languages?|bahasa|experience|years of experience|pengalaman|skills?|kemahiran|certifications?|学历|语言|经验|技能)$/i;

/** A heading at the start of a line with content after it: "Requirements: SPM, GDL licence". */
const INLINE_HEADING = /^\s*(?:[*_#]+\s*)?([^:：\n]{2,50}?)\s*(?:[*_]+\s*)?[:：]\s*(?=\S)/;

// Not after "e.g." / "i.e." / "etc." / "approx.": the list goes on.
/** "… are required.Good command of …": a sentence glued to the next one (case-sensitive, so "Pte.Ltd" stays). */
const GLUED_END = /(?<=[a-z]{3}[.!?])(?=[A-Z][a-z])/;
const SENTENCE_END = /(?<=[.!?;。；！？])(?<!\b(?:e\.g|i\.e|eg|ie|etc|approx|vs|no|incl|B\.S|M\.S|B\.A|M\.A|B\.E|M\.E|B\.Sc|M\.Sc|B\.Eng|M\.Eng|B\.Tech|M\.Tech|B\.Comp|M\.Comp|M\.Phil|B\.Com|LL\.B|Ph\.D)\.)\s+(?=\S)|\s+(?=•\s)/gi;

/**
 * Splits `text` (an ad's description) into tagged sentences. Lines before the first heading
 * are `none` when the ad has no headings, `skip`-like intro (`none` too, but callers filter
 * company sentences) otherwise.
 */
export function segment(text: string): Sentence[] {
  const out: Sentence[] = [];
  let kind: SectionKind = 'none';
  let heading = '';
  for (const rawLine of String(text || '').split(/\r?\n|\r/)) {
    let line = rawLine.trim();
    if (!line) continue;
    const whole = headingKind(line) ?? colonHeading(line);
    if (whole) {
      kind = whole;
      heading = cleanHeading(line);
      continue;
    }
    const inline = INLINE_HEADING.exec(line);
    let lineKind = kind;
    let lineHeading = heading;
    if (inline) {
      const inlineBullet = BULLET.test(inline[1]);
      const inlineLabel = inline[1].replace(BULLET, '').trim();
      const isReqField = REQ_FIELD.test(inlineLabel);
      // "Education: …" under "PREFERRED QUALIFICATIONS" is a field of that preferred list.
      const k = isReqField ? (kind === 'pref' ? 'pref' : 'req') : headingKind(inlineLabel);
      // "Note : Class 4 License must need" is an ask with a label in front, not a notice.
      if (k === 'skip' && /^(?:note|important)$/i.test(inlineLabel) && /\b(?:must|required|mandatory|licen[cs]e|need)\b/i.test(line.slice(inline[0].length))) {
        line = line.slice(inline[0].length).trim();
      } else if (k) {
        const ih = cleanHeading(inline[1]);
        // Inline metadata fields inside a cond block or bulleted sub-labels stay one-line
        // so they never promote a pref or duty section into req.
        if (inlineBullet && !isReqField) {
          lineKind = k === 'req' && (kind === 'pref' || kind === 'duty') ? kind : k;
          lineHeading = ih || heading;
        } else if (k === 'cond' || k === 'skip' || kind === 'cond') {
          lineKind = k;
          lineHeading = ih || heading;
        } else {
          kind = lineKind = k;
          heading = lineHeading = ih || heading;
        }
        line = line.slice(inline[0].length).trim();
      }
    }
    const bullet = BULLET.test(line);
    const body = line.replace(BULLET, '');
    for (const piece of body.split(SENTENCE_END).flatMap((p) => p.split(GLUED_END))) {
      const s = piece.replace(/^[•\s]+/, '').trim();
      if (s.length < 2) continue;
      if (BOILERPLATE.test(s) || companyLine(s)) out.push({ text: s, kind: 'skip', bullet, ...(lineHeading ? { heading: lineHeading } : {}), boiler: true });
      else out.push({ text: s, kind: lineKind, bullet, ...(lineHeading ? { heading: lineHeading } : {}) });
    }
  }
  tagLists(out);
  // "Desired Skills" beside "Requirements" is a wish list; on its own it is the ad's only list of asks.
  if (!out.some((x) => x.kind === 'req')) for (const x of out) if (x.kind === 'pref' && x.heading && ONLY_LIST.test(x.heading)) x.kind = 'req';
  return out;
}

// Eight or more consecutive bare 1-4 word bullets are treated as a broad tag list (preferred).
function tagLists(out: Sentence[]): void {
  const bare = (x: Sentence) => x.bullet && (x.kind === 'req' || x.kind === 'none') && /^[\p{Lu}(][^.:;!?]*;?$/u.test(x.text) && x.text.split(/\s+/).length <= 4;
  for (let i = 0; i < out.length; ) {
    let j = i;
    while (j < out.length && bare(out[j])) j++;
    if (j - i >= 8) for (let k = i; k < j; k++) out[k].kind = 'pref';
    i = Math.max(j, i + 1);
  }
}

/**
 * A short line ending in ":" that no heading rule names: "What you need to have:" (req),
 * "We will count on you to:" (duty), "Why join our team:" (skip). Field lines with a value
 * after the colon never get here.
 */
export function colonHeading(line: string): SectionKind | null {
  const h = line.replace(BULLET, '').replace(/[*_#`]+/g, '').trim();
  // "Candidates with any of the following training are preferred:" opens a preferred list.
  if (/[:：]$/.test(h) && h.length <= 100 && /\b(?:preferred|preferably|an? (?:added )?advantage|a plus|bonus|nice to have|good to have)\b/i.test(h)) return 'pref';
  if (!/[:：]$/.test(h) || h.length > 60) return null;
  if (/\bwhy\b|\b(?:we|what we) offer\b|\bbenefits?\b|\bperks\b/i.test(h)) return 'skip';
  if (/\bservices?\s+required\b/i.test(h)) return 'duty';
  if (!BULLET.test(line) && !/\d/.test(h) && /\b(?:need|must|should|have|bring|looking for|requir\w*|qualifi\w*|skills?|experience|expect from you)\b/i.test(h)) return 'req';
  if (!/\d/.test(h) && /\b(?:count on you|you(?:'|’)?ll|you will|do|doing|responsib\w*|duties|tasks|key performance indicators(?:\s*\(kpis?\))?)\b/i.test(h)) return 'duty';
  return null;
}

// Recruiter, EA licence, PDPA/privacy, AI-screening, EEO, and apply boilerplate.
const BOILERPLATE = new RegExp(
  [
    String.raw`\bEA\s*(?:Licen[cs]e|Lic\.?|No\.?|Reg(?:istration)?\.?|Personnel)\b`,
    String.raw`\b(?:Registration|Reg\.?|CEI|Licen[cs]e)\s*No\.?\s*[:.]?\s*R?\d`,
    String.raw`\b\d{2}[CS]\d{4}\b`,
    String.raw`\(R\d{6,9}\)|\bR\d{7,9}\b`,
    String.raw`\bpersonal (?:data|information)\b|\bPDPA\b|\be2i\b|\bdata protection\b|\bprivacy (?:policy|notice|statement)\b|\bsocial security number\b|\b(?:licen[cs]e|passport) (?:number|information)\b|\baccommodations? (?:needed|requests?)\b|\breasonable accommodation|个人资料数据|个人隐私保护`,
    String.raw`\bwe may use (?:artificial intelligence|AI)\b|\brecruitment (?:and hiring |& hiring )?(?:process|services|scams?|purposes|partners|agenc\w*|fees?|communications?)\b|\bplacement services\b|\brecruitment technolog|\bduring the recruitment and selection\b|\bpurposes? of recruitment and\b|\b(?:let|contact|inform|by) our recruitment team\b|\b(?:purposes? of|technologies (?:to|that) support our) recruitment\b|\breplace human judge?ment\b|\bsupport parts of the (?:hiring|recruitment)|\bis not appreciated\b|\bautomated employment decision\b|\bAEDT\b|\blegitimate (?:recruitment|job offers?|communications?)\b|\bofficial [\w\s]{0,30}channels\b|\bsign up\b[^.;]{0,60}\b(?:jobs?|alerts?|info|newsletter|career tips)\b`,
    String.raw`\bequal (?:employment )?opportunit|\bnon-?discriminat|\bTripartite Guidelines\b|\bFair Employment\b|\bregardless of (?:age|race|gender|religion)`,
    String.raw`\b(?:send|email|e-mail|submit|forward|whatsapp|attach)\b[^.;]{0,40}\b(?:resume|résumé|cv|application)s?\b|\b(?:resume|cv)\b[^.;]{0,40}\b(?:to|at)\s+\S+@|\binterested (?:applicants|candidates|parties)\b|\bonly shortlisted\b|\bclick (?:on )?(?:the )?["“]?apply|\bapply (?:now|today|online|via|through|here)\b`,
    String.raw`\b(?:criminal|background|police)\s+(?:record\s+|history\s+)?checks?\b.{0,60}\breferences?\b|\b(?:vetting|safeguarding|pre-employment) (?:procedures?|checks?|screening)\b`,
    String.raw`\bwalking distance\b|\b(?:near|nearby|next to|close to|beside|minutes? (?:walk )?from)\s+(?:the\s+)?(?:MRT|LRT|bus (?:stop|interchange))`,
  ].join('|'),
  'i'
);

const COMPANY_SUFFIX = /\b(?:Pte\.?\s*Ltd|Sdn\.?\s*Bhd|Berhad|PLT|LLP|Pte|Ltd|Inc|PAC)\b\.?/;
const ASKS = /\b(?:must|able|ability|experience|require|knowledge|skills?|proficien|familiar|candidates?|you)\b/i;
// Short line that only names a company entity ("Acme Staffing Pte Ltd (Healthcare)").
function companyLine(s: string): boolean {
  if (/^(?!(?:you|we|this|the role|candidates?)\b)[^.;,]{2,60}?\b(?:is|are)\s+(?:proudly\s+)?(?:(?:the|an?)\s+|one of\s+(?:the\s+)?)(?:[\w'’-]+\s+){0,3}?(?:leading|largest|premier|foremost|fastest[\s-]growing|world-class)\b/i.test(s) && !ASKS.test(s)) return true;
  return s.length <= 100 && COMPANY_SUFFIX.test(s) && !ASKS.test(s);
}

/** True when any heading was found (the ad is structured). */
export function hasHeadings(sentences: Sentence[]): boolean {
  return sentences.some((s) => s.kind !== 'none' && !s.boiler);
}
