import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const widgetPath = new URL('../../frontend/src/Components/Chat/ChatWidget.jsx', import.meta.url);

test('assistant prompts are rendered only for an empty conversation', async () => {
  const source = await readFile(widgetPath, 'utf8');
  assert.match(source, /assistantMessages\.length === 0 && <div className="assistant-prompts">/);
  assert.match(source, /role: 'user', text: value/);
  assert.match(source, /role: 'assistant', text: 'Đang tìm thông tin du lịch…', pending: true/);
});

test('assistant sends, replaces and scrolls the current response turn', async () => {
  const source = await readFile(widgetPath, 'utf8');
  assert.match(source, /message\.id === assistantMessageId/);
  assert.match(source, /scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
  assert.match(source, /assistantInputRef\.current\?\.focus\(\)/);
  assert.match(source, /requestId/);
  assert.match(source, /retryAssistant/);
  assert.match(source, /Thử lại/);
});

test('assistant dialog supports bounded pointer and keyboard resizing', async () => {
  const source = await readFile(widgetPath, 'utf8');
  const css = await readFile(new URL('../../frontend/src/Components/Chat/ChatWidget.css', import.meta.url), 'utf8');
  assert.match(source, /chat-assistant-resize-handle/);
  assert.match(source, /onPointerMove=\{handleAssistantResizeMove\}/);
  assert.match(source, /onKeyDown=\{handleAssistantResizeKeyDown\}/);
  assert.match(source, /visualViewport\?\.addEventListener\('resize'/);
  assert.match(css, /cursor: nwse-resize/);
  assert.match(css, /overflow: auto/);
});

test('assistant planner form expands the dialog, keeps the compact layout scrollable, and restores size', async () => {
  const source = await readFile(widgetPath, 'utf8');
  const css = await readFile(new URL('../../frontend/src/Components/Chat/ChatWidget.css', import.meta.url), 'utf8');
  assert.match(source, /chatPlanPreviousSizeRef/);
  assert.match(source, /ASSISTANT_FORM_REFERENCE = Object\.freeze/);
  assert.match(source, /width: 296,\s*height: 372,\s*viewportWidth: 320,\s*viewportHeight: 480/);
  assert.match(source, /ASSISTANT_FORM_REFERENCE\.width \* viewportScale/);
  assert.match(source, /ASSISTANT_FORM_REFERENCE\.height \* viewportScale/);
  assert.match(source, /has-plan-form/);
  assert.match(css, /\.assistant-plan-form \{ flex: 0 1 auto; min-height: 0; max-height: min\(62%, 520px\); overflow-y: auto/);
});

test('place add flow uses the shared modal and exposes the AI planner action', async () => {
  const source = await readFile(widgetPath, 'utf8');
  assert.match(source, /import PlanDialog from '..\/Layout\/PlanDialog'/);
  assert.match(source, /<PlanDialog title="Thêm địa điểm vào chuyến đi"/);
  assert.match(source, /Chọn ngày/);
  assert.match(source, /Lập kế hoạch bằng AI/);
  assert.match(source, /assistant-open-trip/);
  assert.match(source, /assistant-plan-all/);
  assert.match(source, /selectedIds\.join\(','\)/);
  assert.match(source, /Đã ghi nhận nơi xuất phát/);
});

test('chat planner hands off once with an auto-run token and selected location IDs', async () => {
  const source = await readFile(widgetPath, 'utf8');
  const wizard = await readFile(new URL('../../frontend/src/pages/PlannerWizard.jsx', import.meta.url), 'utf8');
  assert.match(source, /autoRunToken/);
  assert.match(source, /selectedIds\.join\(','\)/);
  assert.match(source, /navigate\(`\/planner\?/);
  assert.match(wizard, /searchParams\.get\('autoRunToken'\)/);
  assert.match(wizard, /sessionStorage\.getItem\(storageKey\)/);
  assert.match(wizard, /handleNextToStep2\(selectedLocations\)/);
});
