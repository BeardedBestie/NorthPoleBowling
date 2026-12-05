// Drives the server's HTTP handler directly. Outside Netlify there is no Blobs
// environment, so the leaderboard runs on its in-memory fallback.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import handler from '../netlify/server/index.mjs';

let ipCounter = 0;
/** Each call gets its own client IP unless one is given, so rate limits don't leak between tests. */
function request(path, { method = 'GET', body, headers = {}, ip } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers['content-type'] = 'application/json';
  }
  return handler(new Request(`http://localhost${path}`, init), { ip: ip || `10.0.0.${++ipCounter}` });
}

const PERFECT_GAME = Array(12).fill(10);

test('POST /api/leaderboard without a solo session token is rejected', async () => {
  const res = await request('/api/leaderboard', {
    method: 'POST',
    body: { playerName: 'Cheater', score: 300, strikes: 12, spares: 0 }
  });
  assert.equal(res.status, 401);
});

test('POST /api/leaderboard refuses mode "multiplayer"', async () => {
  const res = await request('/api/leaderboard', {
    method: 'POST',
    body: { playerName: 'Cheater', mode: 'multiplayer', score: 300, rolls: PERFECT_GAME }
  });
  assert.equal(res.status, 400);
});

test('POST /api/leaderboard rejects a forged token and a game finished too quickly', async () => {
  const forged = await request('/api/leaderboard', {
    method: 'POST',
    body: { playerName: 'Cheater', sessionToken: `${Date.now() - 60_000}.abc.def`, rolls: PERFECT_GAME }
  });
  assert.equal(forged.status, 401);

  const start = await request('/api/solo/start', { method: 'POST' });
  assert.equal(start.status, 201);
  const { sessionToken } = await start.json();
  const tooSoon = await request('/api/leaderboard', {
    method: 'POST',
    body: { playerName: 'Speedy', sessionToken, rolls: PERFECT_GAME }
  });
  assert.equal(tooSoon.status, 403);
});

test('POST /api/leaderboard rejects malformed and oversized bodies', async () => {
  const notJson = await request('/api/leaderboard', { method: 'POST', body: '{nope' });
  assert.equal(notJson.status, 400);

  const huge = await request('/api/leaderboard', {
    method: 'POST',
    body: { playerName: 'x', padding: 'a'.repeat(10_000) }
  });
  assert.equal(huge.status, 400);
});

test('POST /api/leaderboard is rate limited per IP', async () => {
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    const res = await request('/api/leaderboard', { method: 'POST', body: { playerName: 'x' }, ip: '203.0.113.9' });
    statuses.push(res.status);
  }
  assert.deepEqual(statuses.slice(0, 5), [401, 401, 401, 401, 401]);
  assert.equal(statuses[5], 429);
});

test('GET /api/leaderboard returns the stored entries and none of the rejected ones', async () => {
  const res = await request('/api/leaderboard');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data.entries, []);
});

test('GET /api/rooms/:code reports unknown rooms and is rate limited per IP', async () => {
  const first = await request('/api/rooms/ABCDE', { ip: '203.0.113.20' });
  assert.equal(first.status, 404);

  let last;
  for (let i = 0; i < 30; i++) last = await request('/api/rooms/ABCDE', { ip: '203.0.113.20' });
  assert.equal(last.status, 429);
});

test('/ws refuses a WebSocket upgrade from another origin', async () => {
  const crossOrigin = await request('/ws', {
    headers: { upgrade: 'websocket', origin: 'https://evil.example' }
  });
  assert.equal(crossOrigin.status, 403);

  const noOrigin = await request('/ws', { headers: { upgrade: 'websocket' } });
  assert.equal(noOrigin.status, 403);
});
