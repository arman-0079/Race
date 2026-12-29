export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type ShadowQualityTier = 'off' | 'low' | 'medium' | 'high' | 'ultra';
export type TextureQualityTier = 'low' | 'medium' | 'high';
export type ReflectionQualityTier = 'off' | 'low' | 'medium' | 'high' | 'ultra';
export type AmbientOcclusionTier = 'off' | 'low' | 'high';
export type PostProcessingTier = 'off' | 'basic' | 'full';
export type ViewDistanceTier = 'near' | 'medium' | 'far' | 'ultra';
export type EnvironmentDetailTier = 'low' | 'medium' | 'high' | 'ultra';
export type ParticleQualityTier = 'low' | 'medium' | 'high' | 'ultra';

export interface GraphicsSettings {
  preset: GraphicsQuality | 'custom';
  autoAdapt: boolean;
  resolutionScale: number;        // 0.50 - 1.25
  shadowQuality: ShadowQualityTier;
  textureQuality: TextureQualityTier;
  antiAliasing: boolean;
  reflectionQuality: ReflectionQualityTier;
  ambientOcclusion: AmbientOcclusionTier;
  postProcessing: PostProcessingTier;
  viewDistance: ViewDistanceTier;
  environmentDetail: EnvironmentDetailTier;
  particleQuality: ParticleQualityTier;
  motionBlur: number;             // 0.0 - 1.0
  vsync: boolean;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsSettings> = {
  low: {
    preset: 'low',
    autoAdapt: false,
    resolutionScale: 0.72,
    shadowQuality: 'off',
    textureQuality: 'low',
    antiAliasing: false,
    reflectionQuality: 'off',
    ambientOcclusion: 'off',
    postProcessing: 'off',
    viewDistance: 'near',
    environmentDetail: 'low',
    particleQuality: 'low',
    motionBlur: 0,
    vsync: true,
  },
  medium: {
    preset: 'medium',
    autoAdapt: true,
    resolutionScale: 0.88,
    shadowQuality: 'medium',
    textureQuality: 'medium',
    antiAliasing: true,
    reflectionQuality: 'medium',
    ambientOcclusion: 'low',
    postProcessing: 'basic',
    viewDistance: 'medium',
    environmentDetail: 'medium',
    particleQuality: 'medium',
    motionBlur: 0.2,
    vsync: true,
  },
  high: {
    preset: 'high',
    autoAdapt: true,
    resolutionScale: 1.0,
    shadowQuality: 'high',
    textureQuality: 'high',
    antiAliasing: true,
    reflectionQuality: 'high',
    ambientOcclusion: 'high',
    postProcessing: 'full',
    viewDistance: 'far',
    environmentDetail: 'high',
    particleQuality: 'high',
    motionBlur: 0.35,
    vsync: true,
  },
  ultra: {
    preset: 'ultra',
    autoAdapt: false,
    resolutionScale: 1.15,
    shadowQuality: 'ultra',
    textureQuality: 'high',
    antiAliasing: true,
    reflectionQuality: 'ultra',
    ambientOcclusion: 'high',
    postProcessing: 'full',
    viewDistance: 'ultra',
    environmentDetail: 'ultra',
    particleQuality: 'ultra',
    motionBlur: 0.45,
    vsync: true,
  },
};

export interface PerformanceTelemetry {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  effectiveScale: number;
  adaptStatus: 'locked' | 'optimal' | 'lowering' | 'boosting';
}

const STORAGE_KEY = 'touge_graphics_v2';

export function isMobileGraphicsTarget(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const touchSmall =
    typeof navigator !== 'undefined' &&
    navigator.maxTouchPoints > 0 &&
    Math.min(window.innerWidth, window.innerHeight) <= 920;
  return uaMobile || isTouch || touchSmall;
}

export function getMobileSafeDefaultSettings(): GraphicsSettings {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const cores = nav?.hardwareConcurrency ?? 4;
  const memGb = nav?.deviceMemory ?? 4;
  if (cores <= 4 || memGb <= 3) {
    return {
      ...GRAPHICS_PRESETS.low,
      autoAdapt: true,
      resolutionScale: 0.72,
    };
  }
  return {
    ...GRAPHICS_PRESETS.medium,
    autoAdapt: true,
    resolutionScale: 0.78,
    shadowQuality: 'low',
    antiAliasing: false,
    reflectionQuality: 'off',
    ambientOcclusion: 'off',
    postProcessing: 'off',
    environmentDetail: 'low',
    particleQuality: 'low',
    motionBlur: 0,
  };
}

export function detectDefaultPreset(): GraphicsQuality {
  if (typeof window === 'undefined') return 'high';
  const isMobile = isMobileGraphicsTarget();
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
  if (isMobile) return cores <= 4 ? 'low' : 'medium';
  return cores >= 6 ? 'high' : 'medium';
}

export function loadGraphicsSettings(): GraphicsSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GraphicsSettings>;
      const basePreset: GraphicsQuality =
        parsed.preset === 'low' || parsed.preset === 'medium' || parsed.preset === 'high' || parsed.preset === 'ultra'
          ? parsed.preset
          : 'high';
      return {
        ...GRAPHICS_PRESETS[basePreset],
        ...parsed,
        resolutionScale: Math.min(1.25, Math.max(0.5, Number(parsed.resolutionScale ?? GRAPHICS_PRESETS[basePreset].resolutionScale) || 1)),
        motionBlur: Math.min(1, Math.max(0, Number(parsed.motionBlur ?? GRAPHICS_PRESETS[basePreset].motionBlur) || 0)),
      };
    }
    // Migrate legacy v1 preset key if present
    const legacy = localStorage.getItem('touge_quality');
    if (legacy === 'low' || legacy === 'medium' || legacy === 'high') {
      return { ...GRAPHICS_PRESETS[legacy] };
    }
  } catch {
    // ignore storage errors
  }
  if (isMobileGraphicsTarget()) {
    return getMobileSafeDefaultSettings();
  }
  return { ...GRAPHICS_PRESETS[detectDefaultPreset()] };
}

export function saveGraphicsSettings(settings: GraphicsSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    if (settings.preset !== 'custom') {
      localStorage.setItem('touge_quality', settings.preset === 'ultra' ? 'high' : settings.preset);
    }
  } catch {
    // ignore storage errors
  }
}

export function getViewDistanceParams(tier: ViewDistanceTier): { far: number; fogMult: number } {
  switch (tier) {
    case 'near': return { far: 580, fogMult: 1.45 };
    case 'medium': return { far: 860, fogMult: 1.15 };
    case 'far': return { far: 1200, fogMult: 1.0 };
    case 'ultra': return { far: 1550, fogMult: 0.85 };
  }
}

export function getEnvironmentDetailFraction(tier: EnvironmentDetailTier): number {
  switch (tier) {
    case 'low': return 0.38;
    case 'medium': return 0.65;
    case 'high': return 0.88;
    case 'ultra': return 1.0;
  }
}

export function getParticleScale(tier: ParticleQualityTier): number {
  switch (tier) {
    case 'low': return 0.35;
    case 'medium': return 0.65;
    case 'high': return 0.9;
    case 'ultra': return 1.0;
  }
}

export function getShadowMapSize(tier: ShadowQualityTier, maxTexSize: number): number {
  const cap = Math.max(512, maxTexSize);
  switch (tier) {
    case 'off': return 0;
    case 'low': return Math.min(512, cap);
    case 'medium': return Math.min(1024, cap);
    case 'high': return Math.min(2048, cap);
    case 'ultra': return Math.min(4096, cap);
  }
}

/**
 * Rolling-window adaptive graphics controller with hysteresis & cooldowns.
 * Dynamically tunes effective render resolution scale, reflection cadence, and shadow LOD
 * without causing jarring frame-to-frame quality oscillation.
 */
export class AdaptiveQualityController {
  private readonly samples = new Float32Array(45);
  private cursor = 0;
  private filled = 0;
  private cooldown = 2.0;
  private lowStreak = 0;
  private highStreak = 0;

  public dynamicScale = 1.0;
  public dynamicReflectSkip = 0;  // 0 = normal, 1 = throttle puddles/cube, 2 = lake fallback
  public status: PerformanceTelemetry['adaptStatus'] = 'optimal';

  public reset(baseScale: number) {
    this.dynamicScale = baseScale;
    this.dynamicReflectSkip = 0;
    this.cooldown = 2.5;
    this.lowStreak = 0;
    this.highStreak = 0;
    this.filled = 0;
    this.cursor = 0;
    this.status = 'optimal';
  }

  public recordFrame(dtSec: number, enabled: boolean, baseScale: number, isMobile = false): {
    fps: number;
    frameTimeMs: number;
    changed: boolean;
  } {
    const clampedMs = Math.min(200, Math.max(1, dtSec * 1000));
    this.samples[this.cursor] = clampedMs;
    this.cursor = (this.cursor + 1) % this.samples.length;
    if (this.filled < this.samples.length) this.filled += 1;

    let sum = 0;
    for (let i = 0; i < this.filled; i++) sum += this.samples[i];
    const avgMs = sum / Math.max(1, this.filled);
    const fps = 1000 / Math.max(1, avgMs);

    if (!enabled) {
      this.status = 'locked';
      const changed = Math.abs(this.dynamicScale - baseScale) > 0.005 || this.dynamicReflectSkip !== 0;
      this.dynamicScale = baseScale;
      this.dynamicReflectSkip = 0;
      return { fps, frameTimeMs: avgMs, changed };
    }

    if (this.cooldown > 0) {
      this.cooldown -= dtSec;
      return { fps, frameTimeMs: avgMs, changed: false };
    }

    if (this.filled < 24) {
      return { fps, frameTimeMs: avgMs, changed: false };
    }

    // Mobile GPUs use relaxed thermal-friendly thresholds and quicker scale-down to prevent stutter
    const dropFps = isMobile ? 38 : 46;
    const boostFps = isMobile ? 52 : 57;
    const dropStreakSec = isMobile ? 1.6 : 2.2;
    const boostStreakSec = isMobile ? 4.2 : 4.5;
    const dropCooldown = isMobile ? 2.0 : 2.6;
    const boostCooldown = isMobile ? 2.8 : 3.2;
    const minScaleFloor = isMobile ? 0.5 : 0.55;
    const minScaleMult = isMobile ? 0.62 : 0.65;

    let changed = false;
    if (fps < dropFps) {
      this.lowStreak += dtSec;
      this.highStreak = 0;
      if (this.lowStreak >= dropStreakSec) {
        this.lowStreak = 0;
        this.cooldown = dropCooldown;
        const minScale = Math.max(minScaleFloor, baseScale * minScaleMult);
        if (this.dynamicScale > minScale + 0.02) {
          this.dynamicScale = Math.max(minScale, +(this.dynamicScale - 0.08).toFixed(2));
          this.status = 'lowering';
          changed = true;
        } else if (this.dynamicReflectSkip < 2) {
          this.dynamicReflectSkip += 1;
          this.status = 'lowering';
          changed = true;
        }
      }
    } else if (fps > boostFps) {
      this.highStreak += dtSec;
      this.lowStreak = 0;
      if (this.highStreak >= boostStreakSec) {
        this.highStreak = 0;
        this.cooldown = boostCooldown;
        if (this.dynamicReflectSkip > 0) {
          this.dynamicReflectSkip -= 1;
          this.status = 'boosting';
          changed = true;
        } else if (this.dynamicScale < baseScale - 0.02) {
          this.dynamicScale = Math.min(baseScale, +(this.dynamicScale + 0.06).toFixed(2));
          this.status = 'boosting';
          changed = true;
        } else {
          this.status = 'optimal';
        }
      }
    } else {
      this.lowStreak = Math.max(0, this.lowStreak - dtSec * 0.5);
      this.highStreak = Math.max(0, this.highStreak - dtSec * 0.5);
      this.status = 'optimal';
    }

    return { fps, frameTimeMs: avgMs, changed };
  }
}
