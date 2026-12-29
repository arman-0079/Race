import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarId, CarSpec } from './types';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Cosine-interpolated lookup across sorted [t, val] keyframes (0..1) */
function sampleCurve(keys: readonly (readonly [number, number])[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys.length - 1;
  if (t >= keys[last][0]) return keys[last][1];
  for (let i = 0; i < last; i++) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t >= t0 && t <= t1) {
      const u = (t - t0) / Math.max(1e-5, t1 - t0);
      const s = 0.5 - 0.5 * Math.cos(u * Math.PI);
      return lerp(v0, v1, s);
    }
  }
  return keys[last][1];
}

/** Ensures a BufferGeometry can safely pass into mergeGeometries (non-indexed, position+normal+uv) */
export function normalizeForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Remove tangent or color attributes that could mismatch across parts
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

export function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = geos.map(normalizeForMerge);
  const merged = mergeGeometries(norm, false);
  for (const n of norm) n.dispose();
  if (!merged) {
    throw new Error('Failed to merge car sub-geometries');
  }
  merged.computeVertexNormals();
  return merged;
}

/** Computes MikkTSpace-style vertex tangents safely when position, normal, uv, and index are valid */
export function tryComputeTangents(geo: THREE.BufferGeometry): void {
  if (!geo.index) return;
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !norm || !uv || pos.count < 3) return;
  try {
    geo.computeTangents();
  } catch {
    // Fallback cleanly if a degenerate UV triangle prevents tangent generation
  }
}

interface BodyStation {
  halfWBot: number;
  halfWMid: number;
  halfWTop: number;
  yBot: number;
  yShoulder: number;
  yCenter: number;
  fenderCrown: number;
}

interface BodyProfileCurves {
  yBot: readonly (readonly [number, number])[];
  yShoulder: readonly (readonly [number, number])[];
  yCenter: readonly (readonly [number, number])[];
  fenderCrown: readonly (readonly [number, number])[];
  widthScale: readonly (readonly [number, number])[];
  noseWrap: number;
  tailWrap: number;
  tumblehome: number;
  waistPinch: number;
  frontHaunch: number;
  rearHaunch: number;
}

const BODY_PROFILES: Record<CarId, BodyProfileCurves> = {
  // FD-3S inspired sweeping JDM sports coupe: low shark nose, sculpted fender humps, Coke-bottle waist, lush rear haunches
  rx7: {
    yBot: [
      [0.0, 0.25], [0.04, 0.2], [0.16, 0.19], [0.35, 0.185], [0.65, 0.19], [0.85, 0.2], [0.96, 0.22], [1.0, 0.29],
    ],
    yShoulder: [
      [0.0, 0.42], [0.04, 0.52], [0.12, 0.68], [0.22, 0.78], [0.32, 0.8], [0.5, 0.79], [0.68, 0.84], [0.82, 0.86], [0.92, 0.82], [0.97, 0.74], [1.0, 0.58],
    ],
    yCenter: [
      [0.0, 0.42], [0.05, 0.53], [0.14, 0.66], [0.26, 0.76], [0.36, 0.82], [0.5, 0.81], [0.68, 0.83], [0.84, 0.85], [0.93, 0.81], [0.98, 0.72], [1.0, 0.58],
    ],
    fenderCrown: [
      [0.0, 0.0], [0.08, 0.02], [0.19, 0.068], [0.3, 0.032], [0.46, 0.008], [0.68, 0.045], [0.79, 0.062], [0.9, 0.03], [1.0, 0.0],
    ],
    widthScale: [
      [0.0, 0.72], [0.05, 0.88], [0.14, 0.99], [0.22, 1.03], [0.34, 0.98], [0.5, 0.93], [0.68, 1.01], [0.78, 1.04], [0.89, 0.98], [0.96, 0.9], [1.0, 0.76],
    ],
    noseWrap: 0.14,
    tailWrap: 0.12,
    tumblehome: 0.145,
    waistPinch: 0.05,
    frontHaunch: 0.055,
    rearHaunch: 0.075,
  },
  // BNR-34 inspired muscular widebody coupe: bold chiselled fenders, high rear deck, commanding stance
  r34: {
    yBot: [
      [0.0, 0.25], [0.04, 0.2], [0.16, 0.195], [0.5, 0.195], [0.84, 0.205], [0.96, 0.23], [1.0, 0.29],
    ],
    yShoulder: [
      [0.0, 0.44], [0.04, 0.62], [0.11, 0.77], [0.24, 0.86], [0.48, 0.89], [0.72, 0.92], [0.88, 0.91], [0.97, 0.82], [1.0, 0.64],
    ],
    yCenter: [
      [0.0, 0.45], [0.05, 0.64], [0.15, 0.78], [0.28, 0.87], [0.5, 0.9], [0.74, 0.92], [0.89, 0.91], [0.97, 0.8], [1.0, 0.64],
    ],
    fenderCrown: [
      [0.0, 0.0], [0.09, 0.018], [0.21, 0.04], [0.34, 0.02], [0.52, 0.01], [0.74, 0.04], [0.86, 0.032], [1.0, 0.0],
    ],
    widthScale: [
      [0.0, 0.82], [0.05, 0.93], [0.15, 1.0], [0.23, 1.02], [0.36, 0.97], [0.5, 0.96], [0.68, 1.02], [0.79, 1.04], [0.9, 0.99], [0.97, 0.93], [1.0, 0.84],
    ],
    noseWrap: 0.09,
    tailWrap: 0.08,
    tumblehome: 0.11,
    waistPinch: 0.025,
    frontHaunch: 0.04,
    rearHaunch: 0.06,
  },
  // AE86 inspired compact wedge fastback: razor shoulder line, classic sharp tapered nose
  ae86: {
    yBot: [
      [0.0, 0.26], [0.04, 0.21], [0.2, 0.2], [0.5, 0.2], [0.8, 0.21], [0.95, 0.24], [1.0, 0.29],
    ],
    yShoulder: [
      [0.0, 0.44], [0.04, 0.56], [0.11, 0.72], [0.25, 0.81], [0.5, 0.84], [0.75, 0.86], [0.9, 0.84], [0.97, 0.75], [1.0, 0.6],
    ],
    yCenter: [
      [0.0, 0.44], [0.05, 0.57], [0.14, 0.72], [0.28, 0.82], [0.5, 0.85], [0.76, 0.86], [0.92, 0.82], [0.98, 0.73], [1.0, 0.6],
    ],
    fenderCrown: [
      [0.0, 0.0], [0.12, 0.014], [0.22, 0.024], [0.36, 0.01], [0.68, 0.025], [0.82, 0.02], [1.0, 0.0],
    ],
    widthScale: [
      [0.0, 0.82], [0.05, 0.92], [0.16, 0.99], [0.24, 1.01], [0.5, 0.98], [0.76, 1.02], [0.9, 0.98], [0.97, 0.92], [1.0, 0.84],
    ],
    noseWrap: 0.08,
    tailWrap: 0.07,
    tumblehome: 0.1,
    waistPinch: 0.015,
    frontHaunch: 0.025,
    rearHaunch: 0.032,
  },
};

/** Evaluates body center-surface height along the hood/deck at a given (x, z) so hoods, vents, & scoops hug seamlessly */
export function sampleBodyTopY(carId: CarId, spec: CarSpec, x: number, z: number): number {
  const p = BODY_PROFILES[carId];
  const halfL = spec.length * 0.5;
  const u = clamp((z + halfL) / spec.length, 0, 1);
  const halfW = spec.width * 0.5 * sampleCurve(p.widthScale, u) - p.tumblehome * 0.85;
  const xn = clamp(Math.abs(x) / Math.max(0.1, halfW), 0, 1);
  const yc = sampleCurve(p.yCenter, u);
  const ys = sampleCurve(p.yShoulder, u);
  const crown = sampleCurve(p.fenderCrown, u);
  // Power dome slight center lift + dipped fender valleys + raised outer fender humps
  const dome = u < 0.36 ? Math.max(0, 1 - xn * xn * 5.2) * 0.028 * smoothstep(0.05, 0.22, u) : 0;
  const hump = smoothstep(0.45, 0.9, xn) * crown;
  return lerp(yc + dome, ys, xn * xn * 0.85) + hump;
}

/**
 * Computes longitudinal planform Z offset for the nose/tail curve so headlights,
 * bumpers, and taillights wrap naturally around the car corners instead of ending on a flat wall.
 */
export function samplePlanformZOffset(carId: CarId, spec: CarSpec, x: number, isFront: boolean): number {
  const p = BODY_PROFILES[carId];
  const xn = clamp(Math.abs(x) / (spec.width * 0.5), 0, 1);
  const wrap = isFront ? p.noseWrap : p.tailWrap;
  return (isFront ? 1 : -1) * wrap * xn * xn;
}

/**
 * Builds the primary sculpted automotive body shell as a watertight parametric loft
 * with curved Coke-bottle flanks, tumblehome, raised fender crowns, wheel-arch cutouts,
 * and continuous planar UVs for automotive metallic paint, carbon weave & stripes.
 */
export function buildSculptedBodyShell(carId: CarId, spec: CarSpec, wheelRadius: number): THREE.BufferGeometry {
  const p = BODY_PROFILES[carId];
  const halfL = spec.length * 0.5;
  const frontZ = -spec.wheelBase * 0.5;
  const rearZ = spec.wheelBase * 0.5;
  const baseHalfW = spec.width * 0.5;

  const numZ = 64;
  // Cross-section ring parameterization: 40 points going CCW when viewed from +Z:
  // bottom-center -> flat floor -> rocker undercut -> sculpted door cove -> crisp shoulder crease -> tumblehome -> deck/hood/power-dome -> left mirror
  const ringPts = 40;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const getStation = (u: number): BodyStation => {
    const z = lerp(-halfL, halfL, u);
    const ws = sampleCurve(p.widthScale, u);
    const frontBump = Math.exp(-Math.pow((z - frontZ) / (wheelRadius * 1.62), 2)) * p.frontHaunch;
    const rearBump = Math.exp(-Math.pow((z - rearZ) / (wheelRadius * 1.72), 2)) * p.rearHaunch;
    const waist = Math.exp(-Math.pow(z / (spec.wheelBase * 0.34), 2)) * p.waistPinch;
    const halfWMid = baseHalfW * ws + frontBump + rearBump - waist;
    const halfWBot = halfWMid * 0.895 - (u < 0.08 || u > 0.92 ? 0.055 : 0.0);
    const halfWTop = halfWMid - p.tumblehome * (0.42 + 0.58 * smoothstep(0.0, 0.24, u) * smoothstep(1.0, 0.84, u));
    return {
      halfWBot,
      halfWMid,
      halfWTop,
      yBot: sampleCurve(p.yBot, u),
      yShoulder: sampleCurve(p.yShoulder, u),
      yCenter: sampleCurve(p.yCenter, u),
      fenderCrown: sampleCurve(p.fenderCrown, u),
    };
  };

  const wheelArchAt = (z: number): number => {
    let best = 0;
    const archR = wheelRadius + 0.092;
    for (const wz of [frontZ, rearZ]) {
      const dz = Math.abs(z - wz);
      if (dz < archR) {
        const lift = Math.sqrt(Math.max(0, archR * archR - dz * dz));
        if (lift > best) best = lift;
      }
    }
    return best;
  };

  for (let iz = 0; iz <= numZ; iz++) {
    const u = iz / numZ;
    const zBase = lerp(-halfL, halfL, u);
    const st = getStation(u);
    const archLift = wheelArchAt(zBase);
    const yMid = lerp(st.yBot, st.yShoulder, 0.52);

    // Subtle sculpted door cove / aero side scallop between front and rear axles
    const doorMask = smoothstep(0.18, 0.32, u) * smoothstep(0.78, 0.62, u);
    // Crisp automotive shoulder crease light-line running along flank
    const creaseStrength = carId === 'rx7' ? 0.022 : carId === 'r34' ? 0.032 : 0.028;

    const halfCount = ringPts / 2; // 20
    const sideX: number[] = [];
    const sideY: number[] = [];

    for (let k = 0; k <= halfCount; k++) {
      let x = 0;
      let y = 0;
      if (k <= 3) {
        // Flat underbody floor pan with subtle diffuser kick near tail
        const t = k / 3;
        x = st.halfWBot * t * 0.9;
        const rearKick = u > 0.88 ? smoothstep(0.88, 1.0, u) * 0.055 : 0;
        y = st.yBot + rearKick;
      } else if (k <= 8) {
        // Sculpted rocker undercut curving out cleanly into muscular lower haunch
        const t = (k - 3) / 5;
        const bulge = Math.sin(t * Math.PI * 0.5);
        const cove = -Math.sin(t * Math.PI) * doorMask * (carId === 'rx7' ? 0.042 : 0.028);
        x = lerp(st.halfWBot * 0.9, st.halfWMid, Math.pow(bulge, 0.92)) + cove;
        y = lerp(st.yBot, yMid, Math.pow(t, 0.86));
        if (archLift > 0) {
          const cutY = wheelRadius + 0.022 + archLift * 0.93;
          if (y < cutY) {
            const blend = smoothstep(0.0, 0.09, cutY - y);
            x -= blend * 0.145;
            y = lerp(y, cutY, blend * 0.74);
          }
        }
      } else if (k <= 13) {
        // Muscular door / fender swell with crisp upper shoulder crease & tumblehome
        const t = (k - 8) / 5;
        const swell = Math.sin(t * Math.PI) * 0.036;
        const sharpCrease = t === 0.6 ? creaseStrength : t === 0.8 ? creaseStrength * 0.6 : 0;
        x = lerp(st.halfWMid, st.halfWTop, Math.pow(t, 1.38)) + swell + sharpCrease;
        y = lerp(yMid, st.yShoulder, Math.sin(t * Math.PI * 0.5));
        if (archLift > 0) {
          const cutY = wheelRadius + 0.022 + archLift * 0.97;
          if (y < cutY) {
            const blend = smoothstep(0.0, 0.09, cutY - y);
            x -= blend * 0.075;
          }
        }
      } else {
        // Rounded top shoulder chamfer -> fender crown humps -> hood power dome
        const t = (k - 13) / (halfCount - 13); // 0 at outer shoulder, 1 at center
        const xn = 1 - t;
        x = st.halfWTop * xn;
        const dome = u < 0.38 ? Math.max(0, 1 - xn * xn * 5.0) * 0.032 * smoothstep(0.05, 0.22, u) : 0;
        const hump = smoothstep(0.42, 0.9, xn) * st.fenderCrown;
        const rollEdge = Math.sin(t * Math.PI * 0.5);
        y = lerp(st.yShoulder, st.yCenter + dome, rollEdge * rollEdge) + hump;
      }
      sideX.push(x);
      sideY.push(y);
    }

    const endBlendFront = smoothstep(0.18, 0.0, u);
    const endBlendRear = smoothstep(0.82, 1.0, u);
    for (let j = 0; j < ringPts; j++) {
      let px = 0;
      let py = 0;
      if (j <= halfCount) {
        px = sideX[j];
        py = sideY[j];
      } else {
        const m = ringPts - j;
        px = -sideX[m];
        py = sideY[m];
      }
      const xn = clamp(Math.abs(px) / Math.max(0.1, baseHalfW), 0, 1);
      const zWrap =
        endBlendFront * p.noseWrap * xn * xn -
        endBlendRear * p.tailWrap * xn * xn;
      const pz = zBase + zWrap;

      positions.push(px, py, pz);
      const uvU = 0.5 + (px / spec.width) * 0.86;
      const uvV = (pz + halfL) / spec.length;
      uvs.push(uvU, uvV);
    }
  }

  // Smooth multi-ring rounded nose/tail bumper closure (eliminates pinched single-vertex end fan!)
  const connectRings = (r0: number, r1: number) => {
    for (let j = 0; j < ringPts; j++) {
      const jn = (j + 1) % ringPts;
      const a = r0 + j;
      const b = r0 + jn;
      const c = r1 + jn;
      const d = r1 + j;
      const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
      const bx = positions[b * 3], by = positions[b * 3 + 1], bz = positions[b * 3 + 2];
      const cx = positions[c * 3], cy = positions[c * 3 + 1], cz = positions[c * 3 + 2];
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const outX = (ax + bx + cx) / 3;
      const outY = (ay + by + cy) / 3 - 0.45;
      const outZ = (az + bz + cz) / 3;
      // Bias normal check slightly toward longitudinal end when closing nose/tail
      const endBias = Math.abs(outZ) > halfL * 0.96 ? nz * Math.sign(outZ) * 0.65 : 0;
      if (nx * outX + ny * outY + endBias >= 0) {
        indices.push(a, b, c, a, c, d);
      } else {
        indices.push(a, c, b, a, d, c);
      }
    }
  };

  for (let iz = 0; iz < numZ; iz++) {
    connectRings(iz * ringPts, (iz + 1) * ringPts);
  }

  const addRoundedEndClosure = (edgeRingIdx: number, facePositiveZ: boolean) => {
    const dir = facePositiveZ ? 1 : -1;
    let prevBase = edgeRingIdx * ringPts;
    let sumY = 0;
    let sumZ = 0;
    for (let j = 0; j < ringPts; j++) {
      sumY += positions[(prevBase + j) * 3 + 1];
      sumZ += positions[(prevBase + j) * 3 + 2];
    }
    const cy = sumY / ringPts;
    const baseZ = sumZ / ringPts;

    // 2 smooth chamfered wrap rings before closing center
    const steps: readonly (readonly [number, number])[] = [
      [0.78, 0.022],
      [0.42, 0.042],
    ];
    for (const [scale, zPush] of steps) {
      const nextBase = positions.length / 3;
      for (let j = 0; j < ringPts; j++) {
        const px = positions[(edgeRingIdx * ringPts + j) * 3] * scale;
        const py = lerp(cy, positions[(edgeRingIdx * ringPts + j) * 3 + 1], scale);
        const pz = lerp(baseZ, positions[(edgeRingIdx * ringPts + j) * 3 + 2], scale) + dir * zPush;
        positions.push(px, py, pz);
        uvs.push(0.5 + (px / spec.width) * 0.86, facePositiveZ ? 1 : 0);
      }
      connectRings(prevBase, nextBase);
      prevBase = nextBase;
    }

    const centerIdx = positions.length / 3;
    positions.push(0, cy, baseZ + dir * 0.052);
    uvs.push(0.5, facePositiveZ ? 1 : 0);
    for (let j = 0; j < ringPts; j++) {
      const a = prevBase + j;
      const b = prevBase + ((j + 1) % ringPts);
      const ax = positions[a * 3], ay = positions[a * 3 + 1];
      const bx = positions[b * 3], by = positions[b * 3 + 1];
      const crossZ = (bx - ax) * (cy - ay) - (by - ay) * (0 - ax);
      if ((facePositiveZ && crossZ >= 0) || (!facePositiveZ && crossZ < 0)) {
        indices.push(a, b, centerIdx);
      } else {
        indices.push(b, a, centerIdx);
      }
    }
  };

  addRoundedEndClosure(0, false);
  addRoundedEndClosure(numZ, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  tryComputeTangents(geo);
  geo.computeBoundingSphere();
  return geo;
}

/** Builds all 4 sculpted widebody overfender arch lips with rolled outer edges (32x8 smooth curvature) */
export function buildSculptedFenderFlares(carId: CarId, spec: CarSpec, wheelRadius: number): THREE.BufferGeometry {
  const frontZ = -spec.wheelBase * 0.5;
  const rearZ = spec.wheelBase * 0.5;
  const archR = wheelRadius + 0.088;
  const flareOut = carId === 'rx7' ? 0.092 : carId === 'r34' ? 0.074 : 0.052;
  const halfW = spec.width * 0.5;

  const parts: THREE.BufferGeometry[] = [];
  const segArc = 32;
  const segProfile = 8;

  for (const wz of [frontZ, rearZ]) {
    const isRear = wz > 0;
    const widthBoost = isRear ? 0.028 : 0;
    for (const side of [-1, 1] as const) {
      const pos: number[] = [];
      const uvs: number[] = [];
      const idx: number[] = [];

      const innerX = side * (halfW - 0.145);
      const outerXBase = side * (halfW + 0.015 + widthBoost);

      for (let i = 0; i <= segArc; i++) {
        const t = i / segArc;
        const ang = lerp(-0.14, Math.PI + 0.14, t);
        const cz = wz + Math.cos(ang) * archR;
        const cy = wheelRadius + 0.025 + Math.sin(ang) * archR;
        const taper = Math.sin(t * Math.PI);
        const thick = 0.058 + taper * 0.036;
        const lipX = outerXBase + side * flareOut * (0.42 + 0.58 * taper);

        for (let j = 0; j <= segProfile; j++) {
          const s = j / segProfile;
          let x = 0;
          let rOff = 0;
          if (s <= 0.34) {
            const k = s / 0.34;
            x = lerp(innerX, lipX, Math.sin(k * Math.PI * 0.5));
            rOff = -0.012 + k * 0.014;
          } else {
            const k = (s - 0.34) / 0.66;
            x = lerp(lipX, outerXBase - side * 0.1, k * k);
            rOff = lerp(0.002, thick * 1.18, Math.sin(k * Math.PI * 0.5));
          }
          const pz = cz + Math.cos(ang) * rOff;
          const py = cy + Math.sin(ang) * rOff;
          pos.push(x, py, pz);
          uvs.push(t, s);
        }
      }

      const stride = segProfile + 1;
      for (let i = 0; i < segArc; i++) {
        for (let j = 0; j < segProfile; j++) {
          const a = i * stride + j;
          const b = a + 1;
          const c = a + stride + 1;
          const d = a + stride;
          if (side === 1) {
            idx.push(a, c, b, a, d, c);
          } else {
            idx.push(a, b, c, a, c, d);
          }
        }
      }

      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      parts.push(g);
    }
  }

  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds merged anodized overfender pocket rivets (1 draw call across all 4 arches!) */
export function buildOverfenderRivets(carId: CarId, spec: CarSpec, wheelRadius: number): THREE.BufferGeometry {
  const frontZ = -spec.wheelBase * 0.5;
  const rearZ = spec.wheelBase * 0.5;
  const archR = wheelRadius + 0.145;
  const halfW = spec.width * 0.5;
  const flareOut = carId === 'rx7' ? 0.068 : carId === 'r34' ? 0.052 : 0.036;
  const parts: THREE.BufferGeometry[] = [];
  const boltBase = new THREE.CylinderGeometry(0.0085, 0.0095, 0.014, 8);
  boltBase.rotateZ(Math.PI / 2);

  for (const wz of [frontZ, rearZ]) {
    const isRear = wz > 0;
    const widthBoost = isRear ? 0.024 : 0;
    for (const side of [-1, 1] as const) {
      for (let i = 0; i <= 6; i++) {
        const t = lerp(0.14, 0.86, i / 6);
        const ang = lerp(0, Math.PI, t);
        const taper = Math.sin(t * Math.PI);
        const bx = side * (halfW + 0.01 + widthBoost + flareOut * (0.34 + 0.46 * taper));
        const by = wheelRadius + 0.025 + Math.sin(ang) * archR;
        const bz = wz + Math.cos(ang) * archR;
        const g = boltBase.clone();
        g.translate(bx, by, bz);
        parts.push(g);
      }
    }
  }
  boltBase.dispose();
  const merged = safeMerge(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/** Builds a sleek, curved wrap-around coupe greenhouse canopy with genuine fastback slope & tumblehome */
export function buildSculptedGreenhouse(carId: CarId, spec: CarSpec): THREE.BufferGeometry {
  const halfWBase = spec.width * 0.5 - (carId === 'rx7' ? 0.16 : 0.14);
  const cfg =
    carId === 'rx7'
      ? { zFront: -0.92, zRoofF: -0.18, zRoofR: 0.62, zRear: 1.56, yBase: 0.77, yRoof: 1.19, roofPinch: 0.19 }
      : carId === 'r34'
      ? { zFront: -0.96, zRoofF: -0.22, zRoofR: 0.74, zRear: 1.48, yBase: 0.86, yRoof: 1.29, roofPinch: 0.16 }
      : { zFront: -0.86, zRoofF: -0.18, zRoofR: 0.96, zRear: 1.62, yBase: 0.8, yRoof: 1.27, roofPinch: 0.14 };

  const numZ = 32;
  const numU = 26;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= numZ; iz++) {
    const t = iz / numZ;
    const z = lerp(cfg.zFront, cfg.zRear, t);
    let yTop = cfg.yRoof;
    if (z < cfg.zRoofF) {
      const k = clamp((z - cfg.zFront) / Math.max(0.01, cfg.zRoofF - cfg.zFront), 0, 1);
      yTop = lerp(cfg.yBase, cfg.yRoof, Math.sin(k * Math.PI * 0.5) * 0.95 + k * 0.05);
    } else if (z > cfg.zRoofR) {
      const k = clamp((cfg.zRear - z) / Math.max(0.01, cfg.zRear - cfg.zRoofR), 0, 1);
      yTop = lerp(cfg.yBase, cfg.yRoof, Math.pow(k, 0.86));
    } else {
      const mid = (z - cfg.zRoofF) / Math.max(0.01, cfg.zRoofR - cfg.zRoofF);
      yTop = cfg.yRoof + Math.sin(mid * Math.PI) * 0.025;
    }

    const hRatio = clamp((yTop - cfg.yBase) / Math.max(0.05, cfg.yRoof - cfg.yBase), 0, 1);
    const widthScale = lerp(1.0, 0.82, smoothstep(0.0, 1.0, t) * 0.25 + smoothstep(1.0, 0.0, t) * 0.0) -
      (t < 0.2 ? (0.2 - t) * 0.55 : 0) -
      (t > 0.8 ? (t - 0.8) * 0.65 : 0);
    const wBot = halfWBase * widthScale;
    const wTop = Math.max(0.18, wBot - cfg.roofPinch * hRatio);

    for (let iu = 0; iu <= numU; iu++) {
      const s = iu / numU; // 0 = left beltline, 0.5 = roof crown, 1 = right beltline
      const ang = (s - 0.5) * 2; // -1..1
      const ax = Math.abs(ang);
      const px = Math.sign(ang) * lerp(wTop, wBot, Math.pow(ax, 1.65));
      const domeY = (1 - ax * ax) * 0.028 * hRatio;
      const py = ax < 0.62 ? yTop + domeY : lerp(yTop, cfg.yBase, smoothstep(0.62, 1.0, ax));
      const zWrap = (1 - ax * ax) * (t < 0.5 ? -0.09 * (1 - t * 2) : 0.07 * (t - 0.5) * 2);
      positions.push(px, py, z + zWrap);
      uvs.push(s, t);
    }
  }

  const stride = numU + 1;
  for (let iz = 0; iz < numZ; iz++) {
    for (let iu = 0; iu < numU; iu++) {
      const a = iz * stride + iu;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      indices.push(a, d, c, a, c, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a curved painted roof cap (with subtle double-bubble crown on RX-7!) */
export function buildSculptedRoofPanel(carId: CarId, spec: CarSpec): THREE.BufferGeometry {
  const halfW = spec.width * 0.5 - (carId === 'rx7' ? 0.34 : 0.29);
  const cfg =
    carId === 'rx7'
      ? { z0: -0.22, z1: 0.64, y: 1.195, bubble: 0.028 }
      : carId === 'r34'
      ? { z0: -0.26, z1: 0.78, y: 1.298, bubble: 0.012 }
      : { z0: -0.22, z1: 0.98, y: 1.278, bubble: 0.01 };

  const segX = 18;
  const segZ = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ;
    const z = lerp(cfg.z0, cfg.z1, t);
    const zArch = Math.sin(t * Math.PI);
    const wRow = halfW * lerp(0.95, 1.0, zArch);
    for (let ix = 0; ix <= segX; ix++) {
      const s = ix / segX;
      const nx = (s - 0.5) * 2;
      const x = nx * wRow;
      const doubleBubble = Math.sin(Math.abs(nx) * Math.PI) * cfg.bubble;
      const edgeDrop = nx * nx * 0.032;
      const y = cfg.y + zArch * 0.028 + doubleBubble - edgeDrop;
      positions.push(x, y, z);
      uvs.push(0.5 + nx * 0.32, 0.4 + t * 0.22);
    }
  }

  const stride = segX + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      indices.push(a, d, c, a, c, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  tryComputeTangents(geo);
  return geo;
}

/** Builds sleek curved A/B/C pillars framing the windshield & side glass */
export function buildCurvedPillars(carId: CarId, spec: CarSpec): THREE.BufferGeometry {
  const halfWBase = spec.width * 0.5 - (carId === 'rx7' ? 0.165 : 0.145);
  const cfg =
    carId === 'rx7'
      ? { zFront: -0.9, zRoofF: -0.18, zRoofR: 0.62, zRear: 1.54, yBase: 0.77, yRoof: 1.19, roofPinch: 0.19 }
      : carId === 'r34'
      ? { zFront: -0.94, zRoofF: -0.22, zRoofR: 0.74, zRear: 1.46, yBase: 0.86, yRoof: 1.29, roofPinch: 0.16 }
      : { zFront: -0.84, zRoofF: -0.18, zRoofR: 0.96, zRear: 1.6, yBase: 0.8, yRoof: 1.27, roofPinch: 0.14 };

  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const aCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (halfWBase * 0.86), cfg.yBase + 0.01, cfg.zFront + 0.03),
      new THREE.Vector3(side * (halfWBase - cfg.roofPinch * 0.45), lerp(cfg.yBase, cfg.yRoof, 0.58), lerp(cfg.zFront, cfg.zRoofF, 0.52)),
      new THREE.Vector3(side * (halfWBase - cfg.roofPinch + 0.01), cfg.yRoof + 0.01, cfg.zRoofF + 0.02),
    ]);
    parts.push(new THREE.TubeGeometry(aCurve, 10, 0.026, 6, false));

    const bCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (halfWBase * 0.92), cfg.yBase + 0.01, lerp(cfg.zRoofF, cfg.zRoofR, 0.52)),
      new THREE.Vector3(side * (halfWBase - cfg.roofPinch * 0.95), cfg.yRoof, lerp(cfg.zRoofF, cfg.zRoofR, 0.5)),
    ]);
    parts.push(new THREE.TubeGeometry(bCurve, 6, 0.022, 6, false));

    const cCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (halfWBase - cfg.roofPinch + 0.01), cfg.yRoof + 0.01, cfg.zRoofR),
      new THREE.Vector3(side * (halfWBase * 0.88 - cfg.roofPinch * 0.3), lerp(cfg.yRoof, cfg.yBase, 0.5), lerp(cfg.zRoofR, cfg.zRear, 0.5)),
      new THREE.Vector3(side * (halfWBase * 0.78), cfg.yBase + 0.01, cfg.zRear - 0.04),
    ]);
    parts.push(new THREE.TubeGeometry(cCurve, 10, 0.03, 6, false));
  }

  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds a curved hood panel hugging the exact contour of the sculpted front body */
export function buildSculptedHoodPanel(carId: CarId, spec: CarSpec): THREE.BufferGeometry {
  const halfL = spec.length * 0.5;
  const z0 = -halfL + 0.24;
  const z1 = -0.82;
  const segX = 14;
  const segZ = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ;
    const z = lerp(z0, z1, t);
    const wHalf = spec.width * lerp(0.28, 0.36, t);
    for (let ix = 0; ix <= segX; ix++) {
      const s = ix / segX;
      const nx = (s - 0.5) * 2;
      const x = nx * wHalf;
      const zCurve = t < 0.25 ? (1 - t / 0.25) * 0.05 * nx * nx : 0;
      const pz = z + zCurve;
      const y = sampleBodyTopY(carId, spec, x, pz) + 0.012;
      positions.push(x, y, pz);
      uvs.push(s, t);
    }
  }

  const stride = segX + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      indices.push(a, d, c, a, c, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  tryComputeTangents(geo);
  return geo;
}

/** Builds a curved carbon-fiber airfoil front splitter hugging the nose planform */
export function buildCurvedSplitter(carId: CarId, spec: CarSpec, race: boolean): THREE.BufferGeometry {
  const halfL = spec.length * 0.5;
  const reach = race ? 0.22 : 0.09;
  const halfW = spec.width * 0.5 + (race ? 0.09 : 0.02);
  const shape = new THREE.Shape();
  const seg = 18;
  for (let i = 0; i <= seg; i++) {
    const nx = lerp(-1, 1, i / seg);
    const x = nx * halfW;
    const zLead = -halfL - reach + samplePlanformZOffset(carId, spec, x, true) * 1.15;
    if (i === 0) shape.moveTo(x, -zLead);
    else shape.lineTo(x, -zLead);
  }
  shape.lineTo(halfW * 0.94, halfL - 0.36);
  shape.lineTo(-halfW * 0.94, halfL - 0.36);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: race ? 0.028 : 0.032,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.165, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sleek NACA-airfoil rear GT wing blade with subtle sweep & center drop */
export function buildAirfoilWingBlade(width: number, chord: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Airfoil cross-section oriented nose forward (-X in shape -> -Z after rotateY)
  const pts: [number, number][] = [
    [-chord * 0.5, 0],
    [-chord * 0.38, thickness * 0.68],
    [-chord * 0.12, thickness * 0.9],
    [chord * 0.2, thickness * 0.55],
    [chord * 0.5, -thickness * 0.18],
    [chord * 0.2, -thickness * 0.22],
    [-chord * 0.15, -thickness * 0.34],
    [-chord * 0.4, -thickness * 0.28],
  ];
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    steps: 10,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);

  // Add subtle motorsport sweep-back & gentle arch
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const xn = x / Math.max(0.1, width * 0.5);
    const sweep = xn * xn * 0.075;
    const arch = (1 - xn * xn) * 0.025;
    pos.setZ(i, pos.getZ(i) + sweep);
    pos.setY(i, pos.getY(i) + arch);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sculpted carbon-fiber swan-neck GT wing pylon */
export function buildWingPylon(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0.24, 0);
  shape.quadraticCurveTo(0.2, 0.24, 0.3, 0.44);
  shape.lineTo(0.21, 0.46);
  shape.quadraticCurveTo(0.08, 0.26, 0.0, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  geo.translate(-0.12, 0, -0.013);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a swept beveled GT wing endplate */
export function buildWingEndplate(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.22, -0.1);
  shape.lineTo(0.16, -0.12);
  shape.lineTo(0.24, 0.14);
  shape.lineTo(-0.16, 0.12);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.009);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a smooth contoured trunk ducktail lip spoiler */
export function buildSculptedDucktail(spec: CarSpec): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.12, 0.03, 0.22, 0.16);
  shape.lineTo(0.18, 0.18);
  shape.quadraticCurveTo(0.05, 0.09, -0.06, 0.02);
  shape.closePath();

  const w = spec.width * 0.84;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: w,
    steps: 10,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -w * 0.5);
  geo.rotateY(-Math.PI / 2);
  // Subtle wrap curve along tail width
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const xn = x / Math.max(0.1, w * 0.5);
    pos.setZ(i, pos.getZ(i) - xn * xn * 0.08);
    pos.setY(i, pos.getY(i) - xn * xn * 0.02);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sleek teardrop aero side mirror housing */
export function buildAeroMirrorCap(side: -1 | 1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.068, 14, 10);
  geo.scale(1.48, 0.62, 1.05);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // Sweep outer edge backward into sharp aero teardrop
    const taper = x * side > 0 ? (x * side) * 0.45 : 0;
    pos.setZ(i, z + taper);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Builds a curved 6-piston monoblock brake caliper hugging the rotor arc */
export function buildBrakeCaliper(radius: number): THREE.BufferGeometry {
  const rIn = radius * 0.41;
  const rOut = radius * 0.62;
  const shape = new THREE.Shape();
  const a0 = -0.56;
  const a1 = 0.56;
  shape.absarc(0, 0, rOut, a0, a1, false);
  shape.absarc(0, 0, rIn, a1, a0, true);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.088,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.044);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sculpted concave JDM alloy spoke (tapered, beveled, slight concave dish) */
export function buildConcaveSpoke(radius: number, widthRoot: number, widthTip: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const r0 = radius * 0.17;
  const r1 = radius * 0.715;
  shape.moveTo(-widthRoot * 0.5, r0);
  shape.lineTo(widthRoot * 0.5, r0);
  shape.lineTo(widthTip * 0.5, r1);
  shape.lineTo(-widthTip * 0.5, r1);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.007,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.016);
  geo.rotateY(Math.PI / 2);

  // Dish concave curve: tip reaches further outward along +X than hub center
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const t = clamp((py - r0) / (r1 - r0), 0, 1);
    pos.setX(i, pos.getX(i) + Math.pow(t, 1.35) * 0.042);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Builds a beveled aerodynamic side skirt rocker blade with integrated rear kick-up winglet */
export function buildSculptedSideSkirt(side: -1 | 1, length: number): THREE.BufferGeometry {
  const halfL = length * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfL, 0);
  shape.lineTo(halfL - 0.18, 0);
  shape.quadraticCurveTo(halfL - 0.04, 0.015, halfL + 0.06, 0.13);
  shape.lineTo(halfL, 0.145);
  shape.quadraticCurveTo(halfL - 0.12, 0.055, halfL - 0.24, 0.048);
  shape.lineTo(-halfL + 0.04, 0.044);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.125,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.0625);
  geo.rotateY(side === 1 ? -Math.PI / 2 : Math.PI / 2);
  if (side === -1) {
    // Keep front-to-rear orientation identical on left side
    geo.rotateY(Math.PI);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a curved contoured rear bumper corner aero flick/spat */
export function buildRearCornerSpat(side: -1 | 1): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.14, 0);
  shape.lineTo(0.14, 0);
  shape.quadraticCurveTo(0.12, 0.075, 0.02, 0.115);
  shape.lineTo(-0.12, 0.055);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.065,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.009,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.0325);
  geo.rotateY(side === 1 ? -Math.PI / 2 : Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a tapered sculpted underbody rear diffuser pan */
export function buildSculptedDiffuser(width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.quadraticCurveTo(hw * 0.94, 0.15, hw * 0.84, 0.175);
  shape.lineTo(-hw * 0.84, 0.175);
  shape.quadraticCurveTo(-hw * 0.94, 0.15, -hw, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.25,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.125);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a swept aero vortex strake fin for the rear diffuser */
export function buildDiffuserStrake(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.14, 0);
  shape.lineTo(0.11, 0);
  shape.lineTo(0.14, 0.155);
  shape.quadraticCurveTo(0.02, 0.165, -0.14, 0.05);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.008);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a beveled aerodynamic swept headlight housing bucket */
export function buildSweptHeadlightHousing(width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -0.044);
  shape.quadraticCurveTo(0, -0.056, hw, -0.036);
  shape.lineTo(hw * 0.92, 0.046);
  shape.quadraticCurveTo(-hw * 0.15, 0.058, -hw * 0.95, 0.038);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.06);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a contoured dashboard cowl with driver-side RHD gauge binnacle arch */
export function buildDashCowl(width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -0.1);
  shape.lineTo(hw, -0.1);
  shape.lineTo(hw * 0.96, 0.08);
  // Subtle curved gauge binnacle bump on RHD (+X) side
  shape.quadraticCurveTo(hw * 0.65, 0.19, hw * 0.25, 0.11);
  shape.quadraticCurveTo(-hw * 0.2, 0.09, -hw * 0.96, 0.07);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.38,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.022,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.19);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sculpted bolstered motorsport bucket seat shell merged from cushion, side bolsters & headrest */
export function buildBucketSeatShell(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const baseCushion = new THREE.BoxGeometry(0.32, 0.085, 0.42);
  baseCushion.translate(0, 0.6, 0.14);
  parts.push(baseCushion);

  const backShape = new THREE.Shape();
  backShape.moveTo(-0.18, 0);
  backShape.lineTo(0.18, 0);
  backShape.quadraticCurveTo(0.24, 0.24, 0.2, 0.48);
  backShape.quadraticCurveTo(0, 0.54, -0.2, 0.48);
  backShape.quadraticCurveTo(-0.24, 0.24, -0.18, 0);
  backShape.closePath();
  const backrest = new THREE.ExtrudeGeometry(backShape, {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 2,
  });
  backrest.translate(0, 0.62, 0.31);
  backrest.rotateX(-0.19);
  parts.push(backrest);

  for (const s of [-1, 1] as const) {
    // Deep thigh side bolster
    const thigh = new THREE.BoxGeometry(0.068, 0.125, 0.4);
    thigh.rotateZ(s * -0.28);
    thigh.translate(s * 0.175, 0.64, 0.14);
    parts.push(thigh);

    // Ribcage / torso side bolster curving forward
    const wing = new THREE.BoxGeometry(0.072, 0.36, 0.14);
    wing.rotateY(s * -0.34);
    wing.rotateX(-0.19);
    wing.translate(s * 0.195, 0.84, 0.28);
    parts.push(wing);
  }

  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds a chamfered motorsport louvered hood heat extractor bezel */
export function buildLouveredHoodVent(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const frame = new THREE.BoxGeometry(0.24, 0.022, 0.42);
  parts.push(frame);
  for (let i = -2; i <= 2; i++) {
    const slat = new THREE.BoxGeometry(0.2, 0.012, 0.036);
    slat.rotateX(0.42);
    slat.translate(0, 0.016, i * 0.068);
    parts.push(slat);
  }
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds flush gloss-black rubber windshield & side-window trim molding around the greenhouse */
export function buildWindowTrimFrame(carId: CarId, spec: CarSpec): THREE.BufferGeometry {
  const halfWBase = spec.width * 0.5 - (carId === 'rx7' ? 0.158 : 0.138);
  const cfg =
    carId === 'rx7'
      ? { zFront: -0.92, zRoofF: -0.18, zRoofR: 0.62, zRear: 1.56, yBase: 0.77, yRoof: 1.19, roofPinch: 0.19 }
      : carId === 'r34'
      ? { zFront: -0.96, zRoofF: -0.22, zRoofR: 0.74, zRear: 1.48, yBase: 0.86, yRoof: 1.29, roofPinch: 0.16 }
      : { zFront: -0.86, zRoofF: -0.18, zRoofR: 0.96, zRear: 1.62, yBase: 0.8, yRoof: 1.27, roofPinch: 0.14 };

  const parts: THREE.BufferGeometry[] = [];
  // Beltline rubber weatherstrip rail along both doors/quarters
  for (const side of [-1, 1] as const) {
    const beltCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (halfWBase * 0.84), cfg.yBase + 0.008, cfg.zFront + 0.04),
      new THREE.Vector3(side * (halfWBase * 0.95), cfg.yBase + 0.012, (cfg.zFront + cfg.zRear) * 0.48),
      new THREE.Vector3(side * (halfWBase * 0.76), cfg.yBase + 0.01, cfg.zRear - 0.04),
    ]);
    parts.push(new THREE.TubeGeometry(beltCurve, 14, 0.018, 6, false));

    // Curved upper roof rain-gutter molding connecting A-pillar to C-pillar
    const dripCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (halfWBase - cfg.roofPinch + 0.012), cfg.yRoof + 0.012, cfg.zRoofF + 0.01),
      new THREE.Vector3(side * (halfWBase - cfg.roofPinch + 0.016), cfg.yRoof + 0.032, (cfg.zRoofF + cfg.zRoofR) * 0.5),
      new THREE.Vector3(side * (halfWBase - cfg.roofPinch + 0.012), cfg.yRoof + 0.012, cfg.zRoofR - 0.01),
    ]);
    parts.push(new THREE.TubeGeometry(dripCurve, 10, 0.016, 6, false));
  }
  // Upper windshield & rear hatch header rubber moldings
  const fwCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-(halfWBase - cfg.roofPinch), cfg.yRoof + 0.012, cfg.zRoofF + 0.02),
    new THREE.Vector3(0, cfg.yRoof + 0.024, cfg.zRoofF - 0.04),
    new THREE.Vector3(halfWBase - cfg.roofPinch, cfg.yRoof + 0.012, cfg.zRoofF + 0.02),
  ]);
  parts.push(new THREE.TubeGeometry(fwCurve, 10, 0.018, 6, false));

  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds curved door panel shutlines hugging the car side contour */
export function buildDoorShutlines(carId: CarId, spec: CarSpec): THREE.BufferGeometry {
  const halfW = spec.width * 0.5 - (carId === 'rx7' ? 0.045 : 0.028);
  const yBot = 0.28;
  const yTop = carId === 'rx7' ? 0.78 : 0.86;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    for (const zLine of [-0.76, 0.44]) {
      const c = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * (halfW * 0.96), yBot, zLine + 0.02),
        new THREE.Vector3(side * (halfW + 0.008), (yBot + yTop) * 0.5, zLine),
        new THREE.Vector3(side * (halfW - 0.05), yTop, zLine - 0.02),
      ]);
      parts.push(new THREE.TubeGeometry(c, 8, 0.0055, 5, false));
    }
  }
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds a contoured recessed flush door handle assembly */
export function buildCurvedDoorHandle(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, 0.082, 0.026, 0, Math.PI * 2, false, 0);
  const cup = new THREE.ExtrudeGeometry(shape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 12,
  });
  cup.rotateY(Math.PI / 2);
  cup.translate(-0.008, 0, 0);
  return cup;
}

/** Builds a curved aero windshield wiper arm + blade */
export function buildCurvedWiperBlade(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.22, 0.0, 0.02),
    new THREE.Vector3(0.0, 0.014, 0.0),
    new THREE.Vector3(0.22, 0.004, -0.025),
  ]);
  return new THREE.TubeGeometry(curve, 10, 0.009, 6, false);
}

/** Builds a twin-strut swept Ganador-style aero mirror stalk */
export function buildMirrorStalk(side: -1 | 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const top = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.012, -0.018),
    new THREE.Vector3(side * 0.042, 0.032, -0.004),
    new THREE.Vector3(side * 0.072, 0.042, 0.008),
  ]);
  const bot = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.016, 0.014),
    new THREE.Vector3(side * 0.038, 0.006, 0.018),
    new THREE.Vector3(side * 0.07, 0.028, 0.012),
  ]);
  parts.push(new THREE.TubeGeometry(top, 8, 0.011, 6, false));
  parts.push(new THREE.TubeGeometry(bot, 8, 0.011, 6, false));
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds an aggressive trapezoidal chamfered JDM front bumper intercooler mouth surround */
export function buildFrontGrilleFrame(width: number, height: number): THREE.BufferGeometry {
  const hwTop = width * 0.44;
  const hwBot = width * 0.54;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hwBot, -hh);
  shape.lineTo(hwBot, -hh);
  shape.quadraticCurveTo(hwBot + 0.025, 0, hwTop, hh);
  shape.lineTo(-hwTop, hh);
  shape.quadraticCurveTo(-hwBot - 0.025, 0, -hwBot, -hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.06);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a detailed ribbed front-mount intercooler core with tapered cast-aluminum end tanks */
export function buildIntercoolerCore(width: number, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const coreW = width * 0.72;
  // Horizontal cooling fin bars for unmistakable metallic light-play behind bumper mouth
  for (let i = -3; i <= 3; i++) {
    const fin = new THREE.BoxGeometry(coreW, 0.012, 0.055);
    fin.translate(0, (i / 3.5) * (height * 0.46), 0);
    parts.push(fin);
  }
  const coreBack = new THREE.BoxGeometry(coreW, height * 0.88, 0.028);
  coreBack.translate(0, 0, 0.012);
  parts.push(coreBack);

  // Tapered cast-aluminum side end tanks
  for (const s of [-1, 1] as const) {
    const tank = new THREE.CylinderGeometry(0.032, 0.038, height * 0.94, 10);
    tank.scale(0.85, 1, 1.05);
    tank.translate(s * (coreW * 0.5 + 0.024), 0, -0.002);
    parts.push(tank);
  }
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds a contoured trapezoidal corner brake cooling intake bezel with internal aero vane */
export function buildSideBrakeDuct(side: -1 | 1): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.145, -0.075);
  shape.lineTo(0.145, -0.088);
  shape.lineTo(0.115, 0.084);
  shape.lineTo(-0.125, 0.068);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.095,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.0475);
  if (side === -1) {
    geo.scale(-1, 1, 1);
    const idx = geo.index;
    if (idx) {
      for (let i = 0; i < idx.count; i += 3) {
        const b = idx.getX(i + 1);
        idx.setX(i + 1, idx.getX(i + 2));
        idx.setX(i + 2, b);
      }
      idx.needsUpdate = true;
    } else {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        const bx = p.getX(i + 1), by = p.getY(i + 1), bz = p.getZ(i + 1);
        p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
        p.setXYZ(i + 2, bx, by, bz);
      }
      p.needsUpdate = true;
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a swept crescent carbon-fiber dive-plane front bumper canard */
export function buildDivePlaneCanard(side: -1 | 1): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.12, 0.015, 0.24, 0.068);
  shape.quadraticCurveTo(0.19, 0.095, 0.06, 0.075);
  shape.quadraticCurveTo(0.01, 0.055, 0, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(-0.42);
  if (side === -1) {
    geo.scale(-1, 1, 1);
    const idx = geo.index;
    if (idx) {
      for (let i = 0; i < idx.count; i += 3) {
        const b = idx.getX(i + 1);
        idx.setX(i + 1, idx.getX(i + 2));
        idx.setX(i + 2, b);
      }
      idx.needsUpdate = true;
    } else {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        const bx = p.getX(i + 1), by = p.getY(i + 1), bz = p.getZ(i + 1);
        p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
        p.setXYZ(i + 2, bx, by, bz);
      }
      p.needsUpdate = true;
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a beveled recessed front fender shark-gill heat extractor vent */
export function buildFenderSharkGill(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.095, -0.068);
  shape.lineTo(0.085, -0.055);
  shape.lineTo(0.115, 0.072);
  shape.lineTo(-0.065, 0.058);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  geo.rotateY(Math.PI / 2);
  geo.translate(-0.011, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sculpted tapered carbon-fiber aero hood scoop (replaces primitive box cube!) */
export function buildHoodScoop(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.22, 0);
  shape.lineTo(0.22, 0);
  shape.quadraticCurveTo(0.19, 0.088, 0.13, 0.095);
  shape.lineTo(-0.13, 0.095);
  shape.quadraticCurveTo(-0.19, 0.088, -0.22, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.48,
    steps: 6,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.24);
  // Taper rear edge down smoothly into hood curvature
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const t = clamp((z + 0.24) / 0.48, 0, 1); // 0 = front mouth, 1 = rear blend
    const taper = 1 - t * t * 0.72;
    if (pos.getY(i) > 0.005) {
      pos.setY(i, pos.getY(i) * taper);
    }
    pos.setX(i, pos.getX(i) * (1 - t * 0.16));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Builds a CNC-machined chamfered race tow hook ring + mounting stem */
export function buildCurvedTowHook(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0.04, 0.042, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0.04, 0.024, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 14,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, -0.02);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a swept beveled clear polycarbonate headlight lens wrapping flush over the housing */
export function buildSweptHeadlightLens(width: number): THREE.BufferGeometry {
  const hw = width * 0.52;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -0.048);
  shape.quadraticCurveTo(0, -0.06, hw, -0.039);
  shape.lineTo(hw * 0.94, 0.05);
  shape.quadraticCurveTo(-hw * 0.15, 0.062, -hw * 0.97, 0.042);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.008);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sleek L-shaped glowing LED DRL light tube inside each headlight */
export function buildHeadlightDrlTube(width: number, side: -1 | 1): THREE.BufferGeometry {
  const hw = width * 0.44;
  const c = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-side * hw, -0.034, -0.066),
    new THREE.Vector3(side * hw * 0.45, -0.036, -0.072),
    new THREE.Vector3(side * hw * 0.9, -0.02, -0.068),
    new THREE.Vector3(side * hw * 0.94, 0.024, -0.062),
  ]);
  return new THREE.TubeGeometry(c, 12, 0.0075, 6, false);
}

/** Builds a curved wrap-around smoked taillight bar housing/lens (FD-3S RX-7 signature) */
export function buildCurvedTaillightBar(width: number, height: number, depth: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + 0.04, -hh);
  shape.lineTo(hw - 0.04, -hh);
  shape.quadraticCurveTo(hw, 0, hw - 0.05, hh);
  shape.lineTo(-hw + 0.05, hh);
  shape.quadraticCurveTo(-hw, 0, -hw + 0.04, -hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 8,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth * 0.5);
  // Subtle wrap curve conforming to tail planform
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const xn = x / Math.max(0.1, hw);
    pos.setZ(i, pos.getZ(i) - xn * xn * 0.065);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Builds a slim chamfered license plate surround frame */
export function buildChamferedPlateFrame(w: number, h: number): THREE.BufferGeometry {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const shape = new THREE.Shape();
  const r = 0.018;
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.007);
  return geo;
}

/** Builds a slim beveled rear bumper reflector blade */
export function buildRearReflectorBlade(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.095, -0.014);
  shape.lineTo(0.095, -0.012);
  shape.lineTo(0.088, 0.015);
  shape.lineTo(-0.092, 0.014);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.016,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.008);
  return geo;
}

/** Builds contoured panda two-tone lower trim strips hugging AE86 flanks (replaces primitive box slab!) */
export function buildAe86LowerTrim(spec: CarSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const halfW = spec.width * 0.5;
  for (const side of [-1, 1] as const) {
    const span = spec.wheelBase * 0.5 - 0.37;
    const strip = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (halfW - 0.025), 0.3, -span),
      new THREE.Vector3(side * (halfW - 0.012), 0.3, 0),
      new THREE.Vector3(side * (halfW - 0.02), 0.31, span),
    ]);
    parts.push(new THREE.TubeGeometry(strip, 12, 0.032, 6, false));
  }
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds a contoured racing bucket seat headrest with dual harness pass-through bezels */
export function buildSculptedHeadrest(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.11, 0);
  shape.lineTo(0.11, 0);
  shape.quadraticCurveTo(0.14, 0.08, 0.095, 0.145);
  shape.quadraticCurveTo(0, 0.17, -0.095, 0.145);
  shape.quadraticCurveTo(-0.14, 0.08, -0.11, 0);
  shape.closePath();

  // Dual sculpted shoulder harness slots
  for (const s of [-1, 1] as const) {
    const hole = new THREE.Path();
    const cx = s * 0.056;
    hole.moveTo(cx - 0.022, 0.028);
    hole.lineTo(cx + 0.022, 0.028);
    hole.lineTo(cx + 0.02, 0.064);
    hole.lineTo(cx - 0.02, 0.064);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.034);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sculpted inner door card panel with armrest grab handle and lower speaker ring */
export function buildDoorCard(side: -1 | 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const panel = new THREE.BoxGeometry(0.045, 0.34, 1.04);
  parts.push(panel);

  // Molded angled armrest shelf projecting inward toward cabin
  const armrest = new THREE.BoxGeometry(0.095, 0.045, 0.56);
  armrest.translate(-side * 0.04, -0.04, 0.02);
  parts.push(armrest);

  // Lower door speaker grille ring
  const spk = new THREE.CylinderGeometry(0.068, 0.072, 0.022, 16);
  spk.rotateZ(Math.PI / 2);
  spk.translate(-side * 0.028, -0.095, -0.34);
  parts.push(spk);

  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds a classic JDM dashboard 3-pod auxiliary gauge housing (boost / oil / water temp) */
export function buildTripleGaugePod(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.BoxGeometry(0.28, 0.024, 0.095);
  parts.push(base);
  for (let i = -1; i <= 1; i++) {
    const pod = new THREE.CylinderGeometry(0.034, 0.038, 0.068, 16);
    pod.rotateX(Math.PI / 2);
    pod.translate(i * 0.088, 0.036, 0);
    parts.push(pod);
  }
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds a curved windshield-mounted interior rear-view mirror & stalk */
export function buildRearViewMirror(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stalk = new THREE.CylinderGeometry(0.008, 0.011, 0.085, 8);
  stalk.rotateX(0.32);
  stalk.translate(0, 0.038, -0.015);
  parts.push(stalk);

  const shape = new THREE.Shape();
  shape.moveTo(-0.095, -0.024);
  shape.lineTo(0.095, -0.024);
  shape.quadraticCurveTo(0.105, 0, 0.092, 0.026);
  shape.lineTo(-0.092, 0.026);
  shape.quadraticCurveTo(-0.105, 0, -0.095, -0.024);
  const body = new THREE.ExtrudeGeometry(shape, {
    depth: 0.028,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  body.translate(0, 0, -0.014);
  parts.push(body);

  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds merged 2-piece forged motorsport rim-lip perimeter bolts (1 draw call per wheel!) */
export function buildWheelLipRivets(radius: number, count = 20): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rivet = new THREE.CylinderGeometry(0.0058, 0.0058, 0.016, 6);
  rivet.rotateZ(Math.PI / 2);
  const rPos = radius * 0.688;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const g = rivet.clone();
    g.translate(0, Math.cos(a) * rPos, Math.sin(a) * rPos);
    parts.push(g);
  }
  rivet.dispose();
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds a stepped anodized aluminum center brake rotor hat */
export function buildRotorHatGeometry(radius: number): THREE.BufferGeometry {
  const rOut = radius * 0.34;
  const rInner = radius * 0.25;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.032),
    new THREE.Vector2(rOut, -0.032),
    new THREE.Vector2(rOut, -0.018),
    new THREE.Vector2(rInner, 0.018),
    new THREE.Vector2(rInner, 0.042),
    new THREE.Vector2(0.01, 0.042),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a sculpted 6-piston monoblock curved brake caliper with twin outer bridge ribs */
export function buildDetailedCaliper(radius: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const base = buildBrakeCaliper(radius);
  parts.push(base);

  const rMid = radius * 0.525;
  for (const ang of [-0.34, 0, 0.34]) {
    const pistonBoss = new THREE.CylinderGeometry(0.022, 0.024, 0.118, 10);
    pistonBoss.rotateZ(Math.PI / 2);
    pistonBoss.translate(0, Math.sin(ang) * rMid, Math.cos(ang) * rMid);
    parts.push(pistonBoss);
  }
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds upper/lower suspension control arms + coilover shock damper tube behind the rotor */
export function buildSuspensionStrut(radius: number, side: -1 | 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Vertical coilover shock strut angled subtly inward
  const strut = new THREE.CylinderGeometry(0.022, 0.026, radius * 1.15, 10);
  strut.rotateZ(side * 0.16);
  strut.translate(-side * 0.15, radius * 0.42, 0);
  parts.push(strut);

  // Lower wishbone arms curving inboard to chassis subframe
  for (const zOff of [-0.14, 0.14]) {
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-side * 0.08, -radius * 0.24, zOff * 0.25),
      new THREE.Vector3(-side * 0.28, -radius * 0.26, zOff),
    ]);
    parts.push(new THREE.TubeGeometry(armCurve, 6, 0.014, 6, false));
  }
  // Upper control link
  const upperCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-side * 0.11, radius * 0.34, 0),
    new THREE.Vector3(-side * 0.30, radius * 0.36, -0.06),
  ]);
  parts.push(new THREE.TubeGeometry(upperCurve, 6, 0.012, 6, false));

  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds horizontal aero grille louver slats for upper nose grilles (R34 / AE86) */
export function buildUpperGrilleSlats(width: number, height: number, count = 3): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : (i / (count - 1)) - 0.5;
    const slat = new THREE.BoxGeometry(width * 1.92, 0.01, 0.045);
    slat.translate(0, t * height * 1.25, 0);
    parts.push(slat);
  }
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds authentic distinct stock rear spoiler per JDM car model */
export function buildStockCarWing(carId: CarId, spec: CarSpec): THREE.BufferGeometry | null {
  if (carId === 'rx7') {
    // Iconic sweeping FD-3S whale-tail bridge wing curving smoothly down into rear deck
    const parts: THREE.BufferGeometry[] = [];
    const w = spec.width * 0.80;
    const blade = buildAirfoilWingBlade(w, 0.22, 0.042);
    blade.rotateX(0.06);
    blade.translate(0, 0.20, 0.05);
    parts.push(blade);

    for (const side of [-1, 1] as const) {
      const legCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * (w * 0.44), -0.02, -0.02),
        new THREE.Vector3(side * (w * 0.46), 0.11, 0.02),
        new THREE.Vector3(side * (w * 0.45), 0.21, 0.06),
      ]);
      const leg = new THREE.TubeGeometry(legCurve, 10, 0.042, 8, false);
      leg.scale(0.68, 1.0, 2.2);
      parts.push(leg);
    }
    const merged = safeMerge(parts);
    for (const g of parts) g.dispose();
    return merged;
  }

  if (carId === 'r34') {
    // Commanding boxy-modern twin-post BNR-34 GT-R rear wing
    const parts: THREE.BufferGeometry[] = [];
    const w = spec.width * 0.82;
    const blade = buildAirfoilWingBlade(w, 0.26, 0.046);
    blade.rotateX(0.08);
    blade.translate(0, 0.24, 0.04);
    parts.push(blade);

    const endShape = new THREE.Shape();
    endShape.moveTo(-0.14, 0);
    endShape.lineTo(0.14, 0);
    endShape.lineTo(0.18, 0.29);
    endShape.lineTo(-0.08, 0.26);
    endShape.closePath();
    const endGeo = new THREE.ExtrudeGeometry(endShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
    });
    endGeo.translate(0, 0, -0.014);
    endGeo.rotateY(Math.PI / 2);

    for (const side of [-1, 1] as const) {
      const e = endGeo.clone();
      e.translate(side * (w * 0.48), -0.02, 0.02);
      parts.push(e);
    }
    endGeo.dispose();
    const merged = safeMerge(parts);
    for (const g of parts) g.dispose();
    return merged;
  }

  // AE86 stock: subtle crisp Kamm-tail rear hatch lip spoiler
  const lip = new THREE.BoxGeometry(spec.width * 0.72, 0.036, 0.11);
  lip.rotateX(-0.26);
  lip.translate(0, 0.025, 0.08);
  return lip;
}

/** Builds visible rear differential housing + twin halfshaft axles peeking beneath diffuser */
export function buildRearDiffAndArms(trackWidth: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const diff = new THREE.SphereGeometry(0.115, 12, 10);
  diff.scale(1.15, 0.92, 1.3);
  parts.push(diff);
  const axle = new THREE.CylinderGeometry(0.022, 0.022, trackWidth * 0.72, 10);
  axle.rotateZ(Math.PI / 2);
  parts.push(axle);
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

/** Builds thin horizontal heater defroster filaments across the rear window glass */
export function buildRearWindowDefroster(width: number, height: number, lines = 7): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < lines; i++) {
    const t = (i / (lines - 1)) - 0.5;
    const bar = new THREE.BoxGeometry(width, 0.004, 0.003);
    bar.translate(0, t * height, 0);
    parts.push(bar);
  }
  const merged = safeMerge(parts);
  for (const g of parts) g.dispose();
  return merged;
}

