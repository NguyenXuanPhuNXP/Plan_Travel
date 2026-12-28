import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewBusinessLocally } from '../src/services/businessAiService.js';

test('Business AI refuses non-loopback endpoints and returns safe advisory fallback', async () => {
  const oldUrl = process.env.BUSINESS_AI_LOCAL_URL;
  process.env.BUSINESS_AI_LOCAL_URL = 'https://example.com/business/review';
  try {
    const result = await reviewBusinessLocally({ task: 'evidence_ocr_review', submitted: {}, ocrText: 'synthetic' });
    assert.equal(result.provider, 'backend_rules');
    assert.equal(result.advisoryOnly, true);
    assert.equal(result.decisionOwner, 'admin');
    assert.equal(result.approvalRecommendation, 'manual_review');
    assert.equal(result.aiError, 'BUSINESS_MODEL_MUST_RUN_ON_LOOPBACK');
  } finally {
    if (oldUrl === undefined) delete process.env.BUSINESS_AI_LOCAL_URL;
    else process.env.BUSINESS_AI_LOCAL_URL = oldUrl;
  }
});

test('Business AI outage produces a manual-review result without changing any application decision', async () => {
  const oldUrl = process.env.BUSINESS_AI_LOCAL_URL;
  const oldTimeout = process.env.BUSINESS_AI_TIMEOUT_MS;
  process.env.BUSINESS_AI_LOCAL_URL = 'http://127.0.0.1:1/business/review';
  process.env.BUSINESS_AI_TIMEOUT_MS = '500';
  try {
    const result = await reviewBusinessLocally({ task: 'vietqr_reconciliation_summary', submitted: {}, official: {}, backendComparisons: {} });
    assert.equal(result.provider, 'backend_rules');
    assert.equal(result.advisoryOnly, true);
    assert.equal(result.decisionOwner, 'admin');
    assert.equal(result.approvalRecommendation, 'manual_review');
  } finally {
    if (oldUrl === undefined) delete process.env.BUSINESS_AI_LOCAL_URL;
    else process.env.BUSINESS_AI_LOCAL_URL = oldUrl;
    if (oldTimeout === undefined) delete process.env.BUSINESS_AI_TIMEOUT_MS;
    else process.env.BUSINESS_AI_TIMEOUT_MS = oldTimeout;
  }
});
