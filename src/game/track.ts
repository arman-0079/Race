import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';
import { fbm2D, ridgedNoise2D } from './noise';

export interface TrackSample {
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  s: number;       // normalized 0..1
  bank: number;    // radians
  curvature: number;
  zoneName: string;
}

export interface ClippingZone {
  s: number;
  side: -1 | 1; // left or right outside rail
  position: THREE.Vector3;
  radius: number;
  label: string;
}

export interface TougeTrack {
  group: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  roadWidth: number;
  totalLength: number;
  minimapPoints: [number, number][];
  streetLampLights: THREE.PointLight[];
  clippingZones: ClippingZone[];
  sakuraBounds: { cx: number; cz: number; radius: number };
  queryClosest: (x: number, z: number, hintIndex?: number) => {
    index: number;
    sample: TrackSample;
    lateralOffset: number;
    distSq: number;
  };
  dispose: () => void;
}

function getZoneName(s: number): string {
  if (s < 0.14 || s > 0.92) return 'Torii Shrine Straight';
  if (s < 0.34) return 'Five-Fold Hairpins';
  if (s < 0.52) return 'Bamboo Gorge';
  if (s < 0.72) return 'Mt. Fuji Overlook';
  return 'Wangan Tunnel Run';
}

export function createJapanTougeTrack(textures: ProceduralTexturePack, isSoftwareGl: boolean): TougeTrack {
  const group = new THREE.Group();
  const roadWidth = 17.5; // wide, generous drift-friendly Japanese mountain pass
  const sampleCount = 460;

  // Carefully sculpted closed Hakone/Akina-inspired touge circuit with dramatic hairpins,
  // elevation flow, sweeping overlook, and fast express tunnel straight.
  const controlPoints = [
    new THREE.Vector3(0, 8, 120),
    new THREE.Vector3(0, 8, 25),
    new THREE.Vector3(12, 9, -70),
    new THREE.Vector3(75, 13, -155),
    new THREE.Vector3(165, 18, -165),
    new THREE.Vector3(215, 22, -95),
    new THREE.Vector3(165, 24, -20),
    new THREE.Vector3(245, 26, 40),
    new THREE.Vector3(310, 22, 135),
    new THREE.Vector3(250, 16, 225),
    new THREE.Vector3(150, 14, 195),
    new THREE.Vector3(95, 12, 265),
    new THREE.Vector3(-10, 10, 285),
    new THREE.Vector3(-105, 10, 245),
    new THREE.Vector3(-135, 9, 160),
    new THREE.Vector3(-70, 8, 155),
  ];

  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();

  // Compute track samples with banking proportional to curvature
  const samples: TrackSample[] = [];
  const upWorld = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < sampleCount; i++) {
    const s = i / sampleCount;
    const position = curve.getPointAt(s);
    const tangent = curve.getTangentAt(s).normalize();
    const nextTangent = curve.getTangentAt((s + 0.004) % 1).normalize();
    const prevTangent = curve.getTangentAt((s + 0.996) % 1).normalize();

    const right = new THREE.Vector3().crossVectors(tangent, upWorld).normalize();
    // Curvature signed along right vector
    const turnVec = new THREE.Vector3().subVectors(nextTangent, prevTangent);
    const curvature = turnVec.dot(right) * 18;
    const bank = THREE.MathUtils.clamp(-curvature * 0.055, -0.09, 0.09);

    const up = new THREE.Vector3().crossVectors(right, tangent).normalize();
    samples.push({
      position,
      tangent,
      right,
      up,
      s,
      bank,
      curvature,
      zoneName: getZoneName(s),
    });
  }

  // Minimap normalized points (-1..1)
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const sp of samples) {
    minX = Math.min(minX, sp.position.x);
    maxX = Math.max(maxX, sp.position.x);
    minZ = Math.min(minZ, sp.position.z);
    maxZ = Math.max(maxZ, sp.position.z);
  }
  const mapCx = (minX + maxX) * 0.5;
  const mapCz = (minZ + maxZ) * 0.5;
  const mapSpan = Math.max(maxX - minX, maxZ - minZ) * 0.58;
  const minimapPoints: [number, number][] = [];
  for (let i = 0; i < sampleCount; i += 4) {
    minimapPoints.push([
      (samples[i].position.x - mapCx) / mapSpan,
      (samples[i].position.z - mapCz) / mapSpan,
    ]);
  }

  // Track spatial query helper
  const queryClosest = (x: number, z: number, hintIndex?: number) => {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0) {
      // Search local window first
      for (let off = -28; off <= 28; off++) {
        const idx = (hintIndex + off + sampleCount) % sampleCount;
        const dx = x - samples[idx].position.x;
        const dz = z - samples[idx].position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
    }
    // Fallback full scan if far from hint
    if (bestDistSq > 900) {
      for (let i = 0; i < sampleCount; i++) {
        const dx = x - samples[i].position.x;
        const dz = z - samples[i].position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const s = samples[bestIdx];
    const dx = x - s.position.x;
    const dz = z - s.position.z;
    const lateralOffset = dx * s.right.x + dz * s.right.z;
    return { index: bestIdx, sample: s, lateralOffset, distSq: bestDistSq };
  };

  // --- 1. ASPHALT ROAD RIBBON + EMBANKMENT ---
  const roadVerts: number[] = [];
  const roadUVs: number[] = [];
  const roadIndices: number[] = [];

  const apronVerts: number[] = [];
  const apronIndices: number[] = [];

  const railLVerts: number[] = [];
  const railLUVs: number[] = [];
  const railRVerts: number[] = [];
  const railRUVs: number[] = [];
  const railIndices: number[] = [];

  const halfW = roadWidth * 0.5;
  const railOffset = halfW + 0.45;
  const uvTileLen = 14.0;
  let accumDist = 0;

  for (let i = 0; i <= sampleCount; i++) {
    const sp = samples[i % sampleCount];
    if (i > 0) {
      const prev = samples[(i - 1) % sampleCount];
      accumDist += sp.position.distanceTo(prev.position);
    }

    const pL = sp.position.clone().addScaledVector(sp.right, -halfW);
    const pR = sp.position.clone().addScaledVector(sp.right, halfW);
    const bankDrop = Math.sin(sp.bank) * halfW;
    pL.y -= bankDrop;
    pR.y += bankDrop;

    roadVerts.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
    roadUVs.push(0, accumDist / uvTileLen, 1, accumDist / uvTileLen);

    // Retaining embankment skirt underneath road edges so road never floats!
    const aLO = sp.position.clone().addScaledVector(sp.right, -(halfW + 7.5));
    aLO.y -= 18;
    const aRO = sp.position.clone().addScaledVector(sp.right, halfW + 7.5);
    aRO.y -= 18;
    apronVerts.push(
      aLO.x, aLO.y, aLO.z,
      pL.x, pL.y - 0.15, pL.z,
      pR.x, pR.y - 0.15, pR.z,
      aRO.x, aRO.y, aRO.z
    );

    // W-Beam guardrails
    const rLBase = sp.position.clone().addScaledVector(sp.right, -railOffset);
    rLBase.y = pL.y;
    const rRBase = sp.position.clone().addScaledVector(sp.right, railOffset);
    rRBase.y = pR.y;
    const railHBottom = 0.28;
    const railHTop = 0.88;
    railLVerts.push(rLBase.x, rLBase.y + railHBottom, rLBase.z, rLBase.x, rLBase.y + railHTop, rLBase.z);
    railRVerts.push(rRBase.x, rRBase.y + railHBottom, rRBase.z, rRBase.x, rRBase.y + railHTop, rRBase.z);
    railLUVs.push(accumDist / 4, 0, accumDist / 4, 1);
    railRUVs.push(accumDist / 4, 0, accumDist / 4, 1);

    if (i < sampleCount) {
      const b = i * 2;
      roadIndices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      railIndices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);

      const ab = i * 4;
      // Left skirt
      apronIndices.push(ab, ab + 4, ab + 1, ab + 1, ab + 4, ab + 5);
      // Right skirt
      apronIndices.push(ab + 2, ab + 6, ab + 3, ab + 3, ab + 6, ab + 7);
      // Bottom deck thickness
      apronIndices.push(ab + 1, ab + 5, ab + 2, ab + 2, ab + 5, ab + 6);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUVs, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();

  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughness,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.04,
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 0.9,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Road embankment retaining wall
  const apronGeo = new THREE.BufferGeometry();
  apronGeo.setAttribute('position', new THREE.Float32BufferAttribute(apronVerts, 3));
  apronGeo.setIndex(apronIndices);
  apronGeo.computeVertexNormals();
  const apronMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    color: 0x4b525c,
    roughness: 0.9,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const apronMesh = new THREE.Mesh(apronGeo, apronMat);
  group.add(apronMesh);

  // Guardrails
  const railMat = new THREE.MeshStandardMaterial({
    map: textures.guardrailMap,
    metalness: 0.72,
    roughness: 0.34,
    side: THREE.DoubleSide,
  });
  const railLGeo = new THREE.BufferGeometry();
  railLGeo.setAttribute('position', new THREE.Float32BufferAttribute(railLVerts, 3));
  railLGeo.setAttribute('uv', new THREE.Float32BufferAttribute(railLUVs, 2));
  railLGeo.setIndex(railIndices);
  railLGeo.computeVertexNormals();
  const railLMesh = new THREE.Mesh(railLGeo, railMat);
  railLMesh.castShadow = true;
  group.add(railLMesh);

  const railRGeo = new THREE.BufferGeometry();
  railRGeo.setAttribute('position', new THREE.Float32BufferAttribute(railRVerts, 3));
  railRGeo.setAttribute('uv', new THREE.Float32BufferAttribute(railRUVs, 2));
  railRGeo.setIndex(railIndices);
  railRGeo.computeVertexNormals();
  const railRMesh = new THREE.Mesh(railRGeo, railMat);
  railRMesh.castShadow = true;
  group.add(railRMesh);

  // Guardrail steel posts (InstancedMesh)
  const postGeo = new THREE.BoxGeometry(0.16, 1.05, 0.16);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, metalness: 0.65, roughness: 0.5 });
  const postMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < sampleCount; i += 2) {
    const sp = samples[i];
    for (const side of [-1, 1] as const) {
      const p = sp.position.clone().addScaledVector(sp.right, side * (railOffset + 0.08));
      p.y += 0.42;
      dummy.position.copy(p);
      dummy.rotation.set(0, Math.atan2(sp.tangent.x, sp.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMatrices.push(dummy.matrix.clone());
    }
  }
  const postsInst = new THREE.InstancedMesh(postGeo, postMat, postMatrices.length);
  postMatrices.forEach((m, i) => postsInst.setMatrixAt(i, m));
  postsInst.instanceMatrix.needsUpdate = true;
  postsInst.computeBoundingSphere();
  group.add(postsInst);

  // Glowing corner warning chevron signs on tight turns!
  const chevronGeo = new THREE.BoxGeometry(1.6, 0.85, 0.1);
  const chevronMat = new THREE.MeshStandardMaterial({
    map: textures.chevronSign,
    emissive: 0xff9a00,
    emissiveMap: textures.chevronSign,
    emissiveIntensity: 0.75,
    roughness: 0.35,
  });
  const chevronMats: THREE.Matrix4[] = [];
  for (let i = 0; i < sampleCount; i += 4) {
    const sp = samples[i];
    if (Math.abs(sp.curvature) > 0.52) {
      const outsideSide = sp.curvature > 0 ? -1 : 1;
      const p = sp.position.clone().addScaledVector(sp.right, outsideSide * (railOffset + 0.6));
      p.y += 1.65;
      dummy.position.copy(p);
      const lookTarget = p.clone().add(sp.tangent.clone().multiplyScalar(-1));
      dummy.lookAt(lookTarget);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chevronMats.push(dummy.matrix.clone());
    }
  }
  if (chevronMats.length > 0) {
    const chevInst = new THREE.InstancedMesh(chevronGeo, chevronMat, chevronMats.length);
    chevronMats.forEach((m, i) => chevInst.setMatrixAt(i, m));
    chevInst.instanceMatrix.needsUpdate = true;
    chevInst.computeBoundingSphere();
    group.add(chevInst);
  }

  // --- 2. SURROUNDING MOUNTAIN TERRAIN & VALLEY LAKE ---
  const terrainSize = 1500;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, 96, 96);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const cl = queryClosest(vx, vz);
    const dist = Math.sqrt(cl.distSq);

    // Multi-octave ridged multifractal + fBm Japanese volcanic mountain relief
    const broad = fbm2D(vx * 0.0032, vz * 0.0032, 4, 19);
    const ridge = ridgedNoise2D(vx * 0.0046, vz * 0.0046, 4, 43);
    const detail = fbm2D(vx * 0.018, vz * 0.018, 2, 71);
    const hill = (broad - 0.35) * 72 + ridge * 68 + (detail - 0.5) * 14;

    let vy = hill - 18;
    if (dist < roadWidth * 1.4) {
      vy = cl.sample.position.y - 6.8;
    } else if (dist < 52) {
      const t = (dist - roadWidth * 1.4) / (52 - roadWidth * 1.4);
      const smooth = t * t * (3 - 2 * t);
      vy = THREE.MathUtils.lerp(cl.sample.position.y - 6.8, hill - 10, smooth);
    } else if (dist > 255) {
      // Dramatic jagged outer ridge caldera surrounding Hakone valley
      const rim = Math.min(145, (dist - 255) * 0.42);
      vy += rim * (0.72 + ridge * 0.58);
    }
    // Keep tranquil valley lake basin low on the east-south-east side
    const lakeDist = Math.hypot(vx - 85, vz + 45);
    if (lakeDist < 72 && dist > 26) {
      vy = THREE.MathUtils.lerp(-18, vy, Math.max(0, (lakeDist - 35) / 37));
    }

    posAttr.setY(i, vy);
  }
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.terrainMap,
    bumpMap: textures.terrainBump,
    bumpScale: 0.42,
    roughness: 0.94,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Tranquil mountain lake surface
  const lakeGeo = new THREE.CircleGeometry(95, 36);
  lakeGeo.rotateX(-Math.PI / 2);
  const lakeMat = new THREE.MeshPhysicalMaterial({
    color: 0x162d42,
    metalness: 0.2,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.4,
  });
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
  lakeMesh.position.set(85, -5, -45);
  group.add(lakeMesh);

  // --- 3. ICONIC SNOW-CAPPED MOUNT FUJI (procedural volcanic gully erosion) ---
  const fujiGroup = new THREE.Group();
  const fujiBaseGeo = new THREE.ConeGeometry(285, 225, 56, 10);
  const fbPos = fujiBaseGeo.attributes.position;
  for (let i = 0; i < fbPos.count; i++) {
    const px = fbPos.getX(i);
    const py = fbPos.getY(i);
    const pz = fbPos.getZ(i);
    if (py < 95) {
      const gully = ridgedNoise2D(px * 0.015, pz * 0.015, 3, 211);
      const scaleOut = 1 + (gully - 0.5) * 0.09;
      fbPos.setX(i, px * scaleOut);
      fbPos.setZ(i, pz * scaleOut);
    }
  }
  fujiBaseGeo.computeVertexNormals();
  const fujiMat = new THREE.MeshStandardMaterial({
    color: 0x3b4860,
    roughness: 0.92,
    metalness: 0.04,
  });
  const fujiBase = new THREE.Mesh(fujiBaseGeo, fujiMat);
  fujiGroup.add(fujiBase);

  const fujiSnowGeo = new THREE.ConeGeometry(124, 98, 56, 5);
  const fPos = fujiSnowGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const px = fPos.getX(i);
    const py = fPos.getY(i);
    const pz = fPos.getZ(i);
    if (py < 10) {
      const erosion = fbm2D(Math.cos(Math.atan2(pz, px)) * 3.2, Math.sin(Math.atan2(pz, px)) * 3.2, 4, 317);
      fPos.setY(i, py + (erosion - 0.5) * 34);
    }
  }
  fujiSnowGeo.computeVertexNormals();
  const fujiSnowMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fc,
    roughness: 0.72,
    metalness: 0.05,
  });
  const fujiSnow = new THREE.Mesh(fujiSnowGeo, fujiSnowMat);
  fujiSnow.position.y = 65;
  fujiGroup.add(fujiSnow);
  fujiGroup.position.set(-140, 88, -560);
  group.add(fujiGroup);

  // --- 4. VERMILION TORII SHRINE GATES ---
  const toriiMat = new THREE.MeshStandardMaterial({
    map: textures.toriiWoodMap,
    color: 0xc92c1f,
    roughness: 0.45,
    metalness: 0.08,
  });
  const toriiBlackMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c22,
    roughness: 0.55,
    metalness: 0.15,
  });

  const buildToriiGate = (s: number, scale = 1) => {
    const sp = samples[Math.floor(s * sampleCount) % sampleCount];
    const g = new THREE.Group();
    const span = (roadWidth + 2.8) * scale;
    const h = 11.5 * scale;
    const pGeo = new THREE.CylinderGeometry(0.45 * scale, 0.58 * scale, h, 14);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(pGeo, toriiMat);
      pillar.position.set(side * (span * 0.5), h * 0.5 - 0.5, 0);
      pillar.castShadow = true;
      g.add(pillar);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7 * scale, 0.8 * scale, 1.3 * scale, 14), toriiBlackMat);
      base.position.set(side * (span * 0.5), 0.15, 0);
      g.add(base);
    }
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(span + 5.6 * scale, 0.95 * scale, 1.45 * scale), toriiMat);
    kasagi.position.y = h - 0.3;
    kasagi.castShadow = true;
    const kasagiCap = new THREE.Mesh(new THREE.BoxGeometry(span + 6.4 * scale, 0.42 * scale, 1.65 * scale), toriiBlackMat);
    kasagiCap.position.y = h + 0.38 * scale;
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(span + 2.4 * scale, 0.65 * scale, 0.72 * scale), toriiMat);
    nuki.position.y = h - 2.35 * scale;
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.6 * scale, 2.0 * scale, 0.35 * scale), toriiBlackMat);
    plaque.position.y = h - 1.32 * scale;
    g.add(kasagi, kasagiCap, nuki, plaque);

    g.position.copy(sp.position);
    g.rotation.y = Math.atan2(sp.tangent.x, sp.tangent.z);
    return g;
  };

  group.add(buildToriiGate(0.015, 1.05));
  group.add(buildToriiGate(0.085, 0.95));
  group.add(buildToriiGate(0.56, 1.0));
  group.add(buildToriiGate(0.95, 1.0));

  // Starting line checkered strip on asphalt
  const startSp = samples[Math.floor(0.025 * sampleCount)];
  const startLineCanvas = document.createElement('canvas');
  startLineCanvas.width = 256;
  startLineCanvas.height = 64;
  const slCtx = startLineCanvas.getContext('2d')!;
  for (let x = 0; x < 16; x++) {
    for (let y = 0; y < 4; y++) {
      slCtx.fillStyle = (x + y) % 2 === 0 ? '#f4f6f9' : '#14171d';
      slCtx.fillRect(x * 16, y * 16, 16, 16);
    }
  }
  const startLineTex = new THREE.CanvasTexture(startLineCanvas);
  startLineTex.colorSpace = THREE.SRGBColorSpace;
  const startStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(roadWidth - 2.2, 2.4),
    new THREE.MeshBasicMaterial({
      map: startLineTex,
      transparent: true,
      opacity: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  startStrip.rotation.x = -Math.PI / 2;
  startStrip.rotation.z = Math.atan2(startSp.tangent.x, startSp.tangent.z);
  startStrip.position.copy(startSp.position);
  startStrip.position.y += 0.03;
  group.add(startStrip);

  // --- 5. WANGAN EXPRESS TUNNEL ARCH RIBS (0.74 .. 0.88) ---
  const tunnelStart = Math.floor(0.74 * sampleCount);
  const tunnelEnd = Math.floor(0.88 * sampleCount);
  const archMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    color: 0x454a54,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  const tunnelGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd599,
    emissive: 0xffaa44,
    emissiveIntensity: 3.4,
  });
  for (let i = tunnelStart; i <= tunnelEnd; i += 2) {
    const sp = samples[i];
    const arch = new THREE.Mesh(new THREE.TorusGeometry(halfW + 1.1, 1.35, 8, 22, Math.PI), archMat);
    arch.position.copy(sp.position);
    arch.rotation.y = Math.atan2(sp.tangent.x, sp.tangent.z);
    group.add(arch);

    if (i % 4 === 0) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.22, 0.45), tunnelGlowMat);
      strip.position.copy(sp.position);
      strip.position.y += halfW + 0.1;
      strip.rotation.y = Math.atan2(sp.tangent.x, sp.tangent.z);
      group.add(strip);
    }
  }

  // --- 6. HIGHWAY SODIUM STREETLAMPS ---
  const streetLampLights: THREE.PointLight[] = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2e343d, metalness: 0.72, roughness: 0.4 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xffe4b3, emissive: 0xffaa38, emissiveIntensity: 4.0 });
  const lampInterval = 11;
  let lampCount = 0;

  for (let i = 0; i < sampleCount; i += lampInterval) {
    const sp = samples[i];
    if (i >= tunnelStart && i <= tunnelEnd) continue;
    const side = lampCount % 2 === 0 ? -1 : 1;
    const lp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 8.2, 8), poleMat);
    pole.position.y = 4.1;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, 0.18), poleMat);
    arm.position.set(-side * 1.15, 8.1, 0);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.18, 0.34), bulbMat);
    bulb.position.set(-side * 2.15, 7.98, 0);
    lp.add(pole, arm, bulb);

    const basePos = sp.position.clone().addScaledVector(sp.right, side * (railOffset + 1.05));
    lp.position.copy(basePos);
    lp.rotation.y = Math.atan2(sp.tangent.x, sp.tangent.z);
    group.add(lp);

    // Real warm point lights on select lamps for gorgeous pools of light
    if (!isSoftwareGl && lampCount % 3 === 0 && streetLampLights.length < 14) {
      const pt = new THREE.PointLight(0xffb454, 42, 34, 1.8);
      pt.position.copy(basePos).addScaledVector(sp.right, -side * 2.1);
      pt.position.y += 7.6;
      group.add(pt);
      streetLampLights.push(pt);
    }
    lampCount++;
  }

  // --- 7. INSTANCED JAPANESE FOLIAGE: SAKURA CHERRY BLOSSOMS, CEDARS, BAMBOO, ROCKS ---
  const sakuraTrunkGeo = new THREE.CylinderGeometry(0.28, 0.52, 5.2, 7);
  sakuraTrunkGeo.translate(0, 2.6, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ map: textures.barkMap, roughness: 0.9 });

  const sakuraCanopyGeo = new THREE.DodecahedronGeometry(3.8, 1);
  sakuraCanopyGeo.scale(1.25, 0.72, 1.25);
  sakuraCanopyGeo.translate(0, 6.2, 0);
  const sakuraMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.8,
    metalness: 0.02,
  });

  const cedarGeo = new THREE.ConeGeometry(3.2, 12.5, 7);
  cedarGeo.translate(0, 7.4, 0);
  const cedarMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
  });

  const bambooGeo = new THREE.CylinderGeometry(0.14, 0.19, 13.5, 6);
  bambooGeo.translate(0, 6.75, 0);
  const bambooMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });

  const rockGeo = new THREE.DodecahedronGeometry(2.6, 1);
  rockGeo.scale(1.4, 0.75, 1.15);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x454a50, roughness: 0.95 });

  const sakuraMatrices: THREE.Matrix4[] = [];
  const sakuraColors: THREE.Color[] = [];
  const cedarMatrices: THREE.Matrix4[] = [];
  const cedarColors: THREE.Color[] = [];
  const bambooMatrices: THREE.Matrix4[] = [];
  const bambooColors: THREE.Color[] = [];
  const rockMatrices: THREE.Matrix4[] = [];

  let seed = 8686;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < sampleCount; i++) {
    const sp = samples[i];
    if (i >= tunnelStart - 2 && i <= tunnelEnd + 2) continue;

    for (const side of [-1, 1] as const) {
      const dist = railOffset + 4.5 + rand() * 24;
      const px = sp.position.x + sp.right.x * side * dist;
      const pz = sp.position.z + sp.right.z * side * dist;

      // Avoid planting directly across another section of road
      const check = queryClosest(px, pz);
      if (check.distSq < (halfW + 3.5) * (halfW + 3.5)) continue;

      const py = sp.position.y - 1.5 - rand() * 2.5;
      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);

      if (sp.s < 0.22 || sp.s > 0.88) {
        // Sakura Blossom Alley!
        const sc = 0.82 + rand() * 0.65;
        dummy.scale.set(sc, sc * (0.9 + rand() * 0.25), sc);
        dummy.updateMatrix();
        sakuraMatrices.push(dummy.matrix.clone());
        sakuraColors.push(new THREE.Color().setHSL(0.95 + (rand() - 0.5) * 0.03, 0.72, 0.76 + rand() * 0.14));
      } else if (sp.s >= 0.34 && sp.s < 0.54) {
        // Bamboo Forest Gorge!
        for (let b = 0; b < 3; b++) {
          dummy.position.set(px + (rand() - 0.5) * 4.2, py, pz + (rand() - 0.5) * 4.2);
          dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI, (rand() - 0.5) * 0.08);
          const sc = 0.85 + rand() * 0.55;
          dummy.scale.set(sc, sc * (0.95 + rand() * 0.4), sc);
          dummy.updateMatrix();
          bambooMatrices.push(dummy.matrix.clone());
          bambooColors.push(new THREE.Color().setHSL(0.27 + (rand() - 0.5) * 0.04, 0.45, 0.26 + rand() * 0.12));
        }
      } else {
        // Japanese cedar pines + occasional sakura
        if (rand() < 0.28) {
          const sc = 0.85 + rand() * 0.5;
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          sakuraMatrices.push(dummy.matrix.clone());
          sakuraColors.push(new THREE.Color().setHSL(0.94, 0.68, 0.78 + rand() * 0.12));
        } else {
          const sc = 0.8 + rand() * 0.75;
          dummy.scale.set(sc, sc * (0.9 + rand() * 0.45), sc);
          dummy.updateMatrix();
          cedarMatrices.push(dummy.matrix.clone());
          cedarColors.push(new THREE.Color().setHSL(0.35 + (rand() - 0.5) * 0.05, 0.36, 0.16 + rand() * 0.1));
        }
      }

      if (rand() < 0.22) {
        dummy.position.set(px + (rand() - 0.5) * 6, py + 0.5, pz + (rand() - 0.5) * 6);
        dummy.rotation.set(rand() * 0.4, rand() * Math.PI, rand() * 0.4);
        dummy.scale.setScalar(0.75 + rand() * 1.45);
        dummy.updateMatrix();
        rockMatrices.push(dummy.matrix.clone());
      }
    }
  }

  if (sakuraMatrices.length > 0) {
    const sTrunks = new THREE.InstancedMesh(sakuraTrunkGeo, trunkMat, sakuraMatrices.length);
    const sCanopies = new THREE.InstancedMesh(sakuraCanopyGeo, sakuraMat, sakuraMatrices.length);
    sakuraMatrices.forEach((m, i) => {
      sTrunks.setMatrixAt(i, m);
      sCanopies.setMatrixAt(i, m);
      sCanopies.setColorAt(i, sakuraColors[i]);
    });
    sTrunks.instanceMatrix.needsUpdate = true;
    sCanopies.instanceMatrix.needsUpdate = true;
    if (sCanopies.instanceColor) sCanopies.instanceColor.needsUpdate = true;
    sTrunks.computeBoundingSphere();
    sCanopies.computeBoundingSphere();
    group.add(sTrunks, sCanopies);
  }

  if (cedarMatrices.length > 0) {
    const cTrunks = new THREE.InstancedMesh(sakuraTrunkGeo, trunkMat, cedarMatrices.length);
    const cCones = new THREE.InstancedMesh(cedarGeo, cedarMat, cedarMatrices.length);
    cedarMatrices.forEach((m, i) => {
      cTrunks.setMatrixAt(i, m);
      cCones.setMatrixAt(i, m);
      cCones.setColorAt(i, cedarColors[i]);
    });
    cTrunks.instanceMatrix.needsUpdate = true;
    cCones.instanceMatrix.needsUpdate = true;
    if (cCones.instanceColor) cCones.instanceColor.needsUpdate = true;
    cTrunks.computeBoundingSphere();
    cCones.computeBoundingSphere();
    group.add(cTrunks, cCones);
  }

  if (bambooMatrices.length > 0) {
    const bInst = new THREE.InstancedMesh(bambooGeo, bambooMat, bambooMatrices.length);
    bambooMatrices.forEach((m, i) => {
      bInst.setMatrixAt(i, m);
      bInst.setColorAt(i, bambooColors[i]);
    });
    bInst.instanceMatrix.needsUpdate = true;
    if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
    bInst.computeBoundingSphere();
    group.add(bInst);
  }

  if (rockMatrices.length > 0) {
    const rInst = new THREE.InstancedMesh(rockGeo, rockMat, rockMatrices.length);
    rockMatrices.forEach((m, i) => rInst.setMatrixAt(i, m));
    rInst.instanceMatrix.needsUpdate = true;
    rInst.computeBoundingSphere();
    group.add(rInst);
  }

  // --- 8. CLIPPING ZONES (Outer drift markers that award bonus points!) ---
  const clippingZones: ClippingZone[] = [];
  const zoneDefs: { s: number; side: -1 | 1; label: string }[] = [
    { s: 0.21, side: 1, label: 'Hairpin Clip' },
    { s: 0.30, side: -1, label: 'Switchback Wall Tap' },
    { s: 0.44, side: 1, label: 'Gorge Sweep' },
    { s: 0.62, side: -1, label: 'Fuji Apex' },
    { s: 0.80, side: 1, label: 'Tunnel Entry Clip' },
  ];
  const clipMat = new THREE.MeshBasicMaterial({
    color: 0xffaa22,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const zd of zoneDefs) {
    const sp = samples[Math.floor(zd.s * sampleCount) % sampleCount];
    const p = sp.position.clone().addScaledVector(sp.right, zd.side * (halfW - 2.2));
    p.y += 0.14;
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 16), clipMat);
    strip.rotation.x = -Math.PI / 2;
    strip.rotation.z = -Math.atan2(sp.tangent.x, sp.tangent.z);
    strip.position.copy(p);
    group.add(strip);
    clippingZones.push({
      s: zd.s,
      side: zd.side,
      position: p,
      radius: 9.5,
      label: zd.label,
    });
  }

  // Glowing distant Japanese village lights in the valley basin
  const villageGeo = new THREE.BufferGeometry();
  const villagePts: number[] = [];
  for (let i = 0; i < 120; i++) {
    villagePts.push(
      -20 + rand() * 210,
      -4 + rand() * 10,
      -135 + rand() * 170
    );
  }
  villageGeo.setAttribute('position', new THREE.Float32BufferAttribute(villagePts, 3));
  const villageMat = new THREE.PointsMaterial({
    color: 0xffca7a,
    size: 2.2,
    transparent: true,
    opacity: 0.78,
  });
  group.add(new THREE.Points(villageGeo, villageMat));

  return {
    group,
    curve,
    samples,
    roadWidth,
    totalLength,
    minimapPoints,
    streetLampLights,
    clippingZones,
    sakuraBounds: { cx: mapCx, cz: mapCz, radius: 180 },
    queryClosest,
    dispose: () => {
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh || (obj as THREE.Points).isPoints) {
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material?.dispose();
          }
        }
      });
      startLineTex.dispose();
    },
  };
}
