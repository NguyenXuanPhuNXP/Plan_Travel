import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('AI planner revision keeps the edited request visible and guarded', async () => {
    const wizard = await readFile(new URL('../../frontend/src/pages/PlannerWizard.jsx', import.meta.url), 'utf8');
    assert.match(wizard, /id="revision-destination"/);
    assert.match(wizard, /id="revision-description"[^>]*maxLength=\{2000\}/);
    assert.match(wizard, /if \(!tripInfo\.destination\?\.trim\(\)\)/);
    assert.match(wizard, /if \(revisionLoading \|\| !currentPlan\) return/);
    assert.match(wizard, /setRevisionPreview\(null\)/);
    assert.match(wizard, /addedLocationIds: revisionAddedLocations\.map/);
    assert.match(wizard, /Đang dùng AI để phân tích địa điểm/);
    assert.match(wizard, /Đang tạo bản xem trước theo yêu cầu đã chỉnh sửa/);
    assert.match(wizard, /Đã dùng AI để sắp xếp lịch trình/);
});

test('destination changes are carried into the generated plan and never mix old stops', async () => {
    const planner = await readFile(new URL('../src/services/aiSuggestionService.js', import.meta.url), 'utf8');
    const revision = await readFile(new URL('../src/services/planRevisionService.js', import.meta.url), 'utf8');
    assert.match(planner, /generationMethod: response\.data\.generationMethod \|\| 'ai'/);
    assert.match(planner, /generationMethod: 'rule-based'/);
    assert.match(planner, /region, generationMethod/);
    assert.match(revision, /destinationChanged/);
    assert.match(revision, /const effectiveKept = destinationChanged \? \[\] : kept/);
    assert.match(revision, /const nextRegion = region \|\| plan\.region \|\| null/);
    assert.match(revision, /planName: nextRegion/);
    assert.match(revision, /description: description \|\| newPlan\.description/);
});
