# job-requirement-extractor

[![License: MIT](https://img.shields.io/badge/License-MIT-green)](./LICENSE)
[![CI](https://github.com/Shrlnrm/job-requirement-extractor/actions/workflows/ci.yml/badge.svg)](https://github.com/Shrlnrm/job-requirement-extractor/actions/workflows/ci.yml)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node >=20](https://img.shields.io/badge/Node-%E2%89%A520-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
![Zero Runtime Dependencies](https://img.shields.io/badge/Runtime_Dependencies-Zero-brightgreen)
[![Python >=3.11](https://img.shields.io/badge/Python-%E2%89%A53.11-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![PyTorch 2.4+](https://img.shields.io/badge/PyTorch-2.4%2B-EE4C2C?logo=pytorch&logoColor=white)](https://pytorch.org/)
[![Hugging Face mDeBERTa-v3](https://img.shields.io/badge/Hugging_Face-mDeBERTa--v3-FFD21E?logo=huggingface&logoColor=black)](https://huggingface.co/MoritzLaurer/mDeBERTa-v3-base-mnli-xnli)

A TypeScript library that reads raw job descriptions (in English, Malay, or Chinese) and pulls out the actual requirements: driving licences, permits, languages, education level, years of experience, skills, and working conditions (like shifts or travel). It can also compare those requirements against a candidate's profile.

It runs with plain rules and a keyword list (no LLM or paid API needed). There is also an optional Python folder (`verifier/`) if you want to run a small local model offline to double-check skills and catch extra working conditions.

## Why

Pulling requirements out of real job ads with simple keyword search usually gives messy results:

- Company intros and benefits mention skills the job does not actually require ("We provide free Docker training", "About us: we have forklift fleets").
- Everyday words collide with skill names ("data cleaning" is not a cleaning job, "Spring onions" is not Java Spring, "Degree in Accounting" is a degree subject, not an accounting skill).
- Job ads mix required items with nice-to-haves ("SQL required, Python is a plus") and alternatives ("Class 3 or 3A licence").
- Running an LLM on thousands of job ads every day is slow and costs money.

This library splits each job post into sections first (requirements, preferred, duties, working hours, company info/benefits), skips the boilerplate, and checks context rules around each match. Every extracted item keeps the exact snippet from the ad so you can verify where it came from.

## How to use

Requires Node.js 20 or newer.

```bash
npm install
npm test
npm run example
```

### 1. Extract requirements from a job ad

```ts
import { extractRequirements } from 'job-requirement-extractor';

const ad = `
About us
We run a cold-chain warehouse in Selangor and provide free uniforms.

Requirements
- SPM or equivalent
- Valid Malaysia GDL and Class E driving licence
- At least 2 years experience driving lorries
- Able to work rotating shifts; forklift operation is an advantage
`;

const reqs = extractRequirements({
  title: 'Lorry Driver',
  description: ad,
  cc: 'MY', // optional: 'MY' or 'SG' helps disambiguate driving licence classes
});
```

`reqs.r` is a list of extracted items. Each item has:
- `t`: type (`skill`, `tool`, `licence`, `permit_cert`, `language`, `education`, `experience`, or `condition`)
- `id`: concept id (like `licence:my-gdl` or `condition:shift`)
- `s`: `'r'` (required) or `'p'` (preferred)
- `q`: the snippet from the ad it matched on
- `g`: optional group number when items are alternatives ("B2 or D licence")
- `n`: minimum years (for `experience`) or tier 1 to 5 (for `education`)

`reqs.w` holds skills the ad only describes, such as words that show what the work is but are not asked for. Read it with `workIds(reqs.w)`. Use it as a sign that a job fits, never as something the person is missing.

### 2. Match a candidate profile against a job

```ts
import { buildReqProfile, matchRequirements } from 'job-requirement-extractor';

const profile = buildReqProfile({
  licences: ['licence:my-gdl', 'licence:my-e'],
  educationList: [{ level: 'SPM' }],
  yearsOfExperience: 3,
  shiftOk: true,
});

const match = matchRequirements(profile, reqs);
console.log(match.score, match.items);
```

Each item in `match.items` is marked `held`, `missing`, `possible` (candidate only has a broader skill, like Welding when the ad asks for TIG welding), `check` (working condition not answered on the profile), or `unlinked`.

### 3. Use your own skills list

This repo includes a 264-item starter list (`src/starter-taxonomy.json`) covering Malaysia/Singapore licences, common permits, languages, working conditions, and basic skills. You can swap in your own list at startup:

```ts
import { configureConcepts, extractRequirements, resetConcepts } from 'job-requirement-extractor';

configureConcepts([
  {
    id: 'skill:plc-programming',
    t: 'skill',
    label: 'PLC programming',
    aliases: ['plc programming', 'siemens s7', 'ladder logic'],
  },
]);

const reqs = extractRequirements({ description: 'Requirements:\n- Experience with Siemens S7' });
resetConcepts();
```

A concept can also have:
- `proof`: names that only show what the work is. They go to `reqs.w`, never to the list of asks.
- `short`: short terms such as `RA`, read only beside a `need` word and never beside a `not` word. If the ad spells the term out itself ("Scanning Electron Microscope (SEM)"), the ad's own meaning wins.

Pass `{ concepts, links }` instead of a plain list to say which skills are close to each other, for example `links: [[70, 'skill:mysql', 'skill:postgresql']]`. `skillCover(heldClosure(ids))` then tells you how far a person's skills cover others: 1 for the same or a wider skill, less for a close one.

## Optional offline verifier (`verifier/`)

Plain rules work well for licences, education, languages, and years, but they miss working conditions written in unusual phrasing. The `verifier/` folder has Python scripts to train and run a small local `mDeBERTa-v3` model offline (in my own tests on 400 ads, it raised working-condition recall from 63% to 85% while keeping precision at 90%).

If you use it, pass its output into `mergeModelItems(base, ad, [], verifyResult)`. See `verifier/README.md` for setup steps.

## Folder layout

```text
src/            TypeScript extractor, segmenter, matcher, and 264-item starter list
test/           Unit tests
examples/       Small runnable script (examples/basic.mjs)
verifier/       Optional local Python verifier + 12 fake sample ads
```

## License

MIT
