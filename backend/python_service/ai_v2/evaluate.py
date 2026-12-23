"""Held-out schema and ID evaluation for the two local generation adapters."""
import json
import argparse
from pathlib import Path
from model_runtime import SYSTEM_ASSISTANT_ANSWER, SYSTEM_PLANNER, generate_json, model_status

ROOT = Path(__file__).resolve().parent

def evaluate_planner(limit=0):
    rows = [json.loads(line) for line in (ROOT / 'datasets' / 'planner_test.jsonl').read_text(encoding='utf-8').splitlines()]
    if limit > 0: rows = rows[:limit]
    valid_json = day_shape = exact_ids = limit_ok = name_ok = 0
    for row in rows:
        request = json.loads(row['messages'][1]['content'])
        try:
            actual = generate_json('planner', SYSTEM_PLANNER, request, 2200)
            valid_json += 1
            candidates = {loc['id']: loc['name'] for loc in request['candidateLocations']}
            actual_days = actual.get('days', [])
            day_shape += int(len(actual_days) == request['days'] and all(isinstance(day.get('items'), list) for day in actual_days))
            ids = [item.get('locationId') for day in actual_days for item in day.get('items', [])]
            exact_ids += int(all(location_id in candidates for location_id in ids) and set(request.get('selectedIds', [])).issubset(set(ids)))
            limit_ok += int(all(len(day.get('items', [])) <= request['maxStopsPerDay'] for day in actual_days))
            name_ok += int(all(item.get('locationName') == candidates.get(item.get('locationId')) for day in actual_days for item in day.get('items', [])))
        except Exception as exc: print('planner case failed:', row.get('metadata', {}).get('caseId'), str(exc)[:160])
    count = max(1, len(rows))
    return {'count': len(rows), 'validJsonRate': valid_json/count, 'daySchemaRate': day_shape/count, 'inputIdRate': exact_ids/count, 'dailyStopLimitRate': limit_ok/count, 'canonicalNameRate': name_ok/count}

def evaluate_assistant(limit=0):
    rows = [json.loads(line) for line in (ROOT / 'datasets' / 'assistant_test.jsonl').read_text(encoding='utf-8').splitlines()]
    if limit > 0: rows = rows[:limit]
    valid_json = scope_correct = source_valid = 0
    for row in rows:
        user, expected = json.loads(row['messages'][1]['content']), json.loads(row['messages'][2]['content'])
        try:
            actual = generate_json('assistant', SYSTEM_ASSISTANT_ANSWER, user, 700)
            valid_json += 1
            scope_correct += int(bool(actual.get('inScope')) == bool(expected.get('inScope')))
            allowed = {e.get('stableId') for e in user.get('evidence', [])}
            source_valid += int(all(s.get('stableId') in allowed for s in actual.get('sources', [])))
        except Exception as exc: print('assistant case failed:', row.get('metadata', {}).get('caseId'), str(exc)[:160])
    count = max(1, len(rows))
    return {'count': len(rows), 'validJsonRate': valid_json/count, 'scopeRate': scope_correct/count, 'sourceIdRate': source_valid/count}

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--limit', type=int, default=50, help='Held-out examples per generation model (0 evaluates the full test split).')
    args = parser.parse_args()
    status = model_status()
    if not status['plannerReady'] or not status['assistantReady']: raise SystemExit('Train both generation adapters first.')
    print(json.dumps({'planner': evaluate_planner(args.limit), 'assistant': evaluate_assistant(args.limit)}, indent=2))
