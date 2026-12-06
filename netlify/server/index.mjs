import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { getWebSockets, onShutdown, upgradeWebSocket } from '@netlify/server';
import { BowlingScorecard, FULL_GAME_FRAMES, QUICK_GAME_FRAMES, normalizeFrames } from '../../src/bowlingScorecard.js';
import { createRateLimiter } from '../../server-lib/rateLimit.mjs';
import {
  advanceTurnIfFrameComplete,
  allPlayersFinished,
  applyRollOutcome,
  createFreshPinsMask
} from '../../server-lib/roomLogic.mjs';
import { createSoloTokenIssuer, timingSafeEqualStrings } from '../../server-lib/soloToken.mjs';
import { sanitizeName, scoreCompletedGame } from '../../server-lib/validation.mjs';

export const config = {
  path: ['/ws', '/api/*']
};

const MAX_PLAYERS = 4;
const MIN_PLAYERS = 2;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 5;
const GRACE_PERIOD_MS = 25_000;
const EMPTY_ROOM_TTL_MS = 5 * 60 * 1000;
const STALE_ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const LEADERBOARD_STORE_NAME = 'north-pole-leaderboard';
// One board per match length. Full games keep the original key, so existing scores stay where they are.
const LEADERBOARD_KEYS = { [FULL_GAME_FRAMES]: 'top-scores', [QUICK_GAME_FRAMES]: 'top-scores-quick' };
const LEADERBOARD_LIMIT = 20;
const LEADERBOARD_CACHE_TTL_MS = 10_000;
const BLOBS_RETRY_COOLDOWN_MS = 30_000;
const LEADERBOARD_WRITE_ATTEMPTS = 3;
const MAX_UNSAVED_ENTRIES = 100;
const HMAC_SECRET_KEY = 'solo-token-secret';

// Every client throws at the same top speed; the server never trusts a client-supplied one
const MAX_BALL_SPEED = 18;
const MIN_BALL_SPEED = 4;

// Abuse limits. Rooms live in memory on a small instance, so their number is capped.
const MAX_ACTIVE_ROOMS = 250;
const MAX_WS_MESSAGE_BYTES = 4096;
const MAX_HTTP_BODY_BYTES = 4096;
const MIN_SOLO_GAME_MS = 20_000;
const roomCreateLimiter = createRateLimiter({ limit: 5, windowMs: 60_000 });
const roomLookupLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
const scoreSubmitLimiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });
const soloStartLimiter = createRateLimiter({ limit: 30, windowMs: 10 * 60_000 });

// Ephemeral per-instance active match rooms
const rooms = new Map();
// Map WebSocket -> { roomCode, playerId }
const socketSessions = new Map();
// Client IP of each socket, captured at upgrade time for per-IP limits
const socketIps = new WeakMap();

// Persistent leaderboard with graceful in-memory fallback when Blobs isn't configured locally
function createBoard(frames) {
  return {
    frames,
    key: LEADERBOARD_KEYS[frames],
    memory: [],
    cache: null, // { entries, at }
    // Entries accepted while Blobs was failing, saved with the next successful write
    unsaved: [],
    writeQueue: Promise.resolve()
  };
}
const boards = {
  [FULL_GAME_FRAMES]: createBoard(FULL_GAME_FRAMES),
  [QUICK_GAME_FRAMES]: createBoard(QUICK_GAME_FRAMES)
};
let blobsStore = null;
let blobsUnavailable = false; // no Blobs environment at all (local dev without Netlify)
let blobsRetryAfter = 0; // a transient failure pauses Blobs use until this time

function noteBlobsFailure(err, operation) {
  blobsStore = null;
  if (err && err.name === 'MissingBlobsEnvironmentError') {
    if (!blobsUnavailable) {
      console.warn('Netlify Blobs is not configured; the leaderboard is kept in memory only.');
    }
    blobsUnavailable = true;
    return;
  }
  blobsRetryAfter = Date.now() + BLOBS_RETRY_COOLDOWN_MS;
  console.error(`Leaderboard Blobs ${operation} failed; retrying in ${BLOBS_RETRY_COOLDOWN_MS / 1000}s:`, err);
}

function getLeaderboardStore() {
  if (blobsUnavailable || Date.now() < blobsRetryAfter) return null;
  if (!blobsStore) {
    try {
      blobsStore = getStore({ name: LEADERBOARD_STORE_NAME, consistency: 'strong' });
    } catch (err) {
      noteBlobsFailure(err, 'setup');
      return null;
    }
  }
  return blobsStore;
}

function normalizeRoomCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function generateRoomCode() {
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
}

function sortLeaderboard(entries) {
  return [...entries]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if ((b.strikes || 0) !== (a.strikes || 0)) return (b.strikes || 0) - (a.strikes || 0);
      if ((b.spares || 0) !== (a.spares || 0)) return (b.spares || 0) - (a.spares || 0);
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    })
    .slice(0, LEADERBOARD_LIMIT);
}

function memoryLeaderboardResult(board) {
  return { entries: sortLeaderboard(board.memory), storage: 'memory', frames: board.frames };
}

async function readLeaderboard(frames = FULL_GAME_FRAMES) {
  const board = boards[normalizeFrames(frames)];
  if (board.cache && Date.now() - board.cache.at < LEADERBOARD_CACHE_TTL_MS) {
    return { entries: board.cache.entries, storage: 'blobs', frames: board.frames };
  }

  const store = getLeaderboardStore();
  if (!store) return memoryLeaderboardResult(board);
  try {
    const data = await store.get(board.key, { type: 'json' });
    const entries = Array.isArray(data) ? sortLeaderboard(data) : [];
    board.memory = entries;
    board.cache = { entries, at: Date.now() };
    return { entries, storage: 'blobs', frames: board.frames };
  } catch (err) {
    noteBlobsFailure(err, 'read');
    return memoryLeaderboardResult(board);
  }
}

/**
 * Merges candidates into the stored top scores. The write is conditional on the
 * ETag that was read, so two server instances saving at once never overwrite
 * each other; a lost race re-reads and tries again. Throws when Blobs fails.
 */
async function writeLeaderboardToBlobs(store, key, candidates) {
  for (let attempt = 1; attempt <= LEADERBOARD_WRITE_ATTEMPTS; attempt++) {
    const current = await store.getWithMetadata(key, { type: 'json' });
    const entries = current && Array.isArray(current.data) ? sortLeaderboard(current.data) : [];
    const merged = sortLeaderboard([...entries, ...candidates]);

    // None of the candidates made the top scores: nothing to save
    const mergedIds = new Set(merged.map((e) => e.id));
    if (!candidates.some((c) => mergedIds.has(c.id))) return entries;

    const condition = current && current.etag ? { onlyIfMatch: current.etag } : { onlyIfNew: true };
    const result = await store.setJSON(key, merged, condition);
    if (result.modified) return merged;
  }
  throw new Error(`Leaderboard changed during all ${LEADERBOARD_WRITE_ATTEMPTS} write attempts`);
}

function enqueueLeaderboardWrite(newEntries, frames = FULL_GAME_FRAMES) {
  const board = boards[normalizeFrames(frames)];
  const maxScore = board.frames * 30;
  const task = async () => {
    const valid = newEntries.filter(
      (e) =>
        e &&
        typeof e.playerName === 'string' &&
        e.playerName.length >= 1 &&
        Number.isInteger(e.score) &&
        e.score >= 0 &&
        e.score <= maxScore
    );
    if (valid.length === 0) return readLeaderboard(board.frames);

    const candidates = [...board.unsaved, ...valid];
    const store = getLeaderboardStore();
    if (store) {
      try {
        const entries = await writeLeaderboardToBlobs(store, board.key, candidates);
        board.unsaved = [];
        board.memory = entries;
        board.cache = { entries, at: Date.now() };
        return { entries, storage: 'blobs', frames: board.frames };
      } catch (err) {
        noteBlobsFailure(err, 'write');
      }
    }

    // Blobs is unavailable: keep the scores in memory and save them with the next good write
    board.cache = null;
    if (!blobsUnavailable) board.unsaved = candidates.slice(-MAX_UNSAVED_ENTRIES);
    board.memory = sortLeaderboard([...board.memory, ...valid]);
    return { entries: board.memory, storage: 'memory', frames: board.frames };
  };

  const next = board.writeQueue.then(task, task);
  board.writeQueue = next.catch(() => {});
  return next;
}

// Solo score tokens are signed with NPB_HMAC_SECRET when set. Otherwise a secret is
// generated once and kept in Blobs, so tokens survive this instance scaling to zero
// mid-game; with no Blobs either, the secret only lasts as long as this instance.
let soloTokenIssuerPromise = null;

async function loadSoloTokenSecret() {
  if (process.env.NPB_HMAC_SECRET) return process.env.NPB_HMAC_SECRET;

  const generated = crypto.randomBytes(32).toString('hex');
  const store = getLeaderboardStore();
  if (!store) return generated;
  try {
    const existing = await store.get(HMAC_SECRET_KEY, { type: 'text' });
    if (existing) return existing;
    const result = await store.set(HMAC_SECRET_KEY, generated, { onlyIfNew: true });
    if (result.modified) return generated;
    // Another instance stored its secret first: use that one
    return (await store.get(HMAC_SECRET_KEY, { type: 'text' })) || generated;
  } catch (err) {
    noteBlobsFailure(err, 'secret read');
    return generated;
  }
}

function getSoloTokenIssuer() {
  if (!soloTokenIssuerPromise) {
    soloTokenIssuerPromise = loadSoloTokenSecret().then((secret) =>
      createSoloTokenIssuer({ secret, minDurationMs: MIN_SOLO_GAME_MS })
    );
  }
  return soloTokenIssuerPromise;
}

function sendJSON(socket, payload) {
  if (!socket || socket.readyState !== 1) return;
  try {
    socket.send(JSON.stringify(payload));
  } catch {
    // Ignore closed/broken socket sends
  }
}

function broadcast(room, payload, excludePlayerId = null) {
  const encoded = JSON.stringify(payload);
  for (const player of room.players) {
    if (excludePlayerId && player.id === excludePlayerId) continue;
    if (player.connected && player.socket && player.socket.readyState === 1) {
      try {
        player.socket.send(encoded);
      } catch {
        // Ignore broken sockets; close event will handle cleanup
      }
    }
  }
}

function serializeRoom(room) {
  const activePlayer = room.players[room.activePlayerIndex] || null;
  return {
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    activePlayerIndex: room.activePlayerIndex,
    activePlayerId: activePlayer ? activePlayer.id : null,
    turnState: room.turnState,
    currentRollId: room.currentRollId,
    standingPins: [...room.standingPins],
    smashedBuildings: { ...room.smashedBuildings },
    crude: room.crude !== false,
    frames: room.frames,
    graceDeadline: room.graceDeadline,
    maxPlayers: MAX_PLAYERS,
    minPlayers: MIN_PLAYERS,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      bumpers: p.bumpers,
      connected: p.connected,
      isHost: p.id === room.hostId,
      rematchVote: p.rematchVote,
      scorecard: p.scorecard.serialize()
    }))
  };
}

function clearGraceTimer(room) {
  if (room.graceTimer) {
    clearTimeout(room.graceTimer);
    room.graceTimer = null;
  }
  room.graceDeadline = null;
}

function destroyRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  clearGraceTimer(room);
  rooms.delete(code);
}

// Lazy room cleanup triggered by requests/events (no background setInterval loops!)
function cleanupRooms() {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const anyConnected = room.players.some((p) => p.connected);
    if (!anyConnected) {
      if (room.emptySince === null) room.emptySince = now;
      if (now - room.emptySince > EMPTY_ROOM_TTL_MS) {
        destroyRoom(code);
        continue;
      }
    } else {
      room.emptySince = null;
    }

    if (now - room.lastActivityAt > STALE_ROOM_TTL_MS) {
      destroyRoom(code);
    }
  }
}

function promoteHostIfNeeded(room) {
  const currentHost = room.players.find((p) => p.id === room.hostId);
  if (currentHost && currentHost.connected) return false;
  const nextConnected = room.players.find((p) => p.connected);
  if (nextConnected) {
    room.hostId = nextConnected.id;
    return true;
  }
  return false;
}

function computeRankings(room) {
  return [...room.players]
    .map((p) => {
      const stats = p.scorecard.getStats();
      return {
        id: p.id,
        name: p.name,
        score: p.scorecard.getTotalScore(),
        strikes: stats.strikes,
        spares: stats.spares,
        connected: p.connected
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.strikes !== a.strikes) return b.strikes - a.strikes;
      return b.spares - a.spares;
    });
}

async function finishMatch(room) {
  clearGraceTimer(room);
  room.status = 'finished';
  room.turnState = 'aiming';
  room.lastActivityAt = Date.now();
  for (const p of room.players) {
    p.rematchVote = false;
  }

  const rankings = computeRankings(room);
  const nowIso = new Date().toISOString();
  const entriesToRecord = rankings.map((r) => ({
    id: crypto.randomUUID(),
    playerName: sanitizeName(r.name),
    score: Math.max(0, Math.min(room.frames * 30, Math.round(r.score))),
    mode: 'multiplayer',
    frames: room.frames,
    strikes: Math.max(0, Math.min(room.frames + 2, Math.round(r.strikes))),
    spares: Math.max(0, Math.min(room.frames, Math.round(r.spares))),
    date: nowIso
  }));

  let leaderboardUpdated = false;
  try {
    await enqueueLeaderboardWrite(entriesToRecord, room.frames);
    leaderboardUpdated = true;
  } catch {
    leaderboardUpdated = false;
  }

  broadcast(room, {
    type: 'match_over',
    rankings,
    leaderboardUpdated,
    room: serializeRoom(room)
  });
}

function scheduleGraceTimerIfActiveDisconnected(room) {
  clearGraceTimer(room);
  if (room.status !== 'playing') return;
  const anyConnected = room.players.some((p) => p.connected);
  if (!anyConnected) return;

  const active = room.players[room.activePlayerIndex];
  if (!active || active.connected || active.scorecard.gameOver) return;

  room.graceDeadline = Date.now() + GRACE_PERIOD_MS;
  const expectedPlayerId = active.id;
  const expectedRollId = room.currentRollId;

  room.graceTimer = setTimeout(() => {
    room.graceTimer = null;
    handleTurnForfeit(room, expectedPlayerId, expectedRollId);
  }, GRACE_PERIOD_MS);

  broadcast(room, {
    type: 'turn_grace_started',
    playerId: active.id,
    playerName: active.name,
    graceDeadline: room.graceDeadline,
    graceSeconds: Math.round(GRACE_PERIOD_MS / 1000),
    room: serializeRoom(room)
  });
}

function forfeitCurrentFrameRolls(player) {
  const sc = player.scorecard;
  if (sc.gameOver) return;
  const startFrame = sc.frameIndex;
  // Record 0-pin rolls until this frame completes (or gameOver in the final frame)
  let safety = 0;
  while (!sc.gameOver && safety < 4) {
    sc.recordRoll(0, true);
    safety++;
    if (startFrame < sc.lastFrame && sc.frameIndex !== startFrame) break;
  }
}

async function handleTurnForfeit(room, playerId, expectedRollId) {
  if (!rooms.has(room.code)) return;
  if (room.status !== 'playing') return;
  if (room.currentRollId !== expectedRollId) return;

  const active = room.players[room.activePlayerIndex];
  if (!active || active.id !== playerId || active.connected) return;

  clearGraceTimer(room);
  forfeitCurrentFrameRolls(active);
  active.consecutiveGutters = 0;
  room.standingPins = createFreshPinsMask();
  room.turnState = 'aiming';
  room.currentRollId++;
  room.lastActivityAt = Date.now();

  const switchedTurn = advanceTurnIfFrameComplete(room);
  const finished = allPlayersFinished(room);

  broadcast(room, {
    type: 'turn_forfeited',
    playerId: active.id,
    playerName: active.name,
    switchedTurn,
    room: serializeRoom(room)
  });

  if (finished) {
    await finishMatch(room);
  } else {
    scheduleGraceTimerIfActiveDisconnected(room);
  }
}

function startMatchInRoom(room) {
  clearGraceTimer(room);
  // Drop disconnected ghost players before starting a fresh match
  room.players = room.players.filter((p) => p.connected);
  if (room.players.length < MIN_PLAYERS) return false;

  promoteHostIfNeeded(room);
  for (const p of room.players) {
    p.scorecard.reset();
    p.rematchVote = false;
    p.consecutiveGutters = 0;
  }

  room.status = 'playing';
  room.activePlayerIndex = 0;
  room.turnState = 'aiming';
  room.standingPins = createFreshPinsMask();
  room.smashedBuildings = { left: false, right: false };
  room.currentRollId++;
  room.lastActivityAt = Date.now();
  room.emptySince = null;

  broadcast(room, {
    type: 'match_started',
    room: serializeRoom(room)
  });
  return true;
}

function detachSessionFromSocket(socket) {
  const session = socketSessions.get(socket);
  if (!session) return null;
  socketSessions.delete(socket);
  return session;
}

function handleSocketDisconnect(socket) {
  const session = detachSessionFromSocket(socket);
  if (!session) return;
  const room = rooms.get(session.roomCode);
  if (!room) return;

  const player = room.players.find((p) => p.id === session.playerId);
  if (!player || player.socket !== socket) return;

  player.connected = false;
  player.socket = null;
  player.disconnectedAt = Date.now();
  room.lastActivityAt = Date.now();

  const anyConnected = room.players.some((p) => p.connected);
  if (!anyConnected) {
    room.emptySince = Date.now();
    clearGraceTimer(room);
    return;
  }

  const hostChanged = promoteHostIfNeeded(room);

  broadcast(room, {
    type: 'player_disconnected',
    playerId: player.id,
    playerName: player.name,
    hostChanged,
    room: serializeRoom(room)
  });

  if (room.status === 'playing') {
    const active = room.players[room.activePlayerIndex];
    if (active && active.id === player.id) {
      scheduleGraceTimerIfActiveDisconnected(room);
    }
  }
}

async function handleExplicitLeave(socket) {
  const session = detachSessionFromSocket(socket);
  if (!session) return;
  const room = rooms.get(session.roomCode);
  if (!room) return;

  const idx = room.players.findIndex((p) => p.id === session.playerId);
  if (idx === -1) return;
  const player = room.players[idx];
  player.connected = false;
  player.socket = null;
  room.lastActivityAt = Date.now();

  if (room.status === 'lobby') {
    room.players.splice(idx, 1);
    if (room.players.length === 0) {
      destroyRoom(room.code);
      return;
    }
    promoteHostIfNeeded(room);
    broadcast(room, {
      type: 'player_left',
      playerId: player.id,
      playerName: player.name,
      room: serializeRoom(room)
    });
    return;
  }

  // During an active match or finished screen: mark disconnected and immediately forfeit remaining rolls if active
  const anyConnected = room.players.some((p) => p.connected);
  if (!anyConnected) {
    destroyRoom(room.code);
    return;
  }

  promoteHostIfNeeded(room);

  if (room.status === 'playing') {
    // Finish all remaining rolls for leaving player as 0 so they don't stall future frames
    while (!player.scorecard.gameOver) {
      player.scorecard.recordRoll(0, true);
    }

    const wasActive = room.activePlayerIndex === idx;
    if (wasActive) {
      clearGraceTimer(room);
      room.standingPins = createFreshPinsMask();
      room.turnState = 'aiming';
      room.currentRollId++;
      advanceTurnIfFrameComplete(room);
    }

    broadcast(room, {
      type: 'player_left',
      playerId: player.id,
      playerName: player.name,
      wasActive,
      room: serializeRoom(room)
    });

    if (allPlayersFinished(room)) {
      await finishMatch(room);
    } else if (wasActive) {
      scheduleGraceTimerIfActiveDisconnected(room);
    }
  } else {
    // Finished screen
    room.players.splice(idx, 1);
    if (room.activePlayerIndex >= room.players.length) room.activePlayerIndex = 0;
    broadcast(room, {
      type: 'player_left',
      playerId: player.id,
      playerName: player.name,
      room: serializeRoom(room)
    });
  }
}

async function handleWsMessage(socket, rawData) {
  cleanupRooms();

  let msg;
  try {
    const text = typeof rawData === 'string' ? rawData : String(rawData);
    if (text.length > MAX_WS_MESSAGE_BYTES || Buffer.byteLength(text) > MAX_WS_MESSAGE_BYTES) {
      sendJSON(socket, { type: 'error', code: 'MESSAGE_TOO_LARGE', message: 'Message too large.' });
      return;
    }
    msg = JSON.parse(text);
  } catch {
    sendJSON(socket, { type: 'error', code: 'BAD_JSON', message: 'Invalid message format.' });
    return;
  }

  if (!msg || typeof msg.type !== 'string') {
    sendJSON(socket, { type: 'error', code: 'BAD_MESSAGE', message: 'Missing message type.' });
    return;
  }

  switch (msg.type) {
    case 'create_room': {
      // Leave any existing room attached to this socket
      if (socketSessions.has(socket)) await handleExplicitLeave(socket);

      if (!roomCreateLimiter.allow(socketIps.get(socket) || 'unknown')) {
        sendJSON(socket, {
          type: 'error',
          code: 'RATE_LIMITED',
          message: 'Too many rooms created. Wait a minute and try again.'
        });
        return;
      }
      if (rooms.size >= MAX_ACTIVE_ROOMS) {
        sendJSON(socket, {
          type: 'error',
          code: 'SERVER_FULL',
          message: "Santa's Lanes are full right now. Try again in a few minutes."
        });
        return;
      }

      const code = generateRoomCode();
      const playerId = crypto.randomUUID();
      const reconnectToken = crypto.randomBytes(16).toString('hex');
      const name = sanitizeName(msg.name, 'Player 1');
      const now = Date.now();
      // Match length is the host's choice. Clients from before Quick Bowl send nothing and get a full game.
      const frames = normalizeFrames(msg.frames);

      const player = {
        id: playerId,
        token: reconnectToken,
        name,
        bumpers: Boolean(msg.bumpers),
        connected: true,
        disconnectedAt: null,
        socket,
        scorecard: new BowlingScorecard(frames),
        rematchVote: false,
        consecutiveGutters: 0,
        lastAimAt: 0
      };

      const room = {
        code,
        status: 'lobby',
        hostId: playerId,
        // Host's choice when creating the room: off means no blood, farts or toilet humour for anyone in it
        crude: msg.crude !== false,
        frames,
        players: [player],
        activePlayerIndex: 0,
        turnState: 'aiming',
        standingPins: createFreshPinsMask(),
        smashedBuildings: { left: false, right: false },
        currentRollId: 1,
        graceDeadline: null,
        graceTimer: null,
        createdAt: now,
        lastActivityAt: now,
        emptySince: null
      };

      rooms.set(code, room);
      socketSessions.set(socket, { roomCode: code, playerId });

      sendJSON(socket, {
        type: 'room_joined',
        playerId,
        reconnectToken,
        room: serializeRoom(room)
      });
      return;
    }

    case 'join_room': {
      if (socketSessions.has(socket)) await handleExplicitLeave(socket);

      const code = normalizeRoomCode(msg.roomCode);
      const room = rooms.get(code);
      if (!room) {
        sendJSON(socket, { type: 'error', code: 'ROOM_NOT_FOUND', message: `Room "${code || '?'}" was not found.` });
        return;
      }
      if (room.status !== 'lobby') {
        sendJSON(socket, { type: 'error', code: 'MATCH_IN_PROGRESS', message: 'This match has already started.' });
        return;
      }
      if (room.players.length >= MAX_PLAYERS) {
        sendJSON(socket, { type: 'error', code: 'ROOM_FULL', message: 'Room is full (4/4 players).' });
        return;
      }

      const playerId = crypto.randomUUID();
      const reconnectToken = crypto.randomBytes(16).toString('hex');
      const name = sanitizeName(msg.name, `Player ${room.players.length + 1}`);

      const player = {
        id: playerId,
        token: reconnectToken,
        name,
        bumpers: Boolean(msg.bumpers),
        connected: true,
        disconnectedAt: null,
        socket,
        scorecard: new BowlingScorecard(room.frames),
        rematchVote: false,
        consecutiveGutters: 0,
        lastAimAt: 0
      };

      room.players.push(player);
      room.lastActivityAt = Date.now();
      room.emptySince = null;
      promoteHostIfNeeded(room);
      socketSessions.set(socket, { roomCode: code, playerId });

      const serialized = serializeRoom(room);
      sendJSON(socket, {
        type: 'room_joined',
        playerId,
        reconnectToken,
        room: serialized
      });
      broadcast(room, { type: 'room_state', room: serialized }, playerId);
      return;
    }

    case 'rejoin': {
      const code = normalizeRoomCode(msg.roomCode);
      const room = rooms.get(code);
      if (!room) {
        sendJSON(socket, { type: 'rejoin_failed', code: 'ROOM_NOT_FOUND', message: 'Room no longer exists.' });
        return;
      }

      const player = room.players.find(
        (p) => p.id === msg.playerId && timingSafeEqualStrings(p.token, msg.reconnectToken)
      );
      if (!player) {
        sendJSON(socket, { type: 'rejoin_failed', code: 'INVALID_SESSION', message: 'Could not restore your seat.' });
        return;
      }

      // Close any previous socket cleanly
      if (player.socket && player.socket !== socket) {
        detachSessionFromSocket(player.socket);
        try {
          player.socket.close(1000, 'Reconnected from another socket');
        } catch {
          // Ignore
        }
      }

      player.socket = socket;
      player.connected = true;
      player.disconnectedAt = null;
      room.emptySince = null;
      room.lastActivityAt = Date.now();
      socketSessions.set(socket, { roomCode: code, playerId: player.id });

      // Cancel grace countdown if this player was the active player!
      const active = room.players[room.activePlayerIndex];
      if (room.status === 'playing' && active && active.id === player.id) {
        if (room.graceTimer) clearGraceTimer(room);
        // If they disconnected mid-throw, let them re-aim so the match never stalls
        if (room.turnState === 'throwing') {
          room.turnState = 'aiming';
        }
      }

      const serialized = serializeRoom(room);
      sendJSON(socket, {
        type: 'room_rejoined',
        playerId: player.id,
        reconnectToken: player.token,
        room: serialized
      });
      broadcast(
        room,
        {
          type: 'player_reconnected',
          playerId: player.id,
          playerName: player.name,
          room: serialized
        },
        player.id
      );
      return;
    }

    case 'set_bumpers': {
      const session = socketSessions.get(socket);
      if (!session) return;
      const room = rooms.get(session.roomCode);
      if (!room) return;
      const player = room.players.find((p) => p.id === session.playerId);
      if (!player) return;

      player.bumpers = Boolean(msg.bumpers);
      room.lastActivityAt = Date.now();
      broadcast(room, { type: 'room_state', room: serializeRoom(room) });
      return;
    }

    case 'start_match': {
      const session = socketSessions.get(socket);
      if (!session) return;
      const room = rooms.get(session.roomCode);
      if (!room) return;

      if (room.hostId !== session.playerId) {
        sendJSON(socket, { type: 'error', code: 'NOT_HOST', message: 'Only the host can start the match.' });
        return;
      }
      if (room.status !== 'lobby') {
        sendJSON(socket, { type: 'error', code: 'ALREADY_STARTED', message: 'Match already started.' });
        return;
      }
      const connectedCount = room.players.filter((p) => p.connected).length;
      if (connectedCount < MIN_PLAYERS) {
        sendJSON(socket, {
          type: 'error',
          code: 'NOT_ENOUGH_PLAYERS',
          message: `Need at least ${MIN_PLAYERS} connected players to start.`
        });
        return;
      }

      startMatchInRoom(room);
      return;
    }

    case 'aim_update': {
      const session = socketSessions.get(socket);
      if (!session) return;
      const room = rooms.get(session.roomCode);
      if (!room || room.status !== 'playing' || room.turnState !== 'aiming') return;

      const active = room.players[room.activePlayerIndex];
      if (!active || active.id !== session.playerId) return;

      const now = Date.now();
      // Server-side safety throttle (~30 Hz max)
      if (now - active.lastAimAt < 30) return;
      active.lastAimAt = now;
      room.lastActivityAt = now;

      const laneX = Number.isFinite(msg.laneX) ? Math.max(-1.1, Math.min(1.1, msg.laneX)) : 0;
      const aimAngle = Number.isFinite(msg.aimAngle) ? Math.max(-0.5, Math.min(0.5, msg.aimAngle)) : 0;
      const powerNormalized = Number.isFinite(msg.powerNormalized)
        ? Math.max(0, Math.min(1, msg.powerNormalized))
        : 0.5;
      const spin = Number.isFinite(msg.spin) ? Math.max(-1, Math.min(1, msg.spin)) : 0;
      const phase = msg.phase === 'power' ? 'power' : 'aim';

      broadcast(
        room,
        {
          type: 'aim_update',
          playerId: active.id,
          laneX,
          aimAngle,
          powerNormalized,
          spin,
          phase
        },
        active.id
      );
      return;
    }

    case 'throw': {
      const session = socketSessions.get(socket);
      if (!session) return;
      const room = rooms.get(session.roomCode);
      if (!room || room.status !== 'playing' || room.turnState !== 'aiming') return;

      const active = room.players[room.activePlayerIndex];
      if (!active || active.id !== session.playerId) return;

      clearGraceTimer(room);
      room.turnState = 'throwing';
      room.lastActivityAt = Date.now();

      const laneX = Number.isFinite(msg.laneX) ? Math.max(-1.1, Math.min(1.1, msg.laneX)) : 0;
      const aimAngle = Number.isFinite(msg.aimAngle) ? Math.max(-0.5, Math.min(0.5, msg.aimAngle)) : 0;
      const powerNormalized = Number.isFinite(msg.powerNormalized)
        ? Math.max(0, Math.min(1, msg.powerNormalized))
        : 0.5;
      const maxBallSpeed = MAX_BALL_SPEED;
      const speed = Number.isFinite(msg.speed)
        ? Math.max(MIN_BALL_SPEED, Math.min(MAX_BALL_SPEED, msg.speed))
        : 5.5 + (MAX_BALL_SPEED - 5.5) * powerNormalized;
      const spin = Number.isFinite(msg.spin) ? Math.max(-1, Math.min(1, msg.spin)) : 0;

      broadcast(
        room,
        {
          type: 'throw',
          playerId: active.id,
          rollId: room.currentRollId,
          laneX,
          aimAngle,
          powerNormalized,
          speed,
          spin,
          maxBallSpeed,
          bumpers: active.bumpers
        },
        active.id
      );
      return;
    }

    case 'roll_outcome': {
      const session = socketSessions.get(socket);
      if (!session) return;
      const room = rooms.get(session.roomCode);

      const outcome = applyRollOutcome(room, session.playerId, msg);
      if (!outcome) return;

      room.lastActivityAt = Date.now();
      clearGraceTimer(room);

      broadcast(room, {
        type: 'roll_result',
        ...outcome.payload,
        room: serializeRoom(room)
      });

      if (outcome.finished) {
        await finishMatch(room);
      } else {
        scheduleGraceTimerIfActiveDisconnected(room);
      }
      return;
    }

    case 'rematch_vote': {
      const session = socketSessions.get(socket);
      if (!session) return;
      const room = rooms.get(session.roomCode);
      if (!room || room.status !== 'finished') return;

      const player = room.players.find((p) => p.id === session.playerId);
      if (!player) return;

      player.rematchVote = true;
      room.lastActivityAt = Date.now();

      const connectedPlayers = room.players.filter((p) => p.connected);
      const allVoted =
        connectedPlayers.length >= MIN_PLAYERS &&
        connectedPlayers.every((p) => p.rematchVote);

      if (allVoted) {
        startMatchInRoom(room);
      } else {
        broadcast(room, { type: 'room_state', room: serializeRoom(room) });
      }
      return;
    }

    case 'leave_room': {
      await handleExplicitLeave(socket);
      sendJSON(socket, { type: 'left_room' });
      return;
    }

    case 'ping': {
      sendJSON(socket, { type: 'pong', ts: Date.now() });
      return;
    }

    default: {
      sendJSON(socket, { type: 'error', code: 'UNKNOWN_TYPE', message: `Unknown message type: ${msg.type}` });
    }
  }
}

// Graceful shutdown: close all active sockets with 1012 so clients reconnect immediately
onShutdown(async ({ drained }) => {
  for (const room of rooms.values()) {
    clearGraceTimer(room);
  }
  for (const socket of getWebSockets()) {
    try {
      socket.close(1012, 'Server restarting');
    } catch {
      // Ignore already-closed sockets
    }
  }
  await drained;
});

function jsonResponse(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store'
    }
  });
}

function getClientIp(req, context) {
  return (context && context.ip) || req.headers.get('x-nf-client-connection-ip') || 'unknown';
}

function hostOf(value) {
  if (!value) return null;
  try {
    return new URL(value.includes('://') ? value : `https://${value}`).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * A browser only gets a WebSocket when the page that opened it is this site:
 * its Origin must name the host the request was sent to, one of this deploy's
 * own URLs, or an entry in ALLOWED_ORIGINS (comma-separated).
 */
function isAllowedWebSocketOrigin(req, url) {
  const originHost = hostOf(req.headers.get('origin'));
  if (!originHost) return false;

  const allowed = [
    url.host,
    req.headers.get('host'),
    req.headers.get('x-forwarded-host'),
    process.env.URL,
    process.env.DEPLOY_PRIME_URL,
    process.env.DEPLOY_URL,
    ...(process.env.ALLOWED_ORIGINS || '').split(',')
  ];
  return allowed.some((candidate) => hostOf(candidate && candidate.trim()) === originHost);
}

/** Reads a small JSON object body, or returns null if it is too large or not a JSON object. */
async function readJsonObjectBody(req) {
  const declaredLength = Number(req.headers.get('content-length') || 0);
  if (declaredLength > MAX_HTTP_BODY_BYTES) return null;
  try {
    const text = await req.text();
    if (Buffer.byteLength(text) > MAX_HTTP_BODY_BYTES) return null;
    const body = JSON.parse(text);
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

const SOLO_TOKEN_REJECTIONS = {
  missing: [401, 'A solo game session is required to save a score. Finish a new game and try again.'],
  malformed: [401, 'Invalid solo game session.'],
  bad_signature: [401, 'Invalid solo game session.'],
  expired: [401, 'This solo game session has expired. Play a new game to save a score.'],
  used: [403, 'This game has already been saved to the leaderboard.'],
  too_soon: [403, 'That game finished too quickly to be saved.']
};

async function handleSoloScoreSubmission(req, context) {
  if (!scoreSubmitLimiter.allow(getClientIp(req, context))) {
    return jsonResponse({ error: 'Too many score submissions. Try again in a few minutes.' }, 429);
  }

  const body = await readJsonObjectBody(req);
  if (!body) {
    return jsonResponse({ error: 'Request body must be a small JSON object.' }, 400);
  }

  // Multiplayer scores are only ever recorded by the server when a match finishes
  if (body.mode !== undefined && body.mode !== 'solo') {
    return jsonResponse({ error: 'Only solo scores can be submitted.' }, 400);
  }

  const rawName = typeof body.playerName === 'string' ? body.playerName.trim() : '';
  const playerName = sanitizeName(rawName, '');
  if (!playerName) {
    return jsonResponse({ error: 'Player name must be 1 to 16 characters.' }, 400);
  }

  const issuer = await getSoloTokenIssuer();
  const session = issuer.verify(body.sessionToken);
  if (!session.ok) {
    const [status, error] = SOLO_TOKEN_REJECTIONS[session.reason] || [401, 'Invalid solo game session.'];
    return jsonResponse({ error }, status);
  }

  // The score is never taken from the client: it is recomputed from the rolls
  if (body.frames !== undefined && body.frames !== FULL_GAME_FRAMES && body.frames !== QUICK_GAME_FRAMES) {
    return jsonResponse({ error: 'Match type must be 5 or 10 frames.' }, 400);
  }
  const frames = normalizeFrames(body.frames);
  const totals = scoreCompletedGame(body.rolls, frames);
  if (!totals) {
    return jsonResponse({ error: `Rolls must describe one complete ${frames}-frame game.` }, 400);
  }

  issuer.consume(session);

  const entry = {
    id: crypto.randomUUID(),
    playerName,
    score: totals.score,
    mode: 'solo',
    frames,
    strikes: totals.strikes,
    spares: totals.spares,
    date: new Date().toISOString()
  };

  const result = await enqueueLeaderboardWrite([entry], frames);
  const rank = result.entries.findIndex((e) => e.id === entry.id) + 1;
  return jsonResponse({ entry, rank: rank || null, ...result }, 201);
}

export default async (req, context) => {
  cleanupRooms();
  const url = new URL(req.url);
  const { pathname } = url;

  // WebSocket endpoint
  if (pathname === '/ws') {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Connect with a WebSocket client on /ws', { status: 426 });
    }

    if (!isAllowedWebSocketOrigin(req, url)) {
      return new Response('Forbidden origin', { status: 403 });
    }

    const { socket, response } = upgradeWebSocket(req, { idleTimeout: 30 });
    socketIps.set(socket, getClientIp(req, context));

    socket.onmessage = (event) => {
      void handleWsMessage(socket, event.data).catch((err) => {
        console.error('WebSocket message error:', err);
        sendJSON(socket, { type: 'error', code: 'SERVER_ERROR', message: 'Internal server error.' });
      });
    };

    socket.onclose = () => {
      handleSocketDisconnect(socket);
    };

    socket.onerror = () => {
      handleSocketDisconnect(socket);
    };

    return response;
  }

  // REST API endpoints
  if (pathname === '/api/health' && req.method === 'GET') {
    return jsonResponse({ ok: true, activeRooms: rooms.size });
  }

  if (pathname === '/api/solo/start') {
    if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);
    if (!soloStartLimiter.allow(getClientIp(req, context))) {
      return jsonResponse({ error: 'Too many games started. Try again in a few minutes.' }, 429);
    }
    const issuer = await getSoloTokenIssuer();
    return jsonResponse({ sessionToken: issuer.issue(), minDurationMs: issuer.minDurationMs }, 201);
  }

  if (pathname === '/api/leaderboard') {
    if (req.method === 'GET') {
      const data = await readLeaderboard(url.searchParams.get('frames'));
      return jsonResponse(data);
    }

    if (req.method === 'POST') {
      return handleSoloScoreSubmission(req, context);
    }

    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const roomMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]+)$/);
  if (roomMatch && req.method === 'GET') {
    if (!roomLookupLimiter.allow(getClientIp(req, context))) {
      return jsonResponse({ exists: false, error: 'Too many room lookups. Wait a moment and try again.' }, 429);
    }
    const code = normalizeRoomCode(roomMatch[1]);
    const room = rooms.get(code);
    if (!room) {
      return jsonResponse({ exists: false, code, error: 'Room not found.' }, 404);
    }
    const connectedCount = room.players.filter((p) => p.connected).length;
    return jsonResponse({
      exists: true,
      code: room.code,
      status: room.status,
      playerCount: room.players.length,
      connectedCount,
      crude: room.crude !== false,
      frames: room.frames,
      maxPlayers: MAX_PLAYERS,
      canJoin: room.status === 'lobby' && room.players.length < MAX_PLAYERS
    });
  }

  return jsonResponse({ error: 'Not found.' }, 404);
};
