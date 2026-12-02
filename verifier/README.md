# Offline 5-Fold mDeBERTa-v3 Verifier

Optional offline Python companion for `job-reqs`. It trains and runs 5-fold `mDeBERTa-v3-base-mnli-xnli` models locally during batch ingestion and writes compact predictions to SQLite, so the production TypeScript app runs with zero ML runtime overhead.

## How the hybrid pipeline works

1. The TypeScript rules engine (`extractRequirements`) segments each posting and extracts factual requirements (licences, permits, languages, education, years) plus candidate skills and working conditions.
2. `cands.py` builds high-recall candidate pairs (`(sentence, hypothesis)`) for working conditions (all 11 condition IDs) and rule-extracted skills with `Prev:` / `Next:` sentence context.
3. `train_models.py` trains 5-fold stratified models (freezing the bottom 6 encoder layers and storing only the top layers plus classification head, ~165 MB per fold):
   - Binary `cond-nli` for working conditions, threshold-calibrated on 5-fold out-of-fold F1.
   - 3-class `skill-ce` (`drop`, `preferred`, `required`) combined with 24 structural features via per-source `LogisticRegression` meta-calibration.
4. `verify.py` scores new postings in batches and writes `{ actions, add }` JSON rows into a `ml_verify` SQLite table. The TypeScript `mergeModelItems(base, ad, [], verify)` merges those predictions back under hard quote-grounding and `RULES_ONLY` guards.

## Setup

```bash
cd verifier
python -m venv .venv
# Linux/macOS: source .venv/bin/activate
# Windows: .venv\Scripts\activate
pip install -e .
python download_models.py
```

By default, `cands.py` reads `../src/starter-taxonomy.json` and stores checkpoints under `verifier/models/`. Override either path with `JOB_REQS_CONCEPTS` and `JOB_REQS_MODELS`.

## Training and batch inference

`sample_data/demo_train.jsonl` contains 12 synthetic multi-industry postings showing the exact input schema (`id`, `title`, `cc`, `family`, `segs`, `ruleReqs`, `gold`). Real training requires a labelled dataset of a few hundred stratified postings (our benchmarks were measured on 498 labelled training ads and 400 held-out test ads).

```bash
# Train 5-fold cond-nli + skill-ce on your labelled JSONL
python verifier/train_models.py --train-jsonl path/to/train.jsonl

# Re-calibrate thresholds from saved fold checkpoints without retraining
python verifier/train_models.py --train-jsonl path/to/train.jsonl --recalibrate-only

# Run batch verification on a queue of pre-segmented ads
python verifier/verify.py --queue queue.jsonl --db cache.sqlite
```

## Notes on abstention

In our held-out evaluation, adding unseen skills via E5 retrieval + NLI (`--train-add`) topped out at 22.9% precision on 498 training ads and is disabled by default (`skill_add_enabled = false`). The verifier only enables a stage when out-of-fold calibration improves net F1 over the deterministic rules.
