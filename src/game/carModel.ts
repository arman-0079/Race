import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';
import { createBodyFinishPBRMaps, createBodyLiveryTexture, getFinishMaterialProps } from './liveries';
import { CAR_SPECS, type CarId, type CarSpec, type TuningConfig, type WheelStyle } from './types';
import { createCarVolumetricLights } from './volumetrics';
import {
  attachCarLacquerShader,
  buildGroovedTireGeometry,
  buildHollowExhaustTip,
  getSculptedCarGeos,
} from './carSculpt';
import {
  buildAe86LowerTrim,
  buildAirfoilWingBlade,
  buildChamferedPlateFrame,
  buildConcaveSpoke,
  buildCurvedDoorHandle,
  buildCurvedSplitter,
  buildCurvedTaillightBar,
  buildCurvedTowHook,
  buildCurvedWiperBlade,
  buildDashCowl,
  buildDetailedCaliper,
  buildDiffuserStrake,
  buildDivePlaneCanard,
  buildDoorCard,
  buildFenderSharkGill,
  buildFrontGrilleFrame,
  buildHeadlightDrlTube,
  buildHoodScoop,
  buildIntercoolerCore,
  buildLouveredHoodVent,
  buildRearCornerSpat,
  buildRearDiffAndArms,
  buildRearReflectorBlade,
  buildRearViewMirror,
  buildRotorHatGeometry,
  buildSculptedDiffuser,
  buildSculptedDucktail,
  buildSculptedHeadrest,
  buildSculptedHoodPanel,
  buildSculptedSideSkirt,
  buildSideBrakeDuct,
  buildStockCarWing,
  buildSuspensionStrut,
  buildSweptHeadlightHousing,
  buildSweptHeadlightLens,
  buildTripleGaugePod,
  buildUpperGrilleSlats,
  buildWheelLipRivets,
  buildWingEndplate,
  buildWingPylon,
  buildBucketSeatShell,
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
  setWetness: (wetness: number) => void;
  setLodDistance: (distMeters: number) => void;
  dispose: () => void;
}

const RIM_COLORS: Record<TuningConfig['rimFinish'], { color: number; metalness: number; roughness: number }> = {
  silver: { color: 0xd8dee6, metalness: 0.94, roughness: 0.16 },
  bronze: { color: 0x9b7248, metalness: 0.86, roughness: 0.24 },
  gold: { color: 0xd4a438, metalness: 0.92, roughness: 0.19 },
  gunmetal: { color: 0x3b424d, metalness: 0.88, roughness: 0.25 },
  white: { color: 0xeef1f5, metalness: 0.18, roughness: 0.26 },
};

/** Builds realistic curved, concave JDM alloy wheel spokes (TE37 6-spoke, BBS 2-piece Y-mesh, Turbofan) */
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
    rivets: THREE.BufferGeometry;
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
  hubLogo.position.x = 0.016;
  g.add(hubLogo);

  // 5 machined chrome lug nuts nestled around the hub
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(sharedGeos.lug, chromeMat);
    lug.position.set(0.018, Math.cos(a) * radius * 0.18, Math.sin(a) * radius * 0.18);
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
    // Motorsport 2-piece forged split Y-spoke mesh (BBS / Work Meister inspired) + rim-lip rivets
    for (let i = 0; i < 7; i++) {
      const baseA = (i / 7) * Math.PI * 2;
      for (const s of [-1, 1] as const) {
        const sp = new THREE.Mesh(sharedGeos.spokeY, rimMat);
        sp.rotation.x = baseA + s * 0.165;
        sp.position.x = -0.008;
        g.add(sp);
      }
    }
    const rivets = new THREE.Mesh(sharedGeos.rivets, chromeMat);
    rivets.position.x = 0.022;
    g.add(rivets);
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
    metalness: 0.78,
    roughness: 0.19,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    clearcoatNormalScale: new THREE.Vector2(0.11, 0.11),
    envMapIntensity: 1.85,
  });
  attachCarLacquerShader(bodyMaterial);

  const carbonMat = new THREE.MeshPhysicalMaterial({
    map: textures.carbonMap,
    normalMap: textures.carbonNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: textures.carbonRoughness,
    color: 0x3b404c,
    roughness: 1.0,
    metalness: 0.28,
    clearcoat: 0.96,
    clearcoatRoughness: 0.055,
    envMapIntensity: 1.5,
  });
  const trimBlackMat = new THREE.MeshStandardMaterial({
    color: 0x111419,
    roughness: 0.62,
    metalness: 0.18,
  });
  const linerMat = new THREE.MeshStandardMaterial({
    color: 0x090b0f,
    roughness: 0.94,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const glossBlackMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a0d12,
    roughness: 0.13,
    metalness: 0.42,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.55,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xedf2f8,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.2, 0.2),
    metalness: 0.98,
    roughness: 0.09,
    envMapIntensity: 1.65,
  });
  const brushedAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    metalness: 0.92,
    roughness: 0.24,
    envMapIntensity: 1.35,
  });
  const rotorHatMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    metalness: 0.85,
    roughness: 0.34,
    envMapIntensity: 1.25,
  });
  const titaniumExhaustMat = new THREE.MeshPhysicalMaterial({
    color: 0xc2ccd9,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    metalness: 0.96,
    roughness: 0.14,
    anisotropy: 0.78,
    iridescence: 1.0,
    iridescenceIOR: 1.68,
    envMapIntensity: 1.55,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x101722,
    metalness: 0.06,
    roughness: 0.025,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.54,
    reflectivity: 0.96,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    envMapIntensity: 2.0,
  });
  const lensClearMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f8ff,
    metalness: 0.0,
    roughness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    ior: 1.56,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    envMapIntensity: 1.8,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    map: textures.leatherMap,
    normalMap: textures.leatherNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.leatherRoughness,
    color: 0x262930,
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
    emissiveIntensity: 1.5,
    roughness: 0.16,
  });
  const rimMaterial = new THREE.MeshStandardMaterial({
    color: 0x9b7248,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    metalness: 0.88,
    roughness: 0.22,
    envMapIntensity: 1.55,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    map: textures.tireTreadMap,
    normalMap: textures.tireTreadNormal,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: textures.tireTreadRoughness,
    color: 0x1c1f25,
    roughness: 1.0,
    metalness: 0.03,
  });
  const brakeDiscMat = new THREE.MeshStandardMaterial({
    map: textures.brakeDiscMap,
    normalMap: textures.brakeDiscNormal,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: textures.brakeDiscRoughness,
    metalnessMap: textures.brakeDiscMetalness,
    metalness: 1.0,
    roughness: 1.0,
    emissive: 0xff3b0d,
    emissiveIntensity: 0,
    envMapIntensity: 1.4,
  });
  const brakeDiscMats: THREE.MeshStandardMaterial[] = [
    brakeDiscMat,
    brakeDiscMat.clone(),
    brakeDiscMat.clone(),
    brakeDiscMat.clone(),
  ];
  const caliperMat = new THREE.MeshPhysicalMaterial({
    color: 0xd92626,
    roughness: 0.22,
    metalness: 0.45,
    clearcoat: 0.94,
    clearcoatRoughness: 0.09,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8ff,
    emissive: 0xe6f2ff,
    emissiveIntensity: 2.35,
    roughness: 0.05,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x5c0c10,
    emissive: 0xff1e27,
    emissiveIntensity: 1.25,
    roughness: 0.14,
  });
  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: 0xccd4dd,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.16,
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
    bodyMaterial, carbonMat, trimBlackMat, linerMat, glossBlackMat, chromeMat,
    brushedAlloyMat, rotorHatMat, titaniumExhaustMat, glassMat, lensClearMat,
    leatherMat, accentStitchMat, dashGaugeMat, amberMat, rimMaterial, tireMat,
    ...brakeDiscMats, caliperMat, headlightMat, brakeLightMat, reverseLightMat,
    plateMat, flameMat
  );

  // --- 1. CONTINUOUS SDF-SCULPTED JDM MONOCOQUE BODY, GLASS, INNER TUB, WHEEL WELLS & SEAMS ---
  const highDetail = !isSoftwareGl;
  const sculptedPack = getSculptedCarGeos(carId, spec, highDetail);
  const anc = sculptedPack.anchors;
  const halfL = anc.halfL;
  const wheelRadius = anc.wheelRadius;
  const frontZ = anc.axleF;
  const rearZ = anc.axleR;

  const mainBody = new THREE.Mesh(sculptedPack.bodyGeo, bodyMaterial);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  bodyGroup.add(mainBody);

  // Dark inner chassis core hides voids behind carved grilles, ducts, lamps & wheel arches
  const innerTub = new THREE.Mesh(sculptedPack.innerTubGeo, trimBlackMat);
  innerTub.castShadow = true;
  innerTub.receiveShadow = true;
  bodyGroup.add(innerTub);

  // Dark matte arched wheel-well inner liners (eliminates any see-through daylight behind tires)
  const wheelWells = new THREE.Mesh(sculptedPack.wheelWellGeo, linerMat);
  bodyGroup.add(wheelWells);

  // Flat composite underbody pan + visible rear differential & twin halfshaft axles
  const underPan = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.72, 0.032, spec.length * 0.76), linerMat);
  underPan.position.set(0, 0.175, 0);
  bodyGroup.add(underPan);
  const diffGeo = buildRearDiffAndArms(spec.trackWidth);
  const diffMesh = new THREE.Mesh(diffGeo, brushedAlloyMat);
  diffMesh.position.set(0, 0.25, rearZ);
  detailGroup.add(diffMesh);
  disposables.push(diffGeo);

  // Recessed tinted glass cabin nestled inside the carved painted pillar frames
  const greenhouseMesh = new THREE.Mesh(sculptedPack.glassGeo, glassMat);
  greenhouseMesh.renderOrder = 2;
  bodyGroup.add(greenhouseMesh);

  // Surface-projected rubber window weatherstrip moldings & B-pillar blackout seals
  const windowTrimMesh = new THREE.Mesh(sculptedPack.windowTrimGeo, glossBlackMat);
  detailGroup.add(windowTrimMesh);

  // Newton-projected panel shutline seams hugging the exact SDF bodywork surface
  const shutlinesMesh = new THREE.Mesh(sculptedPack.seamGeo, trimBlackMat);
  detailGroup.add(shutlinesMesh);

  // Subtle shark-fin roof antenna
  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.11, 4), glossBlackMat);
  sharkFin.scale.set(0.42, 1, 1.85);
  const sfZ = carId === 'rx7' ? 0.56 : carId === 'r34' ? 0.66 : 0.72;
  sharkFin.position.set(0, sculptedPack.roofSurfaceY(0, sfZ) + 0.042, sfZ);
  bodyGroup.add(sharkFin);

  // --- 2. DETAILED RHD JAPANESE INTERIOR COCKPIT (in detailGroup for distance LOD) ---
  const cabinW = spec.width - 0.58;
  const floorTub = new THREE.Mesh(new THREE.BoxGeometry(cabinW, 0.08, 1.82), linerMat);
  floorTub.position.set(0, 0.53, 0.18);
  detailGroup.add(floorTub);

  // Sculpted inner door cards with armrests & lower speaker grilles (visible through clearer glass!)
  for (const side of [-1, 1] as const) {
    const dcGeo = buildDoorCard(side);
    const doorCard = new THREE.Mesh(dcGeo, leatherMat);
    doorCard.position.set(side * (cabinW * 0.48), 0.72, -0.04);
    detailGroup.add(doorCard);
    disposables.push(dcGeo);
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.022, 0.068), brushedAlloyMat);
    latch.position.set(side * (cabinW * 0.43), 0.77, -0.18);
    detailGroup.add(latch);
  }

  // Contoured dashboard cowl + driver RHD gauge cluster + triple auxiliary gauge pod
  const dashGeo = buildDashCowl(cabinW);
  const dash = new THREE.Mesh(dashGeo, leatherMat);
  dash.position.set(0, anc.winSillBase - 0.03, -0.50);
  detailGroup.add(dash);
  disposables.push(dashGeo);

  const gaugeCluster = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.14), dashGaugeMat);
  gaugeCluster.position.set(0.30, anc.winSillBase + 0.025, -0.285);
  detailGroup.add(gaugeCluster);

  const podGeo = buildTripleGaugePod();
  const gaugePod = new THREE.Mesh(podGeo, trimBlackMat);
  gaugePod.position.set(-0.04, anc.winSillBase + 0.065, -0.42);
  gaugePod.rotation.y = 0.24; // angled toward RHD driver
  detailGroup.add(gaugePod);
  disposables.push(podGeo);
  for (let gi = -1; gi <= 1; gi++) {
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.029, 14), dashGaugeMat);
    face.position.set(-0.04 + gi * 0.085, anc.winSillBase + 0.10, -0.382 + gi * -0.02);
    face.rotation.y = 0.24;
    detailGroup.add(face);
  }

  // Interior windshield-mounted rear-view mirror
  const rvmGeo = buildRearViewMirror();
  const rvm = new THREE.Mesh(rvmGeo, trimBlackMat);
  rvm.position.set(0, anc.roofTopY - 0.11, -0.26);
  detailGroup.add(rvm);
  disposables.push(rvmGeo);

  // Center console, pleated shift boot, weighted JDM knob & handbrake lever
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 1.02), leatherMat);
  consoleBox.position.set(0, 0.65, 0.0);
  detailGroup.add(consoleBox);
  const shiftBoot = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.09, 8), leatherMat);
  shiftBoot.position.set(0, 0.76, -0.16);
  detailGroup.add(shiftBoot);
  const shiftStick = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.2, 8), chromeMat);
  shiftStick.position.set(0, 0.81, -0.16);
  shiftStick.rotation.x = 0.12;
  const shiftKnob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 12), accentStitchMat);
  shiftKnob.position.set(0, 0.91, -0.145);
  detailGroup.add(shiftStick, shiftKnob);
  const handbrake = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.24, 8), chromeMat);
  handbrake.position.set(-0.072, 0.81, 0.14);
  handbrake.rotation.x = -0.58;
  detailGroup.add(handbrake);

  // Steering column shroud, stalks & drilled alloy pedal box (RHD = +X)
  const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.042, 0.28, 12), trimBlackMat);
  steerCol.rotation.x = Math.PI * 0.5 - 0.32;
  steerCol.position.set(0.30, anc.winSillBase + 0.015, -0.32);
  detailGroup.add(steerCol);
  for (const s of [-1, 1] as const) {
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0065, 0.10, 6), trimBlackMat);
    stalk.rotation.z = Math.PI / 2 + s * 0.18;
    stalk.position.set(0.30 + s * 0.075, anc.winSillBase + 0.03, -0.24);
    detailGroup.add(stalk);
  }
  for (const px of [0.22, 0.30, 0.38]) {
    const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.09, 0.014), brushedAlloyMat);
    pedal.position.set(px, 0.61, -0.44);
    pedal.rotation.x = -0.38;
    detailGroup.add(pedal);
  }

  // FUNCTIONAL 3-spoke deep-dish sport steering wheel (rotates cleanly around column axis!)
  const wheelMount = new THREE.Group();
  wheelMount.position.set(0.30, anc.winSillBase + 0.055, -0.185);
  wheelMount.rotation.x = -0.32;
  const steeringWheelSpin = new THREE.Group();
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.019, 10, 28), leatherMat);
  const swTopMark = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.042, 0.042), amberMat);
  swTopMark.position.y = 0.142;
  const swHub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.045, 14), trimBlackMat);
  swHub.rotation.x = Math.PI / 2;
  const swHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.05, 14), accentStitchMat);
  swHorn.rotation.x = Math.PI / 2;
  steeringWheelSpin.add(swRim, swTopMark, swHub, swHorn);
  for (const ang of [Math.PI, -Math.PI * 0.24, Math.PI * 0.24]) {
    const spk = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.118, 0.014), brushedAlloyMat);
    spk.position.set(Math.sin(ang) * 0.064, -Math.cos(ang) * 0.064, -0.008);
    spk.rotation.z = ang;
    steeringWheelSpin.add(spk);
  }
  wheelMount.add(steeringWheelSpin);
  detailGroup.add(wheelMount);

  // Bolstered sculpted motorsport bucket racing seats with rounded dual-slot headrests
  const seatShellGeo = buildBucketSeatShell();
  const headrestGeo = buildSculptedHeadrest();
  disposables.push(seatShellGeo, headrestGeo);
  for (const side of [-1, 1] as const) {
    const seat = new THREE.Group();
    const shell = new THREE.Mesh(seatShellGeo, leatherMat);
    const headrest = new THREE.Mesh(headrestGeo, leatherMat);
    headrest.position.set(0, 1.015, 0.365);
    headrest.rotation.x = -0.17;
    for (const hs of [-0.085, 0.085]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.34, 0.024), accentStitchMat);
      strap.position.set(hs, 0.87, 0.295);
      strap.rotation.x = -0.19;
      seat.add(strap);
    }
    seat.add(shell, headrest);
    seat.position.x = side * 0.305;
    seat.position.y = carId === 'rx7' ? -0.02 : 0.01;
    detailGroup.add(seat);
  }

  // Polished rear half roll-cage & rear strut tower brace visible through fastback glass
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(spec.width * 0.25, 0.02, 8, 20, Math.PI), chromeMat);
  hoop.position.set(0, 0.78, 0.64);
  detailGroup.add(hoop);
  for (const side of [-1, 1] as const) {
    const rearBar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.58, 8), chromeMat);
    rearBar.position.set(side * 0.25, 0.89, 0.88);
    rearBar.rotation.x = 0.72;
    detailGroup.add(rearBar);
  }
  const strutBrace = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, spec.width * 0.56, 8), accentStitchMat);
  strutBrace.rotation.z = Math.PI / 2;
  strutBrace.position.set(0, 0.81, rearZ - 0.12);
  detailGroup.add(strutBrace);

  // Dual curved aero front wipers, rear hatch wiper (RX-7 / AE86), and SDF-projected door handles
  const wiperGeo = buildCurvedWiperBlade();
  const handleGeo = buildCurvedDoorHandle();
  disposables.push(wiperGeo, handleGeo);
  for (const ox of [-0.26, 0.14]) {
    const wiper = new THREE.Mesh(wiperGeo, trimBlackMat);
    const wz = anc.hoodZRear - 0.06;
    wiper.position.set(ox, sculptedPack.bodySurfaceY(ox, wz) + 0.022, wz);
    wiper.rotation.y = 0.08;
    detailGroup.add(wiper);
  }
  if (anc.wiperRearPos) {
    const rearWiper = new THREE.Mesh(wiperGeo, trimBlackMat);
    rearWiper.scale.set(0.72, 0.85, 0.85);
    rearWiper.position.copy(anc.wiperRearPos);
    rearWiper.rotation.y = Math.PI - 0.22;
    rearWiper.rotation.x = 0.35;
    detailGroup.add(rearWiper);
  }
  for (const side of [-1, 1] as const) {
    const hPt = side === -1 ? anc.handleAnchorL : anc.handleAnchorR;
    const doorHandle = new THREE.Mesh(handleGeo, glossBlackMat);
    doorHandle.position.set(hPt.x + side * 0.008, hPt.y, hPt.z);
    detailGroup.add(doorHandle);
  }

  // --- 3. SCULPTED SIDE SKIRTS, REAR SPATS & FENDER SHARK-GILL VENTS ---
  const sharkGillGeo = buildFenderSharkGill();
  disposables.push(sharkGillGeo);
  for (const side of [-1, 1] as const) {
    const skirtGeo = buildSculptedSideSkirt(side, spec.wheelBase * 0.69);
    const skirt = new THREE.Mesh(skirtGeo, carbonMat);
    skirt.position.set(side * (spec.width * 0.495), 0.165, 0);
    skirt.castShadow = true;
    bodyGroup.add(skirt);
    disposables.push(skirtGeo);

    const spatGeo = buildRearCornerSpat(side);
    const rearSpat = new THREE.Mesh(spatGeo, carbonMat);
    rearSpat.position.set(side * (spec.width * 0.455), 0.175, halfL - 0.34);
    rearSpat.rotation.y = side * -0.16;
    bodyGroup.add(rearSpat);
    disposables.push(spatGeo);

    // Front fender shark-gill heat extractor vent behind front wheel arch
    const vAnchor = sculptedPack.projectToSurface(side * 1.05, 0.56, frontZ + 0.50);
    const ventFrame = new THREE.Mesh(sharkGillGeo, glossBlackMat);
    ventFrame.position.set(vAnchor.x + side * 0.004, vAnchor.y, vAnchor.z);
    ventFrame.rotation.z = side * 0.08;
    detailGroup.add(ventFrame);
    for (let k = -1; k <= 1; k++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, 0.17), carbonMat);
      slat.position.set(vAnchor.x + side * 0.01, vAnchor.y + k * 0.036, vAnchor.z);
      slat.rotation.x = 0.2;
      detailGroup.add(slat);
    }
  }

  // Contoured panda two-tone lower trim strips on AE86
  if (carId === 'ae86') {
    const claddingGeo = buildAe86LowerTrim(spec);
    const cladding = new THREE.Mesh(claddingGeo, trimBlackMat);
    bodyGroup.add(cladding);
    disposables.push(claddingGeo);
  }

  // --- 4. FLUSH RECESSED FRONT GRILLE, INTERCOOLER, CHARGE PIPES, BRAKE DUCTS & TOW HOOK ---
  const grilleGeo = buildFrontGrilleFrame(anc.grilleW * 1.9, anc.grilleH * 1.9);
  const grille = new THREE.Mesh(grilleGeo, trimBlackMat);
  // Recessed cleanly INSIDE the carved lower mouth cavity (+Z is inward!)
  grille.position.set(0, anc.grilleY, anc.grilleZ + 0.075);
  bodyGroup.add(grille);

  const intercoolerGeo = buildIntercoolerCore(anc.grilleW * 1.72, anc.grilleH * 1.56);
  const intercooler = new THREE.Mesh(intercoolerGeo, brushedAlloyMat);
  // Tucked realistically INSIDE the bumper behind the frame (+Z is inward!)
  intercooler.position.set(0, anc.grilleY, anc.grilleZ + 0.052);
  bodyGroup.add(intercooler);
  disposables.push(grilleGeo, intercoolerGeo);

  // Sleek horizontal upper grille slats (R34 / AE86)
  if (anc.hasUpperGrille) {
    const ugGeo = buildUpperGrilleSlats(anc.upperGrilleW, anc.upperGrilleH, carId === 'r34' ? 3 : 2);
    const ugMesh = new THREE.Mesh(ugGeo, glossBlackMat);
    ugMesh.position.set(0, anc.upperGrilleY, anc.upperGrilleZ + 0.025);
    bodyGroup.add(ugMesh);
    disposables.push(ugGeo);
    if (carId === 'r34') {
      // Iconic tiny red GT-R grille badge
      const badge = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.036, 0.016), caliperMat);
      badge.position.set(0.0, anc.upperGrilleY, anc.upperGrilleZ + 0.008);
      detailGroup.add(badge);
    }
  }

  // Recessed side brake cooling intakes + aero vanes + intercooler charge piping
  for (const side of [-1, 1] as const) {
    const sAnchor = side === -1 ? anc.sideVentPosL : anc.sideVentPosR;
    const intakeGeo = buildSideBrakeDuct(side);
    const intake = new THREE.Mesh(intakeGeo, trimBlackMat);
    intake.position.set(sAnchor.x, sAnchor.y, sAnchor.z + 0.048);
    intake.rotation.y = side * -0.22;
    bodyGroup.add(intake);
    disposables.push(intakeGeo);

    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.014, 0.065), carbonMat);
    vane.position.set(sAnchor.x, sAnchor.y, sAnchor.z + 0.032);
    vane.rotation.y = side * -0.22;
    bodyGroup.add(vane);

    const icPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.11, 12), chromeMat);
    icPipe.rotation.z = Math.PI / 2;
    icPipe.position.set(side * (anc.grilleW * 0.72), anc.grilleY, anc.grilleZ + 0.056);
    detailGroup.add(icPipe);
  }

  const towHookGeo = buildCurvedTowHook();
  const towHook = new THREE.Mesh(towHookGeo, caliperMat);
  towHook.rotation.y = Math.PI;
  const thZ = sculptedPack.projectToNose(-0.44, 0.25);
  towHook.position.set(-0.44, 0.25, thZ - 0.03);
  detailGroup.add(towHook);
  disposables.push(towHookGeo);

  // --- 5. SCULPTED REAR DIFFUSER, STRAKES & REFLECTORS ---
  const diffuserGeo = buildSculptedDiffuser(anc.diffuserW * 2.02);
  const diffuser = new THREE.Mesh(diffuserGeo, carbonMat);
  diffuser.position.set(0, 0.155, halfL - 0.085);
  diffuser.rotation.x = 0.08;
  bodyGroup.add(diffuser);
  const strakeGeo = buildDiffuserStrake();
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(strakeGeo, glossBlackMat);
    fin.position.set(i * (anc.diffuserW * 0.34), 0.145, halfL + 0.005);
    bodyGroup.add(fin);
  }
  disposables.push(diffuserGeo, strakeGeo);

  const reflectorGeo = buildRearReflectorBlade();
  disposables.push(reflectorGeo);
  for (const side of [-1, 1] as const) {
    const rx = side * (spec.width * 0.34);
    const rz = sculptedPack.projectToTail(rx, 0.31);
    const ref = new THREE.Mesh(reflectorGeo, brakeLightMat);
    ref.position.set(rx, 0.31, rz + 0.006);
    ref.rotation.y = side * -0.18;
    bodyGroup.add(ref);
  }

  // --- 6. SEAMLESS SDF-SCULPTED TEARDROP GANADOR AERO SIDE MIRRORS ---
  for (const side of [-1, 1] as const) {
    const mAnchor = side === -1 ? anc.mirrorAnchorL : anc.mirrorAnchorR;
    const mirrorGroup = new THREE.Group();
    const mirrorMesh = new THREE.Mesh(
      side === -1 ? sculptedPack.mirrorLGeo : sculptedPack.mirrorRGeo,
      bodyMaterial
    );
    mirrorMesh.castShadow = true;
    mirrorMesh.receiveShadow = true;
    const mGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.125, 0.052), chromeMat);
    mGlass.position.set(side * 0.108, anc.mirrorY + 0.036, 0.064);
    mirrorGroup.add(mirrorMesh, mGlass);
    mirrorGroup.position.set(mAnchor.x - side * 0.024, mAnchor.y - anc.mirrorY, mAnchor.z);
    bodyGroup.add(mirrorGroup);
  }

  // --- 7. FLUSH MULTI-LAYER LED PROJECTOR HEADLIGHTS ---
  const hlW = anc.lampFW * 1.9;
  const hlHousingGeo = buildSweptHeadlightHousing(hlW);
  const hlLensGeo = buildSweptHeadlightLens(hlW);
  disposables.push(hlHousingGeo, hlLensGeo);
  for (const side of [-1, 1] as const) {
    const pos = side === -1 ? anc.lampFPosL : anc.lampFPosR;
    const yaw = side * (carId === 'rx7' ? -0.24 : carId === 'r34' ? -0.18 : -0.12);
    const hlGrp = new THREE.Group();
    hlGrp.position.set(pos.x, pos.y, pos.z + 0.048);
    hlGrp.rotation.y = yaw;
    hlGrp.rotation.x = carId === 'rx7' ? 0.24 : 0.12;

    const housing = new THREE.Mesh(hlHousingGeo, glossBlackMat);
    hlGrp.add(housing);
    // Dual recessed LED projector barrels + angel-eye chrome bowls
    for (const px of [-0.072, 0.052]) {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.028, 0.042, 16), chromeMat);
      bowl.rotation.x = Math.PI / 2;
      bowl.position.set(px * side, 0.002, -0.046);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.048, 16), headlightMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(px * side, 0.002, -0.050);
      hlGrp.add(bowl, lens);
    }
    const drlGeo = buildHeadlightDrlTube(hlW, side);
    const drl = new THREE.Mesh(drlGeo, headlightMat);
    drl.position.z = 0.008;
    disposables.push(drlGeo);
    const amber = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.044, 0.03), amberMat);
    amber.position.set(side * (hlW * 0.38), 0, -0.054);
    const outerCover = new THREE.Mesh(hlLensGeo, lensClearMat);
    outerCover.position.set(0, 0, -0.068);
    outerCover.renderOrder = 3;
    hlGrp.add(drl, amber, outerCover);
    bodyGroup.add(hlGrp);
  }

  // Iconic yellow rally fog lights with dark stone-guard bezel on AE86
  if (carId === 'ae86') {
    const fogMat = new THREE.MeshStandardMaterial({ color: 0xffd22e, emissive: 0xffb800, emissiveIntensity: 1.55 });
    for (const side of [-1, 1] as const) {
      const fx = side * 0.32;
      const fz = sculptedPack.projectToNose(fx, 0.35);
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.045, 16), trimBlackMat);
      bezel.rotation.x = Math.PI / 2;
      bezel.position.set(fx, 0.35, fz - 0.004);
      const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.05, 16), fogMat);
      fog.rotation.x = Math.PI / 2;
      fog.position.set(fx, 0.35, fz - 0.008);
      bodyGroup.add(bezel, fog);
    }
    disposables.push(fogMat);
  }

  // --- 8. SIGNATURE CAR-SPECIFIC FLUSH TAILLIGHT ASSEMBLIES ---
  const tlY = anc.lampRY;
  if (carId === 'r34') {
    // Iconic BNR-34 GT-R quad-round afterburner taillights inside dark twin bezels
    const tailPanel = new THREE.Mesh(new THREE.BoxGeometry(anc.lampRW * 1.92, anc.lampRH * 1.65, 0.036), glossBlackMat);
    tailPanel.position.set(0, tlY, anc.lampRZ - 0.015);
    bodyGroup.add(tailPanel);
    for (const side of [-1, 1] as const) {
      const configs = [
        { ox: 0.44, r: 0.056, bezelR: 0.068 },
        { ox: 0.63, r: 0.068, bezelR: 0.080 },
      ];
      for (const cfg of configs) {
        const rz = sculptedPack.projectToTail(side * cfg.ox, tlY);
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(cfg.bezelR, cfg.bezelR, 0.038, 22), chromeMat);
        bezel.rotation.x = Math.PI / 2;
        bezel.position.set(side * cfg.ox, tlY, rz + 0.004);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(cfg.r - 0.008, 0.018, 12, 24), brakeLightMat);
        ring.position.set(side * cfg.ox, tlY, rz + 0.022);
        const amberDot = new THREE.Mesh(new THREE.CircleGeometry(cfg.r * 0.28, 12), amberMat);
        amberDot.position.set(side * cfg.ox, tlY, rz + 0.025);
        bodyGroup.add(bezel, ring, amberDot);
      }
    }
  } else if (carId === 'rx7') {
    // Iconic curved full-width smoked FD-3S blackout tail panel with glowing twin LED rings + central strip
    const barGeo = buildCurvedTaillightBar(anc.lampRW * 1.98, anc.lampRH * 1.95, 0.055);
    const bar = new THREE.Mesh(barGeo, glossBlackMat);
    bar.position.set(0, tlY, anc.lampRZ - 0.008);
    bodyGroup.add(bar);
    const centerBar = new THREE.Mesh(new THREE.BoxGeometry(anc.lampRW * 1.82, 0.012, 0.02), brakeLightMat);
    centerBar.position.set(0, tlY - 0.034, anc.lampRZ + 0.02);
    bodyGroup.add(centerBar);
    for (const side of [-1, 1] as const) {
      for (const offset of [0.36, 0.54]) {
        const rz = sculptedPack.projectToTail(side * offset, tlY);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.014, 12, 24), brakeLightMat);
        ring.position.set(side * offset, tlY + 0.008, rz + 0.022);
        ring.rotation.y = side * -0.14;
        bodyGroup.add(ring);
      }
    }
    const barCoverGeo = buildCurvedTaillightBar(anc.lampRW * 1.92, anc.lampRH * 1.75, 0.016);
    const barCover = new THREE.Mesh(barCoverGeo, lensClearMat);
    barCover.position.set(0, tlY, anc.lampRZ + 0.034);
    barCover.renderOrder = 3;
    bodyGroup.add(barCover);
    disposables.push(barGeo, barCoverGeo);
  } else {
    // Classic 80s AE86 Sprinter Trueno split horizontal tail panel + black center garnish
    const centerGarnish = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.03), glossBlackMat);
    centerGarnish.position.set(0, tlY, anc.lampRZ - 0.004);
    bodyGroup.add(centerGarnish);
    const aeBezelGeo = buildChamferedPlateFrame(0.50, 0.155);
    disposables.push(aeBezelGeo);
    for (const side of [-1, 1] as const) {
      const rx = side * 0.44;
      const rz = sculptedPack.projectToTail(rx, tlY);
      const bezel = new THREE.Mesh(aeBezelGeo, glossBlackMat);
      bezel.position.set(rx, tlY, rz - 0.008);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.115, 0.034), brakeLightMat);
      tail.position.set(rx, tlY, rz + 0.006);
      const tAmber = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.044, 0.04), amberMat);
      tAmber.position.set(side * 0.59, tlY - 0.03, rz + 0.01);
      bodyGroup.add(bezel, tail, tAmber);
    }
  }

  // Reverse lights nestled cleanly into rear tail bay
  for (const side of [-1, 1] as const) {
    const revX = side * 0.21;
    const revZ = sculptedPack.projectToTail(revX, tlY - 0.04);
    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.044, 0.028), reverseLightMat);
    rev.position.set(revX, tlY - 0.04, revZ + 0.024);
    bodyGroup.add(rev);
  }

  // Japanese license plates (front offset JDM touge mount & recessed rear alcove)
  const plateGeo = new THREE.BoxGeometry(0.39, 0.185, 0.016);
  const plateFrameGeo = buildChamferedPlateFrame(0.42, 0.21);
  const rearPlate = new THREE.Mesh(plateGeo, plateMat);
  rearPlate.position.set(0, anc.plateY, anc.rearPlateZ + 0.012);
  const rearFrame = new THREE.Mesh(plateFrameGeo, glossBlackMat);
  rearFrame.position.set(0, anc.plateY, anc.rearPlateZ + 0.005);
  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.position.copy(anc.frontPlatePos);
  const frontFrame = new THREE.Mesh(plateFrameGeo, glossBlackMat);
  frontFrame.position.set(anc.frontPlatePos.x, anc.frontPlatePos.y, anc.frontPlatePos.z + 0.007);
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

  const carVolumetrics = createCarVolumetricLights(halfL, spec.width, anc.lampFY, tlY);
  bodyGroup.add(carVolumetrics.group);
  disposables.push(carVolumetrics);

  // --- 9. SWAPPABLE SCULPTED AERO PARTS ---

  // A. HOODS (stock / curved carbon / vented carbon with dual heat extractors + scoop)
  const hoodStock = new THREE.Group();
  const hoodGeo = buildSculptedHoodPanel(carId, spec);
  {
    const hp = hoodGeo.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      const hx = hp.getX(i);
      const hz = hp.getZ(i);
      hp.setY(i, sculptedPack.bodySurfaceY(hx, hz) + 0.011);
    }
    hp.needsUpdate = true;
    hoodGeo.computeVertexNormals();
  }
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
    const vy = sculptedPack.bodySurfaceY(vx, vz) + 0.02;
    const vent = new THREE.Mesh(hoodVentGeo, glossBlackMat);
    vent.position.set(vx, vy, vz);
    vent.rotation.x = 0.22;
    vent.rotation.y = side * -0.1;
    hoodVented.add(vent);
  }
  const scZ = -halfL + 0.94;
  const scY = sculptedPack.bodySurfaceY(0, scZ) + 0.01;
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

  // B. WINGS (distinct car-specific stock spoiler / sculpted ducktail / airfoil swan-neck GT wing)
  const wingZ = halfL - 0.32;
  const wingBaseY = sculptedPack.bodySurfaceY(0, wingZ);

  const wingStock = new THREE.Group();
  const stockWingGeo = buildStockCarWing(carId, spec);
  if (stockWingGeo) {
    stockWingGeo.translate(0, wingBaseY - 0.01, wingZ);
    const stockWingMesh = new THREE.Mesh(stockWingGeo, carId === 'ae86' ? trimBlackMat : bodyMaterial);
    stockWingMesh.castShadow = true;
    wingStock.add(stockWingMesh);
    disposables.push(stockWingGeo);
  }

  const wingDucktail = new THREE.Group();
  const duckGeo = buildSculptedDucktail(spec);
  duckGeo.translate(0, wingBaseY - 0.01, wingZ - 0.04);
  const duckMesh = new THREE.Mesh(duckGeo, bodyMaterial);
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
    rod.position.set(side * 0.36, 0.25, -halfL - 0.1);
    rod.rotation.x = 0.38;
    splitRace.add(rod);
    const canardGeo = buildDivePlaneCanard(side);
    const canard = new THREE.Mesh(canardGeo, carbonMat);
    canard.position.set(side * (spec.width * 0.45), 0.32, -halfL + 0.14);
    canard.rotation.z = side * 0.28;
    canard.castShadow = true;
    splitRace.add(canard);
    disposables.push(canardGeo);
  }
  bodyGroup.add(splitStreet, splitRace);
  const splitterGroups = { street: splitStreet, race: splitRace };
  disposables.push(sLipGeo, rLipGeo);

  // D. HOLLOW ROLLED-LIP BURNT-TITANIUM EXHAUSTS (twin / quad / blast pipes)
  const exhaustTipGeos: THREE.BufferGeometry[] = [];
  const makePipe = (x: number, y: number, z: number, len: number, r: number, pitch = 0) => {
    const grp = new THREE.Group();
    const tipGeo = buildHollowExhaustTip(r, len);
    exhaustTipGeos.push(tipGeo);
    const outer = new THREE.Mesh(tipGeo, titaniumExhaustMat);
    outer.rotation.x = pitch;
    const innerDark = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.04, 14), linerMat);
    innerDark.rotation.x = Math.PI / 2 + pitch;
    innerDark.position.set(0, Math.sin(pitch) * (len * 0.2), -len * 0.18);
    grp.add(outer, innerDark);
    grp.position.set(x, y, z);
    return grp;
  };
  const exTwin = new THREE.Group();
  exTwin.add(makePipe(-0.46, 0.22, halfL + 0.03, 0.24, 0.064), makePipe(0.46, 0.22, halfL + 0.03, 0.24, 0.064));

  const exQuad = new THREE.Group();
  exQuad.add(
    makePipe(-0.56, 0.22, halfL + 0.03, 0.22, 0.048),
    makePipe(-0.42, 0.22, halfL + 0.03, 0.22, 0.048),
    makePipe(0.42, 0.22, halfL + 0.03, 0.22, 0.048),
    makePipe(0.56, 0.22, halfL + 0.03, 0.22, 0.048)
  );

  const exBlast = new THREE.Group();
  exBlast.add(
    makePipe(-0.45, 0.34, halfL + 0.19, 0.62, 0.05, -0.34),
    makePipe(-0.33, 0.34, halfL + 0.19, 0.62, 0.05, -0.34)
  );
  bodyGroup.add(exTwin, exQuad, exBlast);
  const exhaustGroups = { twin: exTwin, quad: exQuad, blast: exBlast };
  disposables.push(...exhaustTipGeos);

  // Exhaust flame cones
  const flameCones: THREE.Mesh[] = [];
  const flameGeo = new THREE.ConeGeometry(0.082, 0.6, 10);
  flameGeo.rotateX(Math.PI / 2);
  for (const fx of [-0.46, 0.46]) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.22, halfL + 0.35);
    bodyGroup.add(flame);
    flameCones.push(flame);
  }
  disposables.push(flameGeo);

  // --- 10. STAGGERED JDM WHEELS, 2-PIECE RIVETED ALLOYS, ROTOR HATS, 6-PISTON CALIPERS & STRUTS ---
  const wheels: CarRig['wheels'] = [];
  const wheelRimGroups: { style: WheelStyle; mesh: THREE.Group }[][] = [];
  const frontTireW = carId === 'ae86' ? 0.23 : 0.255;
  const rearTireW = carId === 'ae86' ? 0.255 : 0.295;
  const tireGeoFront = buildGroovedTireGeometry(wheelRadius, frontTireW);
  const tireGeoRear = buildGroovedTireGeometry(wheelRadius, rearTireW);
  const rimBarrelGeoF = new THREE.CylinderGeometry(wheelRadius * 0.725, wheelRadius * 0.725, frontTireW * 0.88, 40, 1, true).rotateZ(Math.PI / 2);
  const rimBarrelGeoR = new THREE.CylinderGeometry(wheelRadius * 0.725, wheelRadius * 0.725, rearTireW * 0.88, 40, 1, true).rotateZ(Math.PI / 2);
  const rimLipGeo = new THREE.TorusGeometry(wheelRadius * 0.718, 0.017, 12, 44).rotateY(Math.PI / 2);
  const valveGeo = new THREE.CylinderGeometry(0.006, 0.007, 0.028, 8);
  const discGeo = new THREE.CylinderGeometry(wheelRadius * 0.59, wheelRadius * 0.59, 0.036, 36).rotateZ(Math.PI / 2);
  const rotorHatGeo = buildRotorHatGeometry(wheelRadius);
  const calGeo = buildDetailedCaliper(wheelRadius);
  const strutGeoL = buildSuspensionStrut(wheelRadius, -1);
  const strutGeoR = buildSuspensionStrut(wheelRadius, 1);

  const sharedWheelGeos = {
    spoke5: buildConcaveSpoke(wheelRadius, 0.056, 0.044),
    spokeY: buildConcaveSpoke(wheelRadius, 0.032, 0.022),
    lug: new THREE.CylinderGeometry(0.011, 0.011, 0.036, 6).rotateZ(Math.PI / 2),
    hubCap: new THREE.CylinderGeometry(wheelRadius * 0.145, wheelRadius * 0.155, 0.075, 18),
    hubLogo: new THREE.CylinderGeometry(wheelRadius * 0.095, wheelRadius * 0.095, 0.082, 16),
    rivets: buildWheelLipRivets(wheelRadius, 20),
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
    tireGeoFront, tireGeoRear, rimBarrelGeoF, rimBarrelGeoR, rimLipGeo, valveGeo,
    discGeo, rotorHatGeo, calGeo, strutGeoL, strutGeoR,
    sharedWheelGeos.spoke5, sharedWheelGeos.spokeY, sharedWheelGeos.lug,
    sharedWheelGeos.hubCap, sharedWheelGeos.hubLogo, sharedWheelGeos.rivets,
    sharedWheelGeos.tfDisc, sharedWheelGeos.tfRing, sharedWheelGeos.tfFin,
    tirePatchGeo, tirePatchMat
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
    const tireW = wp.isFront ? frontTireW : rearTireW;
    const knuckle = new THREE.Group();
    const restPos = new THREE.Vector3(wp.x, wheelRadius, wp.z);
    knuckle.position.copy(restPos);

    // Non-spinning sculpted 6-piston monoblock red caliper + suspension wishbone/coilover strut
    const caliper = new THREE.Mesh(calGeo, caliperMat);
    caliper.position.set(wp.side * 0.02, 0, 0);
    if (!wp.isFront) caliper.rotation.x = Math.PI;
    const strut = new THREE.Mesh(wp.side === -1 ? strutGeoL : strutGeoR, brushedAlloyMat);
    knuckle.add(caliper, strut);

    const spinner = new THREE.Group();
    const tire = new THREE.Mesh(wp.isFront ? tireGeoFront : tireGeoRear, tireMat);
    tire.castShadow = true;
    spinner.add(tire);

    const rimBarrel = new THREE.Mesh(wp.isFront ? rimBarrelGeoF : rimBarrelGeoR, rimMaterial);
    spinner.add(rimBarrel);

    // Polished machined stepped outer rim lip + chrome valve stem
    const rimLip = new THREE.Mesh(rimLipGeo, chromeMat);
    rimLip.position.x = wp.side * (tireW * 0.425);
    const valve = new THREE.Mesh(valveGeo, chromeMat);
    valve.position.set(wp.side * (tireW * 0.39), wheelRadius * 0.688, 0);
    spinner.add(rimLip, valve);

    // 2-piece brake assembly: slotted/drilled steel rotor + stepped anodized aluminum center hat
    const disc = new THREE.Mesh(discGeo, brakeDiscMats[wi]);
    disc.position.x = wp.side * 0.02;
    const hat = new THREE.Mesh(rotorHatGeo, rotorHatMat);
    hat.position.x = wp.side * 0.02;
    if (wp.side === -1) hat.rotation.y = Math.PI;
    spinner.add(disc, hat);

    // Build all 3 concave wheel spoke styles per wheel for instant live switching
    const styles: { style: WheelStyle; mesh: THREE.Group }[] = [];
    for (const style of ['5spoke', 'mesh', 'turbofan'] as WheelStyle[]) {
      const sp = makeWheelSpokes(style, rimMaterial, chromeMat, trimBlackMat, wheelRadius, sharedWheelGeos);
      sp.position.x = wp.side * (tireW * 0.31);
      if (wp.side === -1) sp.rotation.y = Math.PI;
      spinner.add(sp);
      styles.push({ style, mesh: sp });
    }
    wheelRimGroups.push(styles);

    knuckle.add(spinner);
    root.add(knuckle);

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
      tuning.paintFinish === 'carbon' || tuning.paintFinish === 'forged' ? 1.0 : 0.34,
      tuning.paintFinish === 'carbon' || tuning.paintFinish === 'forged' ? 1.0 : 0.34
    );
    bodyMaterial.roughnessMap = currentBodyRoughness;
    bodyMaterial.clearcoatNormalMap = currentClearcoatNormal;
    bodyMaterial.clearcoatNormalScale.set(
      tuning.paintFinish === 'matte' ? 0.05 : 0.13,
      tuning.paintFinish === 'matte' ? 0.05 : 0.13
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

    // Clearer realistic automotive window tints so detailed cockpit & steering wheel remain visible
    if (tuning.windowTint === 'light') {
      glassMat.color.setHex(0x2c3c50);
      glassMat.opacity = 0.22;
    } else if (tuning.windowTint === 'amber') {
      glassMat.color.setHex(0x52361a);
      glassMat.opacity = 0.34;
    } else {
      glassMat.color.setHex(0x0c131d);
      glassMat.opacity = 0.39;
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
      brakeLightMat.emissiveIntensity = braking ? 3.4 : (0.68 + nightMode * 0.72);
      reverseLightMat.emissiveIntensity = reversing ? 2.8 : 0;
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
      // Functional steering wheel rotation synced cleanly to front-wheel steer angle
      steeringWheelSpin.rotation.z = steerAngle * 2.6;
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
    setWetness: (wetness) => {
      if (bodyMaterial.userData.uCarWetness) {
        bodyMaterial.userData.uCarWetness.value = Math.min(1, Math.max(0, wetness));
      }
    },
    setLodDistance: (distMeters) => {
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
          if (g && !g.userData?.cached && !disposedGeos.has(g)) {
            disposedGeos.add(g);
            g.dispose();
          }
        }
      });
    },
  };
}
