/**
 * Job family classifier based on job titles.
 * First match wins, so specific families go before broad ones.
 * "management / professional" is the catch-all for office titles that name a level but not a field.
 */
export const FAMILIES: Array<[string, RegExp]> = [
  ['driver / delivery', /\b((?<!(?:value|growth|business|key|cost|revenue|profit|performance|strategic)\s)drivers?|pemandu|lorry|truck|courier|rider|despatch|dispatch\w*|chauffeur|(?<!(?:service|project|program|programme|product|software|it|hr|cloud|solution|solutions|application|client|customer|global|business)\s)delivery(?!\s+(?:manager|lead|director|head|consultant|engineer|specialist|executive|analyst|coordinator|officer|associate|partner|support|operations|excellence))|van(?=\s+(?:driver|sales|delivery)\b)|delivery\s+van|trailer|prime mover|bus captain|cargo)\b/i],
  ['forklift / warehouse', /\b(forklift|warehouse|storekeeper|store ?keeper|pickers?|packers?|packing|pick(?:ing)?\s+team|stor|reach truck|logistics assistant|forwarding\s+logistics|freight\s+forwarding|distribution\s+(?:cent(?:re|er)|worker|assistant|operator|associate|clerk|team)|inventory|stock|material handler|general worker|wholesale\s+worker|loaders?|movers?|buruh|pekerja am|linen runner)\b/i],
  ['production / factory', /\b(operators?|production|technicians?|assemblers?|machinists?|cnc|maintenance|welders?|welding|fitters?|factory|kilang|fabricat\w*|mechanics?|mekanik|boilerman|boiler\s+operator|tooling|moulding|molding|line leader|qc inspector|inspectors?|installers?|sample\s+catcher|tukang|pekerja)\b/i],
  ['construction / trades', /\b(electricians?|plumbers?|carpenters?|site supervisors?|site leaders?|construction|foreman|mason|painters?|wireman|chargeman|pendawai\w*|elektrik\w*|aircond|quantity surveyor|surveyors?|draughts\w*|draftsman|drafter|scaffold\w*|safety (?:officer|coordinator)|wsho?|hse|ehs|shes|m&e|mep|bim|tiler|steel|(?<!(?:solutions?|software|cloud|data|enterprise|security|technical|systems?|it|network|platform|integration)\s)architect\w*|archi|interior design\w*|civil|superintendent|arborist)\b/i],
  ['retail / cashier', /\b(cashiers?|juruwang|retails?|sales assistant|store assistant|shop assistant|merchandisers?|promoters?|crew|sales advisor|beauty advisor|beauty expert|client advisor|store manager|outlet|boutique|sales associate|store associate|shopping\s+cent(?:re|er))\b/i],
  ['F&B / kitchen', /\b(cooks?|chefs?|kitchen|baristas?|waiters?|waitress|food server|f&b|food|restaurant|restoran|bakers?|bakery|pastry|dishwasher|steward|bartender|mixologist|cafe|commis|captain|service crew|banquet\w*|pembancuh(?:\s+air)?)\b/i],
  ['hospitality / cleaning / security', /\b(housekeep\w*|cleaners?|cleaning|cleansing|sanitarian|pembersih|pencucian|security|guards?|lifeguards?|patrol\w*|peronda|police|receptionist|front desk|front office|concierge|hotel|janitor|guest|room attendant|attendants?|bellman|spa|therapist|beautician|hair ?stylist|barber|manicurist|reflexologist|reservations?)\b/i],
  ['agriculture', /\b(farm\w*|plantation|estate|agri\w*|harvesters?|gardeners?|landscap\w*|horticult\w*|livestock|fisher\w*|aquacult\w*|oil palm|sawit|penyabit|mill)\b/i],
  ['healthcare', /\b(nurses?|nursing|doctors?|physicians?|pharmac\w*|clinic\w*|medical|physio\w*|dental|dentist|caregivers?|healthcare|health|radiograph\w*|audiolog\w*|optician|patient|hospital|optometr\w*|psycholog\w*|dietitian|sonograph\w*|laborator\w*|phlebotomist|locum|cra|biomed\w*|biolog\w*|biotechnolog\w*|chemist|social worker|aide)\b/i],
  ['education', /\b(teachers?|teaching|tutors?|lecturers?|educators?|educarer|instructors?|professor|preschool|childcare|infant|kindergarten|pengasuh|taska|tadika|trainers?|coach|principal|academic|curriculum|school|education|houseparent|youth|research (?:fellow|assistant|associate)|researcher|postdoc\w*)\b/i],
  ['customer service', /\b(customer service|customer care|call centre|call center|customer support|contact centre|telesales|telemarketer|customer experience|cx|helpdesk|help desk|service desk|customer success|interpreter|translator)\b/i],
  ['finance / accounting', /\b(accountants?|accounting|accounts|accounts?\s+(?:assistant|executive|officer|clerk|associate|junior)|finance|financial|audit\w*|tax|payroll|treasury|credit|actuar\w*|bank\w*|investment|fund|risk|compliance|aml|kyc|wealth|insurance|underwrit\w*|claims|loan|(?<!(?:document|quality|production|traffic|inventory|stock|air|pest|flight|material|safety|site)\s)controller|billing|invoic\w*|collection|trader|broker|investigator|record-to-report|\brtr\b|regulatory reporting|payments?\s*(?:&|and)\s*settlements?|settlements?\s+(?:officer|analyst|specialist|executive)|budget\s*(?:&|and)\s*cost|cost analyst|forensic|financing)\b/i],
  ['HR / admin', /\b(?:hr|human resource\w*|human capital|recruit\w*|talent|compensation\s*(?:&|and)\s*benefits|learning\s*(?:&|and)\s*development|employee benefits|contracts?\s+(?:specialist|manager|management|executive|administrator)|(?<!(?:server|system|systems|database|network|it|linux|windows|sap|salesforce)\s)admin\w*|clerks?|secretary|office|executive assistant|personal assistant|receptionist|data entry|document\w*|people|procurement|purchas\w*|buyers?|legal|paralegal|lawyer|pembantu|pegawai)\b|\bpt\s*\(p\/o\)/i],
  ['sales / marketing', /\b(sales|marketing|business development|bd|account manager|account executive|brand|seo|sem|social media|copywriter|content|digital|e-?commerce|growth|partnership\w*|communications?|pr|public relations|media|creative|graphic|multimedia|\bcrm\b|commercial leasing|fashion\s+design\w*|(?<!(?:mechanical|electrical|civil|structural|interior|pcb|ic|cad|hardware|tooling|process|ux|ui|product|landscape|fashion|floral|jewellery|jewelry)\s)designer|video|photograph\w*|merchandis\w*|key account|relationship manager|real estate|property|ambassador|events?|(?:live|livestream|stream|event|show|tv|podcast|brand|social\s+media)\s+host|host\s+live|presenter|producer|artiste?|game\s+(?:marketing|designer|producer|community|publishing))\b/i],
  ['tech / software / data', /\b(software|developers?|programmers?|devops|data|cloud|it|network\w*|cyber\w*|security (?:analyst|engineer)|frontend|front-end|backend|back-end|full ?stack|sre|qa|(?:software|qa|automation|performance|security|penetration|manual|uat|integration|system)\s+test\w*|qa\s+tester|software\s+tester|machine learning|ml|ai|platform|infrastructure|system\w* (?:engineer|admin\w*|analyst)|database|dba|sap|erp|salesforce|product (?:manager|owner|designer)|ux|ui|scrum|analytics|bi|java|python|\.net|android|ios|web|mobile|laravel|metrology|(?:solutions?|software|cloud|data|enterprise|security|technical|systems?|it|network|platform|integration)\s+architect\w*|(?:data|ml|ai|machine\s+learning|computer|applied|decision)\s+scientist|(?:linux|windows|sql|web|cloud|application|mail|database|it)\s+server\w*|server\s+(?:admin\w*|engineer|support|technician|operator))\b/i],
  ['engineering (non-software)', /\b(mechanical|electrical|electronic\w*|chemical|process|quality|qa\/qc|manufacturing|hardware|design engineer|eng(?:i)?neer\w*|r&d|project engineer|(?:production|manufacturing|maintenance|plant)\s+(?:planner|planning|scheduler)|automation|semiconductor|facilit\w*|marine|aviation|aircraft|technologist)\b/i],
  ['management / professional', /\b(managers?|mgr|directors?|head|lead|leader|vp|avp|vice president|chief|ceo|cfo|cto|coo|general manager|gm|partner|president|associate director|supervisors?|executives?|officers?|specialists?|analysts?|consultants?|associates?|assistants?|coordinators?|advisors?|strategists?|experts?|representatives?|agents?|staff|intern\w*|trainees?|graduates?|students?|prot[eé]g[eé]|mystep|sl1m|sgunited|pengurus|penolong|penyelia|schedulers?|operations?|business\s+solution\w*)\b/i],
];

export type Family = string;

/**
 * Short acronyms that are also plain words ("Turn 'I'll Try' Into 'I Did It'" is not an IT job).
 * Only the capitalised form counts as the field; "It", "it", "Pr", "Hr" are dropped before the rules run.
 */
const ACRONYM_WORDS = /\b(it|ai|bi|pr|hr|qa|ui|ux|ml|bd|cx|sre|gm|dba|cra|sem|seo|bim|mep|aml|kyc)\b/gi;
export const plainWords = (text: string): string => (text || '').replace(ACRONYM_WORDS, (m) => (m === m.toUpperCase() ? m : ' '));
export const OTHER_FAMILY = 'other';

/** The job family for a title ("other" when no rule matches). */
export function familyOf(title: string): Family {
  const t = plainWords(title);
  return (FAMILIES.find(([, re]) => re.test(t)) || [OTHER_FAMILY])[0];
}

/**
 * Every family a title fits: "Admin Assistant (F&B)" is both HR / admin and F&B.
 * The catch-all "management / professional" is returned only when nothing else fits.
 */
export function familiesOf(text: string): Family[] {
  const t = plainWords(text);
  const all = FAMILIES.filter(([, re]) => re.test(t)).map(([f]) => f);
  const specific = all.filter((f) => f !== CATCH_ALL);
  return specific.length ? specific : all;
}

export const CATCH_ALL = 'management / professional';
