import * as THREE from 'three';
import { LANE_END_Z, LANE_START_Z, LANE_WIDTH } from './alleyScene.js';
import { ELF_RADIUS } from './elfManager.js';

export const BALL_RADIUS = 0.24;

function createBowlingBallTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Deep glossy festive crimson swirl
  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, '#a4161a');
  grad.addColorStop(0.35, '#e63946');
  grad.addColorStop(0.55, '#ffd166');
  grad.addColorStop(0.75, '#c81d32');
  grad.addColorStop(1, '#800f2f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle peppermint ribbon bands
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 14;
  for (let i = -256; i < 768; i += 96) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.bezierCurveTo(i + 80, 90, i + 20, 170, i + 120, 256);
    ctx.stroke();
  }

  // Three dark bowling finger holes
  ctx.fillStyle = '#12080a';
  const holes = [[248, 92, 13], [280, 92, 13], [264, 138, 16]];
  for (const [x, y, r] of holes) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class BowlingController {
  constructor(scene, elfManager, callbacks = {}) {
    this.scene = scene;
    this.elfManager = elfManager;
    this.worldProps = callbacks.worldProps || null;
    this.onThrowStart = callbacks.onThrowStart || (() => {});
    this.onLocalThrowLaunch = callbacks.onLocalThrowLaunch || (() => {});
    this.onEnterPinDeck = callbacks.onEnterPinDeck || (() => {});
    this.onBuildingSmashed = callbacks.onBuildingSmashed || (() => {});
    this.onThrowSettled = callbacks.onThrowSettled || (() => {});
    this.onPinHit = callbacks.onPinHit || (() => {});

    // Ball mesh
    const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 32, 24);
    const ballMat = new THREE.MeshStandardMaterial({
      map: createBowlingBallTexture(),
      roughness: 0.16,
      metalness: 0.25
    });
    this.ball = new THREE.Mesh(ballGeo, ballMat);
    this.ball.castShadow = true;
    this.ball.receiveShadow = true;
    this.scene.add(this.ball);

    // 3D Flat Aim Guide Line + Crisp Directional Arrowhead lying flat on the lane
    this.aimGroup = new THREE.Group();
    const lineGeo = new THREE.PlaneGeometry(0.11, 5.2);
    const lineMat = new THREE.MeshBasicMaterial({
      color: '#ffd166',
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide
    });
    const lineMesh = new THREE.Mesh(lineGeo, lineMat);
    lineMesh.rotation.x = -Math.PI / 2;
    lineMesh.position.set(0, 0.026, -2.85);
    this.aimGroup.add(lineMesh);

    // Flat directional arrowhead shape pointing straight along local -Z
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.56);       // tip pointing forward
    arrowShape.lineTo(-0.28, -0.05);  // left wing
    arrowShape.lineTo(0, 0.10);       // inner notch
    arrowShape.lineTo(0.28, -0.05);   // right wing
    arrowShape.closePath();
    const tipGeo = new THREE.ShapeGeometry(arrowShape);
    const tipMat = new THREE.MeshBasicMaterial({
      color: '#ffd166',
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide
    });
    const tipMesh = new THREE.Mesh(tipGeo, tipMat);
    // Rotate -90 deg on X so local +Y maps to -Z (forward down the lane!)
    tipMesh.rotation.x = -Math.PI / 2;
    tipMesh.position.set(0, 0.028, -5.45);
    this.aimGroup.add(tipMesh);
    this.scene.add(this.aimGroup);

    // State machine: 'aim' -> 'power' -> 'rolling' -> 'settling'
    this.phase = 'aim';
    this.laneX = 0;
    this.aimPhaseT = 0;
    this.aimNormalized = 0;      // -1 .. +1
    this.lockedAimAngle = 0;     // radians
    this.maxAimAngle = THREE.MathUtils.degToRad(14);

    this.powerPhaseT = 0;
    this.powerNormalized = 0.5;  // 0 .. 1
    this.maxBallSpeed = 18;      // configurable in lab

    // Physics state
    this.vel = new THREE.Vector3();
    this.bumpersActive = false;
    this.inGutter = false;
    this.jumpedGutter = false;
    this.targetBuildingSide = null;
    this.smashedBuildingThisThrow = false;
    this.settleTimer = 0;
    this.hitElvesThisThrow = new Set();
    this.lastLaunchPower = 0;
    this.standingBeforeThrow = 10;
    this.enteredPinDeck = false;
    this.remoteControlled = false;
    this.isRemoteThrow = false;
    this.remoteTarget = {
      laneX: 0,
      aimAngle: 0,
      powerNormalized: 0.5,
      phase: 'aim'
    };

    this.resetBall();
  }

  setRemoteControlled(remote) {
    this.remoteControlled = Boolean(remote);
  }

  setLaneX(x, fromRemote = false) {
    if (this.remoteControlled && !fromRemote) return;
    this.laneX = THREE.MathUtils.clamp(x, -1.1, 1.1);
    if (this.phase === 'aim' || this.phase === 'power') {
      this.ball.position.x = this.laneX;
      this.aimGroup.position.x = this.laneX;
    }
  }

  applyRemoteAim({ laneX, aimAngle, powerNormalized, phase }) {
    if (Number.isFinite(laneX)) {
      this.remoteTarget.laneX = THREE.MathUtils.clamp(laneX, -1.1, 1.1);
    }
    if (Number.isFinite(aimAngle)) {
      this.remoteTarget.aimAngle = THREE.MathUtils.clamp(aimAngle, -this.maxAimAngle, this.maxAimAngle);
    }
    if (Number.isFinite(powerNormalized)) {
      this.remoteTarget.powerNormalized = THREE.MathUtils.clamp(powerNormalized, 0, 1);
    }
    if (phase === 'aim' || phase === 'power') {
      this.remoteTarget.phase = phase;
    }

    if (this.remoteControlled && (this.phase === 'aim' || this.phase === 'power' || this.phase === 'waiting')) {
      this.phase = this.remoteTarget.phase;
      this.ball.visible = true;
      this.aimGroup.visible = true;
      if (this.phase === 'power') {
        this.lockedAimAngle = this.remoteTarget.aimAngle;
      }
    }
  }

  launchRemoteThrow({ laneX, aimAngle, powerNormalized, maxBallSpeed }) {
    this.laneX = THREE.MathUtils.clamp(Number.isFinite(laneX) ? laneX : 0, -1.1, 1.1);
    this.lockedAimAngle = THREE.MathUtils.clamp(
      Number.isFinite(aimAngle) ? aimAngle : 0,
      -this.maxAimAngle,
      this.maxAimAngle
    );
    this.aimNormalized = this.lockedAimAngle / this.maxAimAngle;
    this.powerNormalized = THREE.MathUtils.clamp(
      Number.isFinite(powerNormalized) ? powerNormalized : 0.5,
      0,
      1
    );
    if (Number.isFinite(maxBallSpeed)) {
      this.maxBallSpeed = THREE.MathUtils.clamp(maxBallSpeed, 8, 28);
    }
    this.ball.visible = true;
    this.ball.position.set(this.laneX, BALL_RADIUS, LANE_START_Z);
    this.ball.rotation.set(0, 0, 0);
    this.aimGroup.position.set(this.laneX, 0, LANE_START_Z);
    this.aimGroup.rotation.y = -this.lockedAimAngle;
    this.launchBall(true);
  }

  resetBall() {
    this.phase = 'aim';
    this.inGutter = false;
    this.jumpedGutter = false;
    this.targetBuildingSide = null;
    this.smashedBuildingThisThrow = false;
    this.isRemoteThrow = false;
    this.settleTimer = 0;
    this.hitElvesThisThrow.clear();
    this.vel.set(0, 0, 0);
    this.ball.visible = true;
    this.ball.position.set(this.laneX, BALL_RADIUS, LANE_START_Z);
    this.ball.rotation.set(0, 0, 0);
    this.aimGroup.visible = true;
    this.aimGroup.position.set(this.laneX, 0, LANE_START_Z);
    this.aimGroup.rotation.y = 0;
    this.aimPhaseT = 0;
    this.aimNormalized = 0;
    this.lockedAimAngle = 0;
    this.powerPhaseT = 0;
    this.powerNormalized = 0.5;
    this.remoteTarget = {
      laneX: this.laneX,
      aimAngle: 0,
      powerNormalized: 0.5,
      phase: 'aim'
    };
  }

  /**
   * Primary action button (Space or Click):
   *  - In 'aim' phase: locks aim angle and starts oscillating Power Meter.
   *  - In 'power' phase: locks power and launches the ball!
   */
  handlePrimaryAction() {
    if (this.remoteControlled) return this.phase;
    if (this.phase === 'aim') {
      this.lockedAimAngle = this.aimNormalized * this.maxAimAngle;
      this.phase = 'power';
      this.powerPhaseT = 0;
      return 'power';
    }
    if (this.phase === 'power') {
      this.launchBall(false);
      return 'rolling';
    }
    return this.phase;
  }

  launchBall(isRemote = false) {
    this.phase = 'rolling';
    this.isRemoteThrow = Boolean(isRemote);
    this.aimGroup.visible = false;
    this.hitElvesThisThrow.clear();
    this.inGutter = false;
    this.jumpedGutter = false;
    this.targetBuildingSide = null;
    this.smashedBuildingThisThrow = false;
    this.enteredPinDeck = false;
    this.lastLaunchPower = this.powerNormalized;
    this.standingBeforeThrow = this.elfManager.getStandingCount();

    const minSpeed = 5.5;
    const speed = THREE.MathUtils.lerp(minSpeed, this.maxBallSpeed, this.powerNormalized);
    const sinA = Math.sin(this.lockedAimAngle);
    const cosA = Math.cos(this.lockedAimAngle);

    this.vel.set(sinA * speed, 0, -cosA * speed);

    // Predict if this throw will exit into the gutter BEFORE the building at 90%+ power
    let willSmashBuilding = false;
    if (!this.bumpersActive && this.lastLaunchPower >= 0.90 && this.worldProps) {
      const halfLane = LANE_WIDTH / 2 - 0.04;
      const tanA = Math.tan(this.lockedAimAngle);
      if (Math.abs(tanA) > 0.001) {
        const side = tanA > 0 ? 1 : -1;
        const sideKey = side < 0 ? 'left' : 'right';
        const b = this.worldProps.getBuildingTarget(sideKey);
        if (b && !b.smashed) {
          const distToEdgeX = side * halfLane - this.laneX;
          const travelZToEdge = distToEdgeX / tanA;
          const zExit = LANE_START_Z - travelZToEdge;
          // Ball must hit the gutter BEFORE the building so it flies forward into it!
          if (travelZToEdge > 0 && zExit > b.center.z + 1.2) {
            willSmashBuilding = true;
          }
        }
      }
    }

    if (!isRemote) {
      this.onLocalThrowLaunch({
        laneX: this.laneX,
        aimAngle: this.lockedAimAngle,
        powerNormalized: this.powerNormalized,
        speed,
        spin: 0,
        maxBallSpeed: this.maxBallSpeed
      });
    }

    this.onThrowStart(speed, this.powerNormalized, willSmashBuilding);
  }

  getAimAngleRadians() {
    return this.phase === 'aim'
      ? this.aimNormalized * this.maxAimAngle
      : this.lockedAimAngle;
  }

  getAimDegrees() {
    return THREE.MathUtils.radToDeg(this.getAimAngleRadians());
  }

  update(dt) {
    if (this.remoteControlled && (this.phase === 'aim' || this.phase === 'power')) {
      const lerpFactor = Math.min(1, dt * 16);
      this.laneX = THREE.MathUtils.lerp(this.laneX, this.remoteTarget.laneX, lerpFactor);
      const targetNorm = this.remoteTarget.aimAngle / this.maxAimAngle;
      this.aimNormalized = THREE.MathUtils.lerp(this.aimNormalized, targetNorm, lerpFactor);
      this.lockedAimAngle = THREE.MathUtils.lerp(this.lockedAimAngle, this.remoteTarget.aimAngle, lerpFactor);
      this.powerNormalized = THREE.MathUtils.lerp(this.powerNormalized, this.remoteTarget.powerNormalized, lerpFactor);

      const angle = this.phase === 'aim' ? this.aimNormalized * this.maxAimAngle : this.lockedAimAngle;
      this.aimGroup.position.set(this.laneX, 0, LANE_START_Z);
      this.aimGroup.rotation.y = -angle;
      this.ball.position.set(this.laneX, BALL_RADIUS, LANE_START_Z);
      return;
    }

    if (this.phase === 'aim') {
      this.aimPhaseT += dt * 2.15;
      this.aimNormalized = Math.sin(this.aimPhaseT);
      const angle = this.aimNormalized * this.maxAimAngle;
      this.aimGroup.position.set(this.laneX, 0, LANE_START_Z);
      this.aimGroup.rotation.y = -angle;
      this.ball.position.set(this.laneX, BALL_RADIUS, LANE_START_Z);
      return;
    }

    if (this.phase === 'power') {
      this.powerPhaseT += dt * 3.1;
      // Smooth triangle/sine oscillation between 0.08 and 1.0
      this.powerNormalized = 0.08 + 0.92 * (0.5 - 0.5 * Math.cos(this.powerPhaseT));
      this.aimGroup.position.set(this.laneX, 0, LANE_START_Z);
      this.aimGroup.rotation.y = -this.lockedAimAngle;
      return;
    }

    if (this.phase === 'rolling') {
      // Sub-step collision for high-speed throws so ball never tunnels through an elf
      const steps = 4;
      const subDt = dt / steps;
      const halfLane = LANE_WIDTH / 2;

      for (let s = 0; s < steps; s++) {
        this.ball.position.addScaledVector(this.vel, subDt);

        // Bumper bounce OR Gutter check (or Jump-the-Gutter Building Smash at 90%+ power!)
        if (this.bumpersActive) {
          const bumperLimit = halfLane - BALL_RADIUS * 0.78;
          if (Math.abs(this.ball.position.x) > bumperLimit) {
            const side = Math.sign(this.ball.position.x);
            this.ball.position.x = side * bumperLimit;
            this.vel.x = -Math.abs(this.vel.x) * side * 0.85;
          }
        } else if (!this.inGutter && !this.jumpedGutter && Math.abs(this.ball.position.x) > halfLane - 0.04) {
          const side = Math.sign(this.ball.position.x);
          const sideKey = side < 0 ? 'left' : 'right';
          const building = this.worldProps ? this.worldProps.getBuildingTarget(sideKey) : null;

          if (
            this.lastLaunchPower >= 0.90 &&
            building &&
            !building.smashed &&
            this.ball.position.z > building.center.z + 1.2
          ) {
            // JUMP THE GUTTER & AIM FOR THE BUILDING!
            this.jumpedGutter = true;
            this.inGutter = true;
            this.targetBuildingSide = sideKey;

            const toBuilding = new THREE.Vector3().subVectors(building.center, this.ball.position);
            toBuilding.y = 0;
            const dist = Math.max(1.0, toBuilding.length());
            toBuilding.normalize();
            const speed = Math.max(13, this.vel.length());
            this.vel.x = toBuilding.x * speed;
            this.vel.z = toBuilding.z * speed;
            // Arc nicely over the candy-cane rail to strike the building mid-height
            const flightTime = dist / speed;
            this.vel.y = Math.min(6.2, Math.max(3.2, 0.5 * 13.5 * flightTime + 0.6));
          } else {
            this.inGutter = true;
            this.ball.position.x = side * (halfLane + 0.18);
            this.vel.x = 0;
          }
        }

        if (this.jumpedGutter) {
          // Airborne ball heading for the building!
          this.vel.y -= 13.5 * subDt;
          if (this.ball.position.y < -0.22 + BALL_RADIUS) {
            this.ball.position.y = -0.22 + BALL_RADIUS;
            this.vel.y = Math.abs(this.vel.y) * 0.35;
          }

          if (!this.smashedBuildingThisThrow && this.worldProps && this.targetBuildingSide) {
            const b = this.worldProps.getBuildingTarget(this.targetBuildingSide);
            if (b && !b.smashed) {
              const dx = this.ball.position.x - b.center.x;
              const dz = this.ball.position.z - b.center.z;
              const distSq = dx * dx + dz * dz;
              if (distSq < (b.hitRadius + BALL_RADIUS) ** 2) {
                this.smashedBuildingThisThrow = true;
                this.worldProps.smashBuilding(this.targetBuildingSide, this.ball.position.clone(), this.vel.clone());
                // Building crash scares all remaining elves into running away -> counts as a STRIKE!
                this.elfManager.triggerElvesFlee(b.center);
                this.onBuildingSmashed(this.targetBuildingSide, b.center);
                this.vel.multiplyScalar(0.45);
              }
            }
          }
        } else if (this.inGutter) {
          const side = Math.sign(this.ball.position.x);
          this.ball.position.x = side * (halfLane + 0.18);
          this.ball.position.y = THREE.MathUtils.lerp(this.ball.position.y, BALL_RADIUS - 0.11, 0.25);
        }

        // Subtle rolling friction
        this.vel.multiplyScalar(Math.pow(0.95, subDt));

        // Visual rolling rotation
        const speed = this.vel.length();
        if (speed > 0.05) {
          const rollAxis = new THREE.Vector3(this.vel.z, 0, -this.vel.x).normalize();
          this.ball.rotateOnWorldAxis(rollAxis, (speed * subDt) / BALL_RADIUS);
        }

        // Trigger close-up camera transition as ball arrives at the pin deck
        if (!this.enteredPinDeck && this.ball.position.z < -6.2) {
          this.enteredPinDeck = true;
          this.onEnterPinDeck();
        }

        // Ball-to-Elf collisions (skip if ball fell into gutter)
        if (!this.inGutter) {
          const hitRadius = BALL_RADIUS + ELF_RADIUS;
          const hitRadiusSq = hitRadius * hitRadius;

          for (const elf of this.elfManager.elves) {
            if (this.hitElvesThisThrow.has(elf.index)) continue;
            if (elf.state !== 'standing' && elf.state !== 'waving' && elf.state !== 'dancing') continue;

            const dx = elf.root.position.x - this.ball.position.x;
            const dz = elf.root.position.z - this.ball.position.z;
            const distSq = dx * dx + dz * dz;

            if (distSq < hitRadiusSq) {
              this.hitElvesThisThrow.add(elf.index);

              // Impact direction combines ball velocity + off-center deflection
              const sep = new THREE.Vector3(dx, 0, dz).normalize();
              const impactVel = this.vel.clone().multiplyScalar(0.85).addScaledVector(sep, this.vel.length() * 0.45);
              this.elfManager.hitElf(elf, impactVel, null, this.lastLaunchPower);
              this.onPinHit(elf);

              // Heavy bowling ball loses a tiny bit of speed & deflects slightly
              this.vel.multiplyScalar(0.92);
              this.vel.x -= sep.x * 0.65;
            }
          }
        }
      }

      // Drop into pit past back of pin deck (unless jumped gutter)
      if (!this.jumpedGutter && this.ball.position.z < LANE_END_Z - 0.25) {
        this.vel.y -= 18 * dt;
        this.ball.position.y += this.vel.y * dt;
      }

      // End of throw check
      if (
        this.smashedBuildingThisThrow ||
        Math.abs(this.ball.position.x) > 10.5 ||
        this.ball.position.z < LANE_END_Z - 1.8 ||
        this.ball.position.y < -1.8 ||
        this.vel.lengthSq() < 0.25
      ) {
        this.phase = 'settling';
        this.settleTimer = this.smashedBuildingThisThrow ? 2.1 : 1.65;
        if (!this.smashedBuildingThisThrow) this.ball.visible = false;
      }
      return;
    }

    if (this.phase === 'settling') {
      // Keep rolling & bouncing the ball with physics if still visible (e.g. after smashing a building!)
      if (this.ball.visible) {
        this.vel.y -= 15.0 * dt;
        this.ball.position.addScaledVector(this.vel, dt);

        const snowFloorY = -0.22 + BALL_RADIUS;
        if (this.ball.position.y < snowFloorY) {
          this.ball.position.y = snowFloorY;
          if (Math.abs(this.vel.y) > 0.6) {
            this.vel.y = -this.vel.y * 0.42;
            this.vel.x *= 0.86;
            this.vel.z *= 0.86;
          } else {
            this.vel.y = 0;
            this.vel.x *= Math.pow(0.45, dt);
            this.vel.z *= Math.pow(0.45, dt);
          }
        }

        const speed = Math.hypot(this.vel.x, this.vel.z);
        if (speed > 0.05) {
          const rollAxis = new THREE.Vector3(this.vel.z, 0, -this.vel.x).normalize();
          this.ball.rotateOnWorldAxis(rollAxis, (speed * dt) / BALL_RADIUS);
        }
      }

      this.settleTimer -= dt;
      if (this.settleTimer <= 0) {
        this.phase = 'waiting';
        this.ball.visible = false;
        const standingNow = this.elfManager.getStandingCount();
        const pinsKnocked = Math.max(0, this.standingBeforeThrow - standingNow);
        this.onThrowSettled({
          pinsKnocked,
          isGutter: this.inGutter && !this.smashedBuildingThisThrow && pinsKnocked === 0,
          smashedBuilding: this.smashedBuildingThisThrow,
          smashedBuildingSide: this.targetBuildingSide,
          powerNormalized: this.lastLaunchPower,
          isRemoteThrow: this.isRemoteThrow
        });
      }
    }
  }
}
