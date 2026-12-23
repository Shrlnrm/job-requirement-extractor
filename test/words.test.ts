import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configureConcepts, heldClosure, resetConcepts, resolveAsk, resolveConcept, skillCover, type TaxonomyBundle } from '../src/concepts.js';
import { extractRequirements } from '../src/extract.js';
import { mergeModelItems } from '../src/merge.js';
import { explainedShorts } from '../src/short-terms.js';
import { workIds } from '../src/types.js';

const WORDS: TaxonomyBundle = {
  concepts: [
    { id: 'skill:risk-assessment', t: 'skill', label: 'Risk assessment', aliases: ['risk assessment'], short: [{ f: 'RA', p: 1, need: ['swp', 'safety'], not: ['research assistant'] }] },
    { id: 'skill:search-engine-marketing', t: 'skill', label: 'Search engine marketing', aliases: ['search engine marketing'], short: [{ f: 'SEM', need: ['seo', 'google ads'], not: ['microscope'] }] },
    { id: 'skill:electron-microscopy', t: 'skill', label: 'Electron microscopy', aliases: ['electron microscopy', 'scanning electron microscope'] },
    { id: 'skill:cash-handling', t: 'skill', label: 'Cash handling', aliases: ['cash handling'], proof: ['close the till'] },
    { id: 'skill:welding', t: 'skill', label: 'Welding', aliases: ['welding'] },
    { id: 'skill:mig-welding', t: 'skill', label: 'MIG welding', aliases: ['mig welding'], broader: ['skill:welding'] },
    { id: 'skill:mysql', t: 'skill', label: 'MySQL', aliases: ['mysql'] },
    { id: 'skill:postgresql', t: 'skill', label: 'PostgreSQL', aliases: ['postgresql'] },
  ],
  links: [[70, 'skill:mysql', 'skill:postgresql']],
};
const withWords = (fn: () => void) => {
  configureConcepts(WORDS);
  try {
    fn();
  } finally {
    resetConcepts();
  }
};
const read = (line: string) => {
  const x = extractRequirements({ description: `Requirements:\n- ${line}`, cc: 'SG' });
  return { asks: x.r.map((r) => r.id), work: workIds(x.w) };
};

test('words that only show the work go to `w`, never to the list of asks', () =>
  withWords(() => {
    const x = read('Able to close the till every night');
    assert.deepEqual(x.asks, []);
    assert.deepEqual(x.work, ['skill:cash-handling']);
    assert.equal(resolveConcept('close the till'), 'skill:cash-handling');
    assert.equal(resolveAsk('close the till'), null);
  }));

test('a short term needs the right words beside it', () =>
  withWords(() => {
    assert.ok(read('Knows RA and SWP for site safety').work.includes('skill:risk-assessment'));
    assert.ok(!read('Report to the RA on duty').work.includes('skill:risk-assessment'));
    assert.ok(read('Good in SEO and SEM').asks.includes('skill:search-engine-marketing'));
    assert.ok(!read('Runs SEM microscope work').asks.includes('skill:search-engine-marketing'));
  }));

test("the ad's own long name for a short term wins", () =>
  withWords(() => {
    assert.equal(explainedShorts('Scanning Electron Microscope (SEM)').get('SEM'), 'Scanning Electron Microscope');
    const x = read('Scanning Electron Microscope (SEM) work, SEM reports, some SEO');
    assert.ok(x.asks.includes('skill:electron-microscopy'));
    assert.ok(!x.asks.includes('skill:search-engine-marketing'));
  }));

test('skillCover gives full credit for wider skills and part credit for close ones', () =>
  withWords(() => {
    assert.equal(skillCover(heldClosure(['skill:mig-welding'])).get('skill:welding'), 1);
    assert.equal(skillCover(new Set(['skill:welding'])).get('skill:mig-welding'), 0.5);
    assert.equal(skillCover(new Set(['skill:mysql'])).get('skill:postgresql'), 0.7);
  }));

test('words that look like a skill, a degree or a certificate and are not', () => {
  const read = (line: string, cc = 'MY') => extractRequirements({ description: `Requirements:\n- ${line}`, cc }).r.map((r) => r.id);
  assert.ok(!read('Memiliki sijil kompetensi Gred C').includes('skill:c'));
  assert.ok(!read('Vitamin C production, C class office').includes('skill:c'));
  assert.ok(read('Python, C and C++').includes('skill:c'));
  assert.deepEqual(read('Dip fried chicken in sauce'), []);
  assert.deepEqual(read('SKM software for power system study'), []);
  assert.deepEqual(read('Able to speak Teochew and Hakka'), ['language:teochew', 'language:hakka']);
});

test('"masters of their craft" is praise, not a degree', () => {
  const levels = (description: string) =>
    extractRequirements({ title: 'Chef', description, cc: 'SG' }).r.filter((x) => x.t === 'education').map((x) => x.id);
  assert.deepEqual(levels('You will work alongside other masters of their craft.'), []);
  assert.deepEqual(levels('Requirements:\n- Masters of Science in Physics'), ['education:master']);
  assert.deepEqual(levels("Requirements:\n- Master's of the relevant field or above"), ['education:master']);
});

test('a skill the rules hold only as proof of the work can still become an ask when a model reads it as one', () => {
  configureConcepts([
    { id: 'skill:welding', t: 'skill', label: 'Welding', aliases: ['welding'] },
    { id: 'skill:tig-welding', t: 'skill', label: 'TIG welding', aliases: ['tig welding'], broader: ['skill:welding'] },
  ]);
  const ad = 'Task\n- Carry out TIG welding on failed parts\nRequirements\n- Hands-on in TIG welding is needed\n' + 'x '.repeat(120);
  const rules = extractRequirements({ description: ad, cc: 'SG' });
  const proofOnly = { ...rules, r: rules.r.filter((r) => r.id !== 'skill:tig-welding'), w: 'tig-welding' };
  const out = mergeModelItems(proofOnly, ad, [{ quote: 'Hands-on in TIG welding is needed', id: 'skill:tig-welding', label: 'TIG welding', src: 'llm' }]);
  resetConcepts();
  assert.equal(out.r.find((r) => r.id === 'skill:tig-welding')?.s, 'r');
});
