import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractRequirements, quoteInAd } from '../src/extract.js';
import { segment } from '../src/segment.js';
import { isBroaderThan } from '../src/concepts.js';
import { familiesOf, familyOf } from '../src/families.js';

const ids = (description: string, cc = 'MY', title = '') => extractRequirements({ description, cc, title }).r.map((r) => `${r.s}:${r.id}${r.g ? '#' : ''}`);
const has = (list: string[], x: string) => assert.ok(list.includes(x), `${x} not in ${JSON.stringify(list)}`);
const lacks = (list: string[], prefix: string) => assert.ok(!list.some((x) => x.includes(prefix)), `${prefix} found in ${JSON.stringify(list)}`);

test('MY licence classes: "GDL and E" are both required, "B2 or D" is one either/or group', () => {
  const r = ids('Requirements:\n- Must have GDL and E licence\n- B2 or D licence is an advantage');
  has(r, 'r:licence:my-gdl');
  has(r, 'r:licence:my-e');
  has(r, 'p:licence:my-b2#');
  has(r, 'p:licence:my-d#');
});

test('Malay licence wording: "Wajib mempunyai lesen GDL dan Lesen Kelas E"', () => {
  const r = ids('Wajib mempunyai lesen GDL dan Lesen Kelas E yang sah.');
  has(r, 'r:licence:my-gdl');
  has(r, 'r:licence:my-e');
});

test('SG classes: "Class 3 or 3A" is an OR-group; a bare "D" or "class" word is not a licence', () => {
  const r = ids('Requirements\n• Class 3 or 3A driving licence', 'SG');
  has(r, 'r:licence:sg-3#');
  has(r, 'r:licence:sg-3a#');
  lacks(ids('Requirements:\n- Grade D in SPM is fine\n- World class service'), 'licence:');
});

test('negation drops the item: "No experience required", "lesen tidak diperlukan"', () => {
  lacks(ids('Requirements:\n- No experience required.\n- Driving licence not required'), 'licence');
  lacks(ids('Requirements:\n- No experience required.'), 'experience');
});

test('Malay cashier ad: languages, cash handling, POS, shifts, preferred food handler + typhoid', () => {
  const r = ids('Syarat-syarat:\n1. Boleh bertutur dalam Bahasa Melayu dan Bahasa Inggeris\n2. Mempunyai pengalaman mengendalikan wang tunai dan mesin juruwang\n3. Sanggup bekerja syif dan hujung minggu\n4. Sijil Pengendali Makanan dan suntikan tifoid diutamakan');
  for (const x of ['r:language:malay', 'r:language:english', 'r:skill:cash-handling', 'r:tool:pos', 'r:condition:shift', 'r:condition:weekend', 'p:permit:food-handler', 'p:permit:typhoid']) has(r, x);
});

test('Chinese ad: forklift permit, languages, shifts', () => {
  const r = ids('任职要求：\n1. 持有叉车执照\n2. 会说华语和马来语\n3. 能够轮班，包括夜班\n福利：包吃包住');
  for (const x of ['r:permit:forklift', 'r:language:mandarin', 'r:language:malay', 'r:condition:shift', 'r:condition:night-shift']) has(r, x);
});

test('nothing from About us / Benefits; company blurbs never give requirements', () => {
  const r = ids('About us\nWe are a logistics company with forklift fleets and Excel dashboards.\nBenefits\n- Transport provided\n- Overtime pay\nRequirements\n- SPM');
  assert.deepEqual(r, ['r:education:high_school']);
  lacks(ids('Northstar Staffing Sdn Bhd offers a wide range of recruitment and staffing solutions.\nRequirements:\n- Forklift licence'), 'recruitment');
});

test('a language needs a speaking cue: "Chinese New Year bonus" is not Mandarin', () => {
  lacks(ids('Requirements:\n- Willing to work during Chinese New Year period'), 'language:');
  has(ids('Requirements:\n- Mandarin speaker preferred to liaise with China stakeholders', 'SG'), 'p:language:mandarin');
});

test('everyday words are not tech skills: "Chef", "less than 25 pounds", "I am", "Spring onions"', () => {
  const r = ids('Responsibilities:\n- Inform Chef of excess food items.\n- Lift objects weighing less than 25 pounds.\n- i am able to cut spring onions');
  lacks(r, 'skill:chef');
  lacks(r, 'skill:less');
  lacks(r, 'identity-and-access');
  lacks(r, 'skill:spring');
  has(ids('Requirements:\n- Java, Spring Boot and LESS'), 'r:skill:less');
});

test('"PMP, PRINCE2, Agile, or equivalent" is one group; "Excel/PowerPoint" asks for both', () => {
  const r = ids('Requirements:\n- PMP, PRINCE2, Agile, or equivalent project management certification.\n- Proficient in Excel/PowerPoint');
  has(r, 'r:permit:pmp#');
  has(r, 'r:skill:prince2#');
  has(r, 'r:skill:microsoft-excel');
  has(r, 'r:skill:microsoft-powerpoint');
});

test('"Job details" metadata block: Education counts, Contract/Sector do not; SPM/SKM list is education', () => {
  const ad = 'Wajib mempunyai lesen GDL.\n\nJob details\n• Education: SPM / O Level / SKM Level 1 / SKM Level 2 or Equivalent\n• Contract: Permanent\n• Sector: Wholesale trade\n• Working hours: 2 Shift Time, up to 40 hours a week';
  const r = ids(ad);
  has(r, 'r:education:high_school');
  has(r, 'r:condition:shift');
  lacks(r, 'permit:skm');
  assert.equal(segment(ad).find((s) => s.text.includes('Permanent'))?.kind, 'cond');
});

test('education and years: "- SPM" on its own line counts', () => {
  const out = extractRequirements({ description: 'Requirements:\n- SPM\n- At least 2 years experience driving lorry', cc: 'MY' }).r;
  assert.deepEqual(out.find((r) => r.t === 'education'), { t: 'education', id: 'education:high_school', q: 'SPM', s: 'r', n: 1, src: 'rule' });
  assert.equal(out.find((r) => r.t === 'experience')?.n, 2);
});

test('every quote is found in the ad', () => {
  const ad = 'Requirements:\n•   Class 3   or 3A driving licence\n• Able to speak English and Mandarin\n• 3+ years experience with SQL';
  for (const r of extractRequirements({ description: ad, cc: 'SG' }).r) assert.ok(quoteInAd(r.q, ad), r.q);
  assert.equal(quoteInAd('Class 5 licence', ad), false);
});

test('confidence: structured ads high, empty or tiny ads low', () => {
  assert.ok(extractRequirements({ description: 'Requirements:\n- GDL licence\n- SPM\n' + 'x '.repeat(120) }).c >= 0.8);
  assert.ok(extractRequirements({ description: 'Call 012-3456789' }).c <= 0.2);
});

const edu = (line: string) => extractRequirements({ description: `Requirements:\n- ${line}`, cc: 'SG' }).r.find((r) => r.t === 'education');
const yrs = (description: string) => extractRequirements({ description, cc: 'SG' }).r.find((r) => r.t === 'experience');

test('an education list starts at its lowest level and names every listed level in one group', () => {
  const all = (line: string) => extractRequirements({ description: `Requirements:\n- ${line}`, cc: 'SG' }).r.filter((r) => r.t === 'education');
  const nitec = all('Minimum NITEC / Diploma in Engineering');
  assert.deepEqual(nitec.map((r) => r.n), [1, 2]);
  assert.ok(nitec[0].g && nitec[0].g === nitec[1].g);
  // A level the line only prefers is not one of the accepted ones.
  assert.deepEqual(all('Bachelor degree (Master Degree desirable)').map((r) => r.n), [3]);
  assert.equal(edu('Diploma / Degree / Masters in Business, Engineering or Computer Science.')?.n, 2);
  assert.equal(edu('Bachelor’s, Master’s, or PhD in Electrical/Electronics Engineering')?.n, 3);
  assert.equal(edu('Min Dip / Degree in Nursing')?.n, 2);
  assert.equal(edu("Bachelor’s degree or above in Clinical Medicine.")?.n, 3);
  assert.equal(edu('Degree or Graduate Diploma in Social Work')?.n, 3);
  assert.equal(edu('Associate or Bachelor’s Degree in Culinary Arts')?.n, 2);
});

test('A level, STPM, Nitec, ITE, GCE N/O level, SKM and "Sijil" are secondary level (1)', () => {
  for (const line of ['A Level / Diploma', 'STPM / A Level or Equivalent', 'Minimum GCE N/O Level, NITEC, Higher NITEC, Diploma or equivalent', 'Secondary / Nitec / Higher Nitec/ Diploma', 'Minimum ITE / NTC Certificate in Business', "Candidate must possess at least a GCE O’ levels /Professional Certificate/NITEC", 'Kelulusan SPM / STPM / Sijil / Diploma / Ijazah', 'Minimum SPM / Certificate / Diploma in Logistics', 'Secondary or higher education', 'GCE N Level and above'])
    assert.equal(edu(line)?.n, 1, line);
});

test('bare and subject degrees count; "a level of", "degree of" and a food handler certificate do not', () => {
  assert.equal(edu('Degree')?.n, 3);
  assert.equal(edu('Possess a relevant Engineering Degree or equivalent certificate')?.n, 3);
  assert.equal(edu('Hold a university degree in Finance/ Accounting')?.n, 3);
  // Tertiary qualification maps to degree level; a tertiary institution alone is not a qualification.
  assert.equal(edu('Possess tertiary qualifications in any field')?.n, 3);
  assert.equal(edu('At least a diploma from a tertiary education institution')?.n, 2);
  assert.equal(edu('Demonstrate a high level of accuracy and a high degree of ownership'), undefined);
  assert.equal(edu('Food handler certificate is required'), undefined);
});

test('years written as words, ranges with en dashes, "year(s)", the highest required number', () => {
  assert.equal(yrs('Requirements:\n- Four years or more of experience in the maritime sector')?.n, 4);
  assert.equal(yrs('Requirements:\n- At least one year of relevant experience.')?.n, 1);
  assert.equal(yrs('Requirements:\n- Minimum of eight to 12 years of experience in risk management')?.n, 8);
  assert.equal(yrs('Requirements:\n- Minimum 6–10 years of EHS experience')?.n, 6);
  assert.equal(yrs('Requirements:\n- At least 2 year(s) of working experience in a related field')?.n, 2);
  assert.equal(yrs('Requirements:\n- 10+ years of marketing experience\n- 3+ years managing a marketing budget')?.n, 10);
  assert.equal(yrs('Requirements:\n- 8–12 years in IT with at least 5+ years in cloud consulting')?.n, 8);
  assert.equal(yrs('Requirements:\n- 2-year diploma course\n- Company established for 20 years'), undefined);
});

test('"preferably" covers what follows it, not the years before it', () => {
  const r = yrs('Requirements:\n- Min 12 years’ relevant experience in contract management, preferably in M&E.');
  assert.equal(r?.n, 12);
  assert.equal(r?.s, 'r');
  assert.equal(yrs('Requirements:\n- 10+ years of marketing experience (B2B, SaaS and/or Retail preferred)')?.s, 'r');
  assert.equal(yrs('Requirements:\n- 2 years experience is an advantage')?.s, 'p');
});

test('negation per item, and a marker in brackets or a later clause stays there', () => {
  lacks(ids('Requirements:\n- Office hours — no night shifts'), 'night-shift');
  lacks(ids('Requirements:\n- This role is not primarily account management'), 'account-management');
  const lang = ids('Requirements:\n- Basic communication skills in English and Bahasa Malaysia (additional languages are an advantage).');
  has(lang, 'r:language:english');
  has(lang, 'r:language:malay');
  has(ids('Requirements:\n- Fluent English language skills, any other language is a plus'), 'r:language:english');
  has(ids('Requirements:\n- Required language(s): English, preferable one other spoken language'), 'r:language:english');
  // A plain list before the marker is still covered.
  const r = ids('Requirements:\n- Knowledge of SQL, Python and Tableau is an advantage');
  has(r, 'p:skill:sql');
  has(r, 'p:skill:python');
});

test('recruiter, PDPA, AI-screening, and apply boilerplate and company names give nothing', () => {
  const r = ids([
    'Requirements:',
    '- Able to work independently',
    'Acme Express Pte Ltd (Healthcare & Life Science) | 00C1234',
    'GMP Technologies (S) Pte Ltd | EA Licence: 00C0000 | EA Personnel: Alex Tan | Registration No: R0000000',
    'We may use artificial intelligence ("AI") and machine learning technologies to support our recruitment and placement services.',
    'By applying for this role, you consent to Acme Group’s PDPA and e2i’s PDPA.',
    'Kindly email your resume in a detailed Word format to hr@example.com',
    'Walking Distance from MRT Station',
  ].join('\n'), 'SG');
  for (const x of ['express', 'skill:gmp', 'skill:ai', 'machine-learning', 'recruitment', 'pdpa', 'microsoft-word', 'own-transport']) lacks(r, x);
  // A company acronym repeated in a requirement line should not resolve as a skill.
  lacks(ids('Requirements:\n- Meridian Capital Partners (MCP) is a regulated investment manager.\n- Python and MCP experience'), 'mcp');
});

test('short aliases need their own meaning', () => {
  const r = ids([
    'Requirements:',
    '- Good understanding of Life Insurance / P&C Insurance processes',
    '- Singapore Citizen, Permanent Resident (PR), LTVP Holder',
    '- Strong supervision skills and able to react quickly during breakdown situations',
    '- Lead scoring, lead nurturing, MQL/SQL management',
    '- Mempunyai telefon android',
    '- Capture, edit, and polish videos for TikTok',
    '- Microsoft Copilot & ChatGPT to enhance reporting',
  ].join('\n'), 'SG');
  assert.ok(!r.some((x) => x.endsWith(':skill:c')), JSON.stringify(r));
  for (const x of ['public-relations', 'skill:react', 'skill:sql', 'skill:android', 'language:polish', 'github-copilot']) lacks(r, x);
  has(r, 'r:tool:microsoft-copilot');
  has(ids('Requirements:\n- Experience with React and Go'), 'r:skill:react');
});

test('"Required / Preferred competencies and …", "What makes you stand out", "[Skills & Experience]"', () => {
  assert.equal(segment('Required competencies and certifications\n• Proficiency in MYOB')[0].kind, 'req');
  assert.equal(segment('Preferred competencies and qualifications\n• Strong analytical skills')[0].kind, 'pref');
  assert.equal(segment('What makes you stand out?\n• Experience with SIEM')[0].kind, 'pref');
  assert.equal(segment('Preferred Skills/Knowledge\n- Elastic')[0].kind, 'pref');
  assert.equal(segment('[Skills & Experience]\n• ACCA or equivalent')[0].kind, 'req');
  assert.equal(segment('What will you bring?\n• Banking experience')[0].kind, 'req');
  // "Preferred Qualification" stays preferred even when it is the only requirement list.
  const m = extractRequirements({ description: 'POSITION SUMMARY\nServe guests.\nPREFERRED QUALIFICATION\nHigh school graduate\nAt least 1 year experience in restaurant food service\nCORE WORK ACTIVITIES\n• Take orders', cc: 'SG' }).r;
  assert.equal(m.find((r) => r.t === 'education')?.s, 'p');
  assert.equal(m.find((r) => r.t === 'experience')?.s, 'p');
});

test('conditions from work patterns, not from schedules and duty wording', () => {
  const duties = ids('Responsibilities:\n- Count bank at end of shift.\n- Ensure all cash is accurate at the end of every work shift.\n- Communicate problems to the other shifts.');
  lacks(duties, 'condition:shift');
  const opt = ids('Requirements:\n- Able to commit 12 hours duty (Permanent day and/or night shift available)');
  has(opt, 'r:condition:shift');
  lacks(opt, 'night-shift');
  has(ids('Working hours:\n7pm- 3am, monday -fri'), 'r:condition:night-shift');
  lacks(ids('Requirements:\n- Maintain schedules during core hours from 6am-9am and 4pm-8pm'), 'night-shift');
  has(ids('Requirements:\n- Willing to work including nigh shifts and weekends'), 'r:condition:night-shift');
});

test('skills from duties are preferred, never required', () => {
  const r = ids('Responsibilities:\n- Maintain inventory records using SAP.\n- Must be able to use Excel.\nRequirements:\n- Experience with SAP');
  has(r, 'r:skill:sap-erp');
  has(r, 'r:skill:microsoft-excel');
  // Duty-only, also when written as a task under a requirements heading.
  has(ids('Responsibilities:\n- Apply IaC practices using Terraform.\nRequirements:\n- 5 years in cloud'), 'p:skill:terraform');
  has(ids('Requirements:\n- Operate a forklift when required.\n- SPM'), 'p:skill:forklift-operation');
  has(ids('Requirements:\n- Ensuring exceptional customer service'), 'p:skill:customer-service');
  // Unstructured ad: a task line is preferred, an ask line required.
  const u = ids('Prepare and cook dishes daily.\nGood knowledge of HACCP.');
  has(u, 'p:skill:cooking');
  has(u, 'r:skill:haccp');
});

test('no skills from company lines, physical-ability or interest lines; soft skills are not read', () => {
  lacks(ids('Requirements:\n- We share a common devotion to delivering exceptional patient care.'), 'patient-care');
  lacks(ids("Requirements:\n- You'll get hands-on exposure from code review to penetration testing."), 'penetration-testing');
  lacks(ids('Requirements:\n- Physically fit to handle loading/unloading of instruments.'), 'loading-unloading');
  lacks(ids('Requirements:\n- Passionate in wealth management'), 'wealth-management');
  lacks(ids('Requirements:\n- Strong problem-solving and decision-making abilities.'), 'decision-making');
  lacks(ids('Requirements:\n- Familiarity with AI tools to improve productivity'), 'skill:ai');
});

test('a category before its examples gives only the examples; a closing marker covers the line', () => {
  const g = ids('Requirements:\n- Proficient understanding of code versioning tools, such as Git');
  has(g, 'r:skill:git');
  lacks(g, 'version-control');
  const p = ids('Requirements:\n- Proficient in data analysis tools (e.g., JMP, SQL, Tableau) would be an added advantage.');
  has(p, 'p:skill:sql');
  has(p, 'p:skill:tableau');
  has(ids('Requirements:\n- Experience with Shopify, eBay, ecommerce, logistics, or inventory management is an advantage.'), 'p:skill:shopify');
  has(ids('Requirements:\n- Minimum 3 years in accounting, SAP is a plus'), 'p:skill:sap-erp');
  has(ids('Requirements:\n- Knowledge in the following technologies is a plus: Cisco VoIP, Microsoft Azure'), 'p:skill:microsoft-azure');
  has(ids('Requirements:\n- Good knowledge of P&L and cost control'), 'r:skill:profit-and-loss-statement');
});

test('licence lists: "lesen B2, D, dan GDL" are three classes; "Class 4 lorries" is a class', () => {
  const r = ids('Mempunyai lesen B2, D, dan GDL yang sah.');
  for (const x of ['r:licence:my-b2', 'r:licence:my-d', 'r:licence:my-gdl']) has(r, x);
  has(ids('Responsibilities:\n- Drive Class 4 lorries safely for daily deliveries.', 'SG'), 'r:licence:sg-4');
});

test('degree subjects are not skills: "Degree in Computer Science, Information Technology"', () => {
  lacks(ids('Requirements:\n- Degree in Computer Science, Information Technology, or related discipline.'), 'information-technology');
});

test('job families from the title', () => {
  assert.equal(familyOf('Pemandu Lori'), 'driver / delivery');
  assert.equal(familyOf('Service Delivery Manager'), 'management / professional');
  assert.equal(familyOf('Service Delivery Analyst'), 'management / professional');
  assert.equal(familyOf('HR Delivery Partner'), 'HR / admin');
  assert.equal(familyOf('Food Server'), 'F&B / kitchen');
  assert.equal(familyOf('Landscape Architect'), 'construction / trades');
  assert.equal(familiesOf('Landscape Architect').includes('tech / software / data'), false);
  assert.equal(familyOf('Biomedical Scientist'), 'healthcare');
  assert.equal(familyOf('Document Controller'), 'HR / admin');
  assert.equal(familyOf('Freight Logistics Administrator'), 'HR / admin');
  assert.equal(familyOf('Solutions Architect'), 'tech / software / data');
  assert.equal(familyOf('Architect (Building)'), 'construction / trades');
  assert.equal(familyOf('Juruwang'), 'retail / cashier');
  assert.equal(familyOf('Server Administrator'), 'tech / software / data');
  assert.equal(familyOf('Account Assistant'), 'finance / accounting');
  assert.equal(familyOf('Regulatory Reporting Specialist'), 'finance / accounting');
  assert.equal(familyOf('Senior Compensation & Benefits Specialist'), 'HR / admin');
  assert.equal(familyOf('Customer Relationship Management Executive (CRM)'), 'sales / marketing');
});

test('v6 accuracy: condition patterns, blocks, strength rules, education & 6 months', () => {
  // New condition phrases + lifting weight + day/night shift + segment/strength refinements.
  const cond = ids(
    'Responsibilities:\n- Assist to load / unload parts (up to 70kg each)\nRequirements:\n- Alternate Saturday\n- Must be comfortable working in outdoor weather\n- Must be willing to work after office hours\n- Travel to client sites as needed\n- Ability to stand for extended periods\n- Must be able to work in day or night shift',
  );
  for (const x of ['r:condition:weekend', 'r:condition:heavy-lifting', 'r:condition:outdoor', 'r:condition:overtime', 'r:condition:travel', 'r:condition:standing', 'r:condition:night-shift']) has(cond, x);
  lacks(ids('Requirements:\n- Monday to Friday – 8.30am to 6.00pm (Exclude Saturday, Sunday and Public Holiday)'), 'weekend');
  lacks(ids('Requirements:\n- Physical stamina to stand for extended periods'), 'physically-fit');

  // Surgical FP blocks: Green Mark AP != Accounts Payable, transformers in power/switchgear != ML Transformers,
  // client onboarding != HR onboarding, wiring diagrams -> blueprint-reading only, industry/firm/soft skills skipped.
  lacks(ids('Requirements:\n- Possess Green Mark AP and LEED AP accreditation'), 'accounts-payable');
  lacks(ids('Requirements:\n- Experience with medium-voltage transformers and switchgear'), 'transformers');
  lacks(ids('Requirements:\n- Experience in client onboarding processes'), 'skill:onboarding');
  lacks(ids('Requirements:\n- 3 years in the facilities management industry\n- 5 years in a reputable accounting firm'), 'facilities-management');
  lacks(ids('Requirements:\n- 3 years in the facilities management industry\n- 5 years in a reputable accounting firm'), 'accounting');
  lacks(ids('Requirements:\n- Strong active listening skills'), 'active-listening');
  const wd = ids('Requirements:\n- Ability to interpret schematics/wiring diagrams');
  has(wd, 'r:skill:blueprint-reading');
  lacks(wd, 'electrical-wiring');

  // Strength refinements: (Plus), trailing preferred bracket, neutral bracket + preferred, required clause + preferred clause,
  // useful/helpful preference, em-dash forward preference, and duty verb "Generate".
  has(ids('Requirements:\n- Singapore Class 3 Driving Licence (Plus)', 'SG'), 'p:licence:sg-3');
  has(ids('Requirements:\n- Proficient in Excel (preferred to enhance reporting)'), 'p:skill:microsoft-excel');
  has(ids('Requirements:\n- Certificates: Preferred—Siemens S7'), 'p:skill:siemens-s7');
  const proDesignations = ids('Requirements:\n- Professional accounting designation (CPA, ACCA, or equivalent) preferred');
  has(proDesignations, 'p:permit:cpa#');
  has(proDesignations, 'p:permit:acca#');
  const edSplit = ids('Requirements:\n- High School diploma or equivalent required and Bachelors degree in Engineering preferred');
  has(edSplit, 'r:education:high_school');
  lacks(edSplit, 'bachelor');
  const skillSplit = ids('Requirements:\n- SQL required and Python preferred');
  has(skillSplit, 'r:skill:sql');
  has(skillSplit, 'p:skill:python');
  has(ids('Requirements:\n- Working knowledge of budgeting will be useful'), 'p:skill:budget-management');
  const gen = ids('Requirements:\n- Generate reports and analyse data using Excel');
  has(gen, 'p:skill:data-analysis');
  has(gen, 'p:skill:microsoft-excel');

  // Microsoft Office kept alongside named apps (label-rules 3.5).
  const office = ids('Requirements:\n- Proficient in Microsoft Office applications, including Word, Excel, and PowerPoint');
  for (const x of ['r:skill:microsoft-office', 'r:skill:microsoft-word', 'r:skill:microsoft-excel', 'r:skill:microsoft-powerpoint']) has(office, x);

  // Segment fixes: Job Scopes -> duty, bulleted B2B years line not swallowed as heading, bulleted cert not swallowed as req heading.
  has(ids('Requirements:\n- Python\nJob Scopes:\n- Maintain SQL databases'), 'p:skill:sql');
  const b2b = extractRequirements({ description: 'Must-Have\n• 10+ years of B2B sales experience, with at least:\n• Enterprise deals' });
  assert.ok(b2b.r.some((r) => r.id === 'skill:b2b-sales' && r.s === 'r'));
  assert.equal(b2b.r.find((r) => r.t === 'experience')?.n, 10);
  const prefCert = ids('Preferred Certifications\n• Project Management Professional (PMP) Certification\n• Kubernetes');
  has(prefCert, 'p:permit:pmp');
  has(prefCert, 'p:skill:kubernetes');

  // Education & 6 months fixes.
  assert.equal(edu('Candidate must possess at least “O” Level or equivalent')?.n, 1);
  assert.equal(edu('Candidate must possess Secondaryeducation')?.n, 1);
  const dip = extractRequirements({ description: 'Requirements:\n- At least a diploma from a tertiary education institution.' }).r.filter((r) => r.t === 'education');
  assert.deepEqual(dip.map((d) => d.n), [2]);
  assert.equal(edu('Undergraduate or postgraduate degree')?.n, 3);
});

test('v7 accuracy: headings, EXAMPLES umbrella list, ASKS/notAnAskAt, office lowercase, condition recall', () => {
  // Segmentation headings: Required technical skillsets, Certifications (preferred / nice-to-have), Success measures (KPIs)
  const segs = segment('Required technical skillsets\n• AutoCAD\nCertifications (preferred / nice-to-have)\n• PMP\nSuccess measures (KPIs)\n• Customer Service\n• Manage SLAs');
  assert.equal(segs.find((s) => s.text === 'AutoCAD')?.kind, 'req');
  assert.equal(segs.find((s) => s.text === 'PMP')?.kind, 'pref');
  assert.equal(segs.find((s) => s.text === 'Manage SLAs')?.kind, 'duty');
  assert.ok(segs.find((s) => s.text === 'AutoCAD')?.heading?.includes('Required technical skillsets'));

  // EXAMPLES drops generic umbrellas (version-control, wms before e.g.) while keeping concrete concepts (CI/CD, IaC, standalone WMS)
  const ex = ids('Requirements:\n- Familiarity with CI/CD pipelines (eg Github Actions)\n- Experience with Infrastructure as Code tools such as Terraform\n- Experience operating WMS systems\n- Proficient understanding of code versioning tools, such as Git');
  has(ex, 'r:skill:ci-cd');
  has(ex, 'r:skill:infrastructure-as-code');
  has(ex, 'r:tool:wms');
  lacks(ex, 'version-control');

  // ASKS multi-word list, clause-scoped notAnAskAt, office lowercase, single-letter grade guard, coordinated engineering, stolen food-prep alias
  has(ids('Requirements:\n- Strong treatment, consultation, and customer service skills.'), 'r:skill:customer-service');
  has(ids('Requirements:\n- Keen in office hours deskbound role and comfortable with data entry'), 'r:skill:data-entry');
  lacks(ids('Requirements:\n- Physically fit to handle loading/unloading of instruments.'), 'loading-unloading');
  const off = ids('Requirements:\n- Proficient in MS Office (mainly excel and word)\n- Word processing skills');
  has(off, 'r:skill:microsoft-excel');
  has(off, 'r:skill:microsoft-word');
  has(off, 'r:skill:microsoft-office');
  lacks(ids('Requirements:\n- Candidate must possess WSH Level B or C certificate'), 'skill:c');
  const eng = ids('Requirements:\n- Knowledge in Electrical / Electronics / Mechanical Engineering');
  has(eng, 'r:skill:electrical-engineering');
  has(eng, 'r:skill:electronics-engineering');
  has(eng, 'r:skill:mechanical-engineering');
  has(ids('Requirements:\n- Possess knowledge of food preparation and safety'), 'r:skill:food-preparation');

  // Working conditions v7: travel (duty/none + block), dual shift, night+weekend both emitted, Chinese shift choice, weight threshold >= 20 lbs, standing, outdoor, long hours
  has(ids('Responsibilities:\n- Travel to client sites to perform maintenance'), 'r:condition:travel');
  lacks(ids('Benefits:\n- Exciting overseas travel opportunities!'), 'condition:travel');
  has(ids('Working Hours:\nMorning (9:30am - 6:30pm) & Afternoon (12:30pm - 9:30pm)'), 'r:condition:shift');
  const nw = ids('Requirements:\n- Willing to work nights and weekends');
  has(nw, 'r:condition:night-shift');
  has(nw, 'r:condition:weekend');
  const zhShift = ids('全职 早班 或 晚班');
  assert.ok(zhShift.some((x) => x.startsWith('r:condition:shift')), JSON.stringify(zhShift));
  lacks(zhShift, 'night-shift');
  lacks(ids('Responsibilities:\n- Move and place objects weighing less than or equal to 10 pounds'), 'heavy-lifting');
  has(ids('Responsibilities:\n- Lift and carry objects weighing up to 50 pounds'), 'r:condition:heavy-lifting');
  has(ids('Responsibilities:\n- Stand for an extended period during peak hours\n- Willing to work outdoors at construction sites\n- Willing to work long hours'), 'r:condition:standing');
  has(ids('Responsibilities:\n- Based at construction site and work outdoors'), 'r:condition:outdoor');
  has(ids('Requirements:\n- Able to commit long hours'), 'r:condition:overtime');
});

test('v8 precision & recall: gate guards, Teams context, coordinated skills, and condition rules', () => {
  // 6 months non-experience guards ("minimum 6 months commitment/contract" != experience:years)
  assert.equal(yrs('Requirements:\n- Minimum 6 months commitment required.'), undefined);
  assert.equal(yrs('Requirements:\n- Minimum 6 months contract role.'), undefined);
  assert.equal(yrs('Requirements:\n- Minimum 6 months availability to work shifts.'), undefined);
  assert.equal(yrs('Requirements:\n- Minimum 6 months work experience in F&B.'), undefined);
  has(ids('Requirements:\n- Minimum 1 year in warehousing and forklift experience is an advantage'), 'p:skill:forklift-operation');

  // Condition-only intro sentences stay conditionsOnly (never leak skills/factual items)
  const introCond = ids('Outstation work required\n\nResponsibilities:\n- Manage daily store operations');
  has(introCond, 'r:condition:travel');

  // Physical-fit lines block skills whole-sentence while keeping physical conditions
  const phys = ids('Requirements:\n- Physically fit and able to do heavy lifting and inventory control');
  has(phys, 'r:condition:physically-fit');
  has(phys, 'r:condition:heavy-lifting');
  lacks(phys, 'inventory-control');

  // General umbrella stripping before EXAMPLES while keeping Microsoft Office / CI/CD / IaC
  const umb = ids('Requirements:\n- Knowledge of relational databases, such as PostgreSQL and MySQL');
  lacks(umb, 'relational-databases');
  has(umb, 'r:skill:postgresql');

  // Services required -> duty; Microsoft Teams in Office context; coordinated contract/REST/SAP MM; Travel % heading; v8 EXTRA_COND
  const svc = ids('The Services required are:\n- Canva');
  has(svc, 'p:skill:canva');
  has(ids('Requirements:\n- Proficient in Word, Excel, Outlook, Teams, SharePoint'), 'r:skill:microsoft-teams');
  const coord = ids('Requirements:\n- Experience in drafting, reviewing and negotiating contracts\n- REST/GraphQL APIs and Integration & Performance Testing\n- Strong knowledge of SAP FICO, MM modules');
  has(coord, 'r:skill:contract-drafting');
  has(coord, 'r:skill:contract-review');
  has(coord, 'r:skill:contract-negotiation');
  has(coord, 'r:skill:rest-api');
  has(coord, 'r:skill:integration-testing');
  has(coord, 'r:skill:sap-mm-materials-management');
  has(ids('Travel Requirements:\n- Up to 80%'), 'r:condition:travel');
  has(ids('Requirements:\n- 具有良好的体力，能在需要时搬运重物。\n- Shift allowance ($13 per night)'), 'r:condition:heavy-lifting');
  has(ids('Requirements:\n- 具有良好的体力，能在需要时搬运重物。\n- Shift allowance ($13 per night)'), 'r:condition:physically-fit');
  has(ids('Requirements:\n- 具有良好的体力，能在需要时搬运重物。\n- Shift allowance ($13 per night)'), 'r:condition:shift');

  // Bulleted duty colon heading, REQ_EXPLICIT vs minimum in compound preferred clause, CJK-adjacent O-Level
  has(ids('Requirements:\n- Python\n• • Responsibilities (on-job training provided):\n- Maintain SQL databases'), 'p:skill:sql');
  const minPref = ids('Requirements:\n- Diploma with minimum 1 year experience and good attitude is preferred');
  has(minPref, 'p:education:diploma');
  has(minPref, 'p:experience:years');
  assert.equal(edu('学历：O-Level')?.n, 1);
  assert.equal(edu('拥有O Level')?.n, 1);

  // Office kept with general examples / multi-app lists, stripped when isolating Excel or non-Office tools
  const exc = ids('Requirements:\n- Proficient in Microsoft Office applications, especially Excel');
  has(exc, 'r:skill:microsoft-excel');
  lacks(exc, 'microsoft-office');
  lacks(ids('Requirements:\n- Valid registration with the Department of Occupational Safety and Health (DOSH/JKKP)'), 'health-and-safety-protocols');
  lacks(ids('Requirements:\n- ACLS for acute units, PALS for pediatrics or L&D'), 'learning-and-development');
  const comp = ids('Requirements:\n- Basic computer skills, including Microsoft Excel');
  has(comp, 'r:skill:microsoft-excel');
  has(comp, 'r:skill:microsoft-office');
  const inlineBullet = ids('Requirements:\n• Basic Computer Skills: Familiarity with inventory management\n• Strong Python skills: pandas, NumPy');
  lacks(inlineBullet, 'microsoft-office');
  has(inlineBullet, 'r:skill:inventory-control');
  has(inlineBullet, 'r:skill:python');
  const dutyInlineBullet = ids('Responsibilities:\n• Programming Skills: Python\n• Maintain SQL databases\nPreferred Qualifications:\n• Programming Skills: Go');
  has(dutyInlineBullet, 'p:skill:python');
  has(dutyInlineBullet, 'p:skill:sql');
  has(dutyInlineBullet, 'p:skill:go');
  lacks(ids('• Benefits: Diploma sponsorship and medical insurance'), 'education:diploma');
  const excIn = ids('Requirements:\n- Basic knowledge in MS Office applications, especially in Excel');
  has(excIn, 'r:skill:microsoft-excel');
  lacks(excIn, 'microsoft-office');

  // Word processing not Microsoft Word; (is advantage) bracket pref; label-rules §4.2 EXAMPLES; collate duty verb
  lacks(ids('Requirements:\n- Proficient in word processing, spreadsheet, and presentation applications.'), 'microsoft-word');
  has(ids('Requirements:\n- Proficient in MS Office applications, such as Word, Excel, PowerPoint, etc. (is advantage)'), 'p:skill:microsoft-excel');
  const obs = ids('Requirements:\n- Experience with observability and logging tools including CloudWatch, Splunk\n- Experience with AWS data services such as Amazon S3\n- Experience with accounting software (e.g., Xero)');
  has(obs, 'r:skill:observability');
  has(obs, 'r:skill:amazon-cloudwatch');
  has(obs, 'r:skill:amazon-web-services');
  has(obs, 'r:skill:amazon-s3');
  lacks(obs, 'accounting');
  has(obs, 'r:skill:xero');
  has(ids('Requirements:\n- Collate data and statistics and prepare information for reporting purposes.'), 'p:skill:statistics');

  // v8 recall fixes: DB_CTX Oracle, SKILL_LIST_PREFIX colon lists, clean TRAIN aliases
  has(ids('Requirements:\n- Experience with relational SQL databases (PostgreSQL / Oracle)'), 'r:skill:oracle-database');
  lacks(ids('Requirements:\n- Experience with Oracle ERP Cloud'), 'oracle-database');
  const prog = ids('Programming: Python, C++, HTML');
  has(prog, 'r:skill:python');
  has(prog, 'r:skill:cpp');
  has(prog, 'r:skill:html');
  const aliasHits = ids('Requirements:\n- Familiar with site safety, stakeholder engagement, stock checks, and tender processes');
  has(aliasHits, 'r:skill:health-and-safety-protocols');
  has(aliasHits, 'r:skill:stakeholder-management');
  has(aliasHits, 'r:skill:inventory-control');
  has(aliasHits, 'r:skill:rfp-rfq-process');

  // KPI / Optional Skills headings, Access context, word processing -> MS Office, UK/US spelling, multi-word plural
  const kpi = ids('Knowledge & Skills:\n- Category Management\n- Key Performance Indicators (KPIs)\n- Procurement\nOptional Skills:\n- Python');
  has(kpi, 'r:skill:procurement');
  has(kpi, 'p:skill:python');
  const wordProc = ids('Requirements:\n- Proficient in word processing, spreadsheet, and presentation applications.');
  lacks(wordProc, 'microsoft-word');
  const officePlus = ids('Requirements:\n- Proficient in Microsoft Office, particularly Excel, Word and PowerPoint.\n- Strong Knowledge in Computer (Access, Word, Excel).');
  has(officePlus, 'r:skill:microsoft-office');
  has(officePlus, 'r:skill:microsoft-access');
  const morph = ids('Requirements:\n- Experience with data visualisation, data modelling, code reviews, stock counts, and quality inspections');
  has(morph, 'r:skill:data-visualization');
  has(morph, 'r:skill:data-modeling');
  has(morph, 'r:skill:code-review');
  has(morph, 'r:skill:inventory-control');
  has(morph, 'r:skill:qc-inspection');
  const guardFp = ids('Requirements:\n- Microsoft 365 Conditional Access and plumbing & sanitary works');
  lacks(guardFp, 'microsoft-access');
  lacks(guardFp, 'food-safety');

  // v3g surgical precision & quote-priority fixes
  const wmsEx = ids('Requirements:\n- Foundational computer skills including use of WMS');
  has(wmsEx, 'r:tool:wms');
  lacks(wmsEx, 'microsoft-office');
  const wmsLongEx = ids('Requirements:\n- Foundational computer skills including use of warehouse management software (WMS)');
  has(wmsLongEx, 'r:tool:wms');
  lacks(wmsLongEx, 'microsoft-office');
  const advDuty = ids('Key Responsibilities:\n- Strictly enforce safety protocols at all loading bays\n- Always wear the required PPE while operating material handling equipment');
  has(advDuty, 'p:skill:health-and-safety-protocols');
  has(advDuty, 'p:skill:material-handling-equipment');
  const twoSec = extractRequirements({
    description: 'Responsibilities:\n- Supports operations using knowledge of procurement.\nKnowledge & Skills:\n- Procurement',
  });
  const procReq = twoSec.r.find((x) => x.id === 'skill:procurement');
  assert.equal(procReq?.s, 'r');
  assert.equal(procReq?.q, 'Procurement');

  // v3j surgical warehouse & agency footer guards
  const compParens = ids('Requirements:\n- Computer literate (MS Office, particularly Excel).');
  has(compParens, 'r:skill:microsoft-excel');
  lacks(compParens, 'microsoft-office');
  const compBasic = ids('Requirements:\n- Basic computer skills, especially Excel.');
  has(compBasic, 'r:skill:microsoft-office');
  has(compBasic, 'r:skill:microsoft-excel');
  lacks(ids('Requirements:\n- Team C: Wednesday, Thursday, Friday, Saturday'), 'skill:c');
  lacks(ids('Requirements:\n- Northstar Rehab Recruitment Division\n- Recruitment Consultant'), 'skill:recruitment');
  lacks(ids('Requirements:\n- Understanding of multi-entity frameworks and corporate structures'), 'entity-framework');
  lacks(ids('Requirements:\n- Familiarity with data platform concepts: metadata, catalogues, and access controls.'), 'security-patrol');
  lacks(ids('Requirements:\n- Strong analytical skills with the ability to interpret data.'), 'data-analysis');
  const compIe = ids('Requirements:\n- Proficient in computer skills, i.e.: Excel and Word.');
  has(compIe, 'r:skill:microsoft-excel');
  has(compIe, 'r:skill:microsoft-word');
  lacks(compIe, 'microsoft-office');
});

test('v9 rules: MS/ZH families, glued headings, licences, languages, years, education, PDPA, and physical conditions', () => {
  assert.equal(familyOf('Pemandu Lorry / Kelindan'), 'driver / delivery');
  assert.equal(familyOf('Jurutera Mekanikal'), 'engineering (non-software)');
  assert.equal(familyOf('Juruteknik Kilang'), 'production / factory');
  assert.equal(familyOf('仓库管理员'), 'forklift / warehouse');
  assert.equal(familyOf('会计师'), 'finance / accounting');
  assert.equal(familyOf('护士'), 'healthcare');
  assert.equal(familyOf('Store Executive'), 'forklift / warehouse');
  assert.equal(familyOf('M&E QA/QC Engineer'), 'construction / trades');
  assert.equal(familyOf('QA Engineer'), 'engineering (non-software)');
  assert.equal(familyOf('Software QA Engineer'), 'tech / software / data');

  const glued = segment('JOBREQUIREMENTS\n- Must have Class 3 licence\nGET TO KNOW US\n- We are a leading firm');
  assert.ok(glued.some((s) => s.kind === 'req' && s.text.includes('Class 3')));
  assert.ok(glued.some((s) => s.kind === 'skip' && s.text.includes('leading firm')));

  lacks(ids('Requirements:\n- Join Bonus $500 (Night Shift)'), 'condition:night-shift');
  lacks(ids('Requirements:\n- UK hours (3pm-12am)'), 'condition:night-shift');
  lacks(ids('Requirements:\n- 星期六、星期日及公共假期休息'), 'condition:weekend');
  has(ids('Requirements:\n- Six-day work week required'), 'r:condition:weekend');
  has(ids('Requirements:\n- Boleh bekerja berdiri dan ada kenderaan sendiri'), 'r:condition:standing');
  has(ids('Requirements:\n- Boleh bekerja berdiri dan ada kenderaan sendiri'), 'r:condition:own-transport');

  const zhLic = ids('入职要求:\n- 必须持有3类驾驶执照，会中英文沟通', 'SG');
  has(zhLic, 'r:licence:sg-3');
  has(zhLic, 'r:language:mandarin');
  has(zhLic, 'r:language:english');

  const myLicParens = ids('Syarat:\n- Mempunyai lesen kereta (D) atau motosikal (B2/B)', 'MY');
  has(myLicParens, 'r:licence:my-d');
  has(myLicParens, 'r:licence:my-b2#');
  has(myLicParens, 'r:licence:my-b#');

  has(ids('入职要求:\n- 至少一年以上相关工作经验，大专文凭'), 'r:experience:years');
  assert.equal(extractRequirements({ description: '入职要求:\n- 至少一年以上相关工作经验，大专文凭' }).r.find((x) => x.id === 'experience:years')?.n, 1);
  assert.equal(extractRequirements({ description: 'Syarat:\n- Pengalaman 1 @ 2 tahun dalam bidang berkaitan' }).r.find((x) => x.id === 'experience:years')?.n, 1);
  has(ids('Requirements:\n- 2 years experience or open to fresh graduates'), 'p:experience:years');
  lacks(ids('Requirements:\n- Polytechnic Graduates are welcome!'), 'education:diploma');

  has(ids("Syarat:\n- Mempunyai lesen memandu 'D'.", 'MY'), 'r:licence:my-d');
  has(ids('入职要求:\n- 司机必须自备货车（Class 3 驾照）。', 'SG'), 'r:licence:sg-3');
  lacks(ids('工作范围:\n- 根据教学计划进行中文教学课程'), 'language:mandarin');
  has(ids('入职要求:\n- 具备优秀的中英文书面及口头沟通能力将是巨大优势。'), 'p:language:mandarin');
  has(ids('入职要求:\n- 具多媒体设计或相关科系文凭'), 'r:education:diploma');
  has(ids('入职要求:\n- 理工学院或本科学位'), 'r:education:diploma#');
  has(ids('入职要求:\n- 理工学院或本科学位'), 'r:education:bachelor#');
  has(ids('入职要求:\n- 3年以上传统金融行业销售经验，有加密行业经验者优先'), 'r:experience:years');
  has(ids('Requirements:\n- Min 2 years of retail sales experience, preferably in the Beauty Industry is a PLUS'), 'r:experience:years');
  lacks(ids('个人资料数据：姓名、别名、个人联系方式、驾驶执照、移民身份。'), 'licence:driving');

  has(ids('Syarat:\n- Mahir menggunakan komputer dan lukisan pelan'), 'r:skill:microsoft-office');
  has(ids('Syarat:\n- Mahir menggunakan komputer dan lukisan pelan'), 'r:skill:blueprint-reading');
  has(ids('Requirements:\n- Valid ISO 14001 and bizSAFE Level 3 certification'), 'r:permit:iso-14001');
  has(ids('Requirements:\n- Valid ISO 14001 and bizSAFE Level 3 certification'), 'r:permit:sg-bizsafe');
  lacks(ids('Requirements:\n- Give consent to GMP Group for processing'), 'skill:gmp');

  const physMsZh = ids('Syarat:\n- Sihat tubuh badan, sanggup mengangkat barang berat dan kerja malam\n- 需搬重物及配合加班');
  has(physMsZh, 'r:condition:heavy-lifting');
  has(physMsZh, 'r:condition:night-shift');
  has(physMsZh, 'r:condition:overtime');
  const physMs2 = ids('Syarat:\n- Mengangkat barang berat, bekerja dalam sistem syif, kerja luar\n- Ada kenderaan sendiri dan kerja lebih masa');
  has(physMs2, 'r:condition:heavy-lifting');
  has(physMs2, 'r:condition:shift');
  has(physMs2, 'r:condition:outdoor');
  has(physMs2, 'r:condition:own-transport');
  has(physMs2, 'r:condition:overtime');
});

test('short degree acronyms (BS/MS/BA/B.S./M.S.) extract cleanly and mask study subjects without MS/BE false positives', () => {
  const sample = extractRequirements({
    description: 'Minimum Qualifications:\n• BS or MS in Computer Science or a related degree\n• 1+ years of software development proficiency in Go or Python',
    cc: 'MY',
  });
  const eduItems = sample.r.filter((r) => r.t === 'education');
  assert.ok(eduItems.some((r) => r.id === 'education:bachelor' && r.n === 3), JSON.stringify(eduItems));
  assert.ok(eduItems.some((r) => r.id === 'education:master' && r.n === 4), JSON.stringify(eduItems));
  assert.ok(eduItems.every((r) => r.g && r.g === eduItems[0].g));
  assert.ok(!sample.r.some((r) => r.id === 'skill:computer-science'));
  assert.equal(sample.r.find((r) => r.t === 'experience')?.n, 1);

  assert.equal(edu('BA/BS degree or equivalent practical experience')?.n, 3);
  assert.equal(edu('BS/MS Degree Electronics, Electrical Engineering')?.n, 3);
  assert.equal(edu('M.S. in Computer Science')?.n, 4);
  assert.equal(edu('B.S in Information Systems')?.n, 3);
  assert.equal(edu('MS Excel and Word proficiency'), undefined);
  assert.equal(edu('MS SQL Server administration'), undefined);
  assert.equal(edu('BE A GREAT FIT IF YOU HAVE'), undefined);
  assert.equal(edu('Test BE and MOBILE components'), undefined);
  const msExcel = extractRequirements({ description: 'Requirements:\n- Proficient in MS Excel in Accounting' });
  assert.ok(msExcel.r.some((r) => r.id === 'skill:accounting'), JSON.stringify(msExcel.r));
});

test('an education level named for another reason is not asked for', () => {
  const edu = (description: string) => extractRequirements({ title: 'Officer', description, cc: 'SG' }).r.filter((r) => r.t === 'education').map((r) => `${r.s}${r.n}`);
  assert.deepEqual(edu('Requirements\n- Works in a commercial (factory / condo / mall / polytechnic) environment.'), []);
  assert.deepEqual(edu('Benefits for you\n- Financial assistance for undergraduate, graduate, and MBA programs to support your growth.'), []);
  assert.deepEqual(edu('Requirements\n- Master\'s Certificate of Competency (COC), with at least 2 years in a management role on board.'), []);
  assert.deepEqual(edu('Requirements\n- Fresh degree holder welcome to apply'), []);
  assert.deepEqual(edu('Requirements\n- Ask for Mr Meng at the front desk'), []);
  assert.deepEqual(edu('Requirements\n- Minimum Polytechnic Diploma in Engineering'), ['r2']);
  assert.deepEqual(edu('Requirements\n- MEng or M.Eng. in Civil Engineering'), ['r4']);
  assert.deepEqual(edu('Requirements\n- Master\'s degree in Finance required'), ['r4']);
});

test('a marker at the end of a line speaks for the whole list before it', () => {
  const skills = (line: string) => Object.fromEntries(extractRequirements({ title: 'Officer', description: `Requirements\n- ${line}`, cc: 'SG' }).r.filter((r) => r.t === 'skill' || r.t === 'tool').map((r) => [r.id, r.s]));
  assert.equal(skills('Practical experience with bookkeeping, statistics, and accounting is an added advantage;')['skill:statistics'], 'p');
  assert.equal(skills('Able to raise revenue or save cost (SQL is a strong plus).')['skill:sql'], 'p');
  assert.equal(skills('Knowledge of Python, Java, and SQL (preferred).')['skill:sql'], 'p');
  assert.equal(skills('Must know Python; Java is a plus')['skill:python'], 'r');
  assert.equal(skills('Minimum 2 years with SAP, and SQL is a plus')['skill:sap-erp'], 'r');
});

test('recruiter notices, degree subjects and tasks are no asks for a skill', () => {
  const must = (line: string) => extractRequirements({ title: 'Officer', description: `Requirements\n- Good attitude\n- ${line}`, cc: 'SG' }).r.filter((r) => (r.t === 'skill' || r.t === 'tool') && r.s === 'r').map((r) => r.id);
  assert.deepEqual(must('These tools assist our recruitment team but do not replace human judgment.'), []);
  assert.deepEqual(must('BSc, MSc or Ph.D. in Physics / Maths / Electrical Engineering, or equivalent.'), []);
  assert.deepEqual(must('Work on live marketing campaigns'), []);
  assert.ok(must('Experience in recruitment').includes('skill:recruitment'));
});

test('a PhD degree is not also a Bachelor, and pupils are not a level of education', () => {
  const edu = (line: string) => extractRequirements({ title: 'Officer', description: `Requirements\n- ${line}`, cc: 'SG' }).r.filter((r) => r.t === 'education').map((r) => r.n);
  assert.deepEqual(edu('A PhD degree in Chemistry'), [5]);
  assert.deepEqual(edu('Doctoral degree in Physics'), [5]);
  assert.deepEqual(edu('Experience teaching secondary school students'), []);
  assert.deepEqual(edu('Secondary school education'), [1]);
});

test('headings in the employer\'s own words', () => {
  const kinds = segment('✨ What You’ll Do\n✏️ Handle weekly stock counts\n✨ Requirements | 任职要求\n💻 Proficiency in Excel').map((s) => s.kind);
  assert.deepEqual(kinds, ['duty', 'req']);
  const ad = 'Must-Have Requirements:\n• Possess a valid Singapore Class 3 driving licence.\nGood-to-Have Requirements:\n• Class 4 driving licence for bigger trucks.';
  const strength = Object.fromEntries(extractRequirements({ title: 'Driver', description: ad, cc: 'SG' }).r.map((r) => [r.id, r.s]));
  assert.equal(strength['licence:sg-3'], 'r');
  assert.equal(strength['licence:sg-4'], 'p');
});

test('a degree or a professional body is one demand, "with" makes it two', () => {
  const group = (line: string) => {
    const r = extractRequirements({ title: 'Accountant', description: `Requirements:\n- ${line}`, cc: 'MY' }).r;
    const edu = r.find((x) => x.t === 'education');
    const body = r.find((x) => x.id === 'permit:acca');
    return edu?.g !== undefined && edu.g === body?.g;
  };
  assert.equal(group('Degree in Accounting and/or ACCA'), true);
  assert.equal(group('Degree in Accounting, with ACCA'), false);
});

test('lower secondary school is no demand', () => {
  const edu = (line: string) => extractRequirements({ title: 'Cleaner', description: `Requirements:\n- ${line}`, cc: 'MY' }).r.filter((x) => x.t === 'education').map((x) => x.s);
  assert.deepEqual(edu('Minimum PMR / PT3'), []);
  assert.deepEqual(edu('Minimum SPM'), ['r']);
  assert.deepEqual(edu('PMR or SPM'), ['p']);
});

test('departments the job works with are not skills', () => {
  const ids = extractRequirements({ title: 'Planner', description: 'Requirements:\n- Proficient in Excel\nResponsibilities:\n- Coordinate with the Purchasing, Accounting and Logistics departments', cc: 'SG' }).r.map((r) => r.id);
  assert.deepEqual(ids.filter((i) => i.startsWith('skill:')), ['skill:microsoft-excel']);
});

test('a school or a level that is taught is not the schooling asked', () => {
  const of = (...lines: string[]) => extractRequirements({ title: 'Teacher', description: `Requirements:\n${lines.map((l) => `- ${l}`).join('\n')}`, cc: 'SG' }).r.filter((r) => r.t === 'education').map((r) => r.n);
  const degree = "Bachelor's degree in Education";
  for (const line of [
    'We seek a qualified Teacher of Physics to join our Secondary School', 'Reports To: Middle/High School Principal', 'Name of Authority: Sample High School',
    'Experience teaching Chemistry at O Level and A Level', 'Familiar with the Cambridge curriculum, IGCSE and A-Level', 'At least 2 years of experience teaching at secondary level',
    'A Level B academic is expected to contribute to teaching', 'Supports students from admission and matriculation to graduation', 'Teaching experience in diploma and degree programmes',
    'Experience with the IB Diploma Programme',
  ]) assert.deepEqual(of(line, degree), [3], line);
  // The paper itself still counts, also in a teaching ad.
  assert.deepEqual(of('Minimum O Level to teach primary pupils'), [1]);
  assert.deepEqual(of('Possess at least a Diploma in Education or teaching'), [2]);
  assert.deepEqual(of('SPM or Diploma, able to teach children'), [1, 2]);
  assert.deepEqual(of('Secondary school certificate and tutoring experience'), [1]);
  assert.deepEqual(of('O Level'), [1]);
  assert.deepEqual(of('High school graduate'), [1]);
  assert.equal(edu("Bachelor's Degree, Postgraduate Diploma or Professional Degree in Engineering")?.n, 3);
});

test('a title that is itself a registered post asks for its paper', () => {
  has(ids('Kerja syif di kilang.', 'MY', 'Chargeman A0'), 'r:permit:my-chargeman');
  has(ids('Kerja di tapak.', 'MY', 'Safety and Health Officer'), 'r:permit:my-sho');
  has(ids('Day to day site work.', 'SG', 'Resident Technical Officer'), 'r:permit:sg-rto');
  // Not for those who only help the holder, and other papers only when the title says must.
  lacks(ids('Help the chargeman on site.', 'MY', 'Assistant Chargeman'), 'my-chargeman');
  has(ids('Site work.', 'MY', 'General Worker (Must have Greencard)'), 'r:permit:cidb-green-card');
  lacks(ids('Site work.', 'MY', 'General Worker (Greencard provided)'), 'cidb-green-card');
  // Nor when the line only names a colleague who holds it.
  lacks(ids('Requirements:\n- Work closely with the Safety & Health Officer (SHO) on site', 'MY'), 'my-sho');
  has(ids('Requirements:\n- Registered Safety & Health Officer (SHO) with DOSH', 'MY'), 'r:permit:my-sho');
});

test('a car licence is no step towards a goods licence', () => {
  assert.equal(isBroaderThan('licence:my-d', 'licence:my-gdl'), false);
  assert.equal(isBroaderThan('licence:driving', 'licence:my-gdl'), true);
});
