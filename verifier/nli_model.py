"""Shared mDeBERTa-v3 NLI split-backbone helper for 5-fold training and fast inference."""
from __future__ import annotations

import os
from pathlib import Path
import torch

os.environ.setdefault("HF_HUB_OFFLINE", "1")

CANON_DROP = 0
CANON_PREF = 1
CANON_REQ = 2
FREEZE_LAYERS = 6


def nli_canon_order(model) -> list[int]:
    """Maps NLI model logits into canonical [drop (contradiction), pref (neutral), req (entailment)] order."""
    l2i = {k.lower(): int(v) for k, v in model.config.label2id.items()}
    return [l2i["contradiction"], l2i["neutral"], l2i["entailment"]]


def load_backbone(model_dir: Path, device: str):
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    tok = AutoTokenizer.from_pretrained(str(model_dir), local_files_only=True)
    # mDeBERTa-v3-base-mnli-xnli ships with torch_dtype=float16 in config.json, which overflows
    # gradients in DebertaV2 disentangled attention unless explicitly loaded in float32.
    model = AutoModelForSequenceClassification.from_pretrained(str(model_dir), local_files_only=True, dtype=torch.float32).to(device)
    order = nli_canon_order(model)
    return tok, model, order


def freeze_bottom(model, freeze_layers: int = FREEZE_LAYERS) -> None:
    """Freezes embeddings, relative embeddings, LayerNorm/conv, and bottom encoder layers."""
    for p in model.deberta.embeddings.parameters():
        p.requires_grad = False
    enc = model.deberta.encoder
    if getattr(enc, "conv", None) is not None:
        for p in enc.conv.parameters():
            p.requires_grad = False
    if getattr(enc, "rel_embeddings", None) is not None:
        for p in enc.rel_embeddings.parameters():
            p.requires_grad = False
    for i in range(freeze_layers):
        for p in enc.layer[i].parameters():
            p.requires_grad = False


def extract_tail_state(model, freeze_layers: int = FREEZE_LAYERS) -> dict[str, torch.Tensor]:
    """Extracts only trainable top-layer, pooler, and classifier weights."""
    enc = model.deberta.encoder
    n_layers = len(enc.layer)
    prefixes = tuple(f"deberta.encoder.layer.{i}." for i in range(freeze_layers, n_layers)) + ("pooler.", "classifier.")
    return {
        k: v.detach().to(dtype=torch.float32, device="cpu").clone()
        for k, v in model.state_dict().items()
        if k.startswith(prefixes)
    }


def load_tail_state(model, tail_state: dict[str, torch.Tensor], device: str, dtype=None) -> None:
    cur = model.state_dict()
    for k, v in tail_state.items():
        cur[k].copy_(v.to(device=device, dtype=dtype or cur[k].dtype))


@torch.inference_mode()
def encode_prefix(model, input_ids: torch.Tensor, attention_mask: torch.Tensor, freeze_layers: int = FREEZE_LAYERS):
    """Runs embeddings + frozen layers [0..freeze_layers-1] once per batch."""
    deb = model.deberta
    enc = deb.encoder
    token_type_ids = torch.zeros_like(input_ids, dtype=torch.long)
    embedding_output = deb.embeddings(
        input_ids=input_ids,
        token_type_ids=token_type_ids,
        mask=attention_mask,
    )
    input_mask = attention_mask if attention_mask.dim() <= 2 else (attention_mask.sum(-2) > 0)
    ext_mask = enc.get_attention_mask(attention_mask)
    rel_pos = enc.get_rel_pos(embedding_output, None, None)
    rel_embeddings = enc.get_rel_embedding()

    next_kv = embedding_output
    for i in range(freeze_layers):
        out_states, _ = enc.layer[i](
            next_kv,
            ext_mask,
            query_states=None,
            relative_pos=rel_pos,
            rel_embeddings=rel_embeddings,
            output_attentions=False,
        )
        if i == 0 and getattr(enc, "conv", None) is not None:
            out_states = enc.conv(embedding_output, out_states, input_mask)
        next_kv = out_states
    return next_kv, ext_mask, rel_pos, rel_embeddings


@torch.inference_mode()
def forward_tail(model, next_kv: torch.Tensor, ext_mask: torch.Tensor, rel_pos: torch.Tensor, rel_embeddings: torch.Tensor, canon_order: list[int], freeze_layers: int = FREEZE_LAYERS) -> torch.Tensor:
    """Runs layers [freeze_layers..N-1] + pooler + classifier and returns canonical-order logits."""
    enc = model.deberta.encoder
    h = next_kv
    for i in range(freeze_layers, len(enc.layer)):
        h, _ = enc.layer[i](
            h,
            ext_mask,
            query_states=None,
            relative_pos=rel_pos,
            rel_embeddings=rel_embeddings,
            output_attentions=False,
        )
    pooled = model.pooler(h)
    logits = model.classifier(model.dropout(pooled))
    return logits[:, canon_order]
