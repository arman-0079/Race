import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';
import { createBodyFinishPBRMaps, createBodyLiveryTexture, getFinishMaterialProps } from './liveries';
import { CAR_SPECS, type CarId, type CarSpec, type TuningConfig, type WheelStyle } from './types';
import { createCarVolumetricLights } from './volumetrics';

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
  flameCones: THREE.Mesh[];
  spec: CarSpec;
  applyTuning: (tuning: TuningConfig, maxAnisotropy: number) => void;
  setLights: (braking: boolean, reversing: boolean, nightMode: number) => void;
  updateVolumetrics: (elapsedTime: number, braking: boolean, nightFactor: number, isNitro: boolean) => void;
  setExhaustFlames: (intensity: number, isNitro: boolean) => void;
  updateWheels: (steerAngle: number, spinDelta: number, camberDeg: number, rideHeight: number) => void;
  dispose: () => void;
}

const RIM_COLORS: Record<TuningConfig['rimFinish'], { color: number; metalness: number; roughness: number }> = {
  silver: { color: 0xd8dee6, metalness: 0.92, roughness: 0.18 },
  bronze: { color: 0x9b7248, metalness: 0.85, roughness: 0.28 },
  gold: { color: 0xd4a438, metalness: 0.9, roughness: 0.22 },
  gunmetal: { color: 0x3b424d, metalness: 0.85, roughness: 0.3 },
  white: { color: 0xeef1f5, metalness: 0.18, roughness: 0.32 },
};

function makeWheelSpokes(
  style: WheelStyle,
  rimMat: THREE.MeshStandardMaterial,
  chromeMat: THREE.MeshStandardMaterial,
  darkMat: THREE.MeshStandardMaterial,
  radius: number
): THREE.Group {
  const g = new THREE.Group();

  // Center hub cap + 5 machined lug nuts for authentic automotive close-up fidelity
  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.145, radius * 0.155, 0.085, 16), darkMat);
  hubCap.rotation.z = Math.PI / 2;
  hubCap.position.x = 0.032;
  g.add(hubCap);

  const hubLogo = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.095, radius * 0.095, 0.09, 14), chromeMat);
  hubLogo.rotation.z = Math.PI / 2;
  hubLogo.position.x = 0.034;
  g.add(hubLogo);

  const lugGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.04, 6);
  lugGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, chromeMat);
    lug.position.set(0.068, Math.cos(a) * radius * 0.195, Math.sin(a) * radius * 0.195);
    g.add(lug);
  }

  if (style === 'turbofan') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.72, radius * 0.72, 0.055, 24), rimMat);
    disc.rotation.z = Math.PI / 2;
    g.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.56, 0.018, 8, 24), darkMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = 0.045;
    g.add(ring);
    const finGeo = new THREE.BoxGeometry(0.065, 0.018, radius * 0.56);
    for (let i = 0; i < 16; i++) {
      const fin = new THREE.Mesh(finGeo, darkMat);
      const a = (i / 16) * Math.PI * 2;
      fin.position.set(0.042, Math.cos(a) * radius * 0.36, Math.sin(a) * radius * 0.36);
      fin.rotation.x = a + 0.34;
      g.add(fin);
    }
  } else if (style === 'mesh') {
    // Motorsport split Y-spoke geometry (BBS / Work Meister inspired)
    const spokeGeo = new THREE.BoxGeometry(0.048, radius * 0.54, 0.024);
    for (let i = 0; i < 7; i++) {
      const baseA = (i / 7) * Math.PI * 2;
      for (const s of [-1, 1] as const) {
        const sp = new THREE.Mesh(spokeGeo, rimMat);
        const a = baseA + s * 0.11;
        sp.position.set(0.042, Math.cos(a) * radius * 0.42, Math.sin(a) * radius * 0.42);
        sp.rotation.x = baseA + s * 0.24;
        g.add(sp);
      }
    }
  } else {
    // Deep concave sculpted 5-spoke (TE37 inspired)
    const spokeGeo = new THREE.BoxGeometry(0.056, radius * 0.62, 0.068);
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(spokeGeo, rimMat);
      const a = (i / 5) * Math.PI * 2;
      s.position.set(0.036, Math.cos(a) * radius * 0.38, Math.sin(a) * radius * 0.38);
      s.rotation.x = a;
      s.rotation.z = -0.14;
      g.add(s);
    }
  }
  return g;
}

/** Builds a realistic rounded tire profile with sidewall bulge & rim-protector bead lip */
function buildTireGeometry(radius: number, width = 0.275): THREE.LatheGeometry {
  const hw = width * 0.5;
  const rInner = radius * 0.695;
  const rRimLip = radius * 0.725;
  const rShoulder = radius * 0.965;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rInner, -hw * 0.88),
    new THREE.Vector2(rRimLip, -hw * 0.96),
    new THREE.Vector2(radius * 0.86, -hw * 1.03),
    new THREE.Vector2(rShoulder, -hw * 0.92),
    new THREE.Vector2(radius, -hw * 0.74),
    new THREE.Vector2(radius, hw * 0.74),
    new THREE.Vector2(rShoulder, hw * 0.92),
    new THREE.Vector2(radius * 0.86, hw * 1.03),
    new THREE.Vector2(rRimLip, hw * 0.96),
    new THREE.Vector2(rInner, hw * 0.88),
  ];
  const geo = new THREE.LatheGeometry(pts, 32);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildExtrudedProfile(points: [number, number][], width: number, bevel = 0.06): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  // Center along Z, then rotate so profile length runs along -Z/+Z (forward = -Z in Three.js)
  geo.translate(0, 0, -width / 2);
  geo.rotateY(Math.PI / 2);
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
  root.add(bodyGroup);

  const disposables: { dispose: () => void }[] = [];
  let currentLiveryTex: THREE.CanvasTexture | null = null;
  let currentBodyNormal: THREE.CanvasTexture | null = null;
  let currentBodyRoughness: THREE.CanvasTexture | null = null;
  let currentClearcoatNormal: THREE.CanvasTexture | null = null;

  // Core PBR Materials
  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.72,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    clearcoatNormalScale: new THREE.Vector2(0.14, 0.14),
    envMapIntensity: 1.5,
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    map: textures.carbonMap,
    normalMap: textures.carbonNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: textures.carbonRoughness,
    color: 0x3b404c,
    roughness: 1.0,
    metalness: 0.28,
    clearcoat: 0.94,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.35,
  });
  const trimBlackMat = new THREE.MeshStandardMaterial({
    color: 0x14171d,
    roughness: 0.58,
    metalness: 0.24,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xedf2f8,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.22, 0.22),
    metalness: 0.98,
    roughness: 0.11,
    envMapIntensity: 1.55,
  });
  const titaniumExhaustMat = new THREE.MeshPhysicalMaterial({
    color: 0xc2ccd9,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    metalness: 0.96,
    roughness: 0.16,
    anisotropy: 0.7,
    iridescence: 0.95,
    iridescenceIOR: 1.65,
    envMapIntensity: 1.45,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x121924,
    metalness: 0.08,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    ior: 1.52,
    reflectivity: 0.95,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    envMapIntensity: 1.75,
  });
  const lensClearMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f8ff,
    metalness: 0.0,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.56,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    envMapIntensity: 1.6,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    map: textures.leatherMap,
    normalMap: textures.leatherNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.leatherRoughness,
    color: 0x26282e,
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
    roughness: 0.18,
  });
  const rimMaterial = new THREE.MeshStandardMaterial({
    color: 0x9b7248,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    metalness: 0.88,
    roughness: 0.22,
    envMapIntensity: 1.4,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    map: textures.tireTreadMap,
    normalMap: textures.tireTreadNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.tireTreadRoughness,
    color: 0x22252b,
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
    envMapIntensity: 1.3,
  });
  const caliperMat = new THREE.MeshPhysicalMaterial({
    color: 0xd92626,
    roughness: 0.26,
    metalness: 0.42,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8ff,
    emissive: 0xdceeff,
    emissiveIntensity: 2.4,
    roughness: 0.08,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x5c0c10,
    emissive: 0xff1e27,
    emissiveIntensity: 1.3,
    roughness: 0.16,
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
    bodyMaterial, carbonMat, trimBlackMat, chromeMat, titaniumExhaustMat,
    glassMat, lensClearMat, leatherMat, accentStitchMat, dashGaugeMat, amberMat,
    rimMaterial, tireMat, brakeDiscMat, caliperMat,
    headlightMat, brakeLightMat, reverseLightMat, plateMat, flameMat
  );

  // Body silhouette profile points [z_in_shape (+ = front), y]
  // Note: after rotateY(Math.PI/2), shape +X maps to -Z (forward)!
  const halfL = spec.length * 0.5;
  const bodyProfile: [number, number][] =
    carId === 'rx7'
      ? [
          [-halfL + 0.08, 0.28],
          [-halfL + 0.02, 0.62],
          [-halfL + 0.18, 0.78],
          [-0.65, 0.86],
          [0.9, 0.82],
          [halfL - 0.15, 0.54],
          [halfL - 0.02, 0.34],
          [halfL - 0.16, 0.22],
          [-halfL + 0.22, 0.22],
        ]
      : carId === 'r34'
      ? [
          [-halfL + 0.08, 0.28],
          [-halfL + 0.04, 0.74],
          [-halfL + 0.22, 0.9],
          [-0.75, 0.94],
          [1.05, 0.9],
          [halfL - 0.1, 0.72],
          [halfL - 0.02, 0.32],
          [halfL - 0.15, 0.22],
          [-halfL + 0.2, 0.22],
        ]
      : [
          [-halfL + 0.06, 0.28],
          [-halfL + 0.02, 0.72],
          [-halfL + 0.25, 0.85],
          [-0.55, 0.88],
          [0.92, 0.83],
          [halfL - 0.08, 0.66],
          [halfL - 0.02, 0.32],
          [halfL - 0.15, 0.22],
          [-halfL + 0.2, 0.22],
        ];

  const mainBodyGeo = buildExtrudedProfile(bodyProfile, spec.width - 0.18, 0.08);
  const mainBody = new THREE.Mesh(mainBodyGeo, bodyMaterial);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  bodyGroup.add(mainBody);
  disposables.push(mainBodyGeo);

  // Cabin greenhouse
  const cabinProfile: [number, number][] =
    carId === 'rx7'
      ? [
          [-1.32, 0.76],
          [-0.78, 1.15],
          [0.24, 1.17],
          [0.86, 0.78],
        ]
      : carId === 'r34'
      ? [
          [-1.38, 0.85],
          [-0.86, 1.28],
          [0.36, 1.28],
          [0.96, 0.85],
        ]
      : [
          [-1.62, 0.79],
          [-1.08, 1.26],
          [0.25, 1.26],
          [0.82, 0.8],
        ];
  const cabinGeo = buildExtrudedProfile(cabinProfile, spec.width - 0.44, 0.06);
  const cabinMesh = new THREE.Mesh(cabinGeo, glassMat);
  cabinMesh.renderOrder = 2;
  bodyGroup.add(cabinMesh);
  disposables.push(cabinGeo);

  // --- DETAILED VISIBLE RHD JAPANESE INTERIOR COCKPIT ---
  const interiorGroup = new THREE.Group();
  const floorTub = new THREE.Mesh(new THREE.BoxGeometry(spec.width - 0.56, 0.1, 1.85), trimBlackMat);
  floorTub.position.set(0, 0.56, 0.18);
  interiorGroup.add(floorTub);

  // Sculpted leather dashboard cowl + illuminated gauge cluster (RHD right-hand drive!)
  const dash = new THREE.Mesh(new THREE.BoxGeometry(spec.width - 0.56, 0.26, 0.42), leatherMat);
  dash.position.set(0, 0.84, -0.52);
  interiorGroup.add(dash);
  const gaugeCluster = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.15), dashGaugeMat);
  gaugeCluster.position.set(0.32, 0.87, -0.305);
  interiorGroup.add(gaugeCluster);

  // Center console, screen, manual shifter & drift handbrake
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 1.05), leatherMat);
  consoleBox.position.set(0, 0.68, -0.02);
  interiorGroup.add(consoleBox);
  const shiftStick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.2, 8), chromeMat);
  shiftStick.position.set(0, 0.84, -0.18);
  shiftStick.rotation.x = 0.12;
  const shiftKnob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), accentStitchMat);
  shiftKnob.position.set(0, 0.94, -0.165);
  interiorGroup.add(shiftStick, shiftKnob);
  const handbrake = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.24, 8), chromeMat);
  handbrake.position.set(-0.075, 0.84, 0.12);
  handbrake.rotation.x = -0.58;
  interiorGroup.add(handbrake);

  // 3-spoke sport steering wheel with top amber drift centering stripe (RHD side = +X)
  const wheelGrp = new THREE.Group();
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.02, 8, 22), leatherMat);
  const swTopMark = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.044, 0.044), amberMat);
  swTopMark.position.y = 0.145;
  const swHub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.045, 10), trimBlackMat);
  swHub.rotation.x = Math.PI / 2;
  wheelGrp.add(swRim, swTopMark, swHub);
  for (const ang of [Math.PI, -Math.PI * 0.22, Math.PI * 0.22]) {
    const spk = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.12, 0.018), chromeMat);
    spk.position.set(Math.sin(ang) * 0.068, -Math.cos(ang) * 0.068, 0);
    spk.rotation.z = ang;
    wheelGrp.add(spk);
  }
  wheelGrp.position.set(0.32, 0.92, -0.2);
  wheelGrp.rotation.x = -0.32;
  interiorGroup.add(wheelGrp);

  // Twin bolstered leather bucket racing seats with contrast shoulder accent
  for (const side of [-1, 1] as const) {
    const seat = new THREE.Group();
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.44), leatherMat);
    cushion.position.set(0, 0.62, 0.14);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.48, 0.1), leatherMat);
    back.position.set(0, 0.88, 0.34);
    back.rotation.x = -0.18;
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.09), accentStitchMat);
    headrest.position.set(0, 1.13, 0.38);
    seat.add(cushion, back, headrest);
    seat.position.x = side * 0.33;
    interiorGroup.add(seat);
  }

  // Half roll-cage visible cleanly through rear glass
  const cageMat = chromeMat;
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(spec.width * 0.27, 0.022, 8, 18, Math.PI), cageMat);
  hoop.position.set(0, 0.82, 0.68);
  interiorGroup.add(hoop);
  for (const side of [-1, 1] as const) {
    const rearBar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.62, 8), cageMat);
    rearBar.position.set(side * 0.28, 0.94, 0.92);
    rearBar.rotation.x = 0.72;
    interiorGroup.add(rearBar);
  }

  // Interior rearview mirror
  const intMirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.055, 0.03), trimBlackMat);
  intMirror.position.set(0, carId === 'rx7' ? 1.1 : 1.2, -0.34);
  interiorGroup.add(intMirror);
  bodyGroup.add(interiorGroup);

  // Roof cap painted matching body + aero shark-fin antenna + A/B/C pillars
  const roofW = spec.width - 0.5;
  const roofL = carId === 'rx7' ? 1.05 : carId === 'r34' ? 1.22 : 1.32;
  const roofY = carId === 'rx7' ? 1.19 : 1.3;
  const roofZ = carId === 'rx7' ? 0.25 : carId === 'r34' ? 0.22 : 0.36;
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.075, roofL), bodyMaterial);
  roofCap.position.set(0, roofY, roofZ);
  roofCap.castShadow = true;
  bodyGroup.add(roofCap);

  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.14, 4), bodyMaterial);
  sharkFin.scale.set(0.55, 1, 1.8);
  sharkFin.position.set(0, roofY + 0.065, roofZ + roofL * 0.36);
  bodyGroup.add(sharkFin);

  // Slim dark painted A-pillars framing windshield for realistic glass transition
  for (const side of [-1, 1] as const) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.54, 0.055), trimBlackMat);
    aPillar.position.set(side * (spec.width * 0.5 - 0.22), roofY - 0.19, roofZ - roofL * 0.5 - 0.12);
    aPillar.rotation.x = 0.72;
    bodyGroup.add(aPillar);
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.42, 0.06), trimBlackMat);
    bPillar.position.set(side * (spec.width * 0.5 - 0.21), roofY - 0.18, roofZ + 0.08);
    bodyGroup.add(bPillar);
  }

  // Dual windshield wipers
  for (const ox of [-0.28, 0.16]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.018, 0.022), trimBlackMat);
    wiper.position.set(ox, 0.85, -0.78);
    wiper.rotation.y = 0.08;
    bodyGroup.add(wiper);
  }

  const wheelRadius = carId === 'r34' ? 0.355 : carId === 'rx7' ? 0.34 : 0.315;
  const frontZ = -spec.wheelBase * 0.5;
  const rearZ = spec.wheelBase * 0.5;

  // Lower dark aero skirt / side skirts + rear aero winglets + flush door handles
  const sideSkirtGeo = new THREE.BoxGeometry(spec.width + 0.04, 0.13, spec.wheelBase * 0.78);
  const sideSkirt = new THREE.Mesh(sideSkirtGeo, trimBlackMat);
  sideSkirt.position.set(0, 0.22, 0);
  bodyGroup.add(sideSkirt);
  disposables.push(sideSkirtGeo);

  for (const side of [-1, 1] as const) {
    const skirtFin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.22), carbonMat);
    skirtFin.position.set(side * (spec.width * 0.5 + 0.03), 0.26, rearZ - 0.46);
    bodyGroup.add(skirtFin);

    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.036, 0.16), trimBlackMat);
    doorHandle.position.set(side * (spec.width * 0.5 - 0.01), 0.76, 0.34);
    bodyGroup.add(doorHandle);
  }

  // Panda two-tone lower cladding accent on AE86
  if (carId === 'ae86') {
    const cladding = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width + 0.04, 0.22, spec.length * 0.94),
      trimBlackMat
    );
    cladding.position.set(0, 0.33, 0);
    bodyGroup.add(cladding);
  }

  // Sculpted widebody fender flares (all 4 corners!)
  const flareGeo = new THREE.CylinderGeometry(wheelRadius + 0.115, wheelRadius + 0.115, 0.28, 24, 1, false, 0, Math.PI);
  flareGeo.rotateZ(Math.PI / 2);
  disposables.push(flareGeo);

  for (const wz of [frontZ, rearZ]) {
    for (const side of [-1, 1] as const) {
      const flare = new THREE.Mesh(flareGeo, bodyMaterial);
      flare.position.set(side * (spec.width * 0.5 - 0.11), wheelRadius + 0.04, wz);
      flare.castShadow = true;
      bodyGroup.add(flare);
      // Dark wheel well liner
      const well = new THREE.Mesh(
        new THREE.CylinderGeometry(wheelRadius + 0.055, wheelRadius + 0.055, 0.36, 18),
        trimBlackMat
      );
      well.rotation.z = Math.PI / 2;
      well.position.set(side * (spec.width * 0.5 - 0.22), wheelRadius + 0.03, wz);
      bodyGroup.add(well);
    }
  }

  // Front intercooler grille opening + aluminum radiator core + piping + red tow hook
  const grilleW = spec.width * 0.54;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(grilleW, 0.23, 0.09), trimBlackMat);
  grille.position.set(0, 0.34, -halfL - 0.03);
  bodyGroup.add(grille);
  const intercooler = new THREE.Mesh(new THREE.BoxGeometry(grilleW * 0.84, 0.17, 0.065), chromeMat);
  intercooler.position.set(0, 0.34, -halfL - 0.042);
  bodyGroup.add(intercooler);
  for (const side of [-1, 1] as const) {
    const icPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 10), chromeMat);
    icPipe.rotation.z = Math.PI / 2;
    icPipe.position.set(side * (grilleW * 0.43), 0.34, -halfL - 0.04);
    bodyGroup.add(icPipe);
  }
  const towHook = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.012, 6, 12), caliperMat);
  towHook.rotation.x = Math.PI / 2;
  towHook.position.set(-0.46, 0.28, -halfL - 0.075);
  bodyGroup.add(towHook);

  // Rear diffuser + vertical aero fins + rear reflector strips
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.8, 0.19, 0.28), carbonMat);
  diffuser.position.set(0, 0.26, halfL - 0.02);
  bodyGroup.add(diffuser);
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.16, 0.24), trimBlackMat);
    fin.position.set(i * 0.22, 0.22, halfL + 0.045);
    bodyGroup.add(fin);
  }
  for (const side of [-1, 1] as const) {
    const ref = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.038, 0.025), brakeLightMat);
    ref.position.set(side * (spec.width * 0.34), 0.33, halfL + 0.035);
    bodyGroup.add(ref);
  }

  // Sculpted aero side mirrors with mirror glass
  for (const side of [-1, 1] as const) {
    const mirrorGroup = new THREE.Group();
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.08), trimBlackMat);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.09, 0.13), bodyMaterial);
    cap.position.set(side * 0.075, 0.04, 0);
    const mGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.068), chromeMat);
    mGlass.position.set(side * 0.075, 0.04, 0.068);
    mirrorGroup.add(stalk, cap, mGlass);
    mirrorGroup.position.set(side * (spec.width * 0.44), 0.9, -0.58);
    bodyGroup.add(mirrorGroup);
  }

  // Multi-layer Projector Headlights (dark housing, chrome bezel, glowing LED projector, amber DRL, clear lens)
  const hlY = carId === 'rx7' ? 0.61 : 0.66;
  const hlW = carId === 'r34' ? 0.4 : 0.34;
  for (const side of [-1, 1] as const) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(hlW, 0.12, 0.13), trimBlackMat);
    housing.position.set(side * (spec.width * 0.31), hlY, -halfL + 0.03);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.05, 14), chromeMat);
    bowl.rotation.x = Math.PI / 2;
    bowl.position.set(side * (spec.width * 0.31) - side * 0.04, hlY, -halfL - 0.015);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.055, 14), headlightMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(side * (spec.width * 0.31) - side * 0.04, hlY, -halfL - 0.02);
    const drl = new THREE.Mesh(new THREE.BoxGeometry(hlW * 0.88, 0.018, 0.04), headlightMat);
    drl.position.set(side * (spec.width * 0.31), hlY - 0.035, -halfL - 0.022);
    const amber = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 0.04), amberMat);
    amber.position.set(side * (spec.width * 0.31 + hlW * 0.35), hlY, -halfL - 0.02);
    const outerCover = new THREE.Mesh(new THREE.BoxGeometry(hlW + 0.02, 0.115, 0.025), lensClearMat);
    outerCover.position.set(side * (spec.width * 0.31), hlY, -halfL - 0.04);
    outerCover.renderOrder = 3;
    bodyGroup.add(housing, bowl, lens, drl, amber, outerCover);
  }

  // Iconic yellow rally fog lights on AE86
  if (carId === 'ae86') {
    const fogMat = new THREE.MeshStandardMaterial({ color: 0xffd22e, emissive: 0xffb800, emissiveIntensity: 1.6 });
    for (const side of [-1, 1] as const) {
      const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.065, 14), fogMat);
      fog.rotation.x = Math.PI / 2;
      fog.position.set(side * 0.34, 0.37, -halfL - 0.05);
      bodyGroup.add(fog);
    }
    disposables.push(fogMat);
  }

  // Signature Multi-Layer Taillights
  const tlY = carId === 'rx7' ? 0.62 : 0.72;
  if (carId === 'r34') {
    for (const side of [-1, 1] as const) {
      for (const offset of [0.46, 0.66]) {
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.04, 18), chromeMat);
        bezel.rotation.x = Math.PI / 2;
        bezel.position.set(side * offset, tlY, halfL + 0.025);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.022, 12, 22), brakeLightMat);
        ring.position.set(side * offset, tlY, halfL + 0.042);
        bodyGroup.add(bezel, ring);
      }
    }
  } else if (carId === 'rx7') {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.84, 0.145, 0.075), trimBlackMat);
    bar.position.set(0, tlY, halfL + 0.012);
    bodyGroup.add(bar);
    for (const side of [-1, 1] as const) {
      for (const offset of [0.42, 0.62]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.016, 12, 20), brakeLightMat);
        ring.position.set(side * offset, tlY, halfL + 0.052);
        bodyGroup.add(ring);
      }
    }
    const barCover = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.82, 0.13, 0.02), lensClearMat);
    barCover.position.set(0, tlY, halfL + 0.062);
    barCover.renderOrder = 3;
    bodyGroup.add(barCover);
  } else {
    for (const side of [-1, 1] as const) {
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.06), brakeLightMat);
      tail.position.set(side * 0.48, tlY, halfL + 0.025);
      const tAmber = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.055, 0.064), amberMat);
      tAmber.position.set(side * 0.64, tlY - 0.035, halfL + 0.028);
      bodyGroup.add(tail, tAmber);
    }
  }

  // Reverse lights
  for (const side of [-1, 1] as const) {
    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.04), reverseLightMat);
    rev.position.set(side * 0.24, tlY - 0.06, halfL + 0.04);
    bodyGroup.add(rev);
  }

  // Japanese license plates (front & rear) + chrome surround
  const plateGeo = new THREE.BoxGeometry(0.42, 0.21, 0.02);
  const plateFrameGeo = new THREE.BoxGeometry(0.45, 0.235, 0.016);
  const rearPlate = new THREE.Mesh(plateGeo, plateMat);
  rearPlate.position.set(0, 0.48, halfL + 0.045);
  const rearFrame = new THREE.Mesh(plateFrameGeo, trimBlackMat);
  rearFrame.position.set(0, 0.48, halfL + 0.038);
  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.position.set(0.32, 0.34, -halfL - 0.072);
  const frontFrame = new THREE.Mesh(plateFrameGeo, trimBlackMat);
  frontFrame.position.set(0.32, 0.34, -halfL - 0.064);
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

  // --- SWAPPABLE VISUAL PARTS ---

  // 1. HOODS (stock / carbon / vented)
  const hoodW = spec.width * 0.68;
  const hoodL = spec.length * 0.34;
  const hoodY = carId === 'rx7' ? 0.85 : carId === 'r34' ? 0.93 : 0.86;
  const hoodZ = -halfL * 0.52;

  const hoodStock = new THREE.Group();
  const hoodCarbon = new THREE.Group();
  const hoodCarbonMesh = new THREE.Mesh(new THREE.BoxGeometry(hoodW, 0.045, hoodL), carbonMat);
  hoodCarbonMesh.position.set(0, hoodY, hoodZ);
  hoodCarbonMesh.rotation.x = carId === 'rx7' ? 0.14 : 0.07;
  hoodCarbon.add(hoodCarbonMesh);

  const hoodVented = new THREE.Group();
  const hoodVBase = hoodCarbonMesh.clone();
  hoodVented.add(hoodVBase);
  for (let i = -1; i <= 1; i++) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(hoodW * 0.24, 0.05, hoodL * 0.42), trimBlackMat);
    vent.position.set(i * hoodW * 0.3, hoodY + 0.028, hoodZ - 0.05);
    vent.rotation.x = 0.22;
    hoodVented.add(vent);
  }
  const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.5), carbonMat);
  scoop.position.set(0, hoodY + 0.06, hoodZ + 0.08);
  hoodVented.add(scoop);

  bodyGroup.add(hoodStock, hoodCarbon, hoodVented);
  const hoodGroups = { stock: hoodStock, carbon: hoodCarbon, vented: hoodVented };

  // 2. WINGS (stock / ducktail / gt)
  const wingBaseY = carId === 'rx7' ? 0.84 : 0.94;
  const wingZ = halfL - 0.28;

  const wingStock = new THREE.Group();
  const wingDucktail = new THREE.Group();
  const duckBlade = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.86, 0.14, 0.26), bodyMaterial);
  duckBlade.position.set(0, wingBaseY + 0.06, wingZ + 0.12);
  duckBlade.rotation.x = -0.58;
  duckBlade.castShadow = true;
  wingDucktail.add(duckBlade);

  const wingGt = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.24), trimBlackMat);
    pylon.position.set(side * 0.52, wingBaseY + 0.2, wingZ);
    pylon.rotation.x = -0.18;
    pylon.castShadow = true;
    wingGt.add(pylon);
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.26, 0.42), carbonMat);
    endplate.position.set(side * (spec.width * 0.52), wingBaseY + 0.42, wingZ + 0.04);
    endplate.castShadow = true;
    wingGt.add(endplate);
  }
  const gtBlade = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 1.04, 0.045, 0.34), carbonMat);
  gtBlade.position.set(0, wingBaseY + 0.42, wingZ + 0.04);
  gtBlade.rotation.x = 0.16;
  gtBlade.castShadow = true;
  wingGt.add(gtBlade);

  bodyGroup.add(wingStock, wingDucktail, wingGt);
  const wingGroups = { stock: wingStock, ducktail: wingDucktail, gt: wingGt };

  // 3. SPLITTERS (street / race with canards & tie rods)
  const splitStreet = new THREE.Group();
  const sLip = new THREE.Mesh(new THREE.BoxGeometry(spec.width + 0.06, 0.05, 0.26), trimBlackMat);
  sLip.position.set(0, 0.2, -halfL - 0.05);
  splitStreet.add(sLip);

  const splitRace = new THREE.Group();
  const rLip = new THREE.Mesh(new THREE.BoxGeometry(spec.width + 0.22, 0.045, 0.44), carbonMat);
  rLip.position.set(0, 0.19, -halfL - 0.14);
  splitRace.add(rLip);
  for (const side of [-1, 1] as const) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.26, 6), chromeMat);
    rod.position.set(side * 0.38, 0.29, -halfL - 0.14);
    rod.rotation.x = 0.35;
    splitRace.add(rod);
    const canard = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.28), carbonMat);
    canard.position.set(side * (spec.width * 0.5 + 0.02), 0.34, -halfL + 0.08);
    canard.rotation.z = side * 0.4;
    canard.rotation.y = side * -0.25;
    splitRace.add(canard);
  }
  bodyGroup.add(splitStreet, splitRace);
  const splitterGroups = { street: splitStreet, race: splitRace };

  // 4. EXHAUSTS (twin / quad / blast pipes)
  const makePipe = (x: number, y: number, z: number, len: number, r: number, pitch = 0) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.92, len, 14, 1, false), titaniumExhaustMat);
    p.rotation.x = Math.PI / 2 + pitch;
    p.position.set(x, y, z);
    return p;
  };
  const exTwin = new THREE.Group();
  exTwin.add(makePipe(-0.46, 0.24, halfL + 0.06, 0.24, 0.065), makePipe(0.46, 0.24, halfL + 0.06, 0.24, 0.065));

  const exQuad = new THREE.Group();
  exQuad.add(
    makePipe(-0.56, 0.24, halfL + 0.06, 0.22, 0.05),
    makePipe(-0.42, 0.24, halfL + 0.06, 0.22, 0.05),
    makePipe(0.42, 0.24, halfL + 0.06, 0.22, 0.05),
    makePipe(0.56, 0.24, halfL + 0.06, 0.22, 0.05)
  );

  const exBlast = new THREE.Group();
  exBlast.add(
    makePipe(-0.46, 0.36, halfL + 0.24, 0.65, 0.052, -0.36),
    makePipe(-0.34, 0.36, halfL + 0.24, 0.65, 0.052, -0.36)
  );
  bodyGroup.add(exTwin, exQuad, exBlast);
  const exhaustGroups = { twin: exTwin, quad: exQuad, blast: exBlast };

  // Exhaust flame cones
  const flameCones: THREE.Mesh[] = [];
  const flameGeo = new THREE.ConeGeometry(0.085, 0.62, 10);
  flameGeo.rotateX(Math.PI / 2);
  for (const fx of [-0.46, 0.46]) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.24, halfL + 0.38);
    bodyGroup.add(flame);
    flameCones.push(flame);
  }
  disposables.push(flameGeo);

  // --- WHEELS (Steering knuckles, camber, sculpted Lathe tires, stepped rim lips, rotors, 6-piston calipers, 3 rim styles) ---
  const wheels: CarRig['wheels'] = [];
  const wheelRimGroups: { style: WheelStyle; mesh: THREE.Group }[][] = [];
  const tireGeo = buildTireGeometry(wheelRadius, 0.28);
  const rimBarrelGeo = new THREE.CylinderGeometry(wheelRadius * 0.72, wheelRadius * 0.72, 0.25, 28, 1, true);
  rimBarrelGeo.rotateZ(Math.PI / 2);
  const rimLipGeo = new THREE.TorusGeometry(wheelRadius * 0.71, 0.018, 10, 28);
  rimLipGeo.rotateY(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(wheelRadius * 0.59, wheelRadius * 0.59, 0.042, 24);
  discGeo.rotateZ(Math.PI / 2);
  const calGeo = new THREE.BoxGeometry(0.088, 0.165, 0.128);
  const calBoltGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.095, 6);
  calBoltGeo.rotateZ(Math.PI / 2);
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
  disposables.push(tireGeo, rimBarrelGeo, rimLipGeo, discGeo, calGeo, calBoltGeo, tirePatchGeo, tirePatchMat);

  const halfTrack = spec.trackWidth * 0.5 + 0.04;
  const wheelPositions: { x: number; z: number; isFront: boolean; side: -1 | 1 }[] = [
    { x: -halfTrack, z: frontZ, isFront: true, side: -1 },
    { x: halfTrack, z: frontZ, isFront: true, side: 1 },
    { x: -halfTrack, z: rearZ, isFront: false, side: -1 },
    { x: halfTrack, z: rearZ, isFront: false, side: 1 },
  ];

  for (const wp of wheelPositions) {
    const knuckle = new THREE.Group();
    const restPos = new THREE.Vector3(wp.x, wheelRadius, wp.z);
    knuckle.position.copy(restPos);

    // Non-spinning 6-piston brake caliper + chrome bridge bolts
    const caliper = new THREE.Mesh(calGeo, caliperMat);
    caliper.position.set(wp.side * 0.035, 0.025, wp.isFront ? 0.15 : -0.15);
    const calBolt = new THREE.Mesh(calBoltGeo, chromeMat);
    calBolt.position.copy(caliper.position);
    knuckle.add(caliper, calBolt);

    const spinner = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spinner.add(tire);

    const rimBarrel = new THREE.Mesh(rimBarrelGeo, rimMaterial);
    spinner.add(rimBarrel);

    // Polished machined stepped outer rim lip!
    const rimLip = new THREE.Mesh(rimLipGeo, chromeMat);
    rimLip.position.x = wp.side * 0.12;
    spinner.add(rimLip);

    const disc = new THREE.Mesh(discGeo, brakeDiscMat);
    disc.position.x = wp.side * 0.022;
    spinner.add(disc);

    // Build all 3 rim spoke options per wheel for instant live switching
    const styles: { style: WheelStyle; mesh: THREE.Group }[] = [];
    for (const style of ['5spoke', 'mesh', 'turbofan'] as WheelStyle[]) {
      const sp = makeWheelSpokes(style, rimMaterial, chromeMat, trimBlackMat, wheelRadius);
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
    opacity: 0.68,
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
    // 1. Regenerate high-res procedural livery & finish PBR texture set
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
      tuning.paintFinish === 'carbon' || tuning.paintFinish === 'forged' ? 1.0 : 0.42,
      tuning.paintFinish === 'carbon' || tuning.paintFinish === 'forged' ? 1.0 : 0.42
    );
    bodyMaterial.roughnessMap = currentBodyRoughness;
    bodyMaterial.clearcoatNormalMap = currentClearcoatNormal;
    bodyMaterial.clearcoatNormalScale.set(
      tuning.paintFinish === 'matte' ? 0.05 : 0.16,
      tuning.paintFinish === 'matte' ? 0.05 : 0.16
    );
    bodyMaterial.metalness = props.metalness;
    bodyMaterial.roughness = 1.0;
    bodyMaterial.clearcoat = props.clearcoat;
    bodyMaterial.clearcoatRoughness = props.clearcoatRoughness;
    bodyMaterial.needsUpdate = true;

    // 2. Rim finish
    const rf = RIM_COLORS[tuning.rimFinish];
    rimMaterial.color.setHex(rf.color);
    rimMaterial.metalness = rf.metalness;
    rimMaterial.roughness = rf.roughness;

    // 3. Wheel spoke style
    for (const wStyles of wheelRimGroups) {
      for (const s of wStyles) s.mesh.visible = s.style === tuning.wheelStyle;
    }

    // 4. Visual aero parts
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

    // 5. Optical clearcoated window tint (allows interior cockpit to shine through!)
    if (tuning.windowTint === 'light') {
      glassMat.color.setHex(0x283648);
      glassMat.opacity = 0.36;
    } else if (tuning.windowTint === 'amber') {
      glassMat.color.setHex(0x4a3016);
      glassMat.opacity = 0.52;
    } else {
      glassMat.color.setHex(0x0c111a);
      glassMat.opacity = 0.58;
    }

    // 6. Underglow
    if (tuning.underglow === 'off') {
      underglowMesh.visible = false;
    } else {
      underglowMesh.visible = true;
      underglowMat.color.set(tuning.underglow);
    }

    // 7. Ride height & camber preview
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
    flameCones,
    spec,
    applyTuning,
    setLights: (braking, reversing, nightMode) => {
      brakeLightMat.emissiveIntensity = braking ? 4.2 : (0.9 + nightMode * 1.1);
      reverseLightMat.emissiveIntensity = reversing ? 3.2 : 0;
      headlightMat.emissiveIntensity = 1.6 + nightMode * 2.2;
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
    updateWheels: (steerAngle, spinDelta, camberDeg, rideHeight) => {
      const camberRad = THREE.MathUtils.degToRad(camberDeg);
      bodyGroup.position.y = rideHeight;
      for (const w of wheels) {
        w.knuckle.position.y = w.radius;
        // Apply negative camber (tops of wheels tilt inward toward chassis center)
        w.knuckle.rotation.order = 'YXZ';
        w.knuckle.rotation.y = w.isFront ? steerAngle : 0;
        w.knuckle.rotation.z = w.side * camberRad;
        w.spinner.rotation.x -= spinDelta;
      }
    },
    dispose: () => {
      if (currentLiveryTex) currentLiveryTex.dispose();
      if (currentBodyNormal) currentBodyNormal.dispose();
      if (currentBodyRoughness) currentBodyRoughness.dispose();
      if (currentClearcoatNormal) currentClearcoatNormal.dispose();
      for (const d of disposables) d.dispose();
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry?.dispose();
        }
      });
    },
  };
}
