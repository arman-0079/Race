import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { PhotoFilter, TimeOfDay } from './types';

export interface ColorGradePreset {
  lift: [number, number, number];  // shadow tint offset
  gamma: [number, number, number]; // midtone power balance
  gain: [number, number, number];  // highlight multiplier
  contrast: number;
  saturation: number;
  vibrance: number;
  vignette: number;
  grain: number;
  chromatic: number;
}

export const COLOR_GRADE_PRESETS: Record<TimeOfDay, ColorGradePreset> = {
  // Cinematic Tokyo twilight: cool teal-indigo shadows, warm golden-amber highlights
  dusk: {
    lift: [-0.012, 0.002, 0.018],
    gamma: [1.02, 1.0, 0.98],
    gain: [1.06, 1.01, 0.95],
    contrast: 1.09,
    saturation: 1.12,
    vibrance: 0.2,
    vignette: 0.34,
    grain: 0.018,
    chromatic: 0.0012,
  },
  // High-contrast Initial D / Wangan night drift: deep slate-blue shadows, vivid sodium & crimson pops
  midnight: {
    lift: [-0.008, 0.004, 0.024],
    gamma: [0.99, 1.01, 1.04],
    gain: [1.05, 1.0, 1.08],
    contrast: 1.14,
    saturation: 1.18,
    vibrance: 0.24,
    vignette: 0.42,
    grain: 0.024,
    chromatic: 0.0016,
  },
  // Crisp Fuji sunrise: airy cool slate shadows, sunlit honey-peach highlights
  dawn: {
    lift: [-0.006, 0.0, 0.012],
    gamma: [1.02, 1.01, 0.99],
    gain: [1.05, 1.02, 0.96],
    contrast: 1.06,
    saturation: 1.08,
    vibrance: 0.16,
    vignette: 0.26,
    grain: 0.012,
    chromatic: 0.0008,
  },
};

const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uLift: { value: new THREE.Vector3(-0.012, 0.002, 0.018) },
    uGamma: { value: new THREE.Vector3(1.02, 1.0, 0.98) },
    uGain: { value: new THREE.Vector3(1.06, 1.01, 0.95) },
    uContrast: { value: 1.09 },
    uSaturation: { value: 1.12 },
    uVibrance: { value: 0.2 },
    uVignette: { value: 0.34 },
    uGrain: { value: 0.018 },
    uChromatic: { value: 0.0012 },
    uNitroSurge: { value: 0 },
    uMotionBlur: { value: 0 },
    uAOStrength: { value: 0.5 },
    uRainLens: { value: 0 },
    uNightEye: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec3 uLift;
    uniform vec3 uGamma;
    uniform vec3 uGain;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVibrance;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uChromatic;
    uniform float uNitroSurge;
    uniform float uMotionBlur;
    uniform float uAOStrength;
    uniform float uRainLens;
    uniform float uNightEye;
    varying vec2 vUv;

    float cgHash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    vec2 cgHash2(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.xx + p3.yz) * p3.zy);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float rDist = length(centered);

      // Subtle optical raindrops on lens margins during rain/storm (keeps center driving view sharp!)
      vec2 lensUv = vUv;
      float dropSpec = 0.0;
      if (uRainLens > 0.01) {
        float edgeMask = smoothstep(0.24, 0.62, rDist);
        vec2 gridUv = vUv * vec2(14.0, 9.0);
        gridUv.y += uTime * 0.48;
        vec2 cell = floor(gridUv);
        vec2 f = fract(gridUv) - 0.5;
        vec2 rnd = cgHash2(cell);
        float present = step(0.62, rnd.x) * edgeMask * uRainLens;
        vec2 dropOff = (rnd - 0.5) * 0.42;
        vec2 d = f - dropOff;
        d.y *= 0.72; // teardrop stretch
        float dl = length(d);
        float bead = smoothstep(0.16, 0.03, dl) * present;
        lensUv = clamp(vUv - d * bead * 0.045, 0.001, 0.999);
        dropSpec = smoothstep(0.065, 0.015, length(d - vec2(-0.028, 0.036))) * present * 0.24;
      }

      // Subtle radial chromatic edge fringe (intensifies slightly during Nitro)
      float ca = (uChromatic + uNitroSurge * 0.0028) * rDist * rDist * 3.2;
      float r = texture2D(tDiffuse, lensUv - centered * ca).r;
      float g = texture2D(tDiffuse, lensUv).g;
      float b = texture2D(tDiffuse, lensUv + centered * ca).b;
      vec3 col = max(vec3(0.0), vec3(r, g, b));

      // Lightweight radial speed motion blur (0 extra render passes; activates with speed/Nitro!)
      if (uMotionBlur > 0.005) {
        vec2 blurDir = centered * uMotionBlur * 0.022 * smoothstep(0.14, 0.72, rDist);
        vec3 s1 = max(vec3(0.0), texture2D(tDiffuse, clamp(lensUv - blurDir, 0.001, 0.999)).rgb);
        vec3 s2 = max(vec3(0.0), texture2D(tDiffuse, clamp(lensUv - blurDir * 2.0, 0.001, 0.999)).rgb);
        vec3 s3 = max(vec3(0.0), texture2D(tDiffuse, clamp(lensUv - blurDir * 3.0, 0.001, 0.999)).rgb);
        col = col * 0.46 + s1 * 0.24 + s2 * 0.18 + s3 * 0.12;
      }

      // Linear 3-way ASC-CDL-inspired Lift / Gamma / Gain (safe non-zero pow bases for WebGL2/ANGLE)
      vec3 lumaW = vec3(0.2126, 0.7152, 0.0722);
      float luma = dot(col, lumaW);
      float shadowW = pow(max(0.0001, 1.0 - luma), 1.6);
      float highW = smoothstep(0.25, 1.15, luma);

      col += uLift * shadowW;
      col = max(vec3(0.0001), col);
      col = mix(col, pow(col, 1.0 / max(vec3(0.25), uGamma)), smoothstep(0.0, 0.9, luma));
      col *= mix(vec3(1.0), uGain, highW);

      // Filmic S-curve contrast around mid-gray pivot (preserves HDR highlights for OutputPass ACES)
      float pivot = 0.18;
      col = max(vec3(0.0), pivot * pow(max(col / pivot, vec3(0.0001)), vec3(uContrast + uNitroSurge * 0.08)));

      // Subtle screen-space contact/edge AO deepening in shadowed creases when Ambient Occlusion is enabled
      if (uAOStrength > 0.01) {
        vec2 texel = vec2(0.0015, 0.0026);
        float lN = dot(texture2D(tDiffuse, clamp(lensUv + vec2(0.0, texel.y), 0.001, 0.999)).rgb, lumaW);
        float lS = dot(texture2D(tDiffuse, clamp(lensUv - vec2(0.0, texel.y), 0.001, 0.999)).rgb, lumaW);
        float lE = dot(texture2D(tDiffuse, clamp(lensUv + vec2(texel.x, 0.0), 0.001, 0.999)).rgb, lumaW);
        float lW = dot(texture2D(tDiffuse, clamp(lensUv - vec2(texel.x, 0.0), 0.001, 0.999)).rgb, lumaW);
        float avgNb = (lN + lS + lE + lW) * 0.25;
        float cavity = clamp((avgNb - luma) * 2.2, 0.0, 0.28) * uAOStrength;
        col *= (1.0 - cavity);
      }

      // Subtle scotopic night vision response (#88 The dark edge of the eye): deep shadows desaturate & cool slightly
      float l2 = dot(col, lumaW);
      if (uNightEye > 0.01) {
        float darkMask = (1.0 - smoothstep(0.02, 0.22, l2)) * uNightEye;
        vec3 scotopic = vec3(l2 * 0.84, l2 * 0.94, l2 * 1.14);
        col = mix(col, scotopic, darkMask * 0.42);
      }

      // Vibrance (boosts muted hues like dusk mountain foliage more than already-vivid brake lights)
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float satCur = maxC - minC;
      float vibAmt = uVibrance * (1.0 - smoothstep(0.0, 0.8, satCur));
      col = mix(vec3(l2), col, uSaturation + vibAmt);

      // Tiny specular highlight on outer lens rain beads
      if (dropSpec > 0.001) {
        col += vec3(0.75, 0.86, 1.0) * dropSpec;
      }

      // Cool-blue crisp speed tint on edges during Nitro boost
      col = mix(col, col * vec3(0.92, 1.0, 1.14), uNitroSurge * smoothstep(0.2, 0.72, rDist) * 0.65);

      // Optical lens vignette
      float vig = smoothstep(0.86, 0.24, rDist);
      col *= mix(1.0 - uVignette - uNitroSurge * 0.12, 1.0, vig);

      // Subtle animated fine film grain in shadows/midtones
      float grain = (cgHash(vUv * vec2(1280.0, 720.0) + fract(uTime * 17.3)) - 0.5) * uGrain;
      col += grain * (0.45 + 0.55 * (1.0 - smoothstep(0.0, 0.85, l2)));

      gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(8.0)), 1.0);
    }
  `,
};

export const PHOTO_FILTER_PRESETS: Record<Exclude<PhotoFilter, 'none'>, ColorGradePreset> = {
  tokyo_night: {
    lift: [-0.02, 0.008, 0.036],
    gamma: [0.96, 1.02, 1.08],
    gain: [1.08, 0.98, 1.14],
    contrast: 1.2,
    saturation: 1.26,
    vibrance: 0.3,
    vignette: 0.46,
    grain: 0.022,
    chromatic: 0.0024,
  },
  film_90s: {
    lift: [0.018, 0.016, 0.004],
    gamma: [1.05, 1.01, 0.91],
    gain: [1.07, 1.0, 0.86],
    contrast: 1.06,
    saturation: 0.88,
    vibrance: 0.1,
    vignette: 0.38,
    grain: 0.052,
    chromatic: 0.0022,
  },
  golden: {
    lift: [0.004, -0.002, -0.012],
    gamma: [1.08, 1.01, 0.89],
    gain: [1.14, 1.04, 0.85],
    contrast: 1.1,
    saturation: 1.2,
    vibrance: 0.25,
    vignette: 0.28,
    grain: 0.016,
    chromatic: 0.0011,
  },
  noir: {
    lift: [-0.01, -0.01, -0.01],
    gamma: [0.98, 0.98, 0.98],
    gain: [1.12, 1.12, 1.12],
    contrast: 1.32,
    saturation: 0.0,
    vibrance: 0.0,
    vignette: 0.52,
    grain: 0.044,
    chromatic: 0.0004,
  },
  cyber: {
    lift: [-0.018, 0.02, 0.038],
    gamma: [1.05, 0.94, 1.09],
    gain: [1.16, 0.92, 1.18],
    contrast: 1.18,
    saturation: 1.32,
    vibrance: 0.32,
    vignette: 0.44,
    grain: 0.026,
    chromatic: 0.0032,
  },
};

export function createColorGradingPass(initialTimeOfDay: TimeOfDay): ShaderPass {
  const pass = new ShaderPass(ColorGradingShader);
  applyColorGradePreset(pass, initialTimeOfDay);
  return pass;
}

export function applyColorGradePreset(pass: ShaderPass, tod: TimeOfDay) {
  const p = COLOR_GRADE_PRESETS[tod];
  const u = pass.uniforms;
  u.uLift.value.set(p.lift[0], p.lift[1], p.lift[2]);
  u.uGamma.value.set(p.gamma[0], p.gamma[1], p.gamma[2]);
  u.uGain.value.set(p.gain[0], p.gain[1], p.gain[2]);
  u.uContrast.value = p.contrast;
  u.uSaturation.value = p.saturation;
  u.uVibrance.value = p.vibrance;
  u.uVignette.value = p.vignette;
  u.uGrain.value = p.grain;
  u.uChromatic.value = p.chromatic;
}

export function applyPhotoFilter(pass: ShaderPass, tod: TimeOfDay, filter: PhotoFilter) {
  if (filter === 'none') {
    applyColorGradePreset(pass, tod);
    return;
  }
  const p = PHOTO_FILTER_PRESETS[filter];
  const u = pass.uniforms;
  u.uLift.value.set(p.lift[0], p.lift[1], p.lift[2]);
  u.uGamma.value.set(p.gamma[0], p.gamma[1], p.gamma[2]);
  u.uGain.value.set(p.gain[0], p.gain[1], p.gain[2]);
  u.uContrast.value = p.contrast;
  u.uSaturation.value = p.saturation;
  u.uVibrance.value = p.vibrance;
  u.uVignette.value = p.vignette;
  u.uGrain.value = p.grain;
  u.uChromatic.value = p.chromatic;
}
