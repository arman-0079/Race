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
  darkMat: THREE.MeshStandardMaterial,
  radius: number
): THREE.Group {
  const g = new THREE.Group();
  const spokeCount = style === '5spoke' ? 5 : style === 'mesh' ? 10 : 12;

  if (style === 'turbofan') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.72, radius * 0.72, 0.06, 20), rimMat);
    disc.rotation.z = Math.PI / 2;
    g.add(disc);
    const finGeo = new THREE.BoxGeometry(0.08, 0.02, radius * 0.56);
    for (let i = 0; i < 12; i++) {
      const fin = new THREE.Mesh(finGeo, darkMat);
      const a = (i / 12) * Math.PI * 2;
      fin.position.set(0.04, Math.cos(a) * radius * 0.34, Math.sin(a) * radius * 0.34);
      fin.rotation.x = a + 0.32;
      g.add(fin);
    }
  } else {
    const spokeThick = style === '5spoke' ? 0.065 : 0.028;
    const spokeGeo = new THREE.BoxGeometry(0.075, radius * 0.72, spokeThick);
    for (let i = 0; i < spokeCount; i++) {
      const s = new THREE.Mesh(spokeGeo, rimMat);
      const a = (i / spokeCount) * Math.PI * 2;
      s.position.set(0.04, Math.cos(a) * radius * 0.34, Math.sin(a) * radius * 0.34);
      s.rotation.x = a + (style === 'mesh' ? (i % 2 === 0 ? 0.2 : -0.2) : 0);
      g.add(s);
    }
  }
  return g;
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

  // Core PBR Materials
  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.72,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.35,
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    map: textures.carbonMap,
    normalMap: textures.carbonNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: textures.carbonRoughness,
    color: 0x3b404c,
    roughness: 1.0,
    metalness: 0.28,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
  });
  const trimBlackMat = new THREE.MeshStandardMaterial({
    color: 0x15181e,
    roughness: 0.62,
    metalness: 0.22,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6ebf2,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.25, 0.25),
    metalness: 0.96,
    roughness: 0.14,
  });
  const titaniumExhaustMat = new THREE.MeshPhysicalMaterial({
    color: 0xb8c2d0,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    metalness: 0.96,
    roughness: 0.18,
    anisotropy: 0.65,
    iridescence: 0.9,
    iridescenceIOR: 1.6,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x121822,
    metalness: 0.1,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.82,
    envMapIntensity: 1.6,
  });
  const rimMaterial = new THREE.MeshStandardMaterial({
    color: 0x9b7248,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.35, 0.35),
    metalness: 0.85,
    roughness: 0.26,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    map: textures.tireTreadMap,
    normalMap: textures.tireTreadNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.tireTreadRoughness,
    color: 0x24272d,
    roughness: 1.0,
    metalness: 0.04,
  });
  const brakeDiscMat = new THREE.MeshStandardMaterial({
    map: textures.brakeDiscMap,
    normalMap: textures.brakeDiscNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.brakeDiscRoughness,
    metalnessMap: textures.brakeDiscMetalness,
    metalness: 1.0,
    roughness: 1.0,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xd92626,
    roughness: 0.35,
    metalness: 0.35,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8ff,
    emissive: 0xdceeff,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x5c0c10,
    emissive: 0xff1e27,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });
  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: 0xccd4dd,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.2,
  });
  const plateMat = new THREE.MeshStandardMaterial({
    map: textures.licensePlate,
    roughness: 0.45,
    metalness: 0.1,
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
    glassMat, rimMaterial, tireMat, brakeDiscMat, caliperMat,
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
  cabinMesh.castShadow = true;
  bodyGroup.add(cabinMesh);
  disposables.push(cabinGeo);

  // Roof cap painted matching body
  const roofW = spec.width - 0.5;
  const roofL = carId === 'rx7' ? 1.05 : carId === 'r34' ? 1.22 : 1.32;
  const roofY = carId === 'rx7' ? 1.19 : 1.3;
  const roofZ = carId === 'rx7' ? 0.25 : carId === 'r34' ? 0.22 : 0.36;
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.075, roofL), bodyMaterial);
  roofCap.position.set(0, roofY, roofZ);
  roofCap.castShadow = true;
  bodyGroup.add(roofCap);

  // Lower dark aero skirt / side skirts
  const sideSkirtGeo = new THREE.BoxGeometry(spec.width + 0.02, 0.14, spec.wheelBase * 0.78);
  const sideSkirt = new THREE.Mesh(sideSkirtGeo, trimBlackMat);
  sideSkirt.position.set(0, 0.22, 0);
  bodyGroup.add(sideSkirt);
  disposables.push(sideSkirtGeo);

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
  const wheelRadius = carId === 'r34' ? 0.355 : carId === 'rx7' ? 0.34 : 0.315;
  const frontZ = -spec.wheelBase * 0.5;
  const rearZ = spec.wheelBase * 0.5;
  const flareGeo = new THREE.CylinderGeometry(wheelRadius + 0.11, wheelRadius + 0.11, 0.26, 20, 1, false, 0, Math.PI);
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
        new THREE.CylinderGeometry(wheelRadius + 0.05, wheelRadius + 0.05, 0.34, 16),
        trimBlackMat
      );
      well.rotation.z = Math.PI / 2;
      well.position.set(side * (spec.width * 0.5 - 0.22), wheelRadius + 0.03, wz);
      bodyGroup.add(well);
    }
  }

  // Front intercooler grille opening + aluminum radiator core
  const grilleW = spec.width * 0.52;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(grilleW, 0.22, 0.08), trimBlackMat);
  grille.position.set(0, 0.34, -halfL - 0.03);
  bodyGroup.add(grille);
  const intercooler = new THREE.Mesh(new THREE.BoxGeometry(grilleW * 0.86, 0.17, 0.06), chromeMat);
  intercooler.position.set(0, 0.34, -halfL - 0.04);
  bodyGroup.add(intercooler);

  // Rear diffuser
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.78, 0.18, 0.26), carbonMat);
  diffuser.position.set(0, 0.26, halfL - 0.02);
  bodyGroup.add(diffuser);
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.15, 0.22), trimBlackMat);
    fin.position.set(i * 0.22, 0.22, halfL + 0.04);
    bodyGroup.add(fin);
  }

  // Side mirrors
  for (const side of [-1, 1] as const) {
    const mirrorGroup = new THREE.Group();
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.08), trimBlackMat);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.12), bodyMaterial);
    cap.position.set(side * 0.07, 0.04, 0);
    mirrorGroup.add(stalk, cap);
    mirrorGroup.position.set(side * (spec.width * 0.44), 0.9, -0.58);
    bodyGroup.add(mirrorGroup);
  }

  // Headlights (LED projector housings)
  const hlY = carId === 'rx7' ? 0.61 : 0.66;
  const hlW = carId === 'r34' ? 0.38 : 0.32;
  for (const side of [-1, 1] as const) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(hlW, 0.11, 0.12), trimBlackMat);
    housing.position.set(side * (spec.width * 0.31), hlY, -halfL + 0.03);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(hlW * 0.86, 0.075, 0.06), headlightMat);
    lens.position.set(side * (spec.width * 0.31), hlY, -halfL - 0.02);
    bodyGroup.add(housing, lens);
  }

  // Iconic yellow rally fog lights on AE86
  if (carId === 'ae86') {
    const fogMat = new THREE.MeshStandardMaterial({ color: 0xffd22e, emissive: 0xffb800, emissiveIntensity: 1.4 });
    for (const side of [-1, 1] as const) {
      const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12), fogMat);
      fog.rotation.x = Math.PI / 2;
      fog.position.set(side * 0.34, 0.37, -halfL - 0.05);
      bodyGroup.add(fog);
    }
    disposables.push(fogMat);
  }

  // Signature Taillights
  const tlY = carId === 'rx7' ? 0.62 : 0.72;
  if (carId === 'r34') {
    // Classic quad round Skyline taillights
    for (const side of [-1, 1] as const) {
      for (const offset of [0.46, 0.66]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.022, 10, 18), brakeLightMat);
        ring.position.set(side * offset, tlY, halfL + 0.035);
        bodyGroup.add(ring);
      }
    }
  } else if (carId === 'rx7') {
    // Sleek full-width smoked taillight bar with glowing dual rings
    const bar = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.82, 0.14, 0.07), trimBlackMat);
    bar.position.set(0, tlY, halfL + 0.01);
    bodyGroup.add(bar);
    for (const side of [-1, 1] as const) {
      for (const offset of [0.42, 0.62]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.016, 10, 16), brakeLightMat);
        ring.position.set(side * offset, tlY, halfL + 0.05);
        bodyGroup.add(ring);
      }
    }
  } else {
    // Classic wide rectangular AE86 red/amber tails
    for (const side of [-1, 1] as const) {
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.06), brakeLightMat);
      tail.position.set(side * 0.48, tlY, halfL + 0.025);
      bodyGroup.add(tail);
    }
  }

  // Reverse lights
  for (const side of [-1, 1] as const) {
    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.04), reverseLightMat);
    rev.position.set(side * 0.24, tlY - 0.06, halfL + 0.04);
    bodyGroup.add(rev);
  }

  // Japanese license plates (front & rear)
  const plateGeo = new THREE.BoxGeometry(0.42, 0.21, 0.02);
  const rearPlate = new THREE.Mesh(plateGeo, plateMat);
  rearPlate.position.set(0, 0.48, halfL + 0.045);
  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.position.set(0.32, 0.34, -halfL - 0.07);
  bodyGroup.add(rearPlate, frontPlate);
  disposables.push(plateGeo);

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

  // --- WHEELS (Steering knuckles, camber, rolling tires, brake rotors, calipers, 3 rim styles) ---
  const wheels: CarRig['wheels'] = [];
  const wheelRimGroups: { style: WheelStyle; mesh: THREE.Group }[][] = [];
  const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.27, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const rimBarrelGeo = new THREE.CylinderGeometry(wheelRadius * 0.72, wheelRadius * 0.72, 0.25, 22);
  rimBarrelGeo.rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(wheelRadius * 0.56, wheelRadius * 0.56, 0.04, 18);
  discGeo.rotateZ(Math.PI / 2);
  const calGeo = new THREE.BoxGeometry(0.08, 0.14, 0.12);
  disposables.push(tireGeo, rimBarrelGeo, discGeo, calGeo);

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

    // Non-spinning brake caliper
    const caliper = new THREE.Mesh(calGeo, caliperMat);
    caliper.position.set(wp.side * 0.03, 0.02, wp.isFront ? 0.14 : -0.14);
    knuckle.add(caliper);

    const spinner = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spinner.add(tire);

    const rimBarrel = new THREE.Mesh(rimBarrelGeo, rimMaterial);
    spinner.add(rimBarrel);

    const disc = new THREE.Mesh(discGeo, brakeDiscMat);
    disc.position.x = wp.side * 0.02;
    spinner.add(disc);

    // Build all 3 rim spoke options per wheel for instant live switching
    const styles: { style: WheelStyle; mesh: THREE.Group }[] = [];
    for (const style of ['5spoke', 'mesh', 'turbofan'] as WheelStyle[]) {
      const sp = makeWheelSpokes(style, rimMaterial, trimBlackMat, wheelRadius);
      sp.position.x = wp.side * 0.095;
      if (wp.side === -1) sp.rotation.y = Math.PI;
      spinner.add(sp);
      styles.push({ style, mesh: sp });
    }
    wheelRimGroups.push(styles);

    knuckle.add(spinner);
    root.add(knuckle);
    wheels.push({ knuckle, spinner, isFront: wp.isFront, side: wp.side, restPos, radius: wheelRadius });
  }

  // Soft radial contact shadow on the road directly underneath car
  const csGeo = new THREE.PlaneGeometry(spec.width * 1.65, spec.length * 1.38);
  csGeo.rotateX(-Math.PI / 2);
  const csMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.65,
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

    const props = getFinishMaterialProps(tuning.paintFinish);
    bodyMaterial.map = currentLiveryTex;
    bodyMaterial.normalMap = currentBodyNormal;
    bodyMaterial.normalScale.set(
      tuning.paintFinish === 'carbon' || tuning.paintFinish === 'forged' ? 1.0 : 0.45,
      tuning.paintFinish === 'carbon' || tuning.paintFinish === 'forged' ? 1.0 : 0.45
    );
    bodyMaterial.roughnessMap = currentBodyRoughness;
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

    // 5. Window tint
    if (tuning.windowTint === 'light') {
      glassMat.color.setHex(0x283444);
      glassMat.opacity = 0.62;
    } else if (tuning.windowTint === 'amber') {
      glassMat.color.setHex(0x402a14);
      glassMat.opacity = 0.78;
    } else {
      glassMat.color.setHex(0x0c1018);
      glassMat.opacity = 0.88;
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
      for (const d of disposables) d.dispose();
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry?.dispose();
        }
      });
    },
  };
}
