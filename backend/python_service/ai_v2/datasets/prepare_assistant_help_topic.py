"""Build a dedicated topic classifier dataset from verified system-help questions."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from model_runtime import SYSTEM_ASSISTANT_HELP_TOPIC

ROOT = Path(__file__).resolve().parent

def main():
    for split in ("train", "validation", "test"):
        source = ROOT / f"assistant_{split}.jsonl"
        rows = []
        for line in source.read_text(encoding="utf-8").splitlines():
            item = json.loads(line)
            metadata = item.get("metadata", {})
            if metadata.get("source") != "assistant_system_help_v1" or metadata.get("topic") not in {
                "introduction", "create_ai_plan", "revise_plan", "manual_plan", "verified_data", "account_privacy"
            }:
                continue
            payload = json.loads(item["messages"][1]["content"])
            if payload.get("task") != "assistant_triage":
                continue
            rows.append({
                "messages": [
                    {"role": "system", "content": SYSTEM_ASSISTANT_HELP_TOPIC},
                    {"role": "user", "content": json.dumps({"task": "assistant_help_topic", "question": payload["question"]}, ensure_ascii=False)},
                    {"role": "assistant", "content": json.dumps({"topic": metadata["topic"]}, ensure_ascii=False)},
                ],
                "metadata": {"source": "assistant_help_topic_v1", "topic": metadata["topic"], "caseId": metadata.get("caseId")},
            })
        output = ROOT / f"assistant_help_topic_{split}.jsonl"
        output.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n", encoding="utf-8")
        print(split, len(rows))

if __name__ == "__main__":
    main()
