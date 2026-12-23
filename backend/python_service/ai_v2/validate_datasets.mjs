import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
let total = 0;
const taskCounts = {};
for (const task of ['planner', 'assistant']) for (const split of ['train', 'validation', 'test']) {
  const file = path.join(root, 'datasets', `${task}_${split}.jsonl`);
  const rows = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
  if (!rows.length) throw new Error(`${task}/${split} is empty`);
  taskCounts[task] = (taskCounts[task] || 0) + rows.length;
  for (const row of rows) {
    if (row.messages?.length !== 3 || row.messages.map(x => x.role).join(',') !== 'system,user,assistant') throw new Error(`Invalid chat format in ${file}`);
    const input = JSON.parse(row.messages[1].content), output = JSON.parse(row.messages[2].content);
    const allowed = new Set((input.candidateLocations || input.evidence || []).map(x => x.id || x.stableId));
    const ids = task === 'planner' ? output.days.flatMap(day => day.locationIds) : output.placeIds || [];
    if (ids.some(id => !allowed.has(id))) throw new Error(`Output ID not present in input in ${file}`);
    if (task === 'assistant') {
      if (input.task === 'assistant_triage') {
        if (typeof output.inScope !== 'boolean' || !['weather', 'place', 'plan', 'system_help', 'out_of_scope', 'clarification'].includes(output.intent)
          || !Array.isArray(output.missing) || !(output.place == null || typeof output.place === 'string')
          || !(output.date == null || /^\d{4}-\d{2}-\d{2}$/.test(output.date))) throw new Error(`Invalid triage schema in ${file}`);
        if (output.intent === 'out_of_scope' && output.inScope) throw new Error(`Out-of-scope sample is marked in scope in ${file}`);
      } else if (typeof output.inScope !== 'boolean' || typeof output.answer !== 'string' || !Array.isArray(output.sources)) {
        throw new Error(`Invalid assistant response schema in ${file}`);
      }
    }
    if (task === 'planner') {
      if (output.days.length !== input.days || output.days.some(day => !Array.isArray(day.locationIds) || day.locationIds.length > input.maxStopsPerDay)) throw new Error(`Invalid day count/stop limit in ${file}`);
    }
    total++;
  }
}
const rankerIdsBySplit = [];
for (const split of ['train', 'validation', 'test']) {
  const rows = fs.readFileSync(path.join(root, 'datasets', `ranker_${split}.jsonl`), 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
  taskCounts.ranker = (taskCounts.ranker || 0) + rows.length;
  const ids = new Set();
  for (const row of rows) {
    if (typeof row.query !== 'string' || !row.query.trim() || !row.positive?.id || !row.positive?.text) throw new Error(`Invalid ranker sample in ${split}`);
    ids.add(String(row.positive.id));
    for (const candidate of row.candidates || []) {
      if (!candidate.id || !candidate.text) throw new Error(`Invalid ranker candidate in ${split}`);
      ids.add(String(candidate.id));
    }
  }
  rankerIdsBySplit.push(ids);
}
for (let i = 0; i < rankerIdsBySplit.length; i++) for (let j = i + 1; j < rankerIdsBySplit.length; j++) {
  if ([...rankerIdsBySplit[i]].some(id => rankerIdsBySplit[j].has(id))) throw new Error('Ranker stable IDs leak across splits');
}
const locationSplit = new Map(JSON.parse(fs.readFileSync(path.join(root, 'datasets', 'source_locations.json'), 'utf8'))
  .filter(row => row.planAssistantSplit).map(row => [String(row.id), row.planAssistantSplit]));
const hashSplit = id => {
  const bucket = parseInt(crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 2), 16) % 10;
  return bucket < 7 ? 'train' : bucket === 7 ? 'validation' : 'test';
};
for (const split of ['train', 'validation', 'test']) {
  const rows = fs.readFileSync(path.join(root, 'datasets', `planner_${split}.jsonl`), 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
  for (const row of rows.filter(item => item.metadata?.source === 'daily_rhythm_v1')) {
    const request = JSON.parse(row.messages[1].content);
    for (const candidate of request.candidateLocations || []) {
      const assigned = locationSplit.get(String(candidate.id));
      const actualSplit = assigned || hashSplit(candidate.id);
      if (actualSplit !== split) throw new Error(`Daily-rhythm location ID leaks into ${split}`);
    }
  }
}
for (const [task, count] of Object.entries(taskCounts)) if (count <= 10000) throw new Error(`${task} has only ${count} examples; expected more than 10000`);
const locations = JSON.parse(fs.readFileSync(path.join(root, 'datasets', 'source_locations.json'), 'utf8'));
const splitIds = ['train', 'validation', 'test'].map(split => new Set(locations.filter(row => row.planAssistantSplit === split).map(row => row.id)));
for (let i = 0; i < splitIds.length; i++) for (let j = i + 1; j < splitIds.length; j++) if ([...splitIds[i]].some(id => splitIds[j].has(id))) throw new Error('Stable location IDs leak across splits');
console.log(`Validated ${taskCounts.planner} planner, ${taskCounts.assistant} assistant, and ${taskCounts.ranker} ranker examples; ${total} generation JSON records plus rank IDs, limits, and split isolation.`);
