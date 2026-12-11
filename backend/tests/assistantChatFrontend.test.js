import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const widgetPath = new URL('../../frontend/src/Components/Chat/ChatWidget.jsx', import.meta.url);

test('assistant prompts are rendered only for an empty conversation', async () => {
  const source = await readFile(widgetPath, 'utf8');
  const service = await readFile(new URL('../../frontend/src/services/assistantService.js', import.meta.url), 'utf8');
  assert.match(source, /assistantMessages\.length === 0 && <div className="assistant-prompts">/);
  assert.match(source, /role: 'user', text: value/);
  assert.match(source, /role: 'assistant', text: 'Đang tìm thông tin du lịch…', pending: true/);
  assert.deepEqual([...service.matchAll(/'([^']+)'/g)].map(match => match[1]).filter(value => value.includes('Đà Lạt') || value.includes('Vũng Tàu')), [
    'Ngày mai Đà Lạt có mưa không?',
    'Ở Đà Lạt có chỗ nào đẹp để check-in?',
    'Lên lịch đi Vũng Tàu một ngày cho một người.',
    'Gợi ý vài quán ăn ở Đà Lạt.',
    'Nếu trời mưa ở Đà Lạt thì nên đi đâu?'
  ]);
});

test('assistant sends, replaces and scrolls the current response turn', async () => {
  const source = await readFile(widgetPath, 'utf8');
  const service = await readFile(new URL('../../frontend/src/services/assistantService.js', import.meta.url), 'utf8');
  assert.match(source, /message\.id === assistantMessageId/);
  assert.match(source, /scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/);
  assert.match(source, /assistantInputRef\.current\?\.focus\(\)/);
  assert.match(source, /requestId/);
  assert.match(source, /retryAssistant/);
  assert.match(source, /Thử lại/);
  assert.match(source, /createAssistantRequestId\(\)/);
  assert.match(source, /requestIdOverride \|\| createAssistantRequestId\(\)/);
  assert.match(source, /assistantScrollTargetRef\.current = assistantMessageId/);
  assert.match(service, /export function createAssistantRequestId\(\)/);
  assert.match(service, /crypto\?\.randomUUID/);
  assert.match(service, /prompt label identifies a UI suggestion/);
  assert.doesNotMatch(source, /assistant-turn-\$\{turnId\}/);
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

test('assistant close button explicitly closes the native dialog', async () => {
  const source = await readFile(widgetPath, 'utf8');
  const css = await readFile(new URL('../../frontend/src/Components/Chat/ChatWidget.css', import.meta.url), 'utf8');
  assert.match(source, /const closeAssistant = \(\) => \{\s*assistantDialogRef\.current\?\.close\(\);/);
  assert.match(source, /onClick=\{closeAssistant\} aria-label="Đóng trợ lý"/);
  assert.match(css, /\.chat-assistant-dialog:not\(\[open\]\) \{ display: none; \}/);
});

test('assistant and friend chat can stay open independently and dock side by side', async () => {
  const source = await readFile(widgetPath, 'utf8');
  const css = await readFile(new URL('../../frontend/src/Components/Chat/ChatWidget.css', import.meta.url), 'utf8');
  assert.match(source, /const \[assistantOpen, setAssistantOpen\] = useState\(false\)/);
  assert.match(source, /onClose=\{\(\) => setAssistantOpen\(false\)\}/);
  assert.match(source, /isOpen && \(assistantOpen \|\| assistantDialogRef\.current\?\.open\)/);
  assert.match(source, /onClick=\{openAssistant\}/);
  assert.match(css, /\.chat-assistant-dialog\.assistant-open-with-chat\s*\{\s*right: calc\(var\(--chat-panel-width\) \+ var\(--chat-gap\)\)/);
  assert.match(css, /max-width: calc\(100vw - var\(--chat-panel-width\) - var\(--chat-gap\) - 24px\)/);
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
  assert.match(wizard, /(?:searchParams|urlParams)\.get\('autoRunToken'\)/);
  assert.match(wizard, /sessionStorage\.getItem\(storageKey\)/);
  assert.match(wizard, /handleNextToStep2\(selectedLocations\)/);
});

test('chat planner selects and hands off a pinned departure location', async () => {
  const source = await readFile(widgetPath, 'utf8');
  const picker = await readFile(new URL('../../frontend/src/Components/Layout/StartLocationPicker.jsx', import.meta.url), 'utf8');
  assert.match(source, /import StartLocationPicker from '..\/Layout\/StartLocationPicker'/);
  assert.match(source, /startLocation: defaults\.startLocation \|\| null/);
  assert.match(source, /startLocation: null \}\)/);
  assert.match(source, /startLat: String\(startLocation\.latitude\)/);
  assert.match(source, /startLng: String\(startLocation\.longitude\)/);
  assert.match(source, /<StartLocationPicker value={chatPlan\.startLocation}/);
  assert.match(picker, /MapContainer/);
  assert.match(picker, /Marker/);
  assert.match(picker, /draggable/);
  assert.match(picker, /Xác nhận vị trí/);
  assert.match(picker, /Vị trí đã ghim|fallback/);
});

test('planner revision can add public map locations and separates preview from apply', async () => {
  const wizard = await readFile(new URL('../../frontend/src/pages/PlannerWizard.jsx', import.meta.url), 'utf8');
  const map = await readFile(new URL('../../frontend/src/Components/Map/MapComponent.jsx', import.meta.url), 'utf8');
  const revision = await readFile(new URL('../../backend/src/services/planRevisionService.js', import.meta.url), 'utf8');
  assert.match(wizard, /revisionAddedLocations/);
  assert.match(wizard, /addedLocationIds: revisionAddedLocations\.map/);
  assert.match(wizard, /onLocationAdd={addRevisionLocation}/);
  assert.match(wizard, /Tạo kế hoạch mới/);
  assert.match(wizard, /Áp dụng kế hoạch mới/);
  assert.match(wizard, /setRevisionPreview\(null\)/);
  assert.match(map, /renderAddAction/);
  assert.match(map, /Đã thêm/);
  assert.match(map, /Thêm vào kế hoạch/);
  assert.match(map, /closeOnClick={false}/);
  assert.match(revision, /addedLocationIds/);
  assert.match(revision, /prisma\.locations\.findMany/);
});
