import * as THREE from 'three';
import { loadCachedGLB } from './modelCache.js';

/**
 * Extracts baked connected mesh pieces from a static GLB mesh, capping at maxPieces
 * by merging the smallest tiny fragments into their nearest major piece so shattering
 * stays buttery 60fps while preserving every major architectural piece.
 */
function extractBakedPieces(mesh, maxPieces = 34) {
  const geo = mesh.geometry;
  const posAttr = geo.attributes.position;
  const indexAttr = geo.index;
  const vertCount = posAttr.count;
  const triCount = indexAttr ? indexAttr.count / 3 : vertCount / 3;

  const getIdx = (k) => (indexAttr ? indexAttr.getX(k) : k);

  // Weld vertices by quantized position (1e-3)
  const posKeyToId = new Map();
  const v2p = new Int32Array(vertCount);
  let nextId = 0;
  for (let i = 0; i < vertCount; i++) {
    const key = `${Math.round(posAttr.getX(i) * 1000)},${Math.round(posAttr.getY(i) * 1000)},${Math.round(posAttr.getZ(i) * 1000)}`;
    let id = posKeyToId.get(key);
    if (id === undefined) {
      id = nextId++;
      posKeyToId.set(key, id);
    }
    v2p[i] = id;
  }

  const parent = new Int32Array(nextId);
  for (let i = 0; i < nextId; i++) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let t = 0; t < triCount; t++) {
    const a = v2p[getIdx(t * 3)];
    const b = v2p[getIdx(t * 3 + 1)];
    const c = v2p[getIdx(t * 3 + 2)];
    union(a, b);
    union(b, c);
  }

  const groupsMap = new Map();
  for (let t = 0; t < triCount; t++) {
    const ia = getIdx(t * 3);
    const ib = getIdx(t * 3 + 1);
    const ic = getIdx(t * 3 + 2);
    const cid = find(v2p[ia]);
    let arr = groupsMap.get(cid);
    if (!arr) {
      arr = [];
      groupsMap.set(cid, arr);
    }
    arr.push(ia, ib, ic);
  }

  // Sort by triangle count descending
  const sorted = Array.from(groupsMap.values()).sort((a, b) => b.length - a.length);

  // Keep top `maxPieces` as primary chunks; fold tiny trim fragments into the nearest primary chunk
  const primaries = sorted.slice(0, maxPieces).map((indices) => {
    let cx = 0, cy = 0, cz = 0;
    let minY = Infinity, maxY = -Infinity;
    let minX = Infinity, maxX = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < indices.length; i++) {
      const vi = indices[i];
      const x = posAttr.getX(vi);
      const y = posAttr.getY(vi);
      const z = posAttr.getZ(vi);
      cx += x; cy += y; cz += z;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const n = Math.max(1, indices.length);
    const width = maxX - minX;
    const depth = maxZ - minZ;
    // Detect the flat wide snowy ground base piece (sits at bottom y <= -0.35)
    const isSnowBase = maxY <= -0.35 && width > 0.45 && depth > 0.45;
    return {
      indices: [...indices],
      centroid: new THREE.Vector3(cx / n, cy / n, cz / n),
      isSnowBase
    };
  });

  for (let i = maxPieces; i < sorted.length; i++) {
    const frag = sorted[i];
    const vi = frag[0];
    const fx = posAttr.getX(vi);
    const fy = posAttr.getY(vi);
    const fz = posAttr.getZ(vi);
    let best = primaries[0];
    let bestD = Infinity;
    for (const p of primaries) {
      const dx = p.centroid.x - fx;
      const dy = p.centroid.y - fy;
      const dz = p.centroid.z - fz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    for (let k = 0; k < frag.length; k++) best.indices.push(frag[k]);
  }

  return primaries.map((p) => ({ indices: p.indices, isSnowBase: p.isSnowBase }));
}

// Where the outhouse elf ends up: hidden from the lane behind the pinsetter's back wall (its rear face is at z = -14.1)
const URINAL_SPOT = { x: 0.35, z: -15.0 };
const _elfTangent = new THREE.Vector3();

function createYellowSnowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const blot = (x, y, r, color, alpha) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(0.6, color);
    g.addColorStop(1, 'rgba(240, 214, 60, 0)');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  blot(128, 128, 112, 'rgba(244, 226, 96, 1)', 0.75);
  blot(104, 118, 62, 'rgba(236, 200, 40, 1)', 0.8);
  blot(156, 140, 48, 'rgba(232, 190, 28, 1)', 0.8);
  blot(132, 96, 30, 'rgba(222, 172, 16, 1)', 0.85);
  blot(178, 96, 20, 'rgba(236, 200, 40, 1)', 0.8);
  blot(74, 160, 18, 'rgba(236, 200, 40, 1)', 0.8);
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WorldPropsManager {
  constructor(scene, onStatus) {
    this.scene = scene;
    this.onStatus = onStatus || (() => {});
    this.buildings = {}; // 'left' (outhouse) | 'right' (cottage)
    this.debris = [];    // Active flying building pieces
    this.outhouseElf = null; // The elf caught inside the outhouse when it is smashed
    this.urinalSpot = null;
    this.crude = true;
  }

  loadGLB(url) {
    return loadCachedGLB(url);
  }

  async loadAll() {
    const [tree1, tree2, tree3, outhouse, cottage, santasHouse, outhouseElf] = await Promise.all([
      this.loadGLB('/models/tree1.glb'),
      this.loadGLB('/models/tree2.glb'),
      this.loadGLB('/models/tree3.glb'),
      this.loadGLB('/models/outhouse.glb'),
      this.loadGLB('/models/cottage.glb'),
      this.loadGLB('/models/SantasHouse.glb'),
      this.loadGLB('/models/outhouse_elf.glb')
    ]);

    // 1. Place real 3D trees around the snowy North Pole alley
    const treeTemplates = [tree1.scene, tree2.scene, tree3.scene];
    for (const tpl of treeTemplates) {
      tpl.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
    }

    // Wider, naturally dispersed North Pole forest framing the alley, outhouse & cottage
    const treePlacements = [
      // Left side dispersed forest
      { x: -7.2, z: -16.5, s: 4.8, rot: 0.4, type: 0 },
      { x: -13.5, z: -13.0, s: 5.2, rot: 2.1, type: 2 },
      { x: -10.8, z: -7.8, s: 4.3, rot: 1.8, type: 1 },
      { x: -8.6, z: -1.4, s: 3.9, rot: 2.7, type: 2 },
      { x: -14.2, z: 1.8, s: 4.9, rot: 4.2, type: 0 },
      { x: -8.4, z: 5.2, s: 4.1, rot: 0.9, type: 1 },
      // Right side dispersed forest
      { x: 9.8, z: -16.2, s: 4.9, rot: 1.2, type: 1 },
      { x: 14.8, z: -11.5, s: 5.4, rot: 3.3, type: 0 },
      { x: 11.4, z: -6.8, s: 4.2, rot: 4.1, type: 2 },
      { x: 9.6, z: 0.4, s: 3.8, rot: 2.1, type: 0 },
      { x: 14.5, z: 2.6, s: 4.7, rot: 0.7, type: 2 },
      { x: 8.8, z: 5.4, s: 4.2, rot: 5.0, type: 1 },
      // Distant scattered treeline behind pinsetter & framing Santa's House
      { x: -18.5, z: -20.5, s: 5.4, rot: 0.8, type: 0 },
      { x: -17.0, z: -26.5, s: 5.8, rot: 2.2, type: 2 },
      { x: -6.2, z: -24.5, s: 5.2, rot: 1.5, type: 1 },
      { x: -4.2, z: -21.8, s: 5.1, rot: 2.4, type: 2 },
      { x: 4.6, z: -22.4, s: 5.3, rot: 3.9, type: 0 },
      { x: 12.2, z: -23.0, s: 5.6, rot: 0.3, type: 1 },
      { x: -15.4, z: -15.8, s: 4.4, rot: 3.1, type: 1 },
      { x: -6.5, z: -18.8, s: 4.6, rot: 1.9, type: 0 }
    ];

    for (const p of treePlacements) {
      const clone = treeTemplates[p.type].clone();
      clone.scale.setScalar(p.s);
      // Models are centered around y=0 with min y ~ -0.47, snow floor is at y = -0.22
      clone.position.set(p.x, -0.22 + p.s * 0.45, p.z);
      clone.rotation.y = p.rot;
      this.scene.add(clone);
    }

    // 1b. Splash-only Santa's House backdrop (hidden during gameplay!)
    // Disable dynamic shadow maps on Santa's House to eliminate shadow-frustum flicker on the splash screen
    this.splashBackdropGroup = new THREE.Group();
    const house = santasHouse.scene;
    house.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        // The model ships double-sided, which draws the back faces of its overlapping inner
        // shells; those fight the outer walls for depth and flicker as the splash camera sways.
        o.material.side = THREE.FrontSide;
      }
    });
    const houseScale = 14.5;
    house.scale.setScalar(houseScale);
    // SantasHouse minY is -0.28, snow floor is at y = -0.22
    house.position.set(-12.0, -0.22 + houseScale * 0.28, -22.8);
    house.rotation.y = 0.25;
    this.splashBackdropGroup.add(house);

    // Warm golden glow illuminating Santa's House on the splash screen
    const houseGlow = new THREE.PointLight('#ffcf7a', 3.4, 28);
    houseGlow.position.set(-11.0, 3.6, -16.8);
    this.splashBackdropGroup.add(houseGlow);
    this.scene.add(this.splashBackdropGroup);

    // 2. Setup Smashable Outhouse on the LEFT (~10% smaller)
    this.setupBuilding('left', 'Outhouse', outhouse.scene, {
      x: -3.55,
      z: -4.2,
      scale: 2.6,
      rotY: Math.PI * 0.22,
      hitRadius: 1.25
    });

    this.setupOuthouseElf(outhouseElf, this.buildings.left);
    this.buildUrinalSpot();

    // 3. Setup Smashable Cottage on the RIGHT (much bigger!) + Festive Front Christmas Lights
    this.setupBuilding('right', 'Cottage', cottage.scene, {
      x: 5.15,
      z: -4.8,
      scale: 6.2,
      rotY: -Math.PI * 0.22,
      hitRadius: 2.65
    });

    // Add colorful glowing Christmas lights along the front of the Cottage to brighten it up!
    const cottageB = this.buildings.right;
    if (cottageB) {
      const lightsGroup = new THREE.Group();
      const colors = ['#ff4d5a', '#ffd166', '#2ee66b', '#4cc9f0', '#ff924c'];
      const bulbGeo = new THREE.SphereGeometry(0.085, 10, 10);
      const mats = colors.map(
        (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2.0, roughness: 0.2 })
      );

      // Front eave light string (9 glowing bulbs curving gently across the front porch)
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const lx = -1.85 + t * 3.7;
        const ly = 2.05 - Math.sin(t * Math.PI) * 0.16;
        const lz = 2.05;
        const bulb = new THREE.Mesh(bulbGeo, mats[i % mats.length]);
        bulb.position.set(lx, ly, lz);
        lightsGroup.add(bulb);
      }

      // Warm front fill light brightening the entire Cottage facade
      const cottageLight = new THREE.PointLight('#ffe0a3', 3.0, 11);
      cottageLight.position.set(0, 1.9, 3.1);
      lightsGroup.add(cottageLight);

      // Place lightsGroup in world space aligned with the Cottage's position & facing angle
      lightsGroup.position.set(5.15, 0, -4.8);
      lightsGroup.rotation.y = -Math.PI * 0.22;
      this.scene.add(lightsGroup);
      cottageB.lightsGroup = lightsGroup;
    }
  }

  setSplashBackdropVisible(visible) {
    if (this.splashBackdropGroup) {
      this.splashBackdropGroup.visible = Boolean(visible);
    }
  }

  setupBuilding(side, label, gltfScene, cfg) {
    let mainMesh = null;
    gltfScene.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (!mainMesh) mainMesh = o;
      }
    });

    const root = new THREE.Group();
    root.add(gltfScene);
    root.scale.setScalar(cfg.scale);
    root.position.set(cfg.x, -0.22 + cfg.scale * 0.47, cfg.z);
    root.rotation.y = cfg.rotY;
    this.scene.add(root);
    root.updateMatrixWorld(true);

    const bakedPieces = mainMesh ? extractBakedPieces(mainMesh, 34) : [];

    this.buildings[side] = {
      side,
      label,
      root,
      mesh: mainMesh,
      bakedPieces,
      center: new THREE.Vector3(cfg.x, cfg.scale * 0.4, cfg.z),
      hitRadius: cfg.hitRadius,
      smashed: false
    };
  }

  /** The elf sitting in the outhouse: out of sight until the outhouse is smashed, then it bolts. */
  setupOuthouseElf(gltf, outhouse) {
    if (!gltf || !outhouse) return;
    const model = gltf.scene;
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        // A running skinned mesh strays far from its rest-pose bounds, so it must never be culled by them
        o.frustumCulled = false;
      }
    });
    const height = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).y || 1;
    const root = new THREE.Group();
    root.add(model);
    root.scale.setScalar(1.3 / height);
    root.visible = false;
    this.scene.add(root);

    const mixer = new THREE.AnimationMixer(model);
    const runClip =
      gltf.animations.find((c) => c.name === 'run_fast_5') ||
      gltf.animations.find((c) => /run/i.test(c.name)) ||
      gltf.animations[0];
    const run = runClip ? mixer.clipAction(runClip) : null;
    if (run) run.timeScale = 1.25;
    const idleClip = gltf.animations.find((c) => /urinal/i.test(c.name));
    const idle = idleClip ? mixer.clipAction(idleClip) : null;

    // Out of the outhouse, through the gap in the left-hand trees, round the back of them,
    // and in behind the pinsetter wall to the urinal
    const y = -0.22;
    const path = new THREE.CatmullRomCurve3(
      [
        [outhouse.center.x, outhouse.center.z],
        [-5.6, -7.6],
        [-8.6, -11.6],
        [-10.6, -15.2],
        [-10.2, -18.6],
        [-8.4, -21.2],
        [-5.5, -20.4],
        [-3.4, -17.6],
        [-1.6, -15.5],
        [URINAL_SPOT.x, URINAL_SPOT.z]
      ].map(([x, z]) => new THREE.Vector3(x, y, z)),
      false,
      'centripetal'
    );

    this.outhouseElf = {
      root,
      mixer,
      run,
      idle,
      path,
      pathLength: path.getLength(),
      travelled: 0,
      speed: 7.2,
      state: 'hidden' // 'hidden' | 'running' | 'idle'
    };
  }

  startOuthouseElfEscape() {
    const elf = this.outhouseElf;
    if (!elf || !this.crude) return;
    elf.travelled = 0;
    elf.state = 'running';
    elf.mixer.stopAllAction();
    if (elf.run) elf.run.reset().play();
    this.placeOuthouseElfOnPath();
    elf.root.visible = true;
  }

  placeOuthouseElfOnPath() {
    const elf = this.outhouseElf;
    const u = Math.min(1, elf.travelled / elf.pathLength);
    elf.path.getPointAt(u, elf.root.position);
    const tangent = elf.path.getTangentAt(u, _elfTangent);
    elf.root.rotation.y = Math.atan2(tangent.x, tangent.z);
  }

  resetOuthouseElf() {
    const elf = this.outhouseElf;
    if (!elf) return;
    elf.state = 'hidden';
    elf.root.visible = false;
    elf.mixer.stopAllAction();
  }

  /** The easter egg behind the pinsetter wall: a urinal on a plank screen, with yellow snow under it. */
  buildUrinalSpot() {
    const group = new THREE.Group();
    const snowY = -0.22;
    const porcelain = new THREE.MeshStandardMaterial({ color: '#f4f7fa', roughness: 0.18, metalness: 0.05 });
    const chrome = new THREE.MeshStandardMaterial({ color: '#c9d3de', roughness: 0.2, metalness: 0.9 });
    const wood = new THREE.MeshStandardMaterial({ color: '#6b4222', roughness: 0.85 });
    const snow = new THREE.MeshStandardMaterial({ color: '#f2f8ff', roughness: 0.9 });

    // Plank screen the urinal hangs on
    for (let i = 0; i < 4; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.55 + (i % 2) * 0.08, 0.07), wood);
      plank.position.set(-0.48 + i * 0.32, plank.geometry.parameters.height / 2, -0.06);
      plank.rotation.z = (i - 1.5) * 0.012;
      plank.castShadow = true;
      group.add(plank);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.1, 0.05), wood);
    rail.position.set(0, 1.2, -0.115);
    group.add(rail);
    const screenSnow = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.09, 0.14), snow);
    screenSnow.position.set(0, 1.63, -0.06);
    group.add(screenSnow);

    // Porcelain back plate, bowl and lip
    const plate = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 6, 16), porcelain);
    plate.scale.set(1, 1, 0.28);
    plate.position.set(0, 0.74, 0.02);
    group.add(plate);
    const bowl = new THREE.Mesh(
      new THREE.SphereGeometry(0.21, 18, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
      porcelain
    );
    bowl.scale.set(1, 1.15, 0.95);
    bowl.position.set(0, 0.62, 0.17);
    group.add(bowl);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.028, 8, 22), porcelain);
    lip.rotation.x = Math.PI / 2;
    lip.scale.set(1, 0.95, 1);
    lip.position.set(0, 0.62, 0.17);
    group.add(lip);
    const basin = new THREE.Mesh(
      new THREE.CircleGeometry(0.185, 18),
      new THREE.MeshStandardMaterial({ color: '#d8e2ea', roughness: 0.3 })
    );
    basin.rotation.x = -Math.PI / 2;
    basin.position.set(0, 0.6, 0.17);
    group.add(basin);

    // Flush pipe and handle
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.3, 8), chrome);
    pipe.position.set(0, 1.26, 0.03);
    group.add(pipe);
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.07, 10), chrome);
    valve.position.set(0, 1.42, 0.03);
    group.add(valve);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 6), chrome);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(0.1, 1.42, 0.03);
    group.add(handle);

    // Yellow snow: a stained patch with a few tinted lumps
    const yellowSnow = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 28),
      new THREE.MeshStandardMaterial({
        map: createYellowSnowTexture(),
        transparent: true,
        roughness: 0.9,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      })
    );
    yellowSnow.rotation.x = -Math.PI / 2;
    yellowSnow.scale.set(1, 0.8, 1);
    yellowSnow.position.set(0.02, 0.012, 0.3);
    yellowSnow.renderOrder = 2;
    group.add(yellowSnow);
    const lumpMat = new THREE.MeshStandardMaterial({ color: '#f1d94a', roughness: 0.85, flatShading: true });
    for (const [x, z, r] of [[-0.16, 0.2, 0.09], [0.14, 0.14, 0.07], [0.03, 0.34, 0.06], [0.24, 0.36, 0.045]]) {
      const lump = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), lumpMat);
      lump.scale.y = 0.45;
      lump.position.set(x, 0.01, z);
      group.add(lump);
    }

    // The urinal faces the lane, so whoever uses it has their back to the camera
    group.position.set(URINAL_SPOT.x, snowY, URINAL_SPOT.z - 0.68);
    group.visible = this.crude;
    this.scene.add(group);
    this.urinalSpot = group;
  }

  /**
   * Compiles the materials of everything that is hidden until mid-game (the outhouse elf, the urinal),
   * so their first appearance does not stutter. Shader compilation runs in the background where supported.
   */
  warmUp(renderer, camera) {
    const hidden = [this.outhouseElf && this.outhouseElf.root, this.urinalSpot].filter((o) => o && !o.visible);
    for (const o of hidden) o.visible = true;
    // The list of what to compile is taken now; visibility can go straight back
    const done = renderer.compileAsync(this.scene, camera).catch(() => {});
    for (const o of hidden) o.visible = false;
    return done;
  }

  /** Crudeness off removes the outhouse elf, the urinal and the yellow snow. */
  setCrude(flag) {
    this.crude = Boolean(flag);
    if (this.urinalSpot) this.urinalSpot.visible = this.crude;
    if (!this.crude) this.resetOuthouseElf();
  }

  getBuildingTarget(side) {
    return this.buildings[side] || null;
  }

  smashBuilding(side, impactPos, impactVel) {
    const b = this.buildings[side];
    if (!b || b.smashed || !b.mesh) return false;

    b.smashed = true;
    b.root.visible = false;
    if (b.lightsGroup) b.lightsGroup.visible = false;
    b.root.updateMatrixWorld(true);

    const geo = b.mesh.geometry;
    const posAttr = geo.attributes.position;
    const uvAttr = geo.attributes.uv;
    const worldMat = b.mesh.matrixWorld;

    const baseMat = Array.isArray(b.mesh.material) ? b.mesh.material[0].clone() : b.mesh.material.clone();
    baseMat.side = THREE.DoubleSide;

    const tmp = new THREE.Vector3();

    for (const piece of b.bakedPieces) {
      const idxArr = piece.indices;
      const count = idxArr.length;
      if (count < 9) continue;

      // Compute world positions & centroid for this baked piece
      const worldPts = new Float32Array(count * 3);
      let cx = 0, cy = 0, cz = 0;

      for (let i = 0; i < count; i++) {
        const vi = idxArr[i];
        tmp.fromBufferAttribute(posAttr, vi).applyMatrix4(worldMat);
        worldPts[i * 3] = tmp.x;
        worldPts[i * 3 + 1] = tmp.y;
        worldPts[i * 3 + 2] = tmp.z;
        cx += tmp.x;
        cy += tmp.y;
        cz += tmp.z;
      }
      cx /= count;
      cy /= count;
      cz /= count;

      const localPos = new Float32Array(count * 3);
      const uvs = uvAttr ? new Float32Array(count * 2) : null;
      let maxRSq = 0;

      for (let i = 0; i < count; i++) {
        const lx = worldPts[i * 3] - cx;
        const ly = worldPts[i * 3 + 1] - cy;
        const lz = worldPts[i * 3 + 2] - cz;
        localPos[i * 3] = lx;
        localPos[i * 3 + 1] = ly;
        localPos[i * 3 + 2] = lz;
        const dSq = lx * lx + ly * ly + lz * lz;
        if (dSq > maxRSq) maxRSq = dSq;

        if (uvs) {
          const vi = idxArr[i];
          uvs[i * 2] = uvAttr.getX(vi);
          uvs[i * 2 + 1] = uvAttr.getY(vi);
        }
      }

      const pieceGeo = new THREE.BufferGeometry();
      pieceGeo.setAttribute('position', new THREE.BufferAttribute(localPos, 3));
      if (uvs) pieceGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      pieceGeo.computeVertexNormals();

      const pieceMesh = new THREE.Mesh(pieceGeo, baseMat);
      pieceMesh.position.set(cx, cy, cz);
      pieceMesh.castShadow = true;
      pieceMesh.receiveShadow = true;
      this.scene.add(pieceMesh);

      // Keep the snowy base piece firmly stuck in the ground!
      if (piece.isSnowBase) {
        this.debris.push({
          mesh: pieceMesh,
          vel: new THREE.Vector3(),
          angVel: new THREE.Vector3(),
          radius: 0.1,
          isStatic: true
        });
        continue;
      }

      const radius = Math.max(0.12, Math.min(0.45, Math.sqrt(maxRSq) * 0.42));

      // Explosive velocity radiating from impact point + ball momentum
      const outward = new THREE.Vector3(cx - impactPos.x, cy - impactPos.y + 0.6, cz - impactPos.z);
      const dist = Math.max(0.5, outward.length());
      outward.normalize();
      const force = THREE.MathUtils.clamp(9.0 / dist, 2.2, 8.5);

      const vel = new THREE.Vector3(
        outward.x * force + impactVel.x * 0.35 + (Math.random() - 0.5) * 2.2,
        2.6 + Math.random() * 4.5 + force * 0.4,
        outward.z * force + impactVel.z * 0.35 + (Math.random() - 0.5) * 2.2
      );

      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 11,
        (Math.random() - 0.5) * 11,
        (Math.random() - 0.5) * 11
      );

      this.debris.push({ mesh: pieceMesh, vel, angVel, radius });
    }

    if (side === 'left') this.startOuthouseElfEscape();

    this.onStatus(
      side === 'left'
        ? 'BOOM!! GUTTER-JUMP SMASHED THE OUTHOUSE!'
        : 'CRASH!! GUTTER-JUMP DEMOLISHED THE COTTAGE!'
    );
    return true;
  }

  rebuildBuildings() {
    for (const d of this.debris) {
      this.scene.remove(d.mesh);
      d.mesh.geometry.dispose();
    }
    this.debris.length = 0;
    this.resetOuthouseElf();

    for (const b of Object.values(this.buildings)) {
      b.smashed = false;
      b.root.visible = true;
      if (b.lightsGroup) b.lightsGroup.visible = true;
    }
  }

  update(dt) {
    const gravity = -16.0;
    const snowY = -0.22;

    const elf = this.outhouseElf;
    if (elf && elf.state !== 'hidden') {
      elf.mixer.update(dt);
      if (elf.state === 'running') {
        elf.travelled += elf.speed * dt;
        this.placeOuthouseElfOnPath();
        if (elf.travelled >= elf.pathLength) {
          elf.state = 'idle';
          if (elf.idle) {
            elf.idle.reset().play();
            if (elf.run) elf.run.crossFadeTo(elf.idle, 0.3, false);
          } else if (elf.run) {
            elf.run.stop();
          }
        }
      } else {
        // Turn to face the urinal, away from the lane
        let diff = Math.PI - elf.root.rotation.y;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        elf.root.rotation.y += diff * Math.min(1, dt * 9);
      }
    }

    for (const d of this.debris) {
      if (d.isStatic) continue;
      d.vel.y += gravity * dt;
      d.mesh.position.addScaledVector(d.vel, dt);

      d.mesh.rotation.x += d.angVel.x * dt;
      d.mesh.rotation.y += d.angVel.y * dt;
      d.mesh.rotation.z += d.angVel.z * dt;

      const floorY = snowY + d.radius;
      if (d.mesh.position.y < floorY) {
        d.mesh.position.y = floorY;
        if (Math.abs(d.vel.y) > 0.7) {
          d.vel.y = -d.vel.y * 0.35;
          d.vel.x *= 0.74;
          d.vel.z *= 0.74;
          d.angVel.multiplyScalar(0.7);
        } else {
          d.vel.y = 0;
          d.vel.x *= Math.pow(0.06, dt);
          d.vel.z *= Math.pow(0.06, dt);
          d.angVel.multiplyScalar(Math.pow(0.04, dt));
        }
      }
    }
  }
}
