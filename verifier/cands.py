"""High-recall skill, tool, and working-condition candidate generator for verifier/train_models.py and verifier/verify.py."""
from __future__ import annotations

import hashlib
import json
import os
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODELS = Path(os.environ.get("JOB_REQS_MODELS", str(ROOT / "verifier" / "models")))
CONCEPTS_PATH = Path(os.environ.get("JOB_REQS_CONCEPTS", str(ROOT / "src" / "starter-taxonomy.json")))

STOP = {
    "and", "or", "of", "the", "in", "to", "for", "with", "on", "a", "an", "by", "at", "as", "from",
    "using", "based", "systems", "system", "software", "tools", "tool", "skills", "skill", "services",
    "service", "processes", "process", "techniques", "technique", "operations", "operation", "practices",
    "practice", "solutions", "solution", "platforms", "platform", "applications", "application",
}
VENDOR_PREFIX = re.compile(r"^(?:microsoft|autodesk|adobe|apache|amazon|google|oracle|ibm|cisco|vmware|hashicorp)\s+", re.I)

PREF_RE = re.compile(r"\b(?:prefer|preferred|preferably|advantage|advantageous|plus|bonus|desirable|desired|ideally|optional|nice[\s-]to[\s-]have|good[\s-]to[\s-]have|diutamakan|kelebihan)\b|优先|加分", re.I)
HARD_RE = re.compile(r"\b(?:must|required|mandatory|minimum|min\.|at least|essential|compulsory|wajib|mesti|proficient|proficiency|strong|solid|hands-on|proven|experience)\b|必须|熟练|掌握", re.I)
DUTY_RE = re.compile(r"^[\s\-•*]*(?:to\s+)?(?:maintain|manage|provide|prepare|perform|ensure|handle|assist|support|coordinate|conduct|monitor|oversee|lead|develop|design|build|implement|operate|use|drive|load|unload|pack|pick|clean|cook|serve|check|inspect|liaise|report|review|plan|execute|update|record|install|repair|create|draft|analyse|analyze|collaborate|responsible for)\b", re.I)
OR_RE = re.compile(r"\b(?:or|atau|equivalent|similar|e\.?g\.?|such as|including)\b|/", re.I)
EDU_SUBJ_RE = re.compile(r"\b(?:degree|diploma|bachelor|master|background|field|industry|industries|sector)\b", re.I)

COND_GATE: dict[str, tuple[re.Pattern, str]] = {
    "condition:shift": (
        re.compile(r"\b(?:shift|shifts|shifting|dayshift|nightshift|syif|bergilir|rotat\w*\s+(?:shift|schedule|roster|hour|day)|roster\w*|split\s+shift|am\s*/\s*pm|5d\s+rotate|morning\s*\(\d|afternoon\s*\(\d|uk\s+hours|us\s+hours|24/7|24\s*x\s*7|flexible\s+schedule)\b|轮班|倒班|早班|晚班|排班|三班|两班", re.I),
        "This job requires working in shifts or rotating work schedules.",
    ),
    "condition:night-shift": (
        re.compile(r"\b(?:night|nights|overnight|graveyard|midnight|malam|uk\s+hours|us\s+hours|after\s+midnight|24/7|24\s*x\s*7|\d{1,2}(?:[.:]\d{2})?\s*pm\s*(?:-|to|–)\s*\d{1,2}(?:[.:]\d{2})?\s*am)\b|夜班|通宵|晚班", re.I),
        "This job requires working night shifts or overnight hours.",
    ),
    "condition:weekend": (
        re.compile(r"\b(?:weekend|weekends|saturday|saturdays|sunday|sundays|sat|sun|public\s+holiday|public\s+holidays|ph\b|cuti\s+umum|cuti\s+am|hujung\s+minggu|5\.5[\s-]?day|6[\s-]?day|six[\s-]?day|five\s+and\s+a\s+half|5\.5\s+days|6\s+days|alt\s+sat|mon\s*(?:-|to|–)\s*sat|monday\s*(?:-|to|–)\s*saturday)\b|周末|星期六|星期日|周六|周日|公共假期|公假", re.I),
        "This job requires working on weekends, Saturdays, Sundays, or public holidays.",
    ),
    "condition:overtime": (
        re.compile(r"\b(?:overtime|ot\b|after[\s-]hours|after\s+(?:office|working|regular|business)\s+hours|beyond\s+(?:normal|office|working)|outside\s+(?:normal|standard|office|working)|long\s+(?:working\s+)?hours|extended\s+(?:working\s+)?hours|extend\s+working\s+hours|extra\s+hours|ad[\s-]hoc\s+hours|standby|on[\s-]call|lebih\s+masa)\b|加班|超时", re.I),
        "This job requires working overtime, long hours, or after regular working hours.",
    ),
    "condition:travel": (
        re.compile(r"\b(?:travel|travelling|traveling|outstation|out[\s-]station|client\s+sites?|customer\s+sites?|globally\s+mobile|luar\s+kawasan|luar\s+daerah)\b|出差|外勤", re.I),
        "This job requires business travel, travelling to sites, or outstation work.",
    ),
    "condition:heavy-lifting": (
        re.compile(r"\b(?:lift|lifting|carry|carrying|load|loading|unload|unloading|heavy|kg|kgs|kilogram|lbs|pounds|angkat|mengangkat|barang\s+berat|push\w*|pull\w*)\b|重物|搬运|搬货|提重", re.I),
        "This job requires lifting, carrying, or handling heavy items or loads.",
    ),
    "condition:standing": (
        re.compile(r"\b(?:stand|standing|on\s+your\s+feet|berdiri)\b|站立|久站", re.I),
        "This job requires standing for long or extended periods of time.",
    ),
    "condition:outdoor": (
        re.compile(r"\b(?:outdoor|outdoors|under\s+the\s+sun|sun|weather|open[\s-]air|construction\s+site|door[\s-]to[\s-]door|in[\s-]field|field\s+visits?|kerja\s+luar|lapangan)\b|户外|室外", re.I),
        "This job requires working outdoors or exposed to outdoor weather conditions.",
    ),
    "condition:own-transport": (
        re.compile(r"\b(?:(?:own|possess\w*|have|with)\s+(?:a\s+|an\s+|your\s+|their\s+|own\s+)?(?:mode\s+of\s+)?(?:transport|transportation|vehicle|motor\s+vehicle|car|motorcycle|motorbike)|car\s+possession|kenderaan\s+sendiri|ada\s+kenderaan|kereta\s+sendiri|motosikal\s+sendiri)\b|自备交通|交通工具|有交通", re.I),
        "This job requires the candidate to have their own transport or vehicle.",
    ),
    "condition:physically-fit": (
        re.compile(r"\b(?:physical|physically|fit\b|stamina|good\s+health|healthy|medically|sihat|tubuh\s+badan|fizikal|kuat)\b|身体健康|体力|体能", re.I),
        "This job requires the candidate to be physically fit or in good physical health.",
    ),
    "condition:relocate": (
        re.compile(r"\b(?:relocat\w*|berpindah|ditempatkan)\b|调派|外派|搬迁", re.I),
        "This job requires the candidate to be willing to relocate or be transferred to another location.",
    ),
}


def norm_uk(w: str) -> str:
    w = w.lower().replace("’", "'")
    for a, b in (("ising", "izing"), ("ised", "ized"), ("isation", "ization"), ("lling", "ling"), ("lled", "led")):
        if w.endswith(a) and len(w) > len(a) + 1:
            return w[: -len(a)] + b
    if w.endswith("ise") and len(w) > 5:
        return w[:-3] + "ize"
    return w


def stem(w: str) -> str:
    w = norm_uk(w)
    if len(w) <= 3:
        return w
    for suf in ("ations", "ation", "ments", "ment", "ings", "ing", "ities", "ity", "ical", "ics", "ies", "ied", "ers", "er", "ed", "es", "s"):
        if w.endswith(suf) and len(w) - len(suf) >= 4:
            w = w[: -len(suf)]
            break
    if w.endswith("e") and len(w) >= 5:
        w = w[:-1]
    return w


def tok_list(s: str) -> list[str]:
    return [m.group(0).lower() for m in re.finditer(r"[a-z0-9+#.]+|[\u4e00-\u9fff]+", s.lower())]


def collapse(s: str) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def mark_span(txt: str, names: list[str]) -> tuple[str, bool]:
    """Marks the first matching concept alias/label span inside `txt` using <<...>> markers."""
    for nm in sorted(names, key=len, reverse=True):
        if len(nm) < 2:
            continue
        pre = r"(?<![a-z0-9])" if re.match(r"^[a-z0-9]", nm) else ""
        post = r"(?![a-z0-9])" if re.search(r"[a-z0-9]$", nm) else ""
        m = re.search(f"{pre}{re.escape(nm)}{post}", txt, re.I)
        if m:
            return f"{txt[:m.start()]}<<{m.group(0)}>>{txt[m.end():]}", True
    return txt, False


def mark_chunk(txt: str, chunk: str) -> tuple[str, bool]:
    """Marks an exact or substring clause chunk inside `txt` using <<...>> markers."""
    chunk = (chunk or "").strip()
    if len(chunk) < 2:
        return txt, False
    pos = txt.lower().find(chunk.lower())
    if pos >= 0:
        return f"{txt[:pos]}<<{txt[pos : pos + len(chunk)]}>>{txt[pos + len(chunk) :]}", True
    return txt, False


def window_marked(marked_txt: str, max_chars: int = 260) -> str:
    """Centers a max_chars window around <<...>> so long bullets never truncate the target."""
    if len(marked_txt) <= max_chars:
        return marked_txt
    pos = marked_txt.find("<<")
    if pos >= 0:
        lo = max(0, pos - 90)
        hi = min(len(marked_txt), lo + max_chars)
        lo = max(0, hi - max_chars)
        return marked_txt[lo:hi]
    return marked_txt[:max_chars]


class E5Retriever:
    """Fast bf16 cached multilingual-e5 dense clause-to-alias retriever over non-soft skills/tools."""

    def __init__(self, path: Path = CONCEPTS_PATH):
        import numpy as np
        import torch
        from sentence_transformers import SentenceTransformer

        self.np = np
        self.torch = torch
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.use_bf16 = self.device == "cuda" and torch.cuda.is_bf16_supported()
        self.st = SentenceTransformer(str(MODELS / "e5"), device=self.device)

        raw = path.read_bytes()
        digest = hashlib.sha1(raw).hexdigest()[:12]
        cache = MODELS / f"e5-skill-aliases-{digest}.npz"

        concepts = [c for c in json.loads(raw)["concepts"] if c["t"] in ("skill", "tool") and not c.get("soft")]
        self.cid_list = [c["id"] for c in concepts]
        self.cid_to_i = {cid: i for i, cid in enumerate(self.cid_list)}
        self.cmap = {c["id"]: c for c in concepts}

        alias_texts: list[str] = []
        a_to_ci: list[int] = []
        for ci, c in enumerate(concepts):
            for nm in dict.fromkeys([c["label"], *c.get("aliases", [])]):
                if len(nm) >= 2:
                    alias_texts.append("passage: " + nm)
                    a_to_ci.append(ci)
        self.a_to_ci = np.array(a_to_ci, dtype=np.int32)

        if cache.exists():
            self.a_emb = np.load(cache)["v"]
        else:
            print(f"e5: encoding {len(alias_texts)} skill/tool aliases -> {cache.name}", flush=True)
            with torch.inference_mode():
                if self.use_bf16:
                    with torch.amp.autocast("cuda", dtype=torch.bfloat16):
                        self.a_emb = self.st.encode(alias_texts, batch_size=256, normalize_embeddings=True, show_progress_bar=False)
                else:
                    self.a_emb = self.st.encode(alias_texts, batch_size=256, normalize_embeddings=True, show_progress_bar=False)
            self.a_emb = np.asarray(self.a_emb, dtype=np.float32)
            np.savez_compressed(cache, v=self.a_emb)

    def retrieve_batch(self, ads: list[dict], top_k: int = 10, min_sim: float = 0.86) -> list[list[dict]]:
        """Retrieves up to top_k blocked-free E5 skill/tool candidates per ad from readable req/none clauses."""
        np = self.np
        torch = self.torch
        queries: list[str] = []
        q_meta: list[tuple[int, str]] = []
        ad_spans: list[tuple[int, int]] = []

        for ad in ads:
            segs = ad.get("segs", [])
            seen: set[str] = set()
            q0 = len(queries)
            for si, s in enumerate(segs):
                if not s.get("readable") or s.get("kind") not in ("req", "none"):
                    continue
                txt = s["text"]
                parts = [txt[:180]] + [p.strip(" -–—.") for p in re.split(r"[,;/•()|:\n，、；]|\band\b|\bor\b", txt)]
                for p in parts:
                    if 2 <= len(p) <= 90:
                        k = p.lower()
                        if k not in seen:
                            seen.add(k)
                            queries.append("query: " + p)
                            q_meta.append((si, p))
            ad_spans.append((q0, len(queries)))

        if not queries:
            return [[] for _ in ads]

        with torch.inference_mode():
            if self.use_bf16:
                with torch.amp.autocast("cuda", dtype=torch.bfloat16):
                    q_emb = self.st.encode(queries, batch_size=256, normalize_embeddings=True, show_progress_bar=False)
            else:
                q_emb = self.st.encode(queries, batch_size=256, normalize_embeddings=True, show_progress_bar=False)
        q_emb = np.asarray(q_emb, dtype=np.float32)

        out: list[list[dict]] = []
        n_c = len(self.cid_list)
        for ai, ad in enumerate(ads):
            q0, q1 = ad_spans[ai]
            if q0 == q1:
                out.append([])
                continue
            rule_ids = {r["id"] for r in ad.get("ruleReqs", []) if r.get("t") in ("skill", "tool")}
            segs = ad.get("segs", [])
            sims = q_emb[q0:q1] @ self.a_emb.T  # (Q_ad, A)
            best_q_for_a = sims.argmax(axis=0)
            best_s_for_a = sims[best_q_for_a, np.arange(sims.shape[1])]

            c_max = np.full(n_c, -1.0, dtype=np.float32)
            c_best_q = np.zeros(n_c, dtype=np.int32)
            for a_i, ci in enumerate(self.a_to_ci):
                sc = float(best_s_for_a[a_i])
                if sc > c_max[ci]:
                    c_max[ci] = sc
                    c_best_q[ci] = int(best_q_for_a[a_i])

            for rid in rule_ids:
                if rid in self.cid_to_i:
                    c_max[self.cid_to_i[rid]] = -1.0

            ad_out: list[dict] = []
            for ci in np.argsort(-c_max):
                sc = float(c_max[ci])
                if sc < min_sim:
                    break
                cid = self.cid_list[int(ci)]
                c = self.cmap[cid]
                seg_i, chunk = q_meta[q0 + int(c_best_q[ci])]
                seg = segs[seg_i]
                low = seg["text"].lower()
                if any(b in low for b in c.get("block", [])):
                    continue
                ad_out.append({
                    "cid": cid,
                    "t": c["t"],
                    "src": "e5",
                    "kind": seg["kind"],
                    "heading": seg.get("heading", ""),
                    "bullet": int(bool(seg.get("bullet"))),
                    "text": seg["text"],
                    "seg_i": seg_i,
                    "chunk": chunk,
                    "sim": round(sc, 4),
                    "in_or": 0,
                })
                if len(ad_out) >= top_k:
                    break
            out.append(ad_out)
        return out


class ConceptIndex:
    """In-memory index over non-soft skill/tool concepts + condition IDs from concepts.json."""

    def __init__(self, path: Path = CONCEPTS_PATH):
        all_concepts = json.loads(path.read_text(encoding="utf8"))["concepts"]
        self.cond_ids = sorted({c["id"] for c in all_concepts if c["t"] == "condition"})
        cond_set = set(self.cond_ids)
        self.cond_gate = {cid: v for cid, v in COND_GATE.items() if cid in cond_set}
        self.cmap = {c["id"]: c for c in all_concepts if c["t"] in ("skill", "tool") and not c.get("soft")}
        self.exact_idx: dict[str, list[tuple[tuple[str, ...], str]]] = defaultdict(list)
        self.stem_sigs: dict[str, list[tuple[frozenset[str], str]]] = defaultdict(list)
        self._names_cache: dict[str, list[str]] = {}
        self._cname_cache: dict[str, str] = {}

        stem_df: dict[str, int] = defaultdict(int)
        cand_sigs: list[tuple[frozenset[str], str]] = []
        for cid, c in self.cmap.items():
            cs_words = {x.lower() for x in c.get("cs", [])}
            names = list({c["label"]} | set(c.get("aliases", [])))
            self._names_cache[cid] = [n.lower() for n in names if len(n) >= 2]
            als = ", ".join([a for a in c.get("aliases", []) if a.lower() != c["label"].lower()][:3])
            self._cname_cache[cid] = f"{c['label']} ({als})" if als else c["label"]

            vs = VENDOR_PREFIX.sub("", c["label"]).strip()
            if vs and vs.lower() != c["label"].lower() and len(vs) >= 3:
                names.append(vs)
            for n in names:
                tl = tok_list(n)
                if not tl:
                    continue
                if len(tl) == 1 and (len(tl[0]) <= 2 or tl[0] in cs_words):
                    continue
                self.exact_idx[tl[0]].append((tuple(tl), cid))
                stems = list(dict.fromkeys(stem(w) for w in tl if w not in STOP and len(w) >= 3))
                if 2 <= len(stems) <= 3:
                    fs = frozenset(stems)
                    cand_sigs.append((fs, cid))
                    for st in fs:
                        stem_df[st] += 1

        seen_sig: set[tuple[frozenset[str], str]] = set()
        for fs, cid in cand_sigs:
            if (fs, cid) in seen_sig:
                continue
            seen_sig.add((fs, cid))
            rarest = min(fs, key=lambda x: stem_df[x])
            self.stem_sigs[rarest].append((fs, cid))

    def hypothesis(self, cid: str) -> str:
        return f"This job requires the candidate to have {self._cname_cache[cid]}."

    def generate_cond_cands(self, ad: dict, skip_ids: set[str] | None = None) -> list[dict]:
        """Generates high-recall working condition candidates over all non-boilerplate segments."""
        title = collapse(ad.get("title", ""))[:60]
        segs = ad.get("segs", [])
        out: list[dict] = []
        for s in segs:
            if s.get("boiler") or s.get("kind") == "pref":
                continue
            txt = s["text"]
            hd = s.get("heading", "")
            probe = f"{hd}: {txt}" if hd else txt
            kind = s.get("kind", "none")
            sec = (hd or kind)[:45]
            for cid, (pat, hyp) in self.cond_gate.items():
                if skip_ids and cid in skip_ids:
                    continue
                if pat.search(probe):
                    out.append({
                        "cid": cid,
                        "kind": kind,
                        "heading": hd,
                        "text": txt,
                        "premise": f"Role: {title} | Section: {sec} [{kind}] | {probe[:240]}",
                        "hypothesis": hyp,
                    })
        return out

    def _format_skill_cand(self, ad: dict, c: dict, title: str, title_l: str, include_context: bool = True) -> dict:
        segs = ad.get("segs", [])
        txt = c["text"]
        kind = c["kind"]
        sec = (c["heading"] or kind)[:45]
        cid = c["cid"]
        names = self._names_cache[cid]
        marked_txt, found_mark = mark_span(txt, names)
        if not found_mark and c.get("chunk"):
            marked_txt, found_mark = mark_chunk(txt, c["chunk"])
        parts = [f"Role: {title}", f"Section: {sec} [{kind}]", window_marked(marked_txt, 240)]
        seg_i = c.get("seg_i", -1)
        if include_context and seg_i >= 0:
            if seg_i > 0:
                prev_txt = collapse(segs[seg_i - 1]["text"])[:85]
                if prev_txt:
                    parts.append(f"Prev: {prev_txt}")
            if seg_i + 1 < len(segs):
                next_txt = collapse(segs[seg_i + 1]["text"])[:85]
                if next_txt:
                    parts.append(f"Next: {next_txt}")
        n_req = sum(1 for s in segs if s.get("readable") and s.get("kind") == "req" and any(nm in s["text"].lower() for nm in names))
        n_duty = sum(1 for s in segs if s.get("readable") and s.get("kind") == "duty" and any(nm in s["text"].lower() for nm in names))
        in_title = int(any(nm in title_l for nm in names))
        c["premise"] = " | ".join(parts)
        c["hypothesis"] = self.hypothesis(cid)
        c["feats"] = [
            int(c["src"] == "rule:r"),
            int(c["src"] == "rule:p"),
            int(c["src"] == "lex"),
            int(c["src"] == "stem"),
            int(kind == "req"),
            int(kind == "pref"),
            int(kind == "duty"),
            int(kind == "none"),
            c["bullet"],
            int(bool(PREF_RE.search(txt))),
            int(bool(HARD_RE.search(txt))),
            int(bool(DUTY_RE.search(txt))),
            int(bool(OR_RE.search(txt))),
            int(bool(EDU_SUBJ_RE.search(txt))),
            int(c["t"] == "tool"),
            in_title,
            min(3, n_req),
            min(3, n_duty),
            min(1.0, len(txt) / 200.0),
            int(len(txt.split()) <= 5),
            c["in_or"],
            int(found_mark),
            int(bool(re.search(r"\([^)]*<<[^>]+>>[^)]*\)", marked_txt))),
            0,
        ]
        return c

    def _collect_rule_dict(self, ad: dict) -> dict[str, dict]:
        segs = ad.get("segs", [])
        cands: dict[str, dict] = {}
        for r in ad.get("ruleReqs", []):
            cid = r.get("id", "")
            if r.get("t") not in ("skill", "tool") or cid not in self.cmap:
                continue
            rq = collapse(r.get("q", ""))
            rql = rq.lower()[:30]
            pref_kinds = ("req", "none") if r["s"] == "r" else ("pref", "duty", "req", "none")
            seg_i = -1
            if rql:
                for idx_s, s in enumerate(segs):
                    if not s.get("readable") or s.get("kind") not in pref_kinds:
                        continue
                    st = collapse(s["text"]).lower()
                    if rql in st or (len(st) >= 12 and st[:30] in rql):
                        seg_i = idx_s
                        break
                if seg_i < 0:
                    for idx_s, s in enumerate(segs):
                        if not s.get("readable"):
                            continue
                        st = collapse(s["text"]).lower()
                        if rql in st or (len(st) >= 12 and st[:30] in rql):
                            seg_i = idx_s
                            break
            seg = segs[seg_i] if seg_i >= 0 else None
            txt = seg["text"] if seg else rq
            kind = seg["kind"] if seg else ("req" if r["s"] == "r" else "pref")
            heading = seg.get("heading", "") if seg else ""
            bullet = int(bool(seg.get("bullet"))) if seg else 0
            src = "rule:" + r["s"]
            prev = cands.get(cid)
            if prev is None or (r["s"] == "r" and prev["src"] != "rule:r"):
                cands[cid] = {
                    "cid": cid,
                    "t": self.cmap[cid]["t"],
                    "src": src,
                    "kind": kind,
                    "heading": heading,
                    "bullet": bullet,
                    "text": txt,
                    "seg_i": seg_i,
                    "in_or": int(r.get("g") is not None),
                }
        return cands

    def _collect_lex_stem_list(self, ad: dict, skip_cids: set[str]) -> dict[str, dict]:
        segs = ad.get("segs", [])
        cands: dict[str, dict] = {}
        for idx_s, s in enumerate(segs):
            if not s.get("readable") or s.get("kind") not in ("req", "none", "duty"):
                continue
            txt = s["text"]
            low = txt.lower()
            tl = tok_list(txt)
            n = len(tl)
            for i in range(n):
                for pat, cid in self.exact_idx.get(tl[i], ()):
                    L = len(pat)
                    if i + L <= n and tuple(tl[i : i + L]) == pat and cid not in skip_cids and cid not in cands:
                        if any(b in low for b in self.cmap[cid].get("block", [])):
                            continue
                        cands[cid] = {
                            "cid": cid,
                            "t": self.cmap[cid]["t"],
                            "src": "lex",
                            "kind": s["kind"],
                            "heading": s.get("heading", ""),
                            "bullet": int(bool(s.get("bullet"))),
                            "text": txt,
                            "seg_i": idx_s,
                            "in_or": 0,
                        }
            if s.get("kind") not in ("req", "none"):
                continue
            st_list = [stem(w) for w in tl]
            for i, st in enumerate(st_list):
                if st not in self.stem_sigs:
                    continue
                win = set(st_list[max(0, i - 6) : min(n, i + 7)])
                for fs, cid in self.stem_sigs[st]:
                    if fs <= win and cid not in skip_cids and cid not in cands:
                        if any(b in low for b in self.cmap[cid].get("block", [])):
                            continue
                        cands[cid] = {
                            "cid": cid,
                            "t": self.cmap[cid]["t"],
                            "src": "stem",
                            "kind": s["kind"],
                            "heading": s.get("heading", ""),
                            "bullet": int(bool(s.get("bullet"))),
                            "text": txt,
                            "seg_i": idx_s,
                            "in_or": 0,
                        }
        return cands

    def generate_rule_cands(self, ad: dict) -> list[dict]:
        """Generates skill/tool candidates ONLY from rule:r and rule:p items."""
        title = collapse(ad.get("title", ""))[:60]
        title_l = title.lower()
        return [self._format_skill_cand(ad, c, title, title_l, include_context=True) for c in self._collect_rule_dict(ad).values()]

    def generate_add_cands(
        self,
        ads: list[dict],
        e5_retriever: E5Retriever | None = None,
        top_k: int = 10,
        min_sim: float = 0.86,
    ) -> list[list[dict]]:
        """Generates non-rule addition candidates per ad (lex > stem > e5)."""
        e5_lists = e5_retriever.retrieve_batch(ads, top_k=top_k, min_sim=min_sim) if e5_retriever is not None else [[] for _ in ads]
        all_out: list[list[dict]] = []
        for ai, ad in enumerate(ads):
            title = collapse(ad.get("title", ""))[:60]
            title_l = title.lower()
            rule_ids = {r["id"] for r in ad.get("ruleReqs", []) if r.get("t") in ("skill", "tool")}
            cands = self._collect_lex_stem_list(ad, rule_ids)
            for c in e5_lists[ai]:
                if c["cid"] not in rule_ids and c["cid"] not in cands:
                    cands[c["cid"]] = c
            all_out.append([self._format_skill_cand(ad, c, title, title_l, include_context=False) for c in cands.values()])
        return all_out

    def generate(self, ad: dict) -> list[dict]:
        title = collapse(ad.get("title", ""))[:60]
        title_l = title.lower()
        cands = self._collect_rule_dict(ad)
        for cid, c in self._collect_lex_stem_list(ad, set(cands)).items():
            cands[cid] = c
        return [self._format_skill_cand(ad, c, title, title_l, include_context=True) for c in cands.values()]
