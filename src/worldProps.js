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

export class WorldPropsManager {
  constructor(scene, onStatus) {
    this.scene = scene;
    this.onStatus = onStatus || (() => {});
    this.buildings = {}; // 'left' (outhouse) | 'right' (cottage)
    this.debris = [];    // Active flying building pieces
  }

  loadGLB(url) {
    return loadCachedGLB(url);
  }

  async loadAll() {
    const [tree1, tree2, tree3, outhouse, cottage, santasHouse] = await Promise.all([
      this.loadGLB('/models/tree1.glb'),
      this.loadGLB('/models/tree2.glb'),
      this.loadGLB('/models/tree3.glb'),
      this.loadGLB('/models/outhouse.glb'),
      this.loadGLB('/models/cottage.glb'),
      this.loadGLB('/models/SantasHouse.glb')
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

    for (const b of Object.values(this.buildings)) {
      b.smashed = false;
      b.root.visible = true;
      if (b.lightsGroup) b.lightsGroup.visible = true;
    }
  }

  update(dt) {
    const gravity = -16.0;
    const snowY = -0.22;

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
