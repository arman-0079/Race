import * as THREE from 'three';
import type { GraphicsQuality, WeatherMode } from './types';

export interface WeatherParams {
  fogMult: number;
  wetness: number;
  gripMult: number;
  rainIntensity: number;
  mistFactor: number;
  sunDim: number;
  cloudTint: number;
}

export const WEATHER_PARAMS: Record<WeatherMode, WeatherParams> = {
  clear: {
    fogMult: 1.0,
    wetness: 0.55,
    gripMult: 1.0,
    rainIntensity: 0.0,
    mistFactor: 0.0,
    sunDim: 1.0,
    cloudTint: 0x000000,
  },
  misty: {
    fogMult: 2.05,
    wetness: 0.72,
    gripMult: 0.94,
    rainIntensity: 0.08,
    mistFactor: 0.65,
    sunDim: 0.76,
    cloudTint: 0x222938,
  },
  rain: {
    fogMult: 1.68,
    wetness: 0.96,
    gripMult: 0.84,
    rainIntensity: 0.75,
    mistFactor: 0.35,
    sunDim: 0.58,
    cloudTint: 0x161d2b,
  },
  storm: {
    fogMult: 2.25,
    wetness: 1.0,
    gripMult: 0.78,
    rainIntensity: 1.0,
    mistFactor: 0.55,
    sunDim: 0.38,
    cloudTint: 0x0d121d,
  },
};

export function getWeatherParams(weather: WeatherMode): WeatherParams {
  return WEATHER_PARAMS[weather];
}

const MAX_RAIN_DROPS = 1100;
const BOX_Y = 22;

export class WeatherSystem {
  public group = new THREE.Group();
  private rainLines: THREE.LineSegments;
  private rainGeo: THREE.BufferGeometry;
  private rainMat: THREE.LineBasicMaterial;
  private positions: Float32Array;
  private colors: Float32Array;
  private basePos: Float32Array;
  private fallSpeeds: Float32Array;
  private layerSpan: Float32Array;
  private streakMult: Float32Array;
  private activeDrops = 0;

  private weather: WeatherMode = 'clear';
  private quality: GraphicsQuality = 'high';
  private particleScale = 1.0;
  private lightningCooldown = 6.5;
  private secondaryFlashTimer = -1;
  public lightningFlash = 0;

  constructor() {
    // 2 vertices per rain streak segment, stratified into 3 depth layers (near/mid/far)
    this.positions = new Float32Array(MAX_RAIN_DROPS * 2 * 3);
    this.colors = new Float32Array(MAX_RAIN_DROPS * 2 * 3);
    this.basePos = new Float32Array(MAX_RAIN_DROPS * 3);
    this.fallSpeeds = new Float32Array(MAX_RAIN_DROPS);
    this.layerSpan = new Float32Array(MAX_RAIN_DROPS);
    this.streakMult = new Float32Array(MAX_RAIN_DROPS);

    for (let i = 0; i < MAX_RAIN_DROPS; i++) {
      // 0: near bright fast streaks, 1: mid balanced, 2: far fine mist sheet
      const r = i % 10;
      const tier = r < 2 ? 0 : r < 6 ? 1 : 2;
      const span = tier === 0 ? 18 : tier === 1 ? 34 : 52;
      this.layerSpan[i] = span;
      this.basePos[i * 3] = (Math.random() - 0.5) * span * 2;
      this.basePos[i * 3 + 1] = Math.random() * BOX_Y;
      this.basePos[i * 3 + 2] = (Math.random() - 0.5) * span * 2;
      this.fallSpeeds[i] = tier === 0 ? 34 + Math.random() * 12 : tier === 1 ? 26 + Math.random() * 10 : 18 + Math.random() * 8;
      this.streakMult[i] = tier === 0 ? 1.28 : tier === 1 ? 0.96 : 0.72;

      const v = i * 6;
      const brightTop = tier === 0 ? 0.92 : tier === 1 ? 0.62 : 0.34;
      const brightBot = tier === 0 ? 0.32 : tier === 1 ? 0.2 : 0.1;
      // Top tail fades cooler, lower head catches streetlights/sky
      this.colors[v] = 0.62 * brightBot;
      this.colors[v + 1] = 0.76 * brightBot;
      this.colors[v + 2] = 0.95 * brightBot;
      this.colors[v + 3] = 0.78 * brightTop;
      this.colors[v + 4] = 0.88 * brightTop;
      this.colors[v + 5] = 1.0 * brightTop;
    }

    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.rainGeo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.rainGeo.setDrawRange(0, 0);

    this.rainMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.group.add(this.rainLines);

    this.syncDrawRange();
  }

  public setWeather(weather: WeatherMode) {
    this.weather = weather;
    if (weather === 'storm') {
      this.lightningCooldown = 3.2 + Math.random() * 5.0;
    } else {
      this.lightningFlash = 0;
      this.secondaryFlashTimer = -1;
    }
    this.syncDrawRange();
  }

  public setQuality(quality: GraphicsQuality) {
    this.quality = quality;
    this.syncDrawRange();
  }

  public setParticleScale(scale: number) {
    this.particleScale = Math.min(1, Math.max(0.2, scale));
    this.syncDrawRange();
  }

  private syncDrawRange() {
    const params = WEATHER_PARAMS[this.weather];
    const qualityCap =
      this.quality === 'low' ? 320 : this.quality === 'medium' ? 680 : MAX_RAIN_DROPS;
    this.activeDrops = Math.round(qualityCap * this.particleScale * params.rainIntensity);
    this.rainGeo.setDrawRange(0, this.activeDrops * 2);
    this.rainLines.visible = this.activeDrops > 0;
    this.rainMat.opacity = this.weather === 'storm' ? 0.56 : this.weather === 'rain' ? 0.42 : 0.18;
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    carVel: THREE.Vector3,
    inTunnel: boolean,
    onThunder?: () => void
  ) {
    // Decay lightning flash
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.4);
    }

    // Realistic double-flash storm lightning bolt (~85ms second pulse)
    if (this.secondaryFlashTimer > 0) {
      this.secondaryFlashTimer -= dt;
      if (this.secondaryFlashTimer <= 0) {
        this.lightningFlash = Math.max(this.lightningFlash, 0.85);
        this.secondaryFlashTimer = -1;
      }
    }

    if (this.weather === 'storm') {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningFlash = 1.0;
        this.secondaryFlashTimer = 0.08 + Math.random() * 0.07;
        this.lightningCooldown = 6.5 + Math.random() * 9.5;
        onThunder?.();
      }
    }

    if (this.activeDrops <= 0 || inTunnel) {
      this.rainLines.visible = false;
      return;
    }
    this.rainLines.visible = true;

    const params = WEATHER_PARAMS[this.weather];
    const windX = -4.2 - carVel.x * 0.28;
    const windZ = -2.4 - carVel.z * 0.28;
    const baseStreak = 0.044 + params.rainIntensity * 0.032;

    const pos = this.positions;
    const bp = this.basePos;
    const speeds = this.fallSpeeds;
    const spans = this.layerSpan;
    const sMult = this.streakMult;
    const minY = carPos.y - 2.0;

    for (let i = 0; i < this.activeDrops; i++) {
      const i3 = i * 3;
      const spd = speeds[i] * (0.82 + params.rainIntensity * 0.36);
      const box = spans[i];
      const spanXZ = box * 2;
      let x = bp[i3] + windX * dt * 0.75;
      let y = bp[i3 + 1] - spd * dt;
      let z = bp[i3 + 2] + windZ * dt * 0.75;

      // Wrap tightly around the car within each depth layer without allocating
      if (y < minY) y += BOX_Y;
      else if (y > minY + BOX_Y) y -= BOX_Y;

      const dx = x - carPos.x;
      if (dx > box) x -= spanXZ;
      else if (dx < -box) x += spanXZ;

      const dz = z - carPos.z;
      if (dz > box) z -= spanXZ;
      else if (dz < -box) z += spanXZ;

      bp[i3] = x;
      bp[i3 + 1] = y;
      bp[i3 + 2] = z;

      const streak = baseStreak * sMult[i];
      const v = i * 6;
      pos[v] = x;
      pos[v + 1] = y;
      pos[v + 2] = z;
      pos[v + 3] = x + windX * streak;
      pos[v + 4] = y - spd * streak;
      pos[v + 5] = z + windZ * streak;
    }

    (this.rainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose() {
    this.rainGeo.dispose();
    this.rainMat.dispose();
  }
}
