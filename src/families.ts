// Title-based job family classifier. Specific families run first; management/professional
// is the catch-all for generic office titles.
export const FAMILIES: Array<[string, RegExp]> = [
  ['driver / delivery', /\b((?<!(?:value|growth|business|key|cost|revenue|profit|performance|strategic)\s)drivers?|pemandu|lorry|truck|courier|rider|despatch|dispatch|chauffeur|(?<!(?:service|project|program|programme|product|software|it|hr|cloud|solution|solutions|application|client|customer|global|business)\s)delivery(?!\s+(?:manager|lead|director|head|consultant|engineer|specialist|executive|analyst|coordinator|officer|associate|partner|support|operations|excellence))|van(?=\s+(?:driver|sales|delivery)\b)|delivery\s+van|trailer|prime mover|bus captain|cargo)\b/i],
  ['forklift / warehouse', /\b(forklift|warehouse|storekeeper|store ?keeper|picker|packer|packing|stor|reach truck|logistics assistant|inventory|stock|material handler|general worker|loader|mover|buruh|pekerja am|linen runner)\b/i],
  ['production / factory', /\b(operator|production|technician|assembler|machinist|cnc|maintenance|welder|welding|fitter|factory|kilang|fabricat\w*|mechanic|tooling|moulding|molding|line leader|qc inspector|inspector|installer|tukang|pekerja)\b/i],
  ['construction / trades', /\b(electrician|plumber|carpenter|site supervisor|site leader|construction|foreman|mason|painter|wireman|chargeman|aircond|quantity surveyor|surveyor|draughts\w*|draftsman|drafter|scaffold\w*|safety (?:officer|coordinator)|wsho?|hse|ehs|shes|m&e|mep|bim|tiler|steel|(?<!(?:solutions?|software|cloud|data|enterprise|security|technical|systems?|it|network|platform|integration)\s)architect\w*|archi|interior design\w*|civil|superintendent|arborist)\b/i],
  ['retail / cashier', /\b(cashier|juruwang|retail|sales assistant|store assistant|shop assistant|merchandiser|promoter|crew|sales advisor|beauty advisor|beauty expert|client advisor|store manager|outlet|boutique|sales associate|store associate)\b/i],
  ['F&B / kitchen', /\b(cook|chef|kitchen|barista|waiter|waitress|food server|f&b|food|restaurant|restoran|baker|bakery|pastry|dishwasher|steward|bartender|mixologist|cafe|commis|captain|service crew|banquet\w*)\b/i],
  ['hospitality / cleaning / security', /\b(housekeep\w*|cleaner|cleaning|pembersih|pencucian|security|guard|receptionist|front desk|front office|concierge|hotel|janitor|guest|room attendant|attendant|bellman|spa|therapist|beautician|hair ?stylist|barber|manicurist|reflexologist|reservations?)\b/i],
  ['agriculture', /\b(farm\w*|plantation|estate|agri\w*|harvesters?|gardener|landscap\w*|horticult\w*|livestock|fisher\w*|aquacult\w*|oil palm|mill)\b/i],
  ['healthcare', /\b(nurses?|nursing|doctor|physician|pharmac\w*|clinic\w*|medical|physio\w*|dental|dentist|caregiver|healthcare|health|radiograph\w*|patient|hospital|optometr\w*|psycholog\w*|dietitian|sonograph\w*|laborator\w*|phlebotomist|locum|cra|biomed\w*|biolog\w*|biotechnolog\w*|chemist|social worker|aide)\b/i],
  ['education', /\b(teachers?|teaching|tutors?|lecturer|educator|educarer|instructor|professor|preschool|childcare|infant|kindergarten|trainer|coach|principal|academic|curriculum|school|education|houseparent|youth|research (?:fellow|assistant|associate)|researcher|postdoc\w*)\b/i],
  ['customer service', /\b(customer service|customer care|call centre|call center|customer support|contact centre|telesales|telemarketer|customer experience|cx|helpdesk|help desk|service desk|customer success|interpreter|translator)\b/i],
  ['finance / accounting', /\b(accountant|accounting|accounts|accounts?\s+(?:assistant|executive|officer|clerk|associate|junior)|finance|financial|audit\w*|tax|payroll|treasury|credit|actuar\w*|bank\w*|investment|fund|risk|compliance|aml|kyc|wealth|insurance|underwrit\w*|claims|loan|(?<!(?:document|quality|production|traffic|inventory|stock|air|pest|flight|material|safety|site)\s)controller|billing|invoic\w*|collection|trader|broker|investigator|record-to-report|\brtr\b|regulatory reporting|payments?\s*(?:&|and)\s*settlements?|settlements?\s+(?:officer|analyst|specialist|executive)|budget\s*(?:&|and)\s*cost|cost analyst|forensic|financing)\b/i],
  ['HR / admin', /\b(hr|human resource\w*|recruit\w*|talent|compensation\s*(?:&|and)\s*benefits|learning\s*(?:&|and)\s*development|employee benefits|contracts?\s+(?:specialist|manager|management|executive|administrator)|(?<!(?:server|system|systems|database|network|it|linux|windows|sap|salesforce)\s)admin\w*|clerk|secretary|office|executive assistant|personal assistant|receptionist|data entry|document\w*|people|procurement|purchas\w*|buyer|legal|paralegal|lawyer|pembantu|pegawai)\b/i],
  ['sales / marketing', /\b(sales|marketing|business development|bd|account manager|account executive|brand|seo|sem|social media|copywriter|content|digital|e-?commerce|growth|partnership\w*|communications?|pr|public relations|media|creative|graphic|multimedia|\bcrm\b|commercial leasing|(?<!(?:mechanical|electrical|civil|structural|interior|pcb|ic|cad|hardware|tooling|process|ux|ui|product|landscape|fashion|floral|jewellery|jewelry)\s)designer|video|photograph\w*|merchandis\w*|key account|relationship manager|real estate|property|ambassador|events?|(?:live|livestream|stream|event|show|tv|podcast|brand|social\s+media)\s+host|presenter|producer|artiste?|game\s+(?:marketing|designer|producer|community|publishing))\b/i],
  ['tech / software / data', /\b(software|developer|programmer|devops|data|cloud|it|network\w*|cyber\w*|security (?:analyst|engineer)|frontend|front-end|backend|back-end|full ?stack|sre|qa|(?:software|qa|automation|performance|security|penetration|manual|uat|integration|system)\s+test\w*|qa\s+tester|software\s+tester|machine learning|ml|ai|platform|infrastructure|system\w* (?:engineer|admin\w*|analyst)|database|dba|sap|erp|salesforce|product (?:manager|owner|designer)|ux|ui|scrum|analytics|bi|java|python|\.net|android|ios|web|mobile|laravel|metrology|(?:solutions?|software|cloud|data|enterprise|security|technical|systems?|it|network|platform|integration)\s+architect\w*|(?:data|ml|ai|machine\s+learning|computer|applied|decision)\s+scientist|(?:linux|windows|sql|web|cloud|application|mail|database|it)\s+server\w*|server\s+(?:admin\w*|engineer|support|technician|operator))\b/i],
  ['engineering (non-software)', /\b(mechanical|electrical|electronic\w*|chemical|process|quality|qa\/qc|manufacturing|hardware|design engineer|engineer\w*|r&d|project engineer|(?:production|manufacturing|maintenance|plant)\s+(?:planner|planning|scheduler)|automation|semiconductor|facilit\w*|marine|aviation|aircraft|technologist)\b/i],
  ['management / professional', /\b(manager|mgr|director|head|lead|leader|vp|avp|vice president|chief|ceo|cfo|cto|coo|general manager|gm|president|partner|associate director|supervisor|executive|officer|specialist|analyst|consultant|associate|assistant|coordinator|advisor|strategist|expert|representative|agent|staff|intern\w*|trainee|graduate|student)\b/i],
];

export type Family = string;

// Short acronyms that are also plain words only count when written in uppercase.
const ACRONYM_WORDS = /\b(it|ai|bi|pr|hr|qa|ui|ux|ml|bd|cx|sre|gm|dba|cra|sem|seo|bim|mep|aml|kyc)\b/gi;
export const plainWords = (text: string): string => (text || '').replace(ACRONYM_WORDS, (m) => (m === m.toUpperCase() ? m : ' '));
export const OTHER_FAMILY = 'other';

export function familyOf(title: string): Family {
  const t = plainWords(title);
  return (FAMILIES.find(([, re]) => re.test(t)) || [OTHER_FAMILY])[0];
}

// Returns every matching family; falls back to the catch-all only when no specific family fits.
export function familiesOf(text: string): Family[] {
  const t = plainWords(text);
  const all = FAMILIES.filter(([, re]) => re.test(t)).map(([f]) => f);
  const specific = all.filter((f) => f !== CATCH_ALL);
  return specific.length ? specific : all;
}

export const CATCH_ALL = 'management / professional';
