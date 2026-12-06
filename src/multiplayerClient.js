const SESSION_STORAGE_KEY = 'npb_mp_session';
// The server drops sockets that go quiet, so keep lobbies and post-match screens alive
const HEARTBEAT_INTERVAL_MS = 20_000;

function getWebSocketUrl() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export class MultiplayerClient {
  constructor() {
    this.ws = null;
    this.listeners = new Map();
    this.connected = false;
    this.connecting = false;
    this.intentionalClose = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.soloSessionPromise = null;

    this.room = null;
    this.playerId = null;
    this.reconnectToken = null;
    this.roomCode = null;
    this.pendingAction = null;
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  emit(event, data) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(data);
      } catch (err) {
        console.error(`MultiplayerClient listener error (${event}):`, err);
      }
    }
  }

  getSavedSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.roomCode && parsed.playerId && parsed.reconnectToken) {
        return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  }

  saveSession(roomCode, playerId, reconnectToken, playerName = '') {
    this.roomCode = roomCode;
    this.playerId = playerId;
    this.reconnectToken = reconnectToken;
    try {
      sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ roomCode, playerId, reconnectToken, playerName })
      );
    } catch {
      // Ignore storage errors
    }
  }

  clearSession() {
    this.room = null;
    this.roomCode = null;
    this.playerId = null;
    this.reconnectToken = null;
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  isInRoom() {
    return Boolean(this.room && this.playerId);
  }

  isHost() {
    return Boolean(this.room && this.playerId && this.room.hostId === this.playerId);
  }

  isMyTurn() {
    return Boolean(
      this.room &&
      this.room.status === 'playing' &&
      this.playerId &&
      this.room.activePlayerId === this.playerId
    );
  }

  getLocalPlayer() {
    if (!this.room || !this.playerId) return null;
    return this.room.players.find((p) => p.id === this.playerId) || null;
  }

  clearReconnectTimer() {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => this.send({ type: 'ping' }), HEARTBEAT_INTERVAL_MS);
  }

  stopHeartbeat() {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.intentionalClose = false;
    this.connecting = true;
    this.clearReconnectTimer();

    const ws = new WebSocket(getWebSocketUrl());
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.connected = true;
      this.connecting = false;
      this.reconnectAttempts = 0;
      this.startHeartbeat();
      this.emit('connection', { status: 'connected' });

      if (this.pendingAction) {
        const payload = this.pendingAction;
        this.pendingAction = null;
        this.send(payload);
      } else if (this.roomCode && this.playerId && this.reconnectToken) {
        this.send({
          type: 'rejoin',
          roomCode: this.roomCode,
          playerId: this.playerId,
          reconnectToken: this.reconnectToken
        });
      }
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws) return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      this.handleMessage(msg);
    });

    ws.addEventListener('close', (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.connected = false;
      this.connecting = false;
      this.stopHeartbeat();

      if (this.intentionalClose) {
        this.emit('connection', { status: 'disconnected', code: event.code });
        return;
      }

      // Only auto-reconnect if we are in (or trying to rejoin) a room
      const hasSession = Boolean(this.roomCode && this.playerId && this.reconnectToken);
      if (hasSession) {
        const delayMs = event.code === 1012
          ? 0
          : Math.min(5000, 500 * Math.pow(2, this.reconnectAttempts));
        this.reconnectAttempts++;
        this.emit('connection', {
          status: 'reconnecting',
          code: event.code,
          delayMs,
          attempt: this.reconnectAttempts
        });
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this.connect();
        }, delayMs);
      } else {
        this.emit('connection', { status: 'disconnected', code: event.code });
      }
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      this.emit('socket_error', { message: 'WebSocket connection error.' });
    });
  }

  disconnect() {
    this.intentionalClose = true;
    this.pendingAction = null;
    this.clearReconnectTimer();
    this.stopHeartbeat();
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.connected = false;
    this.connecting = false;
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  sendOrQueue(payload) {
    if (this.send(payload)) return;
    this.pendingAction = payload;
    this.connect();
  }

  handleMessage(msg) {
    if (msg.room) {
      this.room = msg.room;
    }

    switch (msg.type) {
      case 'room_joined':
      case 'room_rejoined': {
        const me = msg.room?.players?.find((p) => p.id === msg.playerId);
        this.saveSession(msg.room.code, msg.playerId, msg.reconnectToken, me?.name || '');
        this.emit(msg.type, msg);
        this.emit('room_update', msg.room);
        break;
      }
      case 'rejoin_failed': {
        this.clearSession();
        this.disconnect();
        this.emit('rejoin_failed', msg);
        break;
      }
      case 'left_room': {
        this.clearSession();
        this.disconnect();
        this.emit('left_room', msg);
        break;
      }
      case 'room_state':
      case 'match_started':
      case 'player_disconnected':
      case 'player_reconnected':
      case 'player_left':
      case 'turn_grace_started':
      case 'turn_forfeited':
      case 'roll_result':
      case 'match_over': {
        this.emit(msg.type, msg);
        if (msg.room) this.emit('room_update', msg.room);
        break;
      }
      case 'aim_update':
      case 'throw':
      case 'error':
      case 'pong': {
        this.emit(msg.type, msg);
        break;
      }
      default:
        break;
    }
  }

  createRoom(name, bumpers = false, crude = true, frames = 10) {
    this.clearSession();
    this.sendOrQueue({ type: 'create_room', name, bumpers: Boolean(bumpers), crude: Boolean(crude), frames });
  }

  joinRoom(roomCode, name, bumpers = false) {
    this.clearSession();
    this.sendOrQueue({
      type: 'join_room',
      roomCode: String(roomCode || '').trim().toUpperCase(),
      name,
      bumpers: Boolean(bumpers)
    });
  }

  rejoinSession(session) {
    if (!session || !session.roomCode || !session.playerId || !session.reconnectToken) return false;
    this.roomCode = session.roomCode;
    this.playerId = session.playerId;
    this.reconnectToken = session.reconnectToken;
    this.sendOrQueue({
      type: 'rejoin',
      roomCode: session.roomCode,
      playerId: session.playerId,
      reconnectToken: session.reconnectToken
    });
    return true;
  }

  setBumpers(bumpers) {
    this.send({ type: 'set_bumpers', bumpers: Boolean(bumpers) });
  }

  startMatch() {
    this.send({ type: 'start_match' });
  }

  sendAimUpdate({ laneX, aimAngle, powerNormalized, phase, spin = 0 }) {
    this.send({
      type: 'aim_update',
      laneX,
      aimAngle,
      powerNormalized,
      phase,
      spin
    });
  }

  sendThrow({ laneX, aimAngle, powerNormalized, speed, spin = 0, maxBallSpeed = 18 }) {
    this.send({
      type: 'throw',
      laneX,
      aimAngle,
      powerNormalized,
      speed,
      spin,
      maxBallSpeed
    });
  }

  sendRollOutcome({ rollId, knocked, isGutter, smashedBuilding, smashedBuildingSide, standingMask }) {
    this.send({
      type: 'roll_outcome',
      rollId,
      knocked,
      isGutter: Boolean(isGutter),
      smashedBuilding: Boolean(smashedBuilding),
      smashedBuildingSide: smashedBuildingSide || null,
      standingMask
    });
  }

  voteRematch() {
    this.send({ type: 'rematch_vote' });
  }

  leaveRoom() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: 'leave_room' });
    }
    this.clearSession();
    this.disconnect();
  }

  // REST API helpers
  async fetchRoomInfo(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return { exists: false, error: 'Enter a room code.' };
    const res = await fetch(`/api/rooms/${encodeURIComponent(clean)}`, {
      headers: { Accept: 'application/json' }
    });
    const data = await res.json().catch(() => ({ exists: false, error: 'Could not check room.' }));
    return { ok: res.ok, status: res.status, ...data };
  }

  /**
   * The server scales to zero when idle and is slow on its first request. A ping from the title
   * screen wakes it so the first leaderboard, solo session or room request does not wait.
   */
  warmUp() {
    fetch('/api/health', { headers: { Accept: 'application/json' } }).catch(() => {});
  }

  async fetchLeaderboard(frames = 10) {
    const res = await fetch(`/api/leaderboard?frames=${frames === 5 ? 5 : 10}`, {
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) throw new Error('Failed to load leaderboard');
    return res.json();
  }

  /**
   * Asks the server for the session token a solo game needs to post its score.
   * Called when a solo game begins; failures are swallowed and surface on submit.
   */
  startSoloSession() {
    const request = fetch('/api/solo/start', {
      method: 'POST',
      headers: { Accept: 'application/json' }
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => (data && typeof data.sessionToken === 'string' ? data.sessionToken : null))
      .catch(() => null);
    this.soloSessionPromise = request;
    // A failed request should not block a later retry
    request.then((token) => {
      if (!token && this.soloSessionPromise === request) this.soloSessionPromise = null;
    });
  }

  clearSoloSession() {
    this.soloSessionPromise = null;
  }

  hasSoloSession() {
    return this.soloSessionPromise !== null;
  }

  /** Posts a finished solo game. The server recomputes the score from the rolls. */
  async submitSoloScore({ playerName, rolls, frames = 10 }) {
    const sessionToken = this.soloSessionPromise ? await this.soloSessionPromise : null;
    if (!sessionToken) {
      throw new Error('Could not reach the leaderboard when this game started. Play another game to save a score.');
    }
    const res = await fetch('/api/leaderboard', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ playerName, rolls: [...rolls], frames, sessionToken })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save score');
    }
    return data;
  }
}
