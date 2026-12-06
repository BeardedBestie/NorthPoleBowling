import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { LANE_END_Z, LANE_WIDTH, PIN_DECK_Z } from './alleyScene.js';
import { analyzeElfParts, ShatteredPartsManager } from './elfParts.js';
import { loadCachedGLB } from './modelCache.js';

export const IDLE_CLIPS = ['Idle_3', 'Idle_4', 'Idle_7'];
export const DANCE_CLIPS = ['FunnyDancing_02', 'Hip_Hop_Dance_1', 'Hip_Hop_Dance_2'];

const ELF_SCALE = 0.56;
const ELF_RADIUS = 0.24;
// Combined chunk impulse an elf absorbs before it tips (speed in m/s, scaled by chunk size).
// Measured over simulated explosions on this rack: at 9, one exploding elf tips a neighbor
// about 5% of the time, two about 25%, three about 40%, and never more than 2-3 extra elves.
// Lower values turn every explosive throw into a strike (at 3.2, three exploding elves tip three more).
const PART_KNOCK_THRESHOLD = 9;
// Slowest hit at which an elf knocked over by another elf can still topple the next one (see hitElf)
const SECOND_CARRY_MIN_SPEED = 3.5;
// A sliding fallen elf topples standing elves above this speed, passing on this multiple of its own
const SLIDE_KNOCK_MIN_SPEED = 1.8;
const SLIDE_KNOCK_TRANSFER = 1.9;
const ELF_HEIGHT = 1.26;

function getPinPositions(formation) {
  if (formation === 'diamond') {
    // 9-Pin Diamond (1 - 2 - 3 - 2 - 1)
    return [
      { x: 0.0, z: PIN_DECK_Z + 1.48 },
      { x: -0.45, z: PIN_DECK_Z + 0.74 },
      { x: 0.45, z: PIN_DECK_Z + 0.74 },
      { x: -0.90, z: PIN_DECK_Z },
      { x: 0.0, z: PIN_DECK_Z },
      { x: 0.90, z: PIN_DECK_Z },
      { x: -0.45, z: PIN_DECK_Z - 0.74 },
      { x: 0.45, z: PIN_DECK_Z - 0.74 },
      { x: 0.0, z: PIN_DECK_Z - 1.48 }
    ];
  }
  if (formation === 'triangle9') {
    return [
      { x: 0.0, z: PIN_DECK_Z + 1.25 },
      { x: -0.44, z: PIN_DECK_Z + 0.45 },
      { x: 0.44, z: PIN_DECK_Z + 0.45 },
      { x: -0.88, z: PIN_DECK_Z - 0.35 },
      { x: 0.0, z: PIN_DECK_Z - 0.35 },
      { x: 0.88, z: PIN_DECK_Z - 0.35 },
      { x: -0.88, z: PIN_DECK_Z - 1.15 },
      { x: 0.0, z: PIN_DECK_Z - 1.15 },
      { x: 0.88, z: PIN_DECK_Z - 1.15 }
    ];
  }
  // Default: Traditional 10-Pin Bowling Triangle (1 - 2 - 3 - 4)
  return [
    // Row 1 (Pin 1 - Headpin)
    { x: 0.0, z: PIN_DECK_Z + 1.38 },
    // Row 2 (Pins 2, 3)
    { x: -0.37, z: PIN_DECK_Z + 0.68 },
    { x: 0.37, z: PIN_DECK_Z + 0.68 },
    // Row 3 (Pins 4, 5, 6)
    { x: -0.74, z: PIN_DECK_Z - 0.02 },
    { x: 0.0, z: PIN_DECK_Z - 0.02 },
    { x: 0.74, z: PIN_DECK_Z - 0.02 },
    // Row 4 (Pins 7, 8, 9, 10)
    { x: -1.11, z: PIN_DECK_Z - 0.72 },
    { x: -0.37, z: PIN_DECK_Z - 0.72 },
    { x: 0.37, z: PIN_DECK_Z - 0.72 },
    { x: 1.11, z: PIN_DECK_Z - 0.72 }
  ];
}

/**
 * Trims Shot_and_Blown_Back starting at `trimStart` seconds so the initial forward walk
 * is removed, and re-zeros the Hips XZ offset at `trimStart` so the elf blasts straight
 * back from its standing spot without teleporting forward.
 */
export function createTrimmedBlownBackClip(sourceClip, trimStart = 0.73) {
  const safeTrim = Math.max(0, Math.min(trimStart, sourceClip.duration - 0.3));
  const newTracks = [];

  for (const track of sourceClip.tracks) {
    const times = track.times;
    const values = track.values;
    const stride = track.getValueSize();

    // Find first keyframe >= safeTrim
    let startIdx = 0;
    while (startIdx < times.length - 1 && times[startIdx] < safeTrim) {
      startIdx++;
    }

    // Interpolate exact value at safeTrim for smooth start
    const outTimes = [0];
    const outValues = [];

    let baseX = 0;
    let baseZ = 0;
    const isHipsPos = track.name.includes('Hips') && track.name.endsWith('.position');

    const prevIdx = Math.max(0, startIdx - 1);
    const t0 = times[prevIdx];
    const t1 = times[startIdx];
    const alpha = t1 > t0 ? (safeTrim - t0) / (t1 - t0) : 0;

    for (let c = 0; c < stride; c++) {
      const v0 = values[prevIdx * stride + c];
      const v1 = values[startIdx * stride + c];
      const v = v0 + (v1 - v0) * alpha;
      outValues.push(v);
    }

    if (isHipsPos) {
      baseX = outValues[0];
      baseZ = outValues[2];
      outValues[0] = 0;
      outValues[2] = 0;
    }

    for (let i = startIdx; i < times.length; i++) {
      const shiftedT = times[i] - safeTrim;
      if (shiftedT <= 0.0001) continue;
      outTimes.push(shiftedT);
      for (let c = 0; c < stride; c++) {
        let v = values[i * stride + c];
        if (isHipsPos && c === 0) v -= baseX;
        if (isHipsPos && c === 2) v -= baseZ;
        outValues.push(v);
      }
    }

    const TrackCtor = track.constructor;
    newTracks.push(new TrackCtor(track.name, outTimes, outValues));
  }

  return new THREE.AnimationClip(
    'Shot_and_Blown_Back_Trimmed',
    Math.max(0.2, sourceClip.duration - safeTrim),
    newTracks
  );
}

export class ElfPinManager {
  constructor(scene, onStatus, effects = {}) {
    this.scene = scene;
    this.onStatus = onStatus || (() => {});
    this.bloodManager = effects.bloodManager || null;
    this.fartManager = effects.fartManager || null;
    this.crude = true;
    this.audio = effects.audio || null;
    this.elves = [];
    this.clips = {};
    this.sourceModel = null;
    this.partsCatalog = null;
    this.shatteredParts = new ShatteredPartsManager(scene);
    // Flying chunks tip an elf like a clipped pin: depth 2 stops it from starting a new chain or explosion
    this.partHitOptions = {
      elves: this.elves,
      elfRadius: ELF_RADIUS,
      knockThreshold: PART_KNOCK_THRESHOLD,
      onPartImpact: (elf, vel) => this.hitElf(elf, vel, 'physics-pin', 0.45, 2)
    };

    // Lab configuration state
    this.config = {
      hitMode: 'blown-back',        // blown-back | knock-down | falling-down | physics-pin | shatter-parts | chaos-mix
      trimStart: 0.73,
      shatterChance: 0.0,           // bonus shatter chance on normal hits (90%+ power always explodes!)
      powerExplodeThreshold: 0.90,  // 90%+ power explodes elves into chunks + cartoon blood
      partSplitStyle: 'toy',        // toy | islands
      idleAssign: 'mixed',          // mixed | Idle_3 | Idle_4 | Idle_7
      waveInterval: 10,
      danceMode: 'same-humanized',  // same-humanized | same-synced | same-desynced | random-synced | chaos
      humanSyncJitter: 0.16,        // slight realistic variation in seconds (0..0.35s)
      specificDance: 'FunnyDancing_02',
      formation: 'tenpin',          // tenpin | diamond | triangle9
      animSpeed: 1.0
    };

    this.isDancing = false;
    this.waveTimer = 0;
    this.panicActive = false;
    this.pendingChainHits = [];
  }

  async load(onProgress) {
    const gltf = await loadCachedGLB('/models/elf.glb', onProgress);

    this.sourceModel = gltf.scene;
    this.sourceModel.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.isSkinnedMesh) {
          obj.frustumCulled = false;
        }
      }
    });

    // Store all clips by name
    for (const clip of gltf.animations) {
      this.clips[clip.name] = clip;
    }

    // Build trimmed Shot_and_Blown_Back clip
    if (this.clips.Shot_and_Blown_Back) {
      this.clips.Shot_and_Blown_Back_Trimmed = createTrimmedBlownBackClip(
        this.clips.Shot_and_Blown_Back,
        this.config.trimStart
      );
    }

    // Analyze mesh sub-parts once from the template SkinnedMesh
    let templateSkinned = null;
    this.sourceModel.traverse((obj) => {
      if (obj.isSkinnedMesh && !templateSkinned) templateSkinned = obj;
    });
    if (templateSkinned) {
      this.partsCatalog = analyzeElfParts(templateSkinned);
    }

    this.spawnNineElves();
  }

  rebuildTrimmedBlownBack(newTrimStart) {
    this.config.trimStart = newTrimStart;
    if (!this.clips.Shot_and_Blown_Back) return;
    this.clips.Shot_and_Blown_Back_Trimmed = createTrimmedBlownBackClip(
      this.clips.Shot_and_Blown_Back,
      newTrimStart
    );
    // Refresh cached action on each elf
    for (const elf of this.elves) {
      if (elf.actions.Shot_and_Blown_Back_Trimmed) {
        elf.actions.Shot_and_Blown_Back_Trimmed.stop();
        elf.mixer.uncacheAction(elf.actions.Shot_and_Blown_Back_Trimmed.getClip(), elf.model);
      }
      elf.actions.Shot_and_Blown_Back_Trimmed = elf.mixer.clipAction(
        this.clips.Shot_and_Blown_Back_Trimmed
      );
    }
  }

  spawnNineElves() {
    // Clear existing elves
    for (const elf of this.elves) {
      this.scene.remove(elf.root);
    }
    this.elves.length = 0;
    this.shatteredParts.clearAll();

    const positions = getPinPositions(this.config.formation);

    positions.forEach((pos, idx) => {
      const root = new THREE.Group();
      root.position.set(pos.x, 0, pos.z);

      // Pivot group at center-of-mass for clean physics pin tipping
      const pivot = new THREE.Group();
      root.add(pivot);

      const model = SkeletonUtils.clone(this.sourceModel);
      model.scale.setScalar(ELF_SCALE);
      pivot.add(model);

      let skinnedMesh = null;
      const dangleBones = {};
      model.traverse((obj) => {
        if (obj.isSkinnedMesh) {
          obj.frustumCulled = false;
          obj.castShadow = true;
          obj.receiveShadow = true;
          if (!skinnedMesh) skinnedMesh = obj;
        }
        if (obj.isBone) {
          const n = obj.name;
          if (n.endsWith('LeftUpLeg')) dangleBones.leftUpLeg = obj;
          else if (n.endsWith('RightUpLeg')) dangleBones.rightUpLeg = obj;
          else if (n.endsWith('LeftLeg')) dangleBones.leftLeg = obj;
          else if (n.endsWith('RightLeg')) dangleBones.rightLeg = obj;
          else if (n.endsWith('LeftFoot')) dangleBones.leftFoot = obj;
          else if (n.endsWith('RightFoot')) dangleBones.rightFoot = obj;
          else if (n.endsWith('LeftArm')) dangleBones.leftArm = obj;
          else if (n.endsWith('RightArm')) dangleBones.rightArm = obj;
          else if (n.endsWith('LeftForeArm')) dangleBones.leftForeArm = obj;
          else if (n.endsWith('RightForeArm')) dangleBones.rightForeArm = obj;
          else if (n.endsWith('Head')) dangleBones.head = obj;
          else if (n.endsWith('Spine1')) dangleBones.spine1 = obj;
        }
      });

      const mixer = new THREE.AnimationMixer(model);
      const actions = {};
      for (const [name, clip] of Object.entries(this.clips)) {
        actions[name] = mixer.clipAction(clip);
      }

      this.scene.add(root);

      const idleName = this.pickIdleClipName(idx);
      const elf = {
        index: idx,
        partImpulseAccum: 0,
        homePos: new THREE.Vector3(pos.x, 0, pos.z),
        root,
        pivot,
        model,
        skinnedMesh,
        dangleBones,
        liftedByGrabber: false,
        danglePhase: Math.random() * Math.PI * 2,
        panicPhase: Math.random() * Math.PI * 2,
        mixer,
        actions,
        currentAction: null,
        idleName,
        state: 'standing', // standing | waving | dancing | anim-fallen | physics-fallen | shattered | swept
        // Physics pin state
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        tiltQuat: new THREE.Quaternion(),
        // Animation slide momentum
        slideVel: new THREE.Vector3(),
        // Fleeing state (building crash!)
        fleeVel: new THREE.Vector3(),
        // Chaos dance state
        chaosTimer: 0,
        chaosPaused: false,
        chaosDelay: 0,
        // Wave return listener
        waveRemaining: 0
      };

      this.playClip(elf, idleName, { loop: THREE.LoopRepeat, fade: 0, randomPhase: true });
      this.elves.push(elf);
    });
  }

  pickIdleClipName(idx) {
    if (this.config.idleAssign === 'mixed') {
      return IDLE_CLIPS[idx % IDLE_CLIPS.length];
    }
    return this.config.idleAssign;
  }

  applyIdleAssignment(mode) {
    this.config.idleAssign = mode;
    for (const elf of this.elves) {
      elf.idleName = this.pickIdleClipName(elf.index);
      if (elf.state === 'standing') {
        this.playClip(elf, elf.idleName, { loop: THREE.LoopRepeat, fade: 0.3, randomPhase: true });
      }
    }
  }

  playClip(elf, clipName, opts = {}) {
    const {
      loop = THREE.LoopRepeat,
      fade = 0.22,
      clampWhenFinished = false,
      randomPhase = false,
      timeScale = 1.0,
      startTime = null
    } = opts;

    const next = elf.actions[clipName];
    if (!next) return null;

    if (elf.currentAction && elf.currentAction !== next) {
      elf.currentAction.fadeOut(fade);
    }

    next.reset();
    next.setLoop(loop, loop === THREE.LoopOnce ? 1 : Infinity);
    next.clampWhenFinished = clampWhenFinished;
    next.timeScale = timeScale;
    if (startTime !== null) {
      next.time = startTime;
    } else if (randomPhase) {
      next.time = Math.random() * next.getClip().duration;
    }
    next.fadeIn(fade);
    next.play();
    elf.currentAction = next;
    return next;
  }

  // Trigger a random standing elf to wave (Big_Wave_Hello), never while lifted by the head grabber
  triggerRandomWave() {
    const candidates = this.elves.filter((e) => e.state === 'standing' && !e.liftedByGrabber);
    if (candidates.length === 0) return false;

    const elf = candidates[Math.floor(Math.random() * candidates.length)];
    elf.state = 'waving';
    const act = this.playClip(elf, 'Big_Wave_Hello', {
      loop: THREE.LoopOnce,
      fade: 0.25,
      clampWhenFinished: false
    });
    elf.waveRemaining = act ? act.getClip().duration - 0.25 : 4.5;
    // Not on the title screen, where the elves wave in the background
    if (this.audio && !document.body.classList.contains('splash-active')) {
      this.audio.play('miss-laugh-single', { volume: 0.6 });
    }
    this.onStatus(`Elf #${elf.index + 1} waves hello!`);
    return true;
  }

  triggerFartTaunt() {
    // With crudeness off the elves keep it clean and dance instead
    if (!this.crude) {
      this.startGutterballDance();
      return;
    }
    let count = 0;
    const positions = [];
    for (const elf of this.elves) {
      if (elf.state === 'standing' || elf.state === 'waving' || elf.state === 'dancing') {
        elf.state = 'waving';
        const act = this.playClip(elf, 'Smack_Taunt', {
          loop: THREE.LoopOnce,
          fade: 0.2,
          randomPhase: false
        });
        elf.waveRemaining = act ? act.getClip().duration - 0.2 : 4.0;
        positions.push(elf.root.position.clone());
        count++;
      }
    }
    this.isDancing = false;
    if (count > 0) {
      // Wait 2.05s (adjusted for animSpeed) until elves are fully turned around (179°) & bent over (48°)
      const fartDelay = 2.05 / Math.max(0.25, this.config.animSpeed);
      if (this.fartManager) {
        this.fartManager.triggerFartCloud(positions, fartDelay);
      }
      if (this.audio) {
        this.audio.stopDanceMusic();
        this.audio.play('elves-fart', { delay: fartDelay, volume: 0.9 });
        this.audio.play('fart-cloud-start', { delay: fartDelay, volume: 0.7 });
        // The foreground puffs reach full size about a second after the first ones appear
        this.audio.play('fart-cloud-cover', { delay: fartDelay + 0.9, volume: 0.85 });
      }
      this.onStatus('Elves turn around... incoming FART CLOUD!');
    }
  }

  triggerAriseFallen() {
    let count = 0;
    for (const elf of this.elves) {
      if (elf.state === 'anim-fallen' || elf.state === 'physics-fallen') {
        elf.root.position.set(elf.homePos.x, 0, elf.homePos.z);
        elf.root.rotation.set(0, 0, 0);
        elf.pivot.position.set(0, 0, 0);
        elf.pivot.quaternion.identity();
        elf.vel.set(0, 0, 0);
        elf.angVel.set(0, 0, 0);
        elf.slideVel.set(0, 0, 0);
        elf.state = 'waving';
        const act = this.playClip(elf, 'Arise', {
          loop: THREE.LoopOnce,
          fade: 0.12
        });
        elf.waveRemaining = act ? act.getClip().duration - 0.15 : 1.7;
        count++;
      }
    }
    if (count > 0) this.onStatus(`${count} elves arise!`);
  }

  // Gutterball celebration: randomly pick ONE dance, all standing elves do it together
  // with slight realistic start-time & speed variations so it looks human-synced!
  startGutterballDance() {
    const standing = this.elves.filter((e) => e.state === 'standing' || e.state === 'waving' || e.state === 'dancing');
    if (standing.length === 0) return;

    this.isDancing = true;
    const chosenDance = DANCE_CLIPS[Math.floor(Math.random() * DANCE_CLIPS.length)];
    const jitter = this.config.humanSyncJitter;

    for (const elf of standing) {
      elf.state = 'dancing';
      elf.chaosPaused = false;
      elf.chaosDelay = 0;
      const offset = Math.random() * jitter;
      const speedJitter = 0.97 + Math.random() * 0.06;
      this.playClip(elf, chosenDance, {
        loop: THREE.LoopRepeat,
        fade: 0.24,
        startTime: offset,
        timeScale: speedJitter
      });
    }
    if (this.audio) this.audio.startDanceMusic();
    this.onStatus(`GUTTERBALL! Elves mock you with ${chosenDance}!`);
  }

  // Start or restart Dance Party with the selected sync/mix mode
  startDanceParty() {
    this.isDancing = true;
    const standing = this.elves.filter((e) => e.state === 'standing' || e.state === 'waving' || e.state === 'dancing');
    if (standing.length === 0) return;

    const mode = this.config.danceMode;
    const sharedDance = this.config.specificDance;
    const jitter = this.config.humanSyncJitter;

    for (const elf of standing) {
      elf.state = 'dancing';
      elf.chaosPaused = false;

      if (mode === 'same-humanized') {
        elf.chaosDelay = 0;
        this.playClip(elf, sharedDance, {
          loop: THREE.LoopRepeat,
          fade: 0.26,
          startTime: Math.random() * jitter,
          timeScale: 0.97 + Math.random() * 0.06
        });
      } else if (mode === 'same-synced') {
        elf.chaosDelay = 0;
        this.playClip(elf, sharedDance, { loop: THREE.LoopRepeat, fade: 0.28, startTime: 0, timeScale: 1.0 });
      } else if (mode === 'same-desynced') {
        elf.chaosDelay = Math.random() * 1.4;
        this.playClip(elf, sharedDance, { loop: THREE.LoopRepeat, fade: 0.28, randomPhase: true, timeScale: 0.94 + Math.random() * 0.12 });
      } else if (mode === 'random-synced') {
        elf.chaosDelay = 0;
        const pick = DANCE_CLIPS[Math.floor(Math.random() * DANCE_CLIPS.length)];
        this.playClip(elf, pick, { loop: THREE.LoopRepeat, fade: 0.28, startTime: 0, timeScale: 1.0 });
      } else {
        // 'chaos' — random mix, staggered starts, random stops/resumes, some in sync & some not
        elf.chaosDelay = Math.random() * 2.4;
        elf.chaosTimer = 2.5 + Math.random() * 4.5;
        if (elf.chaosDelay < 0.35) {
          const pick = DANCE_CLIPS[Math.floor(Math.random() * DANCE_CLIPS.length)];
          this.playClip(elf, pick, {
            loop: THREE.LoopRepeat,
            fade: 0.25,
            startTime: Math.random() < 0.4 ? 0 : Math.random() * 3.0,
            timeScale: 0.88 + Math.random() * 0.26
          });
          elf.chaosDelay = 0;
        }
      }
    }

    const labelMap = {
      'same-humanized': `Dance Party: ${sharedDance} (Humanized Sync ±${Math.round(jitter * 1000)}ms)`,
      'same-synced': `Dance Party: All ${sharedDance} (Robotic Sync)`,
      'same-desynced': `Dance Party: All ${sharedDance} (Staggered)`,
      'random-synced': 'Dance Party: Random Mix (In Sync)',
      'chaos': 'Dance Party: TOTAL CHAOS!'
    };
    this.onStatus(labelMap[mode] || 'Dance Party!');
  }

  stopDanceParty() {
    if (!this.isDancing) return;
    this.isDancing = false;
    if (this.audio) this.audio.stopDanceMusic();
    for (const elf of this.elves) {
      if (elf.state === 'dancing') {
        elf.state = 'standing';
        elf.chaosDelay = 0;
        elf.chaosPaused = false;
        this.playClip(elf, elf.idleName, { loop: THREE.LoopRepeat, fade: 0.35, randomPhase: true });
      }
    }
  }

  setIncomingBallPanic(active) {
    if (this.audio && active !== this.panicActive) {
      if (active) this.audio.startScream(this.getStandingCount());
      else this.audio.stopScream();
    }
    this.panicActive = active;
  }

  /**
   * When a building crashes, all standing elves panic and sprint off the pin deck
   * using the Running clip — counting all remaining pins as a STRIKE / SPARE!
   */
  triggerElvesFlee(awayFromPos) {
    this.isDancing = false;
    this.panicActive = false;
    const standing = this.getStandingElves();
    for (const elf of standing) {
      elf.state = 'fleeing';
      elf.liftedByGrabber = false;

      // Run outward away from the smashed building & off the pin deck
      const fleeDir = new THREE.Vector3(
        elf.root.position.x - awayFromPos.x,
        0,
        elf.root.position.z - awayFromPos.z
      );
      if (fleeDir.lengthSq() < 0.01) fleeDir.set(Math.random() - 0.5, 0, -1);
      fleeDir.normalize();
      // Add individual panic spread so they scatter naturally
      fleeDir.x += (Math.random() - 0.5) * 0.65;
      fleeDir.z += -0.45 + (Math.random() - 0.5) * 0.5;
      fleeDir.normalize();

      const runSpeed = 4.6 + Math.random() * 1.9;
      elf.fleeVel.copy(fleeDir).multiplyScalar(runSpeed);
      elf.root.rotation.y = Math.atan2(fleeDir.x, fleeDir.z);

      this.playClip(elf, 'Running', {
        loop: THREE.LoopRepeat,
        fade: 0.1,
        randomPhase: true,
        timeScale: 1.2 + Math.random() * 0.35
      });
    }
  }

  /**
   * Apply a hit to a standing elf from a ball or colliding neighbor elf.
   * Propagates realistic bowling-pin domino chain reactions to neighboring elves
   * so pocket hits reliably create strikes and spares!
   */
  hitElf(elf, impactVel, overrideMode = null, powerNormalized = 0, depth = 0) {
    if (
      elf.state === 'anim-fallen' ||
      elf.state === 'physics-fallen' ||
      elf.state === 'shattered' ||
      elf.state === 'fleeing' ||
      elf.state === 'swept'
    ) {
      return;
    }

    // Skill-based bowling-pin chain reactions (requires solid speed & direct alignment).
    // An elf struck by the ball always carries into the aligned elf behind it. Elves knocked over by other
    // elves carry on only some of the time, more often the harder they were hit, and the chain ends after
    // three links: this is what reaches the two back corners, so a strike takes a well-placed, fast ball
    // and is never guaranteed.
    const impactSpeed = impactVel.length();
    const carries =
      depth === 0
        ? impactSpeed > 7.5
        : depth <= 2 && Math.random() < THREE.MathUtils.clamp((impactSpeed - SECOND_CARRY_MIN_SPEED) / 6, 0, 0.9);
    if (carries) {
      const impactDir = new THREE.Vector3(impactVel.x, 0, impactVel.z);
      if (impactDir.lengthSq() > 0.001) impactDir.normalize();
      else impactDir.set(0, 0, -1);

      // Neighbors in the rack stand 0.79 apart
      const reach = 0.86;
      const reachSq = reach * reach;

      for (const other of this.elves) {
        if (other === elf) continue;
        if (other.state !== 'standing' && other.state !== 'waving' && other.state !== 'dancing') continue;

        const dx = other.root.position.x - elf.root.position.x;
        const dz = other.root.position.z - elf.root.position.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > reachSq || distSq < 0.001) continue;

        const dist = Math.sqrt(distSq);
        const toOther = new THREE.Vector3(dx / dist, 0, dz / dist);
        const alignment = toOther.dot(impactDir);

        // Only directly-aligned neighboring pins get clipped by a flying elf
        if (alignment > 0.62) {
          const delay = 0.05 + (dist / reach) * 0.09;
          const transferredSpeed = impactSpeed * (0.38 + alignment * 0.12);
          const chainDir = toOther.clone().multiplyScalar(0.6).addScaledVector(impactDir, 0.4).normalize();
          const chainVel = chainDir.multiplyScalar(transferredSpeed);
          this.pendingChainHits.push({
            elf: other,
            impactVel: chainVel,
            overrideMode,
            powerNormalized: powerNormalized * 0.72,
            depth: depth + 1,
            delay
          });
        }
      }
    }

    let mode = overrideMode || this.config.hitMode;

    // 90%+ power ALWAYS explodes touched elves into chunks & cartoon blood spatter!
    if (!overrideMode && powerNormalized >= this.config.powerExplodeThreshold) {
      mode = 'shatter-parts';
    } else if (!overrideMode && mode !== 'shatter-parts' && this.config.shatterChance > 0) {
      if (Math.random() < this.config.shatterChance) {
        mode = 'shatter-parts';
      }
    }

    if (mode === 'chaos-mix') {
      const pool = ['blown-back', 'knock-down', 'falling-down', 'physics-pin', 'shatter-parts'];
      mode = pool[Math.floor(Math.random() * pool.length)];
    }

    // Face the incoming blow so backwards-fall animations fly away from the ball
    const impactDir = new THREE.Vector3(impactVel.x, 0, impactVel.z);
    if (impactDir.lengthSq() < 0.001) impactDir.set(0, 0, -1);
    impactDir.normalize();
    const faceYaw = Math.atan2(-impactDir.x, -impactDir.z);

    if (mode === 'shatter-parts' && this.partsCatalog && elf.skinnedMesh) {
      elf.state = 'shattered';
      elf.root.visible = false;
      if (this.audio) this.audio.play('elves-explode', { minInterval: 0.3 });
      this.shatteredParts.shatterElf(
        elf.root,
        elf.skinnedMesh,
        this.partsCatalog,
        this.config.partSplitStyle,
        impactVel,
        this.bloodManager,
        elf.index
      );
      return;
    }

    // About half of the elves knocked over grunt, slightly apart and at slightly different pitches
    if (this.audio && Math.random() < 0.5) {
      this.audio.play('elf-oof', {
        volume: 0.8,
        delay: Math.random() * 0.14,
        rate: 0.93 + Math.random() * 0.16
      });
    }

    if (mode === 'physics-pin') {
      elf.state = 'physics-fallen';
      // Freeze animation pose into a stiff bowling pin!
      if (elf.currentAction) {
        elf.currentAction.paused = true;
      }
      // Raise pivot to center of mass so tipping rotates naturally around torso
      elf.pivot.position.y = 0.56;
      elf.model.position.y = -0.56;

      const speed = Math.max(4, impactVel.length());
      elf.vel.set(
        impactDir.x * speed * 0.42 + (Math.random() - 0.5) * 1.4,
        1.1 + Math.min(2.6, speed * 0.14),
        impactDir.z * speed * 0.48
      );
      // Tipping torque axis = cross(up, impactDir)
      const tipAxis = new THREE.Vector3(0, 1, 0).cross(impactDir).normalize();
      const spinMag = 5.5 + Math.min(8, speed * 0.35);
      elf.angVel.set(
        tipAxis.x * spinMag + (Math.random() - 0.5) * 3.0,
        (Math.random() - 0.5) * 5.0,
        tipAxis.z * spinMag + (Math.random() - 0.5) * 3.0
      );
      elf.tiltQuat.identity();
      return;
    }

    // Animation-driven knockdowns
    elf.state = 'anim-fallen';
    elf.root.rotation.y = faceYaw;

    if (mode === 'blown-back') {
      this.playClip(elf, 'Shot_and_Blown_Back_Trimmed', {
        loop: THREE.LoopOnce,
        fade: 0.08,
        clampWhenFinished: true,
        startTime: 0
      });
      elf.slideVel.set(impactDir.x * 1.5, 0, impactDir.z * 1.8);
    } else if (mode === 'knock-down') {
      this.playClip(elf, 'Knock_Down', {
        loop: THREE.LoopOnce,
        fade: 0.08,
        clampWhenFinished: true,
        startTime: 0
      });
      elf.slideVel.set(impactDir.x * 1.2, 0, impactDir.z * 1.4);
    } else {
      // 'falling-down'
      this.playClip(elf, 'falling_down', {
        loop: THREE.LoopOnce,
        fade: 0.08,
        clampWhenFinished: true,
        startTime: 0
      });
      elf.slideVel.set(impactDir.x * 1.0, 0, impactDir.z * 1.2);
    }
  }

  getStandingCount() {
    return this.elves.filter(
      (e) => e.state === 'standing' || e.state === 'waving' || e.state === 'dancing'
    ).length;
  }

  getStandingMask() {
    return this.elves.map(
      (e) => e.state === 'standing' || e.state === 'waving' || e.state === 'dancing'
    );
  }

  reconcileStandingMask(mask) {
    if (!Array.isArray(mask) || mask.length !== this.elves.length) return;
    this.pendingChainHits.length = 0;
    this.shatteredParts.clearAll();
    const positions = getPinPositions(this.config.formation);

    for (let i = 0; i < this.elves.length; i++) {
      const elf = this.elves[i];
      const shouldStand = Boolean(mask[i]);
      const p = positions[i] || elf.homePos;

      if (shouldStand) {
        const alreadyStanding =
          elf.root.visible &&
          (elf.state === 'standing' || elf.state === 'waving' || elf.state === 'dancing');
        if (!alreadyStanding) {
          elf.homePos.set(p.x, 0, p.z);
          elf.root.visible = true;
          elf.grabbedByClaw = false;
          elf.liftedByGrabber = false;
          elf.root.position.set(p.x, 0, p.z);
          elf.root.rotation.set(0, 0, 0);
          elf.pivot.position.set(0, 0, 0);
          elf.pivot.quaternion.identity();
          elf.model.position.set(0, 0, 0);
          elf.vel.set(0, 0, 0);
          elf.angVel.set(0, 0, 0);
          elf.slideVel.set(0, 0, 0);
          elf.tiltQuat.identity();
          elf.state = 'standing';
          elf.idleName = this.pickIdleClipName(i);
          this.playClip(elf, elf.idleName, { loop: THREE.LoopRepeat, fade: 0.12, randomPhase: true });
        }
      } else {
        elf.root.visible = false;
        elf.grabbedByClaw = false;
        elf.liftedByGrabber = false;
        elf.state = 'swept';
      }
    }
  }

  hasFallenToSweep() {
    return (
      this.shatteredParts.parts.length > 0 ||
      this.elves.some(
        (e) => e.state === 'anim-fallen' || e.state === 'physics-fallen' || e.state === 'shattered'
      )
    );
  }

  getStandingElves() {
    return this.elves.filter(
      (e) => e.root.visible && (e.state === 'standing' || e.state === 'waving' || e.state === 'dancing')
    );
  }

  getFallenElvesForClaw() {
    return this.elves.filter(
      (e) => e.root.visible && (e.state === 'anim-fallen' || e.state === 'physics-fallen')
    );
  }

  cancelWavesForLift(standingElves) {
    for (const elf of standingElves) {
      if (elf.state === 'waving') {
        elf.state = 'standing';
        elf.waveRemaining = 0;
        this.playClip(elf, elf.idleName, { loop: THREE.LoopRepeat, fade: 0.12, randomPhase: true });
      }
    }
  }

  pushFallenWithSweeper(sweeperZ, sweepAll = false) {
    this.shatteredParts.pushWithSweeper(sweeperZ);

    for (const elf of this.elves) {
      if (elf.grabbedByClaw || elf.liftedByGrabber) continue;

      // On the second sweep (frame end / full clear), sweep down any remaining standing elves cleanly!
      if (
        sweepAll &&
        elf.root.visible &&
        (elf.state === 'standing' || elf.state === 'waving' || elf.state === 'dancing')
      ) {
        if (elf.root.position.z >= sweeperZ - 0.35 && elf.root.position.z <= sweeperZ + 0.55) {
          this.hitElf(elf, new THREE.Vector3((Math.random() - 0.5) * 1.5, 0, -9.5), 'physics-pin');
        }
      }

      if (elf.state === 'anim-fallen' || elf.state === 'physics-fallen') {
        if (elf.root.position.z >= sweeperZ - 0.35 && elf.root.position.z <= sweeperZ + 1.1) {
          elf.root.position.z = sweeperZ - 0.38;
          elf.vel.z = -5.0;
        }
        if (elf.root.position.z < LANE_END_Z - 0.4) {
          elf.root.visible = false;
          elf.state = 'swept';
        }
      } else if (elf.state === 'shattered') {
        elf.state = 'swept';
      }
    }
  }

  finishSweepCleanup() {
    for (const elf of this.elves) {
      elf.grabbedByClaw = false;
      if (elf.state === 'anim-fallen' || elf.state === 'physics-fallen' || elf.state === 'shattered') {
        elf.root.visible = false;
        elf.state = 'swept';
      }
    }
    this.shatteredParts.clearAll();
  }

  /** Forget chunk impacts from the previous throw so they never add up across throws. */
  resetPartImpulses() {
    for (const elf of this.elves) elf.partImpulseAccum = 0;
  }

  resetRack(newFormation = null) {
    if (newFormation) this.config.formation = newFormation;
    const positions = getPinPositions(this.config.formation);
    if (positions.length !== this.elves.length) {
      this.spawnNineElves();
      return;
    }
    this.isDancing = false;
    this.waveTimer = 0;
    this.pendingChainHits.length = 0;
    this.shatteredParts.clearAll();

    for (let i = 0; i < this.elves.length; i++) {
      const elf = this.elves[i];
      const p = positions[i];
      elf.homePos.set(p.x, 0, p.z);
      elf.root.visible = true;
      elf.grabbedByClaw = false;
      elf.root.position.set(p.x, 0, p.z);
      elf.root.rotation.set(0, 0, 0);
      elf.pivot.position.set(0, 0, 0);
      elf.pivot.quaternion.identity();
      elf.model.position.set(0, 0, 0);
      elf.vel.set(0, 0, 0);
      elf.angVel.set(0, 0, 0);
      elf.slideVel.set(0, 0, 0);
      elf.tiltQuat.identity();
      elf.state = 'standing';
      elf.partImpulseAccum = 0;
      elf.chaosDelay = 0;
      elf.chaosPaused = false;
      elf.idleName = this.pickIdleClipName(i);
      this.playClip(elf, elf.idleName, { loop: THREE.LoopRepeat, fade: 0.15, randomPhase: true });
    }
  }

  update(dt) {
    const animDt = dt * this.config.animSpeed;

    // Process delayed bowling-pin domino chain-reaction hits
    for (let i = this.pendingChainHits.length - 1; i >= 0; i--) {
      const item = this.pendingChainHits[i];
      item.delay -= dt;
      if (item.delay <= 0) {
        this.pendingChainHits.splice(i, 1);
        this.hitElf(item.elf, item.impactVel, item.overrideMode, item.powerNormalized, item.depth);
      }
    }

    // Periodic random wave every waveInterval seconds (paused while any elf is lifted by the pinsetter)
    const anyLifted = this.elves.some((e) => e.liftedByGrabber);
    if (!this.isDancing && !anyLifted && this.getStandingCount() > 0) {
      this.waveTimer += dt;
      if (this.waveTimer >= this.config.waveInterval) {
        this.waveTimer = 0;
        this.triggerRandomWave();
      }
    }

    const halfLane = LANE_WIDTH / 2 + 0.28;
    const gravity = -15.5;
    const tmpDeltaQ = new THREE.Quaternion();
    const tmpAxis = new THREE.Vector3();

    for (const elf of this.elves) {
      if (!elf.root.visible) continue;

      elf.mixer.update(animDt);

      // Procedural scared screaming reaction when the bowling ball is charging toward the pins!
      if (
        this.panicActive &&
        !elf.liftedByGrabber &&
        (elf.state === 'standing' || elf.state === 'waving') &&
        elf.dangleBones
      ) {
        elf.panicPhase += dt * 18.0;
        const flail = Math.sin(elf.panicPhase);
        const flailOpp = Math.sin(elf.panicPhase + Math.PI);
        const b = elf.dangleBones;

        // Throw both arms straight up in the air and wave frantically!
        if (b.leftArm) {
          b.leftArm.rotation.z -= 1.35 + flail * 0.32;
          b.leftArm.rotation.x -= 0.35 + flailOpp * 0.25;
        }
        if (b.rightArm) {
          b.rightArm.rotation.z += 1.35 + flailOpp * 0.32;
          b.rightArm.rotation.x -= 0.35 + flail * 0.25;
        }
        if (b.leftForeArm) b.leftForeArm.rotation.z -= 0.4 + flail * 0.25;
        if (b.rightForeArm) b.rightForeArm.rotation.z += 0.4 + flailOpp * 0.25;

        // Arch spine back & shake head in pure panic!
        if (b.spine1) b.spine1.rotation.x -= 0.22 + Math.abs(flail) * 0.08;
        if (b.head) {
          b.head.rotation.x -= 0.32; // head tilted back screaming
          b.head.rotation.y += Math.sin(elf.panicPhase * 1.35) * 0.34;
        }
      }

      // Procedural dangling/kicking feet animation while suspended by the head grabber!
      if (elf.liftedByGrabber && elf.dangleBones) {
        // Cancel any wave if grabbed mid-wave
        if (elf.state === 'waving') {
          elf.state = 'standing';
          elf.waveRemaining = 0;
          this.playClip(elf, elf.idleName, { loop: THREE.LoopRepeat, fade: 0.1, randomPhase: true });
        }
        elf.danglePhase += dt * 11.5;
        const kick = Math.sin(elf.danglePhase);
        const kickOpp = Math.sin(elf.danglePhase + Math.PI);
        const b = elf.dangleBones;

        if (b.leftUpLeg) b.leftUpLeg.rotation.x += kick * 0.42;
        if (b.rightUpLeg) b.rightUpLeg.rotation.x += kickOpp * 0.42;
        if (b.leftLeg) b.leftLeg.rotation.x += 0.45 + Math.max(0, -kick) * 0.48;
        if (b.rightLeg) b.rightLeg.rotation.x += 0.45 + Math.max(0, -kickOpp) * 0.48;
        if (b.leftFoot) b.leftFoot.rotation.x += 0.35 + Math.sin(elf.danglePhase * 1.4) * 0.3;
        if (b.rightFoot) b.rightFoot.rotation.x += 0.35 + Math.cos(elf.danglePhase * 1.4) * 0.3;
        if (b.leftArm) b.leftArm.rotation.z -= 0.28 + Math.sin(elf.danglePhase * 0.7) * 0.12;
        if (b.rightArm) b.rightArm.rotation.z += 0.28 + Math.cos(elf.danglePhase * 0.7) * 0.12;
      }

      // Wave / Taunt / Arise completion return to idle
      if (elf.state === 'waving') {
        elf.waveRemaining -= animDt;
        if (elf.waveRemaining <= 0) {
          elf.state = 'standing';
          this.playClip(elf, elf.idleName, { loop: THREE.LoopRepeat, fade: 0.3, randomPhase: true });
        }
      }

      // Chaos dance per-elf staggered start, pause, resume, and sync bursts
      if (elf.state === 'dancing' && this.config.danceMode === 'chaos') {
        if (elf.chaosDelay > 0) {
          elf.chaosDelay -= dt;
          if (elf.chaosDelay <= 0) {
            const pick = DANCE_CLIPS[Math.floor(Math.random() * DANCE_CLIPS.length)];
            this.playClip(elf, pick, {
              loop: THREE.LoopRepeat,
              fade: 0.25,
              startTime: Math.random() < 0.35 ? 0 : Math.random() * 3.0,
              timeScale: 0.88 + Math.random() * 0.26
            });
          }
        } else {
          elf.chaosTimer -= dt;
          if (elf.chaosTimer <= 0) {
            if (!elf.chaosPaused && Math.random() < 0.38) {
              // Briefly stop dancing & return to idle
              elf.chaosPaused = true;
              elf.chaosTimer = 0.9 + Math.random() * 1.9;
              this.playClip(elf, elf.idleName, { loop: THREE.LoopRepeat, fade: 0.25, randomPhase: true });
            } else {
              // Resume or switch dance (35% chance to copy a dancing neighbor in sync!)
              elf.chaosPaused = false;
              elf.chaosTimer = 2.8 + Math.random() * 4.5;
              const dancingNeighbors = this.elves.filter(
                (other) => other !== elf && other.state === 'dancing' && !other.chaosPaused && other.currentAction
              );
              if (dancingNeighbors.length > 0 && Math.random() < 0.35) {
                const buddy = dancingNeighbors[Math.floor(Math.random() * dancingNeighbors.length)];
                const buddyClipName = buddy.currentAction.getClip().name;
                this.playClip(elf, buddyClipName, {
                  loop: THREE.LoopRepeat,
                  fade: 0.22,
                  startTime: buddy.currentAction.time,
                  timeScale: buddy.currentAction.timeScale
                });
              } else {
                const pick = DANCE_CLIPS[Math.floor(Math.random() * DANCE_CLIPS.length)];
                this.playClip(elf, pick, {
                  loop: THREE.LoopRepeat,
                  fade: 0.25,
                  randomPhase: true,
                  timeScale: 0.86 + Math.random() * 0.28
                });
              }
            }
          }
        }
      }

      // Fleeing elves sprinting away after a building crash!
      if (elf.state === 'fleeing') {
        elf.root.position.addScaledVector(elf.fleeVel, dt);
        if (Math.abs(elf.root.position.x) > 12 || elf.root.position.z < -22 || elf.root.position.z > 8) {
          elf.root.visible = false;
          elf.state = 'swept';
        }
        continue;
      }

      // Animation-fallen gentle slide momentum
      if (elf.state === 'anim-fallen') {
        if (elf.slideVel.lengthSq() > 0.002) {
          elf.root.position.addScaledVector(elf.slideVel, dt);
          elf.slideVel.multiplyScalar(Math.pow(0.06, dt));

          // An elf shoved along by the ball bowls over any standing elf it slides into
          if (elf.slideVel.lengthSq() > SLIDE_KNOCK_MIN_SPEED * SLIDE_KNOCK_MIN_SPEED) {
            for (const other of this.elves) {
              if (other.state !== 'standing' && other.state !== 'waving' && other.state !== 'dancing') continue;
              const dx = other.root.position.x - elf.root.position.x;
              const dz = other.root.position.z - elf.root.position.z;
              if (dx * dx + dz * dz > (ELF_RADIUS * 1.9) ** 2) continue;
              // Counts as the first link of a chain, so the elf it topples can carry on into its neighbours
              this.hitElf(other, elf.slideVel.clone().multiplyScalar(SLIDE_KNOCK_TRANSFER), null, 0, 1);
              elf.slideVel.multiplyScalar(0.7);
            }
          }
        }
        if (elf.root.position.z < LANE_END_Z - 0.8) {
          elf.root.position.y -= 4.5 * dt;
          if (elf.root.position.y < -2.2) {
            elf.root.visible = false;
            elf.state = 'swept';
          }
        }
      }

      // Rigid-body Physics Pin Fall
      if (elf.state === 'physics-fallen') {
        elf.vel.y += gravity * dt;
        elf.root.position.addScaledVector(elf.vel, dt);

        // Integrate angular velocity into pivot quaternion
        const angSpeed = elf.angVel.length();
        if (angSpeed > 0.001) {
          tmpAxis.copy(elf.angVel).divideScalar(angSpeed);
          tmpDeltaQ.setFromAxisAngle(tmpAxis, angSpeed * dt);
          elf.tiltQuat.premultiply(tmpDeltaQ);
          elf.tiltQuat.normalize();
          elf.pivot.quaternion.copy(elf.tiltQuat);
        }

        const overPit = elf.root.position.z < LANE_END_Z - 0.15;
        // Approximate resting height of a fallen elf cylinder on the lane
        const minY = overPit ? -3.0 : -0.32;

        if (elf.root.position.y < minY) {
          elf.root.position.y = minY;
          if (Math.abs(elf.vel.y) > 0.65) {
            elf.vel.y = -elf.vel.y * 0.36;
            elf.vel.x *= 0.78;
            elf.vel.z *= 0.78;
            elf.angVel.multiplyScalar(0.72);
          } else {
            elf.vel.y = 0;
            elf.vel.x *= Math.pow(0.08, dt);
            elf.vel.z *= Math.pow(0.08, dt);
            elf.angVel.multiplyScalar(Math.pow(0.06, dt));
          }
        }

        // Bounce off lane rails
        if (!overPit && Math.abs(elf.root.position.x) > halfLane) {
          elf.root.position.x = Math.sign(elf.root.position.x) * halfLane;
          elf.vel.x *= -0.45;
        }

        // Pit drop cleanup
        if (elf.root.position.y <= -2.5) {
          elf.root.visible = false;
          elf.state = 'swept';
        }

        // Chain-reaction collisions: falling physics pin knocks over standing neighbors!
        if (elf.vel.lengthSq() > 1.2) {
          for (const other of this.elves) {
            if (other === elf) continue;
            if (other.state === 'standing' || other.state === 'waving' || other.state === 'dancing') {
              const dx = other.root.position.x - elf.root.position.x;
              const dz = other.root.position.z - elf.root.position.z;
              const distSq = dx * dx + dz * dz;
              if (distSq < (ELF_RADIUS * 2.15) ** 2) {
                const chainVel = new THREE.Vector3(dx, 0, dz).normalize().multiplyScalar(Math.max(5.5, elf.vel.length() * 1.4));
                this.hitElf(other, chainVel);
                elf.vel.multiplyScalar(0.65);
              }
            }
          }
        }
      }
    }

    this.shatteredParts.update(dt, this.partHitOptions);
  }
}

export { ELF_RADIUS, ELF_HEIGHT };
