import * as THREE from 'three';
import { LANE_END_Z, LANE_WIDTH } from './alleyScene.js';

// Pin-carry tuning: which flying chunks may nudge a standing elf
const PART_HIT_MIN_RADIUS = 0.11;
const PART_HIT_MIN_SPEED = 2.4;
const PART_HIT_MAX_HEIGHT = 1.15;
const PART_HIT_MAX_LIFE = 0.9;

function classifyBoneRegion(boneName) {
  const n = boneName.toLowerCase();
  if (n.includes('head') || n.includes('neck')) return 'head';
  if (n.includes('leftarm') || n.includes('leftforearm') || n.includes('leftshoulder') || n.includes('lefthand')) return 'leftArm';
  if (n.includes('rightarm') || n.includes('rightforearm') || n.includes('rightshoulder') || n.includes('righthand')) return 'rightArm';
  if (n.includes('leftupleg') || n.includes('leftleg') || n.includes('leftfoot') || n.includes('lefttoe')) return 'leftLeg';
  if (n.includes('rightupleg') || n.includes('rightleg') || n.includes('rightfoot') || n.includes('righttoe')) return 'rightLeg';
  return 'torso';
}

/**
 * Finds the open rims of a part: the edges that belong to only one of its triangles, joined into loops.
 * Each loop is where the part was cut from its neighbor (a neck, a shoulder, a boot top) and is what
 * gets capped so the piece is solid instead of a hollow shell. Returns loops of vertex indices.
 */
function findOpenLoops(indices, vertToPosId) {
  const edgeUse = new Map();
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  for (let i = 0; i < indices.length; i += 3) {
    for (let e = 0; e < 3; e++) {
      const k = key(vertToPosId[indices[i + e]], vertToPosId[indices[i + ((e + 1) % 3)]]);
      edgeUse.set(k, (edgeUse.get(k) || 0) + 1);
    }
  }

  // Rim edges keyed by the welded position they start from, in the triangle's winding order
  const nextFrom = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    for (let e = 0; e < 3; e++) {
      const from = indices[i + e];
      const to = indices[i + ((e + 1) % 3)];
      if (edgeUse.get(key(vertToPosId[from], vertToPosId[to])) === 1) {
        nextFrom.set(vertToPosId[from], { vertex: from, toPos: vertToPosId[to] });
      }
    }
  }

  const loops = [];
  const visited = new Set();
  for (const startPos of nextFrom.keys()) {
    if (visited.has(startPos)) continue;
    const loop = [];
    let pos = startPos;
    while (nextFrom.has(pos) && !visited.has(pos)) {
      visited.add(pos);
      const edge = nextFrom.get(pos);
      loop.push(edge.vertex);
      pos = edge.toPos;
    }
    // Only closed rims are capped
    if (pos === startPos && loop.length >= 3) loops.push(loop);
  }
  return loops;
}

/** Mottled raw-meat reds for the inside of a piece when cartoon blood is on. */
function createFleshTexture(seed) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const bases = ['#a3101f', '#8c0d1a', '#b51a2b'];
  ctx.fillStyle = bases[seed % bases.length];
  ctx.fillRect(0, 0, 128, 128);
  const blotches = ['#d42a3c', '#6e0812', '#e0495a', '#990f20', '#c21f33', '#f08a94'];
  for (let i = 0; i < 46; i++) {
    ctx.globalAlpha = 0.25 + rand() * 0.45;
    ctx.fillStyle = blotches[Math.floor(rand() * blotches.length)];
    ctx.beginPath();
    ctx.ellipse(rand() * 128, rand() * 128, 4 + rand() * 16, 3 + rand() * 10, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A peppermint pinwheel for the inside of a piece when cartoon blood is off. */
function createPeppermintTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#d62839';
  const wedges = 8;
  for (let w = 0; w < wedges; w++) {
    const a0 = (w / wedges) * Math.PI * 2;
    const a1 = a0 + Math.PI / wedges;
    // Curved wedges: the outer edge is swept round a little from the center
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.quadraticCurveTo(64 + Math.cos(a0 + 0.5) * 50, 64 + Math.sin(a0 + 0.5) * 50, 64 + Math.cos(a0 + 0.9) * 96, 64 + Math.sin(a0 + 0.9) * 96);
    ctx.lineTo(64 + Math.cos(a1 + 0.9) * 96, 64 + Math.sin(a1 + 0.9) * 96);
    ctx.quadraticCurveTo(64 + Math.cos(a1 + 0.5) * 50, 64 + Math.sin(a1 + 0.5) * 50, 64, 64);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Precomputes triangle groupings for the elf SkinnedMesh once on load:
 *  - 'islands': the 12 actual position-welded 3D mesh sub-parts (hat, boots, hands, eyes, body)
 *  - 'toy': keeps the 11 distinct accessory islands AND splits the main body into head, torso, arms, legs
 */
export function analyzeElfParts(skinnedMesh) {
  const geo = skinnedMesh.geometry;
  const posAttr = geo.attributes.position;
  const indexAttr = geo.index;
  const skinIdxAttr = geo.attributes.skinIndex;
  const bones = skinnedMesh.skeleton.bones;

  const vertCount = posAttr.count;
  const triCount = indexAttr.count / 3;

  // Weld vertices by quantized 3D position so UV seams stay joined within each physical part
  const posKeyToId = new Map();
  const vertToPosId = new Int32Array(vertCount);
  let nextPosId = 0;

  for (let i = 0; i < vertCount; i++) {
    const x = Math.round(posAttr.getX(i) * 10000);
    const y = Math.round(posAttr.getY(i) * 10000);
    const z = Math.round(posAttr.getZ(i) * 10000);
    const key = `${x},${y},${z}`;
    let id = posKeyToId.get(key);
    if (id === undefined) {
      id = nextPosId++;
      posKeyToId.set(key, id);
    }
    vertToPosId[i] = id;
  }

  // Union-find over triangles
  const parent = new Int32Array(nextPosId);
  for (let i = 0; i < nextPosId; i++) parent[i] = i;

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
    const a = vertToPosId[indexAttr.getX(t * 3)];
    const b = vertToPosId[indexAttr.getX(t * 3 + 1)];
    const c = vertToPosId[indexAttr.getX(t * 3 + 2)];
    union(a, b);
    union(b, c);
  }

  // Group triangles by connected island
  const islandMap = new Map();
  for (let t = 0; t < triCount; t++) {
    const a = indexAttr.getX(t * 3);
    const b = indexAttr.getX(t * 3 + 1);
    const c = indexAttr.getX(t * 3 + 2);
    const cid = find(vertToPosId[a]);
    let arr = islandMap.get(cid);
    if (!arr) {
      arr = [];
      islandMap.set(cid, arr);
    }
    arr.push(a, b, c);
  }

  // Find the largest island (main body)
  let largestCid = null;
  let largestLen = 0;
  for (const [cid, arr] of islandMap.entries()) {
    if (arr.length > largestLen) {
      largestLen = arr.length;
      largestCid = cid;
    }
  }

  // Build 'islands' list (filter out tiny dust < 30 tris if any)
  const islands = [];
  for (const [cid, arr] of islandMap.entries()) {
    if (arr.length >= 90) {
      islands.push({ name: cid === largestCid ? 'body' : `island_${cid}`, indices: arr, capLoops: findOpenLoops(arr, vertToPosId) });
    }
  }

  // Build 'toy' list: keep all non-body islands, split body by bone region
  const toyGroups = new Map();
  for (const [cid, arr] of islandMap.entries()) {
    if (arr.length < 90) continue;
    if (cid !== largestCid) {
      toyGroups.set(`island_${cid}`, arr);
    } else {
      for (let i = 0; i < arr.length; i += 3) {
        const a = arr[i];
        const b = arr[i + 1];
        const c = arr[i + 2];
        const boneIdx = skinIdxAttr ? skinIdxAttr.getX(a) : 0;
        const boneName = bones[boneIdx]?.name || 'torso';
        const region = classifyBoneRegion(boneName);
        let rArr = toyGroups.get(region);
        if (!rArr) {
          rArr = [];
          toyGroups.set(region, rArr);
        }
        rArr.push(a, b, c);
      }
    }
  }

  const toy = [];
  for (const [name, indices] of toyGroups.entries()) {
    if (indices.length >= 90) {
      toy.push({ name, indices, capLoops: findOpenLoops(indices, vertToPosId) });
    }
  }

  return { islands, toy };
}

export class ShatteredPartsManager {
  constructor(scene) {
    this.scene = scene;
    this.parts = []; // Active flying/resting rigid part objects
    this.partMaterialCache = null;
    this.fleshMaterials = null;
    this.peppermintMaterial = null;
  }

  /** What shows inside a broken piece: raw flesh with cartoon blood on, peppermint candy with it off. */
  getInsideMaterial(gory) {
    if (!gory) {
      if (!this.peppermintMaterial) {
        this.peppermintMaterial = new THREE.MeshStandardMaterial({
          map: createPeppermintTexture(),
          roughness: 0.35,
          side: THREE.DoubleSide
        });
      }
      return this.peppermintMaterial;
    }
    if (!this.fleshMaterials) {
      this.fleshMaterials = [1, 2, 3, 4].map(
        (seed) => new THREE.MeshStandardMaterial({ map: createFleshTexture(seed), roughness: 0.45, side: THREE.DoubleSide })
      );
    }
    return this.fleshMaterials[Math.floor(Math.random() * this.fleshMaterials.length)];
  }

  /** Builds the interior textures ahead of the first shatter, which would otherwise stall on drawing them. */
  warmUp(renderer) {
    this.getInsideMaterial(false);
    this.getInsideMaterial(true);
    for (const mat of [this.peppermintMaterial, ...this.fleshMaterials]) renderer.initTexture(mat.map);
  }

  getPartMaterial(sourceMaterial) {
    if (!this.partMaterialCache) {
      const mat = Array.isArray(sourceMaterial) ? sourceMaterial[0].clone() : sourceMaterial.clone();
      mat.side = THREE.DoubleSide;
      this.partMaterialCache = mat;
    }
    return this.partMaterialCache;
  }

  shatterElf(elfRoot, skinnedMesh, partsCatalog, splitStyle, impulseVec, bloodManager = null, sourceElfIndex = -1) {
    elfRoot.updateMatrixWorld(true);
    skinnedMesh.skeleton.update();

    const groups = splitStyle === 'islands' ? partsCatalog.islands : partsCatalog.toy;
    const geo = skinnedMesh.geometry;
    const posAttr = geo.attributes.position;
    const uvAttr = geo.attributes.uv;
    const worldMatrix = skinnedMesh.matrixWorld;
    const mat = this.getPartMaterial(skinnedMesh.material);

    // Pre-skin all vertices once into a Float32Array in world space
    const vertCount = posAttr.count;
    const skinnedWorldPos = new Float32Array(vertCount * 3);
    const tmp = new THREE.Vector3();

    // Only compute vertices that appear in our parts
    const computed = new Uint8Array(vertCount);
    for (const group of groups) {
      const idx = group.indices;
      for (let i = 0; i < idx.length; i++) {
        const vi = idx[i];
        if (computed[vi]) continue;
        computed[vi] = 1;
        tmp.fromBufferAttribute(posAttr, vi);
        skinnedMesh.applyBoneTransform(vi, tmp);
        tmp.applyMatrix4(worldMatrix);
        skinnedWorldPos[vi * 3] = tmp.x;
        skinnedWorldPos[vi * 3 + 1] = tmp.y;
        skinnedWorldPos[vi * 3 + 2] = tmp.z;
      }
    }

    // Compute elf overall center for outward radial burst
    const elfCenter = new THREE.Vector3();
    elfRoot.getWorldPosition(elfCenter);
    elfCenter.y += 0.65;

    // Trigger cartoon blood burst!
    if (bloodManager) {
      bloodManager.burstBlood(elfRoot.position, 26);
    }

    for (const group of groups) {
      const idx = group.indices;
      const triVertCount = idx.length;

      // Compute part centroid
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < triVertCount; i++) {
        const vi = idx[i];
        cx += skinnedWorldPos[vi * 3];
        cy += skinnedWorldPos[vi * 3 + 1];
        cz += skinnedWorldPos[vi * 3 + 2];
      }
      cx /= triVertCount;
      cy /= triVertCount;
      cz /= triVertCount;

      // Each open rim is closed with a fan of triangles around its center
      const capLoops = group.capLoops || [];
      let capVertCount = 0;
      for (const loop of capLoops) capVertCount += loop.length * 3;

      const positions = new Float32Array((triVertCount + capVertCount) * 3);
      const uvs = uvAttr ? new Float32Array((triVertCount + capVertCount) * 2) : null;
      let maxDistSq = 0;

      for (let i = 0; i < triVertCount; i++) {
        const vi = idx[i];
        const lx = skinnedWorldPos[vi * 3] - cx;
        const ly = skinnedWorldPos[vi * 3 + 1] - cy;
        const lz = skinnedWorldPos[vi * 3 + 2] - cz;
        positions[i * 3] = lx;
        positions[i * 3 + 1] = ly;
        positions[i * 3 + 2] = lz;

        const dSq = lx * lx + ly * ly + lz * lz;
        if (dSq > maxDistSq) maxDistSq = dSq;

        if (uvs) {
          uvs[i * 2] = uvAttr.getX(vi);
          uvs[i * 2 + 1] = uvAttr.getY(vi);
        }
      }

      let write = triVertCount;
      for (const loop of capLoops) {
        let mx = 0, my = 0, mz = 0;
        for (const vi of loop) {
          mx += skinnedWorldPos[vi * 3];
          my += skinnedWorldPos[vi * 3 + 1];
          mz += skinnedWorldPos[vi * 3 + 2];
        }
        mx = mx / loop.length - cx;
        my = my / loop.length - cy;
        mz = mz / loop.length - cz;
        for (let k = 0; k < loop.length; k++) {
          // Center, then two neighbors on the rim. The texture is mapped as a disc around the center.
          const corners = [null, k, (k + 1) % loop.length];
          for (const corner of corners) {
            if (corner === null) {
              positions.set([mx, my, mz], write * 3);
              if (uvs) uvs.set([0.5, 0.5], write * 2);
            } else {
              const vi = loop[corner];
              positions.set(
                [skinnedWorldPos[vi * 3] - cx, skinnedWorldPos[vi * 3 + 1] - cy, skinnedWorldPos[vi * 3 + 2] - cz],
                write * 3
              );
              const turn = (corner / loop.length) * Math.PI * 2;
              if (uvs) uvs.set([0.5 + Math.cos(turn) * 0.5, 0.5 + Math.sin(turn) * 0.5], write * 2);
            }
            write++;
          }
        }
      }

      const partGeo = new THREE.BufferGeometry();
      partGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      if (uvs) partGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      partGeo.computeVertexNormals();
      partGeo.addGroup(0, triVertCount, 0);
      partGeo.addGroup(triVertCount, capVertCount, 1);

      const gory = Boolean(bloodManager && bloodManager.enabled);
      const mesh = new THREE.Mesh(partGeo, [mat, this.getInsideMaterial(gory)]);
      mesh.position.set(cx, cy, cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      const radius = Math.max(0.06, Math.min(0.22, Math.sqrt(maxDistSq) * 0.48));

      // Burst chunks radially around the lane & pin deck (NOT blown back into obscurity!)
      const angle = Math.random() * Math.PI * 2;
      const radialSpeed = 1.8 + Math.random() * 3.4;
      const vel = new THREE.Vector3(
        Math.cos(angle) * radialSpeed + impulseVec.x * 0.14,
        2.4 + Math.random() * 3.8,
        // Bias slightly forward/around the pin deck so chunks land visibly on the lane!
        Math.sin(angle) * radialSpeed + 1.1 + impulseVec.z * 0.08
      );

      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16
      );

      this.parts.push({
        mesh,
        vel,
        angVel,
        radius,
        sourceElfIndex,
        hasHitPin: false,
        swept: false,
        bloodManager,
        splatCount: 0,
        life: 0
      });
    }
  }

  pushWithSweeper(sweeperZ) {
    for (const p of this.parts) {
      if (p.mesh.position.z >= sweeperZ - 0.25 && p.mesh.position.z <= sweeperZ + 0.85) {
        p.mesh.position.z = sweeperZ - 0.28;
        p.vel.z = Math.min(p.vel.z, -5.5);
        p.vel.y = Math.max(p.vel.y, 0.4);
        p.swept = true;
      }
    }
  }

  /**
   * @param {number} dt
   * @param {{ elves: object[], elfRadius: number, knockThreshold: number, onPartImpact: (elf: object, knockVel: THREE.Vector3) => void } | null} hitOptions
   *   When given, heavy fast-moving chunks can nudge standing elves (pin carry).
   */
  update(dt, hitOptions = null) {
    const gravity = -15.5;
    const halfLane = LANE_WIDTH / 2 + 0.32;

    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life += dt;

      p.vel.y += gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);

      p.mesh.rotation.x += p.angVel.x * dt;
      p.mesh.rotation.y += p.angVel.y * dt;
      p.mesh.rotation.z += p.angVel.z * dt;

      const overPit = p.swept && p.mesh.position.z < LANE_END_Z - 0.15;
      const floorY = overPit ? -3.0 : p.radius;

      // Bounce off back curtain wall unless being actively swept into pit
      if (!p.swept && p.mesh.position.z < LANE_END_Z + 0.15) {
        p.mesh.position.z = LANE_END_Z + 0.15;
        p.vel.z = Math.abs(p.vel.z) * 0.55;
      }

      if (p.mesh.position.y < floorY) {
        p.mesh.position.y = floorY;
        if (Math.abs(p.vel.y) > 0.6) {
          // Stamp cartoon blood splat on first 2 bounces!
          if (p.bloodManager && p.splatCount < 2) {
            p.bloodManager.spawnLaneDecal(
              p.mesh.position.x,
              p.mesh.position.z,
              0.24 + Math.random() * 0.28
            );
            p.splatCount++;
          }
          p.vel.y = -p.vel.y * 0.46;
          p.vel.x *= 0.78;
          p.vel.z *= 0.78;
          p.angVel.multiplyScalar(0.75);
        } else {
          p.vel.y = 0;
          p.vel.x *= Math.pow(0.08, dt);
          p.vel.z *= Math.pow(0.08, dt);
          p.angVel.multiplyScalar(Math.pow(0.05, dt));
        }
      }

      // Soft bounce off candy-cane side rails
      if (!overPit && Math.abs(p.mesh.position.x) > halfLane) {
        p.mesh.position.x = Math.sign(p.mesh.position.x) * halfLane;
        p.vel.x *= -0.5;
      }

      if (hitOptions) this.checkPinCarry(p, hitOptions);

      // Remove parts that fell into the pit
      if (p.mesh.position.y <= -2.6 || p.mesh.position.z < LANE_END_Z - 2.0) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.parts.splice(i, 1);
      }
    }
  }

  /**
   * Pin carry: a heavy chunk that is still flying fast can clip one standing elf.
   * Each chunk contributes to at most one elf, and an elf only topples once the
   * chunks that struck it add up to `knockThreshold`, so a single explosion
   * tips a neighbor now and then instead of clearing the rack.
   */
  checkPinCarry(p, { elves, elfRadius, knockThreshold, onPartImpact }) {
    if (p.swept || p.hasHitPin || p.life >= PART_HIT_MAX_LIFE || p.radius < PART_HIT_MIN_RADIUS) return;
    if (p.mesh.position.y >= PART_HIT_MAX_HEIGHT) return;
    const hSpeed = Math.hypot(p.vel.x, p.vel.z);
    if (hSpeed <= PART_HIT_MIN_SPEED) return;

    const reach = elfRadius + p.radius * 0.75;
    const reachSq = reach * reach;
    for (const elf of elves) {
      if (elf.index === p.sourceElfIndex) continue;
      if (elf.state !== 'standing' && elf.state !== 'waving' && elf.state !== 'dancing') continue;
      const dx = elf.root.position.x - p.mesh.position.x;
      const dz = elf.root.position.z - p.mesh.position.z;
      if (dx * dx + dz * dz >= reachSq) continue;
      // Only chunks travelling toward the elf count; ones spawned beside it and flying away do not
      if (dx * p.vel.x + dz * p.vel.z <= 0) continue;

      p.hasHitPin = true;
      const knockVel = new THREE.Vector3(p.vel.x, 0, p.vel.z);
      p.vel.x *= -0.35;
      p.vel.z *= -0.35;

      elf.partImpulseAccum = (elf.partImpulseAccum || 0) + hSpeed * (p.radius / 0.18);
      if (elf.partImpulseAccum >= knockThreshold) {
        elf.partImpulseAccum = 0;
        onPartImpact(elf, knockVel);
      }
      return;
    }
  }

  clearAll() {
    for (const p of this.parts) {
      this.scene.remove(p.mesh);
      p.mesh.geometry.dispose();
    }
    this.parts.length = 0;
  }
}
