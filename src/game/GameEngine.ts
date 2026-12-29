import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createProceduralTextures, type ProceduralTexturePack } from './textures';
import { createJapanTougeTrack, type TougeTrack } from './track';
import { createCarModel, type CarRig } from './carModel';
import { EffectsManager } from './effects';
import { DriftPhysics, createInitialPhysicsState, type DriftPhysicsState } from './physics';
import { EngineAudio } from './audio';
import { PlanarReflector } from './planarReflection';
import { createAtmosphericGodRays, type AtmosphericGodRays } from './volumetrics';
import { applyColorGradePreset, applyPhotoFilter, createColorGradingPass } from './colorGrading';
import { RivalAI, type RivalTelemetry } from './rivalAI';
import { WeatherSystem, getWeatherParams } from './weather';
import { DirectionalSpray } from './spray';
import {
  AdaptiveQualityController,
  GRAPHICS_PRESETS,
  getEnvironmentDetailFraction,
  getParticleScale,
  getShadowMapSize,
  getViewDistanceParams,
  isMobileGraphicsTarget,
  loadGraphicsSettings,
  saveGraphicsSettings,
  type GraphicsSettings,
  type PerformanceTelemetry,
} from './graphicsSettings';
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  CAR_SPECS,
  DEFAULT_PHOTO_SETTINGS,
  DEFAULT_TUNING,
  type CameraMode,
  type CarId,
  type GameMode,
  type GamePhase,
  type GraphicsQuality,
  type HudSnapshot,
  type InputState,
  type PhotoSettings,
  type TimeOfDay,
  type TuningConfig,
  type WeatherMode,
} from './types';

interface AtmospherePreset {
  skyTop: number;
  skyHorizon: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  nightFactor: number;
  exposure: number;
}

const ATMOSPHERES: Record<TimeOfDay, AtmospherePreset> = {
  dusk: {
    skyTop: 0x182542,
    skyHorizon: 0xd9805b,
    fogColor: 0x9c6d6c,
    fogDensity: 0.0021,
    sunColor: 0xffb37a,
    sunIntensity: 2.3,
    sunPos: [-120, 48, -160],
    hemiSky: 0x627ab0,
    hemiGround: 0x3a2d28,
    hemiIntensity: 1.05,
    nightFactor: 0.65,
    exposure: 1.12,
  },
  midnight: {
    skyTop: 0x050914,
    skyHorizon: 0x16243d,
    fogColor: 0x0d1526,
    fogDensity: 0.0028,
    sunColor: 0x8fb5ff,
    sunIntensity: 0.95,
    sunPos: [90, 80, -140],
    hemiSky: 0x263c66,
    hemiGround: 0x10131a,
    hemiIntensity: 0.72,
    nightFactor: 1.0,
    exposure: 1.08,
  },
  dawn: {
    skyTop: 0x3d6fa8,
    skyHorizon: 0xf4c298,
    fogColor: 0xcfb8ad,
    fogDensity: 0.0017,
    sunColor: 0xffe4bc,
    sunIntensity: 2.75,
    sunPos: [140, 72, -120],
    hemiSky: 0x9ec4eb,
    hemiGround: 0x4b4238,
    hemiIntensity: 1.25,
    nightFactor: 0.12,
    exposure: 1.06,
  },
};

interface SkyDomeHandle {
  mesh: THREE.Mesh;
  uniforms: {
    uTop: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uTime: { value: number };
    uNightFactor: { value: number };
    uCloudCover: { value: number };
    uFlash: { value: number };
  };
}

function createSkyDome(topColor: number, horizonColor: number): SkyDomeHandle {
  const uniforms = {
    uTop: { value: new THREE.Color(topColor) },
    uHorizon: { value: new THREE.Color(horizonColor) },
    uSunDir: { value: new THREE.Vector3(-0.6, 0.25, -0.75).normalize() },
    uSunColor: { value: new THREE.Color(0xffb37a) },
    uTime: { value: 0 },
    uNightFactor: { value: 0.65 },
    uCloudCover: { value: 0.35 },
    uFlash: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uTime;
      uniform float uNightFactor;
      uniform float uCloudCover;
      uniform float uFlash;
      varying vec3 vWorldDir;

      float skyHash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float skyNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), f.x),
          mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float skyFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * skyNoise(p);
          p = rot * p * 2.04 + vec2(17.1, 31.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        float sunDot = max(0.0, dot(dir, normalize(uSunDir)));

        // Base Rayleigh-style vertical gradient
        vec3 col = mix(uHorizon, uTop, pow(max(0.0001, h), 0.56));

        // Warm Mie forward scatter horizon band toward sun/moon (#11)
        float horizonBand = pow(max(0.0001, 1.0 - h), 4.2);
        float mie = pow(max(0.0001, sunDot), 6.0) * 0.42 + pow(max(0.0001, sunDot), 28.0) * 0.55;
        col += uSunColor * (horizonBand * pow(max(0.0001, sunDot), 2.4) * 0.52 + mie * (0.65 - uCloudCover * 0.45));

        // Crisp sun/moon disc softened by cloud cover
        float discVis = 1.0 - smoothstep(0.45, 0.92, uCloudCover);
        float disc = smoothstep(0.9986, 0.99945, sunDot) * discVis;
        col += uSunColor * disc * (uNightFactor > 0.8 ? 3.2 : 5.0);

        // Twinkling multi-size stars + faint Milky Way band at night (#19)
        if (uNightFactor > 0.25 && h > 0.04) {
          float starFade = smoothstep(0.25, 0.85, uNightFactor) * smoothstep(0.04, 0.24, h) * (1.0 - smoothstep(0.32, 0.78, uCloudCover));
          vec2 sUv = dir.xz / (h + 0.35) * 85.0;
          vec2 cell = floor(sUv);
          vec2 f = fract(sUv) - 0.5;
          float rnd = skyHash(cell);
          if (rnd > 0.962) {
            float twinkle = 0.65 + 0.35 * sin(uTime * (2.2 + rnd * 5.0) + rnd * 61.0);
            float sz = mix(0.09, 0.22, (rnd - 0.962) / 0.038);
            float s = smoothstep(sz, 0.0, length(f)) * twinkle;
            vec3 sCol = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.92, 0.78), skyHash(cell + 13.7));
            col += sCol * s * starFade * 1.4;
          }
          // Subtle tilted Milky Way dust band
          float band = exp(-pow(max(0.0001, abs(dir.x * 0.68 - dir.z * 0.52 + dir.y * 0.28) * 3.8), 1.6));
          float mwTex = skyFbm(dir.xz * 4.5 + dir.y * 2.0);
          col += vec3(0.14, 0.18, 0.28) * band * mwTex * starFade * 0.45;
        }

        // Layered drifting FBM clouds lit on sun side, darker overcast bellies in rain/storm (#12)
        if (dir.y > 0.015) {
          vec2 cloudUv = dir.xz / (dir.y + 0.18) * 1.35 + vec2(uTime * 0.012, uTime * 0.005);
          float c1 = skyFbm(cloudUv);
          float c2 = skyFbm(cloudUv * 1.85 + vec2(4.2, -2.7) + uTime * 0.007);
          float threshold = mix(0.64, 0.28, clamp(uCloudCover, 0.0, 1.0));
          float density = smoothstep(threshold, threshold + 0.34, c1 * 0.7 + c2 * 0.3);
          float cAlpha = density * smoothstep(0.015, 0.22, dir.y) * mix(0.72, 0.94, uCloudCover);

          // Sample offset toward sun for lit cloud edges / shadowed undersides
          vec2 sunStep = normalize(uSunDir.xz + vec2(0.001, 0.0)) * 0.22;
          float cLit = clamp(c1 - skyFbm(cloudUv + sunStep) + 0.52, 0.0, 1.0);
          vec3 cloudShadow = mix(uTop * 0.58, uHorizon * 0.46, 0.45) * mix(1.0, 0.55, uCloudCover);
          vec3 cloudBright = mix(uHorizon * 1.08, uSunColor * 1.15, 0.52 + 0.35 * pow(max(0.0001, sunDot), 3.0));
          vec3 cloudCol = mix(cloudShadow, cloudBright, smoothstep(0.28, 0.85, cLit));
          // Subtle silver lining near sun
          cloudCol += uSunColor * pow(max(0.0001, sunDot), 8.0) * (1.0 - density * 0.65) * 0.35;
          col = mix(col, cloudCol, cAlpha);
        }

        // Lightning sheet glow illuminates storm clouds momentarily
        if (uFlash > 0.001) {
          col += vec3(0.55, 0.72, 1.0) * uFlash * (0.28 + 0.45 * (1.0 - h));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(980, 32, 20), mat);
  return { mesh, uniforms };
}

/**
 * Procedural outdoor Japanese mountain HDR environment scene baked into PMREM per TimeOfDay.
 * Gives car clearcoat, glass, chrome and wet tarmac natural sky/horizon/mountain/sodium reflections.
 */
function createSkyEnvironmentScene(atm: AtmospherePreset): THREE.Scene {
  const envScene = new THREE.Scene();

  // Sky dome gradient matching active time of day
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(atm.skyTop) },
      uHorizon: { value: new THREE.Color(atm.skyHorizon) },
      uGround: { value: new THREE.Color(atm.hemiGround).multiplyScalar(0.85) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 col = y >= 0.0
          ? mix(uHorizon * 1.15, uTop * 1.1, pow(max(0.0001, clamp(y, 0.0, 1.0)), 0.55))
          : mix(uHorizon * 0.55, uGround, pow(max(0.0001, clamp(-y, 0.0, 1.0)), 0.45));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(40, 24, 16), domeMat));

  // Dark undulating Hakone mountain ridge horizon ribbon for realistic door/fender reflections (#35, #40)
  const ridgeGeo = new THREE.CylinderGeometry(32, 32, 6.2, 48, 1, true);
  const rp = ridgeGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const y = rp.getY(i);
    if (y > 0) {
      const a = Math.atan2(rp.getZ(i), rp.getX(i));
      const crest = Math.sin(a * 5.0 + 0.4) * 1.35 + Math.cos(a * 9.0 - 0.8) * 0.65 + Math.sin(a * 17.0) * 0.25;
      rp.setY(i, y + crest);
    }
  }
  ridgeGeo.computeVertexNormals();
  const ridgeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(atm.hemiGround).multiplyScalar(atm.nightFactor > 0.7 ? 0.55 : 0.7),
    side: THREE.BackSide,
  });
  const ridgeMesh = new THREE.Mesh(ridgeGeo, ridgeMat);
  ridgeMesh.position.y = -0.8;
  envScene.add(ridgeMesh);

  // Crisp studio-like sky highlight strips (simulate bright cloud deck + passing highway sodium lamps)
  const softboxGeo = new THREE.PlaneGeometry(18, 4);
  const topBoost = atm.nightFactor > 0.8 ? 1.8 : 3.2;
  const overheadMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(atm.skyHorizon).lerp(new THREE.Color(0xffffff), 0.55).multiplyScalar(topBoost),
    side: THREE.DoubleSide,
  });
  const stripA = new THREE.Mesh(softboxGeo, overheadMat);
  stripA.position.set(0, 18, -10);
  stripA.lookAt(0, 0, 0);
  envScene.add(stripA);

  const stripB = new THREE.Mesh(new THREE.PlaneGeometry(24, 3.2), overheadMat);
  stripB.position.set(0, 16, 12);
  stripB.lookAt(0, 0, 0);
  envScene.add(stripB);

  // Warm sodium side accents (creates authentic touge car-body reflection ribbons!)
  const sodiumMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffb466).multiplyScalar(atm.nightFactor > 0.4 ? 3.8 : 2.0),
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.45;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 1.8), sodiumMat);
    panel.position.set(Math.cos(ang) * 20, 4.2, Math.sin(ang) * 20);
    panel.lookAt(0, 2, 0);
    envScene.add(panel);
  }

  // Intense sun / moon specular disc aligned with directional key light
  const sunDiscMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(atm.sunColor).multiplyScalar(atm.nightFactor > 0.8 ? 4.5 : 7.5),
  });
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(2.6, 14, 10), sunDiscMat);
  const sunDir = new THREE.Vector3(...atm.sunPos).normalize().multiplyScalar(28);
  sunDisc.position.copy(sunDir);
  envScene.add(sunDisc);

  return envScene;
}

/**
 * Verifies real WebGL HalfFloat color-renderable + linear-filter completeness.
 * Necessary because UnrealBloomPass unconditionally allocates 11 HalfFloatType targets;
 * extension presence alone can lie on mobile/ANGLE drivers and silently produce black frames.
 */
function probeHalfFloatRenderable(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const hasExt = Boolean(
    gl.getExtension('EXT_color_buffer_float') ||
    gl.getExtension('EXT_color_buffer_half_float')
  );
  if (!hasExt) return false;

  const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  if (!isWebGL2 && !gl.getExtension('OES_texture_half_float_linear')) {
    return false;
  }

  let testRT: THREE.WebGLRenderTarget | null = null;
  const savedTarget = renderer.getRenderTarget();
  try {
    testRT = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    renderer.setRenderTarget(testRT);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    return complete;
  } catch {
    return false;
  } finally {
    renderer.setRenderTarget(savedTarget);
    testRT?.dispose();
  }
}

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTexturePack;
  private track: TougeTrack;
  private carRig: CarRig;
  private effects: EffectsManager;
  private physics: DriftPhysics;
  private state: DriftPhysicsState;
  private audio: EngineAudio;

  // Fixed-timestep 120Hz physics accumulator & zero-GC interpolation snapshot
  private readonly FIXED_DT = 1 / 120;
  private physicsAccum = 0;
  private prevPos = new THREE.Vector3();
  private prevHeading = 0;
  private prevPitch = 0;
  private prevRoll = 0;
  private prevHeave = 0;
  private prevAirHeight = 0;
  private prevSteer = 0;
  private prevWheelComp: [number, number, number, number] = [0, 0, 0, 0];
  private interpPos = new THREE.Vector3();
  private interpWheelComp: [number, number, number, number] = [0, 0, 0, 0];
  private wheelSpinDeltas: [number, number, number, number] = [0, 0, 0, 0];
  private interpHeading = 0;
  private interpPitch = 0;
  private interpRoll = 0;
  private interpHeave = 0;
  private interpAirHeight = 0;
  private interpSteer = 0;
  private dustAccum = 0;
  private _substepHitPoint = new THREE.Vector3();

  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyDome: ReturnType<typeof createSkyDome>;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private currentEnvTimeOfDay: TimeOfDay | null = null;
  private hasHalfFloat = false;
  private cubeRT: THREE.WebGLCubeRenderTarget | null = null;
  private cubeCamera: THREE.CubeCamera | null = null;
  private cubeFrameCounter = 0;
  private lakeReflector: PlanarReflector;
  private roadReflector: PlanarReflector;
  private reflectorHideList: THREE.Object3D[] = [];
  private composer: EffectComposer | null = null;
  private composerRT: THREE.WebGLRenderTarget | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private colorGradePass: ShaderPass | null = null;
  private godRays: AtmosphericGodRays;
  private weatherSystem: WeatherSystem;
  private wheelSpray: DirectionalSpray;
  private _sunDirTmp = new THREE.Vector3();
  private rivalAI: RivalAI;
  private rivalTel: RivalTelemetry;
  private baseBloomStrength = 0.44;
  private currentBloomStrength = 0.44;
  private currentNitroSurge = 0;
  private isSoftwareGl: boolean;
  private isMobile: boolean = isMobileGraphicsTarget();
  private maxAnisotropy: number;
  private resizeTimers: number[] = [];

  private carId: CarId = 'rx7';
  private rivalCarId: CarId = 'r34';
  private tuning: TuningConfig = { ...DEFAULT_TUNING };
  private timeOfDay: TimeOfDay = 'dusk';
  private weather: WeatherMode = 'clear';
  private graphicsSettings: GraphicsSettings = loadGraphicsSettings();
  private graphicsQuality: GraphicsQuality = this.graphicsSettings.preset === 'custom' ? 'high' : this.graphicsSettings.preset;
  private adaptiveController = new AdaptiveQualityController();
  private lakeFrustum = new THREE.Frustum();
  private lakeProjScreenMatrix = new THREE.Matrix4();
  private lakeBoundSphere = new THREE.Sphere(new THREE.Vector3(85, -5, -45), 98);
  private reflFrameCounter = 0;
  private lastPerfTelemetry: PerformanceTelemetry = {
    fps: 60,
    frameTimeMs: 16.6,
    drawCalls: 0,
    triangles: 0,
    effectiveScale: 1.0,
    adaptStatus: 'optimal',
  };
  private phase: GamePhase = 'title';
  private mode: GameMode = 'free';
  private cameraMode: CameraMode = 'drift';
  private isGaragePreview = false;

  // Photo mode free camera state
  private photoMode = false;
  private photoSettings: PhotoSettings = { ...DEFAULT_PHOTO_SETTINGS };
  private photoYaw = 0.65;
  private photoPitch = 0.22;
  private photoDist = 6.8;
  private photoSmokeAccum = 0;
  private rivalSmokeAccum = 0;
  private tandemScoreAccum = 0;
  private battleResult: 'win' | 'lose' | 'draw' | null = null;
  private tunnelFactor = 0;
  private inTunnel = false;

  private input: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    nitro: false,
    steerAnalog: 0,
  };
  private touchInput: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    nitro: false,
    steerAnalog: 0,
  };
  private effectiveInput: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    nitro: false,
    steerAnalog: 0,
  };
  private prevGamepadCam = false;
  private prevGamepadPause = false;

  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsedTime = 0;
  private hudEmitAccum = 0;
  private timeRemaining = 120;
  private bestScores: Record<GameMode, number> = { free: 0, attack: 0, battle: 0 };

  // Camera damping helpers (zero GC inside loop)
  private camPos = new THREE.Vector3(0, 14, 134);
  private camTarget = new THREE.Vector3(0, 9, 120);
  private camShake = 0;
  private orbitAngle = 0.55;
  private smokeAccum = 0;

  private _v1 = new THREE.Vector3();
  private _v2 = new THREE.Vector3();
  private _v3 = new THREE.Vector3();
  private _right = new THREE.Vector3();
  private _rearL = new THREE.Vector3();
  private _rearR = new THREE.Vector3();
  private mapCx = 0;
  private mapCz = 0;
  private mapSpan = 1;

  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onContextLost?: () => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    initialCar: CarId = 'rx7',
    onContextLost?: () => void,
    initialTuning?: TuningConfig
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onContextLost = onContextLost;
    this.carId = initialCar;
    if (initialTuning) {
      this.tuning = { ...initialTuning };
    }

    // Load saved best scores & preferences
    try {
      const savedFree = Number(localStorage.getItem('touge_best_free') || '0');
      const savedAtk = Number(localStorage.getItem('touge_best_attack') || '0');
      const savedBat = Number(localStorage.getItem('touge_best_battle') || '0');
      if (Number.isFinite(savedFree)) this.bestScores.free = savedFree;
      if (Number.isFinite(savedAtk)) this.bestScores.attack = savedAtk;
      if (Number.isFinite(savedBat)) this.bestScores.battle = savedBat;
      const savedWeather = localStorage.getItem('touge_weather');
      if (savedWeather === 'clear' || savedWeather === 'misty' || savedWeather === 'rain' || savedWeather === 'storm') {
        this.weather = savedWeather;
      }
    } catch {
      // ignore storage errors
    }
    this.adaptiveController.reset(this.graphicsSettings.resolutionScale);

    // Detect software WebGL strictly from renderer string
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isMobile,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    const initMaxDpr = this.isMobile ? 1.25 : 2;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, initMaxDpr));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const { w, h } = this.getViewportSize();
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    // Probe REAL HalfFloat framebuffer completeness (prevents silent black screen in UnrealBloomPass on Mid/High)
    this.hasHalfFloat = !this.isSoftwareGl && probeHalfFloatRenderable(this.renderer);

    // Context loss safety
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);

    // Scene + dynamic Time-of-Day HDR PMREM Environment
    this.scene = new THREE.Scene();
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileCubemapShader();
    this.updateEnvironmentMap(this.timeOfDay);

    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.25, 1300);

    // Sky dome + Atmospheric God-Rays + Fog
    this.skyDome = createSkyDome(0x182542, 0xd9805b);
    this.scene.add(this.skyDome.mesh);
    this.godRays = createAtmosphericGodRays();
    this.scene.add(this.godRays.group);
    this.scene.fog = new THREE.FogExp2(0x9c6d6c, 0.0021);

    // Warm/cool directional key + opposing rim contour light + hemisphere fill rig
    this.hemiLight = new THREE.HemisphereLight(0x627ab0, 0x3a2d28, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffb37a, 2.3);
    this.sunLight.castShadow = !this.isSoftwareGl;
    const initShadowRes = this.graphicsQuality === 'high' ? 2048 : 1024;
    this.sunLight.shadow.mapSize.set(initShadowRes, initShadowRes);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x9ec5ff, 0.68);
    this.rimLight.castShadow = false;
    this.scene.add(this.rimLight);
    this.scene.add(this.rimLight.target);

    // Real-time dynamic CubeCamera reflection (UnsignedByteType avoids mobile HalfFloat mipmap blackouts)
    if (!this.isSoftwareGl) {
      try {
        this.cubeRT = new THREE.WebGLCubeRenderTarget(256, {
          generateMipmaps: true,
          minFilter: THREE.LinearMipmapLinearFilter,
          type: THREE.UnsignedByteType,
        });
        this.cubeCamera = new THREE.CubeCamera(0.75, 950, this.cubeRT);
        this.scene.add(this.cubeCamera);
      } catch {
        this.cubeRT?.dispose();
        this.cubeRT = null;
        this.cubeCamera = null;
      }
    }

    // Build textures, world, car, effects, physics, audio
    this.textures = createProceduralTextures(this.maxAnisotropy);
    this.track = createJapanTougeTrack(this.textures, this.isSoftwareGl);
    this.scene.add(this.track.group);

    // Cache minimap world-to-normalized bounds matching track.ts (* 0.58)
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.track.samples.length; i++) {
      const p = this.track.samples[i].position;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    this.mapCx = (minX + maxX) * 0.5;
    this.mapCz = (minZ + maxZ) * 0.5;
    this.mapSpan = Math.max(1, maxX - minX, maxZ - minZ) * 0.58;

    this.effects = new EffectsManager(this.textures);
    this.scene.add(this.effects.group);

    this.weatherSystem = new WeatherSystem();
    this.weatherSystem.setWeather(this.weather);
    this.weatherSystem.setQuality(this.graphicsQuality);
    this.scene.add(this.weatherSystem.group);

    this.wheelSpray = new DirectionalSpray(this.isMobile ? 180 : 360);
    this.scene.add(this.wheelSpray.mesh);

    this.carRig = createCarModel(this.carId, this.textures, this.tuning, this.maxAnisotropy, this.isSoftwareGl);
    this.scene.add(this.carRig.root);

    this.rivalCarId = this.carId === 'r34' ? 'rx7' : 'r34';
    this.rivalAI = new RivalAI(this.rivalCarId, this.textures, this.track, this.maxAnisotropy, this.isSoftwareGl);
    this.scene.add(this.rivalAI.rig.root);
    this.rivalTel = {
      active: false,
      score: 0,
      gapMeters: 0,
      distanceToPlayer: 999,
      tandemActive: false,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      rearL: new THREE.Vector3(),
      rearR: new THREE.Vector3(),
      slipRatio: 0,
      isDrifting: false,
    };

    // Real-time planar reflections: tranquil mountain lake + car-tracking wet asphalt puddles
    this.lakeReflector = new PlanarReflector({
      geometry: new THREE.CircleGeometry(95, 48),
      textureSize: 512,
      clipBias: 0.004,
      color: 0x0f2438,
      mode: 'lake',
    });
    this.lakeReflector.mesh.position.set(85, -5, -45);
    this.scene.add(this.lakeReflector.mesh);

    this.roadReflector = new PlanarReflector({
      geometry: new THREE.PlaneGeometry(34, 34),
      textureSize: 512,
      clipBias: 0.003,
      mode: 'puddle',
    });
    this.scene.add(this.roadReflector.mesh);
    this.reflectorHideList = [
      this.lakeReflector.mesh,
      this.roadReflector.mesh,
      this.carRig.contactShadowMesh,
      this.carRig.underglowMesh,
    ];

    this.physics = new DriftPhysics();
    this.state = createInitialPhysicsState(this.track);
    this.syncCarTransform();

    this.audio = new EngineAudio();
    this.audio.setProfile(CAR_SPECS[this.carId].soundProfile);
    try {
      if (localStorage.getItem('touge_music_muted') === '1') {
        this.audio.setMusicMuted(true);
      }
    } catch {
      // ignore
    }

    this.applyQualityPreset();
    this.setTimeOfDay(this.timeOfDay);

    // HDR Selective Emissive Bloom post-processing (only when real HalfFloat FBOs are verified complete)
    if (!this.isSoftwareGl && this.hasHalfFloat) {
      try {
        const pr = this.renderer.getPixelRatio();
        this.composerRT = new THREE.WebGLRenderTarget(
          Math.max(1, Math.floor(w * pr)),
          Math.max(1, Math.floor(h * pr)),
          {
            type: THREE.HalfFloatType,
            format: THREE.RGBAFormat,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            samples: 0,
          }
        );
        this.composer = new EffectComposer(this.renderer, this.composerRT);
        this.composer.setPixelRatio(pr);
        this.composer.setSize(w, h);
        this.composer.addPass(new RenderPass(this.scene, this.camera));

        this.bloomPass = new UnrealBloomPass(
          new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
          this.baseBloomStrength,
          0.52,
          1.05
        );
        this.composer.addPass(this.bloomPass);
        this.colorGradePass = createColorGradingPass(this.timeOfDay);
        this.composer.addPass(this.colorGradePass);
        this.composer.addPass(new OutputPass());

        // Verify both composerRT and UnrealBloomPass internal FBO are framebuffer-complete
        const gl = this.renderer.getContext();
        const savedTarget = this.renderer.getRenderTarget();
        this.renderer.setRenderTarget(this.composerRT);
        const composerOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        this.renderer.setRenderTarget(this.bloomPass.renderTargetBright);
        const bloomOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        this.renderer.setRenderTarget(savedTarget);

        if (!composerOk || !bloomOk) {
          this.disableComposer();
        } else {
          // Apply active time-of-day bloom, god-rays & color grading immediately
          this.setTimeOfDay(this.timeOfDay);
          this.syncReflectorOutputMode();
          this.renderer.compile(this.scene, this.camera);
        }
      } catch {
        this.disableComposer();
      }
    } else {
      this.syncReflectorOutputMode();
    }

    this.applyCarReflectionSource();

    // Bind listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleOrientationResize);
    document.addEventListener('fullscreenchange', this.handleOrientationResize);
    document.addEventListener('webkitfullscreenchange', this.handleOrientationResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleTick();
  }

  private getViewportSize(): { w: number; h: number } {
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    return {
      w: Math.max(1, Math.round(cw || vw)),
      h: Math.max(1, Math.round(ch || vh)),
    };
  }

  private handleOrientationResize = () => {
    this.handleResize();
    for (const id of this.resizeTimers) window.clearTimeout(id);
    this.resizeTimers = [
      window.setTimeout(this.handleResize, 120),
      window.setTimeout(this.handleResize, 320),
    ];
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLost?.();
  };

  private handleResize = () => {
    if (this.disposed) return;
    const { w, h } = this.getViewportSize();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer && this.bloomPass) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(w * 0.5)),
        Math.max(1, Math.floor(h * 0.5))
      );
    }
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    this.audio.unlock();

    if (code === 'KeyW' || code === 'ArrowUp') this.input.throttle = true;
    if (code === 'KeyS' || code === 'ArrowDown') this.input.brake = true;
    if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = true;
    if (code === 'KeyD' || code === 'ArrowRight') this.input.right = true;
    if (code === 'Space') this.input.handbrake = true;
    if (code === 'ShiftLeft' || code === 'ShiftRight') this.input.nitro = true;

    if (!e.repeat) {
      if (code === 'KeyC' && this.phase === 'playing' && !this.photoMode) this.cycleCamera();
      if (code === 'KeyR' && this.phase === 'playing' && !this.photoMode) this.resetCarOnTrack();
      if (code === 'KeyP' && this.phase === 'playing') {
        if (this.photoMode) this.exitPhotoMode();
        else this.enterPhotoMode();
      }
      if (code === 'KeyN') this.toggleMusicMute();
      if (code === 'KeyM') this.toggleMute();
      if (code === 'Escape') {
        if (this.photoMode) {
          this.exitPhotoMode();
        } else if (this.phase === 'playing' || this.phase === 'paused') {
          this.setPhase(this.phase === 'playing' ? 'paused' : 'playing');
        }
      }
      if ((code === 'Enter' || code === 'Space') && this.phase === 'title') {
        this.startRace(this.mode);
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') this.input.throttle = false;
    if (code === 'KeyS' || code === 'ArrowDown') this.input.brake = false;
    if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = false;
    if (code === 'KeyD' || code === 'ArrowRight') this.input.right = false;
    if (code === 'Space') this.input.handbrake = false;
    if (code === 'ShiftLeft' || code === 'ShiftRight') this.input.nitro = false;
  };

  private handleBlur = () => {
    this.input.throttle = false;
    this.input.brake = false;
    this.input.left = false;
    this.input.right = false;
    this.input.handbrake = false;
    this.input.nitro = false;
    this.input.steerAnalog = 0;
    this.touchInput.throttle = false;
    this.touchInput.brake = false;
    this.touchInput.left = false;
    this.touchInput.right = false;
    this.touchInput.handbrake = false;
    this.touchInput.nitro = false;
    this.touchInput.steerAnalog = 0;
  };

  public setTouchInput(partial: Partial<InputState>) {
    this.audio.unlock();
    Object.assign(this.touchInput, partial);
  }

  private pollCombinedInput(): InputState {
    let gpThrottle = false;
    let gpBrake = false;
    let gpHandbrake = false;
    let gpNitro = false;
    let gpSteer = 0;

    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      const pads = navigator.getGamepads();
      const gp = pads?.[0] ?? pads?.[1];
      if (gp) {
        const rawX = gp.axes[0] ?? 0;
        if (Math.abs(rawX) > 0.12) {
          gpSteer = -Math.sign(rawX) * Math.min(1, (Math.abs(rawX) - 0.12) / 0.88);
        }
        gpThrottle = (gp.buttons[7]?.value ?? 0) > 0.2 || Boolean(gp.buttons[0]?.pressed);
        gpBrake = (gp.buttons[6]?.value ?? 0) > 0.2;
        gpHandbrake = Boolean(gp.buttons[1]?.pressed) || Boolean(gp.buttons[5]?.pressed);
        gpNitro = Boolean(gp.buttons[2]?.pressed) || Boolean(gp.buttons[4]?.pressed);

        const camPressed = Boolean(gp.buttons[3]?.pressed);
        if (camPressed && !this.prevGamepadCam && this.phase === 'playing') {
          this.cycleCamera();
        }
        this.prevGamepadCam = camPressed;

        const pausePressed = Boolean(gp.buttons[9]?.pressed);
        if (pausePressed && !this.prevGamepadPause && (this.phase === 'playing' || this.phase === 'paused')) {
          this.setPhase(this.phase === 'playing' ? 'paused' : 'playing');
        }
        this.prevGamepadPause = pausePressed;
      }
    }

    const analog = Math.abs(gpSteer) > Math.abs(this.touchInput.steerAnalog)
      ? gpSteer
      : this.touchInput.steerAnalog;

    this.effectiveInput.throttle = this.input.throttle || this.touchInput.throttle || gpThrottle;
    this.effectiveInput.brake = this.input.brake || this.touchInput.brake || gpBrake;
    this.effectiveInput.left = this.input.left || this.touchInput.left;
    this.effectiveInput.right = this.input.right || this.touchInput.right;
    this.effectiveInput.handbrake = this.input.handbrake || this.touchInput.handbrake || gpHandbrake;
    this.effectiveInput.nitro = this.input.nitro || this.touchInput.nitro || gpNitro;
    this.effectiveInput.steerAnalog = analog;
    return this.effectiveInput;
  }

  public startRace(mode: GameMode) {
    this.audio.unlock();
    this.mode = mode;
    this.phase = 'playing';
    this.photoMode = false;
    this.battleResult = null;
    this.tandemScoreAccum = 0;
    this.timeRemaining = mode === 'attack' || mode === 'battle' ? 120 : 0;
    this.isGaragePreview = false;
    this.physics.reset(this.state, this.track);
    this.physicsAccum = 0;
    this.capturePhysicsSnapshot();
    this.effects.clearSkids();

    if (mode === 'battle') {
      this.rivalAI.setActive(true);
      this.rivalAI.reset(this.state.trackIndex);
    } else {
      this.rivalAI.setActive(false);
    }

    this.syncCarTransform();
    this.setTimeOfDay(this.timeOfDay);
    // Snap chase cam smoothly behind car on launch
    const fx = -Math.sin(this.state.heading);
    const fz = -Math.cos(this.state.heading);
    this.camPos.set(this.state.position.x - fx * 9.5, this.state.position.y + 3.8, this.state.position.z - fz * 9.5);
    this.camTarget.set(this.state.position.x + fx * 6, this.state.position.y + 1.2, this.state.position.z + fz * 6);
    this.emitHud();
  }

  public setPhase(phase: GamePhase) {
    this.phase = phase;
    if (phase === 'playing') {
      this.physicsAccum = 0;
      this.capturePhysicsSnapshot();
    }
    if (phase !== 'playing') {
      this.photoMode = false;
    }
    if (phase === 'title') {
      this.rivalAI.setActive(false);
      this.battleResult = null;
      this.physics.reset(this.state, this.track);
      this.physicsAccum = 0;
      this.capturePhysicsSnapshot();
      this.effects.clearSkids();
      this.syncCarTransform();
      this.setTimeOfDay(this.timeOfDay);
    }
    this.emitHud();
  }

  public setGaragePreview(open: boolean) {
    this.isGaragePreview = open;
  }

  public resetCarOnTrack() {
    const sp = this.track.samples[this.state.trackIndex];
    this.state.position.copy(sp.position);
    this.state.heading = Math.atan2(-sp.tangent.x, -sp.tangent.z);
    this.state.velocity.set(0, 0, 0);
    this.state.angularVel = 0;
    this.state.driftScoreCurrent = 0;
    this.state.driftMultiplier = 1;
    this.state.chassisHeave = 0;
    this.state.wheelComp[0] = this.state.wheelComp[1] = this.state.wheelComp[2] = this.state.wheelComp[3] = 0;
    this.physicsAccum = 0;
    this.capturePhysicsSnapshot();
    this.effects.clearSkids();
    this.syncCarTransform();
  }

  public setCar(carId: CarId) {
    if (this.carId === carId) return;
    this.carId = carId;
    this.scene.remove(this.carRig.root);
    this.carRig.dispose();
    this.carRig = createCarModel(carId, this.textures, this.tuning, this.maxAnisotropy, this.isSoftwareGl);
    this.scene.add(this.carRig.root);

    const nextRivalCar: CarId = carId === 'r34' ? 'rx7' : 'r34';
    if (nextRivalCar !== this.rivalCarId) {
      this.rivalCarId = nextRivalCar;
      const wasActive = this.rivalAI.active;
      this.scene.remove(this.rivalAI.rig.root);
      this.rivalAI.dispose();
      this.rivalAI = new RivalAI(nextRivalCar, this.textures, this.track, this.maxAnisotropy, this.isSoftwareGl);
      this.rivalAI.setActive(wasActive);
      if (wasActive) this.rivalAI.reset(this.state.trackIndex);
      this.scene.add(this.rivalAI.rig.root);
    }

    this.reflectorHideList = [
      this.lakeReflector.mesh,
      this.roadReflector.mesh,
      this.carRig.contactShadowMesh,
      this.carRig.underglowMesh,
    ];
    this.audio.setProfile(CAR_SPECS[carId].soundProfile);
    this.applyCarReflectionSource();
    this.syncCarTransform();
  }

  private disableComposer() {
    this.bloomPass?.dispose();
    this.colorGradePass?.dispose();
    this.composerRT?.dispose();
    this.composer?.dispose();
    this.composer = null;
    this.composerRT = null;
    this.bloomPass = null;
    this.colorGradePass = null;
    this.syncReflectorOutputMode();
  }

  private syncReflectorOutputMode() {
    const usingComposer = this.isComposerActive();
    this.lakeReflector.setLinearOutput(usingComposer);
    this.roadReflector.setLinearOutput(usingComposer);
  }

  private applyCarReflectionSource() {
    const refl = this.graphicsSettings.reflectionQuality;
    const useCube = Boolean(
      this.cubeRT && !this.isSoftwareGl && (refl === 'high' || refl === 'ultra')
    );
    const envMap = useCube ? this.cubeRT!.texture : null;
    this.carRig.bodyMaterial.envMap = envMap;
    this.carRig.bodyMaterial.needsUpdate = true;
    this.carRig.glassMat.envMap = envMap;
    this.carRig.glassMat.needsUpdate = true;
  }

  private updateEnvironmentMap(tod: TimeOfDay) {
    if (this.currentEnvTimeOfDay === tod && this.envRT) return;
    this.currentEnvTimeOfDay = tod;
    const envScene = createSkyEnvironmentScene(ATMOSPHERES[tod]);
    const nextRT = this.pmremGenerator.fromScene(envScene, 0.04);
    this.scene.environment = nextRT.texture;
    this.envRT?.dispose();
    this.envRT = nextRT;
    envScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }

  public updateTuning(next: TuningConfig) {
    this.tuning = { ...next };
    this.carRig.applyTuning(this.tuning, this.maxAnisotropy);
  }

  public setWeather(w: WeatherMode) {
    this.weather = w;
    this.weatherSystem.setWeather(w);
    try {
      localStorage.setItem('touge_weather', w);
    } catch {
      // ignore
    }
    this.setTimeOfDay(this.timeOfDay);
    this.emitHud();
  }

  public getGraphicsSettings(): GraphicsSettings {
    return { ...this.graphicsSettings };
  }

  public getPerformanceTelemetry(): PerformanceTelemetry {
    return this.lastPerfTelemetry;
  }

  public setGraphicsQuality(q: GraphicsQuality) {
    this.setGraphicsSettings({ ...GRAPHICS_PRESETS[q] });
  }

  public setGraphicsSettings(next: GraphicsSettings) {
    const prevScale = this.graphicsSettings.resolutionScale;
    this.graphicsSettings = { ...next };
    this.graphicsQuality = next.preset === 'custom'
      ? (next.postProcessing === 'off' ? 'low' : next.reflectionQuality === 'ultra' ? 'ultra' : next.reflectionQuality === 'high' ? 'high' : 'medium')
      : next.preset;
    saveGraphicsSettings(this.graphicsSettings);

    if (Math.abs(next.resolutionScale - prevScale) > 0.005 || !next.autoAdapt) {
      this.adaptiveController.reset(next.resolutionScale);
    }

    this.weatherSystem.setQuality(this.graphicsQuality);
    this.applyQualityPreset();
    this.setTimeOfDay(this.timeOfDay);
    this.emitHud();
  }

  private isComposerActive(): boolean {
    return Boolean(
      this.composer &&
      this.bloomPass &&
      this.graphicsSettings.postProcessing !== 'off' &&
      !this.isSoftwareGl
    );
  }

  private applyQualityPreset() {
    const gs = this.graphicsSettings;
    const vd = getViewDistanceParams(gs.viewDistance);
    const detailFrac = getEnvironmentDetailFraction(gs.environmentDetail);
    const particleScale = getParticleScale(gs.particleQuality);

    this.track.setDetailFraction(detailFrac);
    this.track.setVolumetricsEnabled(gs.postProcessing !== 'off' && gs.environmentDetail !== 'low');
    this.track.setAOIntensity(gs.ambientOcclusion === 'high' ? 0.85 : gs.ambientOcclusion === 'low' ? 0.45 : 0);
    this.effects.setParticleScale(particleScale);
    this.weatherSystem.setParticleScale(particleScale);

    // Update camera draw distance
    this.camera.far = vd.far;
    this.camera.updateProjectionMatrix();

    // Update car & road contact shadow visibility based on AO tier
    this.carRig.contactShadowMesh.visible = gs.ambientOcclusion !== 'off';

    if (this.colorGradePass) {
      this.colorGradePass.enabled = gs.postProcessing !== 'off';
      this.colorGradePass.uniforms.uAOStrength.value =
        gs.ambientOcclusion === 'high' ? 0.65 : gs.ambientOcclusion === 'low' ? 0.3 : 0;
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = gs.postProcessing === 'full';
    }

    // Update texture anisotropy tier safely (cap at 4x on mobile GPUs)
    const anisoCap = this.isMobile ? Math.min(4, this.maxAnisotropy) : this.maxAnisotropy;
    const targetAniso = gs.textureQuality === 'low' ? 1 : gs.textureQuality === 'medium' ? Math.min(4, anisoCap) : anisoCap;
    if (this.textures.asphaltMap.anisotropy !== targetAniso) {
      this.textures.asphaltMap.anisotropy = targetAniso;
      this.textures.asphaltNormal.anisotropy = targetAniso;
      this.textures.asphaltRoughness.anisotropy = targetAniso;
      this.textures.concreteMap.anisotropy = targetAniso;
      this.textures.guardrailMap.anisotropy = targetAniso;
      this.textures.terrainMap.anisotropy = targetAniso;
      this.textures.asphaltMap.needsUpdate = true;
      this.textures.asphaltNormal.needsUpdate = true;
      this.textures.asphaltRoughness.needsUpdate = true;
    }

    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.effects.setPixelRatio(1);
      this.syncReflectorOutputMode();
      this.applyCarReflectionSource();
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const maxDpr = this.isMobile ? 1.25 : 2.0;
    const activeScale = gs.autoAdapt ? this.adaptiveController.dynamicScale : gs.resolutionScale;
    const effectivePR = Math.min(maxDpr, Math.max(0.5, dpr * activeScale));
    this.renderer.setPixelRatio(effectivePR);
    this.effects.setPixelRatio(effectivePR);

    const shadowTexCap = this.isMobile
      ? Math.min(1024, this.renderer.capabilities.maxTextureSize)
      : this.renderer.capabilities.maxTextureSize;
    const targetShadowSize = getShadowMapSize(gs.shadowQuality, shadowTexCap);
    if (targetShadowSize <= 0) {
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
    } else {
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.bias = targetShadowSize >= 2048 ? -0.0004 : -0.0006;
      this.sunLight.shadow.normalBias = targetShadowSize >= 2048 ? 0.025 : 0.032;
      if (this.sunLight.shadow.mapSize.x !== targetShadowSize) {
        this.sunLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
    }

    const { w, h } = this.getViewportSize();
    this.renderer.setSize(w, h);
    if (this.composer && this.bloomPass) {
      this.composer.setPixelRatio(effectivePR);
      this.composer.setSize(w, h);
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(w * 0.5)),
        Math.max(1, Math.floor(h * 0.5))
      );
    }
    this.syncReflectorOutputMode();
    this.applyCarReflectionSource();
  }

  public toggleMusicMute() {
    this.audio.unlock();
    const next = !this.audio.isMusicMuted();
    this.audio.setMusicMuted(next);
    try {
      localStorage.setItem('touge_music_muted', next ? '1' : '0');
    } catch {
      // ignore
    }
    this.emitHud();
  }

  public enterPhotoMode() {
    if (this.phase !== 'playing') return;
    this.photoMode = true;
    this.isGaragePreview = false;
    this.photoYaw = this.state.heading + 0.68;
    this.photoPitch = 0.22;
    this.photoDist = 6.9;
    this.photoSettings = {
      ...DEFAULT_PHOTO_SETTINGS,
      exposure: ATMOSPHERES[this.timeOfDay].exposure,
      bloom: this.baseBloomStrength,
    };
    this.emitHud();
  }

  public exitPhotoMode() {
    this.photoMode = false;
    this.setTimeOfDay(this.timeOfDay);
    this.emitHud();
  }

  public updatePhotoSettings(partial: Partial<PhotoSettings>) {
    this.photoSettings = { ...this.photoSettings, ...partial };
    if (this.photoMode) {
      this.renderer.toneMappingExposure = this.photoSettings.exposure;
      if (this.bloomPass) {
        this.bloomPass.strength = this.photoSettings.bloom;
      }
      if (this.colorGradePass) {
        applyPhotoFilter(this.colorGradePass, this.timeOfDay, this.photoSettings.filter);
      }
    }
  }

  public adjustPhotoCamera(dx: number, dy: number, zoomDelta: number) {
    if (!this.photoMode) return;
    this.photoYaw -= dx * 0.007;
    this.photoPitch = THREE.MathUtils.clamp(this.photoPitch + dy * 0.006, 0.06, 1.18);
    this.photoDist = THREE.MathUtils.clamp(this.photoDist + zoomDelta * 0.012, 3.2, 22);
  }

  public resetPhotoCamera() {
    this.photoYaw = this.state.heading + 0.68;
    this.photoPitch = 0.22;
    this.photoDist = 6.9;
  }

  public capturePhotoDataUrl(): string {
    // Render synchronously right before reading back buffer so PNG is never blank
    this.camera.updateMatrixWorld();
    if (this.isComposerActive() && this.composer) {
      try {
        this.composer.render();
      } catch {
        this.disableComposer();
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
    return this.renderer.domElement.toDataURL('image/png');
  }

  public setTimeOfDay(tod: TimeOfDay) {
    this.timeOfDay = tod;
    const p = ATMOSPHERES[tod];
    const wp = getWeatherParams(this.weather);

    const skyTop = new THREE.Color(p.skyTop).lerp(new THREE.Color(wp.cloudTint), wp.mistFactor * 0.45);
    const skyHorizon = new THREE.Color(p.skyHorizon).lerp(new THREE.Color(wp.cloudTint || p.fogColor), wp.mistFactor * 0.52);
    this._sunDirTmp.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]).normalize();
    this.skyDome.uniforms.uTop.value.copy(skyTop);
    this.skyDome.uniforms.uHorizon.value.copy(skyHorizon);
    this.skyDome.uniforms.uSunDir.value.copy(this._sunDirTmp);
    this.skyDome.uniforms.uSunColor.value.setHex(p.sunColor);
    this.skyDome.uniforms.uNightFactor.value = p.nightFactor;
    this.skyDome.uniforms.uCloudCover.value = Math.min(1, 0.28 + wp.mistFactor * 0.45 + wp.rainIntensity * 0.42);
    this.track.setSunDir(this._sunDirTmp);
    const carWet = Math.max(tod === 'midnight' ? 0.42 : tod === 'dusk' ? 0.28 : 0.12, wp.wetness);
    this.track.setWetness(Math.max(tod === 'midnight' ? 0.62 : tod === 'dusk' ? 0.42 : 0.16, wp.wetness));
    this.carRig.setWetness(carWet);
    this.rivalAI.rig.setWetness(carWet);
    if (this.scene.fog instanceof THREE.FogExp2) {
      const vd = getViewDistanceParams(this.graphicsSettings.viewDistance);
      this.scene.fog.color.setHex(p.fogColor).lerp(new THREE.Color(0x283344), wp.mistFactor * 0.35);
      this.scene.fog.density = p.fogDensity * wp.fogMult * vd.fogMult;
    }
    this.wheelSpray.setAtmosphere(
      p.sunPos,
      p.sunColor,
      this.scene.fog instanceof THREE.FogExp2 ? this.scene.fog.color.getHex() : p.fogColor
    );
    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity * wp.sunDim;
    this.rimLight.color.setHex(tod === 'dawn' ? 0xc2d8ff : tod === 'midnight' ? 0x6ea0f5 : 0x9ec5ff);
    this.rimLight.intensity = (tod === 'midnight' ? 0.52 : tod === 'dusk' ? 0.72 : 0.62) * (0.75 + wp.sunDim * 0.25);
    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity * (0.7 + wp.sunDim * 0.3);
    this.renderer.toneMappingExposure = this.photoMode ? this.photoSettings.exposure : p.exposure;
    this.updateEnvironmentMap(tod);

    const lampBase = tod === 'midnight' ? 58 : tod === 'dusk' ? 38 : 10;
    const lampBoost = this.weather === 'storm' ? 1.38 : this.weather === 'rain' ? 1.22 : 1.0;
    for (const pt of this.track.streetLampLights) {
      pt.intensity = lampBase * lampBoost;
    }

    const reflAtm = {
      skyTop: skyTop.getHex(),
      skyHorizon: skyHorizon.getHex(),
      fogColor: this.scene.fog instanceof THREE.FogExp2 ? this.scene.fog.color.getHex() : p.fogColor,
      fogDensity: p.fogDensity * wp.fogMult,
      sunPos: p.sunPos,
      sunColor: p.sunColor,
      wetness: Math.max(tod === 'midnight' ? 0.72 : tod === 'dusk' ? 0.55 : 0.32, wp.wetness),
      waterColor: tod === 'midnight' ? 0x060f1c : tod === 'dusk' ? 0x13263d : 0x1b3a56,
    };
    this.lakeReflector.setAtmosphere(reflAtm);
    this.roadReflector.setAtmosphere(reflAtm);

    // Tune disciplined selective HDR bloom so paint reflections, snow & sky stay crisp while lamps, rotors & taillights glow
    if (tod === 'midnight') {
      this.baseBloomStrength = 0.52;
      if (this.bloomPass) {
        this.bloomPass.radius = 0.52;
        this.bloomPass.threshold = 1.02;
      }
    } else if (tod === 'dusk') {
      this.baseBloomStrength = 0.36;
      if (this.bloomPass) {
        this.bloomPass.radius = 0.44;
        this.bloomPass.threshold = 1.16;
      }
    } else {
      this.baseBloomStrength = 0.22;
      if (this.bloomPass) {
        this.bloomPass.radius = 0.38;
        this.bloomPass.threshold = 1.32;
      }
    }
    this.currentBloomStrength = this.photoMode ? this.photoSettings.bloom : this.baseBloomStrength;
    if (this.bloomPass) this.bloomPass.strength = this.currentBloomStrength;

    // Update atmospheric volumetric god-rays + color grading preset
    const rayIntensity = (tod === 'dusk' ? 0.2 : tod === 'dawn' ? 0.16 : 0.085) * wp.sunDim;
    const rayColor = tod === 'midnight' ? 0x8cb8ff : tod === 'dusk' ? 0xffb370 : 0xffe4b8;
    this.godRays.setAtmosphere(p.sunPos, rayColor, rayIntensity);
    if (this.colorGradePass) {
      if (this.photoMode) {
        applyPhotoFilter(this.colorGradePass, tod, this.photoSettings.filter);
      } else {
        applyColorGradePreset(this.colorGradePass, tod);
      }
    }
  }

  public cycleCamera() {
    const order: CameraMode[] = ['drift', 'chase', 'hood', 'orbit'];
    const nextIdx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[nextIdx];
    this.emitHud();
  }

  public toggleMute() {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  public rotateOrbit(deltaX: number) {
    this.orbitAngle -= deltaX * 0.008;
  }

  private capturePhysicsSnapshot() {
    this.prevPos.copy(this.state.position);
    this.prevHeading = this.state.heading;
    this.prevPitch = this.state.bodyPitch;
    this.prevRoll = this.state.bodyRoll;
    this.prevHeave = this.state.chassisHeave;
    this.prevAirHeight = this.state.airHeight;
    this.prevSteer = this.state.steerVisual;
    for (let i = 0; i < 4; i++) this.prevWheelComp[i] = this.state.wheelComp[i];
  }

  private syncCarTransform(alpha = 1) {
    if (alpha >= 0.999) {
      this.interpPos.copy(this.state.position);
      this.interpHeading = this.state.heading;
      this.interpPitch = this.state.bodyPitch;
      this.interpRoll = this.state.bodyRoll;
      this.interpHeave = this.state.chassisHeave;
      this.interpAirHeight = this.state.airHeight;
      this.interpSteer = this.state.steerVisual;
      for (let i = 0; i < 4; i++) this.interpWheelComp[i] = this.state.wheelComp[i];
    } else {
      this.interpPos.lerpVectors(this.prevPos, this.state.position, alpha);
      this.interpHeading = THREE.MathUtils.lerp(this.prevHeading, this.state.heading, alpha);
      this.interpPitch = THREE.MathUtils.lerp(this.prevPitch, this.state.bodyPitch, alpha);
      this.interpRoll = THREE.MathUtils.lerp(this.prevRoll, this.state.bodyRoll, alpha);
      this.interpHeave = THREE.MathUtils.lerp(this.prevHeave, this.state.chassisHeave, alpha);
      this.interpAirHeight = THREE.MathUtils.lerp(this.prevAirHeight, this.state.airHeight, alpha);
      this.interpSteer = THREE.MathUtils.lerp(this.prevSteer, this.state.steerVisual, alpha);
      for (let i = 0; i < 4; i++) {
        this.interpWheelComp[i] = THREE.MathUtils.lerp(this.prevWheelComp[i], this.state.wheelComp[i], alpha);
      }
    }
    this.carRig.root.position.set(this.interpPos.x, this.interpPos.y + this.interpAirHeight, this.interpPos.z);
    this.carRig.root.rotation.set(0, this.interpHeading, 0);
    this.carRig.bodyGroup.rotation.set(this.interpPitch, 0, this.interpRoll);
    this.carRig.contactShadowMesh.position.y = 0.04 - this.interpAirHeight;
    (this.carRig.contactShadowMesh.material as THREE.MeshBasicMaterial).opacity =
      Math.max(0.28, 0.72 - this.interpAirHeight * 1.4);
  }

  private scheduleTick() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const status = sync && gl.getSyncParameter ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync && gl.deleteSync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(() => {
            this.tick();
            this.scheduleTick();
          }, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(() => {
        this.tick();
        this.scheduleTick();
      });
    }
  }

  private tick() {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsedTime += dt;

    const atm = ATMOSPHERES[this.timeOfDay];
    const wp = getWeatherParams(this.weather);
    const ctrl = this.pollCombinedInput();
    const simRunning = this.phase === 'playing' && !this.photoMode;

    // Smooth tunnel factor for echo reverb + rain muffling (tunnel spans s in [0.74, 0.88])
    const s = this.state.progress;
    const rawTunnel = s >= 0.725 && s <= 0.895
      ? Math.min(1, Math.min((s - 0.725) / 0.015, (0.895 - s) / 0.015))
      : 0;
    this.tunnelFactor = THREE.MathUtils.damp(this.tunnelFactor, rawTunnel, 5.5, dt);
    this.inTunnel = s >= 0.74 && s <= 0.88;

    // Fixed 120Hz physics timestep with smooth state interpolation (consistent across 30/60/144 FPS)
    let interpAlpha = 1;
    if (simRunning) {
      this.physicsAccum = Math.min(this.physicsAccum + dt, this.FIXED_DT * 6);
      const spec = CAR_SPECS[this.carId];
      let maxWallHit = 0;
      let sumBanked = 0;
      while (this.physicsAccum >= this.FIXED_DT) {
        this.capturePhysicsSnapshot();
        this.physics.step(this.state, ctrl, this.tuning, spec, this.track, this.FIXED_DT, wp.gripMult);
        if (this.state.wallHitStrength > maxWallHit) {
          maxWallHit = this.state.wallHitStrength;
          this._substepHitPoint.copy(this.state.wallHitPoint);
        }
        if (this.state.justBankedScore > 0) {
          sumBanked += this.state.justBankedScore;
        }
        this.physicsAccum -= this.FIXED_DT;
      }
      if (maxWallHit > 0) {
        this.state.wallHitStrength = maxWallHit;
        this.state.wallHitPoint.copy(this._substepHitPoint);
      }
      if (sumBanked > 0) {
        this.state.justBankedScore = sumBanked;
      }
      interpAlpha = this.physicsAccum / this.FIXED_DT;

      // Update 1v1 AI drift rival in battle mode
      if (this.mode === 'battle') {
        this.rivalTel = this.rivalAI.update(
          dt,
          this.elapsedTime,
          this.state.position,
          this.state.progress,
          this.state.lapNumber,
          this.state.isDrifting,
          atm.nightFactor,
          wp.gripMult
        );

        // Tandem drift proximity bonus!
        if (this.rivalTel.tandemActive) {
          this.tandemScoreAccum += dt * 420;
          if (this.tandemScoreAccum >= 1) {
            const pts = Math.floor(this.tandemScoreAccum);
            this.tandemScoreAccum -= pts;
            this.state.driftScoreCurrent += pts;
          }
        }
      } else {
        this.rivalTel.active = false;
        this.rivalTel.tandemActive = false;
        this.rivalTel.distanceToPlayer = 999;
      }

      if (this.state.justBankedScore > 0) {
        this.audio.playScoreChime(this.state.driftMultiplier);
        if (this.state.totalScore > this.bestScores[this.mode]) {
          this.bestScores[this.mode] = this.state.totalScore;
          try {
            localStorage.setItem(`touge_best_${this.mode}`, String(this.bestScores[this.mode]));
          } catch {
            // ignore
          }
        }
      }

      if (this.state.wallHitStrength > 0.08) {
        this.camShake = Math.min(0.65, this.camShake + this.state.wallHitStrength * 0.52);
        this.audio.playImpact(this.state.wallHitStrength);
        this.effects.spawnSparks(this.state.wallHitPoint, this.state.velocity, Math.ceil(this.state.wallHitStrength * 14), 0xffcc44);
      }

      // Drift Attack / 1v1 Battle countdown timer
      if (this.mode === 'attack' || this.mode === 'battle') {
        this.timeRemaining = Math.max(0, this.timeRemaining - dt);
        if (this.timeRemaining <= 0) {
          if (this.state.driftScoreCurrent >= 50) {
            this.state.totalScore += Math.round(this.state.driftScoreCurrent) * this.state.driftMultiplier;
            this.state.driftScoreCurrent = 0;
          }
          if (this.mode === 'battle') {
            if (this.state.totalScore > this.rivalTel.score) this.battleResult = 'win';
            else if (this.state.totalScore < this.rivalTel.score) this.battleResult = 'lose';
            else this.battleResult = 'draw';
          }
          if (this.state.totalScore > this.bestScores[this.mode]) {
            this.bestScores[this.mode] = this.state.totalScore;
            try {
              localStorage.setItem(`touge_best_${this.mode}`, String(this.bestScores[this.mode]));
            } catch {
              // ignore
            }
          }
          this.phase = 'finished';
          this.emitHud();
        }
      }
    } else if (this.phase === 'title') {
      this.orbitAngle += dt * 0.19;
    }

    // Sync interpolated car transform, independent 4-corner suspension, per-wheel omega spin & brake rotor glow
    this.syncCarTransform(simRunning ? interpAlpha : 1);
    const wheelSpinDelta = simRunning ? (this.state.vForward * dt) / (this.carRig.wheels[0]?.radius || 0.34) : 0;
    for (let i = 0; i < 4; i++) {
      this.wheelSpinDeltas[i] = simRunning ? this.state.wheelOmega[i] * dt : 0;
    }
    this.carRig.updateWheels(
      this.interpSteer,
      wheelSpinDelta,
      this.tuning.camber,
      this.tuning.rideHeight,
      this.interpWheelComp,
      this.interpHeave,
      simRunning ? this.state.chassisVib : 0,
      this.wheelSpinDeltas
    );
    this.carRig.setBrakeHeat(this.state.brakeHeat);

    // Dynamic lights, volumetric headlight/brake haze & exhaust flames
    const braking = this.photoMode ? false : ctrl.brake || ctrl.handbrake;
    const reversing = this.state.gear === -1;
    const nightBoost = Math.min(1, atm.nightFactor + wp.mistFactor * 0.25);
    this.carRig.setLights(braking, reversing, nightBoost);
    this.carRig.updateVolumetrics(this.elapsedTime, braking, nightBoost, this.state.isNitroActive);
    const flameIntensity = this.state.isNitroActive ? 0.95 : this.state.backfirePulse;
    this.carRig.setExhaustFlames(flameIntensity, this.state.isNitroActive);

    // Emit tire smoke, wet rain spray & skid marks behind rear tires!
    const spec = CAR_SPECS[this.carId];
    this._right.set(Math.cos(this.state.heading), 0, -Math.sin(this.state.heading));
    const fx = -Math.sin(this.state.heading);
    const fz = -Math.cos(this.state.heading);
    const halfTrack = spec.trackWidth * 0.5;
    const rearOffset = spec.wheelBase * 0.5;

    this._rearL.set(
      this.state.position.x - fx * rearOffset - this._right.x * halfTrack,
      this.state.position.y,
      this.state.position.z - fz * rearOffset - this._right.z * halfTrack
    );
    this._rearR.set(
      this.state.position.x - fx * rearOffset + this._right.x * halfTrack,
      this.state.position.y,
      this.state.position.z - fz * rearOffset + this._right.z * halfTrack
    );

    if (simRunning) {
      const rearLOnShoulder = this.state.wheelSurface[2] === 'shoulder' && this.state.wheelGrounded[2];
      const rearROnShoulder = this.state.wheelSurface[3] === 'shoulder' && this.state.wheelGrounded[3];
      const onPaved = this.state.wheelSurface[2] !== 'shoulder' && this.state.wheelSurface[3] !== 'shoulder';
      const isSkidding = (this.state.slipRatio > 0.14 || (ctrl.handbrake && this.state.speedKmh > 18) || (this.state.absActive && this.state.speedKmh > 25))
        && (this.state.wheelGrounded[2] || this.state.wheelGrounded[3]);
      this.effects.updateSkids(
        this._rearL,
        this._rearR,
        this._right,
        isSkidding && onPaved,
        Math.max(this.state.slipRatio, this.state.absActive ? 0.42 : 0)
      );

      if (isSkidding) {
        this.smokeAccum += dt * (12 + this.state.slipRatio * 24);
        while (this.smokeAccum >= 1) {
          this.smokeAccum -= 1;
          if (wp.rainIntensity > 0.4 && Math.random() < 0.55) {
            this.wheelSpray.emit(this._rearL, this.state.velocity, 0.75 + this.state.slipRatio * 0.7, 0.95);
            this.wheelSpray.emit(this._rearR, this.state.velocity, 0.75 + this.state.slipRatio * 0.7, 0.95);
            if (Math.random() < 0.45) {
              this.effects.spawnRainSpray(this._rearL, this.state.velocity, this.state.slipRatio);
              this.effects.spawnRainSpray(this._rearR, this.state.velocity, this.state.slipRatio);
            }
          } else if (onPaved) {
            this.effects.spawnSmoke(this._rearL, this.state.velocity, this.state.slipRatio);
            this.effects.spawnSmoke(this._rearR, this.state.velocity, this.state.slipRatio);
          }
        }
      }

      // Warm gravel dust plume when clipping the worn outer shoulder at speed
      if ((rearLOnShoulder || rearROnShoulder) && this.state.speedKmh > 22 && !this.inTunnel) {
        const dustInt = Math.min(1, (this.state.speedKmh / 95) + (this.state.isDrifting ? 0.35 : 0));
        this.dustAccum += dt * (14 * dustInt);
        while (this.dustAccum >= 1) {
          this.dustAccum -= 1;
          if (rearLOnShoulder) this.effects.spawnDust(this._rearL, this.state.velocity, dustInt);
          if (rearROnShoulder) this.effects.spawnDust(this._rearR, this.state.velocity, dustInt);
        }
      }

      // Rooster-tail torn-wisp wet spray at speed in rain/storm even when driving straight
      if (wp.rainIntensity > 0.4 && this.state.speedKmh > 38 && !this.inTunnel) {
        this.photoSmokeAccum += dt * (wp.rainIntensity * 14 * Math.min(1.5, this.state.speedKmh / 100));
        while (this.photoSmokeAccum >= 1) {
          this.photoSmokeAccum -= 1;
          const spAmt = 0.65 + Math.min(0.85, this.state.speedKmh / 140);
          this.wheelSpray.emit(this._rearL, this.state.velocity, spAmt, 0.85);
          this.wheelSpray.emit(this._rearR, this.state.velocity, spAmt, 0.85);
        }
      }

      // Rival smoke / torn-wisp rain spray
      if (this.rivalTel.active && (this.rivalTel.isDrifting || (wp.rainIntensity > 0.4 && !this.inTunnel))) {
        this.rivalSmokeAccum += dt * (this.rivalTel.isDrifting ? 14 : 7);
        while (this.rivalSmokeAccum >= 1) {
          this.rivalSmokeAccum -= 1;
          if (wp.rainIntensity > 0.4) {
            this.wheelSpray.emit(this.rivalTel.rearL, this.rivalTel.velocity, 0.75 + this.rivalTel.slipRatio * 0.5, 0.85);
            this.wheelSpray.emit(this.rivalTel.rearR, this.rivalTel.velocity, 0.75 + this.rivalTel.slipRatio * 0.5, 0.85);
          } else {
            this.effects.spawnSmoke(this.rivalTel.rearL, this.rivalTel.velocity, this.rivalTel.slipRatio);
            this.effects.spawnSmoke(this.rivalTel.rearR, this.rivalTel.velocity, this.rivalTel.slipRatio);
          }
        }
      }

      this.effects.update(dt, this.state.position);
      this.wheelSpray.update(dt);
      this.weatherSystem.update(dt, this.state.position, this.state.velocity, this.inTunnel, () => {
        this.audio.playThunder();
      });
    }

    // Lightning flash boosts directional sun + sky momentarily during storm
    const flash = this.weatherSystem.lightningFlash;
    this.skyDome.uniforms.uTime.value = this.elapsedTime;
    this.skyDome.uniforms.uFlash.value = flash;
    this.sunLight.intensity = atm.sunIntensity * wp.sunDim + flash * 5.8;
    this.hemiLight.intensity = atm.hemiIntensity * (0.7 + wp.sunDim * 0.3) + flash * 2.2;

    // Keep directional shadow frustum & opposing rim light tightly locked around car!
    this.sunLight.position.set(
      this.state.position.x + atm.sunPos[0] * 0.45,
      this.state.position.y + atm.sunPos[1] * 0.75,
      this.state.position.z + atm.sunPos[2] * 0.45
    );
    this.sunLight.target.position.copy(this.state.position);
    this.rimLight.position.set(
      this.state.position.x - atm.sunPos[0] * 0.38,
      this.state.position.y + 26,
      this.state.position.z - atm.sunPos[2] * 0.38
    );
    this.rimLight.target.position.copy(this.state.position);
    this.skyDome.mesh.position.copy(this.state.position);
    this.godRays.update(this.elapsedTime, this.state.position);
    this.track.updateVolumetrics(this.elapsedTime, nightBoost);

    // Update camera
    this.updateCamera(dt, fx, fz);

    // Update procedural audio (with tunnel echo reverb, rain bed, rival rumble & synthwave soundtrack!)
    this.audio.update(
      this.state.rpmNorm,
      ctrl.throttle,
      this.state.gear,
      this.state.slipRatio,
      this.state.speedKmh,
      this.state.isNitroActive,
      simRunning,
      this.tunnelFactor,
      this.weather,
      this.rivalTel.distanceToPlayer
    );

    // Update adaptive performance controller (monitors rolling frame time with hysteresis)
    const adapt = this.adaptiveController.recordFrame(
      rawDt,
      this.graphicsSettings.autoAdapt && !this.isSoftwareGl && this.phase === 'playing',
      this.graphicsSettings.resolutionScale,
      this.isMobile
    );
    if (adapt.changed) {
      this.applyQualityPreset();
    }
    const infoRender = this.renderer.info.render;
    this.lastPerfTelemetry.fps = adapt.fps;
    this.lastPerfTelemetry.frameTimeMs = adapt.frameTimeMs;
    this.lastPerfTelemetry.drawCalls = infoRender.calls;
    this.lastPerfTelemetry.triangles = infoRender.triangles;
    this.lastPerfTelemetry.effectiveScale = this.graphicsSettings.autoAdapt
      ? this.adaptiveController.dynamicScale
      : this.graphicsSettings.resolutionScale;
    this.lastPerfTelemetry.adaptStatus = this.adaptiveController.status;

    // Position car-tracking wet-asphalt puddle reflector flush beneath chassis
    const roadSample = this.track.samples[this.state.trackIndex];
    const reflY = roadSample ? Math.min(this.state.position.y, roadSample.position.y) + 0.032 : this.state.position.y + 0.032;
    this.roadReflector.mesh.position.set(this.state.position.x, reflY, this.state.position.z);

    // Frustum-culled + quality-gated planar reflections (cuts ~35% GPU frame time when lake is out of sight!)
    this.camera.updateMatrixWorld();
    const reflTier = this.graphicsSettings.reflectionQuality;
    const reflectSkip = this.adaptiveController.dynamicReflectSkip;
    this.reflFrameCounter += 1;

    if (this.isSoftwareGl || reflTier === 'off' || reflTier === 'low' || reflectSkip >= 2) {
      this.lakeReflector.tickFallback(this.elapsedTime);
      this.roadReflector.tickFallback(this.elapsedTime);
    } else {
      // Frustum cull the mountain lake before rendering an entire extra reflection pass
      this.lakeProjScreenMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
      this.lakeFrustum.setFromProjectionMatrix(this.lakeProjScreenMatrix);
      const lakeVisible = this.lakeFrustum.intersectsSphere(this.lakeBoundSphere);
      if (lakeVisible && (!this.isMobile || this.reflFrameCounter % 2 === 0)) {
        this.lakeReflector.render(this.renderer, this.scene, this.camera, this.elapsedTime, this.reflectorHideList);
      } else if (!lakeVisible) {
        this.lakeReflector.tickFallback(this.elapsedTime);
      }

      const wantPuddles =
        (reflTier === 'high' || reflTier === 'ultra') &&
        reflectSkip === 0 &&
        !this.isMobile &&
        (wp.wetness > 0.45 || this.timeOfDay !== 'dawn') &&
        (this.cameraMode !== 'hood' || this.phase === 'title' || this.isGaragePreview || this.photoMode);
      const puddleInterval = reflTier === 'ultra' ? 1 : 2;
      if (wantPuddles && this.reflFrameCounter % puddleInterval === 0) {
        this.roadReflector.render(this.renderer, this.scene, this.camera, this.elapsedTime, this.reflectorHideList);
      } else if (!wantPuddles) {
        this.roadReflector.tickFallback(this.elapsedTime);
      }
    }

    // Staggered real-time CubeCamera capture around hero car (high/ultra hardware GL; desktop or ultra-only mobile)
    if (
      this.cubeCamera &&
      this.cubeRT &&
      !this.isSoftwareGl &&
      (reflTier === 'high' || reflTier === 'ultra') &&
      (!this.isMobile || reflTier === 'ultra') &&
      reflectSkip === 0
    ) {
      const interval = reflTier === 'ultra'
        ? (this.isMobile ? 10 : this.phase === 'title' || this.isGaragePreview || this.photoMode ? 2 : 4)
        : (this.phase === 'title' || this.isGaragePreview || this.photoMode ? 4 : 8);
      if (this.cubeFrameCounter % interval === 0) {
        this.cubeCamera.position.set(this.state.position.x, this.state.position.y + 1.15, this.state.position.z);
        const prevCarVis = this.carRig.root.visible;
        const prevPuddleVis = this.roadReflector.mesh.visible;
        const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
        const prevTarget = this.renderer.getRenderTarget();
        try {
          this.carRig.root.visible = false;
          this.roadReflector.mesh.visible = false;
          this.renderer.shadowMap.autoUpdate = false;
          this.cubeCamera.update(this.renderer, this.scene);
        } catch {
          this.cubeRT.dispose();
          this.cubeRT = null;
          this.cubeCamera = null;
          this.applyCarReflectionSource();
        } finally {
          this.renderer.shadowMap.autoUpdate = prevShadowAuto;
          this.renderer.setRenderTarget(prevTarget);
          this.carRig.root.visible = prevCarVis;
          this.roadReflector.mesh.visible = prevPuddleVis;
        }
      }
      this.cubeFrameCounter += 1;
    }

    // Render frame (HDR bloom + cinematic color grading + velocity motion blur when enabled)
    if (this.isComposerActive() && this.composer && this.bloomPass) {
      try {
        if (this.photoMode) {
          this.bloomPass.strength = this.photoSettings.bloom;
        } else {
          const targetBloom =
            this.baseBloomStrength +
            (this.state.isNitroActive ? 0.14 : 0) +
            (ctrl.brake ? 0.06 : 0) +
            Math.min(0.12, this.camShake * 0.14) +
            flash * 0.35;
          this.currentBloomStrength = THREE.MathUtils.damp(this.currentBloomStrength, targetBloom, 8.0, dt);
          this.bloomPass.strength = this.currentBloomStrength;
        }
        if (this.colorGradePass) {
          this.currentNitroSurge = THREE.MathUtils.damp(
            this.currentNitroSurge,
            this.state.isNitroActive && !this.photoMode ? 1.0 : 0.0,
            7.0,
            dt
          );
          const speedBlur = this.photoMode
            ? 0
            : Math.min(1, Math.max(0, (this.state.speedKmh - 55) / 150)) *
              this.graphicsSettings.motionBlur *
              (this.state.isNitroActive ? 1.35 : 1.0);
          this.colorGradePass.uniforms.uTime.value = this.elapsedTime;
          this.colorGradePass.uniforms.uNitroSurge.value = this.currentNitroSurge;
          this.colorGradePass.uniforms.uMotionBlur.value = speedBlur;
          this.colorGradePass.uniforms.uRainLens.value =
            this.inTunnel || this.photoMode ? 0 : Math.min(1, wp.rainIntensity * 0.95);
          this.colorGradePass.uniforms.uNightEye.value = this.photoMode ? 0 : atm.nightFactor * 0.85;
        }
        this.composer.render();
      } catch {
        this.disableComposer();
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }

    // Throttled HUD updates (~24Hz to keep React ultra light)
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.042) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private updateCamera(dt: number, fx: number, fz: number) {
    this.camShake = Math.max(0, this.camShake - dt * 2.4);
    const sx = (Math.random() - 0.5) * this.camShake * 0.7;
    const sy = (Math.random() - 0.5) * this.camShake * 0.5;

    let targetFov = 62;

    if (this.photoMode) {
      const horiz = Math.cos(this.photoPitch) * this.photoDist;
      const vert = Math.sin(this.photoPitch) * this.photoDist;
      this._v1.set(
        this.state.position.x + Math.sin(this.photoYaw) * horiz,
        this.state.position.y + 0.9 + vert,
        this.state.position.z + Math.cos(this.photoYaw) * horiz
      );
      this._v2.set(this.state.position.x, this.state.position.y + 0.85, this.state.position.z);
      this.camPos.lerp(this._v1, 1 - Math.exp(-12 * dt));
      this.camTarget.lerp(this._v2, 1 - Math.exp(-14 * dt));
      const nextFov = THREE.MathUtils.damp(this.camera.fov, this.photoSettings.fov, 10, dt);
      if (Math.abs(nextFov - this.camera.fov) > 0.001) {
        this.camera.fov = nextFov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camTarget);
      this.camera.rotation.z += THREE.MathUtils.degToRad(this.photoSettings.rollDeg);
      void this._v3;
      return;
    }

    if (this.phase === 'title') {
      const dist = 7.4;
      const elev = 2.65;
      const ang = this.orbitAngle;
      this._v1.set(
        this.state.position.x + Math.sin(ang) * dist,
        this.state.position.y + elev,
        this.state.position.z + Math.cos(ang) * dist
      );
      this._v2.set(
        this.state.position.x - Math.cos(ang) * 1.6,
        this.state.position.y + 0.85,
        this.state.position.z + Math.sin(ang) * 1.2
      );
      this.camPos.lerp(this._v1, 1 - Math.exp(-3.5 * dt));
      this.camTarget.lerp(this._v2, 1 - Math.exp(-4.5 * dt));
      targetFov = 50;
    } else if (this.isGaragePreview || this.cameraMode === 'orbit') {
      this.orbitAngle += dt * (this.isGaragePreview ? 0.34 : 0.25);
      const dist = this.isGaragePreview ? 5.9 : 8.2;
      const elev = this.isGaragePreview ? 2.15 : 3.2;
      this._v1.set(
        this.state.position.x + Math.sin(this.orbitAngle + this.state.heading) * dist,
        this.state.position.y + elev,
        this.state.position.z + Math.cos(this.orbitAngle + this.state.heading) * dist
      );
      this._v2.set(this.state.position.x, this.state.position.y + 0.65, this.state.position.z);
      this.camPos.lerp(this._v1, 1 - Math.exp(-6.5 * dt));
      this.camTarget.lerp(this._v2, 1 - Math.exp(-8.0 * dt));
      targetFov = 52;
    } else if (this.cameraMode === 'hood') {
      this._v1.set(
        this.interpPos.x + fx * 1.25,
        this.interpPos.y + 1.38 + this.tuning.rideHeight + this.interpHeave,
        this.interpPos.z + fz * 1.25
      );
      this._v2.set(
        this.interpPos.x + fx * 24,
        this.interpPos.y + 1.0 + this.interpHeave * 0.6,
        this.interpPos.z + fz * 24
      );
      this.camPos.copy(this._v1);
      this.camTarget.copy(this._v2);
      targetFov = 70 + Math.min(14, this.state.speedKmh * 0.08) + (this.state.isNitroActive ? 8 : 0);
    } else {
      const isClose = this.cameraMode === 'chase';
      const speedNorm = Math.min(1, this.state.speedKmh / 160);
      let lookX = fx;
      let lookZ = fz;
      if (!isClose && this.state.speedMs > 5) {
        const vx = this.state.velocity.x / this.state.speedMs;
        const vz = this.state.velocity.z / this.state.speedMs;
        lookX = THREE.MathUtils.lerp(fx, vx, 0.52);
        lookZ = THREE.MathUtils.lerp(fz, vz, 0.52);
        const len = Math.hypot(lookX, lookZ) || 1;
        lookX /= len;
        lookZ /= len;
      }

      // Subtle acceleration pullback / braking dive breathing for physical speed sensation
      const accelPull = THREE.MathUtils.clamp(this.state.longAccel * 0.042, -0.35, 0.55);
      const dist = (isClose ? 6.4 : 8.1) + speedNorm * 1.45 + accelPull;
      const elev = (isClose ? 2.52 : 3.22) + speedNorm * 0.45 - Math.max(0, accelPull * 0.14);
      this._v1.set(
        this.interpPos.x - lookX * dist,
        this.interpPos.y + elev,
        this.interpPos.z - lookZ * dist
      );
      // Anti-clipping guard: prevent camera from dipping below banked road elevation
      const camGroundY = this.track.queryClosest(this._v1.x, this._v1.z, this.state.trackIndex).sample.position.y;
      if (this._v1.y < camGroundY + 0.95) this._v1.y = camGroundY + 0.95;

      this._v2.set(
        this.interpPos.x + lookX * 5.2,
        this.interpPos.y + 1.15 + this.interpHeave * 0.5,
        this.interpPos.z + lookZ * 5.2
      );

      this.camPos.lerp(this._v1, 1 - Math.exp(-(isClose ? 11.2 : 8.0) * dt));
      this.camTarget.lerp(this._v2, 1 - Math.exp(-12.5 * dt));

      targetFov = (isClose ? 60 : 62) + speedNorm * 14 + (this.state.isNitroActive ? 11 : 0);
    }

    const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6.5, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.001) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    const vib = this.phase === 'playing' && !this.photoMode ? this.state.chassisVib * 0.012 : 0;
    const vx = vib > 0 ? Math.sin(this.elapsedTime * 42) * vib : 0;
    const vy = vib > 0 ? Math.cos(this.elapsedTime * 58) * vib : 0;
    this.camera.position.set(this.camPos.x + sx + vx, this.camPos.y + sy + vy, this.camPos.z);
    this.camera.lookAt(this.camTarget);
    if (this.phase === 'playing' && !this.photoMode && !this.isGaragePreview) {
      // Subtle organic handheld camera breathing micro-sway (#85 A camera held by someone)
      const spBreath = 0.0022 + Math.min(1, this.state.speedKmh / 160) * 0.0028;
      this.camera.rotation.z += Math.sin(this.elapsedTime * 1.37) * spBreath + Math.sin(this.elapsedTime * 2.91) * spBreath * 0.4;
      this.camera.rotation.x += Math.sin(this.elapsedTime * 1.73 + 0.8) * spBreath * 0.6;
      if (this.cameraMode === 'drift') {
        this.camera.rotation.z += THREE.MathUtils.clamp(-this.state.slipAngleRad * 0.08, -0.06, 0.06);
      }
    }
    void this._v3;
  }

  private emitHud() {
    this.onHudUpdate({
      speedKmh: Math.round(this.state.speedKmh),
      rpmNorm: this.state.rpmNorm,
      gear: this.state.gear,
      slipAngleDeg: Math.round(this.state.slipAngleDeg),
      isDrifting: this.state.isDrifting,
      driftScoreCurrent: Math.round(this.state.driftScoreCurrent),
      driftMultiplier: this.state.driftMultiplier,
      driftChainTimer: this.state.driftChainTimer,
      totalScore: Math.round(this.state.totalScore),
      bestScore: Math.max(this.bestScores[this.mode], Math.round(this.state.totalScore)),
      comboCount: this.state.comboCount,
      maxDriftAngle: this.state.maxDriftAngle,
      longestDriftScore: this.state.longestDriftScore,
      nitro: this.state.nitro,
      isNitroActive: this.state.isNitroActive,
      zoneName: this.state.zoneName,
      lapNumber: this.state.lapNumber,
      timeRemaining: Math.ceil(this.timeRemaining),
      mode: this.mode,
      phase: this.phase,
      cameraMode: this.cameraMode,
      muted: this.audio.isMuted(),
      carX: this.state.position.x,
      carZ: this.state.position.z,
      carHeading: this.state.heading,
      minimapTrack: this.track.minimapPoints,
      clipBonusFlash: this.state.clipBonusFlash,
      progress: this.state.progress,
      wallHitFlash: this.state.wallHitStrength,
      weather: this.weather,
      graphicsQuality: this.graphicsQuality,
      musicMuted: this.audio.isMusicMuted(),
      photoMode: this.photoMode,
      inTunnel: this.inTunnel,
      rivalActive: this.rivalTel.active,
      rivalScore: this.rivalTel.score,
      rivalGapMeters: Math.round(this.rivalTel.gapMeters),
      rivalX: this.rivalTel.position.x,
      rivalZ: this.rivalTel.position.z,
      tandemActive: this.rivalTel.tandemActive,
      battleResult: this.battleResult,
    });
  }

  public getMinimapCoord(x: number, z: number): [number, number] {
    return [(x - this.mapCx) / this.mapSpan, (z - this.mapCz) / this.mapSpan];
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    for (const id of this.resizeTimers) window.clearTimeout(id);
    this.resizeTimers = [];
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleOrientationResize);
    document.removeEventListener('fullscreenchange', this.handleOrientationResize);
    document.removeEventListener('webkitfullscreenchange', this.handleOrientationResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.audio.dispose();
    this.bloomPass?.dispose();
    this.colorGradePass?.dispose();
    this.composerRT?.dispose();
    this.composer?.dispose();
    this.godRays.dispose();
    this.weatherSystem.dispose();
    this.wheelSpray.dispose();
    this.lakeReflector.dispose();
    this.roadReflector.dispose();
    this.cubeRT?.dispose();
    this.envRT?.dispose();
    this.pmremGenerator.dispose();
    this.rivalAI.dispose();
    this.carRig.dispose();
    this.track.dispose();
    this.effects.dispose();
    this.textures.disposeAll();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
