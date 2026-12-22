import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReqProfile, matchRequirements } from '../src/match.js';
import { extractRequirements } from '../src/extract.js';
import { configureConcepts, resetConcepts } from '../src/concepts.js';
import type { JobReqs, Req } from '../src/types.js';

const job = (r: Array<Partial<Req> & Pick<Req, 'id' | 't'>>, c = 0.85): JobReqs => ({ v: 1, l: 'en', c, r: r.map((x) => ({ q: 'q', s: 'r', ...x })) });
const states = (m: ReturnType<typeof matchRequirements>) => Object.fromEntries(m.items.map((i) => [i.id, i.state]));

test('profile text resolves to concepts; unknown skills stay free text', () => {
  const p = buildReqProfile({ skills: ['ms excel', 'Forklift', 'Basket weaving'], languages: ['Bahasa Melayu'], certifications: [{ name: 'Food handler certificate' }], licences: ['licence:my-d', 'not-a-licence'] });
  for (const id of ['skill:microsoft-excel', 'skill:forklift-operation', 'language:malay', 'permit:food-handler', 'licence:my-d']) assert.ok(p.ids.has(id), id);
  assert.deepEqual(p.free, ['Basket weaving']);
  assert.ok(!p.ids.has('not-a-licence'));
});

test('narrower meets broader; broader is only "possible"; implied licences count', () => {
  const p = buildReqProfile({ skills: ['Forklift operation', 'Welding'], licences: ['licence:my-d'] });
  const m = matchRequirements(p, job([
    { id: 'skill:material-handling-equipment', t: 'skill' },
    { id: 'skill:tig-welding', t: 'skill' },
    { id: 'licence:my-da', t: 'licence' },
    { id: 'licence:car', t: 'licence' },
    { id: 'licence:my-gdl', t: 'licence' },
  ]));
  assert.deepEqual(states(m), {
    'skill:material-handling-equipment': 'held',
    'skill:tig-welding': 'possible',
    'licence:my-da': 'held',
    'licence:car': 'held',
    'licence:my-gdl': 'missing',
  });
});

test('an OR-group is met by any member, and its other members are not shown as gaps', () => {
  const p = buildReqProfile({ licences: ['licence:my-d'] });
  const m = matchRequirements(p, job([
    { id: 'licence:my-b2', t: 'licence', g: 1 },
    { id: 'licence:my-d', t: 'licence', g: 1 },
    { id: 'language:english', t: 'language' },
  ]));
  assert.equal(states(m)['licence:my-b2'], 'held');
  // Two units: the licence group (held, weight 3) and English (missing, weight 2) → 60.
  assert.equal(m.score, 60);
});

test('preferred items weigh less than required ones', () => {
  const p = buildReqProfile({ skills: ['Python'] });
  const reqs = [{ id: 'skill:python', t: 'skill' as const }, { id: 'skill:sql', t: 'skill' as const }, { id: 'skill:docker', t: 'skill' as const, s: 'p' as const }];
  assert.equal(matchRequirements(p, job(reqs)).score, Math.round((100 * 3) / (3 + 3 + 3 * 0.35)));
});

test('education and years: tier and partial credit', () => {
  const p = buildReqProfile({ skills: ['Python', 'SQL'], educationList: [{ level: 'Diploma' }], yearsOfExperience: 1 });
  const m = matchRequirements(p, job([
    { id: 'skill:python', t: 'skill' },
    { id: 'education:bachelor', t: 'education', n: 3 },
    { id: 'experience:years', t: 'experience', n: 2 },
  ]));
  assert.equal(states(m)['education:bachelor'], 'missing');
  // python 3×1 + education 2×0.5 + years 2×0.5 over 7 → 71.
  assert.equal(m.score, Math.round((100 * (3 + 1 + 1)) / 7));
});

test('conditions: answered ones score, unanswered ones are "check"; a "no" to nights is not a "no" to shifts', () => {
  const p = buildReqProfile({ skills: ['Cash handling', 'POS'], ownTransport: false, nightShiftOk: false });
  const m = matchRequirements(p, job([
    { id: 'skill:cash-handling', t: 'skill' },
    { id: 'tool:pos', t: 'tool' },
    { id: 'condition:own-transport', t: 'condition' },
    { id: 'condition:shift', t: 'condition' },
    { id: 'condition:heavy-lifting', t: 'condition' },
  ]));
  assert.equal(states(m)['condition:own-transport'], 'missing');
  assert.equal(states(m)['condition:shift'], 'check');
  assert.equal(states(m)['condition:heavy-lifting'], 'check');
  assert.equal(matchRequirements(buildReqProfile({ nightShiftOk: true }), job([{ id: 'condition:shift', t: 'condition' }])).items[0].state, 'held');
});

test('"not enough detail": fewer than two scored requirements, or a low-confidence read, gives no score', () => {
  const p = buildReqProfile({ skills: ['Python'] });
  assert.equal(matchRequirements(p, job([{ id: 'skill:python', t: 'skill' }])).score, null);
  assert.equal(matchRequirements(p, job([{ id: 'skill:python', t: 'skill' }, { id: 'skill:sql', t: 'skill' }], 0.15)).reason, 'thin');
  const unlinked = matchRequirements(p, job([{ id: 'x:basket-weaving', t: 'skill', x: 'Basket weaving' }, { id: 'skill:python', t: 'skill' }]));
  assert.equal(unlinked.items[0].state, 'unlinked');
  assert.equal(unlinked.items[0].label, 'Basket weaving');
  assert.equal(unlinked.score, null);
});

test('end to end: a Malay lorry ad against a lorry driver profile', () => {
  const reqs = extractRequirements({ cc: 'MY', description: 'Syarat:\n- Wajib mempunyai lesen GDL dan Lesen Kelas E\n- Sanggup bekerja syif\n- Boleh bertutur dalam Bahasa Melayu\n- SPM' + ' '.repeat(200) });
  const p = buildReqProfile({ licences: ['licence:my-gdl', 'licence:my-e'], languages: ['Malay'], educationList: [{ level: 'SPM' }], shiftOk: true });
  const m = matchRequirements(p, reqs);
  assert.equal(m.score, 100);
  assert.ok(m.items.every((i) => i.state === 'held'), JSON.stringify(m.items));
});

test('resume text concept extraction credits licences with closure & OR-groups, respects case/block rules', () => {
  const p = buildReqProfile({
    source: { text: 'Possess valid Lesen B2, D, GDL.\nExperience in data cleaning and excel at teamwork.' },
    languages: ['Malay'],
  });
  const m = matchRequirements(
    p,
    job([
      { id: 'licence:my-da', t: 'licence', g: 1 },
      { id: 'licence:my-e', t: 'licence', g: 1 },
      { id: 'skill:microsoft-excel', t: 'skill' },
      { id: 'skill:cleaning', t: 'skill' },
    ])
  );
  assert.deepEqual(states(m), {
    'licence:my-da': 'held',
    'licence:my-e': 'held',
    'skill:microsoft-excel': 'missing',
    'skill:cleaning': 'missing',
  });
});

test('configureConcepts swaps the active taxonomy and invalidates the extractor index', () => {
  try {
    configureConcepts([
      { id: 'skill:custom-plc', t: 'skill', label: 'Custom PLC', aliases: ['custom plc', 'cplc'] },
    ]);
    const reqs = extractRequirements({ description: 'Requirements:\n- Experience with CPLC systems' });
    assert.ok(reqs.r.some((r) => r.id === 'skill:custom-plc'));
  } finally {
    resetConcepts();
  }
});

test('in-progress and future-dated education never satisfies a required degree', () => {
  const student = buildReqProfile({
    skills: ['Python'],
    educationList: [
      { level: 'Diploma', field: 'Computer Science', year: '2027-02' },
      { level: "Bachelor's Degree", field: 'Software Engineering', year: 'In Progress' },
    ],
  });
  assert.equal(student.eduTier, 0);
  assert.equal(student.eduStudying, 3);
  const m = matchRequirements(student, job([
    { id: 'skill:python', t: 'skill' },
    { id: 'education:bachelor', t: 'education', n: 3 },
  ]));
  assert.equal(states(m)['education:bachelor'], 'missing');

  const legacy = buildReqProfile({
    skills: ['Python'],
    educationList: [
      { level: 'Diploma', field: 'Computer Science', year: '2024' },
      { level: "Bachelor's Degree", field: 'Software Engineering', year: '' },
    ],
    source: { text: 'Education\nDiploma in Computer Science (2024 - Feb 2027)\nBachelor of Software Engineering (In Progress)' },
  });
  assert.equal(legacy.eduTier, 0);
  assert.equal(legacy.eduStudying, 3);
});
