import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupTax, parseLegacyTaxResponse } from '../src/services/businessVerificationService.js';

test('legacy VietQR code 429 in an HTTP 200 body is reported as rate limited', () => {
  assert.throws(
    () => parseLegacyTaxResponse(200, { code: '429', desc: 'rate limit', data: null }, '1234567890'),
    error => error.code === 'TAX_LOOKUP_RATE_LIMITED' && error.status === 429
  );
});

test('Casso IDKit uses cached OAuth token and normalizes business details', async () => {
  const previousId = process.env.CASSO_APP_ID;
  const previousSecret = process.env.CASSO_APP_SECRET;
  const previousBase = process.env.CASSO_API_BASE_URL;
  process.env.CASSO_APP_ID = 'synthetic-test-app';
  process.env.CASSO_APP_SECRET = 'synthetic-test-secret';
  process.env.CASSO_API_BASE_URL = 'https://casso.invalid';
  const calls = [];
  const http = {
    async post(url, body) { calls.push({ method: 'post', url, body }); return { status: 200, data: { access_token: 'synthetic-jwt', expires_in: 900 } }; },
    async get(url, options) { calls.push({ method: 'get', url, options }); return { status: 200, data: { business: { taxCode: '9999999998', name: 'Synthetic Company', address: 'Synthetic address', status: 'active' } } }; }
  };
  try {
    const result = await lookupTax('9999999998', http);
    assert.equal(result.taxCode, '9999999998');
    assert.equal(result.name, 'Synthetic Company');
    assert.equal(result.address, 'Synthetic address');
    assert.equal(result.status, 'active');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://openapi.casso.vn/oauth/token');
    assert.equal(calls[1].url, 'https://openapi.casso.vn/idkit/v1/business/9999999998');
    assert.equal(calls[1].options.headers.Authorization, 'Bearer synthetic-jwt');
  } finally {
    if (previousId === undefined) delete process.env.CASSO_APP_ID; else process.env.CASSO_APP_ID = previousId;
    if (previousSecret === undefined) delete process.env.CASSO_APP_SECRET; else process.env.CASSO_APP_SECRET = previousSecret;
    if (previousBase === undefined) delete process.env.CASSO_API_BASE_URL; else process.env.CASSO_API_BASE_URL = previousBase;
  }
});
