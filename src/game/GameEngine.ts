import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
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
import { applyColorGradePreset, createColorGradingPass } from './colorGrading';
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  CAR_SPECS,
  DEFAULT_TUNING,
  type CameraMode,
  type CarId,
  type GameMode,
  type GamePhase,
  type HudSnapshot,
  type InputState,
  type TimeOfDay,
  type TuningConfig,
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

function createSkyDome(topColor: number, horizonColor: number): { mesh: THREE.Mesh; uniforms: { uTop: { value: THREE.Color }; uHorizon: { value: THREE.Color } } } {
  const uniforms = {
    uTop: { value: new THREE.Color(topColor) },
    uHorizon: { value: new THREE.Color(horizonColor) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      varying vec3 vWorldPos;
      void main() {
        float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.58));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(980, 24, 16), mat);
  return { mesh, uniforms };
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

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyDome: ReturnType<typeof createSkyDome>;
  private lakeReflector: PlanarReflector;
  private roadReflector: PlanarReflector;
  private reflectorHideList: THREE.Object3D[] = [];
  private composer: EffectComposer | null = null;
  private composerRT: THREE.WebGLRenderTarget | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private colorGradePass: ShaderPass | null = null;
  private godRays: AtmosphericGodRays;
  private baseBloomStrength = 0.44;
  private currentBloomStrength = 0.44;
  private currentNitroSurge = 0;
  private isSoftwareGl: boolean;
  private maxAnisotropy: number;

  private carId: CarId = 'rx7';
  private tuning: TuningConfig = { ...DEFAULT_TUNING };
  private timeOfDay: TimeOfDay = 'dusk';
  private phase: GamePhase = 'title';
  private mode: GameMode = 'free';
  private cameraMode: CameraMode = 'drift';
  private isGaragePreview = false;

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
  private bestScores: Record<GameMode, number> = { free: 0, attack: 0 };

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
    onContextLost?: () => void
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onContextLost = onContextLost;
    this.carId = initialCar;

    // Load saved best scores
    try {
      const savedFree = Number(localStorage.getItem('touge_best_free') || '0');
      const savedAtk = Number(localStorage.getItem('touge_best_attack') || '0');
      if (Number.isFinite(savedFree)) this.bestScores.free = savedFree;
      if (Number.isFinite(savedAtk)) this.bestScores.attack = savedAtk;
    } catch {
      // ignore storage errors
    }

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
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    // Context loss safety
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);

    // Scene + Studio PBR Environment
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.25, 1300);

    // Sky dome + Atmospheric God-Rays + Fog
    this.skyDome = createSkyDome(0x182542, 0xd9805b);
    this.scene.add(this.skyDome.mesh);
    this.godRays = createAtmosphericGodRays();
    this.scene.add(this.godRays.group);
    this.scene.fog = new THREE.FogExp2(0x9c6d6c, 0.0021);

    // Warm/cool directional key + hemisphere fill rig
    this.hemiLight = new THREE.HemisphereLight(0x627ab0, 0x3a2d28, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffb37a, 2.3);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Build textures, world, car, effects, physics, audio
    this.textures = createProceduralTextures(this.maxAnisotropy);
    this.track = createJapanTougeTrack(this.textures, this.isSoftwareGl);
    this.scene.add(this.track.group);

    this.effects = new EffectsManager(this.textures);
    this.scene.add(this.effects.group);

    this.carRig = createCarModel(this.carId, this.textures, this.tuning, this.maxAnisotropy, this.isSoftwareGl);
    this.scene.add(this.carRig.root);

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

    this.setTimeOfDay(this.timeOfDay);

    // HDR Selective Emissive Bloom post-processing (skip multi-pass on software WebGL)
    if (!this.isSoftwareGl) {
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
      // Apply active time-of-day bloom, god-rays & color grading immediately
      this.setTimeOfDay(this.timeOfDay);
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleTick();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLost?.();
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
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
      if (code === 'KeyC' && this.phase === 'playing') this.cycleCamera();
      if (code === 'KeyR' && this.phase === 'playing') this.resetCarOnTrack();
      if (code === 'KeyM') this.toggleMute();
      if (code === 'Escape' && (this.phase === 'playing' || this.phase === 'paused')) {
        this.setPhase(this.phase === 'playing' ? 'paused' : 'playing');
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
    this.timeRemaining = mode === 'attack' ? 120 : 0;
    this.isGaragePreview = false;
    this.physics.reset(this.state, this.track);
    this.effects.clearSkids();
    this.syncCarTransform();
    // Snap chase cam smoothly behind car on launch
    const fx = -Math.sin(this.state.heading);
    const fz = -Math.cos(this.state.heading);
    this.camPos.set(this.state.position.x - fx * 9.5, this.state.position.y + 3.8, this.state.position.z - fz * 9.5);
    this.camTarget.set(this.state.position.x + fx * 6, this.state.position.y + 1.2, this.state.position.z + fz * 6);
    this.emitHud();
  }

  public setPhase(phase: GamePhase) {
    this.phase = phase;
    if (phase === 'title') {
      this.physics.reset(this.state, this.track);
      this.effects.clearSkids();
      this.syncCarTransform();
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
    this.reflectorHideList = [
      this.lakeReflector.mesh,
      this.roadReflector.mesh,
      this.carRig.contactShadowMesh,
      this.carRig.underglowMesh,
    ];
    this.audio.setProfile(CAR_SPECS[carId].soundProfile);
    this.syncCarTransform();
  }

  public updateTuning(next: TuningConfig) {
    this.tuning = { ...next };
    this.carRig.applyTuning(this.tuning, this.maxAnisotropy);
  }

  public setTimeOfDay(tod: TimeOfDay) {
    this.timeOfDay = tod;
    const p = ATMOSPHERES[tod];
    this.skyDome.uniforms.uTop.value.setHex(p.skyTop);
    this.skyDome.uniforms.uHorizon.value.setHex(p.skyHorizon);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(p.fogColor);
      this.scene.fog.density = p.fogDensity;
    }
    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;
    this.renderer.toneMappingExposure = p.exposure;

    const lampIntensity = tod === 'midnight' ? 58 : tod === 'dusk' ? 38 : 10;
    for (const pt of this.track.streetLampLights) {
      pt.intensity = lampIntensity;
    }

    const reflAtm = {
      skyTop: p.skyTop,
      skyHorizon: p.skyHorizon,
      fogColor: p.fogColor,
      fogDensity: p.fogDensity,
      sunPos: p.sunPos,
      sunColor: p.sunColor,
      wetness: tod === 'midnight' ? 0.85 : tod === 'dusk' ? 0.72 : 0.42,
      waterColor: tod === 'midnight' ? 0x060f1c : tod === 'dusk' ? 0x13263d : 0x1b3a56,
    };
    this.lakeReflector.setAtmosphere(reflAtm);
    this.roadReflector.setAtmosphere(reflAtm);

    // Tune selective HDR bloom so snow/sky stay crisp while lamps, taillights & signs glow
    if (tod === 'midnight') {
      this.baseBloomStrength = 0.62;
      if (this.bloomPass) {
        this.bloomPass.radius = 0.58;
        this.bloomPass.threshold = 0.92;
      }
    } else if (tod === 'dusk') {
      this.baseBloomStrength = 0.44;
      if (this.bloomPass) {
        this.bloomPass.radius = 0.5;
        this.bloomPass.threshold = 1.05;
      }
    } else {
      this.baseBloomStrength = 0.28;
      if (this.bloomPass) {
        this.bloomPass.radius = 0.42;
        this.bloomPass.threshold = 1.25;
      }
    }
    this.currentBloomStrength = this.baseBloomStrength;
    if (this.bloomPass) this.bloomPass.strength = this.baseBloomStrength;

    // Update atmospheric volumetric god-rays + color grading preset
    const rayIntensity = tod === 'dusk' ? 0.2 : tod === 'dawn' ? 0.16 : 0.085;
    const rayColor = tod === 'midnight' ? 0x8cb8ff : tod === 'dusk' ? 0xffb370 : 0xffe4b8;
    this.godRays.setAtmosphere(p.sunPos, rayColor, rayIntensity);
    if (this.colorGradePass) {
      applyColorGradePreset(this.colorGradePass, tod);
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

  private syncCarTransform() {
    this.carRig.root.position.copy(this.state.position);
    this.carRig.root.rotation.set(0, this.state.heading, 0);
    this.carRig.bodyGroup.rotation.set(this.state.bodyPitch, 0, this.state.bodyRoll);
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
    const ctrl = this.pollCombinedInput();

    // Step simulation when playing
    if (this.phase === 'playing') {
      this.physics.step(this.state, ctrl, this.tuning, CAR_SPECS[this.carId], this.track, dt);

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

      // Drift Attack countdown timer
      if (this.mode === 'attack') {
        this.timeRemaining = Math.max(0, this.timeRemaining - dt);
        if (this.timeRemaining <= 0) {
          // Final bank
          if (this.state.driftScoreCurrent >= 50) {
            this.state.totalScore += Math.round(this.state.driftScoreCurrent) * this.state.driftMultiplier;
            this.state.driftScoreCurrent = 0;
          }
          if (this.state.totalScore > this.bestScores.attack) {
            this.bestScores.attack = this.state.totalScore;
            try {
              localStorage.setItem('touge_best_attack', String(this.bestScores.attack));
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

    // Sync car transforms & wheels
    this.syncCarTransform();
    const wheelSpinDelta = (this.state.vForward * dt) / (this.carRig.wheels[0]?.radius || 0.34);
    this.carRig.updateWheels(this.state.steerVisual, wheelSpinDelta, this.tuning.camber, this.tuning.rideHeight);

    // Dynamic lights, volumetric headlight/brake haze & exhaust flames
    const braking = ctrl.brake || ctrl.handbrake;
    const reversing = this.state.gear === -1;
    this.carRig.setLights(braking, reversing, atm.nightFactor);
    this.carRig.updateVolumetrics(this.elapsedTime, braking, atm.nightFactor, this.state.isNitroActive);
    const flameIntensity = this.state.isNitroActive ? 0.95 : this.state.backfirePulse;
    this.carRig.setExhaustFlames(flameIntensity, this.state.isNitroActive);

    // Emit tire smoke & skid marks behind rear tires!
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

    const isSkidding = this.phase === 'playing' && (this.state.slipRatio > 0.14 || (ctrl.handbrake && this.state.speedKmh > 18));
    this.effects.updateSkids(this._rearL, this._rearR, this._right, isSkidding, this.state.slipRatio);

    if (isSkidding) {
      this.smokeAccum += dt * (12 + this.state.slipRatio * 24);
      while (this.smokeAccum >= 1) {
        this.smokeAccum -= 1;
        this.effects.spawnSmoke(this._rearL, this.state.velocity, this.state.slipRatio);
        this.effects.spawnSmoke(this._rearR, this.state.velocity, this.state.slipRatio);
      }
    }

    this.effects.update(dt, this.state.position);

    // Keep directional shadow frustum tightly locked around car!
    this.sunLight.position.set(
      this.state.position.x + atm.sunPos[0] * 0.45,
      this.state.position.y + atm.sunPos[1] * 0.75,
      this.state.position.z + atm.sunPos[2] * 0.45
    );
    this.sunLight.target.position.copy(this.state.position);
    this.skyDome.mesh.position.copy(this.state.position);
    this.godRays.update(this.elapsedTime, this.state.position);
    this.track.updateVolumetrics(this.elapsedTime, atm.nightFactor);

    // Update camera
    this.updateCamera(dt, fx, fz);

    // Update procedural audio
    this.audio.update(
      this.state.rpmNorm,
      ctrl.throttle,
      this.state.gear,
      this.state.slipRatio,
      this.state.speedKmh,
      this.state.isNitroActive,
      this.phase === 'playing'
    );

    // Position car-tracking wet-asphalt puddle reflector flush beneath chassis
    const roadSample = this.track.samples[this.state.trackIndex];
    const reflY = roadSample ? Math.min(this.state.position.y, roadSample.position.y) + 0.032 : this.state.position.y + 0.032;
    this.roadReflector.mesh.position.set(this.state.position.x, reflY, this.state.position.z);

    // Update real-time planar reflections (skip expensive multi-pass on software WebGL)
    this.camera.updateMatrixWorld();
    if (this.isSoftwareGl) {
      this.lakeReflector.tickFallback(this.elapsedTime);
      this.roadReflector.tickFallback(this.elapsedTime);
    } else {
      this.lakeReflector.render(this.renderer, this.scene, this.camera, this.elapsedTime, this.reflectorHideList);
      if (this.cameraMode !== 'hood' || this.phase === 'title' || this.isGaragePreview) {
        this.roadReflector.render(this.renderer, this.scene, this.camera, this.elapsedTime, this.reflectorHideList);
      }
    }

    // Render frame (HDR bloom + cinematic color grading on GPU, direct render on software WebGL)
    if (this.composer && this.bloomPass) {
      const targetBloom =
        this.baseBloomStrength +
        (this.state.isNitroActive ? 0.14 : 0) +
        (ctrl.brake ? 0.06 : 0) +
        Math.min(0.12, this.camShake * 0.14);
      this.currentBloomStrength = THREE.MathUtils.damp(this.currentBloomStrength, targetBloom, 8.0, dt);
      this.bloomPass.strength = this.currentBloomStrength;
      if (this.colorGradePass) {
        this.currentNitroSurge = THREE.MathUtils.damp(
          this.currentNitroSurge,
          this.state.isNitroActive ? 1.0 : 0.0,
          7.0,
          dt
        );
        this.colorGradePass.uniforms.uTime.value = this.elapsedTime;
        this.colorGradePass.uniforms.uNitroSurge.value = this.currentNitroSurge;
      }
      this.composer.render();
    } else {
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
        this.state.position.x + fx * 1.25,
        this.state.position.y + 1.38 + this.tuning.rideHeight,
        this.state.position.z + fz * 1.25
      );
      this._v2.set(
        this.state.position.x + fx * 24,
        this.state.position.y + 1.0,
        this.state.position.z + fz * 24
      );
      this.camPos.copy(this._v1);
      this.camTarget.copy(this._v2);
      targetFov = 70 + Math.min(14, this.state.speedKmh * 0.08) + (this.state.isNitroActive ? 8 : 0);
    } else {
      // Dynamic Drift Chase Cam — follows velocity vector slightly during slides so you admire the car's sideways angle!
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

      const dist = (isClose ? 6.4 : 8.1) + speedNorm * 1.45;
      const elev = (isClose ? 2.55 : 3.25) + speedNorm * 0.5;
      this._v1.set(
        this.state.position.x - lookX * dist,
        this.state.position.y + elev,
        this.state.position.z - lookZ * dist
      );
      this._v2.set(
        this.state.position.x + lookX * 5.2,
        this.state.position.y + 1.15,
        this.state.position.z + lookZ * 5.2
      );

      this.camPos.lerp(this._v1, 1 - Math.exp(-(isClose ? 11.5 : 8.2) * dt));
      this.camTarget.lerp(this._v2, 1 - Math.exp(-12.5 * dt));

      targetFov = (isClose ? 60 : 62) + speedNorm * 14 + (this.state.isNitroActive ? 11 : 0);
    }

    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6.5, dt);
    this.camera.updateProjectionMatrix();

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camTarget);
    // Subtle horizon roll on dynamic drift cam for visceral action feel
    if (this.phase === 'playing' && this.cameraMode === 'drift' && !this.isGaragePreview) {
      this.camera.rotation.z += THREE.MathUtils.clamp(-this.state.slipAngleRad * 0.08, -0.06, 0.06);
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
    });
  }

  public getMinimapCoord(x: number, z: number): [number, number] {
    return [(x - this.mapCx) / this.mapSpan, (z - this.mapCz) / this.mapSpan];
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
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
    this.lakeReflector.dispose();
    this.roadReflector.dispose();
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
