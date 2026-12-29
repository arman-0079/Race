import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';
import { createBodyFinishPBRMaps, createBodyLiveryTexture, getFinishMaterialProps } from './liveries';
import { CAR_SPECS, type CarId, type CarSpec, type TuningConfig, type WheelStyle } from './types';
import { createCarVolumetricLights } from './volumetrics';
import {
  buildAe86LowerTrim,
  buildAeroMirrorCap,
  buildAirfoilWingBlade,
  buildBrakeCaliper,
  buildBucketSeatShell,
  buildChamferedPlateFrame,
  buildConcaveSpoke,
  buildCurvedDoorHandle,
  buildCurvedPillars,
  buildCurvedSplitter,
  buildCurvedTaillightBar,
  buildCurvedTowHook,
  buildCurvedWiperBlade,
  buildDashCowl,
  buildDiffuserStrake,
  buildDivePlaneCanard,
  buildDoorShutlines,
  buildFenderSharkGill,
  buildFrontGrilleFrame,
  buildHeadlightDrlTube,
  buildHoodScoop,
  buildIntercoolerCore,
  buildLouveredHoodVent,
  buildMirrorStalk,
  buildOverfenderRivets,
  buildRearCornerSpat,
  buildRearReflectorBlade,
  buildSculptedBodyShell,
  buildSculptedDiffuser,
  buildSculptedDucktail,
  buildSculptedFenderFlares,
  buildSculptedGreenhouse,
  buildSculptedHoodPanel,
  buildSculptedRoofPanel,
  buildSculptedSideSkirt,
  buildSideBrakeDuct,
  buildSweptHeadlightHousing,
  buildSweptHeadlightLens,
  buildWindowTrimFrame,
  buildWingEndplate,
  buildWingPylon,
  sampleBodyTopY,
  samplePlanformZOffset,
} from './carGeometry';

export interface CarRig {
  root: THREE.Group;        // World-space positioned, heading yaw
  bodyGroup: THREE.Group;   // Suspension pitch/roll/rideHeight
  wheels: {
    knuckle: THREE.Group;   // Steering + camber pivot
    spinner: THREE.Group;   // Rolling wheel + tire + spokes
    isFront: boolean;
    side: -1 | 1;
    restPos: THREE.Vector3;
    radius: number;
  }[];
  bodyMaterial: THREE.MeshPhysicalMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  reverseLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightSpotL: THREE.SpotLight;
  headlightSpotR: THREE.SpotLight;
  glassMat: THREE.MeshPhysicalMaterial;
  underglowMat: THREE.MeshBasicMaterial;
  underglowMesh: THREE.Mesh;
  contactShadowMesh: THREE.Mesh;
  wingGroups: Record<'stock' | 'ducktail' | 'gt', THREE.Group>;
  hoodGroups: Record<'stock' | 'carbon' | 'vented', THREE.Group>;
  exhaustGroups: Record<'twin' | 'quad' | 'blast', THREE.Group>;
  splitterGroups: Record<'street' | 'race', THREE.Group>;
  wheelRimGroups: { style: WheelStyle; mesh: THREE.Group }[][];
  rimMaterial: THREE.MeshStandardMaterial;
  brakeDiscMats: THREE.MeshStandardMaterial[];
  flameCones: THREE.Mesh[];
  detailGroup: THREE.Group;
  spec: CarSpec;
  applyTuning: (tuning: TuningConfig, maxAnisotropy: number) => void;
  setLights: (braking: boolean, reversing: boolean, nightMode: number) => void;
  updateVolumetrics: (elapsedTime: number, braking: boolean, nightFactor: number, isNitro: boolean) => void;
  setExhaustFlames: (intensity: number, isNitro: boolean) => void;
  setBrakeHeat: (heat: readonly [number, number, number, number]) => void;
  updateWheels: (
    steerAngle: number,
    spinDelta: number,
    camberDeg: number,
    rideHeight: number,
    wheelComp?: readonly [number, number, number, number],
    chassisHeave?: number,
    chassisVib?: number,
    wheelSpinDeltas?: readonly [number, number, number, number]
  ) => void;
  setLodDistance: (distMeters: number) => void;
  dispose: () => void;
}

const RIM_COLORS: Record<TuningConfig['rimFinish'], { color: number; metalness: number; roughness: number }> = {
  silver: { color: 0xd8dee6, metalness: 0.94, roughness: 0.16 },
  bronze: { color: 0x9b7248, metalness: 0.86, roughness: 0.25 },
  gold: { color: 0xd4a438, metalness: 0.92, roughness: 0.2 },
  gunmetal: { color: 0x3b424d, metalness: 0.88, roughness: 0.26 },
  white: { color: 0xeef1f5, metalness: 0.18, roughness: 0.28 },
};

/** Builds realistic curved, concave JDM alloy wheel spokes (TE37 5/6-spoke, BBS split Y-mesh, Turbofan) */
function makeWheelSpokes(
  style: WheelStyle,
  rimMat: THREE.MeshStandardMaterial,
  chromeMat: THREE.MeshStandardMaterial,
  darkMat: THREE.MeshStandardMaterial,
  radius: number,
  sharedGeos: {
    spoke5: THREE.BufferGeometry;
    spokeY: THREE.BufferGeometry;
    lug: THREE.BufferGeometry;
    hubCap: THREE.BufferGeometry;
    hubLogo: THREE.BufferGeometry;
    tfDisc: THREE.BufferGeometry;
    tfRing: THREE.BufferGeometry;
    tfFin: THREE.BufferGeometry;
  }
): THREE.Group {
  const g = new THREE.Group();

  // Center hub cap + machined center crest
  const hubCap = new THREE.Mesh(sharedGeos.hubCap, darkMat);
  hubCap.rotation.z = Math.PI / 2;
  hubCap.position.x = -0.012;
  g.add(hubCap);

  const hubLogo = new THREE.Mesh(sharedGeos.hubLogo, chromeMat);
  hubLogo.rotation.z = Math.PI / 2;
  hubLogo.position.x = 0.014;
  g.add(hubLogo);

  // 5 machined chrome lug nuts nestled around the hub
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(sharedGeos.lug, chromeMat);
    lug.position.set(0.016, Math.cos(a) * radius * 0.18, Math.sin(a) * radius * 0.18);
    g.add(lug);
  }

  if (style === 'turbofan') {
    const disc = new THREE.Mesh(sharedGeos.tfDisc, rimMat);
    disc.rotation.z = Math.PI / 2;
    disc.position.x = 0.018;
    g.add(disc);
    const ring = new THREE.Mesh(sharedGeos.tfRing, darkMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = 0.044;
    g.add(ring);
    for (let i = 0; i < 16; i++) {
      const fin = new THREE.Mesh(sharedGeos.tfFin, darkMat);
      const a = (i / 16) * Math.PI * 2;
      fin.position.set(0.042, Math.cos(a) * radius * 0.37, Math.sin(a) * radius * 0.37);
      fin.rotation.x = a + 0.32;
      g.add(fin);
    }
  } else if (style === 'mesh') {
    // Motorsport forged split Y-spoke geometry (BBS / Work Meister inspired)
    for (let i = 0; i < 7; i++) {
      const baseA = (i / 7) * Math.PI * 2;
      for (const s of [-1, 1] as const) {
        const sp = new THREE.Mesh(sharedGeos.spokeY, rimMat);
        sp.rotation.x = baseA + s * 0.17;
        sp.position.x = -0.008;
        g.add(sp);
      }
    }
  } else {
    // Deep concave sculpted 6-spoke JDM forged wheel (Volk TE37 inspired)
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(sharedGeos.spoke5, rimMat);
      s.rotation.x = (i / 6) * Math.PI * 2;
      s.position.x = -0.012;
      g.add(s);
    }
  }
  return g;
}

/** Builds a realistic rounded low-profile performance tire with sidewall bulge & rim-protector bead lip */
function buildTireGeometry(radius: number, width = 0.285): THREE.LatheGeometry {
  const hw = width * 0.5;
  const rInner = radius * 0.70;
  const rRimLip = radius * 0.735;
  const rShoulder = radius * 0.968;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rInner, -hw * 0.88),
    new THREE.Vector2(rRimLip, -hw * 0.96),
    new THREE.Vector2(radius * 0.86, -hw * 1.04),
    new THREE.Vector2(rShoulder, -hw * 0.92),
    new THREE.Vector2(radius, -hw * 0.74),
    new THREE.Vector2(radius, hw * 0.74),
    new THREE.Vector2(rShoulder, hw * 0.92),
    new THREE.Vector2(radius * 0.86, hw * 1.04),
    new THREE.Vector2(rRimLip, hw * 0.96),
    new THREE.Vector2(rInner, hw * 0.88),
  ];
  const geo = new THREE.LatheGeometry(pts, 48);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function createCarModel(
  carId: CarId,
  textures: ProceduralTexturePack,
  initialTuning: TuningConfig,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): CarRig {
  const spec = CAR_SPECS[carId];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const detailGroup = new THREE.Group();
  bodyGroup.add(detailGroup);
  root.add(bodyGroup);

  const disposables: { dispose: () => void }[] = [];
  let currentLiveryTex: THREE.CanvasTexture | null = null;
  let currentBodyNormal: THREE.CanvasTexture | null = null;
  let currentBodyRoughness: THREE.CanvasTexture | null = null;
  let currentClearcoatNormal: THREE.CanvasTexture | null = null;

  // --- CORE PBR AUTOMOTIVE MATERIALS ---
  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.76,
    roughness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.045,
    clearcoatNormalScale: new THREE.Vector2(0.14, 0.14),
    envMapIntensity: 1.65,
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    map: textures.carbonMap,
    normalMap: textures.carbonNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: textures.carbonRoughness,
    color: 0x3b404c,
    roughness: 1.0,
    metalness: 0.28,
    clearcoat: 0.96,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.45,
  });
  const trimBlackMat = new THREE.MeshStandardMaterial({
    color: 0x111419,
    roughness: 0.56,
    metalness: 0.24,
  });
  const glossBlackMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b0e13,
    roughness: 0.14,
    metalness: 0.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.5,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xedf2f8,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.22, 0.22),
    metalness: 0.98,
    roughness: 0.1,
    envMapIntensity: 1.6,
  });
  const titaniumExhaustMat = new THREE.MeshPhysicalMaterial({
    color: 0xc2ccd9,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    metalness: 0.96,
    roughness: 0.14,
    anisotropy: 0.72,
    iridescence: 0.95,
    iridescenceIOR: 1.65,
    envMapIntensity: 1.5,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x101722,
    metalness: 0.08,
    roughness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.52,
    reflectivity: 0.95,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    envMapIntensity: 1.85,
  });
  const lensClearMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f8ff,
    metalness: 0.0,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.56,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    envMapIntensity: 1.65,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    map: textures.leatherMap,
    normalMap: textures.leatherNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.leatherRoughness,
    color: 0x24262c,
    roughness: 1.0,
    metalness: 0.04,
  });
  const accentStitchMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.72,
    metalness: 0.05,
  });
  const dashGaugeMat = new THREE.MeshStandardMaterial({
    map: textures.dashGaugeMap,
    emissive: 0xffffff,
    emissiveMap: textures.dashGaugeMap,
    emissiveIntensity: 1.65,
    roughness: 0.25,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xff9800,
    emissiveIntensity: 1.6,
    roughness: 0.16,
  });
  const rimMaterial = new THREE.MeshStandardMaterial({
    color: 0x9b7248,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    metalness: 0.88,
    roughness: 0.22,
    envMapIntensity: 1.5,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    map: textures.tireTreadMap,
    normalMap: textures.tireTreadNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.tireTreadRoughness,
    color: 0x1e2127,
    roughness: 1.0,
    metalness: 0.04,
  });
  const brakeDiscMat = new THREE.MeshStandardMaterial({
    map: textures.brakeDiscMap,
    normalMap: textures.brakeDiscNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.brakeDiscRoughness,
    metalnessMap: textures.brakeDiscMetalness,
    metalness: 1.0,
    roughness: 1.0,
    emissive: 0xff3b0d,
    emissiveIntensity: 0,
    envMapIntensity: 1.35,
  });
  const brakeDiscMats: THREE.MeshStandardMaterial[] = [
    brakeDiscMat,
    brakeDiscMat.clone(),
    brakeDiscMat.clone(),
    brakeDiscMat.clone(),
  ];
  const caliperMat = new THREE.MeshPhysicalMaterial({
    color: 0xd92626,
    roughness: 0.24,
    metalness: 0.45,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8ff,
    emissive: 0xe6f2ff,
    emissiveIntensity: 2.5,
    roughness: 0.06,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x5c0c10,
    emissive: 0xff1e27,
    emissiveIntensity: 1.35,
    roughness: 0.14,
  });
  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: 0xccd4dd,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.18,
  });
  const plateMat = new THREE.MeshStandardMaterial({
    map: textures.licensePlate,
    roughness: 0.42,
    metalness: 0.12,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xff9d2e,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  disposables.push(
    bodyMaterial, carbonMat, trimBlackMat, glossBlackMat, chromeMat, titaniumExhaustMat,
    glassMat, lensClearMat, leatherMat, accentStitchMat, dashGaugeMat, amberMat,
    rimMaterial, tireMat, ...brakeDiscMats, caliperMat,
    headlightMat, brakeLightMat, reverseLightMat, plateMat, flameMat
  );

  const halfL = spec.length * 0.5;
  const wheelRadius = carId === 'r34' ? 0.355 : carId === 'rx7' ? 0.34 : 0.315;
  const frontZ = -spec.wheelBase * 0.5;
  const rearZ = spec.wheelBase * 0.5;

  // --- 1. SCULPTED PARAMETRIC JDM COUPE BODY SHELL ---
  const mainBodyGeo = buildSculptedBodyShell(carId, spec, wheelRadius);
  const mainBody = new THREE.Mesh(mainBodyGeo, bodyMaterial);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  bodyGroup.add(mainBody);
  disposables.push(mainBodyGeo);

  // Sculpted widebody overfender arches (all 4 corners merged into 1 draw call!)
  const flaresGeo = buildSculptedFenderFlares(carId, spec, wheelRadius);
  const flaresMesh = new THREE.Mesh(flaresGeo, bodyMaterial);
  flaresMesh.castShadow = true;
  flaresMesh.receiveShadow = true;
  bodyGroup.add(flaresMesh);
  const rivetsGeo = buildOverfenderRivets(carId, spec, wheelRadius);
  const rivetsMesh = new THREE.Mesh(rivetsGeo, chromeMat);
  detailGroup.add(rivetsMesh);
  disposables.push(flaresGeo, rivetsGeo);

  // Dark inner wheel-well liners behind wheels
  const wellGeo = new THREE.CylinderGeometry(wheelRadius + 0.062, wheelRadius + 0.062, 0.34, 20);
  wellGeo.rotateZ(Math.PI / 2);
  disposables.push(wellGeo);
  for (const wz of [frontZ, rearZ]) {
    for (const side of [-1, 1] as const) {
      const well = new THREE.Mesh(wellGeo, trimBlackMat);
      well.position.set(side * (spec.width * 0.5 - 0.23), wheelRadius + 0.025, wz);
      bodyGroup.add(well);
    }
  }

  // Sculpted curved wrap-around glass canopy + double-bubble roof + curved A/B/C pillars
  const greenhouseGeo = buildSculptedGreenhouse(carId, spec);
  const greenhouseMesh = new THREE.Mesh(greenhouseGeo, glassMat);
  greenhouseMesh.renderOrder = 2;
  bodyGroup.add(greenhouseMesh);

  const roofGeo = buildSculptedRoofPanel(carId, spec);
  const roofMesh = new THREE.Mesh(roofGeo, bodyMaterial);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  bodyGroup.add(roofMesh);

  const pillarsGeo = buildCurvedPillars(carId, spec);
  const pillarsMesh = new THREE.Mesh(pillarsGeo, glossBlackMat);
  pillarsMesh.castShadow = true;
  bodyGroup.add(pillarsMesh);

  const windowTrimGeo = buildWindowTrimFrame(carId, spec);
  const windowTrimMesh = new THREE.Mesh(windowTrimGeo, glossBlackMat);
  bodyGroup.add(windowTrimMesh);

  // Subtle shark-fin roof antenna
  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.12, 4), glossBlackMat);
  sharkFin.scale.set(0.45, 1, 1.9);
  sharkFin.position.set(0, (carId === 'rx7' ? 1.245 : 1.345), (carId === 'rx7' ? 0.44 : 0.58));
  bodyGroup.add(sharkFin);

  disposables.push(greenhouseGeo, roofGeo, pillarsGeo, windowTrimGeo);

  // --- 2. DETAILED RHD JAPANESE INTERIOR COCKPIT (in detailGroup for distance LOD) ---
  const floorTub = new THREE.Mesh(new THREE.BoxGeometry(spec.width - 0.62, 0.09, 1.8), trimBlackMat);
  floorTub.position.set(0, 0.54, 0.2);
  detailGroup.add(floorTub);

  const dashGeo = buildDashCowl(spec.width - 0.62);
  const dash = new THREE.Mesh(dashGeo, leatherMat);
  dash.position.set(0, 0.82, -0.5);
  detailGroup.add(dash);
  disposables.push(dashGeo);
  const gaugeCluster = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.14), dashGaugeMat);
  gaugeCluster.position.set(0.3, 0.865, -0.282);
  detailGroup.add(gaugeCluster);

  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 1.02), leatherMat);
  consoleBox.position.set(0, 0.66, 0.0);
  detailGroup.add(consoleBox);
  // Leather pleated shift boot collar
  const shiftBoot = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.09, 8), leatherMat);
  shiftBoot.position.set(0, 0.77, -0.16);
  detailGroup.add(shiftBoot);
  const shiftStick = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.2, 8), chromeMat);
  shiftStick.position.set(0, 0.82, -0.16);
  shiftStick.rotation.x = 0.12;
  const shiftKnob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 10), accentStitchMat);
  shiftKnob.position.set(0, 0.92, -0.145);
  detailGroup.add(shiftStick, shiftKnob);
  const handbrake = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.24, 8), chromeMat);
  handbrake.position.set(-0.072, 0.82, 0.14);
  handbrake.rotation.x = -0.58;
  detailGroup.add(handbrake);

  // Steering column shaft & drilled alloy pedal box (RHD = +X)
  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.28, 10), trimBlackMat);
  steerCol.rotation.x = Math.PI * 0.5 - 0.32;
  steerCol.position.set(0.3, 0.86, -0.32);
  detailGroup.add(steerCol);
  for (const px of [0.22, 0.3, 0.38]) {
    const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.09, 0.014), chromeMat);
    pedal.position.set(px, 0.62, -0.44);
    pedal.rotation.x = -0.38;
    detailGroup.add(pedal);
  }

  // 3-spoke sport steering wheel with amber top drift marker (RHD = +X)
  const wheelGrp = new THREE.Group();
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 8, 22), leatherMat);
  const swTopMark = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.04, 0.04), amberMat);
  swTopMark.position.y = 0.14;
  const swHub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.042, 10), trimBlackMat);
  swHub.rotation.x = Math.PI / 2;
  wheelGrp.add(swRim, swTopMark, swHub);
  for (const ang of [Math.PI, -Math.PI * 0.22, Math.PI * 0.22]) {
    const spk = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.115, 0.016), chromeMat);
    spk.position.set(Math.sin(ang) * 0.064, -Math.cos(ang) * 0.064, 0);
    spk.rotation.z = ang;
    wheelGrp.add(spk);
  }
  wheelGrp.position.set(0.3, 0.9, -0.18);
  wheelGrp.rotation.x = -0.32;
  detailGroup.add(wheelGrp);

  // Bolstered sculpted motorsport bucket racing seats with red shoulder harness pass-throughs
  const seatShellGeo = buildBucketSeatShell();
  disposables.push(seatShellGeo);
  for (const side of [-1, 1] as const) {
    const seat = new THREE.Group();
    const shell = new THREE.Mesh(seatShellGeo, leatherMat);
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.075), accentStitchMat);
    headrest.position.set(0, 1.075, 0.37);
    headrest.rotation.x = -0.16;
    for (const hs of [-0.085, 0.085]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.32, 0.024), accentStitchMat);
      strap.position.set(hs, 0.88, 0.3);
      strap.rotation.x = -0.19;
      seat.add(strap);
    }
    seat.add(shell, headrest);
    seat.position.x = side * 0.31;
    detailGroup.add(seat);
  }

  // Polished rear half roll-cage visible through curved fastback glass
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(spec.width * 0.26, 0.02, 8, 18, Math.PI), chromeMat);
  hoop.position.set(0, 0.78, 0.66);
  detailGroup.add(hoop);
  for (const side of [-1, 1] as const) {
    const rearBar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.6, 8), chromeMat);
    rearBar.position.set(side * 0.26, 0.9, 0.9);
    rearBar.rotation.x = 0.72;
    detailGroup.add(rearBar);
  }
  // Rear strut tower brace visible through fastback hatch
  const strutBrace = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, spec.width * 0.56, 8), accentStitchMat);
  strutBrace.rotation.z = Math.PI / 2;
  strutBrace.position.set(0, 0.82, rearZ - 0.1);
  detailGroup.add(strutBrace);

  // Dual curved aero windshield wipers & contoured flush door handles + fuel filler cap
  const wiperGeo = buildCurvedWiperBlade();
  const handleGeo = buildCurvedDoorHandle();
  const shutlinesGeo = buildDoorShutlines(carId, spec);
  disposables.push(wiperGeo, handleGeo, shutlinesGeo);
  for (const ox of [-0.26, 0.14]) {
    const wiper = new THREE.Mesh(wiperGeo, trimBlackMat);
    wiper.position.set(ox, sampleBodyTopY(carId, spec, ox, -0.88) + 0.025, -0.86);
    wiper.rotation.y = 0.08;
    detailGroup.add(wiper);
  }
  for (const side of [-1, 1] as const) {
    const doorHandle = new THREE.Mesh(handleGeo, glossBlackMat);
    doorHandle.position.set(side * (spec.width * 0.5 - 0.042), 0.71, 0.26);
    detailGroup.add(doorHandle);
  }
  const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.014, 20), glossBlackMat);
  fuelCap.rotation.z = Math.PI / 2;
  fuelCap.position.set(-(spec.width * 0.5 - 0.04), 0.74, 1.02);
  detailGroup.add(fuelCap);

  // Contoured recessed door panel shutlines hugging the car flanks (1 merged draw call)
  const shutlinesMesh = new THREE.Mesh(shutlinesGeo, trimBlackMat);
  detailGroup.add(shutlinesMesh);

  // --- 3. SCULPTED SIDE SKIRTS & AERO WINGLETS ---
  const sharkGillGeo = buildFenderSharkGill();
  disposables.push(sharkGillGeo);
  for (const side of [-1, 1] as const) {
    const skirtGeo = buildSculptedSideSkirt(side, spec.wheelBase * 0.7);
    const skirt = new THREE.Mesh(skirtGeo, carbonMat);
    skirt.position.set(side * (spec.width * 0.5 + 0.018), 0.165, 0);
    skirt.castShadow = true;
    bodyGroup.add(skirt);
    disposables.push(skirtGeo);

    // Sculpted rear bumper corner aero spat
    const spatGeo = buildRearCornerSpat(side);
    const rearSpat = new THREE.Mesh(spatGeo, carbonMat);
    rearSpat.position.set(side * (spec.width * 0.455), 0.18, halfL - 0.34);
    rearSpat.rotation.y = side * -0.18;
    bodyGroup.add(rearSpat);
    disposables.push(spatGeo);

    // Signature JDM front fender shark-gill heat extractor vent behind front wheel arch
    const ventFrame = new THREE.Mesh(sharkGillGeo, glossBlackMat);
    ventFrame.position.set(side * (spec.width * 0.48), 0.55, frontZ + 0.5);
    ventFrame.rotation.z = side * 0.08;
    detailGroup.add(ventFrame);
    for (let k = -1; k <= 1; k++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.014, 0.175), carbonMat);
      slat.position.set(side * (spec.width * 0.485), 0.55 + k * 0.036, frontZ + 0.5);
      slat.rotation.x = 0.2;
      detailGroup.add(slat);
    }
  }

  // Contoured panda two-tone lower trim strips on AE86 (replaces blocky box slab)
  if (carId === 'ae86') {
    const claddingGeo = buildAe86LowerTrim(spec);
    const cladding = new THREE.Mesh(claddingGeo, trimBlackMat);
    bodyGroup.add(cladding);
    disposables.push(claddingGeo);
  }

  // --- 4. FRONT BUMPER INTERCOOLER MOUTH, BRAKE DUCTS, PIPING & TOW HOOK ---
  const grilleW = spec.width * 0.48;
  const grilleZ = -halfL + 0.03;
  const grilleGeo = buildFrontGrilleFrame(grilleW, 0.22);
  const grille = new THREE.Mesh(grilleGeo, trimBlackMat);
  grille.position.set(0, 0.3, grilleZ);
  bodyGroup.add(grille);

  const intercoolerGeo = buildIntercoolerCore(grilleW * 0.9, 0.17);
  const intercooler = new THREE.Mesh(intercoolerGeo, chromeMat);
  intercooler.position.set(0, 0.3, grilleZ - 0.062);
  bodyGroup.add(intercooler);
  disposables.push(grilleGeo, intercoolerGeo);

  // Side brake cooling intakes flanking the main intercooler mouth
  for (const side of [-1, 1] as const) {
    const ix = side * (spec.width * 0.33);
    const iz = -halfL + samplePlanformZOffset(carId, spec, ix, true) + 0.025;
    const intakeGeo = buildSideBrakeDuct(side);
    const intake = new THREE.Mesh(intakeGeo, trimBlackMat);
    intake.position.set(ix, 0.3, iz);
    intake.rotation.y = side * -0.22;
    bodyGroup.add(intake);
    disposables.push(intakeGeo);
    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.018, 0.11), carbonMat);
    vane.position.set(ix, 0.3, iz - 0.022);
    vane.rotation.y = side * -0.22;
    bodyGroup.add(vane);

    const icPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.12, 12), chromeMat);
    icPipe.rotation.z = Math.PI / 2;
    icPipe.position.set(side * (grilleW * 0.41), 0.3, grilleZ - 0.055);
    detailGroup.add(icPipe);
  }
  const towHookGeo = buildCurvedTowHook();
  const towHook = new THREE.Mesh(towHookGeo, caliperMat);
  towHook.rotation.y = Math.PI;
  towHook.position.set(-0.42, 0.25, -halfL - 0.035);
  detailGroup.add(towHook);
  disposables.push(towHookGeo);

  // --- 5. SCULPTED REAR DIFFUSER, STRAKES & REFLECTORS ---
  const diffuserGeo = buildSculptedDiffuser(spec.width * 0.78);
  const diffuser = new THREE.Mesh(diffuserGeo, carbonMat);
  diffuser.position.set(0, 0.155, halfL - 0.075);
  diffuser.rotation.x = 0.08;
  bodyGroup.add(diffuser);
  const strakeGeo = buildDiffuserStrake();
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(strakeGeo, glossBlackMat);
    fin.position.set(i * 0.21, 0.145, halfL + 0.01);
    bodyGroup.add(fin);
  }
  disposables.push(diffuserGeo, strakeGeo);
  const reflectorGeo = buildRearReflectorBlade();
  disposables.push(reflectorGeo);
  for (const side of [-1, 1] as const) {
    const rx = side * (spec.width * 0.35);
    const rz = halfL + samplePlanformZOffset(carId, spec, rx, false) - 0.01;
    const ref = new THREE.Mesh(reflectorGeo, brakeLightMat);
    ref.position.set(rx, 0.32, rz);
    ref.rotation.y = side * -0.18;
    bodyGroup.add(ref);
  }

  // --- 6. SLEEK TEARDROP AERO SIDE MIRRORS (twin-strut Ganador stalks) ---
  for (const side of [-1, 1] as const) {
    const mirrorGroup = new THREE.Group();
    const stalkGeo = buildMirrorStalk(side);
    const stalk = new THREE.Mesh(stalkGeo, glossBlackMat);
    const capGeo = buildAeroMirrorCap(side);
    const cap = new THREE.Mesh(capGeo, bodyMaterial);
    cap.position.set(side * 0.078, 0.04, 0.01);
    cap.castShadow = true;
    const mGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.135, 0.056), chromeMat);
    mGlass.position.set(side * 0.078, 0.04, 0.074);
    mirrorGroup.add(stalk, cap, mGlass);
    mirrorGroup.position.set(side * (spec.width * 0.43), (carId === 'rx7' ? 0.85 : 0.91), -0.58);
    bodyGroup.add(mirrorGroup);
    disposables.push(stalkGeo, capGeo);
  }

  // --- 7. SWEPT MULTI-LAYER LED PROJECTOR HEADLIGHTS ---
  const hlY = carId === 'rx7' ? 0.56 : 0.65;
  const hlW = carId === 'r34' ? 0.39 : 0.35;
  const hlHousingGeo = buildSweptHeadlightHousing(hlW);
  const hlLensGeo = buildSweptHeadlightLens(hlW);
  disposables.push(hlHousingGeo, hlLensGeo);
  for (const side of [-1, 1] as const) {
    const hx = side * (spec.width * 0.3);
    const hz = -halfL + samplePlanformZOffset(carId, spec, hx, true) + 0.08;
    const yaw = side * -0.26;
    const hlGrp = new THREE.Group();
    hlGrp.position.set(hx, hlY, hz);
    hlGrp.rotation.y = yaw;
    hlGrp.rotation.x = 0.22;

    const housing = new THREE.Mesh(hlHousingGeo, glossBlackMat);
    hlGrp.add(housing);
    // Dual recessed LED projector barrels per side
    for (const px of [-0.075, 0.055]) {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.05, 16), chromeMat);
      bowl.rotation.x = Math.PI / 2;
      bowl.position.set(px * side, 0.004, -0.052);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.056, 16), headlightMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(px * side, 0.004, -0.056);
      hlGrp.add(bowl, lens);
    }
    const drlGeo = buildHeadlightDrlTube(hlW, side);
    const drl = new THREE.Mesh(drlGeo, headlightMat);
    disposables.push(drlGeo);
    const amber = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.046, 0.034), amberMat);
    amber.position.set(side * (hlW * 0.39), 0, -0.066);
    const outerCover = new THREE.Mesh(hlLensGeo, lensClearMat);
    outerCover.position.set(0, 0, -0.092);
    outerCover.renderOrder = 3;
    hlGrp.add(drl, amber, outerCover);
    bodyGroup.add(hlGrp);
  }

  // Iconic yellow rally fog lights on AE86
  if (carId === 'ae86') {
    const fogMat = new THREE.MeshStandardMaterial({ color: 0xffd22e, emissive: 0xffb800, emissiveIntensity: 1.65 });
    for (const side of [-1, 1] as const) {
      const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.06, 14), fogMat);
      fog.rotation.x = Math.PI / 2;
      fog.position.set(side * 0.32, 0.35, -halfL - 0.015);
      bodyGroup.add(fog);
    }
    disposables.push(fogMat);
  }

  // --- 8. SIGNATURE MULTI-LAYER TAILLIGHT ASSEMBLIES ---
  const tlY = carId === 'rx7' ? 0.65 : 0.72;
  if (carId === 'r34') {
    for (const side of [-1, 1] as const) {
      for (const offset of [0.46, 0.66]) {
        const rz = halfL + samplePlanformZOffset(carId, spec, side * offset, false) - 0.01;
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.045, 20), chromeMat);
        bezel.rotation.x = Math.PI / 2;
        bezel.position.set(side * offset, tlY, rz);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.022, 12, 24), brakeLightMat);
        ring.position.set(side * offset, tlY, rz + 0.024);
        bodyGroup.add(bezel, ring);
      }
    }
  } else if (carId === 'rx7') {
    // Signature curved wrap-around smoked FD-3S lightbar with glowing twin LED halo rings + central LED bar
    const barGeo = buildCurvedTaillightBar(spec.width * 0.8, 0.145, 0.075);
    const bar = new THREE.Mesh(barGeo, glossBlackMat);
    bar.position.set(0, tlY, halfL - 0.005);
    bodyGroup.add(bar);
    const centerBar = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.72, 0.014, 0.026), brakeLightMat);
    centerBar.position.set(0, tlY - 0.036, halfL + 0.028);
    bodyGroup.add(centerBar);
    for (const side of [-1, 1] as const) {
      for (const offset of [0.38, 0.56]) {
        const rz = halfL + samplePlanformZOffset(carId, spec, side * offset, false) + 0.032;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.015, 12, 24), brakeLightMat);
        ring.position.set(side * offset, tlY + 0.008, rz);
        ring.rotation.y = side * -0.14;
        bodyGroup.add(ring);
      }
    }
    const barCoverGeo = buildCurvedTaillightBar(spec.width * 0.78, 0.132, 0.018);
    const barCover = new THREE.Mesh(barCoverGeo, lensClearMat);
    barCover.position.set(0, tlY, halfL + 0.046);
    barCover.renderOrder = 3;
    bodyGroup.add(barCover);
    disposables.push(barGeo, barCoverGeo);
  } else {
    const aeBezelGeo = buildChamferedPlateFrame(0.52, 0.16);
    disposables.push(aeBezelGeo);
    for (const side of [-1, 1] as const) {
      const rz = halfL + samplePlanformZOffset(carId, spec, side * 0.46, false);
      const bezel = new THREE.Mesh(aeBezelGeo, glossBlackMat);
      bezel.position.set(side * 0.46, tlY, rz - 0.02);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.12, 0.05), brakeLightMat);
      tail.position.set(side * 0.46, tlY, rz);
      const tAmber = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.048, 0.056), amberMat);
      tAmber.position.set(side * 0.62, tlY - 0.032, rz + 0.006);
      bodyGroup.add(bezel, tail, tAmber);
    }
  }

  // Reverse lights
  for (const side of [-1, 1] as const) {
    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.036), reverseLightMat);
    rev.position.set(side * 0.22, tlY - 0.045, halfL + 0.025);
    bodyGroup.add(rev);
  }

  // Japanese license plates (front & rear) + chamfered trim frames
  const plateGeo = new THREE.BoxGeometry(0.4, 0.195, 0.018);
  const plateFrameGeo = buildChamferedPlateFrame(0.43, 0.22);
  const rearPlate = new THREE.Mesh(plateGeo, plateMat);
  rearPlate.position.set(0, 0.46, halfL + 0.026);
  const rearFrame = new THREE.Mesh(plateFrameGeo, glossBlackMat);
  rearFrame.position.set(0, 0.46, halfL + 0.019);
  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.position.set(0.3, 0.3, -halfL - 0.028);
  const frontFrame = new THREE.Mesh(plateFrameGeo, glossBlackMat);
  frontFrame.position.set(0.3, 0.3, -halfL - 0.02);
  bodyGroup.add(rearPlate, rearFrame, frontPlate, frontFrame);
  disposables.push(plateGeo, plateFrameGeo);

  // Real SpotLight headlight cones (projected onto road in dusk/midnight)
  const headlightSpotL = new THREE.SpotLight(0xfff4df, 28, 52, Math.PI / 5.2, 0.65, 1.4);
  headlightSpotL.position.set(-0.55, 0.72, -halfL);
  const targetL = new THREE.Object3D();
  targetL.position.set(-0.75, -0.3, -24);
  bodyGroup.add(headlightSpotL, targetL);
  headlightSpotL.target = targetL;

  const headlightSpotR = new THREE.SpotLight(0xfff4df, 28, 52, Math.PI / 5.2, 0.65, 1.4);
  headlightSpotR.position.set(0.55, 0.72, -halfL);
  const targetR = new THREE.Object3D();
  targetR.position.set(0.75, -0.3, -24);
  bodyGroup.add(headlightSpotR, targetR);
  headlightSpotR.target = targetR;

  // Volumetric LED headlight beams & rear brake haze cones
  const carVolumetrics = createCarVolumetricLights(halfL, spec.width, hlY, tlY);
  bodyGroup.add(carVolumetrics.group);
  disposables.push(carVolumetrics);

  // --- 9. SWAPPABLE SCULPTED AERO PARTS ---

  // A. HOODS (stock / curved carbon / vented carbon with dual heat extractors + scoop)
  const hoodStock = new THREE.Group();
  const hoodGeo = buildSculptedHoodPanel(carId, spec);
  const hoodCarbon = new THREE.Group();
  const hoodCarbonMesh = new THREE.Mesh(hoodGeo, carbonMat);
  hoodCarbonMesh.castShadow = true;
  hoodCarbonMesh.receiveShadow = true;
  hoodCarbon.add(hoodCarbonMesh);

  const hoodVented = new THREE.Group();
  hoodVented.add(hoodCarbonMesh.clone());
  const hoodVentGeo = buildLouveredHoodVent();
  disposables.push(hoodVentGeo);
  for (const side of [-1, 1] as const) {
    const vx = side * (spec.width * 0.16);
    const vz = -halfL + 0.72;
    const vy = sampleBodyTopY(carId, spec, vx, vz) + 0.022;
    const vent = new THREE.Mesh(hoodVentGeo, glossBlackMat);
    vent.position.set(vx, vy, vz);
    vent.rotation.x = 0.22;
    vent.rotation.y = side * -0.1;
    hoodVented.add(vent);
  }
  const scZ = -halfL + 0.94;
  const scY = sampleBodyTopY(carId, spec, 0, scZ) + 0.004;
  const scoopGeo = buildHoodScoop();
  const scoop = new THREE.Mesh(scoopGeo, carbonMat);
  scoop.position.set(0, scY, scZ);
  scoop.rotation.x = 0.08;
  scoop.castShadow = true;
  const scoopMouth = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.048, 0.05), trimBlackMat);
  scoopMouth.position.set(0, scY + 0.046, scZ - 0.22);
  hoodVented.add(scoop, scoopMouth);
  bodyGroup.add(hoodStock, hoodCarbon, hoodVented);
  const hoodGroups = { stock: hoodStock, carbon: hoodCarbon, vented: hoodVented };
  disposables.push(hoodGeo, scoopGeo);

  // B. WINGS (stock / sculpted ducktail / airfoil swan-neck GT wing)
  const wingBaseY = sampleBodyTopY(carId, spec, 0, halfL - 0.34);
  const wingZ = halfL - 0.34;

  const wingStock = new THREE.Group();
  const wingDucktail = new THREE.Group();
  const duckGeo = buildSculptedDucktail(spec);
  const duckMesh = new THREE.Mesh(duckGeo, bodyMaterial);
  duckMesh.position.set(0, wingBaseY - 0.01, wingZ - 0.04);
  duckMesh.castShadow = true;
  wingDucktail.add(duckMesh);

  const wingGt = new THREE.Group();
  const pylonGeo = buildWingPylon();
  const endplateGeo = buildWingEndplate();
  const bladeGeo = buildAirfoilWingBlade(spec.width * 1.04, 0.31, 0.048);
  for (const side of [-1, 1] as const) {
    const pylon = new THREE.Mesh(pylonGeo, glossBlackMat);
    pylon.position.set(side * 0.44, wingBaseY - 0.02, wingZ);
    pylon.castShadow = true;
    wingGt.add(pylon);
    const endplate = new THREE.Mesh(endplateGeo, carbonMat);
    endplate.position.set(side * (spec.width * 0.52), wingBaseY + 0.41, wingZ + 0.14);
    endplate.castShadow = true;
    wingGt.add(endplate);
  }
  const gtBlade = new THREE.Mesh(bladeGeo, carbonMat);
  gtBlade.position.set(0, wingBaseY + 0.43, wingZ + 0.08);
  gtBlade.rotation.x = 0.11;
  gtBlade.castShadow = true;
  wingGt.add(gtBlade);
  bodyGroup.add(wingStock, wingDucktail, wingGt);
  const wingGroups = { stock: wingStock, ducktail: wingDucktail, gt: wingGt };
  disposables.push(duckGeo, pylonGeo, endplateGeo, bladeGeo);

  // C. FRONT SPLITTERS (curved street lip / race airfoil splitter with tie rods & dive-plane canards)
  const splitStreet = new THREE.Group();
  const sLipGeo = buildCurvedSplitter(carId, spec, false);
  const sLip = new THREE.Mesh(sLipGeo, trimBlackMat);
  sLip.castShadow = true;
  splitStreet.add(sLip);

  const splitRace = new THREE.Group();
  const rLipGeo = buildCurvedSplitter(carId, spec, true);
  const rLip = new THREE.Mesh(rLipGeo, carbonMat);
  rLip.castShadow = true;
  splitRace.add(rLip);
  for (const side of [-1, 1] as const) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 6), chromeMat);
    rod.position.set(side * 0.36, 0.26, -halfL - 0.1);
    rod.rotation.x = 0.38;
    splitRace.add(rod);
    const canardGeo = buildDivePlaneCanard(side);
    const canard = new THREE.Mesh(canardGeo, carbonMat);
    canard.position.set(side * (spec.width * 0.46), 0.32, -halfL + 0.14);
    canard.rotation.z = side * 0.28;
    canard.castShadow = true;
    splitRace.add(canard);
    disposables.push(canardGeo);
  }
  bodyGroup.add(splitStreet, splitRace);
  const splitterGroups = { street: splitStreet, race: splitRace };
  disposables.push(sLipGeo, rLipGeo);

  // D. EXHAUSTS (twin / quad / blast pipes with hollow burnt-titanium tips)
  const makePipe = (x: number, y: number, z: number, len: number, r: number, pitch = 0) => {
    const grp = new THREE.Group();
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.94, len, 16, 1, false), titaniumExhaustMat);
    outer.rotation.x = Math.PI / 2 + pitch;
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.04, 14), trimBlackMat);
    bore.rotation.x = Math.PI / 2 + pitch;
    bore.position.set(0, Math.sin(pitch) * (len * 0.48), len * 0.48);
    grp.add(outer, bore);
    grp.position.set(x, y, z);
    return grp;
  };
  const exTwin = new THREE.Group();
  exTwin.add(makePipe(-0.46, 0.22, halfL + 0.04, 0.22, 0.064), makePipe(0.46, 0.22, halfL + 0.04, 0.22, 0.064));

  const exQuad = new THREE.Group();
  exQuad.add(
    makePipe(-0.56, 0.22, halfL + 0.04, 0.2, 0.048),
    makePipe(-0.42, 0.22, halfL + 0.04, 0.2, 0.048),
    makePipe(0.42, 0.22, halfL + 0.04, 0.2, 0.048),
    makePipe(0.56, 0.22, halfL + 0.04, 0.2, 0.048)
  );

  const exBlast = new THREE.Group();
  exBlast.add(
    makePipe(-0.45, 0.34, halfL + 0.2, 0.62, 0.05, -0.34),
    makePipe(-0.33, 0.34, halfL + 0.2, 0.62, 0.05, -0.34)
  );
  bodyGroup.add(exTwin, exQuad, exBlast);
  const exhaustGroups = { twin: exTwin, quad: exQuad, blast: exBlast };

  // Exhaust flame cones
  const flameCones: THREE.Mesh[] = [];
  const flameGeo = new THREE.ConeGeometry(0.082, 0.6, 10);
  flameGeo.rotateX(Math.PI / 2);
  for (const fx of [-0.46, 0.46]) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.22, halfL + 0.36);
    bodyGroup.add(flame);
    flameCones.push(flame);
  }
  disposables.push(flameGeo);

  // --- 10. WHEELS, CONCAVE JDM ALLOYS, ROTORS & CURVED 6-PISTON RED CALIPERS ---
  const wheels: CarRig['wheels'] = [];
  const wheelRimGroups: { style: WheelStyle; mesh: THREE.Group }[][] = [];
  const tireGeo = buildTireGeometry(wheelRadius, 0.285);
  const rimBarrelGeo = new THREE.CylinderGeometry(wheelRadius * 0.725, wheelRadius * 0.725, 0.255, 40, 1, true);
  rimBarrelGeo.rotateZ(Math.PI / 2);
  const rimLipGeo = new THREE.TorusGeometry(wheelRadius * 0.718, 0.017, 12, 44);
  rimLipGeo.rotateY(Math.PI / 2);
  const valveGeo = new THREE.CylinderGeometry(0.006, 0.007, 0.028, 8);
  const discGeo = new THREE.CylinderGeometry(wheelRadius * 0.59, wheelRadius * 0.59, 0.038, 36);
  discGeo.rotateZ(Math.PI / 2);
  const calGeo = buildBrakeCaliper(wheelRadius);

  const sharedWheelGeos = {
    spoke5: buildConcaveSpoke(wheelRadius, 0.056, 0.044),
    spokeY: buildConcaveSpoke(wheelRadius, 0.032, 0.022),
    lug: new THREE.CylinderGeometry(0.011, 0.011, 0.036, 6).rotateZ(Math.PI / 2),
    hubCap: new THREE.CylinderGeometry(wheelRadius * 0.145, wheelRadius * 0.155, 0.075, 18),
    hubLogo: new THREE.CylinderGeometry(wheelRadius * 0.095, wheelRadius * 0.095, 0.082, 16),
    tfDisc: new THREE.CylinderGeometry(wheelRadius * 0.72, wheelRadius * 0.72, 0.048, 36),
    tfRing: new THREE.TorusGeometry(wheelRadius * 0.56, 0.018, 10, 36),
    tfFin: new THREE.BoxGeometry(0.06, 0.018, wheelRadius * 0.54),
  };

  const tirePatchGeo = new THREE.PlaneGeometry(0.58, 0.92);
  tirePatchGeo.rotateX(-Math.PI / 2);
  const tirePatchMat = new THREE.MeshBasicMaterial({
    map: textures.tireContactPatch,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  disposables.push(
    tireGeo, rimBarrelGeo, rimLipGeo, valveGeo, discGeo, calGeo,
    sharedWheelGeos.spoke5, sharedWheelGeos.spokeY, sharedWheelGeos.lug,
    sharedWheelGeos.hubCap, sharedWheelGeos.hubLogo, sharedWheelGeos.tfDisc,
    sharedWheelGeos.tfRing, sharedWheelGeos.tfFin, tirePatchGeo, tirePatchMat
  );

  const halfTrack = spec.trackWidth * 0.5 + 0.065;
  const wheelPositions: { x: number; z: number; isFront: boolean; side: -1 | 1 }[] = [
    { x: -halfTrack, z: frontZ, isFront: true, side: -1 },
    { x: halfTrack, z: frontZ, isFront: true, side: 1 },
    { x: -halfTrack, z: rearZ, isFront: false, side: -1 },
    { x: halfTrack, z: rearZ, isFront: false, side: 1 },
  ];

  for (let wi = 0; wi < wheelPositions.length; wi++) {
    const wp = wheelPositions[wi];
    const knuckle = new THREE.Group();
    const restPos = new THREE.Vector3(wp.x, wheelRadius, wp.z);
    knuckle.position.copy(restPos);

    // Non-spinning curved 6-piston monoblock red brake caliper hugging rotor edge
    const caliper = new THREE.Mesh(calGeo, caliperMat);
    caliper.position.set(wp.side * 0.02, 0, 0);
    if (!wp.isFront) caliper.rotation.x = Math.PI;
    knuckle.add(caliper);

    const spinner = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spinner.add(tire);

    const rimBarrel = new THREE.Mesh(rimBarrelGeo, rimMaterial);
    spinner.add(rimBarrel);

    // Polished machined stepped outer rim lip + chrome valve stem
    const rimLip = new THREE.Mesh(rimLipGeo, chromeMat);
    rimLip.position.x = wp.side * 0.122;
    const valve = new THREE.Mesh(valveGeo, chromeMat);
    valve.position.set(wp.side * 0.112, wheelRadius * 0.688, 0);
    spinner.add(rimLip, valve);

    const disc = new THREE.Mesh(discGeo, brakeDiscMats[wi]);
    disc.position.x = wp.side * 0.02;
    spinner.add(disc);

    // Build all 3 concave wheel spoke styles per wheel for instant live switching
    const styles: { style: WheelStyle; mesh: THREE.Group }[] = [];
    for (const style of ['5spoke', 'mesh', 'turbofan'] as WheelStyle[]) {
      const sp = makeWheelSpokes(style, rimMaterial, chromeMat, trimBlackMat, wheelRadius, sharedWheelGeos);
      sp.position.x = wp.side * 0.088;
      if (wp.side === -1) sp.rotation.y = Math.PI;
      spinner.add(sp);
      styles.push({ style, mesh: sp });
    }
    wheelRimGroups.push(styles);

    knuckle.add(spinner);
    root.add(knuckle);

    // Crisp individual tire-ground contact AO patch
    const tPatch = new THREE.Mesh(tirePatchGeo, tirePatchMat);
    tPatch.position.set(wp.x, 0.044, wp.z);
    root.add(tPatch);

    wheels.push({ knuckle, spinner, isFront: wp.isFront, side: wp.side, restPos, radius: wheelRadius });
  }

  // Soft radial contact shadow on the road directly underneath car
  const csGeo = new THREE.PlaneGeometry(spec.width * 1.65, spec.length * 1.38);
  csGeo.rotateX(-Math.PI / 2);
  const csMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const contactShadowMesh = new THREE.Mesh(csGeo, csMat);
  contactShadowMesh.position.y = 0.04;
  root.add(contactShadowMesh);
  disposables.push(csGeo, csMat);

  // Underglow neon ground plane
  const ugGeo = new THREE.PlaneGeometry(spec.width * 2.35, spec.length * 1.65);
  ugGeo.rotateX(-Math.PI / 2);
  const underglowMat = new THREE.MeshBasicMaterial({
    map: textures.underglowTexture,
    color: 0xff9500,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const underglowMesh = new THREE.Mesh(ugGeo, underglowMat);
  underglowMesh.position.y = 0.055;
  root.add(underglowMesh);
  disposables.push(ugGeo, underglowMat);

  // Hide spots on software WebGL for performance
  if (isSoftwareGl) {
    headlightSpotL.visible = false;
    headlightSpotR.visible = false;
  }

  const applyTuning = (tuning: TuningConfig, maxAniso: number) => {
    if (currentLiveryTex) currentLiveryTex.dispose();
    if (currentBodyNormal) currentBodyNormal.dispose();
    if (currentBodyRoughness) currentBodyRoughness.dispose();
    if (currentClearcoatNormal) currentClearcoatNormal.dispose();
    currentLiveryTex = createBodyLiveryTexture(
      tuning.paintColor,
      tuning.accentColor,
      tuning.paintFinish,
      tuning.livery,
      maxAniso
    );
    const pbrMaps = createBodyFinishPBRMaps(tuning.paintFinish, maxAniso);
    currentBodyNormal = pbrMaps.normalMap;
    currentBodyRoughness = pbrMaps.roughnessMap;
    currentClearcoatNormal = pbrMaps.clearcoatNormalMap;

    const props = getFinishMaterialProps(tuning.paintFinish);
    bodyMaterial.map = currentLiveryTex;
    bodyMaterial.normalMap = currentBodyNormal;
    bodyMaterial.normalScale.set(
      tuning.paintFinish === 'carbon' || tuning.paintFinish === 'forged' ? 1.0 : 0.36,
      tuning.paintFinish === 'carbon' || tuning.paintFinish === 'forged' ? 1.0 : 0.36
    );
    bodyMaterial.roughnessMap = currentBodyRoughness;
    bodyMaterial.clearcoatNormalMap = currentClearcoatNormal;
    bodyMaterial.clearcoatNormalScale.set(
      tuning.paintFinish === 'matte' ? 0.05 : 0.14,
      tuning.paintFinish === 'matte' ? 0.05 : 0.14
    );
    bodyMaterial.metalness = props.metalness;
    bodyMaterial.roughness = 1.0;
    bodyMaterial.clearcoat = props.clearcoat;
    bodyMaterial.clearcoatRoughness = props.clearcoatRoughness;
    bodyMaterial.needsUpdate = true;

    const rf = RIM_COLORS[tuning.rimFinish];
    rimMaterial.color.setHex(rf.color);
    rimMaterial.metalness = rf.metalness;
    rimMaterial.roughness = rf.roughness;

    for (const wStyles of wheelRimGroups) {
      for (const s of wStyles) s.mesh.visible = s.style === tuning.wheelStyle;
    }

    wingGroups.stock.visible = tuning.wingStyle === 'stock';
    wingGroups.ducktail.visible = tuning.wingStyle === 'ducktail';
    wingGroups.gt.visible = tuning.wingStyle === 'gt';

    hoodGroups.stock.visible = tuning.hoodStyle === 'stock';
    hoodGroups.carbon.visible = tuning.hoodStyle === 'carbon';
    hoodGroups.vented.visible = tuning.hoodStyle === 'vented';

    exhaustGroups.twin.visible = tuning.exhaustStyle === 'twin';
    exhaustGroups.quad.visible = tuning.exhaustStyle === 'quad';
    exhaustGroups.blast.visible = tuning.exhaustStyle === 'blast';

    splitterGroups.street.visible = tuning.splitterStyle === 'street';
    splitterGroups.race.visible = tuning.splitterStyle === 'race';

    if (tuning.windowTint === 'light') {
      glassMat.color.setHex(0x283648);
      glassMat.opacity = 0.34;
    } else if (tuning.windowTint === 'amber') {
      glassMat.color.setHex(0x4a3016);
      glassMat.opacity = 0.5;
    } else {
      glassMat.color.setHex(0x0c111a);
      glassMat.opacity = 0.56;
    }

    if (tuning.underglow === 'off') {
      underglowMesh.visible = false;
    } else {
      underglowMesh.visible = true;
      underglowMat.color.set(tuning.underglow);
    }

    bodyGroup.position.y = tuning.rideHeight;
  };

  applyTuning(initialTuning, maxAnisotropy);

  return {
    root,
    bodyGroup,
    wheels,
    bodyMaterial,
    brakeLightMat,
    reverseLightMat,
    headlightMat,
    headlightSpotL,
    headlightSpotR,
    glassMat,
    underglowMat,
    underglowMesh,
    contactShadowMesh,
    wingGroups,
    hoodGroups,
    exhaustGroups,
    splitterGroups,
    wheelRimGroups,
    rimMaterial,
    brakeDiscMats,
    flameCones,
    detailGroup,
    spec,
    applyTuning,
    setLights: (braking, reversing, nightMode) => {
      brakeLightMat.emissiveIntensity = braking ? 4.2 : (0.95 + nightMode * 1.15);
      reverseLightMat.emissiveIntensity = reversing ? 3.2 : 0;
      headlightMat.emissiveIntensity = 1.65 + nightMode * 2.25;
      if (!isSoftwareGl) {
        headlightSpotL.intensity = 10 + nightMode * 36;
        headlightSpotR.intensity = 10 + nightMode * 36;
      }
      underglowMat.opacity = 0.25 + nightMode * 0.42;
    },
    updateVolumetrics: (elapsedTime, braking, nightFactor, isNitro) => {
      carVolumetrics.update(elapsedTime, braking, nightFactor, isNitro);
    },
    setExhaustFlames: (intensity, isNitro) => {
      flameMat.opacity = intensity;
      flameMat.color.setHex(isNitro ? 0x38bdf8 : 0xff9422);
      const scaleZ = 0.65 + intensity * (isNitro ? 1.4 : 0.85) + Math.random() * 0.25;
      const scaleXY = 0.75 + intensity * 0.5;
      for (const f of flameCones) {
        f.visible = intensity > 0.04;
        f.scale.set(scaleXY, scaleXY, scaleZ);
      }
    },
    setBrakeHeat: (heat) => {
      for (let i = 0; i < brakeDiscMats.length; i++) {
        const h = heat[i] ?? 0;
        if (h <= 0.12) {
          brakeDiscMats[i].emissiveIntensity = 0;
        } else {
          const glow = Math.min(1, (h - 0.12) / 0.88);
          brakeDiscMats[i].emissiveIntensity = glow * glow * 3.1;
          brakeDiscMats[i].emissive.setRGB(1.0, 0.14 + glow * 0.28, 0.02 + glow * 0.05);
        }
      }
    },
    updateWheels: (steerAngle, spinDelta, camberDeg, rideHeight, wheelComp, chassisHeave = 0, chassisVib = 0, wheelSpinDeltas) => {
      const camberRad = THREE.MathUtils.degToRad(camberDeg);
      const microVib = chassisVib > 0.01 ? (Math.sin(performance.now() * 0.055) * 0.0045 * chassisVib) : 0;
      bodyGroup.position.y = rideHeight + chassisHeave + microVib;
      for (let i = 0; i < wheels.length; i++) {
        const w = wheels[i];
        const comp = wheelComp ? wheelComp[i] : 0;
        w.knuckle.position.y = w.radius + comp;
        w.knuckle.rotation.order = 'YXZ';
        w.knuckle.rotation.y = w.isFront ? steerAngle : 0;
        w.knuckle.rotation.z = w.side * camberRad;
        w.spinner.rotation.x -= wheelSpinDeltas ? wheelSpinDeltas[i] : spinDelta;
      }
    },
    setLodDistance: (distMeters) => {
      // Keep full cockpit/fine details visible at close, garage, photo & chase ranges; cull at far mountain distance
      detailGroup.visible = distMeters < 58;
    },
    dispose: () => {
      if (currentLiveryTex) currentLiveryTex.dispose();
      if (currentBodyNormal) currentBodyNormal.dispose();
      if (currentBodyRoughness) currentBodyRoughness.dispose();
      if (currentClearcoatNormal) currentClearcoatNormal.dispose();
      for (const d of disposables) d.dispose();
      const disposedGeos = new Set<THREE.BufferGeometry>();
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const g = (obj as THREE.Mesh).geometry;
          if (g && !disposedGeos.has(g)) {
            disposedGeos.add(g);
            g.dispose();
          }
        }
      });
    },
  };
}
