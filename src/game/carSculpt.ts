import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarId, CarSpec } from './types';
import { caps, clamp, ell, mix, rbox, sculpt, smax, smin, type SdfFn } from './sculpt';

/**
 * AAA SDF-sculpted JDM automotive bodywork generator.
 * Coordinate convention matches TOUGE game engine:
 *   - Front nose faces -Z, rear tail faces +Z
 *   - Right-hand side (RHD driver) is +X
 *   - Ground plane y = 0, wheels sit flush at y = wheelRadius
 *
 * Each vehicle (Apex FD-3S, Kuro BNR-34, Hachiroku GT) uses distinct automotive
 * proportions, fender/hood sculpting, greenhouse curvature, A/B/C pillar angles,
 * window cutouts, carved lamp/grille/duct/diffuser/plate pockets, inner wheel-well
 * liners, surface-projected rubber window trim, and panel shutline seams.
 *
 * `CarAnchorLayout` exports exact pocket coordinates derived from the same design
 * constants so every lamp, lens, reflector, intercooler, intake, plate, mirror,
 * door handle, wiper, hood, vent, and wing aligns flush to the millimeter.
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
  archLipXFront: number;
  archLipXRear: number;
  archBlend: number;
  cabinWBase: number;
  cabinWTop: number;
  cabinZFront: number;
  cabinZRear: number;
  cabinZCenter: number;
  cabinZScale: number;
  cabinRoundPow: number;
  bPillarZ: number;
  bPillarHalfW: number;
  winSillBase: number;
  winFrontOffset: number;
  winFrontSlope: number;
  winRearOffset: number;
  winRearSlope: number;
  winRoofDrop: number;
  wsZCutoff: number;
  rwZCutoff: number;
  roofCrownDrop: number;
  doubleBubble: number;
  creaseY: number;
  creaseAmp: number;
  doorCoveAmp: number;
  tumbleLower: number;
  noseSlant: number;
  tailSlant: number;
  noseWrapPow: number;
  // Front/Rear pocket & anchor layout
  lampFY: number;
  lampFX: number;
  lampFH: number;
  lampFW: number;
  lampFZBack: number;
  lampRY: number;
  lampRW: number;
  lampRH: number;
  lampRZBack: number;
  grilleW: number;
  grilleH: number;
  grilleY: number;
  hasUpperGrille: boolean;
  upperGrilleY: number;
  upperGrilleW: number;
  upperGrilleH: number;
  sideVentX: number;
  sideVentY: number;
  sideVentW: number;
  sideVentH: number;
  diffuserW: number;
  diffuserH: number;
  diffuserY: number;
  plateY: number;
  hoodZFront: number;
  hoodZRear: number;
  hoodHalfWFront: number;
  hoodHalfWRear: number;
  deckZFront: number;
  deckZRear: number;
  deckHalfW: number;
  mirrorY: number;
  mirrorZ: number;
  handleY: number;
  handleZ: number;
}

const DESIGNS: Record<CarId, JdmCarDesign> = {
  // Apex FD-3S: sweeping low rotary teardrop wedge, raised rounded front fender crests, Coke-bottle waist, double-bubble roof
  rx7: {
    deckPts: [
      [-2.175, 0.45], [-1.92, 0.59], [-1.36, 0.76], [-0.60, 0.84], [0.34, 0.86], [1.26, 0.90], [1.86, 0.83], [2.175, 0.66],
    ],
    widePts: [
      [-2.175, 0.66], [-1.88, 0.86], [-1.26, 0.97], [-0.30, 0.86], [0.42, 0.87], [1.26, 0.99], [1.90, 0.87], [2.175, 0.72],
    ],
    roofPts: [
      [-1.14, 0.78], [-0.70, 1.00], [-0.20, 1.19], [0.22, 1.22], [0.74, 1.14], [1.34, 0.96], [1.74, 0.85],
    ],
    wheelRadius: 0.34,
    halfL: 2.175,
    axleF: -1.26,
    axleR: 1.26,
    archCutR: 0.392,
    archFlareOut: 0.032,
    archLipXFront: 1.015,
    archLipXRear: 1.035,
    archBlend: 0.028,
    cabinWBase: 0.785,
    cabinWTop: 0.545,
    cabinZFront: -1.16,
    cabinZRear: 1.78,
    cabinZCenter: 0.24,
    cabinZScale: 0.40,
    cabinRoundPow: 2.6,
    bPillarZ: 0.30,
    bPillarHalfW: 0.028,
    winSillBase: 0.84,
    winFrontOffset: 0.68,
    winFrontSlope: 1.32,
    winRearOffset: 1.32,
    winRearSlope: 1.24,
    winRoofDrop: 0.072,
    wsZCutoff: -0.26,
    rwZCutoff: 0.74,
    roofCrownDrop: 0.09,
    doubleBubble: 0.016,
    creaseY: 0.64,
    creaseAmp: 0.016,
    doorCoveAmp: 0.032,
    tumbleLower: 0.13,
    noseSlant: 1.65,
    tailSlant: 0.48,
    noseWrapPow: 3.4,
    lampFY: 0.53,
    lampFX: 0.57,
    lampFH: 0.044,
    lampFW: 0.195,
    lampFZBack: 0.18,
    lampRY: 0.65,
    lampRW: 0.72,
    lampRH: 0.072,
    lampRZBack: 0.055,
    grilleW: 0.49,
    grilleH: 0.095,
    grilleY: 0.29,
    hasUpperGrille: false,
    upperGrilleY: 0.50,
    upperGrilleW: 0.32,
    upperGrilleH: 0.032,
    sideVentX: 0.71,
    sideVentY: 0.30,
    sideVentW: 0.098,
    sideVentH: 0.078,
    diffuserW: 0.64,
    diffuserH: 0.105,
    diffuserY: 0.245,
    plateY: 0.45,
    hoodZFront: -2.02,
    hoodZRear: -0.78,
    hoodHalfWFront: 0.42,
    hoodHalfWRear: 0.65,
    deckZFront: 1.62,
    deckZRear: 2.11,
    deckHalfW: 0.58,
    mirrorY: 0.83,
    mirrorZ: -0.56,
    handleY: 0.70,
    handleZ: 0.22,
  },
  // Kuro BNR-34: muscular chiseled widebody GT coupe, twin-tier grille, crisp beltline, boxy notchback deck
  r34: {
    deckPts: [
      [-2.30, 0.59], [-2.02, 0.73], [-1.35, 0.86], [-0.52, 0.91], [0.42, 0.93], [1.33, 0.96], [2.08, 0.94], [2.30, 0.80],
    ],
    widePts: [
      [-2.30, 0.76], [-1.96, 0.93], [-1.33, 1.01], [-0.30, 0.94], [0.45, 0.95], [1.33, 1.03], [1.98, 0.93], [2.30, 0.82],
    ],
    roofPts: [
      [-1.12, 0.88], [-0.70, 1.12], [-0.20, 1.29], [0.32, 1.31], [0.80, 1.27], [1.20, 1.08], [1.46, 0.95],
    ],
    wheelRadius: 0.355,
    halfL: 2.30,
    axleF: -1.33,
    axleR: 1.33,
    archCutR: 0.408,
    archFlareOut: 0.036,
    archLipXFront: 1.035,
    archLipXRear: 1.055,
    archBlend: 0.022,
    cabinWBase: 0.835,
    cabinWTop: 0.64,
    cabinZFront: -1.14,
    cabinZRear: 1.50,
    cabinZCenter: 0.22,
    cabinZScale: 0.43,
    cabinRoundPow: 4.8,
    bPillarZ: 0.34,
    bPillarHalfW: 0.036,
    winSillBase: 0.91,
    winFrontOffset: 0.70,
    winFrontSlope: 1.10,
    winRearOffset: 1.06,
    winRearSlope: 1.08,
    winRoofDrop: 0.068,
    wsZCutoff: -0.22,
    rwZCutoff: 0.78,
    roofCrownDrop: 0.055,
    doubleBubble: 0,
    creaseY: 0.72,
    creaseAmp: 0.026,
    doorCoveAmp: 0.016,
    tumbleLower: 0.075,
    noseSlant: 0.82,
    tailSlant: 0.16,
    noseWrapPow: 4.4,
    lampFY: 0.65,
    lampFX: 0.59,
    lampFH: 0.048,
    lampFW: 0.21,
    lampFZBack: 0.14,
    lampRY: 0.73,
    lampRW: 0.75,
    lampRH: 0.088,
    lampRZBack: 0.048,
    grilleW: 0.54,
    grilleH: 0.11,
    grilleY: 0.31,
    hasUpperGrille: true,
    upperGrilleY: 0.62,
    upperGrilleW: 0.33,
    upperGrilleH: 0.038,
    sideVentX: 0.74,
    sideVentY: 0.31,
    sideVentW: 0.115,
    sideVentH: 0.086,
    diffuserW: 0.68,
    diffuserH: 0.108,
    diffuserY: 0.245,
    plateY: 0.48,
    hoodZFront: -2.18,
    hoodZRear: -0.78,
    hoodHalfWFront: 0.52,
    hoodHalfWRear: 0.68,
    deckZFront: 1.48,
    deckZRear: 2.24,
    deckHalfW: 0.60,
    mirrorY: 0.90,
    mirrorZ: -0.58,
    handleY: 0.77,
    handleZ: 0.28,
  },
  // Hachiroku AE86: crisp 1980s lightweight wedge 3-door liftback hatchback
  ae86: {
    deckPts: [
      [-2.09, 0.52], [-1.82, 0.65], [-1.21, 0.78], [-0.45, 0.83], [0.40, 0.84], [1.21, 0.87], [1.88, 0.81], [2.09, 0.69],
    ],
    widePts: [
      [-2.09, 0.72], [-1.80, 0.86], [-1.21, 0.93], [-0.28, 0.89], [0.42, 0.90], [1.21, 0.94], [1.82, 0.86], [2.09, 0.75],
    ],
    roofPts: [
      [-1.08, 0.80], [-0.66, 1.05], [-0.20, 1.25], [0.38, 1.28], [1.02, 1.22], [1.54, 1.00], [1.90, 0.84],
    ],
    wheelRadius: 0.315,
    halfL: 2.09,
    axleF: -1.21,
    axleR: 1.21,
    archCutR: 0.368,
    archFlareOut: 0.026,
    archLipXFront: 0.955,
    archLipXRear: 0.975,
    archBlend: 0.02,
    cabinWBase: 0.79,
    cabinWTop: 0.62,
    cabinZFront: -1.08,
    cabinZRear: 1.92,
    cabinZCenter: 0.34,
    cabinZScale: 0.39,
    cabinRoundPow: 5.4,
    bPillarZ: 0.28,
    bPillarHalfW: 0.030,
    winSillBase: 0.83,
    winFrontOffset: 0.66,
    winFrontSlope: 1.12,
    winRearOffset: 1.48,
    winRearSlope: 1.06,
    winRoofDrop: 0.062,
    wsZCutoff: -0.24,
    rwZCutoff: 0.94,
    roofCrownDrop: 0.04,
    doubleBubble: 0,
    creaseY: 0.60,
    creaseAmp: 0.024,
    doorCoveAmp: 0.008,
    tumbleLower: 0.062,
    noseSlant: 0.68,
    tailSlant: 0.14,
    noseWrapPow: 4.8,
    lampFY: 0.59,
    lampFX: 0.55,
    lampFH: 0.044,
    lampFW: 0.175,
    lampFZBack: 0.12,
    lampRY: 0.70,
    lampRW: 0.71,
    lampRH: 0.076,
    lampRZBack: 0.048,
    grilleW: 0.45,
    grilleH: 0.088,
    grilleY: 0.29,
    hasUpperGrille: true,
    upperGrilleY: 0.57,
    upperGrilleW: 0.31,
    upperGrilleH: 0.032,
    sideVentX: 0.67,
    sideVentY: 0.30,
    sideVentW: 0.085,
    sideVentH: 0.062,
    diffuserW: 0.56,
    diffuserH: 0.09,
    diffuserY: 0.24,
    plateY: 0.46,
    hoodZFront: -1.99,
    hoodZRear: -0.70,
    hoodHalfWFront: 0.48,
    hoodHalfWRear: 0.64,
    deckZFront: 1.72,
    deckZRear: 2.04,
    deckHalfW: 0.58,
    mirrorY: 0.85,
    mirrorZ: -0.54,
    handleY: 0.71,
    handleZ: 0.20,
  },
};

export interface CarAnchorLayout {
  halfL: number;
  wheelRadius: number;
  axleF: number;
  axleR: number;
  lampFX: number;
  lampFY: number;
  lampFW: number;
  lampFH: number;
  lampFPosL: THREE.Vector3;
  lampFPosR: THREE.Vector3;
  lampRY: number;
  lampRW: number;
  lampRH: number;
  lampRZ: number;
  grilleY: number;
  grilleW: number;
  grilleH: number;
  grilleZ: number;
  hasUpperGrille: boolean;
  upperGrilleY: number;
  upperGrilleW: number;
  upperGrilleH: number;
  upperGrilleZ: number;
  sideVentX: number;
  sideVentY: number;
  sideVentW: number;
  sideVentH: number;
  sideVentPosL: THREE.Vector3;
  sideVentPosR: THREE.Vector3;
  diffuserY: number;
  diffuserW: number;
  diffuserH: number;
  plateY: number;
  rearPlateZ: number;
  frontPlatePos: THREE.Vector3;
  mirrorY: number;
  mirrorAnchorL: THREE.Vector3;
  mirrorAnchorR: THREE.Vector3;
  handleAnchorL: THREE.Vector3;
  handleAnchorR: THREE.Vector3;
  roofTopY: number;
  roofRearZ: number;
  winSillBase: number;
  wiperRearPos: THREE.Vector3 | null;
  hoodZFront: number;
  hoodZRear: number;
  deckZRear: number;
}

export interface SculptedCarRigGeos {
  bodyGeo: THREE.BufferGeometry;
  glassGeo: THREE.BufferGeometry;
  innerTubGeo: THREE.BufferGeometry;
  wheelWellGeo: THREE.BufferGeometry;
  windowTrimGeo: THREE.BufferGeometry;
  seamGeo: THREE.BufferGeometry;
  mirrorLGeo: THREE.BufferGeometry;
  mirrorRGeo: THREE.BufferGeometry;
  anchors: CarAnchorLayout;
  bodySurfaceY: (x: number, z: number) => number;
  roofSurfaceY: (x: number, z: number) => number;
  projectToSurface: (x: number, y: number, z: number) => THREE.Vector3;
  projectToNose: (x: number, y: number) => number;
  projectToTail: (x: number, y: number) => number;
}

const _cache = new Map<string, SculptedCarRigGeos>();

function createDesignSdfs(carId: CarId) {
  const d = DESIGNS[carId];
  const DECK = makeSpline(d.deckPts);
  const WIDE = makeSpline(d.widePts);
  const ROOF = makeSpline(d.roofPts);
  const AXLES = [d.axleF, d.axleR] as const;

  const bodySurfaceY = (x: number, z: number): number => {
    const cz = clamp(z, -d.halfL, d.halfL);
    let crown = DECK(cz) - x * x * 0.068;
    if (carId === 'rx7') {
      // Iconic FD-3S sunken center hood flanked by sweeping raised front fender crowns
      const frontMask = clamp((-cz - 0.55) / 0.85) * clamp((cz + 2.1) / 0.5);
      const fenderBump = Math.exp(-Math.pow((Math.abs(x) - 0.64) / 0.22, 2)) * 0.048 * frontMask;
      const centerDip = Math.exp(-(x * x) / 0.16) * 0.018 * frontMask;
      crown += fenderBump - centerDip;
    } else if (carId === 'r34') {
      // Chiseled twin power ridges running down muscular GT-R hood
      const hoodMask = clamp((-cz - 0.7) / 0.6) * clamp((cz + 2.15) / 0.35);
      const ridge = Math.exp(-Math.pow((Math.abs(x) - 0.32) / 0.085, 2)) * 0.022 * hoodMask;
      const dome = Math.max(0, 1 - x * x * 4.2) * 0.018 * hoodMask;
      crown += ridge + dome;
    } else {
      // Crisp planar AE86 wedge hood with subtle center seam crown
      const hoodMask = clamp((-cz - 0.7) / 0.5) * clamp((cz + 2.02) / 0.3);
      crown += Math.max(0, 1 - x * x * 3.0) * 0.01 * hoodMask;
    }
    return crown;
  };

  const roofSurfaceY = (x: number, z: number): number => {
    const cz = clamp(z, d.cabinZFront, d.cabinZRear);
    const bubble = d.doubleBubble > 0 ? Math.sin(clamp(Math.abs(x) / 0.45) * Math.PI) * d.doubleBubble : 0;
    return ROOF(cz) - x * x * d.roofCrownDrop + bubble;
  };

  const cabin = (x: number, y: number, z: number, s = 0): number => {
    const top = roofSurfaceY(x, z) - s;
    const t = clamp((y - d.winSillBase) / 0.42);
    const w = mix(d.cabinWBase, d.cabinWTop, t) - s;
    const zCurve = Math.pow(Math.abs(z - d.cabinZCenter) * d.cabinZScale, d.cabinRoundPow);
    const endClip = Math.max(-z + d.cabinZFront - 0.02, z - d.cabinZRear - 0.02);
    return smax(smax(Math.abs(x) - w + zCurve, y - top, 0.085), endClip, 0.048) * 0.88;
  };

  const lower: SdfFn = (x, y, z) => {
    const c = clamp(z, -d.halfL, d.halfL);
    const a = Math.abs(x);
    const deck = bodySurfaceY(x, c);
    const w = WIDE(c);

    // Sculpted door aero cove between front and rear axles (strongest on FD-3S)
    const doorMask = Math.exp(-Math.pow((z - 0.0) / 0.72, 2));
    const coveHeight = Math.exp(-Math.pow((y - 0.46) / 0.14, 2));
    const doorCove = d.doorCoveAmp * doorMask * coveHeight;

    const side =
      a -
      w +
      d.tumbleLower * Math.pow(clamp((y - 0.56) / 0.42), 2) +
      0.10 * Math.pow(clamp((0.40 - y) / 0.28), 2) +
      doorCove -
      d.creaseAmp * Math.exp(-Math.pow((y - d.creaseY) / 0.028, 2));

    let s = smax(side, y - deck, 0.042);
    s = smax(s, 0.165 - y, 0.025);
    s = smax(
      s,
      Math.abs(z) -
        d.halfL +
        0.18 * Math.pow(a / 0.92, d.noseWrapPow) +
        0.12 * Math.pow(clamp((y - 0.48) / 0.42), 2) * (z < 0 ? d.noseSlant : d.tailSlant) +
        0.085 * clamp((0.35 - y) / 0.19),
      0.042
    );

    // Crisp molded widebody fender lips (tighter blend than clay!)
    for (let ai = 0; ai < 2; ai++) {
      const A = AXLES[ai];
      const lipX = ai === 0 ? d.archLipXFront : d.archLipXRear;
      const archRing = smax(
        Math.abs(Math.hypot(y - d.wheelRadius, z - A) - (d.archCutR + 0.022)) - d.archFlareOut,
        Math.max(a - lipX, 0.72 - a, 0.23 - y),
        0.02
      );
      s = smin(s, archRing, d.archBlend);
    }
    return s;
  };

  const arches: SdfFn = (x, y, z) => {
    let best = 1e9;
    for (const A of AXLES) {
      const v = Math.max(Math.hypot(y - d.wheelRadius, z - A) - d.archCutR, 0.58 - Math.abs(x));
      if (v < best) best = v;
    }
    return best;
  };

  const windows: SdfFn = (x, y, z) => {
    const a = Math.abs(x);
    const roofHere = ROOF(clamp(z, d.cabinZFront, d.cabinZRear));
    const s = Math.max(
      d.winSillBase + 0.028 + 0.025 * clamp(z * 0.55) - y,
      y - roofHere + d.winRoofDrop,
      -z - d.winFrontOffset + (y - d.winSillBase) * d.winFrontSlope,
      z - d.winRearOffset + (y - d.winSillBase) * d.winRearSlope
    );
    const post = Math.abs(z - d.bPillarZ) - d.bPillarHalfW;
    const side = Math.max(s, -post, 0.42 - a);

    // Windshield (-Z)
    const front = Math.max(
      a - (d.cabinWBase - 0.088) + (y - d.winSillBase) * 0.34,
      y - (ROOF(-0.30) - 0.072),
      d.winSillBase + 0.045 - y,
      z - d.wsZCutoff
    );
    // Rear window / fastback hatch glass (+Z)
    const rear = Math.max(
      a - (d.cabinWBase - 0.13) + (y - d.winSillBase) * 0.36,
      y - (ROOF(d.rwZCutoff + 0.08) - 0.072),
      d.winSillBase + (carId === 'ae86' ? 0.055 : 0.08) - y,
      d.rwZCutoff - z
    );
    return Math.min(side, front, rear);
  };

  // True carved exterior pockets (front at -Z, rear at +Z)
  const lampF: SdfFn = (x, y, z) =>
    rbox(
      Math.abs(x) - d.lampFX,
      y - d.lampFY - (Math.abs(x) - d.lampFX) * (carId === 'rx7' ? 0.09 : 0.04),
      z + (d.halfL - d.lampFZBack),
      d.lampFW,
      d.lampFH,
      0.24,
      carId === 'ae86' ? 0.012 : 0.024
    );
  const lampR: SdfFn = (x, y, z) =>
    rbox(x, y - d.lampRY, z - (d.halfL - d.lampRZBack), d.lampRW, d.lampRH, 0.16, carId === 'ae86' ? 0.014 : 0.022);
  const grille: SdfFn = (x, y, z) =>
    rbox(x, y - d.grilleY, z + d.halfL, d.grilleW, d.grilleH, 0.24, carId === 'rx7' ? 0.052 : 0.028);
  const upperGrille: SdfFn = (x, y, z) =>
    d.hasUpperGrille
      ? rbox(x, y - d.upperGrilleY, z + d.halfL, d.upperGrilleW, d.upperGrilleH, 0.18, 0.012)
      : 10;
  const sideVent: SdfFn = (x, y, z) =>
    rbox(Math.abs(x) - d.sideVentX, y - d.sideVentY, z + (d.halfL - 0.14), d.sideVentW, d.sideVentH, 0.22, 0.022);
  const diffuserCut: SdfFn = (x, y, z) =>
    rbox(x, y - d.diffuserY, z - d.halfL, d.diffuserW, d.diffuserH, 0.19, 0.032);
  const plateCut: SdfFn = (x, y, z) =>
    rbox(x, y - d.plateY, z - (d.halfL + 0.035), 0.23, 0.085, 0.11, 0.012);

  const solid: SdfFn = (x, y, z) => smin(lower(x, y, z), cabin(x, y, z, 0), 0.036);
  const cut = (a: number, b: number, k = 0.008) => smax(a, -b, k);

  const paint: SdfFn = (x, y, z) => {
    let s = solid(x, y, z);
    s = cut(s, arches(x, y, z), 0.01);
    s = cut(s, Math.max(windows(x, y, z), -(solid(x, y, z) + 0.026)), 0.005);
    s = cut(s, Math.max(lampF(x, y, z), -(s + 0.072)), 0.008);
    s = cut(s, Math.max(lampR(x, y, z), -(s + 0.058)), 0.007);
    s = cut(s, Math.max(grille(x, y, z), -(s + 0.125)), 0.01);
    if (d.hasUpperGrille) {
      s = cut(s, Math.max(upperGrille(x, y, z), -(s + 0.085)), 0.006);
    }
    s = cut(s, Math.max(sideVent(x, y, z), -(s + 0.078)), 0.008);
    s = cut(s, Math.max(diffuserCut(x, y, z), -(s + 0.088)), 0.01);
    s = cut(s, Math.max(plateCut(x, y, z), -(s + 0.044)), 0.005);
    return s;
  };

  // Thin recessed tinted glass shell hugging carved window pockets (does NOT block interior depth!)
  const glass: SdfFn = (x, y, z) => smax(cabin(x, y, z, 0.014), d.winSillBase - 0.04 - y, 0.008);

  // Dark inner chassis core hides interior voids behind every grille, duct, lamp & wheel arch
  const innerTub: SdfFn = (x, y, z) =>
    Math.max(solid(x, y, z) + 0.052, y - (d.winSillBase - 0.06));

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

  /** Binary search along -Z to locate exact outer front nose skin at (x, y) */
  const projectToNose = (x: number, y: number): number => {
    let lo = -d.halfL - 0.15;
    let hi = -d.halfL + 0.72;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) * 0.5;
      if (solid(x, y, mid) > 0) lo = mid;
      else hi = mid;
    }
    return (lo + hi) * 0.5;
  };

  /** Binary search along +Z to locate exact outer rear tail skin at (x, y) */
  const projectToTail = (x: number, y: number): number => {
    let lo = d.halfL - 0.72;
    let hi = d.halfL + 0.15;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) * 0.5;
      if (solid(x, y, mid) > 0) hi = mid;
      else lo = mid;
    }
    return (lo + hi) * 0.5;
  };

  return { d, solid, paint, glass, innerTub, bodySurfaceY, roofSurfaceY, projectToSurface, projectToNose, projectToTail };
}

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

/** Builds dark curved inner wheel-well arch liners so wheels never reveal see-through gaps */
function buildWheelWellLiners(d: JdmCarDesign): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const linerR = d.archCutR + 0.008;
  const depthX = 0.42;
  for (const wz of [d.axleF, d.axleR]) {
    for (const side of [-1, 1] as const) {
      // Half-cylinder arch shroud: rotateZ(PI/2) maps +X arc -> +Y top arch, axis along X
      const geo = new THREE.CylinderGeometry(linerR, linerR, depthX, 24, 1, true, 0, Math.PI);
      geo.rotateZ(Math.PI / 2);
      // Inner flat bulkhead cap closing inboard side
      const cap = new THREE.CircleGeometry(linerR, 20, 0, Math.PI);
      cap.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
      const innerX = side * 0.58;
      geo.translate(side * (0.58 + depthX * 0.5), d.wheelRadius, wz);
      cap.translate(innerX, d.wheelRadius, wz);
      parts.push(geo.toNonIndexed(), cap.toNonIndexed());
      geo.dispose();
      cap.dispose();
    }
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Failed to merge wheel-well liners');
  merged.computeBoundingSphere();
  return merged;
}

/** Builds surface-projected black rubber window weatherstrip moldings & B-pillar blackout trim */
function buildWindowTrimMoldings(
  d: JdmCarDesign,
  project: (x: number, y: number, z: number) => THREE.Vector3
): THREE.BufferGeometry {
  const tubes: THREE.BufferGeometry[] = [];
  const addStrip = (pts: readonly (readonly [number, number, number])[], radius: number) => {
    const sampled: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      for (let k = 0; k < 6; k++) {
        const t = k / 6;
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
    // Beltline weatherstrip rail
    addStrip([
      [s * 0.92, d.winSillBase + 0.025, -d.winFrontOffset],
      [s * 0.94, d.winSillBase + 0.035, d.bPillarZ],
      [s * 0.88, d.winSillBase + 0.055, d.winRearOffset],
    ], 0.011);
    // Upper A-pillar / roofline drip rail
    addStrip([
      [s * 0.82, d.winSillBase + 0.04, -d.winFrontOffset - 0.04],
      [s * 0.72, d.roofPts[2][1] - 0.04, d.wsZCutoff - 0.06],
      [s * 0.68, d.roofPts[3][1] - 0.05, d.bPillarZ],
      [s * 0.72, d.roofPts[5][1] - 0.04, d.rwZCutoff + 0.08],
      [s * 0.82, d.winSillBase + 0.06, d.winRearOffset - 0.02],
    ], 0.01);
    // B-pillar blackout vertical seal
    addStrip([
      [s * 0.90, d.winSillBase + 0.035, d.bPillarZ],
      [s * 0.74, d.roofPts[3][1] - 0.06, d.bPillarZ],
    ], 0.014);
  }
  // Windshield header trim
  addStrip([
    [-d.cabinWTop + 0.05, d.roofPts[2][1] - 0.035, d.wsZCutoff - 0.06],
    [0, d.roofPts[2][1] - 0.02, d.wsZCutoff - 0.09],
    [d.cabinWTop - 0.05, d.roofPts[2][1] - 0.035, d.wsZCutoff - 0.06],
  ], 0.011);

  const merged = mergeGeometries(tubes, false);
  for (const t of tubes) t.dispose();
  if (!merged) throw new Error('Failed to merge window trim moldings');
  merged.computeBoundingSphere();
  return merged;
}

/** Builds Newton-projected dark panel shutline seam tubes hugging the exact SDF bodywork */
function buildProjectedSeams(
  d: JdmCarDesign,
  project: (x: number, y: number, z: number) => THREE.Vector3
): THREE.BufferGeometry {
  const tubes: THREE.BufferGeometry[] = [];
  const r = 0.0036;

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
    // Door shutlines
    addSeam([
      [s * 1.06, d.winSillBase + 0.02, -0.68],
      [s * 1.08, 0.58, -0.64],
      [s * 1.06, 0.28, -0.60],
      [s * 1.02, 0.23, -0.48],
      [s * 1.02, 0.23, 0.38],
      [s * 1.06, 0.29, 0.48],
      [s * 1.08, 0.59, 0.54],
      [s * 1.06, d.winSillBase + 0.03, 0.52],
    ]);
    // Hood shutlines flanking power dome
    addSeam([
      [s * d.hoodHalfWRear, d.winSillBase + 0.05, d.hoodZRear],
      [s * (d.hoodHalfWRear * 0.96), d.deckPts[2][1] + 0.05, -1.28],
      [s * mix(d.hoodHalfWFront, d.hoodHalfWRear, 0.4), d.deckPts[1][1] + 0.04, -1.78],
      [s * d.hoodHalfWFront, d.deckPts[0][1] + 0.06, d.hoodZFront],
    ]);
    // Rear trunk / hatch shutlines
    addSeam([
      [s * d.deckHalfW, d.deckPts[5][1] + 0.08, d.deckZFront],
      [s * (d.deckHalfW + 0.02), d.deckPts[6][1] + 0.06, (d.deckZFront + d.deckZRear) * 0.5],
      [s * (d.deckHalfW + 0.02), d.deckPts[7][1] + 0.06, d.deckZRear],
    ]);
    // Front bumper-to-fender seam
    addSeam([
      [s * 1.05, d.lampFY - 0.03, -d.halfL + 0.45],
      [s * 1.06, 0.46, d.axleF - 0.38],
    ], 0.0032);
    // Rear bumper-to-quarter seam
    addSeam([
      [s * 1.05, d.lampRY - 0.09, d.halfL - 0.38],
      [s * 1.06, 0.52, d.axleR + 0.40],
    ], 0.0032);
  }
  // Front hood nose gap line
  addSeam([
    [-d.hoodHalfWFront, d.deckPts[0][1] + 0.06, d.hoodZFront],
    [0, d.deckPts[0][1] + 0.07, d.hoodZFront - 0.06],
    [d.hoodHalfWFront, d.deckPts[0][1] + 0.06, d.hoodZFront],
  ]);

  // Rear fuel filler cap circular seam (left rear quarter)
  const fcPts: [number, number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    fcPts.push([-1.06, d.winSillBase - 0.14 + Math.sin(a) * 0.056, 1.04 + Math.cos(a) * 0.056]);
  }
  addSeam(fcPts, 0.0032);

  const merged = mergeGeometries(tubes, false);
  for (const t of tubes) t.dispose();
  if (!merged) throw new Error('Failed to merge SDF car panel seams');
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Generates (and caches) the complete SDF-sculpted body shell, recessed glass, dark inner core,
 * inner wheel-well liners, rubber window trim, surface-projected shutlines, sculpted mirrors,
 * and exact `CarAnchorLayout` pocket coordinates for any JDM car.
 */
export function getSculptedCarGeos(carId: CarId, spec: CarSpec, highDetail: boolean): SculptedCarRigGeos {
  const key = `${carId}_${highDetail ? 'hd' : 'sd'}`;
  const existing = _cache.get(key);
  if (existing) return existing;

  const { d, paint, glass, innerTub, bodySurfaceY, roofSurfaceY, projectToSurface, projectToNose, projectToTail } =
    createDesignSdfs(carId);
  const hl = d.halfL + 0.14;
  const lo: [number, number, number] = [-1.12, 0.10, -hl];
  const hi: [number, number, number] = [1.12, d.roofPts[3][1] + 0.12, hl];

  const bodyCell = highDetail ? 0.027 : 0.039;
  const glassCell = highDetail ? 0.032 : 0.044;
  const innerCell = highDetail ? 0.044 : 0.058;

  const bodyGeo = sculpt(paint, lo, hi, bodyCell);
  assignCarPlanarUVs(bodyGeo, spec);
  bodyGeo.userData.cached = true;

  const glassGeo = sculpt(
    glass,
    [-0.96, d.winSillBase - 0.06, d.cabinZFront - 0.08],
    [0.96, d.roofPts[3][1] + 0.08, d.cabinZRear + 0.08],
    glassCell
  );
  glassGeo.userData.cached = true;

  const innerTubGeo = sculpt(innerTub, lo, hi, innerCell);
  innerTubGeo.userData.cached = true;

  const wheelWellGeo = buildWheelWellLiners(d);
  wheelWellGeo.userData.cached = true;

  const windowTrimGeo = buildWindowTrimMoldings(d, projectToSurface);
  windowTrimGeo.userData.cached = true;

  const seamGeo = buildProjectedSeams(d, projectToSurface);
  seamGeo.userData.cached = true;

  // Seamless teardrop Ganador-style twin-strut aero side mirrors
  const buildMirror = (side: -1 | 1): THREE.BufferGeometry => {
    const mirrorSdf: SdfFn = (x, y, z) =>
      smin(
        ell(x - side * 0.108, y - 0.036, z + 0.004, 0.098, 0.046, 0.064),
        smin(
          caps(x, y, z, [0, -0.015, -0.016], [side * 0.082, 0.025, -0.002], 0.014, 0.015),
          caps(x, y, z, [0, -0.026, 0.022], [side * 0.082, 0.018, 0.018], 0.013, 0.014),
          0.012
        ),
        0.018
      );
    const loX = side > 0 ? -0.04 : -0.23;
    const hiX = side > 0 ? 0.23 : 0.04;
    const mGeo = sculpt(mirrorSdf, [loX, -0.06, -0.09], [hiX, 0.10, 0.09], 0.013);
    mGeo.translate(0, d.mirrorY, 0);
    mGeo.userData.cached = true;
    return mGeo;
  };
  const mirrorLGeo = buildMirror(-1);
  const mirrorRGeo = buildMirror(1);

  // Compute exact surface anchors derived directly from the SDF solids
  const lampFZL = projectToNose(-d.lampFX, d.lampFY);
  const lampFZR = projectToNose(d.lampFX, d.lampFY);
  const sideVentZL = projectToNose(-d.sideVentX, d.sideVentY);
  const sideVentZR = projectToNose(d.sideVentX, d.sideVentY);
  const grilleZ = projectToNose(0, d.grilleY);
  const upperGrilleZ = projectToNose(0, d.upperGrilleY);
  const lampRZ = projectToTail(0, d.lampRY);
  const rearPlateZ = projectToTail(0, d.plateY);
  const fpX = 0.34;
  const fpY = carId === 'rx7' ? 0.34 : 0.36;
  const fpZ = projectToNose(fpX, fpY);

  const anchors: CarAnchorLayout = {
    halfL: d.halfL,
    wheelRadius: d.wheelRadius,
    axleF: d.axleF,
    axleR: d.axleR,
    lampFX: d.lampFX,
    lampFY: d.lampFY,
    lampFW: d.lampFW,
    lampFH: d.lampFH,
    lampFPosL: new THREE.Vector3(-d.lampFX, d.lampFY, lampFZL),
    lampFPosR: new THREE.Vector3(d.lampFX, d.lampFY, lampFZR),
    lampRY: d.lampRY,
    lampRW: d.lampRW,
    lampRH: d.lampRH,
    lampRZ,
    grilleY: d.grilleY,
    grilleW: d.grilleW,
    grilleH: d.grilleH,
    grilleZ,
    hasUpperGrille: d.hasUpperGrille,
    upperGrilleY: d.upperGrilleY,
    upperGrilleW: d.upperGrilleW,
    upperGrilleH: d.upperGrilleH,
    upperGrilleZ,
    sideVentX: d.sideVentX,
    sideVentY: d.sideVentY,
    sideVentW: d.sideVentW,
    sideVentH: d.sideVentH,
    sideVentPosL: new THREE.Vector3(-d.sideVentX, d.sideVentY, sideVentZL),
    sideVentPosR: new THREE.Vector3(d.sideVentX, d.sideVentY, sideVentZR),
    diffuserY: d.diffuserY,
    diffuserW: d.diffuserW,
    diffuserH: d.diffuserH,
    plateY: d.plateY,
    rearPlateZ,
    frontPlatePos: new THREE.Vector3(fpX, fpY, fpZ - 0.02),
    mirrorY: d.mirrorY,
    mirrorAnchorL: projectToSurface(-0.98, d.mirrorY, d.mirrorZ),
    mirrorAnchorR: projectToSurface(0.98, d.mirrorY, d.mirrorZ),
    handleAnchorL: projectToSurface(-1.05, d.handleY, d.handleZ),
    handleAnchorR: projectToSurface(1.05, d.handleY, d.handleZ),
    roofTopY: d.roofPts[3][1],
    roofRearZ: d.rwZCutoff - 0.06,
    winSillBase: d.winSillBase,
    wiperRearPos: carId === 'r34' ? null : new THREE.Vector3(0.05, bodySurfaceY(0.05, d.deckZFront - 0.04) + 0.022, d.deckZFront - 0.05),
    hoodZFront: d.hoodZFront,
    hoodZRear: d.hoodZRear,
    deckZRear: d.deckZRear,
  };

  const pack: SculptedCarRigGeos = {
    bodyGeo,
    glassGeo,
    innerTubGeo,
    wheelWellGeo,
    windowTrimGeo,
    seamGeo,
    mirrorLGeo,
    mirrorRGeo,
    anchors,
    bodySurfaceY,
    roofSurfaceY,
    projectToSurface,
    projectToNose,
    projectToTail,
  };
  _cache.set(key, pack);
  return pack;
}

/**
 * Builds a high-detail LatheGeometry performance tire with 4 real circumferential rain
 * tread channels, bulging sidewalls, sharp shoulder radius, and rim-protector bead lip.
 */
export function buildGroovedTireGeometry(radius: number, width = 0.285): THREE.LatheGeometry {
  const hw = width * 0.5;
  const rInner = radius * 0.69;
  const rBead = radius * 0.728;
  const rLip = radius * 0.752;
  const rSidewall = radius * 0.858;
  const rShoulder = radius * 0.966;
  const rGroove = radius * 0.968;

  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rInner, -hw * 0.86),
    new THREE.Vector2(rBead, -hw * 0.95),
    new THREE.Vector2(rLip, -hw * 1.01),
    new THREE.Vector2(rSidewall, -hw * 1.045),
    new THREE.Vector2(rShoulder, -hw * 0.92),
    new THREE.Vector2(radius, -hw * 0.74),
    // Left rain channel
    new THREE.Vector2(radius, -hw * 0.45),
    new THREE.Vector2(rGroove, -hw * 0.41),
    new THREE.Vector2(rGroove, -hw * 0.30),
    new THREE.Vector2(radius, -hw * 0.26),
    // Center rain channel
    new THREE.Vector2(radius, -hw * 0.09),
    new THREE.Vector2(rGroove, -hw * 0.055),
    new THREE.Vector2(rGroove, hw * 0.055),
    new THREE.Vector2(radius, hw * 0.09),
    // Right rain channel
    new THREE.Vector2(radius, hw * 0.26),
    new THREE.Vector2(rGroove, hw * 0.30),
    new THREE.Vector2(rGroove, hw * 0.41),
    new THREE.Vector2(radius, hw * 0.45),
    new THREE.Vector2(radius, hw * 0.74),
    new THREE.Vector2(rShoulder, hw * 0.92),
    new THREE.Vector2(rSidewall, hw * 1.045),
    new THREE.Vector2(rLip, hw * 1.01),
    new THREE.Vector2(rBead, hw * 0.95),
    new THREE.Vector2(rInner, hw * 0.86),
  ];

  const geo = new THREE.LatheGeometry(pts, 56);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a real hollow rolled-lip titanium exhaust canister tip using LatheGeometry */
export function buildHollowExhaustTip(radius: number, length: number): THREE.LatheGeometry {
  const rOut = radius;
  const rIn = radius * 0.82;
  const rBack = radius * 0.94;
  const hl = length * 0.5;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -hl),
    new THREE.Vector2(rBack, -hl),
    new THREE.Vector2(rOut, hl - 0.02),
    new THREE.Vector2(rOut * 0.985, hl),
    new THREE.Vector2(rIn * 1.05, hl),
    new THREE.Vector2(rIn, hl - 0.016),
    new THREE.Vector2(rIn * 0.94, -hl + 0.03),
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds subtle lower-body road film/dust darkening (0..0.34m), metallic flake micro-glint,
 * and upper-surface rain beading onto automotive clearcoat MeshPhysicalMaterial.
 */
export function attachCarLacquerShader(mat: THREE.MeshPhysicalMaterial): void {
  mat.userData.uCarWetness = { value: 0.35 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCarWetness = mat.userData.uCarWetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCarOp;\nvarying vec3 vCarOn;\nvarying vec3 vCarWp;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvCarOp = position;\nvCarOn = normal;\nvCarWp = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCarWetness;
        varying vec3 vCarOp;
        varying vec3 vCarOn;
        varying vec3 vCarWp;
        float carH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float carN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(carH(i), carH(i + vec2(1.0, 0.0)), f.x), mix(carH(i + vec2(0.0, 1.0)), carH(i + 1.0), f.x), f.y); }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Subtle road film & dust rising along lower rocker sills (0..0.34m)
        float filmMask = smoothstep(0.36, 0.14, vCarOp.y + (carN(vCarOp.xz * 4.2) - 0.5) * 0.11) * (1.0 - smoothstep(0.45, 0.85, vCarOn.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.105, 0.095), filmMask * (0.24 + uCarWetness * 0.14));
        // Subtle automotive metallic pearl flake sparkle at close range
        float camDist = length(cameraPosition - vCarWp);
        float flakeFade = smoothstep(14.0, 3.0, camDist) * metalness;
        float flake = step(0.88, carH(floor(vCarOp.xz * 190.0 + vCarOp.y * 130.0)));
        diffuseColor.rgb += diffuseColor.rgb * flake * flakeFade * 0.22;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float filmR = smoothstep(0.34, 0.15, vCarOp.y) * (1.0 - smoothstep(0.4, 0.85, vCarOn.y));
        // Rain beads tighten specular on upper-facing paint panels while road film dulls lower sills
        float upFace = smoothstep(0.25, 0.82, vCarOn.y);
        vec2 dp = vCarOp.xz / 0.042;
        vec2 dc = floor(dp);
        vec2 df = fract(dp) - 0.5;
        float dOn = step(carH(dc + 7.1), 0.36 * uCarWetness) * smoothstep(0.28, 0.05, length(df)) * upFace;
        roughnessFactor = clamp(roughnessFactor + filmR * 0.22 - dOn * 0.18, 0.035, 1.0);`
      );
  };
  mat.customProgramCacheKey = () => 'touge_car_lacquer_v2';
}
