"""Smoke-check trained assistant intent extraction without calling external sources."""
import json
import argparse
from pathlib import Path
from model_runtime import SYSTEM_ASSISTANT_TRIAGE, generate_json

CASES = [
    ("Ngày mai Đà Lạt có mưa không?", {"inScope": True, "intent": "weather", "place": "Đà Lạt", "date": "2026-12-21"}),
    ("Ngày mai thời tiết thế nào?", {"inScope": True, "intent": "weather", "place": None, "date": "2026-12-21"}),
    ("Viết email xin nghỉ phép.", {"inScope": False, "intent": "out_of_scope"}),
]

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--limit', type=int, default=0, help='Held-out triage examples (0 evaluates the full test split).')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    heldout = [json.loads(line) for line in (root / 'datasets' / 'assistant_test.jsonl').read_text(encoding='utf-8').splitlines()]
    heldout = [row for row in heldout if json.loads(row['messages'][1]['content']).get('task') == 'assistant_triage']
    if args.limit > 0:
        heldout = heldout[:args.limit]
    cases = [(question, expected, {}) for question, expected in CASES]
    for row in heldout:
        user = json.loads(row['messages'][1]['content'])
        expected = json.loads(row['messages'][2]['content'])
        cases.append((user['question'], expected, user))
    passed = 0
    failures = []
    for question, expected, user in cases:
        request = {**user, 'question': question, 'context': user.get('context', {}), 'today': user.get('today', '2026-12-20'), 'evidence': []}
        actual = generate_json("assistant", SYSTEM_ASSISTANT_TRIAGE, request, 400)
        keys = ['inScope', 'intent', 'place', 'date']
        if expected.get('durationDays') is not None: keys.append('durationDays')
        correct = all(actual.get(key) == expected.get(key) for key in keys)
        passed += int(correct)
        if not correct and len(failures) < 8: failures.append({'question': question, 'expected': {key: expected.get(key) for key in keys}, 'actual': actual})
    print(json.dumps({'total': len(cases), 'passed': passed, 'accuracy': passed / max(1, len(cases)), 'failures': failures}, ensure_ascii=False, indent=2))
    if passed != len(cases):
        raise SystemExit(1)

if __name__ == "__main__": main()
