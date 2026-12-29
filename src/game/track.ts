import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';
import { fbm2D, ridgedNoise2D } from './noise';
import { tryComputeTangents } from './carGeometry';
import {
  buildInstancedTunnel,
  buildInstancedStreetlamps,
  buildInstancedRoadsideProps,
  buildInstancedValleyVillage,
  buildInstancedMountainForest,
} from './instancing';
import {
  createStreetlampVolumetricCones,
  createTunnelVolumetricCurtains,
} from './volumetrics';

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
  updateVolumetrics: (elapsedTime: number, nightFactor: number) => void;
  setDetailFraction: (fraction: number) => void;
  setAOIntensity: (intensity: number) => void;
  setVolumetricsEnabled: (enabled: boolean) => void;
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
  const apronUVs: number[] = [];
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
    const apronU = accumDist / 12;
    apronUVs.push(apronU, 0, apronU, 0.35, apronU, 0.65, apronU, 1.0);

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
  tryComputeTangents(roadGeo);

  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    normalMap: textures.asphaltNormal,
    normalScale: new THREE.Vector2(1.32, 1.32),
    roughnessMap: textures.asphaltRoughness,
    roughness: 1.0,
    aoMap: textures.asphaltAO,
    aoMapIntensity: 0.86,
    metalness: 0.08,
    envMapIntensity: 1.3,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Road embankment retaining wall (with valid UVs for concrete PBR maps)
  const apronGeo = new THREE.BufferGeometry();
  apronGeo.setAttribute('position', new THREE.Float32BufferAttribute(apronVerts, 3));
  apronGeo.setAttribute('uv', new THREE.Float32BufferAttribute(apronUVs, 2));
  apronGeo.setIndex(apronIndices);
  apronGeo.computeVertexNormals();
  tryComputeTangents(apronGeo);
  const apronMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(1.12, 1.12),
    roughnessMap: textures.concreteRoughness,
    color: 0x4b525c,
    roughness: 1.0,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const apronMesh = new THREE.Mesh(apronGeo, apronMat);
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  // Guardrails
  const railMat = new THREE.MeshStandardMaterial({
    map: textures.guardrailMap,
    normalMap: textures.guardrailNormal,
    normalScale: new THREE.Vector2(1.32, 1.32),
    roughnessMap: textures.guardrailRoughness,
    roughness: 1.0,
    metalnessMap: textures.guardrailMetalness,
    metalness: 1.0,
    envMapIntensity: 1.38,
    side: THREE.DoubleSide,
  });
  const railLGeo = new THREE.BufferGeometry();
  railLGeo.setAttribute('position', new THREE.Float32BufferAttribute(railLVerts, 3));
  railLGeo.setAttribute('uv', new THREE.Float32BufferAttribute(railLUVs, 2));
  railLGeo.setIndex(railIndices);
  railLGeo.computeVertexNormals();
  tryComputeTangents(railLGeo);
  const railLMesh = new THREE.Mesh(railLGeo, railMat);
  railLMesh.castShadow = true;
  railLMesh.receiveShadow = true;
  group.add(railLMesh);

  const railRGeo = new THREE.BufferGeometry();
  railRGeo.setAttribute('position', new THREE.Float32BufferAttribute(railRVerts, 3));
  railRGeo.setAttribute('uv', new THREE.Float32BufferAttribute(railRUVs, 2));
  railRGeo.setIndex(railIndices);
  railRGeo.computeVertexNormals();
  tryComputeTangents(railRGeo);
  const railRMesh = new THREE.Mesh(railRGeo, railMat);
  railRMesh.castShadow = true;
  railRMesh.receiveShadow = true;
  group.add(railRMesh);

  // Guardrail steel posts (InstancedMesh)
  const postGeo = new THREE.BoxGeometry(0.16, 1.05, 0.16);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, metalness: 0.65, roughness: 0.48 });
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
  postsInst.receiveShadow = true;
  postsInst.computeBoundingSphere();
  group.add(postsInst);

  // Reflective highway cat's-eye delineator studs (center amber + shoulder cool white)
  const studGeo = new THREE.BoxGeometry(0.18, 0.055, 0.28);
  const studAmberMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: 0xff8c1a,
    emissiveIntensity: 1.8,
    roughness: 0.25,
    metalness: 0.4,
  });
  const studWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xe6f0ff,
    emissive: 0xc8deff,
    emissiveIntensity: 1.45,
    roughness: 0.25,
    metalness: 0.4,
  });
  const amberMatrices: THREE.Matrix4[] = [];
  const whiteMatrices: THREE.Matrix4[] = [];
  for (let i = 0; i < sampleCount; i += 3) {
    const sp = samples[i];
    const yaw = Math.atan2(sp.tangent.x, sp.tangent.z);
    // Centerline amber stud
    dummy.position.set(sp.position.x, sp.position.y + 0.032, sp.position.z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    amberMatrices.push(dummy.matrix.clone());

    if (i % 6 === 0) {
      const bankDrop = Math.sin(sp.bank) * (halfW - 0.55);
      for (const side of [-1, 1] as const) {
        const spEdge = sp.position.clone().addScaledVector(sp.right, side * (halfW - 0.55));
        spEdge.y += side * bankDrop + 0.032;
        dummy.position.copy(spEdge);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        whiteMatrices.push(dummy.matrix.clone());
      }
    }
  }
  if (amberMatrices.length > 0) {
    const amberInst = new THREE.InstancedMesh(studGeo, studAmberMat, amberMatrices.length);
    amberMatrices.forEach((m, i) => amberInst.setMatrixAt(i, m));
    amberInst.instanceMatrix.needsUpdate = true;
    amberInst.computeBoundingSphere();
    group.add(amberInst);
  }
  if (whiteMatrices.length > 0) {
    const whiteInst = new THREE.InstancedMesh(studGeo, studWhiteMat, whiteMatrices.length);
    whiteMatrices.forEach((m, i) => whiteInst.setMatrixAt(i, m));
    whiteInst.instanceMatrix.needsUpdate = true;
    whiteInst.computeBoundingSphere();
    group.add(whiteInst);
  }

  // Glowing corner warning chevron signs on tight turns!
  const chevronGeo = new THREE.BoxGeometry(1.6, 0.85, 0.1);
  const chevronMat = new THREE.MeshStandardMaterial({
    map: textures.chevronSign,
    emissive: 0xff9a00,
    emissiveMap: textures.chevronSign,
    emissiveIntensity: 1.65,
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
  // Shared deterministic terrain height sampler (used by mesh vertices and instanced props)
  const sampleTerrainHeight = (vx: number, vz: number): number => {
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

    return vy;
  };

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, sampleTerrainHeight(vx, vz));
  }
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.terrainMap,
    normalMap: textures.terrainNormal,
    normalScale: new THREE.Vector2(1.42, 1.42),
    roughnessMap: textures.terrainRoughness,
    roughness: 1.0,
    metalness: 0.02,
  });
  // Multi-scale world-space macro breakup to eliminate visible terrain tiling repetition (NaN-safe, no pow(0, y))
  terrainMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTerrainWorldPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTerrainWorldPos;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 tw = vTerrainWorldPos.xz;
        float m1 = 0.5 + 0.5 * sin(tw.x * 0.011 + tw.y * 0.009) * cos(tw.y * 0.013 - tw.x * 0.007);
        float m2 = 0.5 + 0.5 * sin(tw.x * 0.031 - tw.y * 0.027 + 1.4);
        float m3 = 0.5 + 0.5 * cos(tw.x * 0.067 + tw.y * 0.059 + 2.8);
        float macroBreak = m1 * 0.52 + m2 * 0.30 + m3 * 0.18;
        float elevMask = clamp((vTerrainWorldPos.y - 26.0) / 55.0, 0.0, 1.0);
        vec3 rockTint = vec3(0.92, 0.90, 0.88);
        vec3 mossTint = vec3(0.76, 0.96, 0.72);
        vec3 macroTint = mix(mossTint, rockTint, smoothstep(0.32, 0.72, macroBreak * 0.7 + elevMask * 0.45));
        diffuseColor.rgb *= mix(0.78, 1.24, macroBreak) * macroTint;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rBreak = 0.5 + 0.5 * sin(vTerrainWorldPos.x * 0.021 + vTerrainWorldPos.z * 0.019);
        roughnessFactor = clamp(roughnessFactor * mix(0.86, 1.12, rBreak), 0.58, 0.98);`
      );
  };
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Tranquil mountain lake planar reflector is mounted by GameEngine at (85, -5, -45), r=95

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
    normalMap: textures.toriiWoodNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: textures.toriiWoodRoughness,
    color: 0xc92c1f,
    roughness: 1.0,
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

  // --- 5. WANGAN EXPRESS TUNNEL ARCH RIBS & LIGHTING (InstancedMesh + Volumetric Curtains) ---
  const tunnelStart = Math.floor(0.74 * sampleCount);
  const tunnelEnd = Math.floor(0.88 * sampleCount);
  const tunnelBundle = buildInstancedTunnel({ samples, tunnelStart, tunnelEnd, halfW, textures });
  group.add(tunnelBundle.group);
  const tunnelVolumetrics = createTunnelVolumetricCurtains(tunnelBundle.stripPositions);
  group.add(tunnelVolumetrics.mesh);

  // --- 6. HIGHWAY SODIUM STREETLAMPS (InstancedMesh + PointLights + Volumetric Cones) ---
  const lampBundle = buildInstancedStreetlamps({
    samples,
    sampleCount,
    tunnelStart,
    tunnelEnd,
    railOffset,
    isSoftwareGl,
  });
  group.add(lampBundle.group);
  const streetLampLights = lampBundle.lights;
  const lampVolumetrics = createStreetlampVolumetricCones(lampBundle.bulbPositions);
  group.add(lampVolumetrics.mesh);

  // --- 7. INSTANCED JAPANESE FOLIAGE: SAKURA CHERRY BLOSSOMS, CEDARS, BAMBOO, ROCKS ---
  const sakuraTrunkGeo = new THREE.CylinderGeometry(0.28, 0.52, 5.2, 7);
  sakuraTrunkGeo.translate(0, 2.6, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    normalMap: textures.barkNormal,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: textures.barkRoughness,
    roughness: 1.0,
  });

  const sakuraCanopyGeo = new THREE.DodecahedronGeometry(3.8, 1);
  sakuraCanopyGeo.scale(1.25, 0.72, 1.25);
  sakuraCanopyGeo.translate(0, 6.2, 0);
  const sakuraMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
  });

  const cedarGeo = new THREE.ConeGeometry(3.2, 12.5, 7);
  cedarGeo.translate(0, 7.4, 0);
  const cedarMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
  });

  const bambooGeo = new THREE.CylinderGeometry(0.14, 0.19, 13.5, 6);
  bambooGeo.translate(0, 6.75, 0);
  const bambooMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.52 });

  const rockGeo = new THREE.DodecahedronGeometry(2.6, 1);
  rockGeo.scale(1.4, 0.75, 1.15);
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    normalMap: textures.stoneNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.stoneRoughness,
    roughness: 1.0,
    metalness: 0.04,
  });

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

  // --- 9. INSTANCED ROADSIDE PROPS: BOLLARDS, STONE TORO LANTERNS, NOBORI FLAGS ---
  group.add(
    buildInstancedRoadsideProps({
      samples,
      sampleCount,
      tunnelStart,
      tunnelEnd,
      railOffset,
      clippingZones,
      textures,
      queryClosest,
    })
  );

  const villageGroup = buildInstancedValleyVillage({ halfW, queryClosest, terrainHeightAt: sampleTerrainHeight });
  const forestGroup = buildInstancedMountainForest({ halfW, queryClosest, terrainHeightAt: sampleTerrainHeight });
  group.add(villageGroup);
  group.add(forestGroup);

  // Cache foliage & outer-world InstancedMesh original capacities for zero-GC LOD scaling
  const lodInstanced: { mesh: THREE.InstancedMesh; fullCount: number; minCount: number }[] = [];
  const registerLodGroup = (obj: THREE.Object3D, minFrac: number) => {
    obj.traverse((child) => {
      if ((child as THREE.InstancedMesh).isInstancedMesh) {
        const inst = child as THREE.InstancedMesh;
        if (inst.count > 4) {
          lodInstanced.push({
            mesh: inst,
            fullCount: inst.count,
            minCount: Math.max(1, Math.floor(inst.count * minFrac)),
          });
        }
      }
    });
  };
  registerLodGroup(forestGroup, 0.25);
  registerLodGroup(villageGroup, 0.45);
  // Register roadside foliage instances captured inside group
  group.traverse((child) => {
    if ((child as THREE.InstancedMesh).isInstancedMesh) {
      const inst = child as THREE.InstancedMesh;
      if (inst.geometry === sakuraTrunkGeo || inst.geometry === sakuraCanopyGeo || inst.geometry === cedarGeo || inst.geometry === bambooGeo || inst.geometry === rockGeo) {
        lodInstanced.push({
          mesh: inst,
          fullCount: inst.count,
          minCount: Math.max(1, Math.floor(inst.count * 0.3)),
        });
      }
    }
  });

  let volumetricsEnabled = true;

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
    updateVolumetrics: (elapsedTime: number, nightFactor: number) => {
      lampVolumetrics.mesh.visible = volumetricsEnabled;
      tunnelVolumetrics.mesh.visible = volumetricsEnabled;
      if (!volumetricsEnabled) return;
      lampVolumetrics.setTime(elapsedTime);
      lampVolumetrics.setIntensity(0.06 + nightFactor * 0.28);
      tunnelVolumetrics.setTime(elapsedTime);
      tunnelVolumetrics.setIntensity(0.14 + nightFactor * 0.14);
    },
    setDetailFraction: (fraction: number) => {
      const f = Math.min(1, Math.max(0.25, fraction));
      for (let i = 0; i < lodInstanced.length; i++) {
        const entry = lodInstanced[i];
        entry.mesh.count = Math.max(entry.minCount, Math.round(entry.fullCount * f));
      }
    },
    setAOIntensity: (intensity: number) => {
      roadMat.aoMapIntensity = intensity;
    },
    setVolumetricsEnabled: (enabled: boolean) => {
      volumetricsEnabled = enabled;
      lampVolumetrics.mesh.visible = enabled;
      tunnelVolumetrics.mesh.visible = enabled;
    },
    queryClosest,
    dispose: () => {
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh || (obj as THREE.Points).isPoints) {
          if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
            disposedGeos.add(mesh.geometry);
            mesh.geometry.dispose();
          }
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if (m && !disposedMats.has(m)) {
              disposedMats.add(m);
              m.dispose();
            }
          }
        }
      });
      startLineTex.dispose();
    },
  };
}
