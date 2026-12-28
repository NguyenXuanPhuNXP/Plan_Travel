"""Validate synthetic Business training data, schema, split leakage and PII patterns."""
import hashlib, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "datasets"
ALLOWED_TASKS = {"evidence_ocr_review", "vietqr_reconciliation_summary"}
ALLOWED_RECOMMENDATIONS = {"approve", "needs_info", "reject", "manual_review"}
ALLOWED_RISKS = {"low", "medium", "high"}
hashes, families, counts = {}, {}, {}
for split in ("train", "validation", "test"):
    path = ROOT / f"business_{split}.jsonl"
    seen = set(); rows = [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]
    if not rows: raise SystemExit(f"Empty split: {split}")
    counts[split] = len(rows); families[split] = set()
    for row in rows:
        messages = row.get("messages", [])
        if len(messages) != 3 or [m.get("role") for m in messages] != ["system", "user", "assistant"]: raise SystemExit(f"Bad messages in {split}")
        inp, out = json.loads(messages[1]["content"]), json.loads(messages[2]["content"])
        if inp.get("task") not in ALLOWED_TASKS or out.get("task") != inp["task"]: raise SystemExit("Task mismatch")
        if row.get("metadata", {}).get("source") != "synthetic_business_review_v1": raise SystemExit("Unexpected data provenance")
        if out.get("approvalRecommendation") not in ALLOWED_RECOMMENDATIONS or out.get("riskLevel") not in ALLOWED_RISKS: raise SystemExit("Invalid label")
        if not isinstance(out.get("mismatches"), list) or not isinstance(out.get("risks"), list) or not isinstance(out.get("adminChecks"), list): raise SystemExit("Invalid list schema")
        if not isinstance(out.get("extracted"), dict) or set(out["extracted"]) != {"legalName", "taxCode", "address"}: raise SystemExit("Invalid extraction schema")
        if any(value is not None and not isinstance(value, str) for value in out["extracted"].values()): raise SystemExit("Invalid extraction value")
        if not isinstance(out.get("summary"), str) or not out["summary"].strip(): raise SystemExit("Missing advisory summary")
        if re.search(r"[\u3400-\u9fff]", json.dumps(out, ensure_ascii=False)): raise SystemExit("Unexpected CJK text in Vietnamese assistant target")
        serialized = json.dumps(row, ensure_ascii=False, sort_keys=True)
        if re.search(r"\b\d{9,13}\b|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|\+?\d[\d ()-]{7,}\d", serialized): raise SystemExit("Potential personal/tax data pattern found")
        digest = hashlib.sha256(serialized.encode()).hexdigest()
        if digest in seen: raise SystemExit(f"Duplicate row within {split}")
        seen.add(digest)
        families[split].add(row["metadata"]["family"])
        if row["metadata"]["task"] != inp["task"]: raise SystemExit("Metadata task mismatch")
    hashes[split] = seen
if any(families[a] & families[b] for i,a in enumerate(families) for b in list(families)[i+1:]): raise SystemExit("Family leakage between splits")
print(json.dumps({"counts": counts, "families": {k: len(v) for k,v in families.items()}, "pii_scan": "passed", "schema": "passed", "split_leakage": "none"}, ensure_ascii=False))
