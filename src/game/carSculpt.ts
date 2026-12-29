import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarId, CarSpec } from './types';
import { caps, clamp, ell, mix, rbox, sculpt, smax, smin, type SdfFn } from './sculpt';

/**
 * AAA SDF-sculpted JDM coupe bodywork generator (inspired by make-it-realistic `car.js`).
 * Coordinate convention matches TOUGE game engine:
 *   - Front nose faces -Z, rear tail faces +Z
 *   - Right-hand side (RHD driver) is +X
 *   - Ground plane y = 0, wheels sit flush at y = wheelRadius
 *
 * Unlike stuck-on parametric lofts, every wheel arch, window opening, headlamp pocket,
 * taillight bay, intercooler mouth, brake cooling duct, rear diffuser tunnel, and license
 * plate alcove is truly carved into a continuous watertight sculpted shell with an inner
 * dark chassis tub and Newton-projected panel shutline seams.
 */

type CurvePt = readonly [number, number];

function makeSpline(P: readonly CurvePt[]): (z: number) => number {
  return (z: number) => {
    let i = 0;
    while (i < P.length - 2 && z > P[i + 1][0]) i++;
    const a = P[Math.max(0, i - 1)];
    const b = P[i];
    const c = P[i + 1];
    const d = P[Math.min(P.length - 1, i + 2)];
    const span = c[0] - b[0];
    const t = span > 1e-5 ? clamp((z - b[0]) / span) : 0;
    const da = c[0] - a[0];
    const db = d[0] - b[0];
    const m0 = da > 1e-5 ? ((c[1] - a[1]) / da) * span : 0;
    const m1 = db > 1e-5 ? ((d[1] - b[1]) / db) * span : 0;
    const u = t * t;
    const v = u * t;
    return (2 * v - 3 * u + 1) * b[1] + (v - 2 * u + t) * m0 + (3 * u - 2 * v) * c[1] + (v - u) * m1;
  };
}

interface JdmCarDesign {
  deckPts: readonly CurvePt[];
  widePts: readonly CurvePt[];
  roofPts: readonly CurvePt[];
  wheelRadius: number;
  halfL: number;
  axleF: number;
  axleR: number;
  archCutR: number;
  archFlareOut: number;
  archLipX: number;
  cabinWBase: number;
  cabinWTop: number;
  cabinZFront: number;
  cabinZRear: number;
  cabinRoundPow: number;
  bPillarZ: number;
  winSillBase: number;
  creaseY: number;
  creaseAmp: number;
  tumbleLower: number;
  noseSlant: number;
  lampFY: number;
  lampFX: number;
  lampFH: number;
  lampFW: number;
  lampRY: number;
  lampRW: number;
  lampRH: number;
  grilleW: number;
  grilleH: number;
  grilleY: number;
  hoodZFront: number;
  hoodZRear: number;
  deckZFront: number;
  deckZRear: number;
}

const DESIGNS: Record<CarId, JdmCarDesign> = {
  // Apex FD-3S: low shark-nose rotary wedge coupe, lush Coke-bottle waist, sweeping fastback roof
  rx7: {
    deckPts: [
      [-2.18, 0.50], [-1.92, 0.62], [-1.36, 0.77], [-0.58, 0.85], [0.35, 0.87], [1.26, 0.90], [1.88, 0.84], [2.18, 0.68],
    ],
    widePts: [
      [-2.18, 0.65], [-1.88, 0.84], [-1.26, 0.94], [-0.30, 0.86], [0.42, 0.87], [1.26, 0.96], [1.90, 0.86], [2.18, 0.72],
    ],
    roofPts: [
      [-1.12, 0.80], [-0.70, 1.02], [-0.22, 1.20], [0.22, 1.23], [0.76, 1.15], [1.32, 0.96], [1.74, 0.86],
    ],
    wheelRadius: 0.34,
    halfL: 2.18,
    axleF: -1.26,
    axleR: 1.26,
    archCutR: 0.395,
    archFlareOut: 0.032,
    archLipX: 0.97,
    cabinWBase: 0.79,
    cabinWTop: 0.565,
    cabinZFront: -1.14,
    cabinZRear: 1.78,
    cabinRoundPow: 3.0,
    bPillarZ: 0.34,
    winSillBase: 0.85,
    creaseY: 0.64,
    creaseAmp: 0.018,
    tumbleLower: 0.11,
    noseSlant: 1.45,
    lampFY: 0.56,
    lampFX: 0.57,
    lampFH: 0.044,
    lampFW: 0.19,
    lampRY: 0.66,
    lampRW: 0.74,
    lampRH: 0.072,
    grilleW: 0.52,
    grilleH: 0.092,
    grilleY: 0.30,
    hoodZFront: -2.02,
    hoodZRear: -0.74,
    deckZFront: 1.56,
    deckZRear: 2.12,
  },
  // Kuro BNR-34: muscular widebody GT coupe, tall chiseled fenders, commanding boxy deck
  r34: {
    deckPts: [
      [-2.30, 0.60], [-2.00, 0.73], [-1.35, 0.85], [-0.52, 0.91], [0.40, 0.92], [1.33, 0.96], [2.04, 0.92], [2.30, 0.78],
    ],
    widePts: [
      [-2.30, 0.74], [-1.96, 0.90], [-1.33, 0.98], [-0.30, 0.92], [0.45, 0.93], [1.33, 0.99], [1.98, 0.91], [2.30, 0.80],
    ],
    roofPts: [
      [-1.16, 0.87], [-0.74, 1.10], [-0.24, 1.28], [0.28, 1.31], [0.80, 1.25], [1.26, 1.06], [1.62, 0.94],
    ],
    wheelRadius: 0.355,
    halfL: 2.30,
    axleF: -1.33,
    axleR: 1.33,
    archCutR: 0.41,
    archFlareOut: 0.032,
    archLipX: 0.99,
    cabinWBase: 0.83,
    cabinWTop: 0.625,
    cabinZFront: -1.18,
    cabinZRear: 1.66,
    cabinRoundPow: 3.6,
    bPillarZ: 0.32,
    winSillBase: 0.90,
    creaseY: 0.71,
    creaseAmp: 0.024,
    tumbleLower: 0.085,
    noseSlant: 0.95,
    lampFY: 0.66,
    lampFX: 0.59,
    lampFH: 0.048,
    lampFW: 0.21,
    lampRY: 0.73,
    lampRW: 0.76,
    lampRH: 0.088,
    grilleW: 0.56,
    grilleH: 0.105,
    grilleY: 0.32,
    hoodZFront: -2.14,
    hoodZRear: -0.78,
    deckZFront: 1.50,
    deckZRear: 2.24,
  },
  // Hachiroku AE86: crisp lightweight 80s wedge hatchback coupe
  ae86: {
    deckPts: [
      [-2.09, 0.54], [-1.82, 0.66], [-1.21, 0.78], [-0.45, 0.83], [0.40, 0.85], [1.21, 0.88], [1.85, 0.82], [2.09, 0.70],
    ],
    widePts: [
      [-2.09, 0.70], [-1.80, 0.84], [-1.21, 0.91], [-0.28, 0.87], [0.42, 0.88], [1.21, 0.92], [1.82, 0.85], [2.09, 0.74],
    ],
    roofPts: [
      [-1.08, 0.80], [-0.66, 1.04], [-0.20, 1.24], [0.34, 1.28], [0.92, 1.20], [1.46, 0.99], [1.82, 0.84],
    ],
    wheelRadius: 0.315,
    halfL: 2.09,
    axleF: -1.21,
    axleR: 1.21,
    archCutR: 0.37,
    archFlareOut: 0.028,
    archLipX: 0.91,
    cabinWBase: 0.78,
    cabinWTop: 0.595,
    cabinZFront: -1.10,
    cabinZRear: 1.84,
    cabinRoundPow: 4.0,
    bPillarZ: 0.30,
    winSillBase: 0.83,
    creaseY: 0.66,
    creaseAmp: 0.022,
    tumbleLower: 0.075,
    noseSlant: 0.8,
    lampFY: 0.60,
    lampFX: 0.56,
    lampFH: 0.044,
    lampFW: 0.17,
    lampRY: 0.71,
    lampRW: 0.72,
    lampRH: 0.078,
    grilleW: 0.48,
    grilleH: 0.088,
    grilleY: 0.30,
    hoodZFront: -1.96,
    hoodZRear: -0.68,
    deckZFront: 1.62,
    deckZRear: 2.04,
  },
};

export interface SculptedCarRigGeos {
  bodyGeo: THREE.BufferGeometry;
  glassGeo: THREE.BufferGeometry;
  innerTubGeo: THREE.BufferGeometry;
  seamGeo: THREE.BufferGeometry;
  mirrorLGeo: THREE.BufferGeometry;
  mirrorRGeo: THREE.BufferGeometry;
  bodySurfaceY: (x: number, z: number) => number;
  projectToSurface: (x: number, y: number, z: number) => THREE.Vector3;
}

const _cache = new Map<string, SculptedCarRigGeos>();

function createDesignSdfs(carId: CarId) {
  const d = DESIGNS[carId];
  const DECK = makeSpline(d.deckPts);
  const WIDE = makeSpline(d.widePts);
  const ROOF = makeSpline(d.roofPts);
  const AXLES = [d.axleF, d.axleR] as const;

  // Slightly domed hood & trunk crown height query
  const bodySurfaceY = (x: number, z: number): number => {
    const cz = clamp(z, -d.halfL, d.halfL);
    const dome = cz < -0.5 ? Math.max(0, 1 - x * x * 3.8) * 0.022 * clamp((-cz - 0.5) / 0.8) : 0;
    return DECK(cz) - x * x * 0.075 + dome;
  };

  // Cabin upper greenhouse SDF (front at -Z, tail at +Z)
  const cabin = (x: number, y: number, z: number, s = 0): number => {
    const top = ROOF(clamp(z, d.cabinZFront, d.cabinZRear)) - s;
    const t = clamp((y - d.winSillBase) / 0.44);
    const w = mix(d.cabinWBase, d.cabinWTop, t) - s;
    const zCurve = Math.pow(Math.abs(z - 0.28) * 0.41, d.cabinRoundPow);
    return (
      smax(
        smax(Math.abs(x) - w + zCurve, y - top + x * x * 0.095, 0.12),
        Math.max(-z + d.cabinZFront - 0.02, z - d.cabinZRear - 0.02),
        0.055
      ) * 0.86
    );
  };

  // Lower sculpted body shell with tumblehome, tucked rocker sill, sharp side crease & integrated widebody fenders
  const lower: SdfFn = (x, y, z) => {
    const c = clamp(z, -d.halfL, d.halfL);
    const a = Math.abs(x);
    const deck = DECK(c) - x * x * 0.075 + (c < -0.5 ? Math.max(0, 1 - x * x * 3.8) * 0.022 : 0);
    const w = WIDE(c);
    const side =
      a -
      w +
      d.tumbleLower * Math.pow(clamp((y - 0.56) / 0.45), 2) +
      0.11 * Math.pow(clamp((0.44 - y) / 0.34), 2) -
      d.creaseAmp * Math.exp(-Math.pow((y - d.creaseY) / 0.036, 2));

    let s = smax(side, y - deck, 0.052);
    s = smax(s, 0.165 - y, 0.03);
    s = smax(
      s,
      Math.abs(z) -
        d.halfL +
        0.19 * Math.pow(a / 0.9, 4) +
        0.13 * Math.pow(clamp((y - 0.48) / 0.42), 2) * (z < 0 ? d.noseSlant : 0.32) +
        0.095 * clamp((0.36 - y) / 0.2),
      0.055
    );

    // Molded widebody fender lips seamlessly blended into flanks
    for (const A of AXLES) {
      const archRing = smax(
        Math.abs(Math.hypot(y - d.wheelRadius, z - A) - (d.archCutR + 0.025)) - d.archFlareOut,
        Math.max(a - d.archLipX, 0.72 - a, 0.24 - y),
        0.025
      );
      s = smin(s, archRing, 0.068);
    }
    return s;
  };

  // True wheel-arch cutouts
  const arches: SdfFn = (x, y, z) => {
    let best = 1e9;
    for (const A of AXLES) {
      const v = Math.max(Math.hypot(y - d.wheelRadius, z - A) - d.archCutR, 0.58 - Math.abs(x));
      if (v < best) best = v;
    }
    return best;
  };

  // Recessed side windows (split by B-pillar), curved windshield (-Z) & rear hatch glass (+Z)
  const windows: SdfFn = (x, y, z) => {
    const a = Math.abs(x);
    const roofHere = ROOF(clamp(z, d.cabinZFront, d.cabinZRear));
    const s = Math.max(
      d.winSillBase + 0.03 + 0.03 * clamp(z * 0.6) - y,
      y - roofHere + 0.078,
      -z - 0.72 + (y - 0.88) * 1.24,
      z - 1.26 + (y - 0.88) * 1.22
    );
    const post = Math.abs(z - d.bPillarZ) - 0.036;
    const side = Math.max(s, -post, 0.42 - a);

    // Windshield (-Z)
    const front = Math.max(a - (d.cabinWBase - 0.09) + (y - 0.88) * 0.36, y - (ROOF(-0.34) - 0.075), d.winSillBase + 0.05 - y, z + 0.28);
    // Rear window / fastback hatch glass (+Z)
    const rear = Math.max(a - (d.cabinWBase - 0.14) + (y - 0.88) * 0.38, y - (ROOF(0.84) - 0.075), d.winSillBase + 0.08 - y, 0.78 - z);
    return Math.min(side, front, rear);
  };

  // True carved exterior pockets (front at -Z, rear at +Z)
  const lampF: SdfFn = (x, y, z) =>
    rbox(Math.abs(x) - d.lampFX, y - d.lampFY - (Math.abs(x) - d.lampFX) * 0.08, z + (d.halfL - 0.16), d.lampFW, d.lampFH, 0.28, 0.028);
  const lampR: SdfFn = (x, y, z) =>
    rbox(x, y - d.lampRY, z - (d.halfL - 0.05), d.lampRW, d.lampRH, 0.18, 0.022);
  const grille: SdfFn = (x, y, z) =>
    rbox(x, y - d.grilleY, z + d.halfL, d.grilleW, d.grilleH, 0.24, 0.048);
  const sideVent: SdfFn = (x, y, z) =>
    rbox(Math.abs(x) - (d.widePts[1][1] * 0.84), y - 0.32, z + (d.halfL - 0.15), 0.095, 0.095, 0.24, 0.036);
  const diffuserCut: SdfFn = (x, y, z) =>
    rbox(x, y - 0.25, z - d.halfL, 0.64, 0.105, 0.2, 0.04);
  const plateCut: SdfFn = (x, y, z) =>
    rbox(x, y - 0.48, z - (d.halfL + 0.04), 0.24, 0.082, 0.12, 0.014);

  const solid: SdfFn = (x, y, z) => smin(lower(x, y, z), cabin(x, y, z, 0), 0.045);
  const cut = (a: number, b: number, k = 0.009) => smax(a, -b, k);

  const paint: SdfFn = (x, y, z) => {
    let s = solid(x, y, z);
    s = cut(s, arches(x, y, z), 0.012);
    s = cut(s, Math.max(windows(x, y, z), -(solid(x, y, z) + 0.032)), 0.006);
    s = cut(s, Math.max(lampF(x, y, z), -(s + 0.068)), 0.009);
    s = cut(s, Math.max(lampR(x, y, z), -(s + 0.055)), 0.008);
    s = cut(s, Math.max(grille(x, y, z), -(s + 0.11)), 0.012);
    s = cut(s, Math.max(sideVent(x, y, z), -(s + 0.075)), 0.009);
    s = cut(s, Math.max(diffuserCut(x, y, z), -(s + 0.085)), 0.012);
    s = cut(s, Math.max(plateCut(x, y, z), -(s + 0.045)), 0.006);
    return s;
  };

  // Recessed tinted glass sits cleanly inside carved window pockets
  const glass: SdfFn = (x, y, z) => smax(cabin(x, y, z, 0.015), d.winSillBase - 0.06 - y, 0.01);

  // Dark inner chassis core hides interior voids behind every grille, duct, lamp & wheel arch
  const innerTub: SdfFn = (x, y, z) =>
    Math.max(solid(x, y, z) + 0.048, y - (d.winSillBase - 0.04));

  // Project arbitrary point onto the outer zero-isosurface via 8 Newton steps
  const projectToSurface = (px: number, py: number, pz: number): THREE.Vector3 => {
    let x = px;
    let y = py;
    let z = pz;
    const e = 0.004;
    for (let n = 0; n < 8; n++) {
      const dist = solid(x, y, z);
      const gx = solid(x + e, y, z) - solid(x - e, y, z);
      const gy = solid(x, y + e, z) - solid(x, y - e, z);
      const gz = solid(x, y, z + e) - solid(x, y, z - e);
      const l = Math.hypot(gx, gy, gz) || 1;
      x -= (gx / l) * dist;
      y -= (gy / l) * dist;
      z -= (gz / l) * dist;
    }
    return new THREE.Vector3(x, y, z);
  };

  return { d, solid, paint, glass, innerTub, bodySurfaceY, projectToSurface };
}

/** Assigns continuous top-down planar UVs matching TOUGE's custom livery & carbon weave maps */
function assignCarPlanarUVs(geo: THREE.BufferGeometry, spec: CarSpec): void {
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  const halfL = spec.length * 0.5;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uvs[i * 2] = 0.5 + (x / spec.width) * 0.86;
    uvs[i * 2 + 1] = (z + halfL) / spec.length;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

/** Builds Newton-projected dark panel shutline seam tubes hugging the exact SDF bodywork */
function buildProjectedSeams(
  d: JdmCarDesign,
  project: (x: number, y: number, z: number) => THREE.Vector3
): THREE.BufferGeometry {
  const tubes: THREE.BufferGeometry[] = [];
  const r = 0.0042;

  const addSeam = (pts: readonly (readonly [number, number, number])[], radius = r) => {
    const sampled: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      for (let k = 0; k < 8; k++) {
        const t = k / 8;
        sampled.push(project(mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)));
      }
    }
    const last = pts[pts.length - 1];
    sampled.push(project(last[0], last[1], last[2]));
    const curve = new THREE.CatmullRomCurve3(sampled);
    const tube = new THREE.TubeGeometry(curve, sampled.length * 2, radius, 5, false);
    tubes.push(tube.toNonIndexed());
    tube.dispose();
  };

  for (const s of [-1, 1] as const) {
    // Door shutlines (front fender split -> sill -> rear quarter split)
    addSeam([
      [s * 1.04, d.winSillBase + 0.02, -0.68],
      [s * 1.06, 0.58, -0.64],
      [s * 1.04, 0.28, -0.60],
      [s * 1.00, 0.23, -0.48],
      [s * 1.00, 0.23, 0.38],
      [s * 1.04, 0.29, 0.48],
      [s * 1.06, 0.59, 0.54],
      [s * 1.04, d.winSillBase + 0.03, 0.52],
    ]);
    // Hood shutlines flanking power dome
    addSeam([
      [s * 0.68, d.winSillBase + 0.05, d.hoodZRear],
      [s * 0.66, d.deckPts[2][1] + 0.04, -1.28],
      [s * 0.56, d.deckPts[1][1] + 0.04, -1.80],
      [s * 0.44, d.deckPts[0][1] + 0.06, d.hoodZFront],
    ]);
    // Rear trunk / hatch shutlines
    addSeam([
      [s * 0.58, d.deckPts[5][1] + 0.08, d.deckZFront],
      [s * 0.60, d.deckPts[6][1] + 0.05, (d.deckZFront + d.deckZRear) * 0.5],
      [s * 0.60, d.deckPts[7][1] + 0.06, d.deckZRear],
    ]);
  }
  // Front hood nose gap line
  addSeam([
    [-0.44, d.deckPts[0][1] + 0.06, d.hoodZFront],
    [0, d.deckPts[0][1] + 0.07, d.hoodZFront - 0.06],
    [0.44, d.deckPts[0][1] + 0.06, d.hoodZFront],
  ]);

  // Rear fuel filler cap circular seam (left rear quarter)
  const fcPts: [number, number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    fcPts.push([-1.04, 0.72 + Math.sin(a) * 0.055, 1.05 + Math.cos(a) * 0.055]);
  }
  addSeam(fcPts, 0.0034);

  const merged = mergeGeometries(tubes, false);
  for (const t of tubes) t.dispose();
  if (!merged) {
    throw new Error('Failed to merge SDF car panel seams');
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Generates (and caches) the complete SDF-sculpted body shell, recessed glass, dark inner core,
 * surface-projected panel shutlines, and seamless sculpted aero mirrors for any JDM car.
 */
export function getSculptedCarGeos(carId: CarId, spec: CarSpec, highDetail: boolean): SculptedCarRigGeos {
  const key = `${carId}_${highDetail ? 'hd' : 'sd'}`;
  const existing = _cache.get(key);
  if (existing) return existing;

  const { d, paint, glass, innerTub, bodySurfaceY, projectToSurface } = createDesignSdfs(carId);
  const hl = d.halfL + 0.14;
  const lo: [number, number, number] = [-1.08, 0.10, -hl];
  const hi: [number, number, number] = [1.08, d.roofPts[3][1] + 0.12, hl];

  const bodyCell = highDetail ? 0.028 : 0.042;
  const glassCell = highDetail ? 0.032 : 0.046;
  const innerCell = highDetail ? 0.044 : 0.058;

  const bodyGeo = sculpt(paint, lo, hi, bodyCell);
  assignCarPlanarUVs(bodyGeo, spec);
  bodyGeo.userData.cached = true;

  const glassGeo = sculpt(
    glass,
    [-0.94, d.winSillBase - 0.08, d.cabinZFront - 0.08],
    [0.94, d.roofPts[3][1] + 0.08, d.cabinZRear + 0.08],
    glassCell
  );
  glassGeo.userData.cached = true;

  const innerTubGeo = sculpt(innerTub, lo, hi, innerCell);
  innerTubGeo.userData.cached = true;

  const seamGeo = buildProjectedSeams(d, projectToSurface);
  seamGeo.userData.cached = true;

  // Seamless teardrop aero side mirrors with blended twin-strut stalk (front at -Z)
  // Translated to true car-body Y so lacquer road-film shader only affects lower rocker sills
  const mirrorBaseY = carId === 'rx7' ? 0.84 : carId === 'r34' ? 0.90 : 0.86;
  const buildMirror = (side: -1 | 1): THREE.BufferGeometry => {
    const mirrorSdf: SdfFn = (x, y, z) =>
      smin(
        ell(x - side * 0.105, y - 0.035, z, 0.095, 0.048, 0.068),
        caps(x, y, z, [0, -0.02, 0.01], [side * 0.082, 0.022, 0.005], 0.017, 0.019),
        0.02
      );
    const loX = side > 0 ? -0.04 : -0.22;
    const hiX = side > 0 ? 0.22 : 0.04;
    const mGeo = sculpt(mirrorSdf, [loX, -0.06, -0.10], [hiX, 0.11, 0.10], 0.014);
    mGeo.translate(0, mirrorBaseY, 0);
    mGeo.userData.cached = true;
    return mGeo;
  };
  const mirrorLGeo = buildMirror(-1);
  const mirrorRGeo = buildMirror(1);

  const pack: SculptedCarRigGeos = {
    bodyGeo,
    glassGeo,
    innerTubGeo,
    seamGeo,
    mirrorLGeo,
    mirrorRGeo,
    bodySurfaceY,
    projectToSurface,
  };
  _cache.set(key, pack);
  return pack;
}

/**
 * Builds a high-detail LatheGeometry performance tire with 4 real circumferential rain
 * tread channels, bulging sidewalls, and rim-protector bead lip (from make-it-realistic `car.js`).
 */
export function buildGroovedTireGeometry(radius: number, width = 0.285): THREE.LatheGeometry {
  const hw = width * 0.5;
  const rInner = radius * 0.69;
  const rBead = radius * 0.728;
  const rSidewall = radius * 0.855;
  const rShoulder = radius * 0.968;
  const rGroove = radius * 0.972;

  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rInner, -hw * 0.86),
    new THREE.Vector2(rBead, -hw * 0.96),
    new THREE.Vector2(rSidewall, -hw * 1.045),
    new THREE.Vector2(rShoulder, -hw * 0.92),
    new THREE.Vector2(radius, -hw * 0.72),
    // Outer tread groove
    new THREE.Vector2(radius, -hw * 0.44),
    new THREE.Vector2(rGroove, -hw * 0.40),
    new THREE.Vector2(rGroove, -hw * 0.30),
    new THREE.Vector2(radius, -hw * 0.26),
    // Inner-left tread groove
    new THREE.Vector2(radius, -hw * 0.10),
    new THREE.Vector2(rGroove, -hw * 0.06),
    new THREE.Vector2(rGroove, hw * 0.06),
    new THREE.Vector2(radius, hw * 0.10),
    // Outer-right tread groove
    new THREE.Vector2(radius, hw * 0.26),
    new THREE.Vector2(rGroove, hw * 0.30),
    new THREE.Vector2(rGroove, hw * 0.40),
    new THREE.Vector2(radius, hw * 0.44),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(rShoulder, hw * 0.92),
    new THREE.Vector2(rSidewall, hw * 1.045),
    new THREE.Vector2(rBead, hw * 0.96),
    new THREE.Vector2(rInner, hw * 0.86),
  ];

  const geo = new THREE.LatheGeometry(pts, 56);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds subtle lower-body road film/dust darkening (0..0.32m) and micro rain beading
 * onto automotive clearcoat MeshPhysicalMaterial (#35, #38, #49 from make-it-realistic).
 */
export function attachCarLacquerShader(mat: THREE.MeshPhysicalMaterial): void {
  mat.userData.uCarWetness = { value: 0.35 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCarWetness = mat.userData.uCarWetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCarOp;\nvarying vec3 vCarOn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarOp = position;\nvCarOn = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCarWetness;
        varying vec3 vCarOp;
        varying vec3 vCarOn;
        float carH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float carN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(carH(i), carH(i + vec2(1.0, 0.0)), f.x), mix(carH(i + vec2(0.0, 1.0)), carH(i + 1.0), f.x), f.y); }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Subtle road film & dust rising along lower rocker sills (0..0.34m)
        float filmMask = smoothstep(0.38, 0.14, vCarOp.y + (carN(vCarOp.xz * 3.8) - 0.5) * 0.12) * (1.0 - smoothstep(0.45, 0.85, vCarOn.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.105, 0.095), filmMask * (0.28 + uCarWetness * 0.16));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float filmR = smoothstep(0.36, 0.15, vCarOp.y) * (1.0 - smoothstep(0.4, 0.85, vCarOn.y));
        // Rain beads tighten specular on upper-facing paint panels while road film dulls lower sills
        float upFace = smoothstep(0.25, 0.82, vCarOn.y);
        vec2 dp = vCarOp.xz / 0.042;
        vec2 dc = floor(dp);
        vec2 df = fract(dp) - 0.5;
        float dOn = step(carH(dc + 7.1), 0.36 * uCarWetness) * smoothstep(0.28, 0.05, length(df)) * upFace;
        roughnessFactor = clamp(roughnessFactor + filmR * 0.22 - dOn * 0.18, 0.04, 1.0);`
      );
  };
  mat.customProgramCacheKey = () => 'touge_car_lacquer_v1';
}
