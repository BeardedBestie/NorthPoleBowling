import * as THREE from 'three';

export const LANE_WIDTH = 2.6;
export const LANE_LENGTH = 18.0;
export const LANE_START_Z = 5.5;
export const LANE_END_Z = -12.5;
export const PIN_DECK_Z = -9.6;

function createLaneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 2048;
  const ctx = canvas.getContext('2d');

  const plankCount = 24;
  const plankW = canvas.width / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const shade = 205 + Math.sin(i * 1.9) * 14 + (i % 3) * 5;
    ctx.fillStyle = `rgb(${shade}, ${Math.floor(shade * 0.78)}, ${Math.floor(shade * 0.52)})`;
    ctx.fillRect(i * plankW, 0, plankW, canvas.height);

    ctx.strokeStyle = 'rgba(110, 62, 22, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(i * plankW, 0);
    ctx.lineTo(i * plankW, canvas.height);
    ctx.stroke();
  }

  // Foul line
  const foulY = canvas.height - 260;
  ctx.fillStyle = '#c81d32';
  ctx.fillRect(0, foulY, canvas.width, 16);
  ctx.fillStyle = '#ffffff';
  for (let x = 0; x < canvas.width; x += 36) {
    ctx.fillRect(x, foulY, 18, 16);
  }

  // Bowling arrows
  const arrowY = canvas.height - 620;
  for (let i = -3; i <= 3; i++) {
    const x = canvas.width / 2 + i * 54;
    const y = arrowY - Math.abs(i) * 26;
    ctx.fillStyle = i === 0 ? '#c81d32' : '#1b7a58';
    ctx.beginPath();
    ctx.moveTo(x, y - 34);
    ctx.lineTo(x + 14, y + 10);
    ctx.lineTo(x, y);
    ctx.lineTo(x - 14, y + 10);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle frost sheen near the pin deck
  const grad = ctx.createLinearGradient(0, 0, 0, 500);
  grad.addColorStop(0, 'rgba(200, 235, 255, 0.25)');
  grad.addColorStop(1, 'rgba(200, 235, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, 500);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCandyCaneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#d92638';
  for (let i = -256; i < 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 32, 0);
    ctx.lineTo(i + 288, 256);
    ctx.lineTo(i + 256, 256);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSweeperFaceTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#2a3345');
  bg.addColorStop(0.5, '#1b2230');
  bg.addColorStop(1, '#111620');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 256);

  // Hazard stripe band along bottom
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 184, 1024, 48);
  ctx.clip();
  ctx.fillStyle = '#f4b400';
  ctx.fillRect(0, 184, 1024, 48);
  ctx.fillStyle = '#151922';
  for (let x = -64; x < 1088; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 184);
    ctx.lineTo(x + 30, 184);
    ctx.lineTo(x + 6, 232);
    ctx.lineTo(x - 24, 232);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = '#9e1928';
  ctx.fillRect(96, 30, 832, 128);
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 6;
  ctx.strokeRect(96, 30, 832, 128);

  ctx.fillStyle = '#d0d7e5';
  for (const rx of [44, 980]) {
    for (const ry of [44, 140]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 10, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ELF-SWEEPER 3000', 512, 96);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawSantasLanesSign(ctx) {
  // Rich carved cedar wood plank background
  const plankCount = 5;
  const plankH = 256 / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const g = ctx.createLinearGradient(0, i * plankH, 0, (i + 1) * plankH);
    g.addColorStop(0, i % 2 === 0 ? '#7c4a24' : '#6f411e');
    g.addColorStop(0.5, i % 2 === 0 ? '#653a1a' : '#5b3316');
    g.addColorStop(1, '#43240e');
    ctx.fillStyle = g;
    ctx.fillRect(0, i * plankH, 1024, plankH);

    // Subtle wood grain & plank seam
    ctx.strokeStyle = 'rgba(25, 10, 2, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, (i + 1) * plankH);
    ctx.lineTo(1024, (i + 1) * plankH);
    ctx.stroke();
  }

  // Carved inner gold border
  ctx.strokeStyle = '#e6b856';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 988, 220);
  ctx.strokeStyle = '#4a280e';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, 968, 200);

  // Brass corner rivets
  for (const rx of [42, 982]) {
    for (const ry of [42, 214]) {
      ctx.fillStyle = '#ffd97d';
      ctx.beginPath();
      ctx.arc(rx, ry, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5a3508';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // 3D Extruded Carved Gold Lettering in "Mountains of Christmas"
  const text = "Santa's Lanes";
  ctx.font = '700 132px "Mountains of Christmas", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Deep 3D extrusion layers (dark walnut -> bronze -> deep red rim)
  for (let d = 11; d >= 1; d--) {
    ctx.fillStyle = d > 6 ? '#2b1204' : '#7a2e08';
    ctx.fillText(text, 512 + d * 0.7, 134 + d * 1.15);
  }

  // Bright beveled gold face gradient
  const textGrad = ctx.createLinearGradient(0, 62, 0, 204);
  textGrad.addColorStop(0, '#fff9d6');
  textGrad.addColorStop(0.35, '#ffd966');
  textGrad.addColorStop(0.75, '#e09f24');
  textGrad.addColorStop(1, '#a66308');
  ctx.fillStyle = textGrad;
  ctx.fillText(text, 512, 132);

  // Crisp highlight outline
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(255, 248, 210, 0.75)';
  ctx.strokeText(text, 512, 132);
}

function createSignTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  drawSantasLanesSign(ctx);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  // Redraw once Google Font "Mountains of Christmas" finishes loading so the exact font is baked in!
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      ctx.clearRect(0, 0, 1024, 256);
      drawSantasLanesSign(ctx);
      tex.needsUpdate = true;
    });
  }
  return tex;
}

/**
 * Builds the automatic pinsetter head-grabber rack that descends onto STANDING elves,
 * clamps them by the head, lifts them completely out of the sweeper's path,
 * and sets them gently back down after the sweeper clears the lane!
 */
function buildStandingPinGrabber(scene, metalDark, metalGold, clawRed) {
  const rackGroup = new THREE.Group();
  const REST_Y = 3.25;
  const GRAB_Y = 1.38; // Bottom of clamps sits right around elf head height (~1.15-1.25m)
  const LIFT_Y = 2.85; // Lifts standing elves +1.47m cleanly above the sweeper bar!

  // Overhead triangular/rectangular steel pinsetter table frame
  const deckFrame = new THREE.Mesh(
    new THREE.BoxGeometry(LANE_WIDTH + 0.3, 0.14, 2.8),
    metalDark
  );
  deckFrame.position.set(0, 0.42, 0);
  rackGroup.add(deckFrame);

  // Two vertical hydraulic lift rods connecting the pinsetter table up into the ceiling housing
  const rodGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.6, 12);
  for (const side of [-1, 1]) {
    const rod = new THREE.Mesh(rodGeo, metalGold);
    rod.position.set(side * (LANE_WIDTH / 2 - 0.1), 1.72, 0);
    rackGroup.add(rod);
  }

  // Container for per-elf head clamp assemblies
  const clampsGroup = new THREE.Group();
  rackGroup.add(clampsGroup);

  rackGroup.position.set(0, REST_Y, PIN_DECK_Z + 0.32);
  rackGroup.visible = false;
  scene.add(rackGroup);

  function createClampMesh() {
    const clamp = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 10), metalGold);
    stem.position.y = 0.21;
    clamp.add(stem);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.1, 12), clawRed);
    clamp.add(collar);

    const prongs = [];
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Group();
      p.rotation.y = (i / 3) * Math.PI * 2;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.22, 0.035), metalDark);
      arm.position.set(0.095, -0.11, 0);
      arm.rotation.z = -0.3;
      p.add(arm);
      clamp.add(p);
      prongs.push(arm);
    }
    clamp.userData.prongs = prongs;
    return clamp;
  }

  // Reusable pool of up to 10 clamps
  const clampPool = [];
  for (let i = 0; i < 10; i++) {
    const c = createClampMesh();
    c.visible = false;
    clampsGroup.add(c);
    clampPool.push(c);
  }

  function setClampsClosed(t) {
    for (const c of clampPool) {
      if (!c.visible) continue;
      for (const arm of c.userData.prongs) {
        arm.rotation.z = THREE.MathUtils.lerp(-0.48, 0.16, t);
      }
    }
  }

  const grabber = {
    heldElves: [],
    currentY: REST_Y,

    prepareForStanding(standingElves) {
      this.heldElves = standingElves || [];
      if (this.heldElves.length === 0) {
        rackGroup.visible = false;
        return;
      }
      rackGroup.visible = true;
      this.currentY = REST_Y;
      rackGroup.position.y = REST_Y;

      // Position one clamp directly over each standing elf's XZ coordinates
      for (let i = 0; i < clampPool.length; i++) {
        const c = clampPool[i];
        const elf = this.heldElves[i];
        if (elf) {
          c.visible = true;
          c.position.set(
            elf.root.position.x,
            0,
            elf.root.position.z - rackGroup.position.z
          );
        } else {
          c.visible = false;
        }
      }
      setClampsClosed(0);
    },

    setRackHeight(y, carryElves = false) {
      this.currentY = y;
      rackGroup.position.y = y;
      if (carryElves) {
        const liftDelta = Math.max(0, y - GRAB_Y);
        for (const elf of this.heldElves) {
          elf.root.position.y = liftDelta;
          elf.liftedByGrabber = liftDelta > 0.04;
        }
      }
    },

    setClampProgress(t) {
      setClampsClosed(t);
    },

    releaseAll() {
      for (const elf of this.heldElves) {
        elf.root.position.y = 0;
        elf.liftedByGrabber = false;
      }
      this.heldElves = [];
      rackGroup.visible = false;
    },

    REST_Y,
    GRAB_Y,
    LIFT_Y
  };

  return grabber;
}

/**
 * A low-poly mountain: a cone with craggy ridges and gullies, painted per face with rock strata
 * below an uneven snowline and snow above it.
 */
function createMountainGeometry(radius, height, segments, seed) {
  const cone = new THREE.ConeGeometry(radius, height, segments * 2, 6, true);
  const pos = cone.attributes.position;
  // Keyed on position so the duplicated seam and apex vertices move together
  const hash = (x, y, z, k) => {
    const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + (seed + k) * 4.7123) * 43758.5453;
    return n - Math.floor(n);
  };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = y / height + 0.5;
    if (t > 0.985) continue;
    const angle = Math.atan2(z, x);
    // Broad ridges running down from the summit, plus per-vertex roughness that fades toward the top
    const ridge = 1 + 0.13 * Math.sin(angle * 3 + seed * 1.7) + 0.06 * Math.sin(angle * 7 + seed);
    const rough = 1 + (hash(x, y, z, 0) - 0.5) * 0.3 * (1 - t * 0.5);
    pos.setX(i, x * ridge * rough);
    pos.setZ(i, z * ridge * rough);
    if (t > 0.02) pos.setY(i, y + (hash(x, y, z, 1) - 0.5) * height * 0.07);
  }

  const geo = cone.toNonIndexed();
  cone.dispose();
  const p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const rock = [new THREE.Color('#273a59'), new THREE.Color('#1f2f4b'), new THREE.Color('#31476c')];
  const snow = [new THREE.Color('#e6f1fc'), new THREE.Color('#d2e2f4'), new THREE.Color('#f4f9ff')];
  for (let f = 0; f < p.count; f += 3) {
    const cx = (p.getX(f) + p.getX(f + 1) + p.getX(f + 2)) / 3;
    const cy = (p.getY(f) + p.getY(f + 1) + p.getY(f + 2)) / 3;
    const cz = (p.getZ(f) + p.getZ(f + 1) + p.getZ(f + 2)) / 3;
    const t = cy / height + 0.5;
    const angle = Math.atan2(cz, cx);
    const pick = hash(cx, cy, cz, 2);
    const snowline = 0.55 + 0.08 * Math.sin(angle * 4 + seed * 2.3) + (hash(cx, cy, cz, 3) - 0.5) * 0.12;
    // Snow above the line, and the odd drifted patch caught on the rock just below it
    const snowy = t > snowline || (t > snowline - 0.16 && pick > 0.82);
    const c = (snowy ? snow : rock)[Math.floor(pick * 2.999)];
    for (let v = 0; v < 3; v++) c.toArray(colors, (f + v) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildAlleyScene(scene) {
  scene.background = new THREE.Color('#0c172b');
  scene.fog = new THREE.FogExp2('#0c172b', 0.0105);

  // Lighting
  const hemi = new THREE.HemisphereLight('#d6ecff', '#25324a', 1.2);
  scene.add(hemi);

  const dirLight = new THREE.DirectionalLight('#fff4e0', 1.75);
  dirLight.position.set(5, 11, 6);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = 35;
  dirLight.shadow.camera.left = -10;
  dirLight.shadow.camera.right = 10;
  dirLight.shadow.camera.top = 12;
  dirLight.shadow.camera.bottom = -16;
  dirLight.shadow.bias = -0.0004;
  dirLight.shadow.normalBias = 0.03;
  scene.add(dirLight);

  const pinSpot = new THREE.SpotLight('#fff0d1', 2.5, 24, Math.PI / 4, 0.45, 1.2);
  pinSpot.position.set(0, 7.2, -5.5);
  pinSpot.target.position.set(0, 0.8, PIN_DECK_Z);
  scene.add(pinSpot);
  scene.add(pinSpot.target);

  const rimLight = new THREE.PointLight('#64b5f6', 1.8, 16);
  rimLight.position.set(0, 3.2, -13.0);
  scene.add(rimLight);

  // Snowy ground (expansive winter valley)
  const snowFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 140),
    new THREE.MeshStandardMaterial({ color: '#dce9f7', roughness: 0.92, metalness: 0.02 })
  );
  snowFloor.rotation.x = -Math.PI / 2;
  snowFloor.position.y = -0.22;
  snowFloor.receiveShadow = true;
  scene.add(snowFloor);

  // Distant Snow-Capped Alpine Mountain Range (proportioned so snowy peaks sit cleanly in view!)
  const mountainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const mountainSpecs = [
    // Far back skyline behind the pinsetter (visible snow caps above the marquee & trees)
    { x: -32, z: -40, r: 12, h: 10.5, seg: 6, rot: 0.4 },
    { x: -19, z: -43, r: 13, h: 12.8, seg: 7, rot: 1.1 },
    { x: -6, z: -45, r: 11, h: 10.2, seg: 6, rot: 2.3 },
    { x: 8, z: -44, r: 14, h: 13.5, seg: 7, rot: 0.8 },
    { x: 22, z: -42, r: 12, h: 11.2, seg: 6, rot: 1.9 },
    { x: 35, z: -38, r: 11, h: 9.8, seg: 6, rot: 2.8 },
    // Mid-distance side ridges framing the valley
    { x: -32, z: -24, r: 10, h: 8.5, seg: 6, rot: 0.7 },
    { x: -34, z: -8, r: 10, h: 7.8, seg: 6, rot: 1.6 },
    { x: 33, z: -22, r: 10, h: 9.0, seg: 6, rot: 2.1 },
    { x: 35, z: -6, r: 10, h: 8.0, seg: 6, rot: 0.3 }
  ];

  mountainSpecs.forEach((m, idx) => {
    const mGroup = new THREE.Group();
    const peak = new THREE.Mesh(createMountainGeometry(m.r, m.h, m.seg, idx + 1), mountainMat);
    peak.position.y = m.h / 2 - 0.3;
    mGroup.add(peak);

    // A lower shoulder peak so each mountain reads as a massif rather than a lone cone
    const sh = m.h * (0.52 + (idx % 3) * 0.07);
    const sr = m.r * 0.62;
    const shoulder = new THREE.Mesh(createMountainGeometry(sr, sh, m.seg, idx + 31), mountainMat);
    const side = idx % 2 === 0 ? 1 : -1;
    shoulder.position.set(side * m.r * 0.6, sh / 2 - 0.3, m.r * 0.28);
    mGroup.add(shoulder);

    mGroup.position.set(m.x, 0, m.z);
    mGroup.rotation.y = m.rot;
    scene.add(mGroup);
  });

  // Main Bowling Lane
  const laneTex = createLaneTexture();
  const laneCenterZ = (LANE_START_Z + LANE_END_Z) / 2;
  const laneMesh = new THREE.Mesh(
    new THREE.BoxGeometry(LANE_WIDTH, 0.16, LANE_LENGTH),
    new THREE.MeshStandardMaterial({ map: laneTex, roughness: 0.22, metalness: 0.06 })
  );
  laneMesh.position.set(0, -0.08, laneCenterZ);
  laneMesh.receiveShadow = true;
  scene.add(laneMesh);

  // Gutters
  const gutterGeo = new THREE.BoxGeometry(0.36, 0.08, LANE_LENGTH);
  const gutterMat = new THREE.MeshStandardMaterial({ color: '#1a2438', roughness: 0.6 });
  for (const side of [-1, 1]) {
    const gutter = new THREE.Mesh(gutterGeo, gutterMat);
    gutter.position.set(side * (LANE_WIDTH / 2 + 0.18), -0.14, laneCenterZ);
    gutter.receiveShadow = true;
    scene.add(gutter);
  }

  // Candy-cane side rails (slide inward over the gutters when player Bumpers are enabled!)
  const candyTex = createCandyCaneTexture();
  const railGeo = new THREE.CylinderGeometry(0.12, 0.12, LANE_LENGTH, 18);
  const railMat = new THREE.MeshStandardMaterial({ map: candyTex, roughness: 0.32 });
  const RAIL_OUT_X = LANE_WIDTH / 2 + 0.42;
  const RAIL_BUMPER_X = LANE_WIDTH / 2 + 0.06;
  const rails = [];
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(side * RAIL_OUT_X, 0.05, laneCenterZ);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
    rails.push({ mesh: rail, side });
  }
  let bumpersEnabled = false;
  function setBumpers(enabled) {
    bumpersEnabled = Boolean(enabled);
  }

  // Pinsetter Back Wall, Archway & Overhead Mechanical Gantry Structure
  const archGroup = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: '#1b2840', roughness: 0.7 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#242d3d', metalness: 0.72, roughness: 0.3 });
  const metalGold = new THREE.MeshStandardMaterial({ color: '#e5b23a', metalness: 0.65, roughness: 0.26 });
  const clawRed = new THREE.MeshStandardMaterial({ color: '#d92638', metalness: 0.55, roughness: 0.3 });

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(5.2, 4.2, 0.4), wallMat);
  backWall.position.set(0, 1.9, LANE_END_Z - 1.4);
  archGroup.add(backWall);

  const pitBack = new THREE.Mesh(
    new THREE.BoxGeometry(LANE_WIDTH + 0.8, 2.2, 0.15),
    new THREE.MeshStandardMaterial({ color: '#070b14', roughness: 0.95 })
  );
  pitBack.position.set(0, 0.9, LANE_END_Z - 1.12);
  archGroup.add(pitBack);

  // Detailed Carved Wooden "Santa's Lanes" Marquee Sign with Brass Trim & Snow Cap
  const signTex = createSignTexture();
  const woodFrameMat = new THREE.MeshStandardMaterial({ color: '#593317', roughness: 0.72 });
  const signGroup = new THREE.Group();
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(4.55, 1.15, 0.28),
    [
      woodFrameMat, woodFrameMat, woodFrameMat, woodFrameMat,
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.38, metalness: 0.12 }),
      woodFrameMat
    ]
  );
  signBoard.castShadow = true;
  signGroup.add(signBoard);

  // Brass top/bottom trim molding bars
  const trimBarGeo = new THREE.BoxGeometry(4.68, 0.08, 0.34);
  for (const ty of [0.59, -0.59]) {
    const bar = new THREE.Mesh(trimBarGeo, metalGold);
    bar.position.y = ty;
    signGroup.add(bar);
  }

  // Sculpted snowy drift sitting along the top of the wooden sign
  const signSnow = new THREE.Mesh(
    new THREE.BoxGeometry(4.62, 0.14, 0.36),
    new THREE.MeshStandardMaterial({ color: '#eef6ff', roughness: 0.85 })
  );
  signSnow.position.set(0, 0.67, 0.01);
  signGroup.add(signSnow);

  // Twinkling colored Christmas lights ringing the perimeter of the "Santa's Lanes" sign!
  const signBulbColors = ['#ff4d5a', '#ffd166', '#2ee66b', '#4cc9f0', '#ff924c'];
  const signBulbGeo = new THREE.SphereGeometry(0.075, 10, 10);
  const signBulbMats = signBulbColors.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.8, roughness: 0.2 })
  );
  const signBulbs = [];
  let bIdx = 0;
  // Top & bottom rows (11 bulbs each)
  for (const by of [0.58, -0.58]) {
    for (let i = 0; i < 11; i++) {
      const bx = -2.18 + (i / 10) * 4.36;
      const bulb = new THREE.Mesh(signBulbGeo, signBulbMats[bIdx % signBulbMats.length]);
      bulb.position.set(bx, by, 0.18);
      signGroup.add(bulb);
      signBulbs.push(bulb);
      bIdx++;
    }
  }
  // Left & right vertical edges (3 bulbs each)
  for (const bx of [-2.22, 2.22]) {
    for (const by of [-0.28, 0.0, 0.28]) {
      const bulb = new THREE.Mesh(signBulbGeo, signBulbMats[bIdx % signBulbMats.length]);
      bulb.position.set(bx, by, 0.18);
      signGroup.add(bulb);
      signBulbs.push(bulb);
      bIdx++;
    }
  }

  // Subtle warm glow light illuminating the wooden sign
  const signGlow = new THREE.PointLight('#ffdf9e', 1.4, 7.5);
  signGlow.position.set(0, 0, 1.15);
  signGroup.add(signGlow);

  // Perched proudly high above the gantry & sweeper bar for clear visibility from Alley View!
  signGroup.position.set(0, 4.18, LANE_END_Z + 0.55);
  archGroup.add(signGroup);

  // Candy-cane back pillars (tall enough to frame the elevated sign)
  const pillarGeo = new THREE.CylinderGeometry(0.18, 0.18, 4.75, 16);
  const pillarTex = createCandyCaneTexture();
  pillarTex.repeat.set(1, 3.6);
  const pillarMat = new THREE.MeshStandardMaterial({ map: pillarTex, roughness: 0.35 });
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(side * (LANE_WIDTH / 2 + 0.65), 2.25, LANE_END_Z + 0.2);
    pillar.castShadow = true;
    archGroup.add(pillar);
  }

  // Sturdy Steel Overhead Pinsetter Gantry Frame (attaches the sweeper & pin-grabber physically!)
  const SWEEPER_START_Z = PIN_DECK_Z + 2.4;
  const SWEEPER_END_Z = LANE_END_Z - 0.65;
  const GANTRY_TOP_Y = 3.1;
  const railLen = SWEEPER_START_Z - SWEEPER_END_Z + 0.8;
  const railCenterZ = (SWEEPER_START_Z + SWEEPER_END_Z) / 2;
  const gantryX = LANE_WIDTH / 2 + 0.48;

  for (const side of [-1, 1]) {
    // Front vertical steel support column
    const frontCol = new THREE.Mesh(new THREE.BoxGeometry(0.16, GANTRY_TOP_Y + 0.2, 0.16), steelMat);
    frontCol.position.set(side * gantryX, (GANTRY_TOP_Y - 0.2) / 2, SWEEPER_START_Z + 0.25);
    frontCol.castShadow = true;
    archGroup.add(frontCol);

    // Horizontal overhead track I-beam along Z for the sweeper carriages
    const sideTrack = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, railLen), steelMat);
    sideTrack.position.set(side * gantryX, GANTRY_TOP_Y, railCenterZ);
    archGroup.add(sideTrack);

    // Gold trim rail accent
    const trackTrim = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, railLen), metalGold);
    trackTrim.position.set(side * gantryX, GANTRY_TOP_Y - 0.08, railCenterZ);
    archGroup.add(trackTrim);
  }

  // Overhead front crossbar connecting left & right gantry columns
  const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(gantryX * 2 + 0.2, 0.22, 0.2), steelMat);
  frontBeam.position.set(0, GANTRY_TOP_Y, SWEEPER_START_Z + 0.25);
  archGroup.add(frontBeam);

  scene.add(archGroup);

  // Festive string lights
  const bulbColors = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#ff924c'];
  const bulbGeo = new THREE.SphereGeometry(0.065, 10, 10);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const z = LANE_START_Z - 1.0 - i * 1.45;
      const color = bulbColors[i % bulbColors.length];
      const bulb = new THREE.Mesh(
        bulbGeo,
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, roughness: 0.2 })
      );
      bulb.position.set(side * (LANE_WIDTH / 2 + 0.45), 0.24 + Math.sin(i * 0.9) * 0.04, z);
      scene.add(bulb);
    }
  }

  // Falling snow particles
  const snowCount = 320;
  const snowPositions = new Float32Array(snowCount * 3);
  const snowSpeeds = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 24;
    snowPositions[i * 3 + 1] = Math.random() * 11;
    snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 26 - 3;
    snowSpeeds[i] = 0.6 + Math.random() * 1.1;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowPoints = new THREE.Points(
    snowGeo,
    new THREE.PointsMaterial({ color: '#ffffff', size: 0.085, transparent: true, opacity: 0.75 })
  );
  scene.add(snowPoints);

  // =========================================================================
  // ATTACHED PINSETTER SWEEPER ("ELF-SWEEPER 3000") WITH TELESCOPING ARMS
  // =========================================================================
  const sweeperCarriage = new THREE.Group(); // Moves along Z on the overhead gantry rails
  const sweeperBarGroup = new THREE.Group(); // Moves vertically (Y) below the carriages
  const rubberMat = new THREE.MeshStandardMaterial({ color: '#0d1017', roughness: 0.92 });
  const faceMat = new THREE.MeshStandardMaterial({ map: createSweeperFaceTexture(), metalness: 0.35, roughness: 0.35 });

  // Main beveled sweeper guard housing
  const guardMesh = new THREE.Mesh(
    new THREE.BoxGeometry(LANE_WIDTH + 0.44, 0.52, 0.24),
    [steelMat, steelMat, steelMat, steelMat, faceMat, steelMat]
  );
  guardMesh.castShadow = true;
  sweeperBarGroup.add(guardMesh);

  // Bottom rubber squeegee lip
  const squeegee = new THREE.Mesh(new THREE.BoxGeometry(LANE_WIDTH + 0.46, 0.09, 0.14), rubberMat);
  squeegee.position.set(0, -0.29, 0.04);
  sweeperBarGroup.add(squeegee);

  // Glowing amber warning beacons
  const beaconMat = new THREE.MeshStandardMaterial({
    color: '#ffaa00',
    emissive: '#ff9500',
    emissiveIntensity: 0.4,
    roughness: 0.2
  });
  const telescopingRods = [];
  for (const side of [-1, 1]) {
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.14, 12), beaconMat);
    beacon.position.set(side * (LANE_WIDTH / 2 + 0.12), 0.32, 0);
    sweeperBarGroup.add(beacon);

    // Overhead rolling trolley carriage clamped onto the gantry track
    const trolley = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.44), clawRed);
    trolley.position.set(side * gantryX, GANTRY_TOP_Y, 0);
    sweeperCarriage.add(trolley);

    // Telescoping hydraulic piston connecting trolley (GANTRY_TOP_Y) down to sweeper bar!
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.0, 10), metalGold);
    rod.position.set(side * gantryX, GANTRY_TOP_Y - 0.5, 0);
    sweeperCarriage.add(rod);
    telescopingRods.push(rod);

    // Side bracket elbow connecting rod bottom to sweeper bar side
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.16), steelMat);
    bracket.position.set(side * (LANE_WIDTH / 2 + 0.36), 0.1, 0);
    sweeperBarGroup.add(bracket);
  }

  sweeperCarriage.add(sweeperBarGroup);
  const SWEEPER_REST_Y = 2.45;
  const SWEEPER_LOW_Y = 0.34;

  function setSweeperPosition(y, z) {
    sweeperCarriage.position.z = z;
    sweeperBarGroup.position.y = y;
    const rodLen = Math.max(0.2, GANTRY_TOP_Y - (y + 0.1));
    for (const rod of telescopingRods) {
      rod.scale.y = rodLen;
      rod.position.y = GANTRY_TOP_Y - rodLen / 2;
    }
  }

  setSweeperPosition(SWEEPER_REST_Y, SWEEPER_START_Z);
  scene.add(sweeperCarriage);

  // Automatic Standing-Pin Head Grabber Rack
  const pinGrabber = buildStandingPinGrabber(scene, steelMat, metalGold, clawRed);

  // Full authentic bowling pinsetter sequence:
  // 1. grab-down -> clamp -> grab-lift (lifts STANDING elves by the head out of the way!)
  // 2. sweep-drop -> sweep-pass -> sweep-lift -> sweep-return (clears fallen elves & smears blood!)
  // 3. lower-standing -> release -> grab-retract (sets standing elves back down gently!)
  const sweeper = {
    active: false,
    phase: 'idle',
    progress: 0,
    z: SWEEPER_START_Z,
    hasStanding: false,
    onSweepPass: null,
    onComplete: null,
    // Called with the new phase name each time the cycle moves on
    onPhase: null,

    trigger(standingElves, onSweepPass, onComplete) {
      if (this.active) return;
      this.active = true;
      this.progress = 0;
      this.onSweepPass = onSweepPass;
      this.onComplete = onComplete;
      this.z = SWEEPER_START_Z;
      setSweeperPosition(SWEEPER_REST_Y, SWEEPER_START_Z);

      this.hasStanding = standingElves && standingElves.length > 0;
      if (this.hasStanding) {
        pinGrabber.prepareForStanding(standingElves);
        this.phase = 'grab-down';
      } else {
        pinGrabber.releaseAll();
        this.phase = 'sweep-drop';
      }
    },

    update(dt, elapsed) {
      if (!this.active) {
        beaconMat.emissiveIntensity = 0.25;
        return;
      }

      beaconMat.emissiveIntensity = 1.1 + Math.sin(elapsed * 18) * 0.9;

      const phaseBefore = this.phase;
      this.advance(dt);
      if (this.phase !== phaseBefore && this.onPhase) this.onPhase(this.phase);
    },

    advance(dt) {
      if (this.phase === 'grab-down') {
        this.progress += dt * 3.0;
        const t = Math.min(1, this.progress);
        pinGrabber.setRackHeight(THREE.MathUtils.lerp(pinGrabber.REST_Y, pinGrabber.GRAB_Y, t), false);
        if (t >= 1) {
          this.phase = 'grab-clamp';
          this.progress = 0;
        }
      } else if (this.phase === 'grab-clamp') {
        this.progress += dt * 5.0;
        const t = Math.min(1, this.progress);
        pinGrabber.setClampProgress(t);
        if (t >= 1) {
          this.phase = 'grab-lift';
          this.progress = 0;
        }
      } else if (this.phase === 'grab-lift') {
        this.progress += dt * 2.8;
        const t = Math.min(1, this.progress);
        pinGrabber.setRackHeight(THREE.MathUtils.lerp(pinGrabber.GRAB_Y, pinGrabber.LIFT_Y, t), true);
        if (t >= 1) {
          this.phase = 'sweep-drop';
          this.progress = 0;
        }
      } else if (this.phase === 'sweep-drop') {
        this.progress += dt * 3.2;
        const t = Math.min(1, this.progress);
        setSweeperPosition(THREE.MathUtils.lerp(SWEEPER_REST_Y, SWEEPER_LOW_Y, t), SWEEPER_START_Z);
        if (t >= 1) {
          this.phase = 'sweep-pass';
          this.progress = 0;
        }
      } else if (this.phase === 'sweep-pass') {
        this.progress += dt * 0.85;
        const t = Math.min(1, this.progress);
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        this.z = THREE.MathUtils.lerp(SWEEPER_START_Z, SWEEPER_END_Z, eased);
        setSweeperPosition(SWEEPER_LOW_Y, this.z);
        if (this.onSweepPass) this.onSweepPass(this.z);
        if (t >= 1) {
          this.phase = 'sweep-lift';
          this.progress = 0;
        }
      } else if (this.phase === 'sweep-lift') {
        this.progress += dt * 3.0;
        const t = Math.min(1, this.progress);
        setSweeperPosition(THREE.MathUtils.lerp(SWEEPER_LOW_Y, SWEEPER_REST_Y, t), SWEEPER_END_Z);
        if (t >= 1) {
          this.phase = 'sweep-return';
          this.progress = 0;
        }
      } else if (this.phase === 'sweep-return') {
        this.progress += dt * 2.6;
        const t = Math.min(1, this.progress);
        setSweeperPosition(SWEEPER_REST_Y, THREE.MathUtils.lerp(SWEEPER_END_Z, SWEEPER_START_Z, t));
        if (t >= 1) {
          if (this.hasStanding) {
            this.phase = 'lower-standing';
            this.progress = 0;
          } else {
            this.active = false;
            this.phase = 'idle';
            if (this.onComplete) this.onComplete();
          }
        }
      } else if (this.phase === 'lower-standing') {
        this.progress += dt * 2.8;
        const t = Math.min(1, this.progress);
        pinGrabber.setRackHeight(THREE.MathUtils.lerp(pinGrabber.LIFT_Y, pinGrabber.GRAB_Y, t), true);
        if (t >= 1) {
          this.phase = 'grab-release';
          this.progress = 0;
        }
      } else if (this.phase === 'grab-release') {
        this.progress += dt * 5.0;
        const t = Math.min(1, this.progress);
        pinGrabber.setClampProgress(1 - t);
        if (t >= 1) {
          this.phase = 'grab-retract';
          this.progress = 0;
        }
      } else if (this.phase === 'grab-retract') {
        this.progress += dt * 3.2;
        const t = Math.min(1, this.progress);
        pinGrabber.setRackHeight(THREE.MathUtils.lerp(pinGrabber.GRAB_Y, pinGrabber.REST_Y, t), false);
        if (t >= 1) {
          pinGrabber.releaseAll();
          this.active = false;
          this.phase = 'idle';
          if (this.onComplete) this.onComplete();
        }
      }
    }
  };

  function updateEnvironment(dt, elapsed) {
    // Gentle twinkling on the colored Christmas lights around the "Santa's Lanes" sign
    for (let i = 0; i < signBulbMats.length; i++) {
      signBulbMats[i].emissiveIntensity = 1.45 + Math.sin(elapsed * 3.8 + i * 1.35) * 0.65;
    }

    // Smoothly slide candy-cane rails inward over the gutters when bumpers are active
    const targetX = bumpersEnabled ? RAIL_BUMPER_X : RAIL_OUT_X;
    const targetY = bumpersEnabled ? 0.12 : 0.05;
    for (const r of rails) {
      r.mesh.position.x = THREE.MathUtils.lerp(r.mesh.position.x, r.side * targetX, Math.min(1, dt * 7.5));
      r.mesh.position.y = THREE.MathUtils.lerp(r.mesh.position.y, targetY, Math.min(1, dt * 7.5));
    }

    const posAttr = snowGeo.attributes.position;
    for (let i = 0; i < snowCount; i++) {
      let y = posAttr.getY(i) - snowSpeeds[i] * dt;
      let x = posAttr.getX(i) + Math.sin(elapsed * 0.8 + i) * 0.15 * dt;
      if (y < -0.2) {
        y = 10.5;
        x = (Math.random() - 0.5) * 24;
      }
      posAttr.setXY(i, x, y);
    }
    posAttr.needsUpdate = true;
    sweeper.update(dt, elapsed);
  }

  return { sweeper, setBumpers, updateEnvironment };
}
