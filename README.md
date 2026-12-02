# job-reqs

Deterministic TypeScript job-requirement extractor and profile matcher (English, Malay, and Chinese), paired with an optional offline 5-fold `mDeBERTa-v3` verifier in `verifier/`.

The TypeScript package has zero runtime dependencies and runs in milliseconds per posting. Every extracted requirement carries a verbatim substring quote from the job ad so downstream UIs can verify or highlight where it came from.

## What it extracts

`segment()` splits a job ad into trimmed substring sentences tagged by section (`req`, `pref`, `duty`, `cond`, `skip`, or `none`). Boilerplate (recruiter footers, EA licence lines, PDPA/privacy notices, apply instructions) and `About us` / `Benefits` sections are skipped.

`extractRequirements()` reads those sentences and returns typed, deduplicated items across eight categories:

- Factual requirements: driving licences (including Malaysia B2/D/DA/E/GDL/PSV and Singapore Class 2/3/3A/4/5), statutory permits and certificates, languages (requiring a speaking or communication cue), education tiers (including SPM, STPM, UEC, SKM, Nitec, O-Level, Diploma, Degree, Master, PhD), and minimum years of experience.
- Skills and tools: longest-match token index with case-sensitive guards (`Go`, `R`, `C`, `Access`, `Excel`, `POS`), sentence block phrases (`data cleaning` does not trigger `Cleaning`), degree-subject filtering (`Degree in Accounting` does not trigger `Accounting`), and example-list handling (`computer skills such as Excel`).
- Working conditions: shift work, night shifts, weekends, overtime, travel, own transport, physical lifting, outdoor work, and cleanroom/cold-room patterns.
- Strength and OR-groups: separates required (`r`) from preferred (`p`) items (skills mentioned only in duty lines stay preferred) and links alternatives (`B2 or D licence`, `PMP, PRINCE2, or equivalent`) under a shared group id `g`.

`buildReqProfile()` and `matchRequirements()` compare a candidate profile against `JobReqs` using transitive `broader` and `implies` closure (for example, holding `Forklift operation` satisfies `Material handling equipment`, and Malaysia licence `D` satisfies `DA`).

## Benchmarks

Measured on a held-out test set of 400 real Malaysia and Singapore job postings across 16 industries (with a 1,255-concept production taxonomy and the offline 5-fold `mDeBERTa-v3` verifier trained on a separate 498-ad split):

| Metric | Rules baseline (v5, TEST) | Rules v8 + Offline Verifier (TRAIN, 498 ads) | Rules v8 + Offline Verifier (TEST, 400 ads) |
|---|---:|---:|---:|
| Factual requirements (P / R) | 97 / 95 | 96 / 96 | 97 / 96 |
| Raw skills (P / R) | 80 / 79 | 91 / 90 | 82 / 79 |
| Working conditions (P / R) | 99 / 63 | 87 / 98 | 90 / 85 |
| Concept linking accuracy | 82% | 87% | 84% |
| Required vs preferred strength | 95% | 96% | 96% |
| Profile match agreement | 91% | 94% | 90% |

Note: this repository ships a curated 230-concept starter taxonomy (`src/starter-taxonomy.json`) covering all MY/SG licences, permits, languages, working conditions, and common cross-industry skills. Plug in your own domain taxonomy via `configureConcepts()` to expand skill coverage.

## Quickstart

Requires Node.js 20+.

```bash
npm install
npm test
npm run example
```

```ts
import { buildReqProfile, extractRequirements, matchRequirements } from 'job-reqs';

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

const profile = buildReqProfile({
  licences: ['licence:my-gdl', 'licence:my-e'],
  educationList: [{ level: 'SPM' }],
  yearsOfExperience: 3,
  shiftOk: true,
});

const match = matchRequirements(profile, reqs);
console.log(match.score, match.items);
```

## Using a custom taxonomy

Call `configureConcepts()` once at startup to load your own concept list. It automatically rebuilds the lookup tables and invalidates the extractor's alias index.

```ts
import { configureConcepts, extractRequirements, resetConcepts } from 'job-reqs';

configureConcepts([
  {
    id: 'skill:plc-programming',
    t: 'skill',
    label: 'PLC programming',
    aliases: ['plc programming', 'siemens s7', 'ladder logic'],
    broader: ['skill:industrial-automation'],
  },
]);

const reqs = extractRequirements({ description: 'Requirements:\n- Experience with Siemens S7' });
resetConcepts();
```

## Merging offline verifier outputs

If you run the optional Python verifier in `verifier/` during batch ingestion, pass its per-ad `{ actions, add }` output into `mergeModelItems()`. Factual types (`licence`, `language`, `education`, `experience`) stay `RULES_ONLY`, dropped items cannot be resurrected, and every added item must quote verbatim text from the ad.

```ts
import { extractRequirements, mergeModelItems } from 'job-reqs';

const base = extractRequirements({ description: ad, cc: 'MY' });
const merged = mergeModelItems(base, ad, [], verifyResult);
```

## Repository layout

```text
src/
  types.ts              Core requirement and profile types
  concepts.ts           Starter taxonomy loader, configureConcepts(), closure helpers
  starter-taxonomy.json Curated 230-concept starter taxonomy
  education.ts          ISCED 2011 and MY/SG education tier parser
  segment.ts            Section-aware sentence segmenter (EN/MS/ZH)
  extract.ts            Deterministic Rules v8 extractor
  merge.ts              Guarded merger for offline verifier/model items
  match.ts              Set-based profile-to-job matcher
  families.ts           Title-based job family classifier
test/                   Unit tests (50 tests)
examples/basic.mjs      Runnable end-to-end extraction and match example
verifier/               Optional offline Python 5-fold mDeBERTa-v3 verifier
```

## License

MIT
