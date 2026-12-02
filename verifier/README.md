# verifier

Optional Python scripts for running a small local `mDeBERTa-v3` model offline alongside `job-requirement-extractor`.

## Why

The TypeScript rules catch straightforward requirements well, but job ads describe working conditions (shifts, overtime, heavy lifting, travel) in many indirect ways. Running a local classifier during batch processing catches those missed phrases and removes false-positive skills, without needing to host any ML model on your web server.

## How it works

1. You run `job-requirement-extractor` on your job ads to split them into sentences and get the initial rule matches.
2. `cands.py` pulls candidate sentences that might mention a working condition or a rule-matched skill.
3. `train_models.py` trains 5-fold `mDeBERTa-v3` models on your labelled JSONL file and picks score thresholds automatically. If a step does not improve on plain rules, it turns itself off.
4. `verify.py` scores new ads in batches and saves compact `{ actions, add }` results into a SQLite database (`ml_verify` table). Your TypeScript code can then pass those results into `mergeModelItems()`.

## How to run

```bash
cd verifier
python -m venv .venv
# Linux/macOS: source .venv/bin/activate
# Windows: .venv\Scripts\activate
pip install -e .
python download_models.py
```

`download_models.py` downloads `MoritzLaurer/mDeBERTa-v3-base-mnli-xnli` (MIT licensed) into `verifier/models/`.

By default, the scripts read `../src/starter-taxonomy.json` and save checkpoints in `verifier/models/`. You can override those paths with the `JOB_REQS_CONCEPTS` and `JOB_REQS_MODELS` environment variables.

### Training and running

`sample_data/demo_train.jsonl` has 12 fake job ads just to show the expected JSONL format. To train useful models, you will need a few hundred labelled job ads of your own.

```bash
# Train models on your labelled JSONL
python verifier/train_models.py --train-jsonl path/to/train.jsonl

# Re-pick thresholds from already-trained checkpoints
python verifier/train_models.py --train-jsonl path/to/train.jsonl --recalibrate-only

# Run batch scoring on new ads
python verifier/verify.py --queue queue.jsonl --db cache.sqlite
```
