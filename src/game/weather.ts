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

const MAX_RAIN_DROPS = 900;
const BOX_XZ = 36;
const BOX_Y = 20;

export class WeatherSystem {
  public group = new THREE.Group();
  private rainLines: THREE.LineSegments;
  private rainGeo: THREE.BufferGeometry;
  private rainMat: THREE.LineBasicMaterial;
  private positions: Float32Array;
  private basePos: Float32Array;
  private fallSpeeds: Float32Array;
  private activeDrops = 0;

  private weather: WeatherMode = 'clear';
  private quality: GraphicsQuality = 'high';
  private particleScale = 1.0;
  private lightningCooldown = 6.5;
  public lightningFlash = 0;

  constructor() {
    // 2 vertices per rain streak segment
    this.positions = new Float32Array(MAX_RAIN_DROPS * 2 * 3);
    this.basePos = new Float32Array(MAX_RAIN_DROPS * 3);
    this.fallSpeeds = new Float32Array(MAX_RAIN_DROPS);

    for (let i = 0; i < MAX_RAIN_DROPS; i++) {
      this.basePos[i * 3] = (Math.random() - 0.5) * BOX_XZ * 2;
      this.basePos[i * 3 + 1] = Math.random() * BOX_Y;
      this.basePos[i * 3 + 2] = (Math.random() - 0.5) * BOX_XZ * 2;
      this.fallSpeeds[i] = 28 + Math.random() * 14;
    }

    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.rainGeo.setDrawRange(0, 0);

    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xc2dcff,
      transparent: true,
      opacity: 0.36,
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
      this.quality === 'low' ? 280 : this.quality === 'medium' ? 560 : MAX_RAIN_DROPS;
    this.activeDrops = Math.round(qualityCap * this.particleScale * params.rainIntensity);
    this.rainGeo.setDrawRange(0, this.activeDrops * 2);
    this.rainLines.visible = this.activeDrops > 0;
    this.rainMat.opacity = this.weather === 'storm' ? 0.46 : this.weather === 'rain' ? 0.34 : 0.16;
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
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
    }

    // Trigger occasional storm lightning flashes
    if (this.weather === 'storm') {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningFlash = 1.0;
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
    const windX = -3.8 - carVel.x * 0.24;
    const windZ = -2.2 - carVel.z * 0.24;
    const streakScale = 0.048 + params.rainIntensity * 0.032;

    const pos = this.positions;
    const bp = this.basePos;
    const speeds = this.fallSpeeds;
    const minY = carPos.y - 2.0;
    const spanXZ = BOX_XZ * 2;

    for (let i = 0; i < this.activeDrops; i++) {
      const i3 = i * 3;
      const spd = speeds[i] * (0.8 + params.rainIntensity * 0.35);
      let x = bp[i3] + windX * dt * 0.7;
      let y = bp[i3 + 1] - spd * dt;
      let z = bp[i3 + 2] + windZ * dt * 0.7;

      // Wrap tightly around the car without allocating
      if (y < minY) y += BOX_Y;
      else if (y > minY + BOX_Y) y -= BOX_Y;

      let dx = x - carPos.x;
      if (dx > BOX_XZ) x -= spanXZ;
      else if (dx < -BOX_XZ) x += spanXZ;

      let dz = z - carPos.z;
      if (dz > BOX_XZ) z -= spanXZ;
      else if (dz < -BOX_XZ) z += spanXZ;

      bp[i3] = x;
      bp[i3 + 1] = y;
      bp[i3 + 2] = z;

      const v = i * 6;
      // Top of streak
      pos[v] = x;
      pos[v + 1] = y;
      pos[v + 2] = z;
      // Bottom tail slanted by wind + relative car velocity
      pos[v + 3] = x + windX * streakScale;
      pos[v + 4] = y - spd * streakScale;
      pos[v + 5] = z + windZ * streakScale;
    }

    (this.rainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose() {
    this.rainGeo.dispose();
    this.rainMat.dispose();
  }
}
