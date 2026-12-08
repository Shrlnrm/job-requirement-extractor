import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractRequirements } from '../src/extract.js';
import { mergeModelItems } from '../src/merge.js';

const AD = 'About us\nWe offer free Docker training.\nRequirements\n- Experience with ZetaFlow Studio and MS Office\n- Must have GDL licence\n' + 'x '.repeat(120);
const base = () => extractRequirements({ description: AD, cc: 'MY' });

test('rules win: a model item for a concept the rules already read is not added twice', () => {
  const out = mergeModelItems(base(), AD, [{ quote: 'Must have GDL licence', id: 'licence:my-gdl', label: 'GDL', src: 'span' }]);
  assert.equal(out.r.filter((r) => r.id === 'licence:my-gdl').length, 1);
  assert.equal(out.r.find((r) => r.id === 'licence:my-gdl')?.src, 'rule');
});

test('the hard rule: a quote not in the ad is dropped; so is one from About us', () => {
  const out = mergeModelItems(base(), AD, [
    { quote: 'Experience with Kubernetes', id: 'skill:kubernetes', label: 'Kubernetes', src: 'llm' },
    { quote: 'We offer free Docker training.', id: 'skill:docker', label: 'Docker', src: 'span' },
  ]);
  assert.ok(!out.r.some((r) => r.id === 'skill:kubernetes' || r.id === 'skill:docker'));
});

test('unlinked items are kept with a label; a label that names a concept is linked only when the quote names it', () => {
  const out = mergeModelItems(base(), AD, [
    { quote: 'Experience with ZetaFlow Studio and MS Office', id: null, label: 'ZetaFlow Studio', src: 'llm' },
    { quote: 'Experience with ZetaFlow Studio and MS Office', id: null, label: 'Revit', src: 'llm' },
    { quote: 'Experience with ZetaFlow Studio and MS Office', id: null, label: 'SpanJunk', src: 'span' },
  ]);
  const zetaflow = out.r.find((r) => r.id === 'x:zetaflow-studio');
  assert.equal(zetaflow?.x, 'ZetaFlow Studio');
  assert.equal(zetaflow?.src, 'llm');
  assert.ok(!out.r.some((r) => r.id === 'skill:revit'));
  assert.ok(!out.r.some((r) => r.id === 'x:spanjunk'));
});

// Guard against hallucinated model items whose concept is absent from the quote.
const AD2 = 'Responsibilities\n- Operate vacuum cleaners to clean floor\n- Drive Class 4 lorries for daily deliveries\n- Operate forklift to move pallets\nRequirements\n- Valid Singapore Class 4 driving licence\n- Able to work shifts\n' + 'x '.repeat(120);
const base2 = () => extractRequirements({ description: AD2, cc: 'SG' });

test('a linked model item must be named in its own quote', () => {
  const out = mergeModelItems(base2(), AD2, [
    { quote: 'Operate vacuum cleaners to clean floor', id: 'skill:forklift-operation', label: 'Forklift operation', src: 'llm' },
    { quote: 'Drive Class 4 lorries for daily deliveries', id: 'condition:night-shift', label: 'Night shift', src: 'llm' },
  ]);
  assert.ok(!out.r.some((r) => r.src === 'llm'), JSON.stringify(out.r));
});

test('models never add licences, and an unlinked repeat of a known item is dropped', () => {
  const out = mergeModelItems(base2(), AD2, [
    { quote: 'Valid Singapore Class 4 driving licence', id: 'licence:driving', label: 'Driving licence', src: 'llm' },
    { quote: 'Valid Singapore Class 4 driving licence', id: null, label: 'Class 4 license', src: 'llm', t: 'permit_cert' },
  ]);
  assert.ok(!out.r.some((r) => r.id === 'licence:driving' || r.id.startsWith('x:')), JSON.stringify(out.r));
});

test('merge rejects alias-less concepts, partial label matches, and unhit degree subjects', () => {
  const ad = 'Requirements\n- Consults daily with Sous Chef and Executive chef\n- Proficiency in systems and design thinking methodologies\n- Preferably a diploma holder in Marketing, Business Studies\n' + 'x '.repeat(120);
  const base3 = extractRequirements({ description: ad, cc: 'SG' });
  const out = mergeModelItems(base3, ad, [
    { quote: 'Consults daily with Sous Chef and Executive chef', id: 'skill:chef', label: 'Chef', src: 'span' },
    { quote: 'Proficiency in systems and design thinking methodologies', id: 'skill:design-systems', label: 'Design Systems', src: 'span' },
    { quote: 'Preferably a diploma holder in Marketing, Business Studies', id: 'skill:marketing', label: 'Marketing', src: 'span' },
  ]);
  assert.ok(!out.r.some((r) => r.id === 'skill:chef' || r.id === 'skill:design-systems' || r.id === 'skill:marketing'), JSON.stringify(out.r));
});

test('verifier actions (drop, demote_p, promote_r), additions, RULES_ONLY guard, and no resurrection', () => {
  const ad = [
    'Requirements:',
    '- Experience in procurement and tender processes, plus AutoCAD',
    '- Must hold valid GDL licence',
    'Responsibilities:',
    '- Manage enterprise SAP ERP operations',
  ].join('\n') + '\n' + 'x '.repeat(120);
  const b = extractRequirements({ description: ad, cc: 'MY' });
  assert.equal(b.r.find((r) => r.id === 'skill:procurement')?.s, 'r');
  assert.equal(b.r.find((r) => r.id === 'skill:sap-erp')?.s, 'p');

  const out = mergeModelItems(
    b,
    ad,
    [
      { quote: 'Experience in procurement and tender processes, plus AutoCAD', id: 'skill:procurement', label: 'Procurement', src: 'span' },
      { quote: 'Experience in procurement and tender processes, plus AutoCAD', id: 'skill:autocad', label: 'AutoCAD', src: 'llm' },
    ],
    {
      actions: [
        { id: 'skill:procurement', action: 'drop' },
        { id: 'skill:autocad', action: 'demote_p' },
        { id: 'skill:sap-erp', action: 'promote_r' },
        { id: 'licence:my-gdl', action: 'drop' },
      ],
      add: [
        { id: 'skill:rfp-rfq-process', t: 'skill', s: 'r', q: 'Experience in procurement and tender processes, plus AutoCAD' },
        { id: 'condition:travel', t: 'condition', s: 'r', q: 'Must travel outstation weekly' },
        { id: 'licence:my-d', t: 'licence', s: 'r', q: 'Must hold valid GDL licence' },
      ],
    }
  );
  // procurement dropped AND not resurrected by span/llm items
  assert.ok(!out.r.some((r) => r.id === 'skill:procurement'));
  // autocad demoted to p, sap-erp promoted to r
  assert.equal(out.r.find((r) => r.id === 'skill:autocad')?.s, 'p');
  assert.equal(out.r.find((r) => r.id === 'skill:sap-erp')?.s, 'r');
  // licence:my-gdl immune to verifier drop (RULES_ONLY), and licence:my-d never added by verifier
  assert.equal(out.r.find((r) => r.id === 'licence:my-gdl')?.s, 'r');
  assert.ok(!out.r.some((r) => r.id === 'licence:my-d'));
  // quoted addition kept, hallucinated quote dropped
  assert.equal(out.r.find((r) => r.id === 'skill:rfp-rfq-process')?.s, 'r');
  assert.ok(!out.r.some((r) => r.id === 'condition:travel'));

  // condition additions from skip/offer sentences still merge when quoted in ad (while skill offers stay blocked)
  const adOffer = 'Benefits:\n- Good physical stamina to lift heavy loads and learn Python.\n' + 'x '.repeat(120);
  const bOffer = extractRequirements({ description: adOffer, cc: 'MY' });
  const mergedCond = mergeModelItems(bOffer, adOffer, [], {
    add: [
      { id: 'condition:heavy-lifting', t: 'condition', s: 'r', q: 'Good physical stamina to lift heavy loads and learn Python.' },
      { id: 'skill:python', t: 'skill', s: 'r', q: 'Good physical stamina to lift heavy loads and learn Python.' },
    ],
  });
  assert.equal(mergedCond.r.find((r) => r.id === 'condition:heavy-lifting')?.s, 'r');
  assert.ok(!mergedCond.r.some((r) => r.id === 'skill:python'));

  // Soft/degree unlinked x:* items from LLM are stripped
  const adSoft = 'Requirements:\n- Must be detail-oriented, confident, and hold a diploma.\n' + 'x '.repeat(120);
  const bSoft = extractRequirements({ description: adSoft, cc: 'SG' });
  const mergedSoft = mergeModelItems(bSoft, adSoft, [
    { quote: 'Must be detail-oriented, confident, and hold a diploma.', id: null, label: 'detail-oriented', src: 'llm' },
    { quote: 'Must be detail-oriented, confident, and hold a diploma.', id: null, label: 'confident', src: 'llm' },
    { quote: 'Must be detail-oriented, confident, and hold a diploma.', id: null, label: 'diploma', src: 'llm' },
  ]);
  assert.ok(!mergedSoft.r.some((r) => r.id.startsWith('x:')));

  // Verifier drop action removes noisy rule:p items
  const adPref = 'Requirements:\n- Customer service attitude (preferred)\n' + 'x '.repeat(120);
  const bPref = extractRequirements({ description: adPref, cc: 'SG' });
  const mergedDropP = mergeModelItems(bPref, adPref, [], {
    actions: [{ id: 'skill:customer-service', action: 'drop' }],
  });
  assert.ok(!mergedDropP.r.some((r) => r.id === 'skill:customer-service'));
});
