import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import prisma from '../src/config/db.js';
import communityRoutes from '../src/routes/community.js';
import { errorHandler } from '../src/middleware/errorMiddleware.js';
import { generateAccessToken } from '../src/services/jwtService.js';

test('Forum statuses, plan links and likes coexist with the legacy trip feed', async () => {
  const suffix = randomUUID();
  const users = [];
  let server;
  try {
    for (const name of ['Owner', 'Reader']) {
      users.push(await prisma.users.create({
        data: { email: `${name}-${suffix}@example.test`, full_name: name, notify_by_email: false },
      }));
    }
    const [owner, reader] = users;
    const trip = await prisma.itineraries.create({
      data: {
        user_id: owner.id, name: 'Kế hoạch Hội An', destination: 'Hội An', status: 'draft', visibility: 'private',
        description: 'PRIVATE DESCRIPTION', start_time: new Date('2090-01-01T02:00:00Z'),
        itinerary_items: { create: { custom_name: 'Phố cổ', sort_order: 1, note: 'PRIVATE NOTE' } },
      },
    });
    const legacy = await prisma.trip_posts.create({
      data: { user_id: owner.id, title: 'Bài cũ', destination: 'Hội An', content: '', traveled_on: new Date('2026-01-01') },
    });

    const app = express();
    app.use(express.json());
    app.use('/community', communityRoutes);
    app.use(errorHandler);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/community`;
    const request = (path, { user, method = 'GET', body } = {}) => fetch(base + path, {
      method,
      headers: {
        ...(user ? { Authorization: `Bearer ${generateAccessToken(user)}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const create = (user, body) => request('', { method: 'POST', user, body: { kind: 'status', ...body } });
    assert.equal((await create(null, { content: 'Xin chào' })).status, 401);
    assert.equal((await create(owner, { content: '  ' })).status, 400);
    assert.equal((await create(reader, { itineraryId: String(trip.id) })).status, 403);

    const response = await create(owner, { itineraryId: String(trip.id) });
    assert.equal(response.status, 201);
    const post = await response.json();
    const link = `/community?post=${post.id}`;
    assert.equal(post.traveledOn, null);
    assert.equal(post.plan.name, trip.name);
    assert.equal(post.plan.items[0].name, 'Phố cổ');
    assert.doesNotMatch(JSON.stringify(post), /PRIVATE/);
    assert.equal((await prisma.itineraries.findUnique({ where: { id: trip.id } })).visibility, 'private');
    const published = await (await request(`/${post.id}`)).json();
    assert.equal(published.plan.name, trip.name);
    assert.equal(published.liked, false);

    const textResponse = await create(reader, { content: `Ai đi cùng? ${link}` });
    assert.equal(textResponse.status, 201);
    const status = await textResponse.json();
    assert.equal(status.plan, null);
    assert.equal(status.content, `Ai đi cùng? ${link}`);
    const feed = async query => (await (await request(query)).json()).posts.map(item => item.id);
    assert.ok((await feed('?kind=all')).includes(post.id));
    assert.ok((await feed('?kind=status')).includes(status.id));
    const plans = await feed('?kind=plans');
    const discussions = await feed('?kind=discussion');
    assert.ok(plans.includes(post.id));
    assert.ok(plans.includes(String(legacy.id)));
    assert.ok(!plans.includes(status.id));
    assert.ok(discussions.includes(status.id));
    assert.ok(!discussions.includes(post.id));
    assert.ok((await feed('')).includes(String(legacy.id)));
    assert.ok(!(await feed('')).includes(status.id));

    assert.equal((await request(`/${post.id}/like`, { method: 'PUT' })).status, 401);
    const likes = await Promise.all([1, 2].map(async () => (await request(`/${post.id}/like`, { method: 'PUT', user: reader })).json()));
    assert.deepEqual(likes, [{ liked: true, likeCount: 1 }, { liked: true, likeCount: 1 }]);
    assert.equal((await (await request(`/${post.id}`, { user: owner })).json()).liked, false);
    assert.equal((await (await request(`/${post.id}`, { user: reader })).json()).liked, true);
    assert.deepEqual(await (await request(`/${post.id}/like`, { method: 'DELETE', user: reader })).json(), { liked: false, likeCount: 0 });
    const comment = await request(`/${post.id}/comments`, { method: 'POST', user: reader, body: { content: 'Đi ngày nào?' } });
    assert.equal(comment.status, 201);
    assert.equal((await comment.json()).commentCount, 1);

    const edit = (user, body) => request(`/${post.id}`, { method: 'PUT', user, body });
    assert.equal((await edit(reader, { content: 'Sửa' })).status, 403);
    assert.equal((await (await edit(owner, { content: 'Cập nhật' })).json()).plan.name, trip.name);
    assert.equal((await (await edit(owner, { content: 'Gỡ kế hoạch', itineraryId: null })).json()).plan, null);
    assert.ok((await feed('?kind=discussion')).includes(post.id));
    assert.ok(!(await feed('?kind=plans')).includes(post.id));
    assert.equal((await request(`/${post.id}`, { method: 'DELETE', user: owner })).status, 204);
    assert.equal((await request(`/${post.id}`)).status, 404);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await prisma.users.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
    await prisma.$disconnect();
  }
});
