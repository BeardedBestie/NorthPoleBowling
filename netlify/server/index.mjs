import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { getWebSockets, onShutdown, upgradeWebSocket } from '@netlify/server';
import { BowlingScorecard } from '../../src/bowlingScorecard.js';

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
const LEADERBOARD_KEY = 'top-scores';
const LEADERBOARD_LIMIT = 20;

// Ephemeral per-instance active match rooms
const rooms = new Map();
// Map WebSocket -> { roomCode, playerId }
const socketSessions = new Map();

// Persistent leaderboard with graceful in-memory fallback when Blobs isn't configured locally
let memoryLeaderboard = [];
let blobsStore = null;
let blobsDisabled = false;
let leaderboardWriteQueue = Promise.resolve();

function getLeaderboardStore() {
  if (blobsDisabled) return null;
  if (!blobsStore) {
    try {
      blobsStore = getStore({ name: LEADERBOARD_STORE_NAME, consistency: 'strong' });
    } catch {
      blobsDisabled = true;
      return null;
    }
  }
  return blobsStore;
}

function sanitizeName(raw, fallback = 'Bowler') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned.length > 0 ? cleaned : fallback;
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

function createFreshPinsMask() {
  return [true, true, true, true, true, true, true, true, true, true];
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

async function readLeaderboard() {
  const store = getLeaderboardStore();
  if (store) {
    try {
      const data = await store.get(LEADERBOARD_KEY, { type: 'json' });
      const entries = Array.isArray(data) ? sortLeaderboard(data) : [];
      memoryLeaderboard = entries;
      return { entries, storage: 'blobs' };
    } catch {
      blobsDisabled = true;
      blobsStore = null;
    }
  }
  return { entries: sortLeaderboard(memoryLeaderboard), storage: 'memory' };
}

function enqueueLeaderboardWrite(newEntries) {
  const task = async () => {
    const valid = newEntries.filter(
      (e) =>
        e &&
        typeof e.playerName === 'string' &&
        e.playerName.length >= 1 &&
        Number.isInteger(e.score) &&
        e.score >= 0 &&
        e.score <= 300
    );
    if (valid.length === 0) return readLeaderboard();

    const { entries } = await readLeaderboard();
    const merged = sortLeaderboard([...entries, ...valid]);
    memoryLeaderboard = merged;

    const store = getLeaderboardStore();
    if (store) {
      try {
        await store.setJSON(LEADERBOARD_KEY, merged);
        return { entries: merged, storage: 'blobs' };
      } catch {
        blobsDisabled = true;
        blobsStore = null;
      }
    }
    return { entries: merged, storage: 'memory' };
  };

  const next = leaderboardWriteQueue.then(task, task);
  leaderboardWriteQueue = next.catch(() => {});
  return next;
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

function advanceTurnIfFrameComplete(room) {
  const active = room.players[room.activePlayerIndex];
  if (!active) return false;

  if (active.scorecard.rollInFrame === 0 || active.scorecard.gameOver) {
    for (let step = 1; step <= room.players.length; step++) {
      const nextIdx = (room.activePlayerIndex + step) % room.players.length;
      if (!room.players[nextIdx].scorecard.gameOver) {
        const switched = nextIdx !== room.activePlayerIndex;
        room.activePlayerIndex = nextIdx;
        return switched;
      }
    }
  }
  return false;
}

function allPlayersFinished(room) {
  return room.players.length > 0 && room.players.every((p) => p.scorecard.gameOver);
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
    score: Math.max(0, Math.min(300, Math.round(r.score))),
    mode: 'multiplayer',
    strikes: Math.max(0, Math.min(12, Math.round(r.strikes))),
    spares: Math.max(0, Math.min(10, Math.round(r.spares))),
    date: nowIso
  }));

  let leaderboardUpdated = false;
  try {
    await enqueueLeaderboardWrite(entriesToRecord);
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
  // Record 0-pin rolls until this frame completes (or gameOver in frame 10)
  let safety = 0;
  while (!sc.gameOver && safety < 4) {
    sc.recordRoll(0, true);
    safety++;
    if (startFrame < 9 && sc.frameIndex !== startFrame) break;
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

function reconcileStandingPinsMask(prevMask, clientMask, expectedStandingCount, needsRackReset) {
  if (needsRackReset) return createFreshPinsMask();

  let nextMask;
  if (Array.isArray(clientMask) && clientMask.length === 10) {
    // Pins that were already knocked down cannot stand back up mid-frame
    nextMask = prevMask.map((wasStanding, idx) => Boolean(wasStanding && clientMask[idx]));
  } else {
    nextMask = [...prevMask];
  }

  // Ensure exact count matches scorecard.pinsStanding
  let standingCount = nextMask.filter(Boolean).length;
  if (standingCount > expectedStandingCount) {
    for (let i = 0; i < nextMask.length && standingCount > expectedStandingCount; i++) {
      if (nextMask[i]) {
        nextMask[i] = false;
        standingCount--;
      }
    }
  } else if (standingCount < expectedStandingCount) {
    for (let i = 0; i < nextMask.length && standingCount < expectedStandingCount; i++) {
      if (!nextMask[i] && prevMask[i]) {
        nextMask[i] = true;
        standingCount++;
      }
    }
  }

  return nextMask;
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

      const code = generateRoomCode();
      const playerId = crypto.randomUUID();
      const reconnectToken = crypto.randomBytes(16).toString('hex');
      const name = sanitizeName(msg.name, 'Player 1');
      const now = Date.now();

      const player = {
        id: playerId,
        token: reconnectToken,
        name,
        bumpers: Boolean(msg.bumpers),
        connected: true,
        disconnectedAt: null,
        socket,
        scorecard: new BowlingScorecard(),
        rematchVote: false,
        lastAimAt: 0
      };

      const room = {
        code,
        status: 'lobby',
        hostId: playerId,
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
        scorecard: new BowlingScorecard(),
        rematchVote: false,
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
        (p) => p.id === msg.playerId && typeof msg.reconnectToken === 'string' && p.token === msg.reconnectToken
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
      const maxBallSpeed = Number.isFinite(msg.maxBallSpeed)
        ? Math.max(8, Math.min(28, msg.maxBallSpeed))
        : 18;
      const speed = Number.isFinite(msg.speed) ? Math.max(4, Math.min(30, msg.speed)) : 5.5 + (maxBallSpeed - 5.5) * powerNormalized;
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
      if (!room || room.status !== 'playing') return;

      const active = room.players[room.activePlayerIndex];
      if (!active || active.id !== session.playerId) return;

      // Prevent duplicate or stale roll_outcome submissions
      if (typeof msg.rollId === 'number' && msg.rollId !== room.currentRollId) return;
      if (room.turnState === 'settling') return;

      room.turnState = 'settling';
      room.lastActivityAt = Date.now();
      clearGraceTimer(room);

      const smashedBuilding = Boolean(msg.smashedBuilding);
      const smashedBuildingSide =
        msg.smashedBuildingSide === 'left' || msg.smashedBuildingSide === 'right'
          ? msg.smashedBuildingSide
          : null;
      if (smashedBuilding && smashedBuildingSide) {
        room.smashedBuildings[smashedBuildingSide] = true;
      }

      const maxPossible = active.scorecard.pinsStanding;
      let knocked = Number.isFinite(msg.knocked) ? Math.round(msg.knocked) : 0;
      if (smashedBuilding) {
        knocked = maxPossible;
      }
      knocked = Math.max(0, Math.min(maxPossible, knocked));
      const isGutter = Boolean(msg.isGutter) && knocked === 0 && !smashedBuilding;

      const prevMask = [...room.standingPins];
      const result = active.scorecard.recordRoll(knocked, isGutter);
      room.standingPins = reconcileStandingPinsMask(
        prevMask,
        msg.standingMask,
        active.scorecard.pinsStanding,
        result.needsRackReset
      );

      const switchedTurn = advanceTurnIfFrameComplete(room);
      const finished = allPlayersFinished(room);

      room.currentRollId++;
      room.turnState = 'aiming';

      broadcast(room, {
        type: 'roll_result',
        actorId: active.id,
        actorName: active.name,
        pinsKnocked: knocked,
        isGutter: result.isGutter,
        isStrike: result.isStrike,
        isSpare: result.isSpare,
        smashedBuilding,
        smashedBuildingSide,
        needsRackReset: result.needsRackReset,
        standingPins: [...room.standingPins],
        switchedTurn,
        room: serializeRoom(room)
      });

      if (finished) {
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

export default async (req, context) => {
  cleanupRooms();
  const url = new URL(req.url);
  const { pathname } = url;

  // WebSocket endpoint
  if (pathname === '/ws') {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Connect with a WebSocket client on /ws', { status: 426 });
    }

    const { socket, response } = upgradeWebSocket(req, { idleTimeout: 30 });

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

  if (pathname === '/api/leaderboard') {
    if (req.method === 'GET') {
      const data = await readLeaderboard();
      return jsonResponse(data);
    }

    if (req.method === 'POST') {
      let body;
      try {
        body = await req.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body.' }, 400);
      }

      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Request body must be a JSON object.' }, 400);
      }

      const rawName = typeof body.playerName === 'string' ? body.playerName.trim() : '';
      const playerName = sanitizeName(rawName, '');
      if (!playerName) {
        return jsonResponse({ error: 'Player name must be 1 to 16 characters.' }, 400);
      }

      const score = Number(body.score);
      if (!Number.isInteger(score) || score < 0 || score > 300) {
        return jsonResponse({ error: 'Score must be an integer between 0 and 300.' }, 400);
      }

      const strikes = body.strikes === undefined ? 0 : Number(body.strikes);
      const spares = body.spares === undefined ? 0 : Number(body.spares);
      if (!Number.isInteger(strikes) || strikes < 0 || strikes > 12) {
        return jsonResponse({ error: 'Strikes must be an integer between 0 and 12.' }, 400);
      }
      if (!Number.isInteger(spares) || spares < 0 || spares > 10) {
        return jsonResponse({ error: 'Spares must be an integer between 0 and 10.' }, 400);
      }

      const mode = body.mode === 'multiplayer' ? 'multiplayer' : 'solo';
      const entry = {
        id: crypto.randomUUID(),
        playerName,
        score,
        mode,
        strikes,
        spares,
        date: new Date().toISOString()
      };

      const result = await enqueueLeaderboardWrite([entry]);
      const rank = result.entries.findIndex((e) => e.id === entry.id) + 1;
      return jsonResponse({ entry, rank: rank || null, ...result }, 201);
    }

    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const roomMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]+)$/);
  if (roomMatch && req.method === 'GET') {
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
      maxPlayers: MAX_PLAYERS,
      canJoin: room.status === 'lobby' && room.players.length < MAX_PLAYERS
    });
  }

  return jsonResponse({ error: 'Not found.' }, 404);
};
