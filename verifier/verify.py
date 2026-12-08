"""Offline 5-fold mDeBERTa-v3 verifier for working conditions and skills.

Reads pre-segmented ads from a JSONL queue and writes compact predictions to SQLite:
    python verifier/verify.py --queue queue.jsonl --db cache.sqlite
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import time
import warnings
from collections import defaultdict
from pathlib import Path

import joblib
import numpy as np
import torch

os.environ.setdefault("HF_HUB_OFFLINE", "1")
warnings.filterwarnings("ignore")

from cands import MODELS, ConceptIndex, E5Retriever, ROOT, collapse  # noqa: E402
from nli_model import (  # noqa: E402
    CANON_DROP,
    CANON_PREF,
    CANON_REQ,
    encode_prefix,
    forward_tail,
    load_backbone,
    load_tail_state,
)

SKILL_CE_DIR = MODELS / "skill-ce"
BATCH = 32


def infer_5fold(
    tok,
    model,
    canon_order: list[int],
    freeze_layers: int,
    fold_dir: Path,
    n_folds: int,
    pairs: list[dict],
    max_len: int,
    device: str,
    use_bf16: bool,
    binary: bool = False,
) -> tuple[np.ndarray, np.ndarray]:
    """Runs split-backbone 5-fold mDeBERTa inference over a list of premise/hypothesis dicts."""
    n = len(pairs)
    mean_probs = np.zeros((n, 3), dtype=np.float32)
    mean_logit_r = np.zeros(n, dtype=np.float32)
    if n == 0:
        return mean_probs, mean_logit_r

    fold_states = [
        {k: v.to(device) for k, v in torch.load(fold_dir / f"fold_{f}.pt", map_location="cpu", weights_only=True).items()}
        for f in range(n_folds)
    ]
    for b in range(0, n, BATCH):
        ch = pairs[b : b + BATCH]
        enc = tok(
            [c["premise"] for c in ch],
            [c["hypothesis"] for c in ch],
            padding=True,
            truncation=True,
            max_length=max_len,
            return_tensors="pt",
        ).to(device)
        with torch.inference_mode():
            if use_bf16:
                with torch.amp.autocast("cuda", dtype=torch.bfloat16):
                    h_pre, ext_m, r_pos, r_emb = encode_prefix(model, enc["input_ids"], enc["attention_mask"], freeze_layers)
            else:
                h_pre, ext_m, r_pos, r_emb = encode_prefix(model, enc["input_ids"], enc["attention_mask"], freeze_layers)

            p_acc = np.zeros((len(ch), 3), dtype=np.float32)
            lr_acc = np.zeros(len(ch), dtype=np.float32)
            for fs in fold_states:
                load_tail_state(model, fs, device)
                if use_bf16:
                    with torch.amp.autocast("cuda", dtype=torch.bfloat16):
                        logits = forward_tail(model, h_pre, ext_m, r_pos, r_emb, canon_order, freeze_layers).float()
                else:
                    logits = forward_tail(model, h_pre, ext_m, r_pos, r_emb, canon_order, freeze_layers)
                if binary:
                    logits_2 = logits[:, [CANON_DROP, CANON_REQ]]
                    p2 = torch.softmax(logits_2, dim=-1).cpu().numpy()
                    p_acc[:, CANON_DROP] += p2[:, 0]
                    p_acc[:, CANON_REQ] += p2[:, 1]
                    lr_acc += logits_2[:, 1].cpu().numpy()
                else:
                    p_acc += torch.softmax(logits, dim=-1).cpu().numpy()
                    lr_acc += logits[:, CANON_REQ].cpu().numpy()
            mean_probs[b : b + len(ch)] = p_acc / n_folds
            mean_logit_r[b : b + len(ch)] = lr_acc / n_folds

    del fold_states
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    return mean_probs, mean_logit_r


def _pred_lr_3(sc, clf, X: np.ndarray) -> np.ndarray:
    raw = clf.predict_proba(sc.transform(X))
    out = np.zeros((len(X), 3), dtype=np.float32)
    for col_i, cls in enumerate(clf.classes_):
        out[:, int(cls)] = raw[:, col_i]
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--queue", required=True)
    ap.add_argument("--db", required=True)
    ap.add_argument("--max", type=int, default=int(os.environ.get("ML_VERIFY_MAX", "30000")))
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    meta_path = SKILL_CE_DIR / "meta.json"
    if not meta_path.exists():
        print("verify: no trained meta.json; skipping")
        return 0
    meta = json.loads(meta_path.read_text(encoding="utf8"))
    if not meta.get("enabled"):
        print("verify: meta.enabled is false; skipping")
        return 0

    mv = meta["mv"]
    skill_enabled = bool(meta.get("skill_enabled"))
    skill_add_enabled = bool(meta.get("skill_add_enabled"))
    cond_enabled = bool(meta.get("cond_enabled"))
    freeze_layers = int(meta.get("freeze_layers", 6))
    n_folds = int(meta.get("n_folds", 5))
    skill_max_len = int(meta.get("skill_max_len", 192))
    add_max_len = int(meta.get("add_max_len", 160))
    cond_max_len = int(meta.get("cond_max_len", 144))

    db = sqlite3.connect(args.db)
    db.execute("CREATE TABLE IF NOT EXISTS ml_verify (key TEXT PRIMARY KEY, mv TEXT NOT NULL, json TEXT NOT NULL)")
    done = set() if args.force else {k for (k,) in db.execute("SELECT key FROM ml_verify WHERE mv = ?", (mv,))}

    todo = []
    with open(args.queue, encoding="utf8") as f:
        for line in f:
            if line.strip():
                ad = json.loads(line)
                if ad["key"] not in done:
                    todo.append(ad)
    if not todo:
        print("verify: nothing new")
        return 0
    todo = todo[: args.max]

    t0 = time.time()
    idx = ConceptIndex()

    t_prom_p_cfg = float(meta.get("thresholds", {}).get("t_prom_p", 1.01))
    t_drop_p_cfg = float(meta.get("thresholds", {}).get("t_drop_p", 1.01))
    skill_cands: list[tuple[int, dict]] = []
    if skill_enabled:
        for ai, ad in enumerate(todo):
            for c in idx.generate_rule_cands(ad):
                if c["src"] == "rule:r" or t_prom_p_cfg <= 1.0 or t_drop_p_cfg <= 1.0:
                    skill_cands.append((ai, c))

    add_cands: list[tuple[int, dict]] = []
    if skill_add_enabled:
        e5 = E5Retriever()
        add_lists = idx.generate_add_cands(
            todo,
            e5_retriever=e5,
            top_k=int(meta.get("add_top_k", 10)),
            min_sim=float(meta.get("add_min_sim", 0.86)),
        )
        del e5
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        for ai, cs in enumerate(add_lists):
            for c in cs:
                add_cands.append((ai, c))

    cond_cands: list[tuple[int, dict]] = []
    if cond_enabled:
        for ai, ad in enumerate(todo):
            rule_cond_any = {r["id"] for r in ad.get("ruleReqs", []) if r.get("t") == "condition"}
            for c in idx.generate_cond_cands(ad, skip_ids=rule_cond_any):
                cond_cands.append((ai, c))

    per_ad_actions: dict[int, list[dict]] = defaultdict(list)
    per_ad_adds: dict[int, list[dict]] = defaultdict(list)

    device = "cuda" if torch.cuda.is_available() else "cpu"
    use_bf16 = device == "cuda" and torch.cuda.is_bf16_supported()

    if skill_cands or add_cands or cond_cands:
        tok, model, canon_order = load_backbone(ROOT / meta.get("backbone", "verifier/models/nli"), device)
        model.eval()

        if skill_enabled and skill_cands:
            mean_probs, mean_logit_r = infer_5fold(
                tok,
                model,
                canon_order,
                freeze_layers,
                SKILL_CE_DIR,
                n_folds,
                [c for _, c in skill_cands],
                skill_max_len,
                device,
                use_bf16,
            )
            if meta.get("score_mode") == "meta" and (SKILL_CE_DIR / "meta.joblib").exists():
                fusion = joblib.load(SKILL_CE_DIR / "meta.joblib")
                X_meta = np.hstack([mean_probs, mean_logit_r[:, None], np.array([c["feats"] for _, c in skill_cands], dtype=np.float32)])
                is_r = np.array([c["src"] == "rule:r" for _, c in skill_cands], dtype=bool)
                scores = np.zeros_like(mean_probs)
                if is_r.any():
                    scores[is_r] = _pred_lr_3(fusion["scaler_r"], fusion["clf_r"], X_meta[is_r])
                if (~is_r).any():
                    scores[~is_r] = _pred_lr_3(fusion["scaler_other"], fusion["clf_other"], X_meta[~is_r])
            else:
                scores = mean_probs

            thrs = meta["thresholds"]
            t_keep_r = float(thrs["t_keep_r"])
            t_prom_p = float(thrs["t_prom_p"])
            t_drop_p = float(thrs.get("t_drop_p", 1.01))
            for i, (ai, c) in enumerate(skill_cands):
                pr = float(scores[i, CANON_REQ])
                src = c["src"]
                if src == "rule:r":
                    if pr < t_keep_r:
                        act = "drop" if scores[i, CANON_DROP] >= scores[i, CANON_PREF] else "demote_p"
                        per_ad_actions[ai].append({"id": c["cid"], "action": act})
                elif src == "rule:p":
                    if pr >= t_prom_p:
                        per_ad_actions[ai].append({"id": c["cid"], "action": "promote_r"})
                    elif float(scores[i, CANON_DROP]) >= t_drop_p:
                        per_ad_actions[ai].append({"id": c["cid"], "action": "drop"})

        if skill_add_enabled and add_cands:
            add_probs, _ = infer_5fold(
                tok,
                model,
                canon_order,
                freeze_layers,
                ROOT / meta.get("skill_add_dir", "verifier/models/skill-add"),
                n_folds,
                [c for _, c in add_cands],
                add_max_len,
                device,
                use_bf16,
                binary=True,
            )
            add_thr = float(meta["add_thr"])
            for i, (ai, c) in enumerate(add_cands):
                if float(add_probs[i, CANON_REQ]) >= add_thr:
                    per_ad_adds[ai].append({"id": c["cid"], "t": c["t"], "s": "r", "q": collapse(c["text"])[:220]})

        if cond_enabled and cond_cands:
            cond_probs, _ = infer_5fold(
                tok,
                model,
                canon_order,
                freeze_layers,
                ROOT / meta.get("cond_nli_dir", "verifier/models/cond-nli"),
                n_folds,
                [c for _, c in cond_cands],
                cond_max_len,
                device,
                use_bf16,
                binary=bool(meta.get("cond_binary", False)),
            )
            cond_thr = float(meta["cond_thr"])
            best_seg: dict[tuple[int, str], tuple[float, str]] = {}
            for i, (ai, c) in enumerate(cond_cands):
                p = float(cond_probs[i, CANON_REQ])
                key_c = (ai, c["cid"])
                if key_c not in best_seg or p > best_seg[key_c][0]:
                    best_seg[key_c] = (p, c["text"])
            for (ai, cid), (max_p, best_text) in best_seg.items():
                if max_p >= cond_thr:
                    per_ad_adds[ai].append({"id": cid, "t": "condition", "s": "r", "q": collapse(best_text)[:220]})

        del model
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    rows_db = []
    n_act = n_add = 0
    for ai, ad in enumerate(todo):
        acts = per_ad_actions.get(ai, [])
        adds = per_ad_adds.get(ai, [])
        n_act += len(acts)
        n_add += len(adds)
        payload = {"actions": acts, "add": adds}
        rows_db.append((ad["key"], mv, json.dumps(payload, ensure_ascii=False)))

    db.executemany("INSERT OR REPLACE INTO ml_verify (key, mv, json) VALUES (?, ?, ?)", rows_db)
    db.commit()
    print(f"verify: {len(todo)} ads (skill_cands={len(skill_cands)}, add_cands={len(add_cands)}, cond_cands={len(cond_cands)}) -> {n_act} actions, +{n_add} adds in {time.time() - t0:.1f}s ({mv})", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
