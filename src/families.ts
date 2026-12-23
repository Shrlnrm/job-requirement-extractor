/**
 * Job family from the title. Cheap title rules only; used to group job titles into
 * broad occupational families before finer specialty matching.
 *
 * First match wins, so specific families go before broad ones. "management / professional"
 * is the catch-all for office titles that name a level but not a field.
 */
export const FAMILIES: Array<[string, RegExp]> = [
  ['driver / delivery', /司机|送货|快递|派送|\b((?<!(?:value|growth|business|key|cost|revenue|profit|performance|strategic)\s)drivers?|pemandu|kelindan|lorry|truck|courier|kurier|rider|despatch|dispatch\w*|chauffeur|(?<!(?:service|project|program|programme|product|software|it|hr|cloud|solution|solutions|application|client|customer|global|business|edge)\s)delivery(?!\s+(?:manager|lead|director|head|consultant|engineer|specialist|executive|analyst|coordinator|officer|associate|partner|support|operations|excellence))|van(?=\s+(?:driver|sales|delivery)\b)|delivery\s+van|trailer|prime mover|bus captain|cargo)\b/i],
  ['forklift / warehouse', /仓库|包装|搬运|叉车|理货|\b(forklift|warehouse|storekeeper|store ?keeper|storeboy|store\s+(?:executive|supervisor|officer)|pickers?|packers?|packing|pick(?:ing)?\s+team|stor|reach truck|customs|supply\s+chain|logistics(?!\s+(?:software|developer|engineer|sales|marketing|finance|account\w*|admin\w*))|freight(?!\s+(?:logistics\s+)?admin\w*)|shipping\s+(?:officer|executive|coordinator|clerk|assistant|specialist|supervisor|manager|operations?)|import\s*(?:\/|&|and)\s*export|export\s*(?:\/|&|and)\s*import|(?:ground|flight|airport|ramp|port|terminal|depot|fleet)\s+operations?|distribution\s+(?:cent(?:re|er)|worker|assistant|operator|associate|clerk|team)|inventory|stock|material\s+(?:handler|coordinator|planner|controller)|general worker|wholesale\s+worker|loaders?|movers?|buruh|pekerja am|linen runner)\b/i],
  ['construction / trades', /装修|电工|水电|焊|木工|建筑|油漆|\b(electricians?|plumbers?|carpenters?|site supervisors?|site leaders?|penyelia\s+tapak|site\s+engineer|construction|foreman|mason|painters?|wirem[ae]n|chargem[ae]n|pendawai\w*|elektrik\w*|aircond|hvac|penyejukan|penyaman\s+udara|quantity surveyor|surveyors?|draughts\w*|draftsman|drafter|scaffold\w*|safety\s*(?:&|and|\/)?\s*health\s+(?:officer|supervisor|coordinator|executive|manager|advisor|engineer|specialist)|occupational\s+safety|safety\s+(?:officer|coordinator|supervisor|advisor)|osh|wsho?|hse|ehs|shes|m&e|mep|bim|tiler|steel|(?<!(?:solutions?|software|cloud|data|enterprise|security|technical|systems?|it|network|platform|integration)\s)architect\w*|archi|interior design\w*|civil|(?<!(?:marine|vessel|ship|fleet|port|technical|cargo|nautical|estate|plantation|school|building|plant)\s)superintendent|arborist|tukang(?!\s+(?:jahit|masak|gunting|cuci|sapu|kebun|urut|rumah))|juruukur|pekerja\s+pembinaan|(?:excavator|backhoe|bulldozer|grader|roller|piling|crawler\s+crane|tower\s+crane|mobile\s+crane|crane|bobcat)\s+operators?)\b/i],
  ['healthcare', /护士|医|药剂|看护|护理|\b((?<!(?:fish|plant|tree|garden|horticult\w*|hatchery\s*(?:&|and)\s*)\s*)nurses?(?!\s*ry)|nursing\s+(?:officer|manager|director|aide|assistant)|doctors?|physicians?|pharmac\w*|clinic\w*(?!\s+(?:admin\w*|receptionist|cleaner|driver|cashier)\b)|(?<!\(\s*)medical(?!\s*(?:\)|sales|rep\w*|device\s+(?:sales|engineer|software|qa|quality|manufacturing)|billing|coder|coding))|medics?|paramedics?|vet(?:erinary|erinarian)?|physio\w*|dental|dentist|caregivers?|healthcare|health\s+(?:care|worker|assistant|science|clinic|centre|center|service|educat\w*|informatic\w*|record\w*|psycholog\w*|therap\w*|promo\w*)|public\s+health|mental\s+health|allied\s+health|community\s+health|radiograph\w*|audiolog\w*|optician|patient|(?<!\(\s*)hospital(?![^()]*\))|optometr\w*|psycholog\w*|dietitian|sonograph\w*|laborator\w*|lab\s+tech\w*|phlebotomist|locum|cra|biomed\w*|biolog\w*|biotechnolog\w*|biochem\w*|chemist\w*|social worker|aide|jururawat|doktor|kesihatan|farmasi|perubatan|(?:gred|grade|mystep)\s+u\d{1,2})\b/i],
  ['education', /老师|教师|补习|幼儿|学前|\b(teachers?|teaching|tutors?|lecturers?|educators?|educarer|instructors?|professor|preschool|childcare|infant|kindergarten|pengasuh|taska|tadika|trainers?|coach|(?<!(?:assistant|deputy|vice)\s)(?:school|preschool|kindergarten|centre|center|campus|academy|college)\s+principal|principal(?!\s*(?:engineer|architect|consultant|analyst|scientist|developer|designer|specialist|officer|manager|director|researcher|investigator|associate|product|software|systems?|data|cloud|security|qa|test|pm|member|technical|staff|lead|\|))|academic|curriculum|school|education|houseparent|youth|research (?:fellow|assistant|associate)|researcher|postdoc\w*|guru|cikgu|pengajar|pendidikan|pensyarah|(?:gred|grade|mystep)\s+dg\d{1,2})\b/i],
  ['tech / software / data', /程序|软件|开发|数据|エンジニア|開発|\b(software|(?<!(?:property|real\s+estate|land|business|curriculum|training|course|talent|community|housing|urban|township|resort|commercial|industrial|project)\s)developers?|(?<!(?:cnc|nc|cam|plc|lathe|milling|edm|wirecut|laser|laser\s+cut\w*|cmm|smt|robot\w*|sheet\s*metal|turret|punch|machine|machining|mold|mould|die|turning|mastercam)\s)programmers?(?!\s+(?:laser|cnc|nc|cam|plc|edm|wirecut|cmm|machine|machining|sheet\s*metal|turret|punch|lathe|milling|cum\s+operator))|devops|data(?!\s+(?:cent(?:re|er)|entry|clerk|capture|input|processing|collect\w*|annotat\w*|label\w*|encod\w*|enumerat\w*|transcrib\w*)\b)|cloud|it|network(?:ing)?\s+(?:engineer|architect|admin\w*|specialist|analyst|technician|support|security|operations|infrastructure|intern\w*)|(?:it|computer|cisco|ccna|ccnp|cloud|noc|enterprise)\s+network\w*|cyber(?!jaya\b)(?:security|sec|defense|defence|threat|risk|ops|analyst|engineer|incident|forensic|crime|architect|specialist|consultant|intelligence)\w*|\bcyber\s+security\b|security (?:analyst|engineer)|frontend|front-end|back[- ]?end(?!\s+(?:support|admin|operations?|office|clerk)\b)|full ?stack|sre|(?:software|it|web|mobile|app|automation|game|digital)\s+qa|qa\s+(?:automation|tester|analyst)(?!\s*(?:\/|\s)\s*qc)|(?:software|qa|automation|performance|security|penetration|manual|uat|integration|system)\s+test\w*|software\s+tester|machine learning|ml|(?<!\bembodied\s)ai(?!\s+(?:operator|data\s+(?:collect|quality|annotat|entry)|annotat|label|rater|evaluator|trainer|crowd))|(?:software|cloud|data|devops|tech|it|digital|ai|ml|web|mobile|api|core)\s+platform|platform\s+(?:engineer|architect|developer|sre|lead|infrastructure|intern\w*)|(?:it|cloud|network|systems?|server|tech|data|security|devops|platform|digital)\s+infrastructure|infrastructure\s+(?:engineer|architect|specialist|admin\w*|analyst|manager|lead|support|operations|security|cloud|intern\w*)|system\w* (?:engineer|admin\w*|analyst|support)|sys\s+support|database\s+(?:admin\w*|engineer\w*|architect\w*|developer\w*|analyst|specialist|manager|designer|consultant|programmer|support|technician)|(?:sql|oracle|nosql|mysql|postgres\w*|mongo\w*|cloud)\s+database|dba|sap|erp|salesforce|(?<!assistant\s)(?:software|tech|it|digital|data)\s+product\s+(?:manager|owner)|product (?:owner|designer)|ux|ui|scrum|analytics|bi|java|python|\.net|android|ios|web|mobile\s+(?:app\w*|developer|engineer|architect|qa|test\w*|ios|android|flutter|react\s+native|software|web|game|product|ui|ux|tech\s+lead|intern\w*)|laravel|(?:solutions?|software|cloud|data|enterprise|security|technical|systems?|it|network|platform|integration)\s+architect\w*|(?:data|ml|ai|machine\s+learning|computer|applied|decision)\s+scientist|(?:linux|windows|sql|web|cloud|application|mail|database|it)\s+server\w*|server\s+(?:admin\w*|engineer|support|technician|operator)|pengaturcara|teknologi maklumat|sistem maklumat|ict|(?:gred|grade|mystep)\s+f\d{1,2})\b/i],
  ['production / factory', /工厂|厂务|操作员|普工|生产|技工|检查员|质检|品检|裁缝|车衣|\b(tailors?|seamstress(?:es)?|sewers?(?=\s*(?:needed|wanted|$|[-(/|]))|sewing|garment\s+work\w*|(?:tukang\s+|pekerja\s+|operator\s+)?(?:jahit|jahitan|menjahit|penjahit)|(?<!(?:tour|call|switchboard|camera|computer|crane|forklift|excavator)\s)operators?|production|technicians?|assemblers?|machinists?|cnc|(?<!(?:aircraft|aviation|software|application|it|system|systems|web|cloud|database|building|property|hotel)\s)maintenance|welders?|welding|fitters?|factory|kilang|fabricat\w*|mechanics?|mekanik|makenik|boilerman|boiler\s+(?:operator|g\d|grade\s*\d)|non[- ]destructive\s+test\w*|tooling|moulding|molding|line leader|qc inspector|pqc|inspectors?|installers?|sample\s+catcher|workshop\s+(?:coordinator|supervisor|manager|advisor|executive|technician|mechanic|foreman|controller|service)|pekerja\s+(?:kilang|pengeluaran|produksi|operasi|pembuatan|mesin|am\s+kilang)|juruservis|juruteknik|pengeluaran|pembuatan|penyelenggaraan|(?:gred|grade|mystep)\s+h\d{1,2})\b|\bQC\b/i],
  ['F&B / kitchen', /服务员|侍应|收碗|洗碗|厨|烘焙|面包|咖啡|饮料|餐饮|\b(cooks?|chefs?|kitchen|baristas?|waiters?|waitress|food server|f&b|food|restaurant|restoran|bakers?|bakery|pastry|dishwasher|steward|bartender|mixologist|cafe|commis|(?<!\b(?:port|rig\s+move|master|marine|vessel)\s)captains?|service crew|banquet\w*|butchers?|meat cutter|fishmonger|tukang masak|pembantu dapur|pembancuh(?:\s+air)?|pelayan|makanan|dapur|minuman)\b/i],
  ['retail / cashier', /收银|店员|售货|门市|\b(cashiers?|juruwang|krew|retails?|sales assistant|store assistant|shop assistant|merchandisers?|promoters?|crew|sales advisor|beauty advisor|beauty expert|client advisor|store manager|outlet|boutique|sales associate|store associate|shopping\s+cent(?:re|er)|jurujual|pembantu jualan|pembantu kedai|jualan|pekedai)\b/i],
  ['hospitality / cleaning / security', /清洁|保安|酒店|前台|房务|\b(housekeep\w*|cleaners?|cleaning|cleansing|sanitarian|pembersih|pencucian|(?<!(?:cyber|network|information|info|it|cloud|application|app|data|system|systems|product|endpoint|soc|dev)\s)security(?!\s+(?:engineer|analyst|architect|consultant|specialist|operations|researcher|detection|developer|testing|tester|audit|compliance|governance|risk|intern)\b)|guards?|lifeguards?|patrol\w*|peronda|police|receptionist|front desk|front office|concierge|hotel|janitor|guest|room attendant|attendants?|bellman|spa|therapist|masseuse|masseur|massage|beautician|hair ?stylist|barber|manicurist|reflexologist|pet\s+groom\w*|groomer|casino\s+dealer|croupier|reservations?|pencuci|pengawal keselamatan|penyambut tetamu|kebersihan|keselamatan|resepsionis|(?:gred|grade|mystep)\s+kp\d{1,2})\b/i],
  ['agriculture', /农|园艺|\b(farm\w*|plantation|estate|agri\w*|harvesters?|gardeners?|landscap\w*|horticult\w*|livestock|fisher\w*|aquacult\w*|oil palm|sawit|penyabit|kebun|ladang|pertanian|mill)\b/i],
  ['customer service', /客服|カスタマーサポート|コールセンター|\b(customer service|customer care|call centre|call center|customer support|contact centre|telesales|telemarketer|customer experience|cx|helpdesk|help desk|service desk|customer success|customer\s+(?:assistant|specialist|relations?|operations?|advisor|representative|associate|officer|executive|coordinator)|client\s+(?:support|service|care|relations?|operations?)|product\s+support|interpreter|translator|khidmat pelanggan|perkhidmatan pelanggan)\b/i],
  ['finance / accounting', /会计|财务|出纳|审计|\b(accountants?|accounting|accounts?(?!\s+(?:manager|executive|director|handler|rep\w*|management|servicing|development|coordinator|specialist|lead|partner)\b)|accounts?\s+(?:assistant|executive|officer|clerk|associate|junior)|finance|financial|audit\w*|tax|payroll|treasury|credit(?:\s+control\w*)?|actuar\w*|bank\w*|investment|fund|risk|compliance|aml|kyc|due\s+diligence|customer\s+diligence|telecollector\w*|debt\s+(?:recovery|collector|collection)|cash\s+management|wealth|insurance|underwrit\w*|claims|loan|(?<!(?:document|quality|production|traffic|inventory|stock|air|pest|flight|material|safety|site)\s)controller|billing|invoic\w*|(?<!(?:waste|sample|specimen|refuse|garbage|rubbish|library|art|museum|data)\s)collection|trader|broker|(?:fraud|financial|aml|kyc|claims|insurance|compliance|forensic)\s+investigator|record-to-report|\brtr\b|regulatory reporting|payments?\s*(?:&|and)\s*settlements?|settlements?\s+(?:officer|analyst|specialist|executive)|budget\s*(?:&|and)\s*cost|cost analyst|forensic|financing|akauntan|akaun|kewangan|juruaudit|perakaunan|(?:gred|grade|mystep)\s+w\d{1,2})\b/i],
  ['HR / admin', /文员|文管|行政|人事|秘书|\b(?:hr|human resource\w*|human capital|recruit\w*|talent|compensation\s*(?:&|and)\s*benefits|learning\s*(?:&|and)\s*development|employee benefits|contracts?\s+(?:specialist|manager|management|executive|administrator)|(?<!(?:server|system|systems|database|network|it|linux|windows|sap|salesforce)\s)admin\w*|clerks?|secretary|office|executive assistant|personal assistant|receptionist|data entry|document\w*|people|procurement|purchas\w*|buyers?|legal|paralegal|lawyer|pembantu|pegawai|kerani|tadbir|pentadbiran|sumber manusia|setiausaha|(?:gred|grade|mystep)\s+n\d{1,2})\b|\bpt\s*\(p\/o\)/i],
  ['sales / marketing', /销售|营销|市场|推广|业务|直播|営業|\b(sales|marketing|marketers?|lead\s+generation|ads?\s+assessor|channel\s+(?:manager|sales|partner|account|executive|lead|director)|sales\s+coordinator|business development|business\s+devolepment|bd|account manager|account executive|brand|seo|sem|social media|copywriter|content|digital|e-?commerce|growth|partnership\w*|communications?|pr|public relations|media|creative|graphic|multimedia|\bcrm\b|commercial leasing|fashion\s+design\w*|(?<!(?:mechanical|electrical|civil|structural|interior|pcb|ic|cad|hardware|tooling|process|ux|ui|product|landscape|fashion|floral|jewellery|jewelry)\s)designer|video|photograph\w*|merchandis\w*|key account|relationship manager|real estate|property|ambassador|events?|(?:live|livestream|stream|event|show|tv|podcast|brand|social\s+media|tiktok)\s+host|host\s+live|presenter|producer|artiste?|game\s+(?:marketing|designer|producer|community|publishing)|pemasaran|promosi)\b/i],
  ['engineering (non-software)', /工程师|\b(mechanical|electrical|electronic\w*\s+(?:engineer|technician|design|circuit|hardware|component|system|test|manufacturing|production|maintenance|assembly|equipment|r&d|intern)|chemical|(?<!(?:business|order|claims|payroll|loan|payment|document|data|hr|finance|operations|bpo|sales|recruitment)\s)process(?!\s+(?:associate|executive|analyst|specialist|clerk|officer|coordinator|assistant|advisor|representative|agent|delivery|improvement\s+manager|excellence)\b)|quality\s+(?:engineer|assurance\s+engineer|control\s+engineer|control\s+inspector|inspector|systems?\s+engineer|management\s+system)|(?:product|manufacturing|supplier|process|plant|industrial)\s+quality|qa\/qc|manufacturing|hardware|design engineer|eng(?:i)?neer\w*|r&d|project engineer|(?:production|manufacturing|maintenance|plant)\s+(?:planner|planning|scheduler)|automation|semiconductor|facilit\w*|marine|aviation|aircraft|technologist|jurutera|kejuruteraan|(?:gred|grade|mystep)\s+ja?\d{1,2})\b/i],
  ['management / professional', /总经办|主任|\b(managers?|mgr|directors?|head|lead|leader|vp|avp|vice president|chief|ceo|cfo|cto|coo|general manager|gm|partner|president|associate director|supervisors?|executives?|officers?|specialists?|analysts?|consultants?|associates?|assistants?|coordinators?|advisors?|strategists?|experts?|representatives?|agents?|staff|intern\w*|trainees?|graduates?|students?|prot[eé]g[eé]|mystep|sl1m|sgunited|pengurus|penolong|penyelia|schedulers?|operations?|business\s+solution\w*)\b/i],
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
 * Every family a title fits: "Admin Assistant (F&B)" is
 * both HR / admin and F&B. The catch-all "management / professional" only when nothing else fits.
 */
export function familiesOf(text: string): Family[] {
  const t = plainWords(text);
  const all = FAMILIES.filter(([, re]) => re.test(t)).map(([f]) => f);
  const specific = all.filter((f) => f !== CATCH_ALL);
  return specific.length ? specific : all;
}

export const CATCH_ALL = 'management / professional';

/**
 * Unambiguous head-noun resolver: when an industry modifier ("Preschool", "Clinic", "Medical")
 * precedes an unrelated role noun ("Cleaner", "Admin Assistant", "Sales Representative",
 * "CNC Machine Operator"), return the true functional family so the modifier cannot hijack it.
 */
export function headNounFamily(title: string): Family | null {
  const cleaned = plainWords(title)
    .replace(/\s*[@|]\s*[^|@]+$/g, ' ')
    .replace(/\$?\d+(?:\.\d+)?\s*\/\s*h(?:ou)?rs?\b/gi, ' ')
    .replace(/\bbaker'?s\s+cottage\b/gi, ' ')
    .replace(/\b(?:d'?pulze|tamarind\s+square|cyberjaya)\b/gi, ' ')
    .replace(/\(\s*(?:medical|healthcare|f&b|hospital|clinic|construction|manufacturing|automotive|pharma\w*|retail|education|logistics|oil\s*&\s*gas|semicon\w*|banking|finance|it|sme|contract|part[- ]?time|full[- ]?time|immediate|urgent|male\s+only|female\s+only|fresh\s+grad\w*|training\s+provided|online\s+database|backend\s+support|[\d\s,krmsgd$+\-–/]+)\s*\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  if (/\b(cleaners?|cleaning|housekeep\w*|janitor|pencuci|pembersih|tukang\s+cuci|pekerja\s+(?:pembersihan|perbersihan|kebersihan)|cabin\s+cleaner|office\s+cleaner)\b|清洁|保洁/i.test(cleaned)) {
    return 'hospitality / cleaning / security';
  }
  if (/\b(security\s+(?:officer|guard|supervisor|manager|executive)|pengawal\s+keselamatan|patrolman|peronda)\b|保安/i.test(cleaned)) {
    return 'hospitality / cleaning / security';
  }
  if (/\b(safety\s*(?:&|and|\/)?\s*health\s+(?:officer|supervisor|coordinator|executive|manager|advisor|engineer|specialist)|occupational\s+safety|\bsho\b|\bwsho\b|\bhse\b|\behs\b|\bosh\b|site\s+safety\s+(?:supervisor|officer))\b/i.test(cleaned)) {
    return 'construction / trades';
  }
  if (/\b(chargem[ae]n|wirem[ae]n|penjaga\s+jentera|pendawai\w*)\b/i.test(cleaned)) {
    return 'construction / trades';
  }
  if (/\b((?:excavator|backhoe|bulldozer|grader|roller|piling|crawler\s+crane|tower\s+crane|mobile\s+crane|crane|bobcat)\s+operators?|pekerja\s+pembinaan)\b/i.test(cleaned)) {
    return 'construction / trades';
  }
  if (/\b(cnc\s+(?:machine\s+operator|machinist|operator|programmer)|programmer\s+laser\s*cut\w*|laser\s*cut\w*\s+programmer|nc\s+programmer|mastercam\s+programmer|wirecut\s+programmer|cam\s+programmer|sheet\s*metal\s+programmer|machinist\s*\(\s*programmer|production\s+operator|machine\s+operator|operator\s+pengeluaran|assembly\s+operator|embodied\s+ai\s+operator|ai\s+operator|voice\s+data\s+collector|data\s+collect(?:or|ion)\b|data\s+annotat(?:or|ion)\b)\b|操作员/i.test(cleaned)) {
    return 'production / factory';
  }
  if (/\b(aircraft\s+(?:maintenance|engineer|mechanic|technician)|licensed\s+aircraft|avionics|aerospace|aeronautical)\b/i.test(cleaned)) {
    return 'engineering (non-software)';
  }
  if (/\b(marine\s+(?:superintendent|engineer|surveyor|officer)|naval\s+architect|deckhand|\b3\/e\b|\b3\/o\b|\b2\/e\b|\b2\/o\b|master\s+mariner|shipowner)\b/i.test(cleaned)) {
    return 'engineering (non-software)';
  }
  if (/\b(chartering|bunkering)\b/i.test(cleaned)) {
    return 'forklift / warehouse';
  }
  if (/\b(pekerja\s+restoran|dishwasher|dish\s*washer|waiter|waitress|service\s+crew|kitchen\s+(?:helper|crew)|barista)\b|洗碗|服务员/i.test(cleaned)) {
    return 'F&B / kitchen';
  }
  if (/\b(cooks?|chefs?|sous\s+chef|commis|pastry|bakers?)\b|厨师/i.test(cleaned) && !/\b(cookware|cooker|sales)\b/i.test(cleaned)) {
    return 'F&B / kitchen';
  }
  if (/\b(pekerja\s+ladang|peladang)\b/i.test(cleaned)) {
    return 'agriculture';
  }
  if (/\b(general\s+workers?|pekerja\s+am|pekerja\s+kuari|buruh)\b/i.test(cleaned)) {
    if (/\b(construction|pembinaan|civil|infrastructure|quarry|kuari|carpenter|hvac)\b/i.test(cleaned)) return 'construction / trades';
    if (/\b(restaurant|restoran|kitchen|dapur|cafe)\b/i.test(cleaned)) return 'F&B / kitchen';
    if (/\b(ladang|kebun|farm|plantation)\b/i.test(cleaned)) return 'agriculture';
    return 'production / factory';
  }
  if (/\b(customer\s+service\s+(?:rep\w*|agent|officer|executive|associate|specialist|advisor|consultant|coordinator|staff|assistant|role|professional)|call\s+cent(?:re|er)\s+agent)\b/i.test(cleaned) && !/\b(it\s+helpdesk|it\s+support|service\s+desk|technical\s+support|desktop\s+support)\b/i.test(cleaned)) {
    return 'customer service';
  }
  if (/\b(cashiers?|juruwang|shop\s+(?:helper|assistant)|retail\s+assistant|sales\s+promoter|merchandisers?)\b/i.test(cleaned)) {
    return 'retail / cashier';
  }
  if (/\b(medical\s+sales|pharma\w*\s+sales|sales\s+(?:rep|representative|executive|manager|associate|advisor)|account\s+(?:executive|manager|director))\b/i.test(cleaned) && !/\b(accounting|audit|tax)\b/i.test(cleaned)) {
    return 'sales / marketing';
  }
  if (/\b(property\s+developer|real\s+estate\s+developer)\b/i.test(cleaned) && !/\b(project\s+manager|quantity\s+surveyor|civil)\b/i.test(cleaned)) {
    return 'sales / marketing';
  }
  if (/\b(lorry\s+driver|truck\s+driver|delivery\s+driver|bus\s+(?:captain|driver)|chauffeur|pemandu|despatch|dispatch\w*|rider)\b|司机|送货/i.test(cleaned)) {
    return 'driver / delivery';
  }
  if (/\b(it\s+clerk|edp\s+clerk|data\s+processing\s+clerk|erp\/mrp\s+data\s+entry|data\s+entry|admin(?:istrative)?\s+(?:assistant|executive|clerk|officer|coordinator|support)|general\s+clerk|kerani|pembantu\s+tadbir)\b|文员/i.test(cleaned) && !/\b(accounts?|accounting|legal|hr|human\s+resource|procurement|purchasing)\b/i.test(cleaned)) {
    return 'HR / admin';
  }
  if (/\b(receptionist|front\s+(?:office|desk)|penyambut\s+tetamu|resepsionis)\b/i.test(cleaned) && /\b(hotel|spa|gym|resort|clinic|office)\b/i.test(cleaned)) {
    return 'hospitality / cleaning / security';
  }
  return null;
}
