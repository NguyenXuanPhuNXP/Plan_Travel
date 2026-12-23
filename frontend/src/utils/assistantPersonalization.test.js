import test from 'node:test';
import assert from 'node:assert/strict';
import { addressByName, familiarUserName, friendlyAssistantAnswer, friendlyAssistantFailure, normalizeAssistantQuestionCase } from './assistantPersonalization.js';

const translate = vi => vi;

test('assistant uses the familiar last part of the existing profile name', () => {
  assert.equal(familiarUserName({ fullName: '  Nguyễn Xuân Phú ' }), 'Phú');
  assert.equal(familiarUserName(null), '');
});

test('mixed inner capitals do not change the meaning of a question sent to the model', () => {
  assert.equal(normalizeAssistantQuestionCase('THời tiết sài gòn ngày mai'), 'Thời tiết sài gòn ngày mai');
  assert.equal(normalizeAssistantQuestionCase('Thời tiết SÀI GÒN ngày mai ở TP.HCM'), 'Thời tiết SÀI GÒN ngày mai ở TP.HCM');
});

test('assistant addresses the user naturally without repeating the greeting', () => {
  assert.equal(addressByName('Mình đã tìm thấy vài nơi phù hợp.', 'Phú'), 'Phú ơi, mình đã tìm thấy vài nơi phù hợp.');
  assert.equal(addressByName('Phú ơi, bạn có thể thử lại nhé.', 'Phú'), 'Phú ơi, bạn có thể thử lại nhé.');
});

test('assistant removes raw Markdown and makes system introductions conversational', () => {
  assert.equal(friendlyAssistantAnswer('## Tạo lịch\n1. Mở **Lập kế hoạch (AI)**.', 'Hướng dẫn tôi', translate), 'Bạn có thể làm theo các bước này:\n1. Mở Lập kế hoạch (AI).');
  assert.match(friendlyAssistantAnswer('## Giới thiệu\nPlanTravel trợ giúp.', 'Giới thiệu về hệ thống', translate), /^Mình có thể giúp bạn/);
});

test('technical model failures are explained in plain language', () => {
  assert.match(friendlyAssistantFailure({ response: { data: { message: 'Model trợ lý local chưa sẵn sàng.' } } }, translate), /trục trặc kết nối/);
  assert.match(friendlyAssistantFailure({ response: { data: { message: 'Model trả cấu trúc JSON không hợp lệ; chưa tạo bản nháp.' } } }, translate), /Lịch hiện tại vẫn được giữ/);
});
