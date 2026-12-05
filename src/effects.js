import * as THREE from 'three';
import { LANE_END_Z, LANE_START_Z, LANE_WIDTH } from './alleyScene.js';

function createCartoonSplatTexture(seed = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  // Simple deterministic PRNG per variant
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  const cx = 128;
  const cy = 128;

  // Cartoon dark crimson outline + bright cherry-red fill
  const drawBlobs = (fillStyle, scale) => {
    ctx.fillStyle = fillStyle;
    // Center irregular splat
    ctx.beginPath();
    const lobes = 10;
    for (let i = 0; i <= lobes * 4; i++) {
      const a = (i / (lobes * 4)) * Math.PI * 2;
      const r = (46 + Math.sin(a * lobes + seed) * 16 + Math.cos(a * 3) * 10) * scale;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    // Satellite cartoon droplets
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand() * 0.5;
      const dist = 62 + rand() * 44;
      const r = (6 + rand() * 13) * scale;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  drawBlobs('#660708', 1.07);
  drawBlobs('#d90429', 0.96);

  // Glossy cartoon highlight dot
  ctx.fillStyle = 'rgba(255, 160, 175, 0.55)';
  ctx.beginPath();
  ctx.ellipse(cx - 14, cy - 12, 12, 7, -0.5, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFartPuffTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 122);
  grad.addColorStop(0, 'rgba(138, 224, 52, 0.92)');
  grad.addColorStop(0.45, 'rgba(92, 184, 38, 0.78)');
  grad.addColorStop(0.78, 'rgba(62, 130, 28, 0.36)');
  grad.addColorStop(1, 'rgba(40, 95, 18, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();

  // Cartoon darker green swirl ring inside puff
  ctx.strokeStyle = 'rgba(48, 105, 18, 0.35)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(118, 122, 42, 0.3, 4.4);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CartoonBloodManager {
  constructor(scene) {
    this.scene = scene;
    this.enabled = true;
    this.droplets = [];
    this.decals = [];
    this.maxDecals = 120;

    this.dropGeo = new THREE.SphereGeometry(0.055, 8, 8);
    this.dropMat = new THREE.MeshStandardMaterial({
      color: '#e0082a',
      emissive: '#4a000c',
      emissiveIntensity: 0.35,
      roughness: 0.2,
      metalness: 0.1
    });

    this.splatTextures = [
      createCartoonSplatTexture(1),
      createCartoonSplatTexture(2),
      createCartoonSplatTexture(3)
    ];
    this.decalGeo = new THREE.PlaneGeometry(1, 1);
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (!this.enabled) {
      this.clearAll();
    }
  }

  burstBlood(originPos, count = 28) {
    if (!this.enabled) return;
    // Immediate big splat under the exploding elf
    this.spawnLaneDecal(originPos.x, originPos.z, 0.85 + Math.random() * 0.45);

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.dropGeo, this.dropMat);
      const scale = 0.55 + Math.random() * 1.15;
      mesh.scale.set(scale, scale * 0.85, scale);
      mesh.position.set(
        originPos.x + (Math.random() - 0.5) * 0.35,
        originPos.y + 0.35 + Math.random() * 0.55,
        originPos.z + (Math.random() - 0.5) * 0.35
      );
      this.scene.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const radialSpeed = 1.4 + Math.random() * 4.4;
      const vel = new THREE.Vector3(
        Math.cos(angle) * radialSpeed,
        2.2 + Math.random() * 4.2,
        Math.sin(angle) * radialSpeed + (Math.random() - 0.35) * 2.5
      );
      this.droplets.push({ mesh, vel, life: 0 });
    }
  }

  spawnLaneDecal(x, z, size = 0.55) {
    if (!this.enabled) return;
    // Keep decals on or near the lane surface
    if (z < LANE_END_Z + 0.1 || z > LANE_START_Z) return;
    if (Math.abs(x) > LANE_WIDTH / 2 + 0.45) return;

    const tex = this.splatTextures[Math.floor(Math.random() * this.splatTextures.length)];
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false
    });
    const decal = new THREE.Mesh(this.decalGeo, mat);
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = Math.random() * Math.PI * 2;
    decal.scale.set(size, size, 1);
    // Slight Y layering so decals don't Z-fight with the lane or each other
    const yOffset = 0.008 + (this.decals.length % 25) * 0.0005;
    decal.position.set(x, yOffset, z);
    decal.userData.baseSize = size;
    decal.userData.smeared = false;
    decal.userData.smearAmount = 0;
    this.scene.add(decal);
    this.decals.push(decal);

    if (this.decals.length > this.maxDecals) {
      const oldest = this.decals.shift();
      this.scene.remove(oldest);
      oldest.material.dispose();
    }
  }

  /**
   * As the sweeper squeegee passes over blood decals on the boards, stretch & smear
   * them backward along the lane planks for a realistic gross squeegee-smear look!
   */
  smearWithSweeper(sweeperZ) {
    for (const decal of this.decals) {
      if (decal.position.z >= sweeperZ - 0.15 && decal.position.z <= sweeperZ + 0.55) {
        if (!decal.userData.smeared) {
          decal.userData.smeared = true;
          // Align smear along lane Z axis
          decal.rotation.z = 0;
        }
        const prevSmear = decal.userData.smearAmount || 0;
        if (prevSmear < 1.8) {
          const delta = 0.09;
          decal.userData.smearAmount = prevSmear + delta;
          const base = decal.userData.baseSize || 0.45;
          decal.scale.x = base * 0.88;
          decal.scale.y = base + decal.userData.smearAmount;
          decal.position.z -= delta * 0.52;
          decal.material.opacity = Math.max(0.32, decal.material.opacity - 0.015);
        }
      }
    }
  }

  update(dt) {
    const gravity = -16.0;
    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.life += dt;
      d.vel.y += gravity * dt;
      d.mesh.position.addScaledVector(d.vel, dt);

      if (d.mesh.position.y <= 0.025) {
        this.spawnLaneDecal(
          d.mesh.position.x,
          d.mesh.position.z,
          0.22 + Math.random() * 0.38
        );
        this.scene.remove(d.mesh);
        this.droplets.splice(i, 1);
      } else if (d.life > 3.0) {
        this.scene.remove(d.mesh);
        this.droplets.splice(i, 1);
      }
    }
  }

  clearAll() {
    for (const d of this.droplets) this.scene.remove(d.mesh);
    this.droplets.length = 0;
    for (const dec of this.decals) {
      this.scene.remove(dec);
      dec.material.dispose();
    }
    this.decals.length = 0;
  }
}

/**
 * Giant toxic-green cartoon fart cloud that erupts from the elves AND billows right up
 * into the camera to humorously obfuscate the view when the Fart Taunt triggers.
 */
export class FartCloudManager {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.puffTex = createFartPuffTexture();
    this.puffs = [];
    this.screenCloudOpacity = 0;
    this.activeTimer = 0;
  }

  triggerFartCloud(elfPositions, delaySeconds = 0) {
    this.activeTimer = 4.5 + delaySeconds;

    // 1. Billowing 3D green puffs erupting from the elves on the pin deck
    for (const pos of elfPositions) {
      for (let i = 0; i < 4; i++) {
        const mat = new THREE.SpriteMaterial({
          map: this.puffTex,
          transparent: true,
          opacity: 0.0,
          depthWrite: false
        });
        const sprite = new THREE.Sprite(mat);
        sprite.visible = false;
        sprite.position.set(
          pos.x + (Math.random() - 0.5) * 0.4,
          0.45 + Math.random() * 0.35,
          pos.z + (Math.random() - 0.5) * 0.3
        );
        const baseScale = 0.7 + Math.random() * 0.9;
        sprite.scale.set(baseScale, baseScale, 1);
        this.scene.add(sprite);

        this.puffs.push({
          sprite,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 1.1,
            0.5 + Math.random() * 0.8,
            1.6 + Math.random() * 2.2 // drifts toward the camera!
          ),
          growRate: 1.5 + Math.random() * 1.4,
          age: -delaySeconds - Math.random() * 0.15,
          maxAge: 4.2 + Math.random() * 1.2,
          maxOpacity: 0.78 + Math.random() * 0.18
        });
      }
    }

    // 2. Giant foreground green cloud puffs right in front of the camera to obfuscate the view!
    const camForward = new THREE.Vector3();
    this.camera.getWorldDirection(camForward);
    const camRight = new THREE.Vector3().crossVectors(camForward, new THREE.Vector3(0, 1, 0)).normalize();
    const camUp = new THREE.Vector3().crossVectors(camRight, camForward).normalize();

    for (let i = 0; i < 14; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.puffTex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        depthTest: false
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 999;

      const dist = 2.2 + Math.random() * 2.4;
      const offsetX = (Math.random() - 0.5) * 3.8;
      const offsetY = (Math.random() - 0.5) * 2.2;
      sprite.position
        .copy(this.camera.position)
        .addScaledVector(camForward, dist)
        .addScaledVector(camRight, offsetX)
        .addScaledVector(camUp, offsetY);

      const startScale = 1.6 + Math.random() * 1.8;
      sprite.scale.set(startScale, startScale, 1);
      this.scene.add(sprite);

      this.puffs.push({
        sprite,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 0.5,
          0.18 + Math.random() * 0.35,
          (Math.random() - 0.5) * 0.3
        ),
        growRate: 1.15 + Math.random() * 0.9,
        age: -delaySeconds - 0.25 - Math.random() * 0.45,
        maxAge: 3.9 + Math.random() * 1.1,
        maxOpacity: 0.86 + Math.random() * 0.12
      });
    }
  }

  update(dt) {
    if (this.activeTimer > 0) {
      this.activeTimer = Math.max(0, this.activeTimer - dt);
    }

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age < 0) continue;
      if (!p.sprite.visible) p.sprite.visible = true;

      p.sprite.position.addScaledVector(p.vel, dt);
      const s = p.sprite.scale.x + p.growRate * dt;
      p.sprite.scale.set(s, s, 1);

      const t = p.age / p.maxAge;
      if (t < 0.2) {
        p.sprite.material.opacity = (t / 0.2) * p.maxOpacity;
      } else if (t < 0.65) {
        p.sprite.material.opacity = p.maxOpacity;
      } else {
        p.sprite.material.opacity = Math.max(0, (1 - (t - 0.65) / 0.35) * p.maxOpacity);
      }

      if (p.age >= p.maxAge) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.puffs.splice(i, 1);
      }
    }
  }
}

const CELEBRATION_FONT = '700 220px "Mountains of Christmas", Georgia, serif';
const CONFETTI_COLORS = ['#e63946', '#c1121f', '#ff6b6b', '#2a9d4b', '#1b7a3a', '#74d680'];

/** One letter drawn in the title font: festive fill, white outline, transparent background. */
function createLetterTexture(char, fill) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = CELEBRATION_FONT;
  const pad = 30;
  canvas.width = Math.ceil(ctx.measureText(char).width) + pad * 2;
  canvas.height = 300;
  ctx.font = CELEBRATION_FONT;
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 22;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(char, pad, 225);
  const grad = ctx.createLinearGradient(0, 40, 0, 240);
  grad.addColorStop(0, fill[0]);
  grad.addColorStop(1, fill[1]);
  ctx.fillStyle = grad;
  ctx.fillText(char, pad, 225);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: canvas.width / canvas.height };
}

/**
 * "Strike!" / "Spare!" in chunky floating 3D letters with a burst of red and green confetti.
 * Everything rides in front of the camera, so it reads the same in every camera view.
 */
export class CelebrationManager {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.active = null;
    this.confettiGeo = new THREE.PlaneGeometry(0.07, 0.11);
    this.confettiMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: false, depthTest: false });
  }

  show(text) {
    this.clear();
    // Wait for the title font so the letters are never drawn in the fallback face
    const fontReady = document.fonts?.load ? document.fonts.load(CELEBRATION_FONT, text) : Promise.resolve();
    const token = {};
    this.pending = token;
    fontReady.catch(() => {}).then(() => {
      if (this.pending === token) this.build(text);
    });
  }

  build(text) {
    this.clear();
    const holder = new THREE.Group();
    const letters = [];
    const fills = [['#ff5a67', '#b80f24'], ['#57d977', '#147a36']];
    const letterHeight = 1;
    const depthLayers = 7;
    let cursor = 0;

    [...text].forEach((char, i) => {
      const { tex, aspect } = createLetterTexture(char, fills[i % 2]);
      const width = letterHeight * aspect;
      const group = new THREE.Group();
      const geo = new THREE.PlaneGeometry(width, letterHeight);
      // Stacked copies behind the face give each letter a solid, extruded side
      for (let layer = depthLayers - 1; layer >= 0; layer--) {
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          alphaTest: 0.35,
          depthTest: false,
          fog: false,
          color: layer === 0 ? '#ffffff' : i % 2 === 0 ? '#6e0b18' : '#0d4a22'
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.z = -layer * 0.028;
        mesh.renderOrder = 1000 - layer;
        group.add(mesh);
      }
      // Letters overlap a little: the texture carries padding for the outline
      const advance = width * 0.74;
      group.position.x = cursor + advance / 2;
      cursor += advance;
      group.scale.setScalar(0.001);
      holder.add(group);
      letters.push({ group, tex, geo, baseX: group.position.x, delay: i * 0.07, phase: i * 0.9 });
    });
    for (const letter of letters) {
      letter.baseX -= cursor / 2;
      letter.group.position.x = letter.baseX;
    }

    // Confetti: one instanced mesh, each piece with its own color, drift and tumble
    const count = text.toLowerCase().startsWith('strike') ? 240 : 130;
    const confetti = new THREE.InstancedMesh(this.confettiGeo, this.confettiMat, count);
    confetti.renderOrder = 990;
    confetti.frustumCulled = false;
    const pieces = [];
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      confetti.setColorAt(i, color.set(CONFETTI_COLORS[i % CONFETTI_COLORS.length]));
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * 4.5;
      pieces.push({
        pos: new THREE.Vector3((Math.random() - 0.5) * cursor * 0.8, (Math.random() - 0.5) * 0.4, 0.2),
        vel: new THREE.Vector3(Math.cos(angle) * speed, Math.sin(angle) * speed * 0.8 + 2.6, (Math.random() - 0.5) * 1.5),
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        spin: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
        sway: Math.random() * Math.PI * 2
      });
    }
    holder.add(confetti);

    this.scene.add(holder);
    this.active = { holder, letters, confetti, pieces, width: cursor, age: 0, duration: 3.4 };
    this.update(0);
  }

  update(dt) {
    const a = this.active;
    if (!a) return;
    a.age += dt;
    if (a.age >= a.duration) {
      this.clear();
      return;
    }

    // Ride in front of the camera, sized to fill about 70% of the view's width
    const distance = 6;
    const cam = this.camera;
    const viewHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const fit = Math.min((viewHeight * cam.aspect * 0.7) / a.width, viewHeight * 0.26);
    a.holder.quaternion.copy(cam.quaternion);
    a.holder.position.copy(cam.position).add(new THREE.Vector3(0, viewHeight * 0.16, -distance).applyQuaternion(cam.quaternion));
    a.holder.scale.setScalar(fit);

    const leaving = Math.max(0, (a.age - (a.duration - 0.5)) / 0.5);
    for (const letter of a.letters) {
      const t = Math.max(0, a.age - letter.delay);
      // Pop in past full size, settle, then bob; shrink away at the end
      const pop = t < 0.28 ? (t / 0.28) * 1.25 : 1 + 0.25 * Math.exp(-(t - 0.28) * 9) * Math.cos((t - 0.28) * 18);
      letter.group.scale.setScalar(Math.max(0.001, pop * (1 - leaving)));
      letter.group.position.y = Math.sin(a.age * 3.2 + letter.phase) * 0.08 + leaving * 0.6;
      letter.group.rotation.z = Math.sin(a.age * 2.4 + letter.phase) * 0.07;
      letter.group.rotation.y = Math.sin(a.age * 1.7 + letter.phase * 0.6) * 0.38;
    }

    const dummy = new THREE.Object3D();
    const shrink = 1 - leaving;
    a.pieces.forEach((piece, i) => {
      piece.vel.y -= 5.2 * dt;
      // Air drag and a side-to-side flutter make the pieces drift down like paper
      piece.vel.multiplyScalar(Math.pow(0.35, dt));
      piece.sway += dt * 5;
      piece.pos.addScaledVector(piece.vel, dt);
      piece.pos.x += Math.sin(piece.sway) * 0.5 * dt;
      piece.rot.x += piece.spin.x * dt;
      piece.rot.y += piece.spin.y * dt;
      piece.rot.z += piece.spin.z * dt;
      dummy.position.copy(piece.pos);
      dummy.rotation.copy(piece.rot);
      dummy.scale.setScalar(Math.max(0.001, shrink));
      dummy.updateMatrix();
      a.confetti.setMatrixAt(i, dummy.matrix);
    });
    a.confetti.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.pending = null;
    const a = this.active;
    if (!a) return;
    this.scene.remove(a.holder);
    for (const letter of a.letters) {
      letter.group.children.forEach((mesh) => mesh.material.dispose());
      letter.geo.dispose();
      letter.tex.dispose();
    }
    a.confetti.dispose();
    this.active = null;
  }
}
