"""Train an independent planner or assistant LoRA adapter from ai_v2 datasets."""
import argparse
import json
import random
from pathlib import Path

import torch
from peft import LoraConfig, PeftModel, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer, DataCollatorForSeq2Seq, Trainer, TrainingArguments

HERE = Path(__file__).resolve().parent
BASE_MODEL = "Qwen/Qwen2.5-0.5B-Instruct"
MAX_LENGTH = 2048

def load_rows(file, tokenizer, predicate=None):
    rows = []
    for line in file.read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        if predicate and not predicate(row):
            continue
        messages = row["messages"]
        prompt = tokenizer.apply_chat_template(messages[:-1], tokenize=False, add_generation_prompt=True)
        complete = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=False)
        prompt_ids = tokenizer(prompt, add_special_tokens=False)["input_ids"]
        complete_ids = tokenizer(complete, add_special_tokens=False, truncation=True, max_length=MAX_LENGTH)["input_ids"]
        prefix = min(len(prompt_ids), len(complete_ids))
        labels = [-100] * prefix + complete_ids[prefix:]
        if not any(label != -100 for label in labels):
            raise ValueError(f"Assistant target truncated in {file}")
        rows.append({"input_ids": complete_ids, "attention_mask": [1] * len(complete_ids), "labels": labels})
    return rows

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("task", choices=("planner", "assistant", "help_topic", "business"))
    parser.add_argument("--max-steps", type=int, default=0, help="Optional bounded fine-tuning run (0 uses the full configured epochs).")
    parser.add_argument("--resume-adapter", action="store_true", help="Continue fine-tuning the existing task adapter.")
    parser.add_argument("--learning-rate", type=float, default=5e-5)
    parser.add_argument("--run-tag", default=None, help="Use an isolated output directory for this training run.")
    parser.add_argument("--eval-samples", type=int, default=0, help="Optionally evaluate a deterministic subset to keep local fine-tuning practical.")
    parser.add_argument("--focus-ambiguous-place", action="store_true", help="Fine-tune only verified ambiguous place-fragment context cases from the assistant train split.")
    parser.add_argument("--focus-daily-rhythm", action="store_true", help="Fine-tune only real-location planner examples that fill meals, rest, and attractions across a day.")
    parser.add_argument("--focus-account-place", action="store_true", help="Fine-tune only held-out-safe Assistant account and location-detail triage examples.")
    parser.add_argument("--focus-account-semantics", action="store_true", help="Fine-tune only first-person trip and visit intent examples.")
    parser.add_argument("--focus-system-help", action="store_true", help="Fine-tune only grounded PlanTravel system-help answer examples.")
    parser.add_argument("--focus-system-help-triage", action="store_true", help="Fine-tune only system-help intent/topic triage examples.")
    args = parser.parse_args()
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA GPU unavailable; this recipe requires the local RTX 3050 class GPU")
    print("GPU:", torch.cuda.get_device_name(0), "VRAM GiB:", round(torch.cuda.get_device_properties(0).total_memory / 2**30, 2))
    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL, local_files_only=True)
    tokenizer.pad_token = tokenizer.pad_token or tokenizer.eos_token
    model = AutoModelForCausalLM.from_pretrained(BASE_MODEL, torch_dtype=torch.float16, low_cpu_mem_usage=True, local_files_only=True)
    model.config.use_cache = False
    output = HERE / "models" / ({"help_topic": "help-topic-qwen2.5-0.5b-lora", "business": "business-review-qwen2.5-0.5b-lora"}.get(args.task, f"{args.task}-qwen2.5-0.5b-lora"))
    if args.resume_adapter:
        if not (output / "adapter_config.json").exists():
            raise FileNotFoundError(f"Cannot resume: adapter not found at {output}")
        model = PeftModel.from_pretrained(model, str(output), is_trainable=True)
    else:
        model = get_peft_model(model, LoraConfig(r=8, lora_alpha=16, lora_dropout=0.05,
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"], task_type="CAUSAL_LM"))
    model.print_trainable_parameters()
    predicate = None
    if args.focus_ambiguous_place:
        if args.task != "assistant":
            raise ValueError("--focus-ambiguous-place is available only for the assistant task")
        def predicate(row):
            messages = row.get("messages", [])
            if row.get("metadata", {}).get("source") != "semantic_context_override_v1" or len(messages) < 3:
                return False
            try:
                user = json.loads(messages[1]["content"])
                target = json.loads(messages[2]["content"])
            except (KeyError, TypeError, json.JSONDecodeError):
                return False
            return (target.get("place") is None and "place" in target.get("missing", [])
                    and user.get("context", {}).get("place") == "Vũng Tàu"
                    and "3 ngày tới" in user.get("question", ""))
    if args.focus_daily_rhythm:
        if args.task != "planner":
            raise ValueError("--focus-daily-rhythm is available only for the planner task")
        predicate = lambda row: row.get("metadata", {}).get("source") == "daily_rhythm_v1"
    if args.focus_account_place:
        if args.task != "assistant":
            raise ValueError("--focus-account-place is available only for the assistant task")
        predicate = lambda row: row.get("metadata", {}).get("source") in {"assistant_account_place_v1", "assistant_account_semantics_v2"}
    if args.focus_account_semantics:
        if args.task != "assistant":
            raise ValueError("--focus-account-semantics is available only for the assistant task")
        predicate = lambda row: row.get("metadata", {}).get("source") == "assistant_account_semantics_v2"
    if args.focus_system_help:
        if args.task != "assistant":
            raise ValueError("--focus-system-help is available only for the assistant task")
        predicate = lambda row: row.get("metadata", {}).get("source") == "assistant_system_help_v1"
    if args.focus_system_help_triage:
        if args.task != "assistant":
            raise ValueError("--focus-system-help-triage is available only for the assistant task")
        predicate = lambda row: row.get("metadata", {}).get("source") == "assistant_system_help_v1" and json.loads(row["messages"][1]["content"]).get("task") == "assistant_triage"
    dataset_task = "assistant_help_topic" if args.task == "help_topic" else args.task
    train = load_rows(HERE / "datasets" / f"{dataset_task}_train.jsonl", tokenizer, predicate)
    valid = load_rows(HERE / "datasets" / f"{dataset_task}_validation.jsonl", tokenizer)
    if args.eval_samples > 0 and len(valid) > args.eval_samples:
        valid = random.Random(17).sample(valid, args.eval_samples)
    run_name = args.run_tag or (f"{args.task}-finetune" if args.resume_adapter else args.task)
    run_dir = HERE / "models" / "runs" / run_name
    training = TrainingArguments(output_dir=str(run_dir), num_train_epochs=2, max_steps=args.max_steps,
        per_device_train_batch_size=1, per_device_eval_batch_size=1,
        gradient_accumulation_steps=1 if args.max_steps else 8,
        learning_rate=args.learning_rate, warmup_ratio=0.08, weight_decay=0.01, fp16=True, gradient_checkpointing=False,
        logging_steps=100, eval_strategy="steps", eval_steps=max(args.max_steps, 1) if args.max_steps else 20,
        save_strategy="steps", save_steps=max(args.max_steps, 1) if args.max_steps else 20, save_total_limit=2,
        load_best_model_at_end=True, metric_for_best_model="eval_loss", greater_is_better=False,
        report_to="none", dataloader_num_workers=0, optim="adamw_torch", max_grad_norm=1.0)
    trainer = Trainer(model=model, args=training, train_dataset=train, eval_dataset=valid,
        data_collator=DataCollatorForSeq2Seq(tokenizer, padding=True, label_pad_token_id=-100))
    result = trainer.train()
    output.mkdir(parents=True, exist_ok=True)
    trainer.model.save_pretrained(output)
    tokenizer.save_pretrained(output)
    (output / "training_metrics.json").write_text(json.dumps(result.metrics, indent=2), encoding="utf-8")
    print("Saved adapter:", output)

if __name__ == "__main__": main()
