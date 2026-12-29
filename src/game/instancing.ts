import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';
import type { TrackSample, ClippingZone } from './track';
import { fbm2D, ridgedNoise2D } from './noise';
import { createBotanicalCardTexture } from './natureKit';

function createSeededRandom(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

export function createInstancedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: THREE.Matrix4[],
  colors?: THREE.Color[],
  castShadow = false,
  receiveShadow = false
): THREE.InstancedMesh | null {
  if (matrices.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    mesh.setMatrixAt(i, matrices[i]);
    if (colors && colors[i]) {
      mesh.setColorAt(i, colors[i]);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (colors && mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.computeBoundingSphere();
  return mesh;
}

export interface TunnelInstancingParams {
  samples: TrackSample[];
  tunnelStart: number;
  tunnelEnd: number;
  halfW: number;
  textures: ProceduralTexturePack;
}

export function buildInstancedTunnel(params: TunnelInstancingParams): {
  group: THREE.Group;
  stripPositions: THREE.Vector3[];
} {
  const { samples, tunnelStart, tunnelEnd, halfW, textures } = params;
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();

  const archMatrices: THREE.Matrix4[] = [];
  const lightMatrices: THREE.Matrix4[] = [];
  const wallLightMatrices: THREE.Matrix4[] = [];
  const stripPositions: THREE.Vector3[] = [];

  for (let i = tunnelStart; i <= tunnelEnd; i += 2) {
    const sp = samples[i];
    const yaw = Math.atan2(sp.tangent.x, sp.tangent.z);

    dummy.position.copy(sp.position);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    archMatrices.push(dummy.matrix.clone());

    if (i % 4 === 0) {
      dummy.position.copy(sp.position);
      dummy.position.y += halfW + 0.1;
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lightMatrices.push(dummy.matrix.clone());
      stripPositions.push(dummy.position.clone());
    }

    // Side emergency amber reflector strips along tunnel walls
    if (i % 4 === 2) {
      for (const side of [-1, 1] as const) {
        dummy.position.copy(sp.position).addScaledVector(sp.right, side * (halfW + 0.15));
        dummy.position.y += 1.45;
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        wallLightMatrices.push(dummy.matrix.clone());
      }
    }
  }

  const archGeo = new THREE.TorusGeometry(halfW + 1.1, 1.35, 8, 22, Math.PI);
  const archMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: textures.concreteRoughness,
    color: 0x454a54,
    roughness: 1.0,
    side: THREE.DoubleSide,
  });
  const archInst = createInstancedMesh(archGeo, archMat, archMatrices);
  if (archInst) group.add(archInst);

  const stripGeo = new THREE.BoxGeometry(5.6, 0.22, 0.45);
  const stripMat = new THREE.MeshStandardMaterial({
    color: 0xffd599,
    emissive: 0xffaa44,
    emissiveIntensity: 3.4,
  });
  const stripInst = createInstancedMesh(stripGeo, stripMat, lightMatrices);
  if (stripInst) group.add(stripInst);

  const wallStripGeo = new THREE.BoxGeometry(0.16, 0.26, 1.4);
  const wallStripMat = new THREE.MeshStandardMaterial({
    color: 0xffcc88,
    emissive: 0xff8822,
    emissiveIntensity: 2.9,
  });
  const wallStripInst = createInstancedMesh(wallStripGeo, wallStripMat, wallLightMatrices);
  if (wallStripInst) group.add(wallStripInst);

  return { group, stripPositions };
}

export interface StreetlampInstancingParams {
  samples: TrackSample[];
  sampleCount: number;
  tunnelStart: number;
  tunnelEnd: number;
  railOffset: number;
  isSoftwareGl: boolean;
}

export function buildInstancedStreetlamps(params: StreetlampInstancingParams): {
  group: THREE.Group;
  lights: THREE.PointLight[];
  bulbPositions: THREE.Vector3[];
} {
  const { samples, sampleCount, tunnelStart, tunnelEnd, railOffset, isSoftwareGl } = params;
  const group = new THREE.Group();
  const lights: THREE.PointLight[] = [];
  const bulbPositions: THREE.Vector3[] = [];
  const dummy = new THREE.Object3D();

  const poleMatrices: THREE.Matrix4[] = [];
  const armMatrices: THREE.Matrix4[] = [];
  const bulbMatrices: THREE.Matrix4[] = [];

  const lampInterval = 11;
  let lampCount = 0;

  for (let i = 0; i < sampleCount; i += lampInterval) {
    if (i >= tunnelStart && i <= tunnelEnd) continue;
    const sp = samples[i];
    const side = lampCount % 2 === 0 ? -1 : 1;
    const basePos = sp.position.clone().addScaledVector(sp.right, side * (railOffset + 1.05));
    const rightAngle = Math.atan2(sp.right.x, sp.right.z);
    // Align arm along the road's transverse axis pointing inward toward road center
    const inwardYaw = rightAngle + (side === 1 ? Math.PI : 0);

    // Vertical tapered pole (bottom-center pivot via translated geometry)
    dummy.position.copy(basePos);
    dummy.rotation.set(0, inwardYaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleMatrices.push(dummy.matrix.clone());

    // Overhanging bracket arm extending inward over the asphalt
    dummy.position.copy(basePos).addScaledVector(sp.right, -side * 1.15);
    dummy.position.y += 8.1;
    dummy.rotation.set(0, inwardYaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    armMatrices.push(dummy.matrix.clone());

    // Glowing sodium lamp fixture housing
    const bulbPos = basePos.clone().addScaledVector(sp.right, -side * 2.15);
    bulbPos.y += 7.98;
    dummy.position.copy(bulbPos);
    dummy.rotation.set(0, inwardYaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bulbMatrices.push(dummy.matrix.clone());
    bulbPositions.push(bulbPos.clone());

    if (!isSoftwareGl && lampCount % 3 === 0 && lights.length < 14) {
      const pt = new THREE.PointLight(0xffb454, 42, 34, 1.8);
      pt.position.copy(bulbPos);
      pt.position.y -= 0.38;
      group.add(pt);
      lights.push(pt);
    }

    lampCount++;
  }

  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 8.2, 8);
  poleGeo.translate(0, 4.1, 0);
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x2e343d,
    metalness: 0.72,
    roughness: 0.4,
  });

  const armGeo = new THREE.BoxGeometry(0.18, 0.16, 2.6);
  const bulbGeo = new THREE.BoxGeometry(0.36, 0.18, 0.92);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b3,
    emissive: 0xffaa38,
    emissiveIntensity: 4.0,
  });

  const poleInst = createInstancedMesh(poleGeo, poleMat, poleMatrices);
  const armInst = createInstancedMesh(armGeo, poleMat, armMatrices);
  const bulbInst = createInstancedMesh(bulbGeo, bulbMat, bulbMatrices);

  if (poleInst) group.add(poleInst);
  if (armInst) group.add(armInst);
  if (bulbInst) group.add(bulbInst);

  return { group, lights, bulbPositions };
}

export interface RoadsidePropsParams {
  samples: TrackSample[];
  sampleCount: number;
  tunnelStart: number;
  tunnelEnd: number;
  railOffset: number;
  clippingZones: ClippingZone[];
  textures: ProceduralTexturePack;
  queryClosest: (x: number, z: number) => { distSq: number };
}

export function buildInstancedRoadsideProps(params: RoadsidePropsParams): THREE.Group {
  const { samples, sampleCount, tunnelStart, tunnelEnd, railOffset, clippingZones, queryClosest } = params;
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const rand = createSeededRandom(4207);

  // 1. Red-white reflective roadside delineator bollards along guardrails & corners
  const bollardMatrices: THREE.Matrix4[] = [];
  const bollardCapMatrices: THREE.Matrix4[] = [];
  const bollardCapColors: THREE.Color[] = [];

  for (let i = 0; i < sampleCount; i += 2) {
    if (i >= tunnelStart && i <= tunnelEnd) continue;
    const sp = samples[i];
    const isCorner = Math.abs(sp.curvature) > 0.28;
    // Periodic along straights, dense along sweeping curves and hairpins
    if (!isCorner && i % 6 !== 0) continue;

    for (const side of [-1, 1] as const) {
      const p = sp.position.clone().addScaledVector(sp.right, side * (railOffset - 0.14));
      const bankDrop = Math.sin(sp.bank) * (railOffset - 0.14) * side;
      p.y += bankDrop;

      dummy.position.copy(p);
      dummy.rotation.set(0, Math.atan2(sp.tangent.x, sp.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bollardMatrices.push(dummy.matrix.clone());

      // Top reflector ring: bright amber on outside of tight corners, ruby-red/white on straights
      const isOutsideCorner = isCorner && ((sp.curvature > 0 && side === -1) || (sp.curvature < 0 && side === 1));
      dummy.position.y += 1.04;
      dummy.updateMatrix();
      bollardCapMatrices.push(dummy.matrix.clone());
      bollardCapColors.push(
        new THREE.Color(isOutsideCorner ? 0xffae22 : side === 1 ? 0xff4238 : 0xf4f6f9)
      );
    }
  }

  const bollardPostGeo = new THREE.CylinderGeometry(0.065, 0.08, 1.02, 7);
  bollardPostGeo.translate(0, 0.51, 0);
  const bollardPostMat = new THREE.MeshStandardMaterial({ color: 0xe6e8ed, roughness: 0.45, metalness: 0.15 });
  const bollardCapGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.18, 7);
  const bollardCapMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xff8833,
    emissiveIntensity: 1.25,
    roughness: 0.25,
    metalness: 0.2,
  });

  const bPostInst = createInstancedMesh(bollardPostGeo, bollardPostMat, bollardMatrices);
  const bCapInst = createInstancedMesh(bollardCapGeo, bollardCapMat, bollardCapMatrices, bollardCapColors);
  if (bPostInst) group.add(bPostInst);
  if (bCapInst) group.add(bCapInst);

  // 2. Composite Stone Toro Lanterns lining Torii Shrine Straight & Mt. Fuji Overlook
  const lanternMatrices: THREE.Matrix4[] = [];
  for (let i = 0; i < sampleCount; i += 8) {
    if (i >= tunnelStart && i <= tunnelEnd) continue;
    const sp = samples[i];
    const inShrine = sp.s < 0.13 || sp.s > 0.92;
    const inOverlook = sp.s > 0.54 && sp.s < 0.68;
    if (!inShrine && !inOverlook) continue;

    for (const side of [-1, 1] as const) {
      const p = sp.position.clone().addScaledVector(sp.right, side * (railOffset + 2.35));
      // Avoid clipping across adjacent hairpin road segments
      const cl = queryClosest(p.x, p.z);
      if (cl.distSq < railOffset * railOffset) continue;

      dummy.position.set(p.x, p.y - 0.1, p.z);
      dummy.rotation.set(0, Math.atan2(sp.tangent.x, sp.tangent.z) + (rand() - 0.5) * 0.12, 0);
      const sc = 0.92 + rand() * 0.18;
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      lanternMatrices.push(dummy.matrix.clone());
    }
  }

  const stoneMat = new THREE.MeshStandardMaterial({
    map: params.textures.stoneMap,
    normalMap: params.textures.stoneNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: params.textures.stoneRoughness,
    roughness: 1.0,
    metalness: 0.04,
  });
  const lanternLightMat = new THREE.MeshStandardMaterial({
    color: 0xffdea6,
    emissive: 0xff9a2e,
    emissiveIntensity: 3.1,
    roughness: 0.4,
  });

  // Bottom-center pivoted composite geometry layers
  const baseGeo = new THREE.BoxGeometry(0.96, 0.34, 0.96);
  baseGeo.translate(0, 0.17, 0);
  const pillarGeo = new THREE.CylinderGeometry(0.18, 0.24, 1.35, 8);
  pillarGeo.translate(0, 1.01, 0);
  const fireboxGeo = new THREE.BoxGeometry(0.56, 0.56, 0.56);
  fireboxGeo.translate(0, 1.96, 0);
  const capGeo = new THREE.ConeGeometry(0.95, 0.58, 4);
  capGeo.rotateY(Math.PI / 4);
  capGeo.translate(0, 2.52, 0);

  const lBase = createInstancedMesh(baseGeo, stoneMat, lanternMatrices);
  const lPillar = createInstancedMesh(pillarGeo, stoneMat, lanternMatrices);
  const lFire = createInstancedMesh(fireboxGeo, lanternLightMat, lanternMatrices);
  const lCap = createInstancedMesh(capGeo, stoneMat, lanternMatrices);
  if (lBase) group.add(lBase);
  if (lPillar) group.add(lPillar);
  if (lFire) group.add(lFire);
  if (lCap) group.add(lCap);

  // 3. Japanese Nobori Festival Banners near start Torii straight & clipping zones
  const noboriPoleMats: THREE.Matrix4[] = [];
  const noboriClothMats: THREE.Matrix4[] = [];
  const noboriColors: THREE.Color[] = [];
  const bannerPalette = [0xc92c1f, 0xe89b1c, 0x203e6b, 0xf2e9dc];

  const placeNobori = (sp: TrackSample, side: -1 | 1, colorHex: number, jitterY = 0) => {
    const p = sp.position.clone().addScaledVector(sp.right, side * (railOffset + 1.95));
    const yaw = Math.atan2(sp.right.x, sp.right.z) + (side === 1 ? Math.PI : 0);

    dummy.position.set(p.x, p.y - 0.15 + jitterY, p.z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    noboriPoleMats.push(dummy.matrix.clone());

    dummy.position.set(p.x, p.y + 3.05 + jitterY, p.z);
    dummy.rotation.set(0.03, yaw + (rand() - 0.5) * 0.18, 0.04);
    dummy.updateMatrix();
    noboriClothMats.push(dummy.matrix.clone());
    noboriColors.push(new THREE.Color(colorHex));
  };

  // Start / Torii straight rhythmic flags
  for (let i = 2; i < Math.floor(0.095 * sampleCount); i += 5) {
    const sp = samples[i];
    placeNobori(sp, -1, bannerPalette[i % 2 === 0 ? 0 : 1]);
    placeNobori(sp, 1, bannerPalette[i % 2 === 0 ? 0 : 3]);
  }
  // Clipping zone accent clusters
  clippingZones.forEach((zd, idx) => {
    const centerIdx = Math.floor(zd.s * sampleCount) % sampleCount;
    for (let off = -3; off <= 3; off += 3) {
      const sp = samples[(centerIdx + off + sampleCount) % sampleCount];
      placeNobori(sp, zd.side, bannerPalette[(idx + Math.abs(off)) % 2 === 0 ? 1 : 0]);
    }
  });

  const nPoleGeo = new THREE.CylinderGeometry(0.04, 0.055, 4.9, 6);
  nPoleGeo.translate(0, 2.45, 0);
  const nPoleMat = new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.7, metalness: 0.2 });

  const nClothGeo = new THREE.BoxGeometry(0.05, 2.7, 0.92);
  nClothGeo.translate(0, 0, 0.5);
  const nClothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.02 });

  const nPoleInst = createInstancedMesh(nPoleGeo, nPoleMat, noboriPoleMats);
  const nClothInst = createInstancedMesh(nClothGeo, nClothMat, noboriClothMats, noboriColors);
  if (nPoleInst) group.add(nPoleInst);
  if (nClothInst) group.add(nClothInst);

  return group;
}

export interface TerrainInstancingParams {
  halfW: number;
  queryClosest: (x: number, z: number) => { distSq: number };
  terrainHeightAt: (x: number, z: number) => number;
}

export function buildInstancedValleyVillage(params: TerrainInstancingParams): THREE.Group {
  const { halfW, queryClosest, terrainHeightAt } = params;
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const rand = createSeededRandom(9137);

  const houseMatrices: THREE.Matrix4[] = [];
  const houseColors: THREE.Color[] = [];
  const roofMatrices: THREE.Matrix4[] = [];
  const roofColors: THREE.Color[] = [];
  const windowMatrices: THREE.Matrix4[] = [];

  const wallPalette = [0xd8d1c5, 0x8b7e72, 0xb8afa3, 0x5c5550];
  const roofPalette = [0x222933, 0x2d3540, 0x3d2e28, 0x1e242c];
  const minRoadDistSq = (halfW + 16) * (halfW + 16);

  let placed = 0;
  let attempts = 0;
  while (placed < 88 && attempts < 850) {
    attempts++;
    const x = -55 + rand() * 255;
    const z = -155 + rand() * 195;

    // Noise-clustered neighborhood pockets rather than uniform scatter
    const cluster = fbm2D(x * 0.018, z * 0.018, 3, 601);
    if (cluster < 0.42) continue;

    // Avoid tranquil lake basin
    const lakeDist = Math.hypot(x - 85, z + 45);
    if (lakeDist < 76) continue;

    // Avoid road corridor
    const cl = queryClosest(x, z);
    if (cl.distSq < minRoadDistSq) continue;

    const y = terrainHeightAt(x, z);
    if (y < -4.2 || y > 26) continue;

    const yaw = rand() * Math.PI * 2;
    const w = 3.2 + rand() * 3.8;
    const h = 2.6 + rand() * 3.4;
    const d = 3.2 + rand() * 3.6;

    // Grounded house wall box (sunk slightly so slopes never expose gaps)
    dummy.position.set(x, y - 0.8, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    houseMatrices.push(dummy.matrix.clone());
    houseColors.push(new THREE.Color(wallPalette[Math.floor(rand() * wallPalette.length)]));

    // Traditional sloped gabled/hipped dark tile roof
    dummy.position.set(x, y - 0.8 + h, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(w * 1.18, 1.5 + rand() * 0.9, d * 1.18);
    dummy.updateMatrix();
    roofMatrices.push(dummy.matrix.clone());
    roofColors.push(new THREE.Color(roofPalette[Math.floor(rand() * roofPalette.length)]));

    // Warm glowing shoji window beacon near facade
    if (rand() < 0.86) {
      dummy.position.set(x, y - 0.8 + h * 0.56, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(w * 1.03, 0.52, d * 0.35);
      dummy.updateMatrix();
      windowMatrices.push(dummy.matrix.clone());
    }

    placed++;
  }

  const wallGeo = new THREE.BoxGeometry(1, 1, 1);
  wallGeo.translate(0, 0.5, 0);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.04 });

  const roofGeo = new THREE.ConeGeometry(0.78, 1, 4);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.translate(0, 0.5, 0);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.14 });

  const winGeo = new THREE.BoxGeometry(1, 1, 1);
  const winMat = new THREE.MeshStandardMaterial({
    color: 0xffd796,
    emissive: 0xffaa44,
    emissiveIntensity: 2.8,
  });

  const wallInst = createInstancedMesh(wallGeo, wallMat, houseMatrices, houseColors);
  const roofInst = createInstancedMesh(roofGeo, roofMat, roofMatrices, roofColors);
  const winInst = createInstancedMesh(winGeo, winMat, windowMatrices);

  if (wallInst) group.add(wallInst);
  if (roofInst) group.add(roofInst);
  if (winInst) group.add(winInst);

  return group;
}

export function buildInstancedMountainForest(params: TerrainInstancingParams): THREE.Group {
  const { halfW, queryClosest, terrainHeightAt } = params;
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const rand = createSeededRandom(31415);

  const trunkMatrices: THREE.Matrix4[] = [];
  const lowerCanopyMatrices: THREE.Matrix4[] = [];
  const upperCanopyMatrices: THREE.Matrix4[] = [];
  const foliageColors: THREE.Color[] = [];

  const minRoadDistSq = (halfW + 30) * (halfW + 30);
  const maxTrees = 560;
  let placed = 0;
  let attempts = 0;

  while (placed < maxTrees && attempts < 3600) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const radius = 55 + Math.pow(rand(), 0.72) * 485;
    const x = 75 + Math.cos(angle) * radius;
    const z = 50 + Math.sin(angle) * radius;

    // Avoid tranquil lake basin
    if (Math.hypot(x - 85, z + 45) < 82) continue;

    // Keep track corridor clear (roadside instanced foliage already handles it)
    const cl = queryClosest(x, z);
    if (cl.distSq < minRoadDistSq) continue;

    // Multi-octave noise density mask for authentic Japanese mountain forest groves
    const groveNoise = fbm2D(x * 0.0085, z * 0.0085, 3, 127);
    const ridgeMask = ridgedNoise2D(x * 0.0052, z * 0.0052, 2, 263);
    if (groveNoise < 0.36 || ridgeMask > 0.88) continue;

    const y = terrainHeightAt(x, z);
    if (y < -3.0 || y > 105) continue;

    const sc = 0.85 + rand() * 1.15;
    const stretchY = sc * (0.95 + rand() * 0.48);
    const yaw = rand() * Math.PI * 2;

    // Slight negative embed (-0.9m) prevents trunks floating on steep hillsides
    dummy.position.set(x, y - 0.9, z);
    dummy.rotation.set((rand() - 0.5) * 0.06, yaw, (rand() - 0.5) * 0.06);
    dummy.scale.set(sc, stretchY, sc);
    dummy.updateMatrix();
    trunkMatrices.push(dummy.matrix.clone());
    lowerCanopyMatrices.push(dummy.matrix.clone());

    const shade = 0.24 + groveNoise * 0.16 + rand() * 0.1;
    foliageColors.push(new THREE.Color().setHSL(0.35 + (rand() - 0.5) * 0.055, 0.34, shade));
    placed++;
  }

  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.54, 5.2, 5);
  trunkGeo.translate(0, 2.6, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.95 });

  // Lightweight 3-tier crossed botanical cedar bough cards (replaces smooth ConeGeometry with jagged pine silhouettes in 1 draw call)
  const cardTex = createBotanicalCardTexture('cedar');
  const tierDefs = [
    { y: 5.2, w: 7.4, h: 6.4, rotOff: 0.0 },
    { y: 8.6, w: 5.8, h: 5.8, rotOff: 0.52 },
    { y: 11.8, w: 4.1, h: 5.0, rotOff: 1.04 },
  ];
  const cardPlanes: THREE.BufferGeometry[] = [];
  for (let t = 0; t < tierDefs.length; t++) {
    const td = tierDefs[t];
    for (let k = 0; k < 2; k++) {
      const p = new THREE.PlaneGeometry(td.w, td.h);
      p.rotateX(0.22);
      p.rotateY(td.rotOff + k * (Math.PI * 0.5));
      p.translate(0, td.y, 0);
      cardPlanes.push(p.toNonIndexed());
      p.dispose();
    }
  }
  let totalVerts = 0;
  for (const cp of cardPlanes) totalVerts += cp.attributes.position.count;
  const cPos = new Float32Array(totalVerts * 3);
  const cNorm = new Float32Array(totalVerts * 3);
  const cUv = new Float32Array(totalVerts * 2);
  let off = 0;
  const nv = new THREE.Vector3();
  const center = new THREE.Vector3(0, 7.2, 0);
  for (const cp of cardPlanes) {
    const pa = cp.attributes.position;
    const ua = cp.attributes.uv;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i);
      const y = pa.getY(i);
      const z = pa.getZ(i);
      const i3 = (off + i) * 3;
      const i2 = (off + i) * 2;
      cPos[i3] = x;
      cPos[i3 + 1] = y;
      cPos[i3 + 2] = z;
      nv.set(x - center.x, (y - center.y) * 0.45, z - center.z).normalize();
      nv.y += 0.35;
      nv.normalize();
      cNorm[i3] = nv.x;
      cNorm[i3 + 1] = nv.y;
      cNorm[i3 + 2] = nv.z;
      cUv[i2] = ua.getX(i);
      cUv[i2 + 1] = ua.getY(i);
    }
    off += pa.count;
    cp.dispose();
  }
  const crownGeo = new THREE.BufferGeometry();
  crownGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
  crownGeo.setAttribute('normal', new THREE.BufferAttribute(cNorm, 3));
  crownGeo.setAttribute('uv', new THREE.BufferAttribute(cUv, 2));
  crownGeo.computeBoundingSphere();

  const foliageMat = new THREE.MeshStandardMaterial({
    map: cardTex,
    color: 0xffffff,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.02,
  });
  foliageMat.userData.ownedMap = cardTex;

  const trunkInst = createInstancedMesh(trunkGeo, trunkMat, trunkMatrices);
  const crownInst = createInstancedMesh(crownGeo, foliageMat, lowerCanopyMatrices, foliageColors);

  if (trunkInst) group.add(trunkInst);
  if (crownInst) group.add(crownInst);
  void upperCanopyMatrices;

  return group;
}
