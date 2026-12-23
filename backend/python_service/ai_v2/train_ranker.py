"""Fine-tune a small multilingual E5 encoder with project-seed query positives."""
import json
from pathlib import Path

import torch
import torch.nn.functional as F
from torch.utils.data import DataLoader
from transformers import AutoModel, AutoTokenizer

HERE = Path(__file__).resolve().parent
MODEL_ID = "intfloat/multilingual-e5-small"
MAX_LENGTH = 192

def read_rows(split):
    return [json.loads(line) for line in (HERE / "datasets" / f"ranker_{split}.jsonl").read_text(encoding="utf-8").splitlines()]

def mean_pool(output, mask):
    expanded = mask.unsqueeze(-1).expand(output.last_hidden_state.size()).float()
    return F.normalize((output.last_hidden_state * expanded).sum(1) / expanded.sum(1).clamp(min=1e-9), p=2, dim=1)

def batch_rows(rows, tokenizer):
    queries = tokenizer(["query: " + row["query"] for row in rows], padding=True, truncation=True, max_length=MAX_LENGTH, return_tensors="pt")
    docs = tokenizer(["passage: " + row["positive"]["text"] for row in rows], padding=True, truncation=True, max_length=MAX_LENGTH, return_tensors="pt")
    return queries, docs

@torch.no_grad()
def recall_at_k(model, tokenizer, rows, device, k=3):
    if not rows: return {f"recall@{k}": 0.0, "count": 0}
    hits = 0
    model.eval()
    for row in rows:
        pair = batch_rows([row], tokenizer)
        q = mean_pool(model(**{key: val.to(device) for key, val in pair[0].items()}), pair[0]["attention_mask"].to(device))
        candidates = [row["positive"]["text"]]
        candidates.extend(item["text"] for item in row.get("candidates", [])[:max(0, k-1)])
        tokenized = tokenizer(["passage: " + text for text in candidates], padding=True, truncation=True, max_length=MAX_LENGTH, return_tensors="pt")
        docs = mean_pool(model(**{key: val.to(device) for key, val in tokenized.items()}), tokenized["attention_mask"].to(device))
        if int(torch.argmax(q @ docs.T).item()) == 0: hits += 1
    return {f"recall@{k}": hits / len(rows), "count": len(rows)}

def main():
    if not torch.cuda.is_available(): raise RuntimeError("CUDA GPU unavailable")
    device = torch.device("cuda")
    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
    model = AutoModel.from_pretrained(MODEL_ID, torch_dtype=torch.float32).to(device)
    model.gradient_checkpointing_enable()
    train, validation, test = (read_rows(s) for s in ("train", "validation", "test"))
    optimizer = torch.optim.AdamW(model.parameters(), lr=2e-5, weight_decay=0.01)
    batch_size = 4
    for epoch in range(3):
        model.train()
        total = 0.0
        batches = DataLoader(train, batch_size=batch_size, shuffle=True, collate_fn=lambda rows: rows)
        for rows in batches:
            q, d = batch_rows(rows, tokenizer)
            q = mean_pool(model(**{key: val.to(device) for key, val in q.items()}), q["attention_mask"].to(device))
            d = mean_pool(model(**{key: val.to(device) for key, val in d.items()}), d["attention_mask"].to(device))
            logits = q @ d.T / 0.05
            target = torch.arange(len(rows), device=device)
            loss = F.cross_entropy(logits, target)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step(); optimizer.zero_grad(set_to_none=True)
            total += float(loss.item())
        metrics = recall_at_k(model, tokenizer, validation, device)
        print(json.dumps({"epoch": epoch + 1, "train_loss": total / max(1, len(batches)), "validation": metrics}))
    metrics = recall_at_k(model, tokenizer, test, device)
    out = HERE / "models" / "ranker-e5-small"
    out.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(out); tokenizer.save_pretrained(out)
    (out / "metrics.json").write_text(json.dumps({"test": metrics, "train_count": len(train), "validation_count": len(validation)}, indent=2), encoding="utf-8")
    print("Saved encoder:", out, "test:", metrics)

if __name__ == "__main__": main()
