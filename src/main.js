import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildAlleyScene, PIN_DECK_Z } from './alleyScene.js';
import { ElfPinManager } from './elfManager.js';
import { BowlingController } from './bowlingController.js';
import { BowlingScorecard } from './bowlingScorecard.js';
import { CartoonBloodManager, FartCloudManager } from './effects.js';
import { WorldPropsManager } from './worldProps.js';
import { MultiplayerClient } from './multiplayerClient.js';

const HIT_MODE_LABELS = {
  'blown-back': 'Blown Back (Trimmed)',
  'knock-down': 'Knock Down',
  'falling-down': 'Falling Down',
  'physics-pin': 'Physics Pin Fall',
  'shatter-parts': 'Explode Into Chunks',
  'chaos-mix': 'Random Chaos Mix'
};

const CAMERA_PRESETS = {
  splash: { pos: new THREE.Vector3(-8.4, 4.3, -4.4), target: new THREE.Vector3(-11.0, 3.8, -17.5) },
  alley: { pos: new THREE.Vector3(0, 3.2, 9.4), target: new THREE.Vector3(0, 0.75, -6.5) },
  pins: { pos: new THREE.Vector3(1.75, 1.95, -5.5), target: new THREE.Vector3(0, 0.65, PIN_DECK_Z) },
  overhead: { pos: new THREE.Vector3(0, 12.5, -1.5), target: new THREE.Vector3(0, 0, -6.0) }
};

// On narrow portrait mobile screens, turn the close-up view slightly right and pull back
// a touch so the right-most elf (pin 10) isn't cut off and all 10 elves stay centered.
const MOBILE_PINS_PRESET = {
  pos: new THREE.Vector3(1.75, 1.95, -4.2),
  target: new THREE.Vector3(0.28, 0.65, PIN_DECK_Z)
};

function getCameraPreset(presetName) {
  if (presetName === 'pins' && window.innerWidth < window.innerHeight) {
    return MOBILE_PINS_PRESET;
  }
  return CAMERA_PRESETS[presetName];
}

// DOM elements
const container = document.getElementById('canvas-container');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingStatus = document.getElementById('loading-status');
const modeSubtitle = document.getElementById('mode-subtitle');
const statusPill = document.getElementById('status-pill');
const framesGrid = document.getElementById('frames-grid');
const scoreTotalEl = document.getElementById('score-total');
const activePlayerNameEl = document.getElementById('active-player-name');
const playerTabsEl = document.getElementById('player-tabs');
const minimapFrame = document.getElementById('minimap-frame');

const launchStepLabel = document.getElementById('launch-step-label');
const lanePosSlider = document.getElementById('lane-pos-slider');
const lanePosVal = document.getElementById('lane-pos-val');
const laneTrackFill = document.getElementById('lane-track-fill');
const laneBallThumb = document.getElementById('lane-ball-thumb');
const aimMeterBox = document.getElementById('aim-meter-box');
const powerMeterBox = document.getElementById('power-meter-box');
const aimAngleVal = document.getElementById('aim-angle-val');
const aimCrosshair = document.getElementById('aim-crosshair');
const powerVal = document.getElementById('power-val');
const powerFill = document.getElementById('power-fill');
const btnLaunch = document.getElementById('btn-launch');
const btnHudPlayers = document.getElementById('btn-hud-players');
const btnSweep = document.getElementById('btn-sweep');
const btnNewGame = document.getElementById('btn-new-game');
const btnSettingsCog = document.getElementById('btn-settings-cog');
const settingsPopover = document.getElementById('settings-popover');
const settingBloodToggle = document.getElementById('setting-blood-toggle');
const settingDyncamToggle = document.getElementById('setting-dyncam-toggle');

const playersModal = document.getElementById('players-modal');
const playersListEl = document.getElementById('players-list');
const btnAddPlayer = document.getElementById('btn-add-player');
const btnPlayersDone = document.getElementById('btn-players-done');
const btnClosePlayers = document.getElementById('btn-close-players');

const resetModal = document.getElementById('reset-modal');
const btnConfirmReset = document.getElementById('btn-confirm-reset');
const btnCancelReset = document.getElementById('btn-cancel-reset');
const btnCloseReset = document.getElementById('btn-close-reset');

const btnSplashStart = document.getElementById('btn-splash-start');
const playerCountModal = document.getElementById('player-count-modal');
const btnCloseCount = document.getElementById('btn-close-count');

const gameoverModal = document.getElementById('gameover-modal');
const gameoverTitle = document.getElementById('gameover-title');
const gameoverSubtitle = document.getElementById('gameover-subtitle');
const gameoverScoresEl = document.getElementById('gameover-scores');
const btnGameoverAgain = document.getElementById('btn-gameover-again');
const btnGameoverPlayers = document.getElementById('btn-gameover-players');

const creditsModal = document.getElementById('credits-modal');
const btnSettingsCredits = document.getElementById('btn-settings-credits');
const btnCloseCredits = document.getElementById('btn-close-credits');
const btnCreditsOk = document.getElementById('btn-credits-ok');

// Online Multiplayer & Leaderboard DOM elements
const woodConsole = document.getElementById('wood-console');
const btnSplashLeaderboard = document.getElementById('btn-splash-leaderboard');
const btnHudLeaderboard = document.getElementById('btn-hud-leaderboard');
const mpRoomPill = document.getElementById('mp-room-pill');
const mpConnDot = document.getElementById('mp-conn-dot');
const mpRoomCodeBadge = document.getElementById('mp-room-code-badge');
const btnMpCopyHud = document.getElementById('btn-mp-copy-hud');
const btnMpLeaveHud = document.getElementById('btn-mp-leave-hud');
const mpTurnBanner = document.getElementById('mp-turn-banner');

const modeSelectModal = document.getElementById('mode-select-modal');
const btnCloseMode = document.getElementById('btn-close-mode');
const btnModeSolo = document.getElementById('btn-mode-solo');
const btnModeCreate = document.getElementById('btn-mode-create');
const btnModeJoin = document.getElementById('btn-mode-join');
const btnModeLocalMulti = document.getElementById('btn-mode-local-multi');
const btnModeLeaderboard = document.getElementById('btn-mode-leaderboard');

const onlineEntryModal = document.getElementById('online-entry-modal');
const onlineEntryTitle = document.getElementById('online-entry-title');
const onlineEntrySub = document.getElementById('online-entry-sub');
const btnCloseOnlineEntry = document.getElementById('btn-close-online-entry');
const onlineNameInput = document.getElementById('online-name-input');
const onlineCodeRow = document.getElementById('online-code-row');
const onlineCodeInput = document.getElementById('online-code-input');
const onlineCodeStatus = document.getElementById('online-code-status');
const onlineBumpersToggle = document.getElementById('online-bumpers-toggle');
const onlineEntryError = document.getElementById('online-entry-error');
const btnOnlineBack = document.getElementById('btn-online-back');
const btnOnlineSubmit = document.getElementById('btn-online-submit');

const onlineLobbyModal = document.getElementById('online-lobby-modal');
const btnLobbyClose = document.getElementById('btn-lobby-close');
const lobbyRoomCodeEl = document.getElementById('lobby-room-code');
const btnLobbyCopy = document.getElementById('btn-lobby-copy');
const lobbyStatusText = document.getElementById('lobby-status-text');
const lobbyPlayersList = document.getElementById('lobby-players-list');
const lobbyError = document.getElementById('lobby-error');
const btnLobbyLeave = document.getElementById('btn-lobby-leave');
const btnLobbyStart = document.getElementById('btn-lobby-start');

const leaderboardModal = document.getElementById('leaderboard-modal');
const btnCloseLeaderboard = document.getElementById('btn-close-leaderboard');
const btnLbCloseOk = document.getElementById('btn-lb-close-ok');
const btnLbRefresh = document.getElementById('btn-lb-refresh');
const leaderboardListEl = document.getElementById('leaderboard-list');
const lbFilterTabs = document.getElementById('lb-filter-tabs');

const gameoverSoloSubmit = document.getElementById('gameover-solo-submit');
const soloLbNameInput = document.getElementById('solo-lb-name');
const btnSoloLbSave = document.getElementById('btn-solo-lb-save');
const soloLbStatus = document.getElementById('solo-lb-status');
const gameoverMpStatus = document.getElementById('gameover-mp-status');
const btnGameoverLeaderboard = document.getElementById('btn-gameover-leaderboard');

// Three.js Setup (Starts on Splash View framing 3D floating title & Santa's House!)
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 120);
camera.position.copy(CAMERA_PRESETS.splash.pos);

// Top-right Overhead Mini-Map Orthographic Camera
const minimapCam = new THREE.OrthographicCamera(-2.35, 2.35, 2.65, -2.65, 0.5, 30);
minimapCam.position.set(0, 14, PIN_DECK_Z + 0.3);
minimapCam.lookAt(0, 0, PIN_DECK_Z + 0.3);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.autoClear = false;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.minDistance = 2.2;
controls.maxDistance = 22;
controls.target.copy(CAMERA_PRESETS.splash.target);
controls.update();

// Scene, Sweeper, Pin Grabber, Bumpers, World Props & Effects
const { sweeper, setBumpers, updateEnvironment } = buildAlleyScene(scene);
const bloodManager = new CartoonBloodManager(scene);
const fartManager = new FartCloudManager(scene, camera);
const worldProps = new WorldPropsManager(scene, showStatus);

let inSplash = true;
let elfPortrait = null;

/**
 * Sets up a borderless, floating 3D cutout of ONLY the real elf's full head & pointy hat
 * (body triangles cleanly stripped at the neck!) playing his normal idle animation on the START button.
 */
function initElfFacePortrait() {
  const canvas = document.getElementById('elf-portrait-canvas');
  if (!canvas || !elfManager.sourceModel) return;

  const pScene = new THREE.Scene();
  const pCam = new THREE.PerspectiveCamera(32, 1, 0.1, 10);
  pCam.position.set(0, 1.84, 1.65);
  pCam.lookAt(0, 1.82, 0);

  pScene.add(new THREE.HemisphereLight('#ffffff', '#3a4a6b', 1.4));
  const key = new THREE.DirectionalLight('#fff4dc', 1.85);
  key.position.set(1.5, 2.6, 2.6);
  pScene.add(key);

  const pRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  pRenderer.setSize(160, 160, false);
  pRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  pRenderer.setClearColor(0x000000, 0);
  pRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  pRenderer.toneMappingExposure = 1.15;

  const model = SkeletonUtils.clone(elfManager.sourceModel);
  model.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.frustumCulled = false;
      // Keep full head, beard, chin & upper shoulders so the gold START button border forms the clean cutoff
      const bustGeo = o.geometry.clone();
      const posAttr = bustGeo.attributes.position;
      const idxAttr = bustGeo.index;
      if (idxAttr && posAttr) {
        const kept = [];
        for (let i = 0; i < idxAttr.count; i += 3) {
          const a = idxAttr.getX(i);
          const b = idxAttr.getX(i + 1);
          const c = idxAttr.getX(i + 2);
          const avgY = (posAttr.getY(a) + posAttr.getY(b) + posAttr.getY(c)) / 3;
          if (avgY >= 1.02) {
            kept.push(a, b, c);
          }
        }
        bustGeo.setIndex(kept);
      }
      o.geometry = bustGeo;
      if (o.material) {
        const m = Array.isArray(o.material) ? o.material[0].clone() : o.material.clone();
        m.side = THREE.DoubleSide;
        o.material = m;
      }
    }
  });
  pScene.add(model);

  const mixer = new THREE.AnimationMixer(model);
  const idleClip = elfManager.clips.Idle_3 || elfManager.clips.Idle_4 || elfManager.clips.Idle_7;
  if (idleClip) {
    const act = mixer.clipAction(idleClip);
    act.play();
  }

  let headBone = null;
  model.traverse((o) => {
    if (o.isBone && o.name.endsWith('Head')) headBone = o;
  });
  const headPos = new THREE.Vector3();

  elfPortrait = {
    update(dt) {
      if (!inSplash) return;
      mixer.update(dt);
      if (headBone) {
        headBone.getWorldPosition(headPos);
        // Frame full hat tip down through full chin, beard & shoulders right to the button's gold bottom edge
        pCam.position.set(headPos.x * 0.35, headPos.y + 0.14, headPos.z + 2.38);
        pCam.lookAt(headPos.x, headPos.y + 0.12, headPos.z);
      }
      pRenderer.render(pScene, pCam);
    }
  };
}

// Multiplayer Roster (up to 4 players, each with their own 10-Frame BowlingScorecard & Bumpers toggle!)
const players = [
  { name: 'Player 1', bumpers: false, scorecard: new BowlingScorecard() }
];
let activePlayerIdx = 0;

// Online Multiplayer & Leaderboard State
const mpClient = new MultiplayerClient();
let gameMode = 'local'; // 'local' | 'online'
let onlineEntryAction = 'create'; // 'create' | 'join'
let onlineViewingIdx = null;
let onlineConnectionStatus = 'disconnected'; // 'connected' | 'reconnecting' | 'disconnected'
let pendingRollResult = null;
let pendingRollSafetyTimer = null;
let pendingMatchOver = null;
let lastAimSentAt = 0;
let lastAimPayloadKey = '';
let lastGraceSecRendered = -1;
let soloScoreSubmitted = false;
let leaderboardEntries = [];
let leaderboardFilter = 'all';

function isOnlineMode() {
  return gameMode === 'online' && mpClient.isInRoom();
}

function getActivePlayer() {
  return players[activePlayerIdx] || players[0];
}

function getDisplayedPlayer() {
  if (isOnlineMode() && onlineViewingIdx !== null && players[onlineViewingIdx]) {
    return players[onlineViewingIdx];
  }
  return getActivePlayer();
}

function getActiveScorecard() {
  return getActivePlayer().scorecard;
}

function getRoomInviteUrl(code) {
  const url = new URL(window.location.href);
  url.search = `?room=${encodeURIComponent(code)}`;
  return url.toString();
}

function setUrlRoomCode(code) {
  try {
    const url = new URL(window.location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API errors
  }
}

async function copyInviteLink(code, buttonEl) {
  if (!code) return;
  const link = getRoomInviteUrl(code);
  const originalText = buttonEl ? buttonEl.textContent : '';
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(link);
    } else {
      const ta = document.createElement('textarea');
      ta.value = link;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    if (buttonEl) {
      buttonEl.textContent = '✓ Copied!';
      setTimeout(() => {
        buttonEl.textContent = originalText;
      }, 1800);
    }
  } catch {
    if (buttonEl) {
      buttonEl.textContent = code;
      setTimeout(() => {
        buttonEl.textContent = originalText;
      }, 1800);
    }
  }
}

function anyModalOpen() {
  return [
    modeSelectModal,
    onlineEntryModal,
    onlineLobbyModal,
    leaderboardModal,
    playerCountModal,
    playersModal,
    resetModal,
    gameoverModal,
    creditsModal
  ].some((el) => el && !el.classList.contains('hidden'));
}

function syncOnlineControlsLock() {
  if (!woodConsole || !bowling) return;
  if (!isOnlineMode()) {
    bowling.setRemoteControlled(false);
    woodConsole.classList.remove('controls-locked');
    lanePosSlider.disabled = false;
    return;
  }

  const canControl = mpClient.isMyTurn() && onlineConnectionStatus === 'connected';
  bowling.setRemoteControlled(!canControl);
  woodConsole.classList.toggle('controls-locked', !canControl);
  lanePosSlider.disabled = !canControl;
}

function updateOnlineTurnBanner() {
  if (!mpTurnBanner) return;
  if (!isOnlineMode() || !mpClient.room) {
    mpTurnBanner.classList.add('hidden');
    return;
  }

  const room = mpClient.room;
  if (room.status !== 'playing') {
    mpTurnBanner.classList.add('hidden');
    return;
  }

  mpTurnBanner.classList.remove('hidden', 'your-turn', 'warning');

  if (onlineConnectionStatus === 'reconnecting') {
    mpTurnBanner.classList.add('warning');
    mpTurnBanner.textContent = '🔄 Reconnecting to Santa\'s Lanes...';
    return;
  }

  const active = room.players[room.activePlayerIndex];
  if (!active) {
    mpTurnBanner.classList.add('hidden');
    return;
  }

  const frameNum = Math.min(10, (active.scorecard?.frameIndex ?? 0) + 1);
  const rollNum = (active.scorecard?.rollInFrame ?? 0) + 1;

  if (room.graceDeadline && !active.connected) {
    const secs = Math.max(0, Math.ceil((room.graceDeadline - Date.now()) / 1000));
    lastGraceSecRendered = secs;
    mpTurnBanner.classList.add('warning');
    mpTurnBanner.textContent = `⚠️ ${active.name} disconnected — forfeiting turn in ${secs}s...`;
    return;
  }

  if (mpClient.isMyTurn()) {
    mpTurnBanner.classList.add('your-turn');
    mpTurnBanner.textContent = `🎳 YOUR TURN — Frame ${frameNum}, Roll ${rollNum}`;
  } else {
    let phaseHint = '';
    if (bowling) {
      if (bowling.phase === 'power') phaseHint = ' · Setting power';
      else if (bowling.phase === 'rolling' || bowling.phase === 'settling') phaseHint = ' · Rolling!';
    }
    mpTurnBanner.textContent = `👀 Watching ${active.name}'s turn — Frame ${frameNum}, Roll ${rollNum}${phaseHint}`;
  }
}

function updateOnlineRoomPill() {
  if (!mpRoomPill) return;
  if (!isOnlineMode() || !mpClient.room) {
    mpRoomPill.classList.add('hidden');
    return;
  }
  mpRoomPill.classList.remove('hidden');
  if (mpRoomCodeBadge) mpRoomCodeBadge.textContent = mpClient.room.code;
  if (mpConnDot) {
    mpConnDot.classList.remove('connected', 'reconnecting', 'disconnected');
    mpConnDot.classList.add(onlineConnectionStatus);
    mpConnDot.title = onlineConnectionStatus === 'connected'
      ? 'Connected'
      : onlineConnectionStatus === 'reconnecting'
        ? 'Reconnecting...'
        : 'Disconnected';
  }
}

function syncPlayersFromOnlineRoom(room) {
  if (!room || !Array.isArray(room.players)) return;
  players.length = 0;
  for (const rp of room.players) {
    const sc = new BowlingScorecard();
    sc.loadRolls(rp.scorecard?.rolls || []);
    players.push({
      id: rp.id,
      name: rp.name,
      bumpers: Boolean(rp.bumpers),
      connected: Boolean(rp.connected),
      isHost: Boolean(rp.isHost),
      rematchVote: Boolean(rp.rematchVote),
      scorecard: sc
    });
  }
  activePlayerIdx = Math.max(0, Math.min(players.length - 1, room.activePlayerIndex || 0));
  if (onlineViewingIdx !== null && onlineViewingIdx >= players.length) {
    onlineViewingIdx = null;
  }
  syncActivePlayerBumpers();
  syncOnlineControlsLock();
  updateOnlineRoomPill();
  updateOnlineTurnBanner();
  renderScorecard();
}

function renderLobbyModal(room) {
  if (!room) return;
  lobbyRoomCodeEl.textContent = room.code;
  lobbyError.classList.add('hidden');

  const connectedCount = room.players.filter((p) => p.connected).length;
  const isHost = mpClient.isHost();
  const hostPlayer = room.players.find((p) => p.isHost);

  if (room.status === 'playing') {
    lobbyStatusText.textContent = `Match in progress (${connectedCount}/${room.players.length} online) — Share the room code or toggle your bumpers below.`;
  } else if (room.players.length < room.minPlayers) {
    lobbyStatusText.textContent = `Waiting for bowlers (${room.players.length}/${room.maxPlayers}) — Share the invite link! Need at least ${room.minPlayers} players.`;
  } else if (isHost) {
    lobbyStatusText.textContent = `${connectedCount}/${room.maxPlayers} bowlers ready! Click Start Match when everyone is in.`;
  } else {
    lobbyStatusText.textContent = `${connectedCount}/${room.maxPlayers} bowlers ready — Waiting for ${hostPlayer ? hostPlayer.name : 'the host'} to start!`;
  }

  lobbyPlayersList.innerHTML = '';
  room.players.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'player-row';

    const badge = document.createElement('div');
    badge.className = 'player-row-badge';
    badge.textContent = String(idx + 1);
    row.appendChild(badge);

    const meta = document.createElement('div');
    meta.className = 'lobby-player-meta';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'lobby-player-name';
    nameSpan.textContent = p.name;
    meta.appendChild(nameSpan);

    if (p.id === mpClient.playerId) {
      const youTag = document.createElement('span');
      youTag.className = 'you-badge';
      youTag.textContent = 'YOU';
      meta.appendChild(youTag);
    }
    if (p.isHost) {
      const hostTag = document.createElement('span');
      hostTag.className = 'host-badge';
      hostTag.textContent = 'HOST';
      meta.appendChild(hostTag);
    }
    row.appendChild(meta);

    if (p.id === mpClient.playerId) {
      const bumperBtn = document.createElement('button');
      bumperBtn.className = 'btn-bumper-toggle' + (p.bumpers ? ' active' : '');
      bumperBtn.textContent = p.bumpers ? 'Bumpers: ON' : 'Bumpers: OFF';
      bumperBtn.addEventListener('click', () => {
        mpClient.setBumpers(!p.bumpers);
      });
      row.appendChild(bumperBtn);
    } else if (p.bumpers) {
      const bTag = document.createElement('span');
      bTag.className = 'btn-bumper-toggle active';
      bTag.textContent = 'Bumpers';
      row.appendChild(bTag);
    }

    const conn = document.createElement('span');
    conn.className = 'conn-pill' + (p.connected ? '' : ' offline');
    conn.textContent = p.connected ? '● Online' : '○ Offline';
    row.appendChild(conn);

    lobbyPlayersList.appendChild(row);
  });

  if (isHost && room.status === 'lobby') {
    btnLobbyStart.style.display = '';
    btnLobbyStart.disabled = connectedCount < room.minPlayers || connectedCount > room.maxPlayers;
    btnLobbyStart.textContent = connectedCount < room.minPlayers ? `Need ${room.minPlayers}+ Players` : 'Start Match!';
  } else {
    btnLobbyStart.style.display = 'none';
  }
}

function exitOnlineToSplash() {
  if (pendingRollSafetyTimer) {
    clearTimeout(pendingRollSafetyTimer);
    pendingRollSafetyTimer = null;
  }
  pendingRollResult = null;
  pendingMatchOver = null;
  onlineViewingIdx = null;
  mpClient.leaveRoom();
  gameMode = 'local';
  setUrlRoomCode(null);
  onlineLobbyModal.classList.add('hidden');
  gameoverModal.classList.add('hidden');
  mpRoomPill.classList.add('hidden');
  mpTurnBanner.classList.add('hidden');
  syncOnlineControlsLock();

  // Restore clean solo player state
  players.length = 0;
  players.push({ name: 'Player 1', bumpers: false, scorecard: new BowlingScorecard() });
  activePlayerIdx = 0;
  syncActivePlayerBumpers();
  renderScorecard();

  inSplash = true;
  document.body.classList.add('splash-active');
  worldProps.setSplashBackdropVisible(true);
  transitionCameraTo('splash', 1.8);
}

function enterAlleyForOnlineMatch(room, isFreshStart = false) {
  inSplash = false;
  document.body.classList.remove('splash-active');
  worldProps.setSplashBackdropVisible(false);
  modeSelectModal.classList.add('hidden');
  onlineEntryModal.classList.add('hidden');
  onlineLobbyModal.classList.add('hidden');
  gameoverModal.classList.add('hidden');

  if (pendingRollSafetyTimer) {
    clearTimeout(pendingRollSafetyTimer);
    pendingRollSafetyTimer = null;
  }
  pendingRollResult = null;
  pendingMatchOver = null;
  onlineViewingIdx = null;

  if (isFreshStart) {
    bloodManager.clearAll();
    worldProps.rebuildBuildings();
    elfManager.resetRack();
  } else {
    // Rejoining mid-match: reconcile standing pins & buildings
    if (room.standingPins) elfManager.reconcileStandingMask(room.standingPins);
  }

  syncPlayersFromOnlineRoom(room);
  if (bowling) {
    bowling.laneX = 0;
    lanePosSlider.value = 0;
    syncLaneThumbUI(0);
    bowling.resetBall();
    syncOnlineControlsLock();
  }
  syncDanceButtonUI();
  if (activeCamMode === 'dynamic') {
    dynamicStage = 'alley';
    transitionCameraTo('alley', 2.0);
  }
}

function prepareNextOnlineTurn() {
  if (!isOnlineMode() || !mpClient.room) return;
  const room = mpClient.room;
  onlineViewingIdx = null;
  syncPlayersFromOnlineRoom(room);

  if (pendingMatchOver) {
    const mo = pendingMatchOver;
    pendingMatchOver = null;
    showOnlineGameOverModal(mo);
    return;
  }

  if (room.status === 'playing' && bowling) {
    bowling.laneX = 0;
    lanePosSlider.value = 0;
    syncLaneThumbUI(0);
    bowling.resetBall();
    syncOnlineControlsLock();
    updateOnlineTurnBanner();
    if (activeCamMode === 'dynamic') {
      dynamicStage = 'alley';
      transitionCameraTo('alley', 2.0);
    }
  }
}

function applyOnlineRollResult(msg) {
  if (pendingRollSafetyTimer) {
    clearTimeout(pendingRollSafetyTimer);
    pendingRollSafetyTimer = null;
  }
  pendingRollResult = null;
  if (!msg || !msg.room) return;

  onlineViewingIdx = null;
  syncPlayersFromOnlineRoom(msg.room);

  if (msg.smashedBuilding) {
    setTimeout(() => {
      elfManager.resetRack();
      syncDanceButtonUI();
      prepareNextOnlineTurn();
    }, 1300);
    return;
  }

  if (msg.isGutter) {
    elfManager.startGutterballDance();
    syncDanceButtonUI();
    setTimeout(() => {
      if (msg.needsRackReset) {
        elfManager.resetRack();
      } else if (msg.standingPins) {
        elfManager.reconcileStandingMask(msg.standingPins);
      }
      syncDanceButtonUI();
      prepareNextOnlineTurn();
    }, 2200);
    return;
  }

  if (autoSweep && (elfManager.hasFallenToSweep() || msg.needsRackReset)) {
    triggerSweep(msg.needsRackReset, () => {
      if (!msg.needsRackReset && msg.standingPins) {
        elfManager.reconcileStandingMask(msg.standingPins);
      }
      prepareNextOnlineTurn();
    });
  } else {
    if (msg.needsRackReset) {
      elfManager.resetRack();
    } else if (msg.standingPins) {
      elfManager.reconcileStandingMask(msg.standingPins);
    }
    syncDanceButtonUI();
    prepareNextOnlineTurn();
  }
}

function showOnlineGameOverModal(msg) {
  const room = msg?.room || mpClient.room;
  const rankings = msg?.rankings || [...players]
    .map((p) => {
      const stats = p.scorecard.getStats();
      return {
        id: p.id,
        name: p.name,
        score: p.scorecard.getTotalScore(),
        strikes: stats.strikes,
        spares: stats.spares
      };
    })
    .sort((a, b) => b.score - a.score);

  const topScore = rankings[0]?.score ?? 0;
  const tied = rankings.length > 1 && rankings[1].score === topScore;

  if (tied) {
    gameoverTitle.textContent = '🏆 It\'s a Tie!';
    gameoverSubtitle.textContent = `Top online score: ${topScore} points!`;
  } else {
    gameoverTitle.textContent = `🏆 ${rankings[0]?.name || 'Bowler'} Wins!`;
    gameoverSubtitle.textContent = `Champion of Room ${room?.code || ''} with ${topScore} points!`;
  }

  gameoverScoresEl.innerHTML = '';
  const medals = ['🥇 ', '🥈 ', '🥉 '];
  rankings.forEach((r, idx) => {
    const row = document.createElement('div');
    row.className = 'gameover-row' + (idx === 0 ? ' winner' : '');

    const nameEl = document.createElement('span');
    nameEl.className = 'gameover-name';
    const isMe = r.id === mpClient.playerId;
    nameEl.textContent = `${medals[idx] || `${idx + 1}. `}${r.name}${isMe ? ' (You)' : ''}`;

    const metaEl = document.createElement('div');
    metaEl.className = 'gameover-row-meta';
    const statsEl = document.createElement('span');
    statsEl.className = 'gameover-row-stats';
    statsEl.textContent = `${r.strikes || 0}X · ${r.spares || 0}/`;
    const ptsEl = document.createElement('span');
    ptsEl.className = 'gameover-pts';
    ptsEl.textContent = String(r.score);

    metaEl.appendChild(statsEl);
    metaEl.appendChild(ptsEl);
    row.appendChild(nameEl);
    row.appendChild(metaEl);
    gameoverScoresEl.appendChild(row);
  });

  gameoverSoloSubmit.classList.add('hidden');
  gameoverMpStatus.classList.remove('hidden');
  updateOnlineRematchUI(room);

  btnGameoverPlayers.textContent = 'Leave Room';
  gameoverModal.classList.remove('hidden');
}

function updateOnlineRematchUI(room) {
  if (!room || !isOnlineMode()) return;
  const connected = room.players.filter((p) => p.connected);
  const votes = connected.filter((p) => p.rematchVote).length;
  const me = room.players.find((p) => p.id === mpClient.playerId);
  const myVoted = Boolean(me && me.rematchVote);

  gameoverMpStatus.textContent =
    connected.length < 2
      ? '🏆 Scores recorded to the North Pole Leaderboard! Waiting for another player to rematch.'
      : `🏆 Scores recorded to the North Pole Leaderboard! Rematch votes: ${votes}/${connected.length}`;

  if (connected.length < 2) {
    btnGameoverAgain.textContent = 'Need 2+ Players';
    btnGameoverAgain.disabled = true;
  } else if (myVoted) {
    btnGameoverAgain.textContent = `Voted Rematch (${votes}/${connected.length})`;
    btnGameoverAgain.disabled = true;
  } else {
    btnGameoverAgain.textContent = 'Play Again (Rematch)';
    btnGameoverAgain.disabled = false;
  }
}

// Leaderboard Modal Helpers
function formatShortDate(iso) {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function renderLeaderboardRows() {
  if (!leaderboardListEl) return;
  const filtered = leaderboardFilter === 'all'
    ? leaderboardEntries
    : leaderboardEntries.filter((e) => e.mode === leaderboardFilter);

  if (filtered.length === 0) {
    leaderboardListEl.innerHTML = `<div class="lb-empty">No ${leaderboardFilter === 'all' ? '' : leaderboardFilter + ' '}scores yet! Finish a 10-frame game to claim #1!</div>`;
    return;
  }

  leaderboardListEl.innerHTML = '';
  const medals = ['🥇', '🥈', '🥉'];
  filtered.forEach((entry, idx) => {
    const row = document.createElement('div');
    row.className = 'lb-row' + (idx < 3 ? ' top-3' : '');

    const rankEl = document.createElement('div');
    rankEl.className = 'lb-rank';
    rankEl.textContent = medals[idx] || `#${idx + 1}`;

    const playerEl = document.createElement('div');
    playerEl.className = 'lb-player';
    const nameEl = document.createElement('span');
    nameEl.className = 'lb-name';
    nameEl.textContent = entry.playerName || 'Bowler';
    const dateEl = document.createElement('span');
    dateEl.className = 'lb-date';
    dateEl.textContent = formatShortDate(entry.date);
    playerEl.appendChild(nameEl);
    playerEl.appendChild(dateEl);

    const modeEl = document.createElement('span');
    modeEl.className = `lb-mode-badge ${entry.mode === 'multiplayer' ? 'multiplayer' : 'solo'}`;
    modeEl.textContent = entry.mode === 'multiplayer' ? 'Online' : 'Solo';

    const statsEl = document.createElement('span');
    statsEl.className = 'lb-stats';
    statsEl.textContent = `${entry.strikes || 0}X · ${entry.spares || 0}/`;

    const scoreEl = document.createElement('div');
    scoreEl.className = 'lb-score';
    scoreEl.textContent = String(entry.score);

    row.appendChild(rankEl);
    row.appendChild(playerEl);
    row.appendChild(modeEl);
    row.appendChild(statsEl);
    row.appendChild(scoreEl);
    leaderboardListEl.appendChild(row);
  });
}

async function openLeaderboardModal() {
  leaderboardModal.classList.remove('hidden');
  leaderboardListEl.innerHTML = '<div class="lb-empty">Loading North Pole Leaderboard...</div>';
  try {
    const data = await mpClient.fetchLeaderboard();
    leaderboardEntries = Array.isArray(data.entries) ? data.entries : [];
    renderLeaderboardRows();
  } catch {
    leaderboardListEl.innerHTML = '<div class="lb-empty">Could not load leaderboard right now. Try Refresh!</div>';
  }
}

function openOnlineEntry(action, prefillCode = '') {
  onlineEntryAction = action;
  onlineEntryError.classList.add('hidden');
  onlineEntryError.textContent = '';
  onlineCodeStatus.textContent = '';
  onlineCodeStatus.className = 'online-code-status';

  const savedName = localStorage.getItem('npb_player_name') || '';
  if (!onlineNameInput.value && savedName) {
    onlineNameInput.value = savedName;
  }

  if (action === 'create') {
    onlineEntryTitle.textContent = '🌐 Create Private Room';
    onlineEntrySub.textContent = 'Start a 2–4 player online room and share the invite link.';
    onlineCodeRow.classList.add('hidden');
    btnOnlineSubmit.textContent = 'Create Room';
  } else {
    onlineEntryTitle.textContent = '🔑 Join Online Room';
    onlineEntrySub.textContent = 'Enter a room code and your display name to join the lane.';
    onlineCodeRow.classList.remove('hidden');
    btnOnlineSubmit.textContent = 'Join Room';
    if (prefillCode) {
      onlineCodeInput.value = prefillCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      void checkRoomCodePreview(onlineCodeInput.value);
    }
  }

  btnOnlineSubmit.disabled = false;
  onlineEntryModal.classList.remove('hidden');
  setTimeout(() => {
    if (action === 'join' && !onlineCodeInput.value) onlineCodeInput.focus();
    else onlineNameInput.focus();
  }, 30);
}

let roomCheckSeq = 0;
async function checkRoomCodePreview(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (clean.length < 4) {
    onlineCodeStatus.textContent = '';
    onlineCodeStatus.className = 'online-code-status';
    return;
  }
  const seq = ++roomCheckSeq;
  onlineCodeStatus.textContent = 'Checking room...';
  onlineCodeStatus.className = 'online-code-status';
  try {
    const info = await mpClient.fetchRoomInfo(clean);
    if (seq !== roomCheckSeq) return;
    if (info.exists) {
      if (info.canJoin) {
        onlineCodeStatus.textContent = `✓ Room ${info.code} ready · ${info.playerCount}/${info.maxPlayers} players in lobby`;
        onlineCodeStatus.className = 'online-code-status ok';
      } else if (info.status !== 'lobby') {
        onlineCodeStatus.textContent = `Room ${info.code} is already in progress.`;
        onlineCodeStatus.className = 'online-code-status err';
      } else {
        onlineCodeStatus.textContent = `Room ${info.code} is full (${info.playerCount}/${info.maxPlayers}).`;
        onlineCodeStatus.className = 'online-code-status err';
      }
    } else {
      onlineCodeStatus.textContent = `Room "${clean}" not found.`;
      onlineCodeStatus.className = 'online-code-status err';
    }
  } catch {
    if (seq !== roomCheckSeq) return;
    onlineCodeStatus.textContent = '';
  }
}

function syncActivePlayerBumpers() {
  const active = getActivePlayer();
  const on = Boolean(active && active.bumpers);
  setBumpers(on);
  if (bowling) bowling.bumpersActive = on;
}

function allPlayersFinished() {
  return players.every((p) => p.scorecard.gameOver);
}

function advanceTurnIfFrameComplete() {
  if (players.length <= 1) return false;
  const cur = getActiveScorecard();
  // Frame is complete when rollInFrame returned to 0 or this player's 10th frame ended
  if (cur.rollInFrame === 0 || cur.gameOver) {
    for (let step = 1; step <= players.length; step++) {
      const nextIdx = (activePlayerIdx + step) % players.length;
      if (!players[nextIdx].scorecard.gameOver) {
        activePlayerIdx = nextIdx;
        return true;
      }
    }
  }
  return false;
}

// Status toast (removed from main HUD per clean UI design)
function showStatus() {}

// App State
let autoSweep = true;
let autoDanceEnabled = true;
let idleDanceTimeout = 15;
let idleSeconds = 0;
let activeCamMode = 'dynamic'; // 'dynamic' | 'alley' | 'pins' | 'overhead'
let dynamicStage = 'alley';    // 'alley' | 'follow' | 'pins'
let camTransition = null;

const elfManager = new ElfPinManager(scene, showStatus, { bloodManager, fartManager });
let bowling = null;

function markUserActivity() {
  idleSeconds = 0;
}

// Render 10-Frame Traditional Bowling Scorecard & Multiplayer Tabs
function renderScorecard() {
  const player = getDisplayedPlayer();
  const scorecard = player.scorecard;
  const frames = scorecard.getFrames();
  const online = isOnlineMode();

  if (activePlayerNameEl) {
    const isMe = online && player.id === mpClient.playerId;
    activePlayerNameEl.textContent = isMe ? `${player.name} (You)` : player.name;
  }
  framesGrid.innerHTML = '';

  frames.forEach((f, idx) => {
    const cell = document.createElement('div');
    cell.className = 'frame-cell' + (idx === 9 ? ' frame-10' : '') + (idx === scorecard.frameIndex && !scorecard.gameOver ? ' active-frame' : '');

    const num = document.createElement('div');
    num.className = 'frame-num';
    num.textContent = String(idx + 1);
    cell.appendChild(num);

    const rollsRow = document.createElement('div');
    rollsRow.className = 'frame-rolls';
    f.symbols.forEach((sym) => {
      const rb = document.createElement('div');
      rb.className = 'roll-box';
      if (sym === 'X') rb.classList.add('strike');
      else if (sym === '/') rb.classList.add('spare');
      else if (sym === '-') rb.classList.add('gutter');
      rb.textContent = sym;
      rollsRow.appendChild(rb);
    });
    cell.appendChild(rollsRow);

    const scoreRow = document.createElement('div');
    scoreRow.className = 'frame-score';
    scoreRow.textContent = f.score !== null ? String(f.score) : '';
    cell.appendChild(scoreRow);

    framesGrid.appendChild(cell);
  });

  scoreTotalEl.textContent = String(scorecard.getTotalScore());

  // On narrow mobile screens, automatically advance/scroll frames right so the active frame
  // (and late frames 7-10) stay cleanly in view while earlier left frames scroll off!
  if (framesGrid.scrollWidth > framesGrid.clientWidth) {
    const activeCell = framesGrid.children[Math.min(9, scorecard.frameIndex)];
    if (activeCell) {
      const targetRight = activeCell.offsetLeft + activeCell.offsetWidth + 16;
      const desiredScroll = Math.max(0, targetRight - framesGrid.clientWidth);
      framesGrid.scrollLeft = desiredScroll;
    }
  }

  // Render multiplayer tabs when 2+ players are in the game
  if (playerTabsEl) {
    if (players.length > 1) {
      playerTabsEl.classList.remove('hidden');
      playerTabsEl.innerHTML = '';
      const displayedIdx = online && onlineViewingIdx !== null ? onlineViewingIdx : activePlayerIdx;

      players.forEach((p, i) => {
        const pill = document.createElement('button');
        const isTurn = i === activePlayerIdx;
        const isViewing = i === displayedIdx;
        const isOffline = online && p.connected === false;
        pill.className =
          'player-tab-pill' +
          (isTurn ? ' active is-turn' : '') +
          (isViewing ? ' viewing' : '') +
          (isOffline ? ' offline' : '');

        const labelSpan = document.createElement('span');
        const prefix = online && p.isHost ? '👑 ' : '';
        const suffix = online && p.id === mpClient.playerId ? ' (You)' : '';
        labelSpan.textContent = `${prefix}${p.name}${suffix}`;
        pill.appendChild(labelSpan);

        if (online) {
          const frameSpan = document.createElement('span');
          frameSpan.className = 'tab-frame-tag';
          frameSpan.textContent = p.scorecard.gameOver ? 'FIN' : `F${Math.min(10, p.scorecard.frameIndex + 1)}`;
          pill.appendChild(frameSpan);
        }

        const scoreSpan = document.createElement('span');
        scoreSpan.textContent = String(p.scorecard.getTotalScore());
        pill.appendChild(scoreSpan);

        if (isOffline) {
          const offSpan = document.createElement('span');
          offSpan.className = 'tab-offline-tag';
          offSpan.textContent = 'OFF';
          pill.appendChild(offSpan);
        }

        pill.addEventListener('click', () => {
          if (online) {
            onlineViewingIdx = i === activePlayerIdx ? null : i;
            renderScorecard();
          } else {
            activePlayerIdx = i;
            syncActivePlayerBumpers();
            renderScorecard();
          }
        });
        playerTabsEl.appendChild(pill);
      });
    } else {
      playerTabsEl.classList.add('hidden');
    }
  }
}

function renderPlayersModal() {
  playersListEl.innerHTML = '';
  const showScores = !inSplash && players.some((pl) => pl.scorecard.rolls.length > 0);
  players.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'player-row';

    const badge = document.createElement('div');
    badge.className = 'player-row-badge';
    badge.textContent = String(idx + 1);
    row.appendChild(badge);

    const defaultName = `Player ${idx + 1}`;
    const isDefaultName = /^Player \d+$/.test(p.name);
    if (isDefaultName) p.name = defaultName;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'player-name-input';
    input.placeholder = defaultName;
    input.value = isDefaultName ? '' : p.name;
    input.maxLength = 16;
    input.addEventListener('input', (e) => {
      p.name = e.target.value.trim() || defaultName;
      renderScorecard();
    });
    row.appendChild(input);

    const bumperBtn = document.createElement('button');
    bumperBtn.className = 'btn-bumper-toggle' + (p.bumpers ? ' active' : '');
    bumperBtn.textContent = p.bumpers ? 'Bumpers: ON' : 'Bumpers: OFF';
    bumperBtn.title = 'Slide candy-cane gutter bumpers in on this player\'s turn';
    bumperBtn.addEventListener('click', () => {
      p.bumpers = !p.bumpers;
      syncActivePlayerBumpers();
      renderPlayersModal();
    });
    row.appendChild(bumperBtn);

    if (showScores) {
      const sc = document.createElement('div');
      sc.className = 'player-row-score';
      sc.textContent = `${p.scorecard.getTotalScore()}`;
      row.appendChild(sc);
    }

    if (players.length > 1) {
      const rem = document.createElement('button');
      rem.className = 'btn-remove-player';
      rem.textContent = '×';
      rem.title = 'Remove Player';
      rem.addEventListener('click', () => {
        players.splice(idx, 1);
        if (activePlayerIdx >= players.length) activePlayerIdx = 0;
        syncActivePlayerBumpers();
        renderPlayersModal();
        renderScorecard();
      });
      row.appendChild(rem);
    }

    playersListEl.appendChild(row);
  });

  btnAddPlayer.disabled = players.length >= 4;
}

function syncDanceButtonUI() {
  const btn = document.getElementById('btn-dance-toggle');
  if (elfManager.isDancing) {
    btn.textContent = 'Stop Dance Party (P)';
    btn.classList.add('dancing');
  } else {
    btn.textContent = 'Start Dance Party (P)';
    btn.classList.remove('dancing');
  }
}

function syncLaneThumbUI(val) {
  const pct = ((val + 1.1) / 2.2) * 100;
  if (laneBallThumb) laneBallThumb.style.left = `${pct}%`;
  if (laneTrackFill) laneTrackFill.style.width = `${pct}%`;
  if (lanePosVal) lanePosVal.textContent = `${val.toFixed(2)}m`;
}

function transitionCameraTo(presetName, speed = 2.4) {
  const preset = getCameraPreset(presetName);
  if (!preset) return;
  camTransition = {
    startPos: camera.position.clone(),
    endPos: preset.pos.clone(),
    startTarget: controls.target.clone(),
    endTarget: preset.target.clone(),
    t: 0,
    speed
  };
}

function setCameraMode(mode) {
  activeCamMode = mode;
  document.querySelectorAll('#camera-grid .mode-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.cam === mode);
  });
  if (mode === 'dynamic') {
    dynamicStage = 'alley';
    transitionCameraTo('alley', 2.4);
  } else {
    transitionCameraTo(mode, 2.6);
  }
}

function triggerSweep(needsRackReset = false, onDoneExtra = null) {
  if (sweeper.active) return;
  if (activeCamMode === 'dynamic') {
    dynamicStage = 'pins';
    transitionCameraTo('pins', 2.8);
  }

  // Grab STANDING elves by the head & lift them out of the sweeper's path (unless resetting full rack)
  const standingToProtect = needsRackReset ? [] : elfManager.getStandingElves();
  if (standingToProtect.length > 0) {
    elfManager.cancelWavesForLift(standingToProtect);
  }
  showStatus(
    standingToProtect.length > 0
      ? `Lifting ${standingToProtect.length} standing elves & sweeping fallen!`
      : 'Sweeping lane & resetting rack...'
  );

  sweeper.trigger(
    standingToProtect,
    (z) => {
      elfManager.pushFallenWithSweeper(z, needsRackReset);
      bloodManager.smearWithSweeper(z);
    },
    () => {
      elfManager.finishSweepCleanup();
      if (needsRackReset || elfManager.getStandingCount() === 0) {
        elfManager.resetRack();
        syncDanceButtonUI();
      }
      if (activeCamMode === 'dynamic') {
        dynamicStage = 'alley';
        transitionCameraTo('alley', 2.0);
      }
      if (bowling && (bowling.phase === 'waiting' || bowling.phase === 'settling')) {
        bowling.resetBall();
      }
      if (onDoneExtra) onDoneExtra();
    }
  );
}

function showGameOverModal() {
  if (isOnlineMode()) {
    showOnlineGameOverModal({ room: mpClient.room });
    return;
  }

  const ranked = [...players].sort(
    (a, b) => b.scorecard.getTotalScore() - a.scorecard.getTotalScore()
  );
  const topScore = ranked[0].scorecard.getTotalScore();
  const tied = ranked.length > 1 && ranked[1].scorecard.getTotalScore() === topScore;

  if (ranked.length === 1) {
    gameoverTitle.textContent = '🎄 Final Score!';
    gameoverSubtitle.textContent = `${ranked[0].name} finished with ${topScore} points!`;
  } else if (tied) {
    gameoverTitle.textContent = '🏆 It\'s a Tie!';
    gameoverSubtitle.textContent = `Top score: ${topScore} points!`;
  } else {
    gameoverTitle.textContent = `🏆 ${ranked[0].name} Wins!`;
    gameoverSubtitle.textContent = `Champion of Santa's Lanes with ${topScore} points!`;
  }

  gameoverScoresEl.innerHTML = '';
  ranked.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'gameover-row' + (idx === 0 ? ' winner' : '');
    const nameEl = document.createElement('span');
    nameEl.className = 'gameover-name';
    nameEl.textContent = `${idx === 0 ? '🏆 ' : `${idx + 1}. `}${p.name}`;

    const metaEl = document.createElement('div');
    metaEl.className = 'gameover-row-meta';
    const stats = p.scorecard.getStats();
    const statsEl = document.createElement('span');
    statsEl.className = 'gameover-row-stats';
    statsEl.textContent = `${stats.strikes}X · ${stats.spares}/`;
    const ptsEl = document.createElement('span');
    ptsEl.className = 'gameover-pts';
    ptsEl.textContent = String(p.scorecard.getTotalScore());

    metaEl.appendChild(statsEl);
    metaEl.appendChild(ptsEl);
    row.appendChild(nameEl);
    row.appendChild(metaEl);
    gameoverScoresEl.appendChild(row);
  });

  gameoverMpStatus.classList.add('hidden');
  btnGameoverPlayers.textContent = 'Change Mode';
  btnGameoverAgain.textContent = 'Play Again!';
  btnGameoverAgain.disabled = false;

  // Allow solo games to submit to persistent North Pole Leaderboard
  if (ranked.length === 1) {
    gameoverSoloSubmit.classList.remove('hidden');
    const savedName = localStorage.getItem('npb_player_name');
    soloLbNameInput.value = (ranked[0].name && ranked[0].name !== 'Player 1')
      ? ranked[0].name
      : (savedName || ranked[0].name || 'Player 1');
    btnSoloLbSave.disabled = soloScoreSubmitted;
    btnSoloLbSave.textContent = soloScoreSubmitted ? 'Saved!' : 'Save Score';
    if (!soloScoreSubmitted) {
      soloLbStatus.textContent = 'Submit your solo game to the global Top 20!';
      soloLbStatus.className = 'solo-lb-status';
    }
  } else {
    gameoverSoloSubmit.classList.add('hidden');
  }

  gameoverModal.classList.remove('hidden');
}

function beginGameFromSplash() {
  inSplash = false;
  document.body.classList.remove('splash-active');
  worldProps.setSplashBackdropVisible(false);
  startNewGame();
  transitionCameraTo('alley', 1.9);
}

function startNewGame() {
  soloScoreSubmitted = false;
  for (const p of players) p.scorecard.reset();
  activePlayerIdx = 0;
  syncActivePlayerBumpers();
  syncOnlineControlsLock();
  bloodManager.clearAll();
  worldProps.rebuildBuildings();
  elfManager.resetRack();
  if (bowling) bowling.resetBall();
  syncDanceButtonUI();
  renderScorecard();
  if (activeCamMode === 'dynamic') {
    dynamicStage = 'alley';
    transitionCameraTo('alley', 2.4);
  }
}

// Initialize Bowling Controller & Load all GLB Models
async function init() {
  renderScorecard();
  try {
    loadingStatus.textContent = 'Loading elf.glb, trees, outhouse & cottage...';
    await Promise.all([
      elfManager.load((pct) => {
        loadingStatus.textContent = `Loading North Pole models... ${pct}%`;
      }),
      worldProps.loadAll()
    ]);

    initElfFacePortrait();

    bowling = new BowlingController(scene, elfManager, {
      worldProps,
      onLocalThrowLaunch: (params) => {
        if (isOnlineMode() && mpClient.isMyTurn()) {
          mpClient.sendThrow(params);
        }
      },
      onThrowStart: (speed, powerNorm, willSmashBuilding) => {
        markUserActivity();
        if (!isOnlineMode() && allPlayersFinished()) {
          soloScoreSubmitted = false;
          for (const p of players) p.scorecard.reset();
          activePlayerIdx = 0;
          renderScorecard();
        }
        if (elfManager.isDancing) {
          elfManager.stopDanceParty();
          syncDanceButtonUI();
        }
        if (activeCamMode === 'dynamic') {
          if (willSmashBuilding) {
            // Keep camera steady in Alley View so the player sees the whole gutter-jump & building smash!
            dynamicStage = 'alley';
            transitionCameraTo('alley', 3.0);
          } else {
            dynamicStage = 'follow';
            camTransition = null;
          }
        }
        if (isOnlineMode()) {
          updateOnlineTurnBanner();
        }
        const pct = Math.round(powerNorm * 100);
        if (willSmashBuilding) {
          showStatus(`POWER SURGE (${pct}%) — WATCH OUT, BUILDING!`);
        } else if (powerNorm >= 0.9) {
          showStatus(`POWER SURGE (${pct}%) — EXPLOSIVE BALL!`);
        } else {
          showStatus(`Ball launched at ${speed.toFixed(1)} m/s (${pct}%)`);
        }
      },
      onEnterPinDeck: () => {
        if (activeCamMode === 'dynamic' && dynamicStage === 'follow') {
          dynamicStage = 'pins';
          transitionCameraTo('pins', 2.6);
        }
      },
      onBuildingSmashed: (side, center) => {
        // Turn the camera from Alley View toward the exploding building so it stays dead-center even on mobile!
        if (activeCamMode === 'dynamic') {
          dynamicStage = 'alley';
          camTransition = {
            startPos: camera.position.clone(),
            endPos: CAMERA_PRESETS.alley.pos.clone(),
            startTarget: controls.target.clone(),
            endTarget: new THREE.Vector3(center.x * 0.92, Math.max(1.0, center.y * 0.75), center.z),
            t: 0,
            speed: 3.4
          };
        }
      },
      onPinHit: () => {},
      onThrowSettled: ({ pinsKnocked, isGutter, smashedBuilding, smashedBuildingSide, isRemoteThrow }) => {
        if (isOnlineMode()) {
          if (!isRemoteThrow && mpClient.isMyTurn() && mpClient.room) {
            mpClient.sendRollOutcome({
              rollId: mpClient.room.currentRollId,
              knocked: pinsKnocked,
              isGutter,
              smashedBuilding,
              smashedBuildingSide,
              standingMask: elfManager.getStandingMask()
            });
          } else if (pendingRollResult) {
            applyOnlineRollResult(pendingRollResult);
          }
          return;
        }

        const sc = getActiveScorecard();
        const result = sc.recordRoll(pinsKnocked, isGutter);
        const switchedTurn = advanceTurnIfFrameComplete();
        if (switchedTurn) syncActivePlayerBumpers();
        renderScorecard();

        if (smashedBuilding) {
          showStatus(
            result.isStrike
              ? 'BUILDING CRASH STRIKE!! ALL ELVES RAN AWAY!'
              : 'BUILDING CRASH SPARE!! ELVES FLED!'
          );
          setTimeout(() => {
            elfManager.resetRack();
            syncDanceButtonUI();
            if (activeCamMode === 'dynamic') {
              dynamicStage = 'alley';
              transitionCameraTo('alley', 2.0);
            }
            if (switchedTurn) {
              showStatus(`${getActivePlayer().name}'s Turn! Frame ${getActiveScorecard().frameIndex + 1}`);
            }
            bowling.resetBall();
            if (allPlayersFinished()) {
              showGameOverModal();
            }
          }, 1400);
          return;
        }

        if (isGutter) {
          // Gutterball -> Elves dance in humanized sync!
          elfManager.startGutterballDance();
          syncDanceButtonUI();
          setTimeout(() => {
            if (result.needsRackReset) {
              elfManager.resetRack();
              syncDanceButtonUI();
            }
            if (activeCamMode === 'dynamic') {
              dynamicStage = 'alley';
              transitionCameraTo('alley', 2.0);
            }
            if (switchedTurn) {
              showStatus(`${getActivePlayer().name}'s Turn! Frame ${getActiveScorecard().frameIndex + 1}`);
            }
            bowling.resetBall();
            if (allPlayersFinished()) {
              showGameOverModal();
            }
          }, 2600);
          return;
        }

        if (result.isStrike) showStatus('STRIKE!!');
        else if (result.isSpare) showStatus('SPARE!!');
        else if (allPlayersFinished()) {
          const winner = [...players].sort((a, b) => b.scorecard.getTotalScore() - a.scorecard.getTotalScore())[0];
          showStatus(`GAME OVER! ${winner.name} wins with ${winner.scorecard.getTotalScore()}!`);
        }

        if (autoSweep && (elfManager.hasFallenToSweep() || result.needsRackReset)) {
          triggerSweep(result.needsRackReset, () => {
            if (allPlayersFinished()) {
              showGameOverModal();
            }
          });
        } else {
          if (result.needsRackReset) {
            elfManager.resetRack();
            syncDanceButtonUI();
          }
          if (activeCamMode === 'dynamic') {
            dynamicStage = 'alley';
            transitionCameraTo('alley', 2.0);
          }
          bowling.resetBall();
          if (allPlayersFinished()) {
            showGameOverModal();
          }
        }
      }
    });

    loadingOverlay.classList.add('hidden');
    showStatus('10-Pin North Pole Bowling ready! Press SPACE to aim & throw!');
    handleInitialOnlineRouting();
  } catch (err) {
    console.error('Failed to load elf.glb:', err);
    loadingStatus.textContent = `Error loading models/elf.glb: ${err.message}`;
  }
}

function handleInitialOnlineRouting() {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = (params.get('room') || '').trim().toUpperCase();
  const saved = mpClient.getSavedSession();

  if (saved && (!urlRoom || urlRoom === saved.roomCode)) {
    gameMode = 'online';
    mpClient.rejoinSession(saved);
    return;
  }

  if (urlRoom) {
    openOnlineEntry('join', urlRoom);
  }
}

function wireMultiplayerEvents() {
  mpClient.on('connection', ({ status }) => {
    onlineConnectionStatus = status;
    updateOnlineRoomPill();
    syncOnlineControlsLock();
    updateOnlineTurnBanner();
  });

  mpClient.on('room_joined', ({ room }) => {
    gameMode = 'online';
    onlineConnectionStatus = 'connected';
    setUrlRoomCode(room.code);
    btnOnlineSubmit.disabled = false;
    modeSelectModal.classList.add('hidden');
    onlineEntryModal.classList.add('hidden');
    syncPlayersFromOnlineRoom(room);
    renderLobbyModal(room);
    onlineLobbyModal.classList.remove('hidden');
  });

  mpClient.on('room_rejoined', ({ room }) => {
    gameMode = 'online';
    onlineConnectionStatus = 'connected';
    setUrlRoomCode(room.code);
    onlineEntryModal.classList.add('hidden');
    modeSelectModal.classList.add('hidden');
    syncPlayersFromOnlineRoom(room);

    if (room.status === 'lobby') {
      renderLobbyModal(room);
      onlineLobbyModal.classList.remove('hidden');
    } else if (room.status === 'playing') {
      enterAlleyForOnlineMatch(room, false);
    } else if (room.status === 'finished') {
      enterAlleyForOnlineMatch(room, false);
      showOnlineGameOverModal({ room });
    }
  });

  mpClient.on('rejoin_failed', () => {
    gameMode = 'local';
    const urlRoom = (new URLSearchParams(window.location.search).get('room') || '').trim().toUpperCase();
    if (urlRoom) {
      openOnlineEntry('join', urlRoom);
    }
  });

  mpClient.on('room_state', ({ room }) => {
    if (!room) return;
    syncPlayersFromOnlineRoom(room);
    if (room.status === 'lobby') {
      renderLobbyModal(room);
    } else if (room.status === 'finished' && !gameoverModal.classList.contains('hidden')) {
      updateOnlineRematchUI(room);
    }
  });

  mpClient.on('match_started', ({ room }) => {
    if (!room) return;
    enterAlleyForOnlineMatch(room, true);
  });

  mpClient.on('aim_update', (msg) => {
    if (!isOnlineMode() || mpClient.isMyTurn() || !bowling) return;
    bowling.applyRemoteAim(msg);
    if (Number.isFinite(msg.laneX)) {
      lanePosSlider.value = msg.laneX;
      syncLaneThumbUI(msg.laneX);
    }
    updateOnlineTurnBanner();
  });

  mpClient.on('throw', (msg) => {
    if (!isOnlineMode() || mpClient.isMyTurn() || !bowling) return;
    if (typeof msg.bumpers === 'boolean') {
      setBumpers(msg.bumpers);
      bowling.bumpersActive = msg.bumpers;
    }
    if (elfManager.isDancing) {
      elfManager.stopDanceParty();
      syncDanceButtonUI();
    }
    if (Number.isFinite(msg.laneX)) {
      lanePosSlider.value = msg.laneX;
      syncLaneThumbUI(msg.laneX);
    }
    bowling.launchRemoteThrow(msg);
    updateOnlineTurnBanner();
  });

  mpClient.on('roll_result', (msg) => {
    if (!isOnlineMode()) return;
    // If spectator's local throw replay is still rolling/settling, wait for it to finish smoothly
    if (bowling && (bowling.phase === 'rolling' || bowling.phase === 'settling') && bowling.isRemoteThrow) {
      pendingRollResult = msg;
      if (pendingRollSafetyTimer) clearTimeout(pendingRollSafetyTimer);
      pendingRollSafetyTimer = setTimeout(() => {
        if (pendingRollResult) applyOnlineRollResult(pendingRollResult);
      }, 2800);
      return;
    }
    applyOnlineRollResult(msg);
  });

  mpClient.on('match_over', (msg) => {
    if (!isOnlineMode()) return;
    if (sweeper.active || pendingRollResult || (bowling && (bowling.phase === 'rolling' || bowling.phase === 'settling'))) {
      pendingMatchOver = msg;
    } else {
      showOnlineGameOverModal(msg);
    }
  });

  mpClient.on('turn_grace_started', ({ room }) => {
    if (room) syncPlayersFromOnlineRoom(room);
  });

  mpClient.on('turn_forfeited', ({ room }) => {
    if (!room) return;
    elfManager.resetRack();
    syncDanceButtonUI();
    syncPlayersFromOnlineRoom(room);
    if (room.status === 'playing') {
      prepareNextOnlineTurn();
    }
  });

  mpClient.on('player_disconnected', ({ room }) => {
    if (!room) return;
    syncPlayersFromOnlineRoom(room);
    if (room.status === 'lobby') renderLobbyModal(room);
    if (room.status === 'finished') updateOnlineRematchUI(room);
  });

  mpClient.on('player_reconnected', ({ room }) => {
    if (!room) return;
    syncPlayersFromOnlineRoom(room);
    if (room.status === 'lobby') renderLobbyModal(room);
    if (room.status === 'finished') updateOnlineRematchUI(room);
  });

  mpClient.on('player_left', ({ room, wasActive }) => {
    if (!room) return;
    syncPlayersFromOnlineRoom(room);
    if (room.status === 'lobby') {
      renderLobbyModal(room);
    } else if (room.status === 'playing' && wasActive) {
      elfManager.resetRack();
      prepareNextOnlineTurn();
    } else if (room.status === 'finished') {
      updateOnlineRematchUI(room);
    }
  });

  mpClient.on('error', ({ message }) => {
    btnOnlineSubmit.disabled = false;
    if (!onlineEntryModal.classList.contains('hidden')) {
      onlineEntryError.textContent = message || 'Could not join room.';
      onlineEntryError.classList.remove('hidden');
    } else if (!onlineLobbyModal.classList.contains('hidden')) {
      lobbyError.textContent = message || 'Action failed.';
      lobbyError.classList.remove('hidden');
    }
  });

  mpClient.on('socket_error', () => {
    btnOnlineSubmit.disabled = false;
    if (!onlineEntryModal.classList.contains('hidden')) {
      onlineEntryError.textContent = 'Unable to connect to multiplayer server. Try again.';
      onlineEntryError.classList.remove('hidden');
    }
  });
}

// Wire Side Panel, Settings Cog & Wooden Console Controls
function wireUI() {
  // Restore persisted Blood Spatter setting
  const savedBlood = localStorage.getItem('npb_blood_enabled');
  if (savedBlood !== null) {
    const enabled = savedBlood === 'true';
    bloodManager.setEnabled(enabled);
    settingBloodToggle.checked = enabled;
  }

  // Settings Cog Popover
  btnSettingsCog.addEventListener('click', (e) => {
    e.stopPropagation();
    markUserActivity();
    settingsPopover.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (!settingsPopover.classList.contains('hidden')) {
      if (!settingsPopover.contains(e.target) && !btnSettingsCog.contains(e.target)) {
        settingsPopover.classList.add('hidden');
      }
    }
  });

  settingBloodToggle.addEventListener('change', (e) => {
    markUserActivity();
    const enabled = e.target.checked;
    bloodManager.setEnabled(enabled);
    localStorage.setItem('npb_blood_enabled', String(enabled));
    showStatus(enabled ? 'Cartoon Blood Spatter: ON' : 'Cartoon Blood Spatter: OFF');
  });

  settingDyncamToggle.addEventListener('change', (e) => {
    markUserActivity();
    setCameraMode(e.target.checked ? 'dynamic' : 'alley');
  });

  document.getElementById('btn-settings-mop').addEventListener('click', () => {
    markUserActivity();
    bloodManager.clearAll();
    showStatus('Lane mopped spotless!');
  });

  // Credits Modal from Settings
  const closeCreditsModal = () => creditsModal.classList.add('hidden');
  btnSettingsCredits.addEventListener('click', () => {
    markUserActivity();
    settingsPopover.classList.add('hidden');
    creditsModal.classList.remove('hidden');
  });
  btnCloseCredits.addEventListener('click', closeCreditsModal);
  btnCreditsOk.addEventListener('click', closeCreditsModal);
  creditsModal.addEventListener('click', (e) => {
    if (e.target === creditsModal) closeCreditsModal();
  });

  // Close Dev Lab button (re-open anytime with ` backtick key)
  document.getElementById('btn-close-panel').addEventListener('click', () => {
    document.body.classList.add('panel-collapsed');
  });

  lanePosSlider.addEventListener('input', (e) => {
    markUserActivity();
    if (isOnlineMode() && !mpClient.isMyTurn()) return;
    const val = parseFloat(e.target.value);
    syncLaneThumbUI(val);
    if (bowling) bowling.setLaneX(val);
  });
  syncLaneThumbUI(0);

  btnLaunch.addEventListener('click', () => {
    markUserActivity();
    if (isOnlineMode() && !mpClient.isMyTurn()) return;
    if (bowling) bowling.handlePrimaryAction();
  });

  if (btnHudPlayers) {
    btnHudPlayers.addEventListener('click', () => {
      markUserActivity();
      if (isOnlineMode()) {
        // Show lobby/room info modal or mode selector? Open leaderboard or lobby info!
        if (mpClient.room) {
          renderLobbyModal(mpClient.room);
          onlineLobbyModal.classList.remove('hidden');
        }
        return;
      }
      renderPlayersModal();
      playersModal.classList.remove('hidden');
    });
  }

  btnAddPlayer.addEventListener('click', () => {
    if (players.length >= 4) return;
    players.push({
      name: `Player ${players.length + 1}`,
      bumpers: false,
      scorecard: new BowlingScorecard()
    });
    renderPlayersModal();
    renderScorecard();
  });

  // Splash Screen -> Mode Selector (Solo / Online Private Room / Join Room)
  btnSplashStart.addEventListener('click', () => {
    markUserActivity();
    modeSelectModal.classList.remove('hidden');
  });

  btnSplashLeaderboard.addEventListener('click', () => {
    markUserActivity();
    void openLeaderboardModal();
  });

  btnHudLeaderboard.addEventListener('click', () => {
    markUserActivity();
    void openLeaderboardModal();
  });

  // Mode Selector Modal
  btnCloseMode.addEventListener('click', () => modeSelectModal.classList.add('hidden'));
  modeSelectModal.addEventListener('click', (e) => {
    if (e.target === modeSelectModal) modeSelectModal.classList.add('hidden');
  });

  btnModeSolo.addEventListener('click', () => {
    gameMode = 'local';
    players.length = 0;
    const savedName = (localStorage.getItem('npb_player_name') || '').trim();
    players.push({
      name: savedName || 'Player 1',
      bumpers: false,
      scorecard: new BowlingScorecard()
    });
    activePlayerIdx = 0;
    modeSelectModal.classList.add('hidden');
    renderPlayersModal();
    playersModal.classList.remove('hidden');
  });

  btnModeLocalMulti.addEventListener('click', () => {
    gameMode = 'local';
    modeSelectModal.classList.add('hidden');
    playerCountModal.classList.remove('hidden');
  });

  btnModeCreate.addEventListener('click', () => {
    modeSelectModal.classList.add('hidden');
    openOnlineEntry('create');
  });

  btnModeJoin.addEventListener('click', () => {
    modeSelectModal.classList.add('hidden');
    openOnlineEntry('join');
  });

  btnModeLeaderboard.addEventListener('click', () => {
    modeSelectModal.classList.add('hidden');
    void openLeaderboardModal();
  });

  // Online Entry (Create / Join) Modal
  const closeOnlineEntry = () => onlineEntryModal.classList.add('hidden');
  btnCloseOnlineEntry.addEventListener('click', closeOnlineEntry);
  btnOnlineBack.addEventListener('click', () => {
    closeOnlineEntry();
    modeSelectModal.classList.remove('hidden');
  });
  onlineEntryModal.addEventListener('click', (e) => {
    if (e.target === onlineEntryModal) closeOnlineEntry();
  });

  onlineCodeInput.addEventListener('input', (e) => {
    const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    e.target.value = clean;
    onlineEntryError.classList.add('hidden');
    if (clean.length >= 4) {
      void checkRoomCodePreview(clean);
    } else {
      onlineCodeStatus.textContent = '';
      onlineCodeStatus.className = 'online-code-status';
    }
  });

  const submitOnlineEntry = () => {
    const name = onlineNameInput.value.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 16);
    if (!name) {
      onlineEntryError.textContent = 'Please enter a display name (1–16 characters).';
      onlineEntryError.classList.remove('hidden');
      onlineNameInput.focus();
      return;
    }
    localStorage.setItem('npb_player_name', name);
    const bumpers = Boolean(onlineBumpersToggle.checked);
    onlineEntryError.classList.add('hidden');

    if (onlineEntryAction === 'create') {
      btnOnlineSubmit.disabled = true;
      mpClient.createRoom(name, bumpers);
    } else {
      const code = onlineCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
      if (code.length < 4) {
        onlineEntryError.textContent = 'Enter a valid 4–5 character room code.';
        onlineEntryError.classList.remove('hidden');
        onlineCodeInput.focus();
        return;
      }
      btnOnlineSubmit.disabled = true;
      mpClient.joinRoom(code, name, bumpers);
    }
  };

  btnOnlineSubmit.addEventListener('click', submitOnlineEntry);
  onlineNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitOnlineEntry();
  });
  onlineCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitOnlineEntry();
  });

  // Online Lobby Modal
  btnLobbyCopy.addEventListener('click', () => {
    if (mpClient.room) void copyInviteLink(mpClient.room.code, btnLobbyCopy);
  });
  btnMpCopyHud.addEventListener('click', () => {
    if (mpClient.room) void copyInviteLink(mpClient.room.code, btnMpCopyHud);
  });

  btnLobbyStart.addEventListener('click', () => {
    if (!mpClient.isHost()) return;
    mpClient.startMatch();
  });

  const handleLeaveOnlineRoom = () => {
    exitOnlineToSplash();
  };
  btnLobbyLeave.addEventListener('click', handleLeaveOnlineRoom);
  btnMpLeaveHud.addEventListener('click', handleLeaveOnlineRoom);
  btnLobbyClose.addEventListener('click', () => {
    if (mpClient.room && mpClient.room.status === 'playing') {
      onlineLobbyModal.classList.add('hidden');
    } else {
      handleLeaveOnlineRoom();
    }
  });

  // Leaderboard Modal
  const closeLeaderboard = () => leaderboardModal.classList.add('hidden');
  btnCloseLeaderboard.addEventListener('click', closeLeaderboard);
  btnLbCloseOk.addEventListener('click', closeLeaderboard);
  leaderboardModal.addEventListener('click', (e) => {
    if (e.target === leaderboardModal) closeLeaderboard();
  });
  btnLbRefresh.addEventListener('click', () => void openLeaderboardModal());
  lbFilterTabs.querySelectorAll('.lb-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      leaderboardFilter = tab.dataset.lbFilter || 'all';
      lbFilterTabs.querySelectorAll('.lb-tab').forEach((t) => {
        t.classList.toggle('active', t === tab);
      });
      renderLeaderboardRows();
    });
  });

  // Solo Leaderboard Score Submission
  btnSoloLbSave.addEventListener('click', async () => {
    if (soloScoreSubmitted || players.length !== 1) return;
    const rawName = soloLbNameInput.value.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 16);
    if (!rawName) {
      soloLbStatus.textContent = 'Please enter a name (1–16 characters).';
      soloLbStatus.className = 'solo-lb-status error';
      soloLbNameInput.focus();
      return;
    }
    localStorage.setItem('npb_player_name', rawName);
    players[0].name = rawName;
    renderScorecard();

    const sc = players[0].scorecard;
    const stats = sc.getStats();
    btnSoloLbSave.disabled = true;
    btnSoloLbSave.textContent = 'Saving...';
    soloLbStatus.textContent = '';
    soloLbStatus.className = 'solo-lb-status';

    try {
      const res = await mpClient.submitSoloScore({
        playerName: rawName,
        score: sc.getTotalScore(),
        strikes: stats.strikes,
        spares: stats.spares
      });
      soloScoreSubmitted = true;
      btnSoloLbSave.textContent = 'Saved!';
      soloLbStatus.textContent = res.rank
        ? `🏆 Saved to Leaderboard! Ranked #${res.rank} overall!`
        : '🏆 Score submitted to North Pole Leaderboard!';
      soloLbStatus.className = 'solo-lb-status';
    } catch (err) {
      btnSoloLbSave.disabled = false;
      btnSoloLbSave.textContent = 'Save Score';
      soloLbStatus.textContent = err.message || 'Failed to save score.';
      soloLbStatus.className = 'solo-lb-status error';
    }
  });

  btnCloseCount.addEventListener('click', () => {
    playerCountModal.classList.add('hidden');
  });

  playerCountModal.addEventListener('click', (e) => {
    if (e.target === playerCountModal) playerCountModal.classList.add('hidden');
  });

  document.querySelectorAll('.count-card-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const count = parseInt(btn.dataset.count, 10) || 1;
      players.length = 0;
      for (let i = 0; i < count; i++) {
        players.push({
          name: `Player ${i + 1}`,
          bumpers: false,
          scorecard: new BowlingScorecard()
        });
      }
      activePlayerIdx = 0;
      playerCountModal.classList.add('hidden');
      renderPlayersModal();
      playersModal.classList.remove('hidden');
    });
  });

  // Final Score Game-Over Modal Actions
  btnGameoverAgain.addEventListener('click', () => {
    if (isOnlineMode()) {
      mpClient.voteRematch();
      return;
    }
    gameoverModal.classList.add('hidden');
    startNewGame();
  });

  btnGameoverPlayers.addEventListener('click', () => {
    gameoverModal.classList.add('hidden');
    if (isOnlineMode()) {
      exitOnlineToSplash();
      return;
    }
    modeSelectModal.classList.remove('hidden');
  });

  btnGameoverLeaderboard.addEventListener('click', () => {
    void openLeaderboardModal();
  });

  const testGameoverBtn = document.getElementById('btn-test-gameover');
  if (testGameoverBtn) {
    testGameoverBtn.addEventListener('click', () => {
      showGameOverModal();
    });
  }

  const closePlayersModal = () => {
    playersModal.classList.add('hidden');
    if (inSplash) {
      beginGameFromSplash();
    } else {
      syncActivePlayerBumpers();
      renderScorecard();
    }
  };
  btnPlayersDone.addEventListener('click', closePlayersModal);
  btnClosePlayers.addEventListener('click', closePlayersModal);
  playersModal.addEventListener('click', (e) => {
    if (e.target === playersModal) closePlayersModal();
  });

  btnSweep.addEventListener('click', () => {
    markUserActivity();
    triggerSweep(false);
  });

  // Reset orb opens themed confirmation modal (or leaves online match if in online mode)
  const openResetModal = () => {
    markUserActivity();
    if (isOnlineMode()) {
      exitOnlineToSplash();
      return;
    }
    resetModal.classList.remove('hidden');
  };
  const closeResetModal = () => {
    resetModal.classList.add('hidden');
  };
  btnNewGame.addEventListener('click', openResetModal);
  btnCancelReset.addEventListener('click', closeResetModal);
  btnCloseReset.addEventListener('click', closeResetModal);
  resetModal.addEventListener('click', (e) => {
    if (e.target === resetModal) closeResetModal();
  });
  btnConfirmReset.addEventListener('click', () => {
    closeResetModal();
    startNewGame();
  });

  document.getElementById('btn-mop-lane').addEventListener('click', () => {
    markUserActivity();
    bloodManager.clearAll();
    showStatus('Lane mopped spotless!');
  });

  document.getElementById('btn-reset-rack').addEventListener('click', () => {
    markUserActivity();
    elfManager.resetRack();
    if (bowling) bowling.resetBall();
    syncDanceButtonUI();
    showStatus('Pin rack reset!');
  });

  // Hit Mode Grid
  document.querySelectorAll('#hit-mode-grid .mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      markUserActivity();
      const mode = btn.dataset.hitMode;
      elfManager.config.hitMode = mode;
      document.querySelectorAll('#hit-mode-grid .mode-btn').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      if (modeSubtitle) modeSubtitle.textContent = `${HIT_MODE_LABELS[mode]} · 90%+ Explodes!`;
      showStatus(`Hit mode: ${HIT_MODE_LABELS[mode]}`);
    });
  });

  // Blown Back Trim Start Slider
  const trimSlider = document.getElementById('trim-start-slider');
  const trimVal = document.getElementById('trim-start-val');
  trimSlider.addEventListener('input', (e) => {
    markUserActivity();
    const v = parseFloat(e.target.value);
    trimVal.textContent = `${v.toFixed(2)}s`;
    elfManager.rebuildTrimmedBlownBack(v);
  });

  // Bonus Part-Pop Chance Slider
  const shatterSlider = document.getElementById('shatter-chance-slider');
  const shatterVal = document.getElementById('shatter-chance-val');
  shatterSlider.addEventListener('input', (e) => {
    markUserActivity();
    const pct = parseInt(e.target.value, 10);
    shatterVal.textContent = `${pct}%`;
    elfManager.config.shatterChance = pct / 100;
  });

  document.getElementById('part-split-select').addEventListener('change', (e) => {
    markUserActivity();
    elfManager.config.partSplitStyle = e.target.value;
  });

  document.getElementById('auto-sweep-toggle').addEventListener('change', (e) => {
    markUserActivity();
    autoSweep = e.target.checked;
  });

  // Dance Party Controls
  document.getElementById('btn-dance-toggle').addEventListener('click', () => {
    markUserActivity();
    if (elfManager.isDancing) elfManager.stopDanceParty();
    else elfManager.startDanceParty();
    syncDanceButtonUI();
  });

  document.getElementById('dance-mode-select').addEventListener('change', (e) => {
    markUserActivity();
    elfManager.config.danceMode = e.target.value;
    if (elfManager.isDancing) elfManager.startDanceParty();
  });

  const syncJitterSlider = document.getElementById('sync-jitter-slider');
  const syncJitterVal = document.getElementById('sync-jitter-val');
  syncJitterSlider.addEventListener('input', (e) => {
    markUserActivity();
    const ms = parseInt(e.target.value, 10);
    syncJitterVal.textContent = `${ms}ms`;
    elfManager.config.humanSyncJitter = ms / 1000;
  });

  document.getElementById('specific-dance-select').addEventListener('change', (e) => {
    markUserActivity();
    elfManager.config.specificDance = e.target.value;
    if (elfManager.isDancing) elfManager.startDanceParty();
  });

  const idleDanceSlider = document.getElementById('idle-dance-slider');
  const idleDanceVal = document.getElementById('idle-dance-val');
  idleDanceSlider.addEventListener('input', (e) => {
    markUserActivity();
    idleDanceTimeout = parseInt(e.target.value, 10);
    idleDanceVal.textContent = `${idleDanceTimeout}s`;
  });

  document.getElementById('auto-dance-toggle').addEventListener('change', (e) => {
    markUserActivity();
    autoDanceEnabled = e.target.checked;
  });

  // Idle, Wave & Fart Taunt
  document.getElementById('idle-assign-select').addEventListener('change', (e) => {
    markUserActivity();
    elfManager.applyIdleAssignment(e.target.value);
    showStatus(`Idle animations: ${e.target.value}`);
  });

  const waveSlider = document.getElementById('wave-interval-slider');
  const waveVal = document.getElementById('wave-interval-val');
  waveSlider.addEventListener('input', (e) => {
    markUserActivity();
    const sec = parseInt(e.target.value, 10);
    waveVal.textContent = `${sec}s`;
    elfManager.config.waveInterval = sec;
  });

  document.getElementById('btn-wave-now').addEventListener('click', () => {
    markUserActivity();
    if (elfManager.isDancing) {
      elfManager.stopDanceParty();
      syncDanceButtonUI();
    }
    elfManager.triggerRandomWave();
  });

  document.getElementById('btn-fart-taunt').addEventListener('click', () => {
    markUserActivity();
    elfManager.triggerFartTaunt();
    syncDanceButtonUI();
  });

  // Formation, Camera & Physics
  document.getElementById('formation-select').addEventListener('change', (e) => {
    markUserActivity();
    elfManager.resetRack(e.target.value);
    if (bowling) bowling.resetBall();
    syncDanceButtonUI();
    showStatus(`Formation switched to ${e.target.value}`);
  });

  document.querySelectorAll('#camera-grid .mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      markUserActivity();
      setCameraMode(btn.dataset.cam);
    });
  });

  const animSpeedSlider = document.getElementById('anim-speed-slider');
  const animSpeedVal = document.getElementById('anim-speed-val');
  animSpeedSlider.addEventListener('input', (e) => {
    markUserActivity();
    const v = parseFloat(e.target.value);
    animSpeedVal.textContent = `${v.toFixed(2)}x`;
    elfManager.config.animSpeed = v;
  });

  const ballPowerSlider = document.getElementById('ball-power-slider');
  const ballPowerVal = document.getElementById('ball-power-val');
  ballPowerSlider.addEventListener('input', (e) => {
    markUserActivity();
    const v = parseInt(e.target.value, 10);
    ballPowerVal.textContent = `${v} m/s`;
    if (bowling) bowling.maxBallSpeed = v;
  });

  // Quick Sandbox Test Triggers
  document.getElementById('btn-test-hit-one').addEventListener('click', () => {
    markUserActivity();
    const standing = elfManager.elves.filter(
      (e) => e.state === 'standing' || e.state === 'waving' || e.state === 'dancing'
    );
    if (standing.length === 0) {
      showStatus('All elves are down — click Reset Rack!');
      return;
    }
    const target = standing[Math.floor(Math.random() * standing.length)];
    elfManager.hitElf(target, new THREE.Vector3((Math.random() - 0.5) * 3, 0, -14));
  });

  document.getElementById('btn-test-hit-all').addEventListener('click', () => {
    markUserActivity();
    for (const elf of elfManager.elves) {
      if (elf.state === 'standing' || elf.state === 'waving' || elf.state === 'dancing') {
        const spreadX = elf.root.position.x * 3.5 + (Math.random() - 0.5) * 2.5;
        elfManager.hitElf(elf, new THREE.Vector3(spreadX, 0, -15));
      }
    }
    showStatus('STRIKE TEST!');
  });

  document.getElementById('btn-test-shatter-one').addEventListener('click', () => {
    markUserActivity();
    const standing = elfManager.elves.filter(
      (e) => e.state === 'standing' || e.state === 'waving' || e.state === 'dancing'
    );
    if (standing.length === 0) {
      showStatus('No standing elves left — reset the rack!');
      return;
    }
    const target = standing[Math.floor(Math.random() * standing.length)];
    elfManager.hitElf(target, new THREE.Vector3((Math.random() - 0.5) * 3, 0, -15), 'shatter-parts', 1.0);
    showStatus(`SPLAT!! Elf #${target.index + 1} exploded into chunks!`);
  });

  document.getElementById('btn-test-gutter').addEventListener('click', () => {
    markUserActivity();
    elfManager.startGutterballDance();
    syncDanceButtonUI();
  });

  document.getElementById('btn-smash-left').addEventListener('click', () => {
    markUserActivity();
    const b = worldProps.getBuildingTarget('left');
    if (b && !b.smashed) {
      worldProps.smashBuilding('left', b.center.clone().add(new THREE.Vector3(0.8, 0, 0.8)), new THREE.Vector3(-12, 2, -10));
    } else {
      showStatus('Outhouse already smashed! Click Rebuild.');
    }
  });

  document.getElementById('btn-smash-right').addEventListener('click', () => {
    markUserActivity();
    const b = worldProps.getBuildingTarget('right');
    if (b && !b.smashed) {
      worldProps.smashBuilding('right', b.center.clone().add(new THREE.Vector3(-0.8, 0, 0.8)), new THREE.Vector3(12, 2, -10));
    } else {
      showStatus('Cottage already smashed! Click Rebuild.');
    }
  });

  document.getElementById('btn-rebuild-buildings').addEventListener('click', () => {
    markUserActivity();
    worldProps.rebuildBuildings();
    showStatus('Outhouse & Cottage rebuilt!');
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    // Backtick (`) always toggles the hidden Dev Lab Panel!
    if (e.code === 'Backquote' || e.key === '`') {
      e.preventDefault();
      document.body.classList.toggle('panel-collapsed');
      return;
    }

    if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') {
      return;
    }
    if (anyModalOpen() || inSplash) return;
    markUserActivity();

    const canControlOnline = !isOnlineMode() || (mpClient.isMyTurn() && onlineConnectionStatus === 'connected');

    if (e.code === 'Space') {
      e.preventDefault();
      if (canControlOnline && bowling) bowling.handlePrimaryAction();
    } else if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
      if (canControlOnline && bowling) {
        bowling.setLaneX(bowling.laneX - 0.1);
        lanePosSlider.value = bowling.laneX;
        syncLaneThumbUI(bowling.laneX);
      }
    } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
      if (canControlOnline && bowling) {
        bowling.setLaneX(bowling.laneX + 0.1);
        lanePosSlider.value = bowling.laneX;
        syncLaneThumbUI(bowling.laneX);
      }
    } else if (e.code === 'KeyP') {
      if (elfManager.isDancing) elfManager.stopDanceParty();
      else elfManager.startDanceParty();
      syncDanceButtonUI();
    } else if (e.code === 'KeyF') {
      elfManager.triggerFartTaunt();
      syncDanceButtonUI();
    } else if (e.code === 'KeyR') {
      if (!isOnlineMode()) startNewGame();
    } else if (e.code === 'KeyW') {
      if (elfManager.isDancing) {
        elfManager.stopDanceParty();
        syncDanceButtonUI();
      }
      elfManager.triggerRandomWave();
    }
  });

  renderer.domElement.addEventListener('pointerdown', markUserActivity);
}

// HUD Gauge Sync (Curved Aim Arc Reticle + Vertical Power Thermometer)
function updateMetersHUD() {
  if (!bowling) return;

  // Position the glowing crosshair reticle smoothly along the SVG arc (cx=105, cy=146, r=104)
  const normAim = bowling.phase === 'aim'
    ? bowling.aimNormalized
    : (bowling.lockedAimAngle / bowling.maxAimAngle);
  const arcAngleRad = normAim * THREE.MathUtils.degToRad(50);
  const cx = 105 + Math.sin(arcAngleRad) * 104;
  const cy = 146 - Math.cos(arcAngleRad) * 104;
  if (aimCrosshair) {
    aimCrosshair.setAttribute('transform', `translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`);
  }
  if (aimAngleVal) aimAngleVal.textContent = `${bowling.getAimDegrees().toFixed(1)}°`;

  // Vertical thermometer mercury fill
  const pPct = Math.round(bowling.powerNormalized * 100);
  if (powerVal) powerVal.textContent = bowling.phase === 'aim' ? '—' : `${pPct}%${pPct >= 90 ? ' 💥' : ''}`;
  if (powerFill) {
    powerFill.style.height = bowling.phase === 'aim' ? '12%' : `${Math.max(10, pPct)}%`;
  }

  aimMeterBox.classList.toggle('active-step', bowling.phase === 'aim');
  powerMeterBox.classList.toggle('active-step', bowling.phase === 'power');

  const onlineLocked = isOnlineMode() && (!mpClient.isMyTurn() || onlineConnectionStatus !== 'connected');

  if (bowling.phase === 'aim') {
    const sc = getActiveScorecard();
    if (launchStepLabel) launchStepLabel.textContent = `F${sc.frameIndex + 1} · LOCK AIM`;
    btnLaunch.classList.remove('power-phase');
    btnLaunch.disabled = onlineLocked;
  } else if (bowling.phase === 'power') {
    if (launchStepLabel) launchStepLabel.textContent = 'THROW! (90%+ 💥)';
    btnLaunch.classList.add('power-phase');
    btnLaunch.disabled = onlineLocked;
  } else {
    if (launchStepLabel) launchStepLabel.textContent = 'ROLLING...';
    btnLaunch.classList.remove('power-phase');
    btnLaunch.disabled = true;
  }
}

// Render live overhead Picture-in-Picture mini-map inside #minimap-frame
function renderOverheadMinimap() {
  const rect = minimapFrame.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const width = window.innerWidth;
  const height = window.innerHeight;
  const left = Math.floor(rect.left);
  const bottom = Math.floor(height - rect.bottom);
  const w = Math.floor(rect.width);
  const h = Math.floor(rect.height);

  minimapCam.left = -2.1;
  minimapCam.right = 2.1;
  minimapCam.top = 2.4 * (h / w);
  minimapCam.bottom = -2.4 * (h / w);
  minimapCam.updateProjectionMatrix();

  renderer.setScissorTest(true);
  renderer.setViewport(left, bottom, w, h);
  renderer.setScissor(left, bottom, w, h);
  renderer.clearDepth();
  renderer.render(scene, minimapCam);
  renderer.setScissorTest(false);
}

// Main Loop
const clock = new THREE.Clock();
const idleProgressFill = document.getElementById('idle-progress-fill');

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  updateEnvironment(dt, elapsed);
  elfManager.update(dt);
  bloodManager.update(dt);
  fartManager.update(dt);
  worldProps.update(dt);
  if (bowling && !inSplash) {
    bowling.update(dt);
    // Trigger scared screaming reaction when the ball is charging down the lane toward the elves!
    const ballCharging =
      bowling.phase === 'rolling' &&
      !bowling.inGutter &&
      !bowling.jumpedGutter &&
      bowling.ball.position.z < 3.2 &&
      bowling.ball.position.z > PIN_DECK_Z - 1.5;
    elfManager.setIncomingBallPanic(ballCharging);

    // Throttled live aim sync (~18 Hz) when active player is aiming/powering in online mode
    if (
      isOnlineMode() &&
      mpClient.isMyTurn() &&
      onlineConnectionStatus === 'connected' &&
      (bowling.phase === 'aim' || bowling.phase === 'power')
    ) {
      const now = performance.now();
      if (now - lastAimSentAt >= 55) {
        const laneX = Number(bowling.laneX.toFixed(3));
        const aimAngle = Number(bowling.getAimAngleRadians().toFixed(4));
        const powerNormalized = Number(bowling.powerNormalized.toFixed(3));
        const key = `${bowling.phase}|${laneX}|${aimAngle}|${powerNormalized}`;
        if (key !== lastAimPayloadKey) {
          lastAimSentAt = now;
          lastAimPayloadKey = key;
          mpClient.sendAimUpdate({
            laneX,
            aimAngle,
            powerNormalized,
            phase: bowling.phase,
            spin: 0
          });
        }
      }
    }

    // Live disconnect grace-period countdown ticker
    if (isOnlineMode() && mpClient.room && mpClient.room.graceDeadline) {
      const secs = Math.max(0, Math.ceil((mpClient.room.graceDeadline - Date.now()) / 1000));
      if (secs !== lastGraceSecRendered) {
        updateOnlineTurnBanner();
      }
    }
  }

  // Gentle cinematic camera sway + live 3D elf face portrait on Splash Screen
  if (inSplash) {
    if (elfPortrait) elfPortrait.update(dt);
    camera.position.x = CAMERA_PRESETS.splash.pos.x + Math.sin(elapsed * 0.45) * 0.65;
    camera.position.y = CAMERA_PRESETS.splash.pos.y + Math.sin(elapsed * 0.65) * 0.18;
    controls.target.copy(CAMERA_PRESETS.splash.target);
  }

  // Idle auto-dance countdown
  if (
    autoDanceEnabled &&
    bowling &&
    (bowling.phase === 'aim' || bowling.phase === 'power') &&
    !elfManager.isDancing &&
    elfManager.getStandingCount() > 0
  ) {
    idleSeconds += dt;
    const pct = Math.min(100, (idleSeconds / idleDanceTimeout) * 100);
    idleProgressFill.style.width = `${pct}%`;
    if (idleSeconds >= idleDanceTimeout) {
      elfManager.startDanceParty();
      syncDanceButtonUI();
    }
  } else {
    idleProgressFill.style.width = elfManager.isDancing ? '100%' : '0%';
  }

  // Smooth camera transitions & Auto Dynamic follow stage
  if (camTransition) {
    camTransition.t += dt * (camTransition.speed || 2.4);
    const s = Math.min(1, camTransition.t);
    const eased = 1 - Math.pow(1 - s, 3);
    camera.position.lerpVectors(camTransition.startPos, camTransition.endPos, eased);
    controls.target.lerpVectors(camTransition.startTarget, camTransition.endTarget, eased);
    if (s >= 1) camTransition = null;
  } else if (activeCamMode === 'dynamic' && dynamicStage === 'follow' && bowling && bowling.phase === 'rolling') {
    const targetZ = Math.max(PIN_DECK_Z + 4.4, bowling.ball.position.z + 4.4);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetZ, dt * 4.5);
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, bowling.ball.position.x * 0.45, dt * 4.5);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, 2.55, dt * 3.5);
    controls.target.z = THREE.MathUtils.lerp(controls.target.z, bowling.ball.position.z - 3.2, dt * 5.0);
  }

  controls.update();
  updateMetersHUD();

  // Render main viewport
  renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
  renderer.clear();
  renderer.render(scene, camera);

  // Render top-right live overhead mini-map (hidden on splash screen)
  if (!inSplash) {
    renderOverheadMinimap();
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (!inSplash && (activeCamMode === 'pins' || (activeCamMode === 'dynamic' && dynamicStage === 'pins'))) {
    transitionCameraTo('pins', 3.0);
  }
});

wireMultiplayerEvents();
wireUI();
init();
animate();
