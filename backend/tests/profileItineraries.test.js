import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import prisma from '../src/config/db.js';
import routes from '../src/routes/itineraries.js';
import authRoutes from '../src/routes/auth.js';
import friendRoutes from '../src/routes/friends.js';
import { errorHandler } from '../src/middleware/errorMiddleware.js';
import { generateAccessToken } from '../src/services/jwtService.js';

test('Owners see all their plans and profile visitors only see permitted manual plans', async () => {
  const users = [];
  let server;
  try {
    for (const full_name of ['Owner', 'Friend', 'Stranger']) {
      users.push(await prisma.users.create({
        data: { email: `profile-${randomUUID()}@example.test`, full_name, notify_by_email: false },
      }));
    }
    const [owner, friend, stranger] = users;
    const app = express();
    app.use(express.json());
    app.use('/itineraries', routes);
    app.use('/auth', authRoutes);
    app.use('/friends', friendRoutes);
    app.use(errorHandler);
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/itineraries`;
    const presence = (path, viewer, method = 'GET') => fetch(new URL(`/auth/presence${path}`, base), {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(viewer ? { Authorization: `Bearer ${generateAccessToken(viewer)}` } : {})
      },
      body: method === 'POST' ? '{}' : undefined
    });
    const ownerPresence = `/${owner.id}`;
    assert.equal((await presence(ownerPresence)).status, 401);
    assert.equal((await presence('', null, 'POST')).status, 401);
    assert.deepEqual(await (await presence(ownerPresence, friend)).json(), { online: false });
    assert.equal((await presence('', owner, 'POST')).status, 204);
    const activeAccount = await presence(ownerPresence, friend);
    assert.equal(activeAccount.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await activeAccount.json(), { online: true });
    assert.deepEqual(await (await presence(`/${friend.id}`, owner)).json(), { online: false });
    await prisma.users.update({ where: { id: owner.id }, data: { last_seen_at: new Date(Date.now() - 91_000) } });
    assert.deepEqual(await (await presence(ownerPresence, friend)).json(), { online: false });
    const request = (path, viewer, method = 'GET', body) => fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(viewer ? { Authorization: `Bearer ${generateAccessToken(viewer)}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const friends = (path, viewer, method = 'GET', body) => fetch(new URL(`/friends${path}`, base), {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(viewer ? { Authorization: `Bearer ${generateAccessToken(viewer)}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const planInput = {
      name: 'Hội An', destination: 'Hội An', description: 'PRIVATE-DESCRIPTION',
      items: [{ customName: 'Chùa Cầu', day: 1, note: 'PRIVATE-NOTE' }],
      packingItems: [{ name: 'PRIVATE-PACKING' }],
    };
    const savePlan = async (path, data) => {
      const response = await request(path, owner, 'POST', data);
      assert.equal(response.status, 201);
      return response.json();
    };
    const privatePlan = await savePlan('/manual', planInput);
    const friendsPlan = await savePlan('/manual', { ...planInput, profileVisibility: 'friend' });
    const publicPlan = await savePlan('/manual', { ...planInput, profileVisibility: 'public' });
    const legacyPlan = await savePlan('/', planInput);
    const aiPlan = await savePlan('/', { ...planInput, costEstimates: { isEstimated: true }, profileVisibility: 'public' });
    assert.equal(privatePlan.profileVisibility, 'private');
    assert.equal(legacyPlan.profileVisibility, null);
    assert.equal(aiPlan.profileVisibility, null);
    assert.equal(publicPlan.visibility, 'private');
    assert.equal((await request('/manual', owner, 'POST', { ...planInput, profileVisibility: 'shared' })).status, 400);

    const profilePath = `/profile/${owner.id}`;
    const listed = async viewer => (await (await request(profilePath, viewer)).json()).plans.map(plan => plan.id);
    assert.deepEqual(await listed(owner), [aiPlan.id, legacyPlan.id, publicPlan.id, friendsPlan.id, privatePlan.id]);
    assert.equal((await (await request(profilePath, owner)).json()).plans.find(item => item.id === publicPlan.id).stopCount, 1);
    assert.deepEqual(await listed(null), [publicPlan.id]);
    assert.deepEqual(await listed(stranger), [publicPlan.id]);
    const profile = async (url, viewer) => (await (await request(url, viewer)).json());
    const ownerFriendPath = `/profile/${friend.id}`;
    assert.equal((await profile(profilePath, friend)).requestStatus, null);
    assert.deepEqual((await profile(profilePath, null)).achievementCodes, []);
    await prisma.user_achievements.create({ data: { user_id: owner.id, code: 'first-plan', xp: 20 } });
    const publicProfile = await profile(profilePath, null);
    assert.deepEqual(publicProfile.achievementCodes, ['first-plan']);
    assert.doesNotMatch(JSON.stringify(publicProfile), /unlockedAt|totalXp|progress|private/i);
    assert.deepEqual((await profile(ownerFriendPath, owner)).achievementCodes, []);
    assert.equal((await friends(`/request/${owner.id}`, null, 'DELETE')).status, 401);

    const send = () => friends('/request', friend, 'POST', { userId: String(owner.id) });
    const sent = await send();
    assert.equal(sent.status, 200);
    assert.equal((await sent.json()).requestStatus, 'sent');
    assert.equal((await profile(profilePath, friend)).requestStatus, 'sent');
    assert.equal((await profile(ownerFriendPath, owner)).requestStatus, 'received');
    assert.equal((await profile(profilePath, stranger)).requestStatus, null);
    assert.equal((await profile(profilePath, owner)).requestStatus, null);
    const cancel = (viewer, target) => friends(`/request/${target.id}`, viewer, 'DELETE').then(response => response.json());
    assert.equal((await cancel(owner, friend)).requestStatus, 'received');
    assert.equal((await cancel(stranger, owner)).requestStatus, null);
    assert.equal((await profile(profilePath, friend)).requestStatus, 'sent');
    assert.deepEqual(await listed(friend), [publicPlan.id]);
    assert.equal((await request(`${profilePath}/${friendsPlan.id}`, friend)).status, 404);
    assert.equal((await cancel(friend, owner)).requestStatus, null);
    assert.equal((await cancel(friend, owner)).requestStatus, null);
    assert.equal((await profile(ownerFriendPath, owner)).requestStatus, null);
    assert.deepEqual((await (await friends('/notifications', owner)).json()).friendRequests, []);
    assert.equal((await friends(`/accept/${friend.id}`, owner, 'POST')).status, 404);
    assert.equal((await send()).status, 200);
    assert.equal((await friends(`/accept/${friend.id}`, owner, 'POST')).status, 200);
    assert.equal((await profile(profilePath, friend)).requestStatus, 'accepted');
    assert.equal((await cancel(friend, owner)).requestStatus, 'accepted');
    assert.deepEqual(await listed(friend), [publicPlan.id, friendsPlan.id]);
    assert.equal((await request(`${profilePath}/${friendsPlan.id}`, friend)).status, 200);
    assert.equal((await request(`${profilePath}/${privatePlan.id}`, friend)).status, 404);
    assert.equal((await request(`${profilePath}/${legacyPlan.id}`, owner)).status, 200);
    assert.equal((await request(`${profilePath}/${aiPlan.id}`, owner)).status, 200);
    assert.equal((await request(`${profilePath}/${legacyPlan.id}`, friend)).status, 404);
    assert.equal((await request(`${profilePath}/${aiPlan.id}`)).status, 404);
    assert.equal((await request(`/profile/${stranger.id}/${publicPlan.id}`)).status, 404);
    assert.equal((await request(`/${publicPlan.id}`, stranger)).status, 404);

    const preview = await request(`${profilePath}/${publicPlan.id}`);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get('cache-control'), 'private, no-store');
    const dto = await preview.json();
    assert.equal(dto.items[0].name, 'Chùa Cầu');
    for (const key of ['description', 'expenses', 'packingItems', 'shareToken', 'collaborators', 'owner']) assert.ok(!(key in dto));
    assert.doesNotMatch(JSON.stringify(dto), /PRIVATE-|@example\.test/);

    const updatePath = `/${publicPlan.id}/profile-visibility`;
    const payload = { profileVisibility: 'private' };
    assert.equal((await request(updatePath, null, 'PATCH', payload)).status, 401);
    assert.equal((await request(updatePath, friend, 'PATCH', payload)).status, 404);
    assert.equal((await request(`/${legacyPlan.id}/profile-visibility`, owner, 'PATCH', payload)).status, 404);
    assert.equal((await request(`/${aiPlan.id}/profile-visibility`, owner, 'PATCH', payload)).status, 404);
    assert.equal((await request(updatePath, owner, 'PATCH', payload)).status, 200);
    assert.deepEqual(await listed(null), []);
    assert.equal((await request(`${profilePath}/${publicPlan.id}`)).status, 404);
    assert.equal((await friends(`/${owner.id}`, friend, 'DELETE')).status, 200);
    assert.deepEqual(await listed(friend), []);
    assert.equal((await request(`${profilePath}/${friendsPlan.id}`, friend)).status, 404);

    const promoted = await prisma.users.update({ where: { id: owner.id }, data: { role: 'admin' } });
    assert.deepEqual(await listed(promoted), [aiPlan.id, legacyPlan.id, publicPlan.id, friendsPlan.id, privatePlan.id]);
    assert.equal((await request(`${profilePath}/${legacyPlan.id}`, promoted)).status, 200);
    assert.equal((await request(updatePath, promoted, 'PATCH', { profileVisibility: 'public' })).status, 200);
    assert.equal((await request('/', promoted)).status, 403);
    assert.deepEqual(await listed(null), [publicPlan.id]);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await prisma.users.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
    await prisma.$disconnect();
  }
});
