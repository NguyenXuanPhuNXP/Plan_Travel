import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import prisma from '../src/config/db.js';
import businessRoutes from '../src/routes/business.js';
import adminRoutes from '../src/routes/businessAdmin.js';
import { errorHandler } from '../src/middleware/errorMiddleware.js';
import { generateAccessToken } from '../src/services/jwtService.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PayOS } from '@payos/node';

test('Business payOS checkout, application approval, GPS visit and verified review', async t => {
  const links = new Map();
  const credentials = { clientId: 'fixture-client', apiKey: 'fixture-api', checksumKey: 'fixture-checksum' };
  const crypto = new PayOS(credentials).crypto;
  const sign = data => crypto.createSignatureFromObj(data, credentials.checksumKey);
  const merchant = express();
  merchant.use(express.json());
  merchant.post('/v2/payment-requests', async (req, res) => {
    const { orderCode, amount, returnUrl, signature } = req.body;
    assert.equal(signature, await crypto.createSignatureOfPaymentRequest(req.body, credentials.checksumKey));
    assert.equal(new URL(returnUrl).searchParams.get('payosOrder'), String(orderCode));
    if (links.has(orderCode)) return res.status(409).json({ code: '231', desc: 'Duplicate order' });
    const id = `fixture-${orderCode}`;
    links.set(orderCode, { id, orderCode, amount, amountPaid: 0, status: 'PENDING' });
    // Simulate a connection failure after payOS processed the create request.
    res.destroy();
  });
  merchant.get('/v2/payment-requests/:orderCode', async (req, res) => {
    const data = links.get(Number(req.params.orderCode));
    if (!data) return res.status(404).json({ code: '101', desc: 'Unknown order' });
    res.json({ code: '00', data, signature: await sign(data) });
  });
  const merchantServer = merchant.listen(0, '127.0.0.1');
  await new Promise(resolve => merchantServer.once('listening', resolve));
  t.after(() => new Promise(resolve => merchantServer.close(resolve)));
  const settings = {
    PAYOS_CLIENT_ID: credentials.clientId, PAYOS_API_KEY: credentials.apiKey, PAYOS_CHECKSUM_KEY: credentials.checksumKey,
    PAYOS_BASE_URL: `http://127.0.0.1:${merchantServer.address().port}`, PAYOS_FRONTEND_URL: 'https://plantravel.example'
  };
  for (const [key, value] of Object.entries(settings)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const users = [];
  let appId, businessId, locationId, privateTripId;
  const app = express(); app.use(express.json({ limit: '15mb' }));
  app.use('/business', businessRoutes); app.use('/admin/business', adminRoutes); app.use(errorHandler);
  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = async (method, route, token, body) => {
    const response = await fetch(base + route, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  };
  try {
    for (const [name, role] of [['Owner', 'user'], ['Outsider', 'user'], ['Admin', 'admin']]) {
      users.push(await prisma.users.create({ data: { full_name: name, email: `${name.toLowerCase()}-${suffix}@example.com`, role, is_active: true } }));
    }
    const [owner, outsider, admin] = users.map(generateAccessToken);
    const outsiderRolePath = `/admin/business/role-requests/${users[1].id}/decision`;
    assert.equal((await request('POST', '/business/role/cancel', owner)).status, 404);
    assert.deepEqual((await request('POST', '/business/role', outsider, { plan: 'basic' })).data.plan, { id: 'basic', priceVnd: 0 });
    const cancellation = await request('POST', '/business/role/cancel', outsider);
    assert.equal(cancellation.data.status, 'cancelled');
    assert.equal((await request('POST', '/business/role/cancel', outsider)).status, 200);
    assert.equal((await request('POST', outsiderRolePath, admin, { action: 'approve', plan: 'basic' })).status, 409);
    assert.equal((await request('GET', '/business/role', outsider)).data.canRegister, false);
    assert.equal((await request('POST', '/business/role', outsider, { plan: 'basic' })).data.status, 'pending');
    assert.equal((await request('POST', outsiderRolePath, admin, { action: 'reject', plan: 'basic', reason: 'Cần kiểm tra lại' })).data.status, 'rejected');
    assert.equal((await request('GET', '/business/role', outsider)).data.canRegister, false);
    assert.equal((await request('POST', '/business/role', outsider, { plan: 'basic' })).data.status, 'pending');
    const profile = { kind: 'new', legalName: 'Test Travel', taxCode: '1234567890', name: `Test place ${suffix}`, address: 'Hà Nội',
      latitude: 21.028511, longitude: 105.804817, type: 'food', contact: '0900000000', representativeProof: 'Tôi là chủ hộ',
      description: 'Quán ăn', openingHours: '08:00-22:00', priceMin: 50000, priceMax: 100000, attributes: { cuisine: 'Việt', vegetarian: true, amenities: ['wifi'] } };
    const accountRolePath = `/admin/business/role-requests/${users[0].id}/decision`;
    assert.equal((await request('POST', '/business/applications', owner, profile)).status, 403);
    assert.equal((await request('POST', '/business/role', owner, { plan: 'premium' })).status, 400);
    assert.equal((await request('POST', '/business/role', owner, { plan: 'advanced' })).status, 409);
    const checkouts = await Promise.all([request('POST', '/business/payments', owner, { priceVnd: 1 }), request('POST', '/business/payments', owner)]);
    const [checkout, repeatedCheckout] = checkouts;
    assert.equal(checkout.status, 200, JSON.stringify(checkout.data));
    assert.equal(checkout.data.amountVnd, 100_000);
    assert.equal(checkout.data.status, 'pending');
    assert.equal(repeatedCheckout.data.orderCode, checkout.data.orderCode);
    assert.equal(links.size, 1);
    assert.match(checkout.data.checkoutUrl, /^https:\/\/pay\.payos\.vn\/web\//);
    const orderCode = Number(checkout.data.orderCode);
    const sync = `/business/payments/${orderCode}/sync`;
    const webhook = '/business/payments/payos/webhook';
    const link = links.get(orderCode);
    const data = { orderCode, amount: 100_000, paymentLinkId: link.id, code: '00', currency: 'VND',
      description: 'Fixture order', accountNumber: '123456', reference: 'fixture-transfer',
      transactionDateTime: '2026-12-27 10:00:00', desc: 'Success' };
    const webhookBody = { code: '00', success: true, data, signature: await sign(data) };
    const partialData = { ...data, amount: 50_000, reference: 'fixture-partial' };
    const partialWebhook = { ...webhookBody, data: partialData, signature: await sign(partialData) };
    const sample = { ...data, orderCode: 123 };
    assert.equal((await request('POST', webhook, '', { ...webhookBody, data: sample, signature: await sign(sample) })).status, 200);
    assert.equal((await request('POST', sync, outsider)).status, 404);
    assert.equal((await request('POST', sync, owner)).data.status, 'pending');
    assert.equal((await request('POST', webhook, '', { ...webhookBody, data: { ...data, amount: 1 } })).status, 400);
    assert.equal((await request('GET', '/admin/business/payments', outsider)).status, 403);
    assert.equal((await request('POST', '/business/applications', owner, profile)).status, 403);
    assert.equal((await request('POST', accountRolePath, owner, { action: 'approve', plan: 'advanced' })).status, 403);
    assert.equal((await request('POST', webhook, '', partialWebhook)).status, 502);
    Object.assign(link, { status: 'UNDERPAID', amountPaid: 50_000 });
    assert.equal((await request('POST', webhook, '', partialWebhook)).status, 200);
    assert.equal((await request('POST', sync, owner)).data.status, 'review');
    assert.equal((await request('GET', '/business/role', owner)).data.canRegister, false);
    Object.assign(link, { status: 'PAID', amountPaid: 100_000 });
    const events = await Promise.all([request('POST', webhook, '', webhookBody), request('POST', webhook, '', webhookBody)]);
    assert.deepEqual(events.map(event => event.status), [200, 200]);
    assert.equal((await request('POST', sync, owner)).data.status, 'paid');
    assert.equal((await request('GET', '/admin/business/payments', admin)).data.find(payment => payment.orderCode === `${orderCode}`).status, 'paid');
    assert.equal(await prisma.user_notifications.count({ where: { user_id: users[0].id, type: 'business_role' } }), 1);
    assert.equal((await request('POST', '/business/payments', owner)).status, 409);
    assert.equal((await request('POST', '/business/role/cancel', owner)).status, 409);
    assert.equal((await request('GET', '/business/role', owner)).data.canRegister, true);
    assert.equal(await prisma.business_managers.count({ where: { user_id: users[0].id } }), 0);
    const draft = await request('POST', '/business/applications', owner, { ...profile, servicePlan: 'basic' });
    assert.equal(draft.status, 201, JSON.stringify(draft.data)); appId = draft.data.id;
    assert.equal(draft.data.servicePlan, null);
    const deniedSubmit = await request('POST', `/business/applications/${appId}/submit`, owner);
    assert.equal(deniedSubmit.status, 400);
    assert.equal((await request('POST', `/business/applications/${appId}/evidence`, owner, { kind: 'legal', filename: 'fake.png', data: 'data:image/png;base64,SGVsbG8=' })).status, 400);
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/xj8AAAAASUVORK5CYII=';
    for (const kind of ['legal', 'operation', 'representative']) {
      assert.equal((await request('POST', `/business/applications/${appId}/evidence`, owner, { kind, filename: `${kind}.png`, data: png })).status, 201);
    }
    const privateEvidence = await prisma.business_evidence.findFirst({ where: { application_id: BigInt(appId) } });
    assert.equal((await fetch(`${base}/business/applications/${appId}/evidence/${privateEvidence.id}`, { headers: { Authorization: `Bearer ${generateAccessToken(users[1])}` } })).status, 403);
    assert.equal((await request('POST', `/business/applications/${appId}/submit`, owner)).status, 200);
    assert.equal((await prisma.users.findUnique({ where: { id: users[0].id } })).role, 'business');
    assert.equal((await request('PUT', `/business/applications/${appId}`, owner, { ...profile, servicePlan: 'basic' })).status, 409);
    assert.equal((await request('POST', `/business/applications/${appId}/submit`, owner)).status, 200);
    const analysis = await request('POST', `/admin/business/applications/${appId}/analyze`, admin);
    assert.equal(analysis.status, 200, JSON.stringify(analysis.data));
    assert.equal(analysis.data.advisoryOnly, true);
    assert.equal(analysis.data.decisionOwner, 'admin');
    assert.equal(['approve', 'needs_info', 'reject', 'manual_review'].includes(analysis.data.approvalRecommendation), true);
    assert.equal((await prisma.business_applications.findUnique({ where: { id: BigInt(appId) } })).status, 'pending', 'AI analysis cannot change the Admin decision state');
    const missingEvidenceApplication = await prisma.business_applications.create({ data: { applicant_id: users[0].id, kind: 'location_info', status: 'pending', payload: profile } });
    const missingEvidence = await request('POST', `/admin/business/applications/${missingEvidenceApplication.id}/analyze`, admin);
    assert.equal(missingEvidence.status, 200);
    assert.equal(missingEvidence.data.approvalRecommendation, 'manual_review');
    assert.equal(missingEvidence.data.advisoryOnly, true);
    const unchangedMissingEvidence = await prisma.business_applications.findUnique({ where: { id: missingEvidenceApplication.id } });
    assert.equal(unchangedMissingEvidence.ai_status, 'failed');
    assert.equal(unchangedMissingEvidence.status, 'pending');
    assert.equal((await request('GET', '/admin/business/applications', owner)).status, 403);
    assert.equal((await request('POST', `/admin/business/applications/${appId}/decision`, owner, { action: 'approve' })).status, 403);
    const needs = await request('POST', `/admin/business/applications/${appId}/decision`, admin, { action: 'needs_info', reason: 'Cần xác minh thêm' });
    assert.equal(needs.status, 200, JSON.stringify(needs.data));
    assert.equal((await request('POST', `/business/applications/${appId}/submit`, owner)).status, 200);
    await prisma.users.update({ where: { id: users[0].id }, data: { role: 'user' } });
    assert.equal((await request('POST', `/admin/business/applications/${appId}/decision`, admin, { action: 'approve' })).status, 409);
    assert.equal((await prisma.users.findUnique({ where: { id: users[0].id } })).role, 'user');
    await prisma.users.update({ where: { id: users[0].id }, data: { role: 'business' } });
    const approved = await request('POST', `/admin/business/applications/${appId}/decision`, admin, { action: 'approve' });
    assert.equal(approved.status, 200, JSON.stringify(approved.data)); businessId = approved.data.businessId; locationId = approved.data.locationId;
    assert.equal((await request('POST', `/admin/business/applications/${appId}/decision`, admin, { action: 'approve' })).status, 200);
    assert.equal((await prisma.business_managers.count({ where: { business_id: BigInt(businessId), user_id: users[0].id } })), 1);
    assert.equal((await prisma.users.findUnique({ where: { id: users[0].id } })).role, 'business');
    const mine = (await request('GET', '/business/mine', owner)).data;
    const ownerBusiness = mine.businesses.find(b => b.id === businessId);
    assert.deepEqual(mine.activePlan, { id: 'advanced', priceVnd: 100_000 });
    assert.equal(ownerBusiness.isActive, true);
    const adminBusiness = (await request('GET', '/admin/business/businesses', admin)).data.find(b => b.id === businessId);
    assert.deepEqual(adminBusiness.managers[0].rolePlan, mine.activePlan);
    assert.equal((await request('GET', `/admin/business/payments?businessId=${businessId}`, admin)).data[0].orderCode, `${orderCode}`);
    assert.equal((await request('GET', '/admin/business/applications', owner)).status, 403);
    await prisma.business_application_events.createMany({ data: [
      { application_id: BigInt(appId), actor_id: users[2].id, action: 'legacy_empty_reason', reason: null },
      { application_id: BigInt(appId), actor_id: users[2].id, action: 'legacy_plain_reason', reason: 'Ghi chú cũ' },
      { application_id: BigInt(appId), actor_id: users[2].id, action: 'legacy_json_reason', reason: JSON.stringify({ address: 'Tây Ninh · Nguyễn Chí Thanh' }) }
    ] });
    const adminApplications = await request('GET', '/admin/business/applications', admin);
    assert.equal(adminApplications.status, 200);
    const adminApplication = adminApplications.data.find(item => item.id === appId);
    assert.equal(adminApplication.payload.address, 'Hà Nội');
    assert.equal(adminApplication.businessAddress, 'Hà Nội');
    assert.ok(adminApplication.events.some(event => event.action === 'legacy_empty_reason' && event.reason == null));
    assert.ok(adminApplication.events.some(event => event.action === 'legacy_plain_reason' && event.reason === 'Ghi chú cũ'));
    assert.ok(adminApplication.events.some(event => event.action === 'legacy_json_reason' && event.reason.includes('Tây Ninh · Nguyễn Chí Thanh')));
    assert.equal((await request('PATCH', `/business/${businessId}`, outsider, { description: 'Hacked' })).status, 403);
    assert.equal((await request('GET', `/business/${businessId}/dashboard`, outsider)).status, 403);
    assert.equal((await request('PATCH', `/business/${businessId}`, owner, { name: 'Rename without approval' })).status, 409);
    assert.equal((await request('PATCH', `/business/${businessId}`, owner, { description: 'Updated public description', priceMin: 60000, priceMax: 110000 })).status, 200);
    const change = await request('POST', '/business/applications', owner, { ...profile, kind: 'change', businessId, name: 'Renamed after review' });
    assert.equal(change.status, 201, JSON.stringify(change.data));
    const changeId = change.data.id;
    assert.equal((await request('GET', `/business/${businessId}`, owner)).data.name, profile.name, 'public version stays approved until decision');
    for (const kind of ['legal', 'operation', 'representative']) assert.equal((await request('POST', `/business/applications/${changeId}/evidence`, owner, { kind, filename: `${kind}.png`, data: png })).status, 201);
    assert.equal((await request('POST', `/business/applications/${changeId}/submit`, owner)).status, 200);
    assert.equal((await request('POST', `/admin/business/applications/${changeId}/decision`, admin, { action: 'approve' })).status, 200);
    assert.equal((await request('GET', '/business/role', owner)).data.activePlan.id, 'advanced');
    assert.equal((await request('GET', `/business/${businessId}`, owner)).data.name, 'Renamed after review');
    const noVisit = await request('PUT', `/business/${businessId}/reviews/999999999`, outsider, { rating: 5, content: 'Unverified' });
    assert.equal(noVisit.status, 403);
    assert.equal((await request('POST', `/business/${businessId}/checkins`, outsider, { latitude: 21.028511, longitude: 105.804817, accuracyMeters: 99, capturedAt: new Date().toISOString() })).status, 400);
    assert.equal((await request('POST', `/business/${businessId}/checkins`, outsider, { latitude: 21.028511, longitude: 105.804817, accuracyMeters: 15, capturedAt: new Date(Date.now() - 360000).toISOString() })).status, 400);
    const checkin = await request('POST', `/business/${businessId}/checkins`, outsider, { latitude: 21.028511, longitude: 105.804817, accuracyMeters: 15, capturedAt: new Date().toISOString() });
    assert.equal(checkin.status, 201, JSON.stringify(checkin.data));
    const duplicate = await request('POST', `/business/${businessId}/checkins`, outsider, { latitude: 21.028511, longitude: 105.804817, accuracyMeters: 15, capturedAt: new Date().toISOString() });
    assert.equal(duplicate.data.id, checkin.data.id);
    assert.equal((await request('PUT', `/business/${businessId}/reviews/${checkin.data.id}`, outsider, { rating: 5, content: 'Good' })).status, 200);
    const privateTrip = await prisma.itineraries.create({ data: { user_id: users[1].id, name: `Private itinerary ${suffix}`, visibility: 'private', status: 'completed' } });
    privateTripId = privateTrip.id;
    await prisma.itinerary_items.create({ data: { itinerary_id: privateTrip.id, location_id: BigInt(locationId), sort_order: 0 } });
    const reviewed = await request('GET', `/business/${businessId}`, outsider);
    assert.equal(reviewed.data.reviews[0].verifiedVisit, true);
    const dashboard = await request('GET', `/business/${businessId}/dashboard`, owner);
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.data.stats.checkinCount, 1);
    assert.equal(dashboard.data.stats.itineraryCount, 1);
    assert.equal(dashboard.data.stats.completedTripCount, 1);
    assert.equal(JSON.stringify(dashboard.data).includes('itinerary_id'), false);
    assert.equal(JSON.stringify(dashboard.data).includes(`Private itinerary ${suffix}`), false);
    const reviewId = reviewed.data.reviews[0].id;
    assert.equal((await request('PUT', `/business/${businessId}/reviews/${reviewId}/reply`, owner, { content: 'Cảm ơn bạn' })).status, 200);
    assert.equal((await request('POST', `/business/${businessId}/reviews/${reviewId}/report`, owner, { reason: 'Nội dung vi phạm' })).status, 200);
    const report = await prisma.business_review_reports.findFirst({ where: { review_id: BigInt(reviewId) } });
    assert.equal((await request('POST', `/admin/business/reports/${report.id}/decision`, admin, { action: 'hide' })).status, 200);
    assert.equal((await request('GET', `/business/${businessId}`, owner)).data.reviewCount, 0);
    const hiddenDashboard = await request('GET', `/business/${businessId}/dashboard`, owner);
    assert.equal(hiddenDashboard.status, 200, JSON.stringify(hiddenDashboard.data));
    assert.equal(hiddenDashboard.data.stats.reviewCount, 0);
    assert.equal(hiddenDashboard.data.stats.commentCount, 0);
    assert.equal(hiddenDashboard.data.reviews.length, 0);
    assert.equal(hiddenDashboard.data.trend.some(row => row.reviewCount > 0), false);
    await prisma.business_role_requests.update({ where: { user_id: users[0].id }, data: { plan: 'basic' } });
    assert.equal((await request('GET', `/business/${businessId}/report.csv`, owner)).status, 403);
    await prisma.business_role_requests.update({ where: { user_id: users[0].id }, data: { plan: 'advanced' } });
    const csvResponse = await fetch(`${base}/business/${businessId}/report.csv`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(csvResponse.status, 200);
    const csv = await csvResponse.text();
    assert.equal(csv.includes('Good'), false);
    assert.match(csv, /,"1","1","1","0","0",""\r?\n/);
    assert.equal((await request('POST', `/admin/business/businesses/${businessId}/suspend`, admin, { userId: String(users[0].id), reason: 'Kiểm tra vi phạm' })).status, 200);
    assert.equal((await request('GET', '/business/mine', owner)).data.businesses.find(b => b.id === businessId).managementStatus, 'suspended');
    assert.equal((await request('PATCH', `/business/${businessId}`, owner, { description: 'After suspension' })).status, 403);

    assert.equal((await request('POST', outsiderRolePath, admin, { action: 'approve', plan: 'basic' })).data.status, 'approved');
    const expiredCheckout = (await request('POST', '/business/payments', outsider)).data;
    links.get(Number(expiredCheckout.orderCode)).status = 'EXPIRED';
    assert.equal((await request('POST', `/business/payments/${expiredCheckout.orderCode}/sync`, outsider)).data.status, 'expired');
    const upgrade = (await request('POST', '/business/payments', outsider)).data;
    assert.notEqual(upgrade.orderCode, expiredCheckout.orderCode);
    Object.assign(links.get(Number(upgrade.orderCode)), { status: 'PAID', amountPaid: 100_000 });
    assert.equal((await request('POST', `/business/payments/${upgrade.orderCode}/sync`, outsider)).data.status, 'paid');
    assert.equal((await request('GET', '/business/role', outsider)).data.activePlan.id, 'advanced');
  } finally {
    if (privateTripId) await prisma.itineraries.delete({ where: { id: privateTripId } });
    const evidence = users.length ? await prisma.business_evidence.findMany({ where: { application: { applicant_id: users[0].id } }, select: { storage_key: true } }) : [];
    if (businessId) {
      await prisma.business_review_reports.deleteMany({ where: { business_id: BigInt(businessId) } });
      await prisma.reviews.deleteMany({ where: { business_id: BigInt(businessId) } });
      await prisma.visit_history.deleteMany({ where: { business_id: BigInt(businessId) } });
      await prisma.business_applications.deleteMany({ where: { applicant_id: users[0].id } });
      await prisma.business_managers.deleteMany({ where: { business_id: BigInt(businessId) } });
      await prisma.businesses.delete({ where: { id: BigInt(businessId) } });
      if (locationId) await prisma.locations.delete({ where: { id: BigInt(locationId) } });
    } else if (appId) await prisma.business_applications.deleteMany({ where: { id: BigInt(appId) } });
    const directory = fileURLToPath(new URL('../private-evidence/', import.meta.url));
    for (const e of evidence) await fs.unlink(path.join(directory, e.storage_key)).catch(() => {});
    if (users.length) {
      const userIds = users.map(u => u.id);
      await prisma.business_payments.deleteMany({ where: { user_id: { in: userIds } } });
      await prisma.users.deleteMany({ where: { id: { in: userIds } } });
    }
    await new Promise(resolve => server.close(resolve));
    await prisma.$disconnect();
  }
});
