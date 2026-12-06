import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildAlleyScene, PIN_DECK_Z } from './alleyScene.js';
import { ElfPinManager } from './elfManager.js';
import { BowlingController } from './bowlingController.js';
import { BowlingScorecard, QUICK_GAME_FRAMES, normalizeFrames } from './bowlingScorecard.js';
import { CartoonBloodManager, CelebrationManager, FartCloudManager } from './effects.js';
import { WorldPropsManager } from './worldProps.js';
import { MultiplayerClient } from './multiplayerClient.js';
import { AudioManager } from './audioManager.js';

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
const btnNewGame = document.getElementById('btn-new-game');
const btnSettingsCog = document.getElementById('btn-settings-cog');
const settingsPopover = document.getElementById('settings-popover');
const settingCrudeToggle = document.getElementById('setting-crude-toggle');
const playersCrudeToggle = document.getElementById('players-crude-toggle');
const onlineCrudeToggle = document.getElementById('online-crude-toggle');
const onlineCrudeRow = document.getElementById('online-crude-row');
const settingDyncamToggle = document.getElementById('setting-dyncam-toggle');
const settingMusicToggle = document.getElementById('setting-music-toggle');
const settingSfxToggle = document.getElementById('setting-sfx-toggle');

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
const scoreReviewModal = document.getElementById('score-review-modal');
const scoreReviewList = document.getElementById('score-review-list');
const bowlingScorecardEl = document.getElementById('bowling-scorecard');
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
const celebration = new CelebrationManager(scene, camera);
const audio = new AudioManager();
audio.setMusic('splash');
// The grabber lifts the standing elves before the sweep and sets them back down after it
let sweepLiftCount = 0;
sweeper.onPhase = (phase) => {
  if (phase === 'sweep-drop') audio.startSweep();
  else if (phase === 'lower-standing' || phase === 'idle') audio.stopSweep();
  if (sweepLiftCount > 0 && (phase === 'grab-lift' || phase === 'lower-standing')) {
    audio.play(sweepLiftCount === 1 ? 'elf-lift-single' : 'elf-lift-group', { volume: 0.8 });
  }
};
const worldProps = new WorldPropsManager(scene, showStatus);

let inSplash = true;
let elfPortrait = null;

/**
 * Sets up a borderless, floating 3D cutout of ONLY the real elf's full head & pointy hat
 * (body triangles cleanly stripped at the neck!) playing his normal idle animation on the START button.
 */
function initElfFacePortrait() {
  if (elfPortrait) return;
  let canvas = document.getElementById('elf-portrait-canvas');
  if (!canvas || !elfManager.sourceModel) return;
  // A canvas whose WebGL context was released cannot get a new one, so swap in a fresh canvas
  if (canvas.dataset.contextReleased) {
    const fresh = canvas.cloneNode(false);
    delete fresh.dataset.contextReleased;
    canvas.replaceWith(fresh);
    canvas = fresh;
  }
  const ownedGeometries = [];
  const ownedMaterials = [];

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
      ownedGeometries.push(bustGeo);
      if (o.material) {
        const m = Array.isArray(o.material) ? o.material[0].clone() : o.material.clone();
        m.side = THREE.DoubleSide;
        o.material = m;
        ownedMaterials.push(m);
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
    },
    // Release the second WebGL context so gameplay only holds the main one
    dispose() {
      mixer.stopAllAction();
      for (const g of ownedGeometries) g.dispose();
      for (const m of ownedMaterials) m.dispose();
      pRenderer.dispose();
      pRenderer.forceContextLoss();
      canvas.dataset.contextReleased = '1';
    }
  };
}

/** Switches between the splash screen and the alley, and the resources each one needs. */
function setSplashActive(active) {
  inSplash = active;
  document.body.classList.toggle('splash-active', active);
  worldProps.setSplashBackdropVisible(active);
  audio.setMusic(active ? 'splash' : 'game');
  if (active) {
    initElfFacePortrait();
  } else if (elfPortrait) {
    elfPortrait.dispose();
    elfPortrait = null;
  }
}

let toastTimer = null;
function showToast(message, durationMs = 7000) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), durationMs);
}

// Match Type: Quick Bowl (5 frames) or Full Game (10). Chosen in the game mode dialog; applies to the next
// local game or the next online room created. In an online room the host's choice applies to everyone.
let matchFrames = normalizeFrames(localStorage.getItem('npb_match_frames'), QUICK_GAME_FRAMES);

function createLocalPlayer(name) {
  return { name, bumpers: false, consecutiveGutters: 0, scorecard: new BowlingScorecard(matchFrames) };
}

function resetLocalScores() {
  for (const p of players) {
    // A fresh card, so a game started after switching Match Type gets the new length
    p.scorecard = new BowlingScorecard(matchFrames);
    p.consecutiveGutters = 0;
  }
  activePlayerIdx = 0;
  // A solo game can only reach the leaderboard with a session the server issued when it began
  if (!isOnlineMode() && players.length === 1) mpClient.startSoloSession();
  else mpClient.clearSoloSession();
}

// Multiplayer Roster (up to 4 players, each with their own 10-Frame BowlingScorecard & Bumpers toggle!)
const players = [
  createLocalPlayer('Player 1')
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

let leaderboardFrames = matchFrames;

function matchTypeName(frames) {
  return frames === QUICK_GAME_FRAMES ? 'Quick Bowl' : 'Full Game';
}

function setMatchFrames(frames) {
  matchFrames = normalizeFrames(frames, QUICK_GAME_FRAMES);
  localStorage.setItem('npb_match_frames', String(matchFrames));
  syncMatchTypeUI();
}

function syncMatchTypeUI() {
  const sw = document.getElementById('match-type-switch');
  sw.dataset.frames = String(matchFrames);
  sw.querySelectorAll('.match-type-opt').forEach((opt) => {
    opt.setAttribute('aria-checked', String(Number(opt.dataset.frames) === matchFrames));
  });
  document.getElementById('mode-solo-desc').textContent =
    matchFrames === QUICK_GAME_FRAMES ? 'Quick 5-frame single-player bowling' : 'Classic 10-frame single-player bowling';
}

/** The length of the game being played or shown right now. */
function currentGameFrames() {
  return players[0] ? players[0].scorecard.totalFrames : matchFrames;
}

function isOnlineMode() {
  return gameMode === 'online' && mpClient.isInRoom();
}

// Crudeness: cartoon blood, elf farts, and the outhouse elf with its urinal. On unless the player turns it off.
// In an online room the host's choice at creation applies to everyone, whatever their own setting.
const savedCrude = localStorage.getItem('npb_crudeness') ?? localStorage.getItem('npb_blood_enabled');
let crudePref = savedCrude !== 'false';

function isCrude() {
  if (isOnlineMode() && mpClient.room) return mpClient.room.crude !== false;
  return crudePref;
}

function applyCrudeness() {
  const crude = isCrude();
  const lockedByRoom = isOnlineMode() && Boolean(mpClient.room);
  bloodManager.setEnabled(crude);
  worldProps.setCrude(crude);
  if (elfManager) elfManager.crude = crude;
  settingCrudeToggle.checked = crude;
  settingCrudeToggle.disabled = lockedByRoom;
  settingCrudeToggle.title = lockedByRoom ? 'Set by the room host for this match' : '';
  playersCrudeToggle.checked = crudePref;
  onlineCrudeToggle.checked = crudePref;
}

function setCrudePref(flag) {
  crudePref = Boolean(flag);
  localStorage.setItem('npb_crudeness', String(crudePref));
  applyCrudeness();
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

const SVG_NS = 'http://www.w3.org/2000/svg';

/** An icon from the sprite in index.html: 'i-<name>' is a Lucide UI icon, 'x-<name>' a coloured Christmas one. */
function createIcon(id) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', id.startsWith('x-') ? 'ico ico-x' : 'ico');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${id}`);
  svg.appendChild(use);
  return svg;
}

/** Sets an element to an icon followed by text. Does nothing if it already shows exactly that. */
function setIconText(el, iconId, text) {
  if (!el) return;
  const key = `${iconId}|${text}`;
  if (el.dataset.iconText === key && el.childNodes.length > 0) return;
  el.dataset.iconText = key;
  const label = document.createElement('span');
  label.textContent = text;
  el.replaceChildren(createIcon(iconId), label);
}

async function copyInviteLink(code, buttonEl) {
  if (!code) return;
  const link = getRoomInviteUrl(code);
  const originalNodes = buttonEl ? Array.from(buttonEl.childNodes) : [];
  const restore = () => {
    delete buttonEl.dataset.iconText;
    buttonEl.replaceChildren(...originalNodes);
  };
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
      setIconText(buttonEl, 'i-check', buttonEl.id === 'btn-mp-copy-hud' ? '' : 'Copied!');
      setTimeout(() => {
        restore();
      }, 1800);
    }
  } catch {
    if (buttonEl) {
      buttonEl.textContent = code;
      setTimeout(() => {
        restore();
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
    creditsModal,
    scoreReviewModal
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
    setIconText(mpTurnBanner, 'i-refresh-cw', 'Reconnecting to Santa\'s Lanes...');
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
    setIconText(mpTurnBanner, 'i-triangle-alert', `${active.name} disconnected — forfeiting turn in ${secs}s...`);
    return;
  }

  if (mpClient.isMyTurn()) {
    mpTurnBanner.classList.add('your-turn');
    setIconText(mpTurnBanner, 'x-candy-cane', `YOUR TURN — Frame ${frameNum}, Roll ${rollNum}`);
  } else {
    let phaseHint = '';
    if (bowling) {
      if (bowling.phase === 'power') phaseHint = ' · Setting power';
      else if (bowling.phase === 'rolling' || bowling.phase === 'settling') phaseHint = ' · Rolling!';
    }
    setIconText(mpTurnBanner, 'i-eye', `Watching ${active.name}'s turn — Frame ${frameNum}, Roll ${rollNum}${phaseHint}`);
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
  applyCrudeness();
  players.length = 0;
  for (const rp of room.players) {
    const sc = new BowlingScorecard(room.frames);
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
  lobbyStatusText.textContent += ` · ${matchTypeName(room.frames)} (${room.frames} frames)`;
  if (room.crude === false) lobbyStatusText.textContent += ' · Family-friendly room: crudeness is off.';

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
    setIconText(btnLobbyStart, 'i-play', connectedCount < room.minPlayers ? `Need ${room.minPlayers}+ Players` : 'Start Match!');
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
  applyCrudeness();
  setUrlRoomCode(null);
  onlineLobbyModal.classList.add('hidden');
  gameoverModal.classList.add('hidden');
  mpRoomPill.classList.add('hidden');
  mpTurnBanner.classList.add('hidden');
  syncOnlineControlsLock();

  // Restore clean solo player state
  players.length = 0;
  players.push(createLocalPlayer('Player 1'));
  activePlayerIdx = 0;
  syncActivePlayerBumpers();
  renderScorecard();

  setSplashActive(true);
  transitionCameraTo('splash', 1.8);
}

function enterAlleyForOnlineMatch(room, isFreshStart = false) {
  setSplashActive(false);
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
    if (bowling) bowling.clearStrayBalls();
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
  celebrateRoll(msg);

  if (msg.smashedBuilding) {
    setTimeout(() => {
      elfManager.resetRack();
      prepareNextOnlineTurn();
    }, 1300);
    return;
  }

  if (msg.isGutter) {
    if (msg.isDoubleGutter) {
      elfManager.triggerFartTaunt();
      showStatus(isCrude() ? 'DOUBLE GUTTER!! The elves let one rip!' : 'DOUBLE GUTTER!! The elves dance it off!');
    } else {
      elfManager.startGutterballDance();
    }
    setTimeout(() => {
      if (msg.needsRackReset) {
        elfManager.resetRack();
      } else if (msg.standingPins) {
        elfManager.reconcileStandingMask(msg.standingPins);
      }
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
    prepareNextOnlineTurn();
  }
}

function showOnlineGameOverModal(msg) {
  audio.playSting('game-over-fanfare');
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
    setIconText(gameoverTitle, 'i-trophy', 'It\'s a Tie!');
    gameoverSubtitle.textContent = `Top online score: ${topScore} points!`;
  } else {
    setIconText(gameoverTitle, 'i-trophy', `${rankings[0]?.name || 'Bowler'} Wins!`);
    gameoverSubtitle.textContent = `Champion of Room ${room?.code || ''} with ${topScore} points!`;
  }

  gameoverScoresEl.innerHTML = '';
  rankings.forEach((r, idx) => {
    const row = document.createElement('div');
    row.className = 'gameover-row' + (idx === 0 ? ' winner' : '');

    const nameEl = document.createElement('span');
    nameEl.className = 'gameover-name';
    const isMe = r.id === mpClient.playerId;
    const placeName = `${r.name}${isMe ? ' (You)' : ''}`;
    if (idx < 3) {
      setIconText(nameEl, 'i-medal', placeName);
      nameEl.classList.add(`medal-${idx + 1}`);
    } else {
      nameEl.textContent = `${idx + 1}. ${placeName}`;
    }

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

  setIconText(btnGameoverPlayers, 'i-log-out', 'Leave Room');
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
      ? 'Scores recorded to the North Pole Leaderboard! Waiting for another player to rematch.'
      : `Scores recorded to the North Pole Leaderboard! Rematch votes: ${votes}/${connected.length}`;

  if (connected.length < 2) {
    setIconText(btnGameoverAgain, 'i-rotate-ccw', 'Need 2+ Players');
    btnGameoverAgain.disabled = true;
  } else if (myVoted) {
    setIconText(btnGameoverAgain, 'i-rotate-ccw', `Voted Rematch (${votes}/${connected.length})`);
    btnGameoverAgain.disabled = true;
  } else {
    setIconText(btnGameoverAgain, 'i-rotate-ccw', 'Play Again (Rematch)');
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
    leaderboardListEl.innerHTML = `<div class="lb-empty">No ${leaderboardFilter === 'all' ? '' : leaderboardFilter + ' '}scores yet! Finish a ${matchTypeName(leaderboardFrames)} to claim #1!</div>`;
    return;
  }

  leaderboardListEl.innerHTML = '';
  filtered.forEach((entry, idx) => {
    const row = document.createElement('div');
    row.className = 'lb-row' + (idx < 3 ? ' top-3' : '');

    const rankEl = document.createElement('div');
    rankEl.className = 'lb-rank';
    if (idx < 3) {
      rankEl.classList.add(`medal-${idx + 1}`);
      rankEl.title = `#${idx + 1}`;
      rankEl.appendChild(createIcon('i-medal'));
    } else {
      rankEl.textContent = `#${idx + 1}`;
    }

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

async function openLeaderboardModal(frames = leaderboardFrames) {
  leaderboardFrames = normalizeFrames(frames, QUICK_GAME_FRAMES);
  document.querySelectorAll('#lb-board-tabs .lb-tab').forEach((t) => {
    t.classList.toggle('active', Number(t.dataset.lbFrames) === leaderboardFrames);
  });
  leaderboardModal.classList.remove('hidden');
  leaderboardListEl.innerHTML = '<div class="lb-empty">Loading North Pole Leaderboard...</div>';
  const requested = leaderboardFrames;
  try {
    const data = await mpClient.fetchLeaderboard(requested);
    if (requested !== leaderboardFrames) return; // another board was picked while this one loaded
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
    setIconText(onlineEntryTitle, 'x-snow-globe', 'Create Private Room');
    onlineEntrySub.textContent = 'Start a 2–4 player online room and share the invite link.';
    onlineCodeRow.classList.add('hidden');
    onlineCrudeRow.classList.remove('hidden');
    btnOnlineSubmit.textContent = 'Create Room';
  } else {
    setIconText(onlineEntryTitle, 'x-gift', 'Join Online Room');
    onlineEntrySub.textContent = 'Enter a room code and your display name to join the lane.';
    onlineCodeRow.classList.remove('hidden');
    onlineCrudeRow.classList.add('hidden');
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
        onlineCodeStatus.textContent = `Room ${info.code} ready · ${info.playerCount}/${info.maxPlayers} players in lobby · ${matchTypeName(info.frames)} (${info.frames})${info.crude === false ? ' · family-friendly' : ''}`;
        onlineCodeStatus.className = 'online-code-status ok';
      } else if (info.status !== 'lobby') {
        onlineCodeStatus.textContent = `Room ${info.code} is already in progress.`;
        onlineCodeStatus.className = 'online-code-status err';
      } else {
        onlineCodeStatus.textContent = `Room ${info.code} is full (${info.playerCount}/${info.maxPlayers}).`;
        onlineCodeStatus.className = 'online-code-status err';
      }
    } else if (info.status === 429) {
      onlineCodeStatus.textContent = 'Too many checks. Wait a moment and try again.';
      onlineCodeStatus.className = 'online-code-status err';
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
const autoSweep = true;
const idleDanceTimeout = 15;
let idleSeconds = 0;
let activeCamMode = 'dynamic'; // 'dynamic' | 'alley' | 'pins' | 'overhead'
let dynamicStage = 'alley';    // 'alley' | 'follow' | 'pins'
let camTransition = null;

const elfManager = new ElfPinManager(scene, showStatus, { bloodManager, fartManager, audio });

/** Floating letters, confetti and a jingle for a strike or a spare. */
function celebrateRoll({ isStrike, isSpare }) {
  if (!isStrike && !isSpare) return;
  audio.playSting(isStrike ? 'strike-jingle' : 'spare-jingle');
  celebration.show(isStrike ? 'Strike!' : 'Spare!');
}

/** The elves' verdict on a finished roll: laughing at a gutterball or a miss, taunting a single pin. */
function playRollReaction({ pinsKnocked, isGutter, smashedBuilding }) {
  if (smashedBuilding) return;
  const standing = elfManager.getStandingCount();
  if (standing === 0) return;
  if (isGutter) {
    audio.play(standing === 1 ? 'gutter-laugh-single' : 'gutter-laugh-group', { volume: 0.85 });
  } else if (pinsKnocked === 0) {
    audio.play(standing === 1 ? 'miss-laugh-single' : 'miss-laugh-group', { volume: 0.85 });
  } else if (pinsKnocked === 1) {
    audio.play('taunt-all-you-got', { volume: 0.9 });
  }
}
let bowling = null;

function markUserActivity() {
  idleSeconds = 0;
}

function buildFrameCell(f, idx, scorecard) {
  const cell = document.createElement('div');
  cell.className = 'frame-cell' + (idx === scorecard.lastFrame ? ' frame-10' : '') + (idx === scorecard.frameIndex && !scorecard.gameOver ? ' active-frame' : '');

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
  return cell;
}

/**
 * On narrow screens the scorecard only fits a few frames. Keeps the frame being bowled at the right
 * edge with the two frames before it in view; earlier frames scroll off to the left.
 */
function scrollFramesToCurrent(scorecard) {
  if (framesGrid.scrollWidth <= framesGrid.clientWidth) return;
  const currentIdx = Math.min(scorecard.lastFrame, scorecard.frameIndex);
  const current = framesGrid.children[currentIdx];
  if (!current) return;
  const right = current.offsetLeft + current.offsetWidth;
  const first = framesGrid.children[Math.max(0, currentIdx - 2)];
  // Never scroll past the start of the frame two back, even when the window is too narrow for three
  const left = Math.min(Math.max(0, right - framesGrid.clientWidth), first.offsetLeft);
  // Instant: the grid is rebuilt on every render, and a smooth scroll would restart from frame 1 each time
  framesGrid.scrollTo({ left, behavior: 'instant' });
}

/** The enlarged scorecard: every bowler's ten frames at a readable size. */
function renderScoreReview() {
  scoreReviewList.innerHTML = '';
  const online = isOnlineMode();
  players.forEach((p, i) => {
    const block = document.createElement('div');
    block.className = 'score-review-player' + (i === activePlayerIdx && players.length > 1 ? ' is-turn' : '');

    const head = document.createElement('div');
    head.className = 'score-review-head';
    const name = document.createElement('span');
    name.className = 'score-review-name';
    name.textContent = online && p.id === mpClient.playerId ? `${p.name} (You)` : p.name;
    const total = document.createElement('span');
    total.className = 'score-review-total';
    total.textContent = String(p.scorecard.getTotalScore());
    head.append(name, total);
    block.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'score-review-frames';
    grid.style.setProperty('--frame-count', String(p.scorecard.totalFrames - 1));
    p.scorecard.getFrames().forEach((f, idx) => grid.appendChild(buildFrameCell(f, idx, p.scorecard)));
    block.appendChild(grid);
    scoreReviewList.appendChild(block);
  });
}

function openScoreReview() {
  renderScoreReview();
  scoreReviewModal.classList.remove('hidden');
}

/** On phones the trophy and settings buttons sit under the scorecard block instead of beside it. */
function trackHudBottom() {
  const hudTop = document.getElementById('hud-top');
  const update = () => {
    document.documentElement.style.setProperty('--hud-bottom', `${Math.round(hudTop.getBoundingClientRect().bottom)}px`);
  };
  new ResizeObserver(update).observe(hudTop);
  window.addEventListener('resize', update);
  update();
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

  frames.forEach((f, idx) => framesGrid.appendChild(buildFrameCell(f, idx, scorecard)));

  scoreTotalEl.textContent = String(scorecard.getTotalScore());

  scrollFramesToCurrent(scorecard);
  if (!scoreReviewModal.classList.contains('hidden')) renderScoreReview();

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
        const suffix = online && p.id === mpClient.playerId ? ' (You)' : '';
        if (online && p.isHost) setIconText(labelSpan, 'i-crown', `${p.name}${suffix}`);
        else labelSpan.textContent = `${p.name}${suffix}`;
        pill.appendChild(labelSpan);

        if (online) {
          const frameSpan = document.createElement('span');
          frameSpan.className = 'tab-frame-tag';
          frameSpan.textContent = p.scorecard.gameOver ? 'FIN' : `F${Math.min(p.scorecard.totalFrames, p.scorecard.frameIndex + 1)}`;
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
  sweepLiftCount = standingToProtect.length;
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
      if (bowling) bowling.pushBallWithSweeper(z);
      bloodManager.smearWithSweeper(z);
    },
    () => {
      elfManager.finishSweepCleanup();
      if (needsRackReset || elfManager.getStandingCount() === 0) {
        elfManager.resetRack();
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
  audio.playSting('game-over-fanfare');

  const ranked = [...players].sort(
    (a, b) => b.scorecard.getTotalScore() - a.scorecard.getTotalScore()
  );
  const topScore = ranked[0].scorecard.getTotalScore();
  const tied = ranked.length > 1 && ranked[1].scorecard.getTotalScore() === topScore;

  if (ranked.length === 1) {
    setIconText(gameoverTitle, 'x-north-star', 'Final Score!');
    gameoverSubtitle.textContent = `${ranked[0].name} finished with ${topScore} points!`;
  } else if (tied) {
    setIconText(gameoverTitle, 'i-trophy', 'It\'s a Tie!');
    gameoverSubtitle.textContent = `Top score: ${topScore} points!`;
  } else {
    setIconText(gameoverTitle, 'i-trophy', `${ranked[0].name} Wins!`);
    gameoverSubtitle.textContent = `Champion of Santa's Lanes with ${topScore} points!`;
  }

  gameoverScoresEl.innerHTML = '';
  ranked.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'gameover-row' + (idx === 0 ? ' winner' : '');
    const nameEl = document.createElement('span');
    nameEl.className = 'gameover-name';
    if (idx === 0) setIconText(nameEl, 'i-trophy', p.name);
    else nameEl.textContent = `${idx + 1}. ${p.name}`;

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
  setIconText(btnGameoverPlayers, 'i-users', 'Change Mode');
  setIconText(btnGameoverAgain, 'i-rotate-ccw', 'Play Again!');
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
  setSplashActive(false);
  startNewGame();
  transitionCameraTo('alley', 1.9);
}

function startNewGame() {
  soloScoreSubmitted = false;
  resetLocalScores();
  syncActivePlayerBumpers();
  syncOnlineControlsLock();
  bloodManager.clearAll();
  worldProps.rebuildBuildings();
  if (bowling) bowling.clearStrayBalls();
  elfManager.resetRack();
  if (bowling) bowling.resetBall();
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
    // The models are in: now the remaining sounds can download, and the server can wake up
    audio.loadRemaining();
    mpClient.warmUp();

    bowling = new BowlingController(scene, elfManager, {
      worldProps,
      onLocalThrowLaunch: (params) => {
        if (isOnlineMode() && mpClient.isMyTurn()) {
          mpClient.sendThrow(params);
        }
      },
      onThrowStart: (speed, powerNorm, willSmashBuilding) => {
        markUserActivity();
        audio.startBallRoll(powerNorm);
        elfManager.resetPartImpulses();
        // The session request at game start can fail (offline, cold start): retry before the first roll counts
        if (
          !isOnlineMode() &&
          players.length === 1 &&
          players[0].scorecard.rolls.length === 0 &&
          !mpClient.hasSoloSession()
        ) {
          mpClient.startSoloSession();
        }
        if (!isOnlineMode() && allPlayersFinished()) {
          soloScoreSubmitted = false;
          resetLocalScores();
          renderScorecard();
        }
        if (elfManager.isDancing) {
          elfManager.stopDanceParty();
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
        audio.play(side === 'left' ? 'outhouse-destroyed' : 'cottage-destroyed');
        audio.play('elves-run-for-it', { delay: 0.25, volume: 0.9 });
        // The elf caught inside the outhouse screams as it bolts for the trees
        if (side === 'left' && isCrude()) audio.play('elf-scream-single', { volume: 0.85 });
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
      onPinHit: () => audio.ballHitElves(bowling.lastLaunchPower),
      onThrowSettled: ({ pinsKnocked, isGutter, smashedBuilding, smashedBuildingSide, isRemoteThrow }) => {
        playRollReaction({ pinsKnocked, isGutter, smashedBuilding });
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

        // Capture the bowler before the turn advances so the gutter streak lands on the right player
        const actingPlayer = getActivePlayer();
        const result = actingPlayer.scorecard.recordRoll(pinsKnocked, isGutter);
        actingPlayer.consecutiveGutters = isGutter ? (actingPlayer.consecutiveGutters || 0) + 1 : 0;
        const switchedTurn = advanceTurnIfFrameComplete();
        if (switchedTurn) syncActivePlayerBumpers();
        celebrateRoll(result);
        renderScorecard();

        if (smashedBuilding) {
          showStatus(
            result.isStrike
              ? 'BUILDING CRASH STRIKE!! ALL ELVES RAN AWAY!'
              : 'BUILDING CRASH SPARE!! ELVES FLED!'
          );
          setTimeout(() => {
            elfManager.resetRack();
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
          // First gutterball: elves dance in humanized sync. Two or more in a row: they let one rip.
          if (actingPlayer.consecutiveGutters >= 2) {
            elfManager.triggerFartTaunt();
            showStatus(isCrude() ? 'DOUBLE GUTTER!! The elves let one rip!' : 'DOUBLE GUTTER!! The elves dance it off!');
          } else {
            elfManager.startGutterballDance();
          }
          setTimeout(() => {
            if (result.needsRackReset) {
              elfManager.resetRack();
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
    // While the player is on the title screen, get ahead of the first-throw and first-shatter stutters
    const warmUpGraphics = () => {
      elfManager.shatteredParts.warmUp(renderer);
      void worldProps.warmUp(renderer, camera);
    };
    if ('requestIdleCallback' in window) requestIdleCallback(warmUpGraphics, { timeout: 3000 });
    else setTimeout(warmUpGraphics, 800);
    // Dev-only handle for driving the game from the browser console
    if (import.meta.env.DEV) window.__npb = { bowling, audio, elfManager, worldProps, celebration, camera, controls, players, renderScorecard };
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

  mpClient.on('rejoin_failed', ({ code }) => {
    if (code === 'ROOM_NOT_FOUND') {
      // Rooms live in server memory, so a restart or a long idle period ends them
      const wasInAlley = !inSplash;
      setUrlRoomCode(null);
      if (wasInAlley) exitOnlineToSplash();
      else gameMode = 'local';
      applyCrudeness();
      showToast('The game server restarted or the room expired—create a new room to play again.');
      return;
    }
    gameMode = 'local';
    applyCrudeness();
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

// Wire Settings Cog & Wooden Console Controls
/** Chimes when a new bowler is up: every change in pass-and-play, only your own turn online. */
let lastTurnKey = null;
let lastBallPhase = null;
function updateTurnAndAimSounds() {
  const phase = bowling.phase;
  if (lastBallPhase === 'aim' && phase === 'power') audio.play('ui-aim-lock', { volume: 0.6 });
  lastBallPhase = phase;

  if (phase !== 'aim') return;
  let turnKey = null;
  if (isOnlineMode()) turnKey = mpClient.isMyTurn() ? 'mine' : 'theirs';
  else if (players.length > 1) turnKey = `local-${activePlayerIdx}`;
  if (turnKey === lastTurnKey) return;
  lastTurnKey = turnKey;
  if (turnKey && turnKey !== 'theirs') audio.play('ui-turn-chime', { volume: 0.55 });
}

function wireUI() {
  // One click sound for every button and switch. The throw button and Start Game have their own sounds.
  document.addEventListener('click', (e) => {
    const control = e.target.closest('button, input[type="checkbox"], [role="button"]');
    if (!control || control === btnLaunch || control === btnSplashStart) return;
    audio.play('ui-click', { volume: 0.5 });
  });

  applyCrudeness();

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

  settingCrudeToggle.addEventListener('change', (e) => {
    markUserActivity();
    setCrudePref(e.target.checked);
    showStatus(crudePref ? 'Crudeness: ON' : 'Crudeness: OFF — squeaky clean bowling');
  });
  playersCrudeToggle.addEventListener('change', (e) => setCrudePref(e.target.checked));
  onlineCrudeToggle.addEventListener('change', (e) => setCrudePref(e.target.checked));

  settingMusicToggle.checked = audio.musicEnabled;
  settingMusicToggle.addEventListener('change', (e) => {
    markUserActivity();
    audio.setMusicEnabled(e.target.checked);
  });
  settingSfxToggle.checked = audio.sfxEnabled;
  settingSfxToggle.addEventListener('change', (e) => {
    markUserActivity();
    audio.setSfxEnabled(e.target.checked);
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

  // Match Type switch in the game mode dialog
  syncMatchTypeUI();
  document.querySelectorAll('#match-type-switch .match-type-opt').forEach((opt) => {
    opt.addEventListener('click', () => setMatchFrames(Number(opt.dataset.frames)));
  });

  // One-time welcome screen. Closing it is a tap, which is what lets the title music start.
  const welcomeModal = document.getElementById('welcome-modal');
  if (localStorage.getItem('npb_welcome_seen') !== 'true') welcomeModal.classList.remove('hidden');
  document.getElementById('btn-welcome-ok').addEventListener('click', () => {
    localStorage.setItem('npb_welcome_seen', 'true');
    welcomeModal.classList.add('hidden');
  });

  // Credits Modal from Settings
  // Tap or click the scorecard to review the whole game at a readable size
  const closeScoreReview = () => scoreReviewModal.classList.add('hidden');
  bowlingScorecardEl.addEventListener('click', () => {
    markUserActivity();
    openScoreReview();
  });
  bowlingScorecardEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      openScoreReview();
    }
  });
  document.getElementById('btn-close-score-review').addEventListener('click', closeScoreReview);
  scoreReviewModal.addEventListener('click', (e) => {
    if (e.target === scoreReviewModal) closeScoreReview();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeScoreReview();
  });
  trackHudBottom();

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
    players.push(createLocalPlayer(`Player ${players.length + 1}`));
    renderPlayersModal();
    renderScorecard();
  });

  // Splash Screen -> Mode Selector (Solo / Online Private Room / Join Room)
  btnSplashStart.addEventListener('click', () => {
    markUserActivity();
    audio.playSting('start-game-jingle', 0.6);
    modeSelectModal.classList.remove('hidden');
  });

  btnSplashLeaderboard.addEventListener('click', () => {
    markUserActivity();
    void openLeaderboardModal(inSplash ? matchFrames : currentGameFrames());
  });

  btnHudLeaderboard.addEventListener('click', () => {
    markUserActivity();
    void openLeaderboardModal(inSplash ? matchFrames : currentGameFrames());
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
    players.push(createLocalPlayer(savedName || 'Player 1'));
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
    void openLeaderboardModal(inSplash ? matchFrames : currentGameFrames());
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
      mpClient.createRoom(name, bumpers, crudePref, matchFrames);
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
  document.querySelectorAll('#lb-board-tabs .lb-tab').forEach((tab) => {
    tab.addEventListener('click', () => void openLeaderboardModal(Number(tab.dataset.lbFrames)));
  });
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

    btnSoloLbSave.disabled = true;
    btnSoloLbSave.textContent = 'Saving...';
    soloLbStatus.textContent = '';
    soloLbStatus.className = 'solo-lb-status';

    try {
      const res = await mpClient.submitSoloScore({
        playerName: rawName,
        rolls: players[0].scorecard.rolls,
        frames: players[0].scorecard.totalFrames
      });
      soloScoreSubmitted = true;
      btnSoloLbSave.textContent = 'Saved!';
      soloLbStatus.textContent = res.rank
        ? `Saved to Leaderboard! Ranked #${res.rank} overall!`
        : 'Score submitted to North Pole Leaderboard!';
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
        players.push(createLocalPlayer(`Player ${i + 1}`));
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
    void openLeaderboardModal(inSplash ? matchFrames : currentGameFrames());
  });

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

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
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
    } else if (e.code === 'KeyF') {
      elfManager.triggerFartTaunt();
    } else if (e.code === 'KeyR') {
      if (!isOnlineMode()) startNewGame();
    } else if (e.code === 'KeyW') {
      if (elfManager.isDancing) {
        elfManager.stopDanceParty();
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
  if (powerVal) powerVal.textContent = bowling.phase === 'aim' ? '—' : `${pPct}%${pPct >= 90 ? '!' : ''}`;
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
    if (launchStepLabel) launchStepLabel.textContent = 'THROW! (90%+ SMASH)';
    btnLaunch.classList.add('power-phase');
    btnLaunch.disabled = onlineLocked;
  } else {
    if (launchStepLabel) launchStepLabel.textContent = 'ROLLING...';
    btnLaunch.classList.remove('power-phase');
    btnLaunch.disabled = true;
  }
}

// The mini-map's on-screen box is measured only when it can change (resize, show/hide),
// never per frame, so rendering does not force a layout pass.
let minimapRect = null;
function updateMinimapRect() {
  const rect = minimapFrame.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    minimapRect = null;
    return;
  }
  const w = Math.floor(rect.width);
  const h = Math.floor(rect.height);
  minimapRect = {
    left: Math.floor(rect.left),
    bottom: Math.floor(window.innerHeight - rect.bottom),
    w,
    h
  };
  minimapCam.left = -2.1;
  minimapCam.right = 2.1;
  minimapCam.top = 2.4 * (h / w);
  minimapCam.bottom = -2.4 * (h / w);
  minimapCam.updateProjectionMatrix();
}
if ('ResizeObserver' in window) {
  new ResizeObserver(updateMinimapRect).observe(minimapFrame);
}

// Render live overhead Picture-in-Picture mini-map inside #minimap-frame
function renderOverheadMinimap() {
  if (!minimapRect) return;
  const { left, bottom, w, h } = minimapRect;

  renderer.setScissorTest(true);
  renderer.setViewport(left, bottom, w, h);
  renderer.setScissor(left, bottom, w, h);
  renderer.clearDepth();
  // The main pass already rendered this frame's shadow maps: reuse them
  renderer.shadowMap.autoUpdate = false;
  renderer.render(scene, minimapCam);
  renderer.shadowMap.autoUpdate = true;
  renderer.setScissorTest(false);
}

// Main Loop
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  updateEnvironment(dt, elapsed);
  elfManager.update(dt);
  bloodManager.update(dt);
  fartManager.update(dt);
  celebration.update(dt);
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
    // The rolling rumble ends when the ball drops in the gutter, leaves the lane or stops
    if (bowling.phase !== 'rolling' || bowling.inGutter || bowling.jumpedGutter) audio.stopBallRoll();
    updateTurnAndAimSounds();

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
    bowling &&
    (bowling.phase === 'aim' || bowling.phase === 'power') &&
    !elfManager.isDancing &&
    elfManager.getStandingCount() > 0
  ) {
    idleSeconds += dt;
    if (idleSeconds >= idleDanceTimeout) {
      elfManager.startDanceParty();
    }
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
  updateMinimapRect();
  if (!inSplash && (activeCamMode === 'pins' || (activeCamMode === 'dynamic' && dynamicStage === 'pins'))) {
    transitionCameraTo('pins', 3.0);
  }
});

// Development-only handle for poking at the game from the browser console; stripped from production builds
if (import.meta.env.DEV) {
  window.__npb = {
    elfManager,
    worldProps,
    scene,
    renderer,
    players,
    mpClient,
    get bowling() {
      return bowling;
    }
  };
}

wireMultiplayerEvents();
wireUI();
init();
animate();
