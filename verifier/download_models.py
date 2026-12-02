"""Download the base mDeBERTa-v3 NLI backbone (and optional multilingual-e5-base) into verifier/models/.

Checks each model card's license on Hugging Face before downloading and refuses licenses outside
the allowlist (MIT, Apache-2.0, CC-BY-4.0).
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from huggingface_hub import HfApi, snapshot_download

MODELS = Path(os.environ.get("JOB_REQS_MODELS", str(Path(__file__).resolve().parent / "models")))
ALLOWED = {"apache-2.0", "mit", "cc-by-4.0"}

NLI = ("MoritzLaurer/mDeBERTa-v3-base-mnli-xnli", "nli")
EMBED = ("intfloat/multilingual-e5-base", "e5")


def licence_of(repo: str) -> str:
    info = HfApi().model_info(repo)
    lic = (info.card_data or {}).get("license") if info.card_data else None
    return str(lic or "unknown").lower()


def check(repo: str) -> str:
    lic = licence_of(repo)
    print(f"{repo}: license={lic}")
    if lic not in ALLOWED:
        sys.exit(f"Refusing {repo}: license '{lic}' is not in {sorted(ALLOWED)}.")
    return lic


def main() -> None:
    ap = argparse.ArgumentParser(description="Download MIT-licensed base weights for verifier/.")
    ap.add_argument("--e5", action="store_true", help="Also download multilingual-e5-base for optional skill-add retrieval")
    args = ap.parse_args()
    MODELS.mkdir(parents=True, exist_ok=True)

    # Fetch only safetensors weights and tokenizer/config files, skipping unused ONNX/OpenVINO copies.
    repo, folder = NLI
    check(repo)
    snapshot_download(repo, local_dir=MODELS / folder, allow_patterns=["*.json", "*.safetensors", "*.model", "*.txt"])
    print(f"Saved -> {MODELS / folder}")

    if args.e5:
        repo, folder = EMBED
        check(repo)
        snapshot_download(repo, local_dir=MODELS / folder, allow_patterns=["*.json", "*.safetensors", "*.model", "*.txt", "1_Pooling/*"])
        print(f"Saved -> {MODELS / folder}")


if __name__ == "__main__":
    main()
