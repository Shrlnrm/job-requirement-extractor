import { buildReqProfile, extractRequirements, matchRequirements } from '../dist/src/index.js';

const ad = `
About us
We operate a cold-chain distribution hub in Selangor and provide free uniforms.

Requirements
- SPM or equivalent
- Valid Malaysia GDL and Class E driving licence
- At least 2 years experience driving lorries
- Able to work rotating shifts; forklift operation is an advantage
`;

const reqs = extractRequirements({ title: 'Lorry Driver', description: ad, cc: 'MY' });
console.log('Extracted requirements:');
console.log(JSON.stringify(reqs, null, 2));

const profile = buildReqProfile({
  licences: ['licence:my-gdl', 'licence:my-e'],
  educationList: [{ level: 'SPM' }],
  yearsOfExperience: 3,
  shiftOk: true,
});

const match = matchRequirements(profile, reqs);
console.log('\nProfile match:');
console.log(JSON.stringify(match, null, 2));
