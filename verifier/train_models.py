"""Train offline 5-fold mDeBERTa-v3 condition NLI and skill verifier models.

Outputs (under verifier/models/):
  - cond-nli/fold_{0..4}.pt   5-fold binary condition NLI checkpoints
  - skill-ce/fold_{0..4}.pt   5-fold 3-class skill verifier checkpoints
  - skill-ce/meta.joblib      per-source LogisticRegression meta-calibrators
  - skill-ce/meta.json        version hash, thresholds, and OOF metrics
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import time
import warnings
from collections import Counter, defaultdict
from pathlib import Path

import joblib
import numpy as np
import torch
import torch.nn as nn
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.preprocessing import StandardScaler

os.environ.setdefault("HF_HUB_OFFLINE", "1")
warnings.filterwarnings("ignore")

from cands import CONCEPTS_PATH, MODELS, ConceptIndex, E5Retriever, ROOT, collapse, tok_list  # noqa: E402
from nli_model import (  # noqa: E402
    CANON_DROP,
    CANON_PREF,
    CANON_REQ,
    FREEZE_LAYERS,
    encode_prefix,
    extract_tail_state,
    forward_tail,
    freeze_bottom,
    load_backbone,
    load_tail_state,
)

TRAIN_JSONL = ROOT / "verifier" / "sample_data" / "demo_train.jsonl"
NLI_DIR = MODELS / "nli"
SKILL_CE_DIR = MODELS / "skill-ce"
SKILL_ADD_DIR = MODELS / "skill-add"
COND_NLI_DIR = MODELS / "cond-nli"

SEED = 42
BATCH_TRAIN = 8
GRAD_ACCUM = 2
BATCH_EVAL = 32

EPOCHS_COND = 5
LR_COND = 5e-5
MAX_LEN_COND = 144

EPOCHS_SKILL = 4
LR_SKILL = 4e-5
MAX_LEN_SKILL = 192

EPOCHS_ADD = 3
LR_ADD = 4e-5
MAX_LEN_ADD = 144


def set_seed(seed: int = SEED) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def make_strat_labels(ads: list[dict]) -> list[str]:
    fams = [ad.get("family", "rest") for ad in ads]
    fc = Counter(fams)
    return [f if fc[f] >= 5 else "other" for f in fams]


def prf(tp: int, fp: int, gold_total: int) -> tuple[float, float, float]:
    p = tp / max(1, tp + fp)
    r = tp / max(1, gold_total)
    f1 = 2 * p * r / max(1e-9, p + r)
    return p, r, f1


def run_split_parity(model, rows_sample: list[dict], tok, canon_order: list[int], max_len: int, device: str, use_bf16: bool, label: str, binary: bool = False) -> None:
    enc = tok(
        [r["premise"] for r in rows_sample],
        [r["hypothesis"] for r in rows_sample],
        padding=True,
        truncation=True,
        max_length=max_len,
        return_tensors="pt",
    ).to(device)
    order = [canon_order[CANON_DROP], canon_order[CANON_REQ]] if binary else canon_order
    with torch.inference_mode():
        if use_bf16:
            with torch.amp.autocast("cuda", dtype=torch.bfloat16):
                full_l = model(**enc).logits[:, order].float()
                h_pre, ext_m, r_pos, r_emb = encode_prefix(model, enc["input_ids"], enc["attention_mask"], FREEZE_LAYERS)
                split_all = forward_tail(model, h_pre, ext_m, r_pos, r_emb, canon_order, FREEZE_LAYERS).float()
                split_l = split_all[:, [CANON_DROP, CANON_REQ]] if binary else split_all
        else:
            full_l = model(**enc).logits[:, order]
            h_pre, ext_m, r_pos, r_emb = encode_prefix(model, enc["input_ids"], enc["attention_mask"], FREEZE_LAYERS)
            split_all = forward_tail(model, h_pre, ext_m, r_pos, r_emb, canon_order, FREEZE_LAYERS)
            split_l = split_all[:, [CANON_DROP, CANON_REQ]] if binary else split_all
    diff = float((full_l - split_l).abs().max().item())
    tol = 1e-2 if use_bf16 else 1e-4
    print(f"  [{label}] Split-backbone parity check: max_abs_diff={diff:.6f} (tol={tol})", flush=True)
    if diff >= tol:
        raise RuntimeError(f"[{label}] Split-backbone parity failed: diff={diff} >= {tol}")


def fit_nli_5fold(
    ads: list[dict],
    rows: list[dict],
    out_dir: Path,
    epochs: int,
    lr: float,
    max_len: int,
    label_smoothing: float,
    label: str,
    binary: bool = False,
    class_weights: list[float] | None = None,
) -> tuple[np.ndarray, np.ndarray, list[float], list[int]]:
    t0 = time.time()
    out_dir.mkdir(parents=True, exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    use_bf16 = device == "cuda" and torch.cuda.is_bf16_supported()
    print(f"\n[{label}] Training 5-fold mDeBERTa (rows={len(rows)}, binary={binary}, ls={label_smoothing}, cw={class_weights}, epochs={epochs}, lr={lr}, max_len={max_len}, bs={BATCH_TRAIN}x{GRAD_ACCUM}, freeze={FREEZE_LAYERS}, bf16={use_bf16})", flush=True)

    fams_s = make_strat_labels(ads)
    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)
    oof_probs = np.zeros((len(rows), 3), dtype=np.float32)
    oof_logits = np.zeros((len(rows), 3), dtype=np.float32)
    fold_losses: list[float] = []
    parity_checked = False
    canon_order_saved: list[int] = []

    for fold, (tr_ads, va_ads) in enumerate(skf.split(range(len(ads)), fams_s)):
        tr_set, va_set = set(tr_ads), set(va_ads)
        tr_idx = [i for i, r in enumerate(rows) if r["ai"] in tr_set]
        va_idx = [i for i, r in enumerate(rows) if r["ai"] in va_set]

        tok, model, canon_order = load_backbone(NLI_DIR, device)
        canon_order_saved = canon_order
        order = [canon_order[CANON_DROP], canon_order[CANON_REQ]] if binary else canon_order
        freeze_bottom(model, FREEZE_LAYERS)

        w_t = torch.tensor(class_weights, dtype=torch.float32, device=device) if class_weights else None
        loss_fn = nn.CrossEntropyLoss(weight=w_t, label_smoothing=label_smoothing) if label_smoothing > 0 else nn.CrossEntropyLoss(weight=w_t)
        params = [p for p in model.parameters() if p.requires_grad]
        opt = torch.optim.AdamW(params, lr=lr, weight_decay=0.02)
        steps_per_ep = max(1, math.ceil(math.ceil(len(tr_idx) / BATCH_TRAIN) / GRAD_ACCUM))
        total_steps = max(1, steps_per_ep * epochs)
        warmup = max(1, int(0.1 * total_steps))

        def lr_lambda(step: int) -> float:
            if step < warmup:
                return float(step + 1) / float(warmup)
            prog = (step - warmup) / max(1, total_steps - warmup)
            return max(0.05, 0.5 * (1.0 + math.cos(math.pi * prog)))

        sched = torch.optim.lr_scheduler.LambdaLR(opt, lr_lambda)
        best_val_loss = 1e9
        best_p = None
        best_l = None
        best_tail = None

        for ep in range(1, epochs + 1):
            model.train()
            random.shuffle(tr_idx)
            opt.zero_grad(set_to_none=True)
            n_batches = math.ceil(len(tr_idx) / BATCH_TRAIN)
            for bi, i in enumerate(range(0, len(tr_idx), BATCH_TRAIN)):
                ch = [rows[j] for j in tr_idx[i : i + BATCH_TRAIN]]
                enc = tok(
                    [r["premise"] for r in ch],
                    [r["hypothesis"] for r in ch],
                    padding=True,
                    truncation=True,
                    max_length=max_len,
                    return_tensors="pt",
                ).to(device)
                yb = torch.tensor([r["y"] for r in ch], dtype=torch.long, device=device)
                if use_bf16:
                    with torch.amp.autocast("cuda", dtype=torch.bfloat16):
                        raw_logits = model(**enc).logits
                        logits = raw_logits[:, order].float()
                        loss = loss_fn(logits, yb)
                else:
                    raw_logits = model(**enc).logits
                    logits = raw_logits[:, order]
                    loss = loss_fn(logits, yb)
                if not torch.isfinite(loss):
                    raise RuntimeError(f"[{label}] Non-finite training loss at fold={fold} ep={ep}")
                (loss / GRAD_ACCUM).backward()
                if (bi + 1) % GRAD_ACCUM == 0 or (bi + 1) == n_batches:
                    torch.nn.utils.clip_grad_norm_(params, 1.0)
                    opt.step()
                    sched.step()
                    opt.zero_grad(set_to_none=True)

            model.eval()
            ps, ls = [], []
            vloss, vn = 0.0, 0
            with torch.inference_mode():
                for i in range(0, len(va_idx), BATCH_EVAL):
                    ch = [rows[j] for j in va_idx[i : i + BATCH_EVAL]]
                    enc = tok(
                        [r["premise"] for r in ch],
                        [r["hypothesis"] for r in ch],
                        padding=True,
                        truncation=True,
                        max_length=max_len,
                        return_tensors="pt",
                    ).to(device)
                    yb = torch.tensor([r["y"] for r in ch], dtype=torch.long, device=device)
                    if use_bf16:
                        with torch.amp.autocast("cuda", dtype=torch.bfloat16):
                            logits = model(**enc).logits[:, order].float()
                    else:
                        logits = model(**enc).logits[:, order]
                    vloss += float(loss_fn(logits, yb)) * len(ch)
                    vn += len(ch)
                    p_np = torch.softmax(logits, dim=-1).cpu().numpy()
                    l_np = logits.cpu().numpy()
                    if binary:
                        p3 = np.zeros((len(p_np), 3), dtype=np.float32)
                        p3[:, CANON_DROP] = p_np[:, 0]
                        p3[:, CANON_REQ] = p_np[:, 1]
                        l3 = np.zeros((len(l_np), 3), dtype=np.float32)
                        l3[:, CANON_DROP] = l_np[:, 0]
                        l3[:, CANON_REQ] = l_np[:, 1]
                        ps.append(p3)
                        ls.append(l3)
                    else:
                        ps.append(p_np)
                        ls.append(l_np)

            vloss /= max(1, vn)
            if vloss < best_val_loss:
                best_val_loss = vloss
                best_p = np.vstack(ps)
                best_l = np.vstack(ls)
                best_tail = extract_tail_state(model, FREEZE_LAYERS)

            if not parity_checked:
                run_split_parity(model, [rows[j] for j in va_idx[: min(8, len(va_idx))]], tok, canon_order, max_len, device, use_bf16, label, binary=binary)
                parity_checked = True

        oof_probs[va_idx] = best_p
        oof_logits[va_idx] = best_l
        fold_losses.append(round(best_val_loss, 4))
        torch.save(best_tail, out_dir / f"fold_{fold}.pt")
        del model, opt, sched, best_tail
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        print(f"  [{label}] Fold {fold+1}/5 saved ({time.time()-t0:.0f}s) best_val_loss={best_val_loss:.4f}", flush=True)

    return oof_probs, oof_logits, fold_losses, canon_order_saved


def _eval_saved_5fold(
    ads: list[dict],
    rows: list[dict],
    fold_dir: Path,
    max_len: int,
    label: str,
    binary: bool = False,
) -> tuple[np.ndarray, np.ndarray, list[int]]:
    """Runs strictly out-of-fold 5-fold inference using saved tail checkpoints (~5-20s on GPU)."""
    t0 = time.time()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    use_bf16 = device == "cuda" and torch.cuda.is_bf16_supported()
    tok, model, canon_order = load_backbone(NLI_DIR, device)
    model.eval()
    order = [canon_order[CANON_DROP], canon_order[CANON_REQ]] if binary else canon_order
    fams_s = make_strat_labels(ads)
    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)
    oof_probs = np.zeros((len(rows), 3), dtype=np.float32)
    oof_logits = np.zeros((len(rows), 3), dtype=np.float32)

    for fold, (_, va_ads) in enumerate(skf.split(range(len(ads)), fams_s)):
        va_set = set(va_ads)
        va_idx = [i for i, r in enumerate(rows) if r["ai"] in va_set]
        fs = {k: v.to(device) for k, v in torch.load(fold_dir / f"fold_{fold}.pt", map_location="cpu", weights_only=True).items()}
        load_tail_state(model, fs, device)
        with torch.inference_mode():
            for b in range(0, len(va_idx), BATCH_EVAL):
                ch = [rows[j] for j in va_idx[b : b + BATCH_EVAL]]
                enc = tok(
                    [r["premise"] for r in ch],
                    [r["hypothesis"] for r in ch],
                    padding=True,
                    truncation=True,
                    max_length=max_len,
                    return_tensors="pt",
                ).to(device)
                if use_bf16:
                    with torch.amp.autocast("cuda", dtype=torch.bfloat16):
                        logits = model(**enc).logits[:, order].float()
                else:
                    logits = model(**enc).logits[:, order]
                p_np = torch.softmax(logits, dim=-1).cpu().numpy()
                l_np = logits.cpu().numpy()
                for k, j in enumerate(va_idx[b : b + BATCH_EVAL]):
                    if binary:
                        oof_probs[j, CANON_DROP] = p_np[k, 0]
                        oof_probs[j, CANON_REQ] = p_np[k, 1]
                        oof_logits[j, CANON_DROP] = l_np[k, 0]
                        oof_logits[j, CANON_REQ] = l_np[k, 1]
                    else:
                        oof_probs[j] = p_np[k]
                        oof_logits[j] = l_np[k]
    del model
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    print(f"[{label}] Recalibrated saved 5 folds on {len(rows)} rows in {time.time()-t0:.1f}s", flush=True)
    return oof_probs, oof_logits, canon_order


def _build_cond_rows(ads: list[dict], idx: ConceptIndex):
    rows: list[dict] = []
    gold_by_ad: list[set[str]] = []
    rule_r_by_ad: list[set[str]] = []
    rule_any_by_ad: list[set[str]] = []
    covered_gold = 0
    total_gold = 0

    for ai, ad in enumerate(ads):
        g_conds = [g for g in ad["gold"] if g.get("t") == "condition" and g.get("s") == "r" and not str(g.get("id", "")).startswith("x:")]
        g_ids = {g["id"] for g in g_conds}
        gold_by_ad.append(g_ids)
        total_gold += len(g_ids)
        rule_r_by_ad.append({r["id"] for r in ad.get("ruleReqs", []) if r.get("t") == "condition" and r.get("s") == "r"})
        rule_any_by_ad.append({r["id"] for r in ad.get("ruleReqs", []) if r.get("t") == "condition"})

        cands = idx.generate_cond_cands(ad)
        by_cid: dict[str, list[int]] = defaultdict(list)
        start_idx = len(rows)
        for c in cands:
            by_cid[c["cid"]].append(len(rows))
            rows.append({
                "ai": ai,
                "cid": c["cid"],
                "y": 0,
                "premise": c["premise"],
                "hypothesis": c["hypothesis"],
            })

        matched_cids: set[str] = set()
        for g in g_conds:
            cid = g["id"]
            r_idxs = by_cid.get(cid, [])
            if not r_idxs:
                continue
            matched_cids.add(cid)
            gq = collapse(g.get("q", "")).lower()
            gq_toks = set(tok_list(gq))
            sub_hits: list[int] = []
            for ri in r_idxs:
                tc = collapse(cands[ri - start_idx]["text"]).lower()
                if gq and (gq[:24] in tc or tc[:24] in gq or gq in tc or tc in gq):
                    sub_hits.append(ri)
            if sub_hits:
                for ri in sub_hits:
                    rows[ri]["y"] = 1
            elif gq_toks:
                best_ri = max(r_idxs, key=lambda ri: len(gq_toks & set(tok_list(cands[ri - start_idx]["text"]))))
                rows[best_ri]["y"] = 1
            else:
                rows[r_idxs[0]]["y"] = 1
        covered_gold += len(matched_cids)

    pos_n = sum(1 for r in rows if r["y"] == 1)
    print(
        f"cond-nli cands={len(rows)} (pos={pos_n}, neg={len(rows)-pos_n}) | "
        f"ad-level ceiling={covered_gold}/{total_gold}={100*covered_gold/max(1, total_gold):.1f}%",
        flush=True,
    )
    return rows, gold_by_ad, rule_r_by_ad, rule_any_by_ad, total_gold


def _finalize_cond_nli(
    ads: list[dict],
    rows: list[dict],
    gold_by_ad: list[set[str]],
    rule_r_by_ad: list[set[str]],
    rule_any_by_ad: list[set[str]],
    total_gold: int,
    oof_probs: np.ndarray,
    fold_losses: list[float],
    canon_order: list[int],
) -> dict:
    ad_max: list[dict[str, float]] = [defaultdict(float) for _ in range(len(ads))]
    for i, r in enumerate(rows):
        p = float(oof_probs[i, CANON_REQ])
        if p > ad_max[r["ai"]][r["cid"]]:
            ad_max[r["ai"]][r["cid"]] = p

    base_tp = sum(len(gold_by_ad[ai] & rule_r_by_ad[ai]) for ai in range(len(ads)))
    base_fp = sum(len(rule_r_by_ad[ai] - gold_by_ad[ai]) for ai in range(len(ads)))
    base_fn = sum(len(gold_by_ad[ai] - rule_r_by_ad[ai]) for ai in range(len(ads)))
    bp, br, bf1 = prf(base_tp, base_fp, base_tp + base_fn)
    print(f"\ncond-nli Rules v9 BASELINE on TRAIN: P={100*bp:.2f}% R={100*br:.2f}% F1={100*bf1:.2f}% (TP={base_tp} FP={base_fp} FN={base_fn})", flush=True)

    print("\n--- COND-NLI 5-FOLD OOF STANDALONE (ZERO RULES) ---", flush=True)
    for thr in (0.45, 0.50, 0.55, 0.60, 0.70, 0.75, 0.80, 0.85, 0.90):
        tp = fp = 0
        for ai in range(len(ads)):
            pred = {cid for cid, p in ad_max[ai].items() if p >= thr}
            tp += len(pred & gold_by_ad[ai])
            fp += len(pred - gold_by_ad[ai])
        p, r, f1 = prf(tp, fp, total_gold)
        print(f"  thr>={thr:.2f}: P={100*p:5.1f}% R={100*r:5.1f}% F1={100*f1:5.1f}% (TP={tp:3d} FP={fp:3d})", flush=True)

    print("\n--- COND-NLI 5-FOLD OOF COMBINED (Rules | CondNLI on !rule_cond_any) ---", flush=True)
    for thr in (0.45, 0.50, 0.55, 0.60, 0.70, 0.75, 0.80, 0.85, 0.90):
        add_tp = add_fp = 0
        for ai in range(len(ads)):
            for cid, p in ad_max[ai].items():
                if cid not in rule_any_by_ad[ai] and p >= thr:
                    if cid in gold_by_ad[ai]:
                        add_tp += 1
                    else:
                        add_fp += 1
        cp, cr, cf1 = prf(base_tp + add_tp, base_fp + add_fp, total_gold)
        print(f"  thr>={thr:.2f}: P={100*cp:5.1f}% R={100*cr:5.1f}% F1={100*cf1:5.1f}% (+TP={add_tp:2d} +FP={add_fp:2d})", flush=True)

    # Select peak standalone F1 on 5-fold OOF (P >= 0.80 & R >= 0.80 primary, fallback P >= 0.83 & R >= 0.70)
    def pick_standalone(min_p: float, min_r: float) -> tuple[float, float, float, float, int, int] | None:
        best = None
        for thr in np.linspace(0.45, 0.92, 48):
            t_val = round(float(thr), 2)
            tp = fp = 0
            for ai in range(len(ads)):
                pred = {cid for cid, p in ad_max[ai].items() if p >= t_val}
                tp += len(pred & gold_by_ad[ai])
                fp += len(pred - gold_by_ad[ai])
            sp, sr, sf1 = prf(tp, fp, total_gold)
            if sp >= min_p and sr >= min_r:
                cand = (sf1, sr, sp, t_val, tp, fp)
                if best is None or cand > best:
                    best = cand
        return best

    picked = pick_standalone(0.80, 0.80) or pick_standalone(0.83, 0.70)
    if picked is None:
        cond_thr = 1.01
        sp, sr, sf1 = 0.0, 0.0, 0.0
        cp, cr, cf1, add_tp, add_fp = bp, br, bf1, 0, 0
    else:
        sf1, sr, sp, cond_thr, _, _ = picked
        add_tp = add_fp = 0
        for ai in range(len(ads)):
            for cid, p in ad_max[ai].items():
                if cid not in rule_any_by_ad[ai] and p >= cond_thr:
                    if cid in gold_by_ad[ai]:
                        add_tp += 1
                    else:
                        add_fp += 1
        cp, cr, cf1 = prf(base_tp + add_tp, base_fp + add_fp, total_gold)
    cond_enabled = bool(cond_thr <= 1.0)
    print(
        f"\ncond-nli SELECTED (standalone OOF): enabled={cond_enabled} cond_thr={cond_thr} -> "
        f"standalone={100*sp:.2f}/{100*sr:.2f} F1={100*sf1:.2f}% | "
        f"combined={100*cp:.2f}/{100*cr:.2f} F1={100*cf1:.2f}% (+TP={add_tp} +FP={add_fp})",
        flush=True,
    )
    return {
        "cond_enabled": cond_enabled,
        "cond_thr": cond_thr,
        "cond_fold_losses": fold_losses,
        "canon_order": canon_order,
        "oof_cond": {
            "baseline_p": round(bp, 4),
            "baseline_r": round(br, 4),
            "baseline_f1": round(bf1, 4),
            "standalone_p": round(sp, 4),
            "standalone_r": round(sr, 4),
            "standalone_f1": round(sf1, 4),
            "p": round(cp, 4),
            "r": round(cr, 4),
            "f1": round(cf1, 4),
            "add_tp": add_tp,
            "add_fp": add_fp,
            "gold_r": total_gold,
        },
    }


def recalibrate_cond_from_saved(ads: list[dict], idx: ConceptIndex, existing_losses: list[float]) -> dict:
    """Runs OOF inference using saved verifier/models/cond-nli/fold_{0..4}.pt and recalibrates cond_thr (~5s)."""
    rows, gold_by_ad, rule_r_by_ad, rule_any_by_ad, total_gold = _build_cond_rows(ads, idx)
    oof_probs, _, canon_order = _eval_saved_5fold(ads, rows, COND_NLI_DIR, MAX_LEN_COND, "cond-nli", binary=True)
    return _finalize_cond_nli(ads, rows, gold_by_ad, rule_r_by_ad, rule_any_by_ad, total_gold, oof_probs, existing_losses, canon_order)


def train_cond_nli(ads: list[dict], idx: ConceptIndex) -> dict:
    """Trains 5-fold mDeBERTa Condition NLI over all non-boilerplate segments strictly on TRAIN."""
    rows, gold_by_ad, rule_r_by_ad, rule_any_by_ad, total_gold = _build_cond_rows(ads, idx)
    oof_probs, _, fold_losses, canon_order = fit_nli_5fold(
        ads, rows, COND_NLI_DIR, EPOCHS_COND, LR_COND, MAX_LEN_COND, 0.0, "cond-nli", binary=True, class_weights=[1.0, 1.6]
    )
    return _finalize_cond_nli(ads, rows, gold_by_ad, rule_r_by_ad, rule_any_by_ad, total_gold, oof_probs, fold_losses, canon_order)


def _fit_lr_group(X: np.ndarray, y: np.ndarray, mask: np.ndarray) -> tuple[StandardScaler, LogisticRegression]:
    sub_X = X[mask]
    sub_y = y[mask]
    sc = StandardScaler().fit(sub_X)
    clf = LogisticRegression(C=0.5, max_iter=1000)
    clf.fit(sc.transform(sub_X), sub_y)
    return sc, clf


def _pred_lr_3(sc: StandardScaler, clf: LogisticRegression, X: np.ndarray) -> np.ndarray:
    raw = clf.predict_proba(sc.transform(X))
    out = np.zeros((len(X), 3), dtype=np.float32)
    for col_i, cls in enumerate(clf.classes_):
        out[:, int(cls)] = raw[:, col_i]
    return out


def search_skill_thresholds(
    probs: np.ndarray,
    src_all: list[str],
    y_all: np.ndarray,
    gold_r_total: int,
    bp: float,
    br: float,
    base_tp: int,
    base_fp: int,
    label: str,
) -> tuple[float, float, float, int, int, dict[str, float], bool]:
    # Non-rule:r candidate thresholds requiring >= 6 OOF TP and >= 80% addition precision (plus abstain 1.01)
    other_cands: dict[str, list[float]] = {}
    for src in ("rule:p", "lex", "stem"):
        idxs = [i for i, s in enumerate(src_all) if s == src]
        opts = [1.01]
        for min_p in (0.80, 0.85, 0.90):
            for thr in np.linspace(0.45, 0.95, 51):
                t_val = round(float(thr), 2)
                tp = sum(1 for i in idxs if probs[i, CANON_REQ] >= t_val and y_all[i] == CANON_REQ)
                fp = sum(1 for i in idxs if probs[i, CANON_REQ] >= t_val and y_all[i] != CANON_REQ)
                if tp >= 6 and tp / max(1, tp + fp) >= min_p:
                    opts.append(t_val)
                    break
        other_cands[src] = sorted(set(opts))

    best = None
    best_fallback = None
    r_grid = (0.0, 0.02, 0.04, 0.06, 0.08, 0.10, 0.12, 0.15, 0.18, 0.20, 0.22, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50)
    r_idx = [i for i, s in enumerate(src_all) if s == "rule:r"]
    p_idx = [i for i, s in enumerate(src_all) if s == "rule:p"]
    l_idx = [i for i, s in enumerate(src_all) if s == "lex"]
    s_idx = [i for i, s in enumerate(src_all) if s == "stem"]

    def count_src(idxs: list[int], thr: float) -> tuple[int, int]:
        if thr > 1.0:
            return 0, 0
        tp = sum(1 for i in idxs if probs[i, CANON_REQ] >= thr and y_all[i] == CANON_REQ)
        fp = sum(1 for i in idxs if probs[i, CANON_REQ] >= thr and y_all[i] != CANON_REQ)
        return tp, fp

    p_stats = {t: count_src(p_idx, t) for t in other_cands["rule:p"]}
    l_stats = {t: count_src(l_idx, t) for t in other_cands["lex"]}
    s_stats = {t: count_src(s_idx, t) for t in other_cands["stem"]}

    for tr_r in r_grid:
        tp_r, fp_r = count_src(r_idx, tr_r)
        # Prior-adjusted unseen-stream expected F1 (P0=0.80 Bayes prior over TRAIN OOF retention rates)
        keep_tp_r = tp_r / max(1, base_tp)
        keep_fp_r = fp_r / max(1, base_fp)
        p_adj = (0.80 * keep_tp_r) / max(1e-9, 0.80 * keep_tp_r + 0.20 * keep_fp_r)
        r_adj = 0.80 * keep_tp_r
        f1_adj = 2 * p_adj * r_adj / max(1e-9, p_adj + r_adj)
        for tr_p in other_cands["rule:p"]:
            tp_p, fp_p = p_stats[tr_p]
            for tr_l in other_cands["lex"]:
                tp_l, fp_l = l_stats[tr_l]
                for tr_s in other_cands["stem"]:
                    tp_s, fp_s = s_stats[tr_s]
                    tp = tp_r + tp_p + tp_l + tp_s
                    fp = fp_r + fp_p + fp_l + fp_s
                    p, r, f1 = prf(tp, fp, gold_r_total)
                    thrs = {"t_keep_r": tr_r, "t_prom_p": tr_p, "t_add_lex": tr_l, "t_add_stem": tr_s}
                    cand_fb = (round(f1, 6), round(p, 6), f1, p, r, tp, fp, thrs)
                    if best_fallback is None or cand_fb[:2] > best_fallback[:2]:
                        best_fallback = cand_fb
                    if p >= bp and r >= br - 0.007:
                        key = (round(f1_adj, 6), round(f1, 6), round(p, 6))
                        if best is None or key > best[0]:
                            best = (key, f1, p, r, tp, fp, thrs)

    if best is not None:
        _, f1, p, r, tp, fp, thrs = best
        meets_guard = True
    else:
        _, _, f1, p, r, tp, fp, thrs = best_fallback
        meets_guard = False
    print(
        f"  [{label}] best: P={100*p:.2f}% R={100*r:.2f}% F1={100*f1:.2f}% (TP={tp} FP={fp}, guard={meets_guard}) thrs={thrs}",
        flush=True,
    )
    return f1, p, r, tp, fp, thrs, meets_guard


def _build_skill_rows(ads: list[dict], idx: ConceptIndex) -> tuple[list[dict], np.ndarray, list[str], int, int, int, float, float, float]:
    rows: list[dict] = []
    gold_r_total = 0
    for ai, ad in enumerate(ads):
        g_all = {g["id"]: g for g in ad["gold"] if g.get("t") in ("skill", "tool") and g.get("id") in idx.cmap}
        gold_r_total += sum(1 for g in g_all.values() if g.get("s") == "r")
        for c in idx.generate_rule_cands(ad):
            g = g_all.get(c["cid"])
            y = CANON_REQ if (g and g.get("s") == "r") else (CANON_PREF if (g and g.get("s") == "p") else CANON_DROP)
            rows.append({
                "ai": ai,
                "cid": c["cid"],
                "y": y,
                "src": c["src"],
                "premise": c["premise"],
                "hypothesis": c["hypothesis"],
            })

    y_all = np.array([r["y"] for r in rows], dtype=np.int64)
    src_all = [r["src"] for r in rows]
    base_tp = sum(1 for r in rows if r["src"] == "rule:r" and r["y"] == CANON_REQ)
    base_fp = sum(1 for r in rows if r["src"] == "rule:r" and r["y"] != CANON_REQ)
    bp, br, bf1 = prf(base_tp, base_fp, gold_r_total)
    print(
        f"\nskill-ce rule cands={len(rows)} (gold_r={gold_r_total})\n"
        f"Rules v9 BASELINE on TRAIN: P={100*bp:.2f}% R={100*br:.2f}% F1={100*bf1:.2f}% (TP={base_tp} FP={base_fp})",
        flush=True,
    )
    for src in ("rule:r", "rule:p"):
        sub = [r for r in rows if r["src"] == src]
        print(f"  {src:7s}: n={len(sub):4d}, r={sum(r['y']==CANON_REQ for r in sub):3d}, p={sum(r['y']==CANON_PREF for r in sub):3d}, drop={sum(r['y']==CANON_DROP for r in sub):3d}", flush=True)
    return rows, y_all, src_all, gold_r_total, base_tp, base_fp, bp, br, bf1


def _finalize_skill_verifier(
    rows: list[dict],
    y_all: np.ndarray,
    src_all: list[str],
    gold_r_total: int,
    base_tp: int,
    base_fp: int,
    bp: float,
    br: float,
    bf1: float,
    oof_probs: np.ndarray,
    fold_losses: list[float],
    canon_order: list[int],
) -> dict:
    r_idx = [i for i, s in enumerate(src_all) if s == "rule:r"]
    p_idx = [i for i, s in enumerate(src_all) if s == "rule:p"]

    print("\n--- SKILL-CE SPECIALIST 5-FOLD OOF: rule:r PRUNING SWEEP ---", flush=True)
    tier1 = tier2 = tier3 = None
    for thr in (0.0, 0.04, 0.06, 0.08, 0.10, 0.12, 0.14, 0.16, 0.18, 0.20, 0.22, 0.25, 0.28, 0.32, 0.36, 0.40, 0.45, 0.50):
        tp = sum(1 for i in r_idx if oof_probs[i, CANON_REQ] >= thr and y_all[i] == CANON_REQ)
        fp = sum(1 for i in r_idx if oof_probs[i, CANON_REQ] >= thr and y_all[i] != CANON_REQ)
        p, r, f1 = prf(tp, fp, gold_r_total)
        keep_tp = tp / max(1, base_tp)
        keep_fp = fp / max(1, base_fp)
        p_adj = (0.80 * keep_tp) / max(1e-9, 0.80 * keep_tp + 0.20 * keep_fp)
        r_adj = 0.80 * keep_tp
        f1_adj = 2 * p_adj * r_adj / max(1e-9, p_adj + r_adj)
        fp_drop_r = (base_fp - fp) / max(1, base_fp)
        tp_drop_r = (base_tp - tp) / max(1, base_tp)
        ratio = fp_drop_r / max(1e-6, tp_drop_r) if tp_drop_r > 0 else float("inf")
        print(
            f"  t_keep_r>={thr:.2f}: TP={tp} ({tp-base_tp:+d}) FP={fp} ({fp-base_fp:+d}) "
            f"P={100*p:.2f}% R={100*r:.2f}% F1={100*f1:.2f}% p_adj={100*p_adj:.2f}% f1_adj={100*f1_adj:.2f}% fp/tp_drop_rate={ratio:.2f}x",
            flush=True,
        )
        if keep_tp >= 0.975 and p_adj >= 0.835 and ratio >= 10.0 and p > bp:
            cand = (round(f1_adj, 6), round(p_adj, 6), round(keep_tp, 6), thr, tp, fp)
            if tier1 is None or cand > tier1:
                tier1 = cand
        if keep_tp >= 0.968 and ratio >= 7.0 and p > bp:
            cand = (round(p_adj, 6), round(f1_adj, 6), round(keep_tp, 6), thr, tp, fp)
            if tier2 is None or cand > tier2:
                tier2 = cand
        if keep_tp >= 0.97 and p > bp:
            cand = (round(f1_adj, 6), round(p_adj, 6), round(f1, 6), thr, tp, fp)
            if tier3 is None or cand > tier3:
                tier3 = cand

    best_r = tier1 or tier2 or tier3
    t_keep_r = best_r[3] if best_r else 0.0
    tp_r = best_r[4] if best_r else base_tp
    fp_r = best_r[5] if best_r else base_fp

    print("\n--- SKILL-CE SPECIALIST 5-FOLD OOF: rule:p PROMOTION SWEEP ---", flush=True)
    t_prom_p = 1.01
    tp_p = fp_p = 0
    for thr in (0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95):
        tp = sum(1 for i in p_idx if oof_probs[i, CANON_REQ] >= thr and y_all[i] == CANON_REQ)
        fp = sum(1 for i in p_idx if oof_probs[i, CANON_REQ] >= thr and y_all[i] != CANON_REQ)
        prec = tp / max(1, tp + fp)
        print(f"  t_prom_p>={thr:.2f}: +TP={tp:3d} +FP={fp:3d} P={100*prec:5.1f}%", flush=True)
        if t_prom_p > 1.0 and tp >= 5 and prec >= 0.75:
            t_prom_p = thr
            tp_p, fp_p = tp, fp

    print("\n--- SKILL-CE SPECIALIST 5-FOLD OOF: rule:p DROP SWEEP ---", flush=True)
    p_base_tp = sum(1 for i in p_idx if y_all[i] != CANON_DROP)
    p_base_fp = sum(1 for i in p_idx if y_all[i] == CANON_DROP)
    _, _, p_base_f1 = prf(p_base_tp, p_base_fp, p_base_tp)
    t_drop_p = 1.01
    best_p_f1 = p_base_f1
    for thr in (0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90):
        tp = sum(1 for i in p_idx if oof_probs[i, CANON_DROP] < thr and y_all[i] != CANON_DROP)
        fp = sum(1 for i in p_idx if oof_probs[i, CANON_DROP] < thr and y_all[i] == CANON_DROP)
        p_prec, p_rec, p_f1 = prf(tp, fp, p_base_tp)
        print(f"  t_drop_p>={thr:.2f}: TP={tp} ({tp-p_base_tp:+d}) FP={fp} ({fp-p_base_fp:+d}) P={100*p_prec:.2f}% R={100*p_rec:.2f}% F1={100*p_f1:.2f}%", flush=True)
        if p_rec >= 0.90 and p_f1 > best_p_f1 + 0.002:
            best_p_f1 = p_f1
            t_drop_p = thr

    tot_tp = tp_r + tp_p
    tot_fp = fp_r + fp_p
    oof_p, oof_r, oof_f1 = prf(tot_tp, tot_fp, gold_r_total)
    thrs = {"t_keep_r": t_keep_r, "t_prom_p": t_prom_p, "t_drop_p": t_drop_p, "t_add_lex": 1.01, "t_add_stem": 1.01}
    skill_enabled = bool(t_keep_r > 0.0 or t_prom_p <= 1.0 or t_drop_p <= 1.0)
    print(
        f"\nskill-ce SELECTED: mode=direct enabled={skill_enabled} thrs={thrs} -> "
        f"P={100*oof_p:.2f}% R={100*oof_r:.2f}% F1={100*oof_f1:.2f}% (dP={100*(oof_p-bp):+.2f}, dR={100*(oof_r-br):+.2f})",
        flush=True,
    )
    return {
        "skill_enabled": skill_enabled,
        "score_mode": "direct",
        "thresholds": thrs,
        "skill_fold_losses": fold_losses,
        "canon_order": canon_order,
        "oof_skills": {
            "baseline_p": round(bp, 4),
            "baseline_r": round(br, 4),
            "baseline_f1": round(bf1, 4),
            "p": round(oof_p, 4),
            "r": round(oof_r, 4),
            "f1": round(oof_f1, 4),
            "tp": tot_tp,
            "fp": tot_fp,
            "gold_r": gold_r_total,
        },
    }


def recalibrate_skill_from_saved(ads: list[dict], idx: ConceptIndex, existing_losses: list[float]) -> dict:
    """Runs OOF inference using saved verifier/models/skill-ce/fold_{0..4}.pt and recalibrates thresholds (~12s)."""
    rows, y_all, src_all, gold_r_total, base_tp, base_fp, bp, br, bf1 = _build_skill_rows(ads, idx)
    oof_probs, _, canon_order = _eval_saved_5fold(ads, rows, SKILL_CE_DIR, MAX_LEN_SKILL, "skill-ce", binary=False)
    return _finalize_skill_verifier(rows, y_all, src_all, gold_r_total, base_tp, base_fp, bp, br, bf1, oof_probs, existing_losses, canon_order)


def train_skill_verifier(ads: list[dict], idx: ConceptIndex) -> dict:
    """Trains specialist 5-fold mDeBERTa Skill/Tool Verifier (rule:r/rule:p) strictly on TRAIN."""
    SKILL_CE_DIR.mkdir(parents=True, exist_ok=True)
    rows, y_all, src_all, gold_r_total, base_tp, base_fp, bp, br, bf1 = _build_skill_rows(ads, idx)
    oof_probs, _, fold_losses, canon_order = fit_nli_5fold(
        ads, rows, SKILL_CE_DIR, EPOCHS_SKILL, LR_SKILL, MAX_LEN_SKILL, 0.02, "skill-ce", binary=False, class_weights=[1.35, 1.0, 1.0]
    )
    return _finalize_skill_verifier(rows, y_all, src_all, gold_r_total, base_tp, base_fp, bp, br, bf1, oof_probs, fold_losses, canon_order)


def _build_skill_add_rows(ads: list[dict], idx: ConceptIndex) -> tuple[list[dict], np.ndarray, list[str], np.ndarray, int]:
    e5 = E5Retriever()
    cand_lists = idx.generate_add_cands(ads, e5_retriever=e5, top_k=10, min_sim=0.86)
    del e5
    if torch.cuda.is_available():
        torch.cuda.empty_cache()

    rows: list[dict] = []
    missed_gold_total = 0
    for ai, ad in enumerate(ads):
        rule_ids = {r["id"] for r in ad.get("ruleReqs", []) if r.get("t") in ("skill", "tool")}
        g_r = {g["id"] for g in ad["gold"] if g.get("t") in ("skill", "tool") and g.get("s") == "r" and g.get("id") in idx.cmap}
        missed_gold_total += len(g_r - rule_ids)
        for c in idx.generate_rule_cands(ad):
            if c["src"] == "rule:r":
                rows.append({
                    "ai": ai,
                    "cid": c["cid"],
                    "y": 1 if c["cid"] in g_r else 0,
                    "src": "rule:r",
                    "non_rule": False,
                    "premise": c["premise"],
                    "hypothesis": c["hypothesis"],
                })
        for c in cand_lists[ai]:
            rows.append({
                "ai": ai,
                "cid": c["cid"],
                "y": 1 if c["cid"] in g_r else 0,
                "src": c["src"],
                "non_rule": True,
                "premise": c["premise"],
                "hypothesis": c["hypothesis"],
            })

    y_all = np.array([r["y"] for r in rows], dtype=np.int64)
    src_all = [r["src"] for r in rows]
    non_rule_mask = np.array([r["non_rule"] for r in rows], dtype=bool)
    non_rule_pos = int(y_all[non_rule_mask].sum())
    print(
        f"\nskill-add balanced cands={len(rows)} (total_pos={int(y_all.sum())}/{len(rows)}, "
        f"non_rule_pos={non_rule_pos}/{missed_gold_total}={100*non_rule_pos/max(1,missed_gold_total):.1f}% ceiling)",
        flush=True,
    )
    for src in ("rule:r", "lex", "stem", "e5"):
        sub = [r for r in rows if r["src"] == src]
        print(f"  {src:7s}: n={len(sub):4d}, pos={sum(r['y']==1 for r in sub):3d}", flush=True)
    return rows, y_all, src_all, non_rule_mask, missed_gold_total


def _finalize_skill_add(
    rows: list[dict],
    y_all: np.ndarray,
    src_all: list[str],
    non_rule_mask: np.ndarray,
    missed_gold_total: int,
    oof_probs: np.ndarray,
    fold_losses: list[float],
) -> dict:
    print("\n--- SKILL-ADD BALANCED 5-FOLD OOF (EVALUATED STRICTLY ON NON-RULE lex+stem+e5) ---", flush=True)
    nr_idx = [i for i, flag in enumerate(non_rule_mask) if flag]
    add_thr = 1.01
    best_pick = None
    for thr in (0.50, 0.60, 0.70, 0.75, 0.80, 0.85, 0.90, 0.92, 0.95, 0.97):
        tp = sum(1 for i in nr_idx if oof_probs[i, CANON_REQ] >= thr and y_all[i] == 1)
        fp = sum(1 for i in nr_idx if oof_probs[i, CANON_REQ] >= thr and y_all[i] == 0)
        prec = tp / max(1, tp + fp)
        by_src = []
        for s in ("lex", "stem", "e5"):
            stp = sum(1 for i in nr_idx if src_all[i] == s and oof_probs[i, CANON_REQ] >= thr and y_all[i] == 1)
            sfp = sum(1 for i in nr_idx if src_all[i] == s and oof_probs[i, CANON_REQ] >= thr and y_all[i] == 0)
            by_src.append(f"{s}={stp}/{stp+sfp}")
        print(f"  add_thr>={thr:.2f}: +TP={tp:3d} +FP={fp:3d} P={100*prec:5.1f}% | " + " ".join(by_src), flush=True)
        if best_pick is None and tp >= 6 and prec >= 0.80:
            best_pick = (thr, tp, fp, prec)

    if best_pick is None:
        for thr in (0.50, 0.60, 0.70, 0.75, 0.80, 0.85, 0.90, 0.92, 0.95, 0.97):
            tp = sum(1 for i in nr_idx if oof_probs[i, CANON_REQ] >= thr and y_all[i] == 1)
            fp = sum(1 for i in nr_idx if oof_probs[i, CANON_REQ] >= thr and y_all[i] == 0)
            prec = tp / max(1, tp + fp)
            if tp >= 6 and prec >= 0.78:
                best_pick = (thr, tp, fp, prec)
                break

    if best_pick is not None:
        add_thr, sel_tp, sel_fp, sel_p = best_pick
    else:
        sel_tp = sel_fp = 0
        sel_p = 0.0
    skill_add_enabled = bool(add_thr <= 1.0)
    print(f"\nskill-add SELECTED: enabled={skill_add_enabled} add_thr={add_thr} (+TP={sel_tp} +FP={sel_fp} P={100*sel_p:.1f}%)", flush=True)
    return {
        "skill_add_enabled": skill_add_enabled,
        "add_thr": add_thr,
        "add_fold_losses": fold_losses,
        "oof_add": {
            "tp": sel_tp,
            "fp": sel_fp,
            "p": round(sel_p, 4),
            "missed_gold": missed_gold_total,
            "cands": len(nr_idx),
        },
    }


def recalibrate_skill_add_from_saved(ads: list[dict], idx: ConceptIndex, existing_losses: list[float]) -> dict:
    rows, y_all, src_all, non_rule_mask, missed_gold_total = _build_skill_add_rows(ads, idx)
    oof_probs, _, _ = _eval_saved_5fold(ads, rows, SKILL_ADD_DIR, MAX_LEN_ADD, "skill-add", binary=True)
    return _finalize_skill_add(rows, y_all, src_all, non_rule_mask, missed_gold_total, oof_probs, existing_losses)


def train_skill_add(ads: list[dict], idx: ConceptIndex) -> dict:
    SKILL_ADD_DIR.mkdir(parents=True, exist_ok=True)
    rows, y_all, src_all, non_rule_mask, missed_gold_total = _build_skill_add_rows(ads, idx)
    oof_probs, _, fold_losses, _ = fit_nli_5fold(
        ads, rows, SKILL_ADD_DIR, EPOCHS_ADD, LR_ADD, MAX_LEN_ADD, 0.0, "skill-add", binary=True, class_weights=[1.0, 1.5]
    )
    return _finalize_skill_add(rows, y_all, src_all, non_rule_mask, missed_gold_total, oof_probs, fold_losses)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cond-only", action="store_true", help="Retrain cond-nli and fast-recalibrate saved skill models")
    ap.add_argument("--skip-cond-train", action="store_true", help="Fast-recalibrate saved cond-nli and train skill-ce")
    ap.add_argument("--train-jsonl", type=Path, default=TRAIN_JSONL, help="Path to labelled training JSONL")
    ap.add_argument("--train-add", action="store_true", help="Also train/recalibrate balanced skill-add")
    ap.add_argument("--recalibrate-only", action="store_true", help="Fast-recalibrate all saved 5-fold checkpoints")
    args = ap.parse_args()

    t_all = time.time()
    set_seed()
    train_path = args.train_jsonl
    if not train_path.exists():
        raise SystemExit(f"Missing training file: {train_path}")
    ads = [json.loads(line) for line in train_path.read_text(encoding="utf8").splitlines() if line.strip()]
    idx = ConceptIndex()
    print(f"Loaded {len(ads)} TRAIN ads from {train_path.name} (concepts={len(idx.cmap)}, conds={len(idx.cond_ids)})", flush=True)

    meta_path = SKILL_CE_DIR / "meta.json"
    existing_meta = json.loads(meta_path.read_text(encoding="utf8")) if meta_path.exists() else {}

    if (args.recalibrate_only or args.skip_cond_train) and all((COND_NLI_DIR / f"fold_{f}.pt").exists() for f in range(5)):
        cond_res = recalibrate_cond_from_saved(ads, idx, existing_meta.get("cond_fold_losses", []))
    else:
        cond_res = train_cond_nli(ads, idx)

    if (args.cond_only or args.recalibrate_only) and all((SKILL_CE_DIR / f"fold_{f}.pt").exists() for f in range(5)):
        skill_res = recalibrate_skill_from_saved(ads, idx, existing_meta.get("skill_fold_losses", []))
    else:
        skill_res = train_skill_verifier(ads, idx)

    if not args.train_add:
        add_res = {"skill_add_enabled": False, "add_thr": 1.01, "add_fold_losses": [], "oof_add": {"skipped": True}}
    elif (args.cond_only or args.recalibrate_only) and all((SKILL_ADD_DIR / f"fold_{f}.pt").exists() for f in range(5)):
        add_res = recalibrate_skill_add_from_saved(ads, idx, existing_meta.get("add_fold_losses", []))
    else:
        add_res = train_skill_add(ads, idx)

    concepts_sha = hashlib.sha1(CONCEPTS_PATH.read_bytes()).hexdigest()[:8]
    meta_json = {
        "mv": f"mdeberta-nli-5f.v4d.{concepts_sha}",
        "enabled": bool(skill_res["skill_enabled"] or add_res["skill_add_enabled"] or cond_res["cond_enabled"]),
        "skill_enabled": skill_res["skill_enabled"],
        "skill_add_enabled": add_res["skill_add_enabled"],
        "cond_enabled": cond_res["cond_enabled"],
        "cond_binary": True,
        "score_mode": skill_res["score_mode"],
        "backbone": "verifier/models/nli",
        "freeze_layers": FREEZE_LAYERS,
        "skill_max_len": MAX_LEN_SKILL,
        "add_max_len": MAX_LEN_ADD,
        "cond_max_len": MAX_LEN_COND,
        "n_folds": 5,
        "canon_order": skill_res["canon_order"],
        "thresholds": skill_res["thresholds"],
        "add_thr": add_res["add_thr"],
        "add_top_k": 10,
        "add_min_sim": 0.86,
        "cond_thr": cond_res["cond_thr"],
        "skill_add_dir": "verifier/models/skill-add",
        "cond_nli_dir": "verifier/models/cond-nli",
        "skill_fold_losses": skill_res["skill_fold_losses"],
        "add_fold_losses": add_res["add_fold_losses"],
        "cond_fold_losses": cond_res["cond_fold_losses"],
        "oof_skills": skill_res["oof_skills"],
        "oof_add": add_res["oof_add"],
        "oof_cond": cond_res["oof_cond"],
    }
    meta_path.write_text(json.dumps(meta_json, indent=2) + "\n", encoding="utf8")
    print(
        f"\nSaved unified meta.json -> {meta_path} "
        f"(mv={meta_json['mv']}, enabled={meta_json['enabled']}, skill={meta_json['skill_enabled']}, add={meta_json['skill_add_enabled']}, cond={meta_json['cond_enabled']}, total={time.time()-t_all:.0f}s)",
        flush=True,
    )


if __name__ == "__main__":
    main()
