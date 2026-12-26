"""Check that every Business assistant target is unmasked by the chat-template prefix."""
import json
from pathlib import Path
from transformers import AutoTokenizer

HERE = Path(__file__).resolve().parent
TOKENIZER = AutoTokenizer.from_pretrained("Qwen/Qwen2.5-0.5B-Instruct", local_files_only=True)
for split in ("train", "validation", "test"):
    target_lengths = []
    for line_number, line in enumerate((HERE / "datasets" / f"business_{split}.jsonl").read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        messages = json.loads(line)["messages"]
        prompt = TOKENIZER.apply_chat_template(messages[:-1], tokenize=False, add_generation_prompt=True)
        complete = TOKENIZER.apply_chat_template(messages, tokenize=False, add_generation_prompt=False)
        prompt_ids = TOKENIZER(prompt, add_special_tokens=False)["input_ids"]
        complete_ids = TOKENIZER(complete, add_special_tokens=False)["input_ids"]
        if len(complete_ids) < len(prompt_ids) or complete_ids[:len(prompt_ids)] != prompt_ids:
            raise SystemExit(f"Chat-template prefix mismatch: {split}:{line_number}")
        target_lengths.append(len(complete_ids) - len(prompt_ids))
    if not target_lengths or min(target_lengths) < 8:
        raise SystemExit(f"Assistant target too short: {split}")
    print(f"{split}: rows={len(target_lengths)} targetTokens[min/avg/max]={min(target_lengths)}/{sum(target_lengths)/len(target_lengths):.1f}/{max(target_lengths)}")
