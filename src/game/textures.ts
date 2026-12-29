import * as THREE from 'three';
import { domainWarpTileable2D, smoothstep, tileableFbm2D } from './noise';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Converts a scalar heightfield (0..1) into an OpenGL tangent-space RGB normal map.
 * Uses a 3x3 Sobel filter with optional seamless toroidal wrapping.
 */
function heightfieldToNormalCanvas(
  height: Float32Array,
  w: number,
  h: number,
  strength: number,
  tileable = true
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const sx = tileable ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const sy = tileable ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return height[sy * w + sx];
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      // Sobel gradients (CanvasTexture uses flipY = true, so canvas +Y points toward UV -V;
      // therefore dh/dv = -dy and OpenGL tangent-space normal ny = -dh/dv = +dy!)
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;

      let nx = -dx;
      let ny = dy;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function makeGrayscaleCanvas(values: Float32Array, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  for (let i = 0; i < w * h; i++) {
    const v = Math.max(0, Math.min(255, Math.round(values[i] * 255)));
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export interface ProceduralTexturePack {
  // Asphalt PBR set
  asphaltMap: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltAO: THREE.CanvasTexture;
  // Carbon fiber weave PBR set
  carbonMap: THREE.CanvasTexture;
  carbonNormal: THREE.CanvasTexture;
  carbonRoughness: THREE.CanvasTexture;
  // Tire tread PBR set
  tireTreadMap: THREE.CanvasTexture;
  tireTreadNormal: THREE.CanvasTexture;
  tireTreadRoughness: THREE.CanvasTexture;
  // Cross-drilled brake rotor PBR set
  brakeDiscMap: THREE.CanvasTexture;
  brakeDiscNormal: THREE.CanvasTexture;
  brakeDiscRoughness: THREE.CanvasTexture;
  brakeDiscMetalness: THREE.CanvasTexture;
  // Volcanic mountain terrain PBR set
  terrainMap: THREE.CanvasTexture;
  terrainNormal: THREE.CanvasTexture;
  terrainRoughness: THREE.CanvasTexture;
  // Galvanized W-beam guardrail PBR set
  guardrailMap: THREE.CanvasTexture;
  guardrailNormal: THREE.CanvasTexture;
  guardrailRoughness: THREE.CanvasTexture;
  guardrailMetalness: THREE.CanvasTexture;
  // Weathered formwork concrete PBR set
  concreteMap: THREE.CanvasTexture;
  concreteNormal: THREE.CanvasTexture;
  concreteRoughness: THREE.CanvasTexture;
  // Weathered Japanese granite stone PBR set (toro lanterns & rocks)
  stoneMap: THREE.CanvasTexture;
  stoneNormal: THREE.CanvasTexture;
  stoneRoughness: THREE.CanvasTexture;
  // Torii vermilion lacquered wood PBR set
  toriiWoodMap: THREE.CanvasTexture;
  toriiWoodNormal: THREE.CanvasTexture;
  toriiWoodRoughness: THREE.CanvasTexture;
  // Sugi cedar bark PBR set
  barkMap: THREE.CanvasTexture;
  barkNormal: THREE.CanvasTexture;
  barkRoughness: THREE.CanvasTexture;
  // Brushed alloy micro-normal (rims / exhaust / intercooler)
  brushedMetalNormal: THREE.CanvasTexture;
  // Automotive interior leather PBR set (seats, dashboard, steering wheel)
  leatherMap: THREE.CanvasTexture;
  leatherNormal: THREE.CanvasTexture;
  leatherRoughness: THREE.CanvasTexture;
  // Illuminated cockpit instrument cluster
  dashGaugeMap: THREE.CanvasTexture;
  // Decals & particle sprites
  smokeSprite: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
  sakuraSprite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  tireContactPatch: THREE.CanvasTexture;
  underglowTexture: THREE.CanvasTexture;
  licensePlate: THREE.CanvasTexture;
  chevronSign: THREE.CanvasTexture;
  disposeAll: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const allTextures: THREE.CanvasTexture[] = [];
  const aniso = Math.max(1, Math.min(16, maxAnisotropy));

  const register = (
    canvas: HTMLCanvasElement,
    isColor: boolean,
    repeatX = 1,
    repeatY = 1,
    clamp = false,
    channel = 0
  ) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = aniso;
    tex.channel = channel;
    tex.needsUpdate = true;
    allTextures.push(tex);
    return tex;
  };

  // --- 1. ASPHALT ROAD PBR (1024x1024 seamless + fine aggregate + puddles + curbs + paint relief) ---
  // Noise is sampled at 512 grid (bilinear/micro-jittered to 1024) for fast startup + razor-sharp curbs & markings!
  const aspW = 1024;
  const aspH = 1024;
  const aspCanvas = document.createElement('canvas');
  aspCanvas.width = aspW;
  aspCanvas.height = aspH;
  const actx = aspCanvas.getContext('2d')!;
  const aspImg = actx.createImageData(aspW, aspH);
  const aspData = aspImg.data;
  const aspHeight = new Float32Array(aspW * aspH);
  const aspRough = new Float32Array(aspW * aspH);
  const aspAO = new Float32Array(aspW * aspH);

  const rng = mulberry32(4242);
  const stride = 2;

  for (let y = 0; y < aspH; y += stride) {
    const v = y / aspH;
    for (let x = 0; x < aspW; x += stride) {
      const u = x / aspW;
      const macro = tileableFbm2D(u, v, 4, 3, 17);
      const grain = tileableFbm2D(u, v, 28, 3, 53);
      const grit = tileableFbm2D(u, v, 64, 2, 131);
      const puddle = domainWarpTileable2D(u, v, 3, 0.22, 91);
      const wetMask = smoothstep(0.54, 0.70, puddle);
      // Hairline tar-sealed cracks
      const crackNoise = Math.abs(tileableFbm2D(u, v, 6, 3, 229) - 0.5);
      const crackMask = 1 - smoothstep(0.006, 0.017, crackNoise);

      for (let dy = 0; dy < stride; dy++) {
        for (let dx = 0; dx < stride; dx++) {
          const px = x + dx;
          const py = y + dy;
          const pIdx = py * aspW + px;
          const idx = pIdx * 4;
          // Per-pixel mineral quartz aggregate sparkle & dark bitumen micro-pits
          const chip = rng();
          const sparkle = chip > 0.945 ? 19 : chip < 0.085 ? -10 : (chip - 0.5) * 15;
          const baseV = 27 + macro * 17 + grain * 18 + grit * 9 + sparkle - wetMask * 14 - crackMask * 16;
          aspData[idx] = Math.max(9, Math.min(98, baseV));
          aspData[idx + 1] = Math.max(10, Math.min(100, baseV + 2));
          aspData[idx + 2] = Math.max(13, Math.min(108, baseV + 6));
          aspData[idx + 3] = 255;

          const dryRough = 0.85 - macro * 0.12 + (grain - 0.5) * 0.14 - (chip > 0.94 ? 0.24 : 0);
          aspRough[pIdx] = Math.max(0.07, Math.min(0.96, dryRough * (1 - wetMask * 0.84) + crackMask * 0.14));
          aspHeight[pIdx] = Math.max(
            0,
            Math.min(1, 0.44 + grain * 0.28 + grit * 0.18 + (chip - 0.5) * 0.15 + (macro - 0.5) * 0.12 - wetMask * 0.1 - crackMask * 0.42)
          );
          aspAO[pIdx] = Math.max(0.38, Math.min(1, 0.96 - crackMask * 0.48 - (chip < 0.085 ? 0.14 : 0) - (1 - grain) * 0.14));
        }
      }
    }
  }
  actx.putImageData(aspImg, 0, 0);

  // Subtle repaired asphalt tar patches with glossy bitumen border seams
  const tarPatches = [
    { x: 180, y: 120, w: 128, h: 170 },
    { x: 640, y: 420, w: 164, h: 124 },
    { x: 260, y: 720, w: 112, h: 180 },
    { x: 580, y: 80, w: 132, h: 140 },
  ];
  for (const tp of tarPatches) {
    actx.fillStyle = 'rgba(18,20,25,0.42)';
    actx.fillRect(tp.x, tp.y, tp.w, tp.h);
    actx.strokeStyle = 'rgba(8,9,12,0.72)';
    actx.lineWidth = 4;
    actx.strokeRect(tp.x, tp.y, tp.w, tp.h);
    for (let py = tp.y; py < Math.min(aspH, tp.y + tp.h); py++) {
      for (let px = tp.x; px < Math.min(aspW, tp.x + tp.w); px++) {
        const idx = py * aspW + px;
        const onBorder = px - tp.x < 4 || tp.x + tp.w - px < 5 || py - tp.y < 4 || tp.y + tp.h - py < 5;
        aspRough[idx] = onBorder ? 0.16 : Math.max(0.18, aspRough[idx] * 0.72);
        aspHeight[idx] = onBorder ? Math.max(0, aspHeight[idx] - 0.18) : Math.min(1, aspHeight[idx] + 0.05);
      }
    }
  }

  // Subtle gravel/dust shoulder transition along outer road margins
  const drawDustMargin = (fromLeft: boolean) => {
    const w = 96;
    const grad = fromLeft
      ? actx.createLinearGradient(0, 0, w, 0)
      : actx.createLinearGradient(aspW, 0, aspW - w, 0);
    grad.addColorStop(0, 'rgba(92,80,64,0.42)');
    grad.addColorStop(0.55, 'rgba(84,74,60,0.18)');
    grad.addColorStop(1, 'rgba(84,74,60,0)');
    actx.fillStyle = grad;
    actx.fillRect(fromLeft ? 0 : aspW - w, 0, w, aspH);
  };
  drawDustMargin(true);
  drawDustMargin(false);

  // Polished tire-track wear & laid-down drift rubber bands
  const drawTrackBand = (cx: number, width: number, alpha: number) => {
    const g = actx.createLinearGradient(cx - width, 0, cx + width, 0);
    g.addColorStop(0, 'rgba(6,8,12,0)');
    g.addColorStop(0.5, `rgba(6,8,12,${alpha})`);
    g.addColorStop(1, 'rgba(6,8,12,0)');
    actx.fillStyle = g;
    actx.fillRect(cx - width, 0, width * 2, aspH);

    const x0 = Math.max(0, Math.floor(cx - width));
    const x1 = Math.min(aspW, Math.ceil(cx + width));
    for (let x = x0; x < x1; x++) {
      const f = 1 - Math.abs(x - cx) / width;
      const smoothFactor = f * f * 0.46;
      for (let y = 0; y < aspH; y++) {
        const pIdx = y * aspW + x;
        aspRough[pIdx] = Math.max(0.09, aspRough[pIdx] * (1 - smoothFactor));
        aspHeight[pIdx] = Math.max(0, aspHeight[pIdx] - f * 0.035);
      }
    }
  };
  drawTrackBand(aspW * 0.25, 84, 0.36);
  drawTrackBand(aspW * 0.37, 72, 0.28);
  drawTrackBand(aspW * 0.63, 72, 0.28);
  drawTrackBand(aspW * 0.75, 84, 0.36);

  // Red-white beveled Japanese shoulder curbing
  const stripeW = 48;
  for (let y = 0; y < aspH; y += 128) {
    const isRed = (y / 128) % 2 === 0;
    actx.fillStyle = isRed ? '#b6282e' : '#d8dce2';
    actx.fillRect(0, y, stripeW, 128);
    actx.fillRect(aspW - stripeW, y, stripeW, 128);

    // Subtle tire scuff marks on curbing
    actx.fillStyle = 'rgba(18,20,26,0.16)';
    actx.fillRect(stripeW - 16, y + 18, 12, 54);
    actx.fillRect(aspW - stripeW + 4, y + 52, 12, 48);

    for (let dy = 0; dy < 128; dy++) {
      const py = y + dy;
      const joint = dy < 5 || dy > 123 ? 0.26 : 1;
      for (let dx = 0; dx < stripeW; dx++) {
        const bevel = Math.min(1, dx / 8, (stripeW - 1 - dx) / 8);
        const hBump = 0.26 * bevel * joint;
        const pL = py * aspW + dx;
        const pR = py * aspW + (aspW - 1 - dx);
        aspHeight[pL] = Math.min(1, aspHeight[pL] * 0.45 + 0.36 + hBump);
        aspHeight[pR] = Math.min(1, aspHeight[pR] * 0.45 + 0.36 + hBump);
        aspRough[pL] = 0.56;
        aspRough[pR] = 0.56;
        aspAO[pL] = joint < 1 ? 0.48 : 0.9;
        aspAO[pR] = joint < 1 ? 0.48 : 0.9;
      }
    }
  }
  actx.fillStyle = 'rgba(14,18,24,0.22)';
  actx.fillRect(0, 0, stripeW, aspH);
  actx.fillRect(aspW - stripeW, 0, stripeW, aspH);

  // Raised reflective thermoplastic white shoulder lines + double yellow center line
  const raisePaintRect = (x0: number, y0: number, rw: number, rh: number, color: string, rough: number) => {
    actx.fillStyle = color;
    actx.fillRect(x0, y0, rw, rh);
    for (let y = y0; y < Math.min(aspH, y0 + rh); y++) {
      for (let x = x0; x < Math.min(aspW, x0 + rw); x++) {
        const pIdx = y * aspW + x;
        aspHeight[pIdx] = Math.min(1, aspHeight[pIdx] + 0.16);
        aspRough[pIdx] = rough;
      }
    }
  };
  raisePaintRect(stripeW + 16, 0, 14, aspH, 'rgba(235,238,242,0.92)', 0.38);
  raisePaintRect(aspW - stripeW - 30, 0, 14, aspH, 'rgba(235,238,242,0.92)', 0.38);
  raisePaintRect(aspW / 2 - 18, 0, 12, aspH, 'rgba(242,180,34,0.95)', 0.36);
  raisePaintRect(aspW / 2 + 6, 0, 12, aspH, 'rgba(242,180,34,0.95)', 0.36);

  // Subtle dashed shoulder rumble ribs
  for (let y = 0; y < aspH; y += 64) {
    raisePaintRect(stripeW + 40, y, 8, 28, 'rgba(255,255,255,0.22)', 0.48);
    raisePaintRect(aspW - stripeW - 48, y, 8, 28, 'rgba(255,255,255,0.22)', 0.48);
  }

  const asphaltMap = register(aspCanvas, true);
  const asphaltNormal = register(heightfieldToNormalCanvas(aspHeight, aspW, aspH, 3.0, true), false);
  const asphaltRoughness = register(makeGrayscaleCanvas(aspRough, aspW, aspH), false);
  const asphaltAO = register(makeGrayscaleCanvas(aspAO, aspW, aspH), false, 1, 1, false, 0);

  // --- 2. 2x2 TWILL CARBON FIBER WEAVE PBR (256x256) ---
  const cfS = 256;
  const cfCanvas = document.createElement('canvas');
  cfCanvas.width = cfS;
  cfCanvas.height = cfS;
  const cfCtx = cfCanvas.getContext('2d')!;
  const cfHeight = new Float32Array(cfS * cfS);
  const cfRough = new Float32Array(cfS * cfS);

  const cell = 16;
  for (let y = 0; y < cfS; y += cell) {
    for (let x = 0; x < cfS; x += cell) {
      const diag = (x / cell + y / cell) % 2 === 0;
      const grad = diag
        ? cfCtx.createLinearGradient(x, y, x + cell, y + cell)
        : cfCtx.createLinearGradient(x + cell, y, x, y + cell);
      grad.addColorStop(0, diag ? '#313742' : '#14171d');
      grad.addColorStop(0.5, diag ? '#505969' : '#282f3c');
      grad.addColorStop(1, '#0d0f14');
      cfCtx.fillStyle = grad;
      cfCtx.fillRect(x, y, cell, cell);

      for (let dy = 0; dy < cell; dy++) {
        for (let dx = 0; dx < cell; dx++) {
          const u = dx / cell;
          const v = dy / cell;
          const strands = Math.sin((diag ? v : u) * Math.PI * 6) * 0.08;
          const arc = diag
            ? Math.sin(u * Math.PI) * (0.65 + 0.35 * Math.sin(v * Math.PI))
            : Math.sin(v * Math.PI) * (0.5 + 0.25 * Math.sin(u * Math.PI));
          const pIdx = (y + dy) * cfS + (x + dx);
          cfHeight[pIdx] = Math.max(0, Math.min(1, (diag ? 0.35 + arc * 0.65 : 0.15 + arc * 0.45) + strands));
          // Woven fiber ridges catch sharper sheen than recessed epoxy valleys
          cfRough[pIdx] = diag ? 0.2 + (1 - arc) * 0.22 : 0.32 + (1 - arc) * 0.2;
        }
      }
    }
  }
  const carbonMap = register(cfCanvas, true, 5, 5);
  const carbonNormal = register(heightfieldToNormalCanvas(cfHeight, cfS, cfS, 2.8, true), false, 5, 5);
  const carbonRoughness = register(makeGrayscaleCanvas(cfRough, cfS, cfS), false, 5, 5);

  // --- 3. TIRE TREAD PBR (512x512 — U runs circumferentially around CylinderGeometry!) ---
  const trS = 512;
  const trCanvas = document.createElement('canvas');
  trCanvas.width = trS;
  trCanvas.height = trS;
  const trCtx = trCanvas.getContext('2d')!;
  const trHeightCanvas = document.createElement('canvas');
  trHeightCanvas.width = trS;
  trHeightCanvas.height = trS;
  const trhCtx = trHeightCanvas.getContext('2d')!;

  trCtx.fillStyle = '#1b1d22';
  trCtx.fillRect(0, 0, trS, trS);
  trhCtx.fillStyle = '#dadada';
  trhCtx.fillRect(0, 0, trS, trS);

  // Circumferential drainage channels run horizontally along X (U wraps around wheel!)
  trCtx.fillStyle = '#090a0d';
  trhCtx.fillStyle = '#181818';
  for (const gy of [96, 198, 304, 406]) {
    trCtx.fillRect(0, gy, trS, 16);
    trhCtx.fillRect(0, gy, trS, 16);
  }
  // Directional V-shaped semi-slick sipes wrapping seamlessly along X
  trCtx.strokeStyle = '#08090c';
  trCtx.lineWidth = 8;
  trhCtx.strokeStyle = '#1e1e1e';
  trhCtx.lineWidth = 9;
  for (let x = -64; x < trS + 64; x += 42) {
    trCtx.beginPath();
    trCtx.moveTo(x, 0);
    trCtx.lineTo(x + 36, trS * 0.5);
    trCtx.lineTo(x, trS);
    trCtx.stroke();

    trhCtx.beginPath();
    trhCtx.moveTo(x, 0);
    trhCtx.lineTo(x + 36, trS * 0.5);
    trhCtx.lineTo(x, trS);
    trhCtx.stroke();
  }
  // Subtle sidewall shoulder wear darkening near V=0 and V=1 edges
  const swGradTop = trCtx.createLinearGradient(0, 0, 0, 74);
  swGradTop.addColorStop(0, 'rgba(5,6,8,0.65)');
  swGradTop.addColorStop(1, 'rgba(5,6,8,0)');
  trCtx.fillStyle = swGradTop;
  trCtx.fillRect(0, 0, trS, 74);
  const swGradBot = trCtx.createLinearGradient(0, trS, 0, trS - 74);
  swGradBot.addColorStop(0, 'rgba(5,6,8,0.65)');
  swGradBot.addColorStop(1, 'rgba(5,6,8,0)');
  trCtx.fillStyle = swGradBot;
  trCtx.fillRect(0, trS - 74, trS, 74);

  const trhImg = trhCtx.getImageData(0, 0, trS, trS).data;
  const trHeight = new Float32Array(trS * trS);
  const trRough = new Float32Array(trS * trS);
  const trRng = mulberry32(7731);
  for (let y = 0; y < trS; y++) {
    for (let x = 0; x < trS; x++) {
      const i = y * trS + x;
      const hVal = trhImg[i * 4] / 255;
      const grain = (trRng() - 0.5) * 0.16;
      trHeight[i] = Math.max(0, Math.min(1, hVal * 0.88 + 0.06 + grain));
      // Raised tread blocks slightly scuffed vulcanized rubber; deep channels stay ultra-matte
      trRough[i] = hVal > 0.5 ? Math.max(0.68, Math.min(0.92, 0.78 + grain * 0.5)) : 0.96;
    }
  }
  const tireTreadMap = register(trCanvas, true, 3, 1);
  const tireTreadNormal = register(heightfieldToNormalCanvas(trHeight, trS, trS, 3.0, true), false, 3, 1);
  const tireTreadRoughness = register(makeGrayscaleCanvas(trRough, trS, trS), false, 3, 1);

  // --- 4. BRAKE DISC PBR (512x512 cross-drilled + slotted + heat-blued steel rotor) ---
  const bdS = 512;
  const bdHalf = bdS / 2;
  const bdCanvas = document.createElement('canvas');
  bdCanvas.width = bdS;
  bdCanvas.height = bdS;
  const bdCtx = bdCanvas.getContext('2d')!;
  const bdHeight = new Float32Array(bdS * bdS);
  const bdRough = new Float32Array(bdS * bdS);
  const bdMetal = new Float32Array(bdS * bdS);

  bdCtx.fillStyle = '#1b1f27';
  bdCtx.fillRect(0, 0, bdS, bdS);
  const bdGrad = bdCtx.createRadialGradient(bdHalf, bdHalf, 70, bdHalf, bdHalf, 244);
  bdGrad.addColorStop(0, '#323740');
  bdGrad.addColorStop(0.32, '#7d8594');
  bdGrad.addColorStop(0.66, '#cbd2de');
  bdGrad.addColorStop(0.88, '#b6bfd0');
  bdGrad.addColorStop(0.95, '#687182'); // subtle heat-treated outer edge
  bdGrad.addColorStop(1, '#3a404c');
  bdCtx.fillStyle = bdGrad;
  bdCtx.beginPath();
  bdCtx.arc(bdHalf, bdHalf, 240, 0, Math.PI * 2);
  bdCtx.fill();

  // Concentric lathe brush grooves + subtle heat-temper tinting
  for (let y = 0; y < bdS; y++) {
    for (let x = 0; x < bdS; x++) {
      const dx = x - bdHalf;
      const dy = y - bdHalf;
      const r = Math.hypot(dx, dy);
      const i = y * bdS + x;
      const ring = 0.5 + 0.5 * Math.sin(r * 1.45) * Math.cos(r * 0.27);
      if (r > 88 && r < 236) {
        bdHeight[i] = 0.64 + ring * 0.22;
        bdRough[i] = 0.16 + ring * 0.15;
        bdMetal[i] = 0.97;
      } else {
        bdHeight[i] = 0.4;
        bdRough[i] = 0.52;
        bdMetal[i] = 0.62;
      }
    }
  }
  // Curved radial cooling slots
  bdCtx.strokeStyle = '#181c22';
  bdCtx.lineWidth = 5;
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2;
    const x0 = bdHalf + Math.cos(ang) * 116;
    const y0 = bdHalf + Math.sin(ang) * 116;
    const x1 = bdHalf + Math.cos(ang + 0.18) * 218;
    const y1 = bdHalf + Math.sin(ang + 0.18) * 218;
    bdCtx.beginPath();
    bdCtx.moveTo(x0, y0);
    bdCtx.lineTo(x1, y1);
    bdCtx.stroke();
    for (let s = 0; s <= 32; s++) {
      const t = s / 32;
      const sx = Math.round(x0 + (x1 - x0) * t);
      const sy = Math.round(y0 + (y1 - y0) * t);
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          const px = Math.max(0, Math.min(bdS - 1, sx + ox));
          const py = Math.max(0, Math.min(bdS - 1, sy + oy));
          const idx = py * bdS + px;
          bdHeight[idx] = 0.12;
          bdRough[idx] = 0.88;
          bdMetal[idx] = 0.18;
        }
      }
    }
  }
  // Cross-drilled ventilation holes
  bdCtx.fillStyle = '#12151a';
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2 + 0.12;
    for (const r of [130, 168, 206]) {
      const hx = bdHalf + Math.cos(ang + r * 0.004) * r;
      const hy = bdHalf + Math.sin(ang + r * 0.004) * r;
      bdCtx.beginPath();
      bdCtx.arc(hx, hy, 6.8, 0, Math.PI * 2);
      bdCtx.fill();

      const ihx = Math.round(hx);
      const ihy = Math.round(hy);
      for (let oy = -7; oy <= 7; oy++) {
        for (let ox = -7; ox <= 7; ox++) {
          if (ox * ox + oy * oy <= 45) {
            const px = Math.max(0, Math.min(bdS - 1, ihx + ox));
            const py = Math.max(0, Math.min(bdS - 1, ihy + oy));
            const idx = py * bdS + px;
            bdHeight[idx] = 0.04;
            bdRough[idx] = 0.94;
            bdMetal[idx] = 0.08;
          }
        }
      }
    }
  }
  const brakeDiscMap = register(bdCanvas, true, 1, 1, true);
  const brakeDiscNormal = register(heightfieldToNormalCanvas(bdHeight, bdS, bdS, 2.8, false), false, 1, 1, true);
  const brakeDiscRoughness = register(makeGrayscaleCanvas(bdRough, bdS, bdS), false, 1, 1, true);
  const brakeDiscMetalness = register(makeGrayscaleCanvas(bdMetal, bdS, bdS), false, 1, 1, true);

  // --- 5. TERRAIN PBR (512x512 seamless basalt, moss, scree & humus) ---
  const terS = 512;
  const terCanvas = document.createElement('canvas');
  terCanvas.width = terS;
  terCanvas.height = terS;
  const tctx = terCanvas.getContext('2d')!;
  const terImg = tctx.createImageData(terS, terS);
  const terHeight = new Float32Array(terS * terS);
  const terRough = new Float32Array(terS * terS);
  const terRng = mulberry32(3191);

  for (let y = 0; y < terS; y += 2) {
    const v = y / terS;
    for (let x = 0; x < terS; x += 2) {
      const u = x / terS;
      const n1 = tileableFbm2D(u, v, 5, 4, 303);
      const n2 = domainWarpTileable2D(u, v, 4, 0.2, 409);
      const fine = tileableFbm2D(u, v, 24, 3, 509);
      const mossMask = smoothstep(0.32, 0.68, n2);
      const rockMask = smoothstep(0.53, 0.84, n1);

      let r = 46 + n1 * 24;
      let g = 42 + n1 * 22;
      let b = 34 + n1 * 18;
      r = r * (1 - mossMask) + (28 + n1 * 28) * mossMask;
      g = g * (1 - mossMask) + (58 + n1 * 36) * mossMask;
      b = b * (1 - mossMask) + (26 + n1 * 20) * mossMask;
      r = r * (1 - rockMask * 0.72) + (68 + n2 * 30) * (rockMask * 0.72);
      g = g * (1 - rockMask * 0.72) + (71 + n2 * 30) * (rockMask * 0.72);
      b = b * (1 - rockMask * 0.72) + (68 + n2 * 28) * (rockMask * 0.72);

      const hBase = n1 * 0.48 + n2 * 0.28 + fine * 0.24;
      const rBase = 0.96 - rockMask * 0.26 + (fine - 0.5) * 0.08;

      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const pIdx = (y + dy) * terS + (x + dx);
          const idx = pIdx * 4;
          const pebble = (terRng() - 0.5) * 14;
          terImg.data[idx] = Math.max(8, Math.min(255, r + pebble));
          terImg.data[idx + 1] = Math.max(8, Math.min(255, g + pebble));
          terImg.data[idx + 2] = Math.max(8, Math.min(255, b + pebble));
          terImg.data[idx + 3] = 255;
          terHeight[pIdx] = Math.max(0, Math.min(1, hBase + pebble * 0.008));
          terRough[pIdx] = Math.max(0.64, Math.min(0.98, rBase));
        }
      }
    }
  }
  tctx.putImageData(terImg, 0, 0);
  const terrainMap = register(terCanvas, true, 34, 34);
  const terrainNormal = register(heightfieldToNormalCanvas(terHeight, terS, terS, 3.8, true), false, 34, 34);
  const terrainRoughness = register(makeGrayscaleCanvas(terRough, terS, terS), false, 34, 34);

  // --- 6. GUARDRAIL W-BEAM GALVANIZED METAL PBR (512x256) ---
  const grW = 512;
  const grH = 256;
  const grCanvas = document.createElement('canvas');
  grCanvas.width = grW;
  grCanvas.height = grH;
  const gctx = grCanvas.getContext('2d')!;
  const trng = mulberry32(9911);

  const gg = gctx.createLinearGradient(0, 0, 0, grH);
  gg.addColorStop(0, '#9aa2ad');
  gg.addColorStop(0.22, '#dce2ea');
  gg.addColorStop(0.5, '#68707b');
  gg.addColorStop(0.78, '#d4dbe4');
  gg.addColorStop(1, '#78818c');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, grW, grH);

  const grHeight = new Float32Array(grW * grH);
  const grRough = new Float32Array(grW * grH);
  const grMetal = new Float32Array(grW * grH);
  for (let y = 0; y < grH; y += 2) {
    const ny = y / grH;
    // W-beam corrugated profile: two horizontal crests + central valley
    const wProfile = 0.5 + 0.5 * Math.cos((ny - 0.25) * Math.PI * 4);
    for (let x = 0; x < grW; x += 2) {
      const grime = tileableFbm2D(x / grW, ny, 10, 2, 353);
      const spangle = (trng() - 0.5) * 0.09;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const i = (y + dy) * grW + (x + dx);
          grHeight[i] = Math.max(0, Math.min(1, wProfile * 0.8 + grime * 0.12 + spangle * 0.3));
          grRough[i] = Math.max(0.18, Math.min(0.8, 0.24 + grime * 0.28 + Math.abs(spangle) * 0.4));
          grMetal[i] = Math.max(0.45, Math.min(0.95, 0.9 - grime * 0.28));
        }
      }
    }
  }
  // Horizontal tire-scuff & scrape marks along W-beam crest
  gctx.fillStyle = 'rgba(20,22,26,0.16)';
  for (let i = 0; i < 64; i++) {
    gctx.fillRect(trng() * grW, trng() * grH, 24 + trng() * 58, 2 + trng() * 5);
  }
  // Raised galvanized bolt heads & washers
  for (const bx of [64, 256, 448]) {
    gctx.fillStyle = '#3d444f';
    gctx.beginPath();
    gctx.arc(bx, 128, 12, 0, Math.PI * 2);
    gctx.fill();
    gctx.fillStyle = '#6f7885';
    gctx.beginPath();
    gctx.arc(bx, 128, 7.5, 0, Math.PI * 2);
    gctx.fill();
    for (let oy = -12; oy <= 12; oy++) {
      for (let ox = -12; ox <= 12; ox++) {
        const d2 = ox * ox + oy * oy;
        if (d2 <= 144) {
          const px = Math.max(0, Math.min(grW - 1, bx + ox));
          const py = Math.max(0, Math.min(grH - 1, 128 + oy));
          const idx = py * grW + px;
          grHeight[idx] = Math.min(1, 0.86 + (1 - d2 / 144) * 0.14);
          grRough[idx] = 0.4;
          grMetal[idx] = 0.84;
        }
      }
    }
  }
  const guardrailMap = register(grCanvas, true);
  const guardrailNormal = register(heightfieldToNormalCanvas(grHeight, grW, grH, 3.8, true), false);
  const guardrailRoughness = register(makeGrayscaleCanvas(grRough, grW, grH), false);
  const guardrailMetalness = register(makeGrayscaleCanvas(grMetal, grW, grH), false);

  // --- 7. WEATHERED FORMWORK CONCRETE PBR (512x512) ---
  const ccS = 512;
  const concCanvas = document.createElement('canvas');
  concCanvas.width = ccS;
  concCanvas.height = ccS;
  const cctx = concCanvas.getContext('2d')!;
  const concImg = cctx.createImageData(ccS, ccS);
  const concHeight = new Float32Array(ccS * ccS);
  const concRough = new Float32Array(ccS * ccS);

  for (let y = 0; y < ccS; y += 2) {
    const ny = y / ccS;
    const mossBand = Math.max(0, (ny - 0.72) / 0.28);
    for (let x = 0; x < ccS; x += 2) {
      const n = tileableFbm2D(x / ccS, ny, 5, 4, 617);
      const pores = tileableFbm2D(x / ccS, ny, 28, 3, 653);
      const streak = tileableFbm2D(x / ccS, y / (ccS * 2), 10, 2, 701);
      const v = Math.max(32, Math.min(176, 76 + n * 48 - streak * 28 + (pores - 0.5) * 16));
      const hVal = Math.max(0, Math.min(1, 0.46 + n * 0.24 + pores * 0.28 - streak * 0.1));
      const rVal = Math.max(0.56, Math.min(0.96, 0.92 - streak * 0.24 + (pores - 0.5) * 0.08 + mossBand * 0.08));

      const rr = v * (1 - mossBand * 0.28) + 34 * (mossBand * 0.28);
      const gg = (v + 2) * (1 - mossBand * 0.16) + 54 * (mossBand * 0.16);
      const bb = (v + 6) * (1 - mossBand * 0.34) + 30 * (mossBand * 0.34);

      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const pIdx = (y + dy) * ccS + (x + dx);
          const idx = pIdx * 4;
          concImg.data[idx] = rr;
          concImg.data[idx + 1] = gg;
          concImg.data[idx + 2] = bb;
          concImg.data[idx + 3] = 255;
          concHeight[pIdx] = hVal;
          concRough[pIdx] = rVal;
        }
      }
    }
  }
  cctx.putImageData(concImg, 0, 0);
  // Recessed formwork seams in albedo & height
  cctx.strokeStyle = 'rgba(20,24,30,0.56)';
  cctx.lineWidth = 3;
  for (let y = 0; y <= ccS; y += 128) {
    cctx.beginPath();
    cctx.moveTo(0, y);
    cctx.lineTo(ccS, y);
    cctx.stroke();
    for (let x = 0; x < ccS; x++) {
      const py = Math.min(ccS - 1, y);
      concHeight[py * ccS + x] = 0.06;
      if (py + 1 < ccS) concHeight[(py + 1) * ccS + x] = 0.14;
      if (py + 2 < ccS) concHeight[(py + 2) * ccS + x] = 0.2;
    }
  }
  for (let x = 0; x <= ccS; x += 256) {
    cctx.beginPath();
    cctx.moveTo(x, 0);
    cctx.lineTo(x, ccS);
    cctx.stroke();
    for (let y = 0; y < ccS; y++) {
      const px = Math.min(ccS - 1, x);
      concHeight[y * ccS + px] = 0.06;
      if (px + 1 < ccS) concHeight[y * ccS + px + 1] = 0.14;
      if (px + 2 < ccS) concHeight[y * ccS + px + 2] = 0.2;
    }
  }
  // Formwork tie-rod cone holes with subtle rust drips
  for (let y = 64; y < ccS; y += 128) {
    for (let x = 64; x < ccS; x += 128) {
      const drip = cctx.createLinearGradient(x, y, x, y + 48);
      drip.addColorStop(0, 'rgba(72,44,24,0.42)');
      drip.addColorStop(1, 'rgba(72,44,24,0)');
      cctx.fillStyle = drip;
      cctx.fillRect(x - 4, y, 8, 48);
      cctx.fillStyle = 'rgba(18,20,24,0.72)';
      cctx.beginPath();
      cctx.arc(x, y, 5, 0, Math.PI * 2);
      cctx.fill();
      for (let oy = -5; oy <= 5; oy++) {
        for (let ox = -5; ox <= 5; ox++) {
          if (ox * ox + oy * oy <= 25) {
            concHeight[(y + oy) * ccS + (x + ox)] = 0.04;
          }
        }
      }
    }
  }
  const concreteMap = register(concCanvas, true, 2, 1);
  const concreteNormal = register(heightfieldToNormalCanvas(concHeight, ccS, ccS, 3.4, true), false, 2, 1);
  const concreteRoughness = register(makeGrayscaleCanvas(concRough, ccS, ccS), false, 2, 1);

  // --- 8. MOSSY JAPANESE GRANITE STONE PBR (toro lanterns & boulders, 256x256) ---
  const stS = 256;
  const stCanvas = document.createElement('canvas');
  stCanvas.width = stS;
  stCanvas.height = stS;
  const stCtx = stCanvas.getContext('2d')!;
  const stImg = stCtx.createImageData(stS, stS);
  const stHeight = new Float32Array(stS * stS);
  const stRough = new Float32Array(stS * stS);

  for (let y = 0; y < stS; y += 2) {
    for (let x = 0; x < stS; x += 2) {
      const u = x / stS;
      const v = y / stS;
      const speck = tileableFbm2D(u, v, 20, 3, 733);
      const macro = tileableFbm2D(u, v, 5, 3, 761);
      const moss = smoothstep(0.58, 0.82, domainWarpTileable2D(u, v, 3, 0.2, 797));
      const base = 98 + macro * 42 + (speck - 0.5) * 44;
      const rr = base * (1 - moss * 0.58) + 46 * (moss * 0.58);
      const gg = (base + 2) * (1 - moss * 0.42) + 74 * (moss * 0.42);
      const bb = (base + 4) * (1 - moss * 0.65) + 38 * (moss * 0.65);

      const hVal = Math.max(0, Math.min(1, speck * 0.58 + macro * 0.42));
      const rVal = Math.max(0.72, Math.min(0.98, 0.82 + moss * 0.14 + (1 - speck) * 0.08));

      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const pIdx = (y + dy) * stS + (x + dx);
          const idx = pIdx * 4;
          stImg.data[idx] = rr;
          stImg.data[idx + 1] = gg;
          stImg.data[idx + 2] = bb;
          stImg.data[idx + 3] = 255;
          stHeight[pIdx] = hVal;
          stRough[pIdx] = rVal;
        }
      }
    }
  }
  stCtx.putImageData(stImg, 0, 0);
  const stoneMap = register(stCanvas, true);
  const stoneNormal = register(heightfieldToNormalCanvas(stHeight, stS, stS, 3.2, true), false);
  const stoneRoughness = register(makeGrayscaleCanvas(stRough, stS, stS), false);

  // --- 9. TORII VERMILION LACQUERED WOOD PBR (128x256) ---
  const twW = 128;
  const twH = 256;
  const twCanvas = document.createElement('canvas');
  twCanvas.width = twW;
  twCanvas.height = twH;
  const twCtx = twCanvas.getContext('2d')!;
  const twImg = twCtx.createImageData(twW, twH);
  const twHeight = new Float32Array(twW * twH);
  const twRough = new Float32Array(twW * twH);

  for (let y = 0; y < twH; y += 2) {
    for (let x = 0; x < twW; x += 2) {
      const n = tileableFbm2D(x / twW, y / twH, 8, 3, 911);
      const r = Math.max(95, Math.min(220, 168 + (n - 0.5) * 72));
      const g = Math.max(12, Math.min(72, 34 + (n - 0.5) * 28));
      const b = Math.max(10, Math.min(54, 24 + (n - 0.5) * 20));
      const hVal = Math.max(0, Math.min(1, n));
      // Lacquered wood: slightly glossy ridges, rougher pores
      const rVal = Math.max(0.32, Math.min(0.66, 0.36 + (1 - n) * 0.28));
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const pIdx = (y + dy) * twW + (x + dx);
          const idx = pIdx * 4;
          twImg.data[idx] = r;
          twImg.data[idx + 1] = g;
          twImg.data[idx + 2] = b;
          twImg.data[idx + 3] = 255;
          twHeight[pIdx] = hVal;
          twRough[pIdx] = rVal;
        }
      }
    }
  }
  twCtx.putImageData(twImg, 0, 0);
  const toriiWoodMap = register(twCanvas, true, 1, 2);
  const toriiWoodNormal = register(heightfieldToNormalCanvas(twHeight, twW, twH, 2.2, true), false, 1, 2);
  const toriiWoodRoughness = register(makeGrayscaleCanvas(twRough, twW, twH), false, 1, 2);

  // --- 10. SUGI CEDAR BARK PBR (128x256 seamless) ---
  const bkW = 128;
  const bkH = 256;
  const bkCanvas = document.createElement('canvas');
  bkCanvas.width = bkW;
  bkCanvas.height = bkH;
  const bkCtx = bkCanvas.getContext('2d')!;
  const bkImg = bkCtx.createImageData(bkW, bkH);
  const bkHeight = new Float32Array(bkW * bkH);
  const bkRough = new Float32Array(bkW * bkH);

  for (let y = 0; y < bkH; y += 2) {
    for (let x = 0; x < bkW; x += 2) {
      const furrow = tileableFbm2D(x / bkW, y / bkH, 10, 4, 977);
      const v = Math.max(20, Math.min(112, 32 + furrow * 64));
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const pIdx = (y + dy) * bkW + (x + dx);
          const idx = pIdx * 4;
          bkImg.data[idx] = v + 14;
          bkImg.data[idx + 1] = v;
          bkImg.data[idx + 2] = Math.max(12, v - 8);
          bkImg.data[idx + 3] = 255;
          bkHeight[pIdx] = furrow;
          bkRough[pIdx] = 0.86 + (1 - furrow) * 0.12;
        }
      }
    }
  }
  bkCtx.putImageData(bkImg, 0, 0);
  const barkMap = register(bkCanvas, true, 1, 2);
  const barkNormal = register(heightfieldToNormalCanvas(bkHeight, bkW, bkH, 3.8, true), false, 1, 2);
  const barkRoughness = register(makeGrayscaleCanvas(bkRough, bkW, bkH), false, 1, 2);

  // --- 11. BRUSHED METAL MICRO-NORMAL (rims, exhausts, intercooler) ---
  const bmS = 128;
  const bmHeight = new Float32Array(bmS * bmS);
  const bmRng = mulberry32(2025);
  for (let y = 0; y < bmS; y++) {
    const rowBias = (bmRng() - 0.5) * 0.45;
    for (let x = 0; x < bmS; x++) {
      bmHeight[y * bmS + x] = 0.5 + rowBias + (tileableFbm2D(x / bmS, y / bmS, 2, 2, 881) - 0.5) * 0.3;
    }
  }
  const brushedMetalNormal = register(heightfieldToNormalCanvas(bmHeight, bmS, bmS, 1.5, true), false, 2, 2);

  // --- 11B. AUTOMOTIVE PERFORATED LEATHER PBR (seats, dash, steering wheel) ---
  const ltS = 256;
  const ltCanvas = document.createElement('canvas');
  ltCanvas.width = ltS;
  ltCanvas.height = ltS;
  const ltCtx = ltCanvas.getContext('2d')!;
  const ltImg = ltCtx.createImageData(ltS, ltS);
  const ltHeight = new Float32Array(ltS * ltS);
  const ltRough = new Float32Array(ltS * ltS);
  const ltRng = mulberry32(5519);
  for (let y = 0; y < ltS; y++) {
    for (let x = 0; x < ltS; x++) {
      const i = y * ltS + x;
      const cellX = ((x % 8) - 4) / 4;
      const cellY = ((y % 8) - 4) / 4;
      const d = Math.hypot(cellX, cellY);
      const grain = 0.5 + 0.5 * Math.sin(x * 0.72 + Math.sin(y * 0.41) * 1.6) * Math.cos(y * 0.68);
      const pore = d < 0.28 ? 0.18 : 1.0;
      const v = Math.max(16, Math.min(48, (24 + grain * 14 + (ltRng() - 0.5) * 4) * (pore < 1 ? 0.55 : 1)));
      ltImg.data[i * 4] = v + 2;
      ltImg.data[i * 4 + 1] = v;
      ltImg.data[i * 4 + 2] = v + 2;
      ltImg.data[i * 4 + 3] = 255;
      ltHeight[i] = Math.max(0, Math.min(1, (0.45 + grain * 0.4) * pore));
      ltRough[i] = pore < 1 ? 0.88 : 0.48 + (1 - grain) * 0.18;
    }
  }
  ltCtx.putImageData(ltImg, 0, 0);
  const leatherMap = register(ltCanvas, true, 3, 3);
  const leatherNormal = register(heightfieldToNormalCanvas(ltHeight, ltS, ltS, 1.8, true), false, 3, 3);
  const leatherRoughness = register(makeGrayscaleCanvas(ltRough, ltS, ltS), false, 3, 3);

  // --- 11C. ILLUMINATED COCKPIT INSTRUMENT CLUSTER (256x128) ---
  const dgCanvas = document.createElement('canvas');
  dgCanvas.width = 256;
  dgCanvas.height = 128;
  const dgCtx = dgCanvas.getContext('2d')!;
  dgCtx.fillStyle = '#07090d';
  dgCtx.fillRect(0, 0, 256, 128);
  for (const [cx, r, accent] of [
    [68, 42, '#f59e0b'],
    [146, 46, '#38bdf8'],
    [214, 28, '#ef4444'],
  ] as [number, number, string][]) {
    dgCtx.strokeStyle = 'rgba(226,232,240,0.45)';
    dgCtx.lineWidth = 3;
    dgCtx.beginPath();
    dgCtx.arc(cx, 66, r, Math.PI * 0.72, Math.PI * 2.28);
    dgCtx.stroke();
    dgCtx.strokeStyle = accent;
    dgCtx.lineWidth = 4;
    dgCtx.beginPath();
    dgCtx.arc(cx, 66, r - 6, Math.PI * 1.65, Math.PI * 2.22);
    dgCtx.stroke();
    // Glowing needle
    dgCtx.strokeStyle = '#ff3b30';
    dgCtx.lineWidth = 3;
    dgCtx.beginPath();
    dgCtx.moveTo(cx, 66);
    dgCtx.lineTo(cx + Math.cos(Math.PI * 1.25) * (r - 10), 66 + Math.sin(Math.PI * 1.25) * (r - 10));
    dgCtx.stroke();
  }
  const dashGaugeMap = register(dgCanvas, true, 1, 1, true);

  // --- 12. BILLOWING SMOKE PUFF SPRITE ---
  const smCanvas = document.createElement('canvas');
  smCanvas.width = 128;
  smCanvas.height = 128;
  const smCtx = smCanvas.getContext('2d')!;
  const smImg = smCtx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const dx = (x - 64) / 60;
      const dy = (y - 64) / 60;
      const dist = Math.hypot(dx, dy);
      const radial = Math.max(0, 1 - smoothstep(0.18, 0.98, dist));
      const cloud = domainWarpTileable2D(x / 128, y / 128, 3, 0.28, 821);
      const alpha = Math.max(0, Math.min(1, radial * (0.48 + cloud * 0.78)));
      const shade = 212 + cloud * 40;
      const idx = (y * 128 + x) * 4;
      smImg.data[idx] = shade;
      smImg.data[idx + 1] = shade + 2;
      smImg.data[idx + 2] = Math.min(255, shade + 6);
      smImg.data[idx + 3] = Math.round(alpha * alpha * 235);
    }
  }
  smCtx.putImageData(smImg, 0, 0);
  const smokeSprite = register(smCanvas, true, 1, 1, true);

  // --- 13. SPARK / FLAME SPRITE ---
  const spCanvas = document.createElement('canvas');
  spCanvas.width = 64;
  spCanvas.height = 64;
  const spCtx = spCanvas.getContext('2d')!;
  const spg = spCtx.createRadialGradient(32, 32, 1, 32, 32, 30);
  spg.addColorStop(0, 'rgba(255,255,235,1)');
  spg.addColorStop(0.35, 'rgba(255,195,70,0.9)');
  spg.addColorStop(0.75, 'rgba(255,95,20,0.35)');
  spg.addColorStop(1, 'rgba(255,40,0,0)');
  spCtx.fillStyle = spg;
  spCtx.fillRect(0, 0, 64, 64);
  const sparkSprite = register(spCanvas, true, 1, 1, true);

  // --- 14. SAKURA PETAL SPRITE ---
  const skCanvas = document.createElement('canvas');
  skCanvas.width = 64;
  skCanvas.height = 64;
  const skCtx = skCanvas.getContext('2d')!;
  const skg = skCtx.createRadialGradient(32, 26, 2, 32, 32, 28);
  skg.addColorStop(0, '#ffeef3');
  skg.addColorStop(0.6, '#f9b3cb');
  skg.addColorStop(1, '#e87ca3');
  skCtx.fillStyle = skg;
  skCtx.beginPath();
  skCtx.moveTo(32, 56);
  skCtx.bezierCurveTo(8, 38, 6, 12, 24, 10);
  skCtx.quadraticCurveTo(32, 20, 40, 10);
  skCtx.bezierCurveTo(58, 12, 56, 38, 32, 56);
  skCtx.fill();
  const sakuraSprite = register(skCanvas, true, 1, 1, true);

  // --- 15. SOFT CONTACT SHADOW ---
  const csCanvas = document.createElement('canvas');
  csCanvas.width = 256;
  csCanvas.height = 256;
  const csCtx = csCanvas.getContext('2d')!;
  const csg = csCtx.createRadialGradient(128, 128, 18, 128, 128, 124);
  csg.addColorStop(0, 'rgba(0,0,0,0.92)');
  csg.addColorStop(0.55, 'rgba(0,0,0,0.62)');
  csg.addColorStop(0.85, 'rgba(0,0,0,0.18)');
  csg.addColorStop(1, 'rgba(0,0,0,0)');
  csCtx.fillStyle = csg;
  csCtx.fillRect(0, 0, 256, 256);
  const contactShadow = register(csCanvas, true, 1, 1, true);

  // --- 15B. CRISP PER-TIRE GROUND CONTACT AO PATCH ---
  const tpCanvas = document.createElement('canvas');
  tpCanvas.width = 128;
  tpCanvas.height = 128;
  const tpCtx = tpCanvas.getContext('2d')!;
  const tpg = tpCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  tpg.addColorStop(0, 'rgba(0,0,0,0.94)');
  tpg.addColorStop(0.55, 'rgba(0,0,0,0.58)');
  tpg.addColorStop(1, 'rgba(0,0,0,0)');
  tpCtx.fillStyle = tpg;
  tpCtx.fillRect(0, 0, 128, 128);
  const tireContactPatch = register(tpCanvas, true, 1, 1, true);

  // --- 16. UNDERGLOW GLOW TEXTURE ---
  const ugCanvas = document.createElement('canvas');
  ugCanvas.width = 256;
  ugCanvas.height = 256;
  const ugCtx = ugCanvas.getContext('2d')!;
  const ugg = ugCtx.createRadialGradient(128, 128, 22, 128, 128, 124);
  ugg.addColorStop(0, 'rgba(255,255,255,0.92)');
  ugg.addColorStop(0.45, 'rgba(255,255,255,0.48)');
  ugg.addColorStop(0.78, 'rgba(255,255,255,0.12)');
  ugg.addColorStop(1, 'rgba(255,255,255,0)');
  ugCtx.fillStyle = ugg;
  ugCtx.fillRect(0, 0, 256, 256);
  const underglowTexture = register(ugCanvas, true, 1, 1, true);

  // --- 17. JAPANESE LICENSE PLATE ---
  const lpCanvas = document.createElement('canvas');
  lpCanvas.width = 256;
  lpCanvas.height = 128;
  const lpCtx = lpCanvas.getContext('2d')!;
  lpCtx.fillStyle = '#f1f3f0';
  lpCtx.fillRect(0, 0, 256, 128);
  lpCtx.strokeStyle = '#1f4d36';
  lpCtx.lineWidth = 6;
  lpCtx.strokeRect(4, 4, 248, 120);
  lpCtx.fillStyle = '#144c2e';
  lpCtx.font = 'bold 28px sans-serif';
  lpCtx.textAlign = 'center';
  lpCtx.fillText('品川 301', 128, 42);
  lpCtx.font = 'bold 62px monospace';
  lpCtx.fillText('77-86', 128, 102);
  const licensePlate = register(lpCanvas, true, 1, 1, true);

  // --- 18. JAPANESE CORNER CHEVRON SIGN ---
  const chCanvas = document.createElement('canvas');
  chCanvas.width = 256;
  chCanvas.height = 128;
  const chCtx = chCanvas.getContext('2d')!;
  chCtx.fillStyle = '#181a20';
  chCtx.fillRect(0, 0, 256, 128);
  chCtx.fillStyle = '#f5a600';
  chCtx.beginPath();
  chCtx.moveTo(42, 64);
  chCtx.lineTo(120, 12);
  chCtx.lineTo(168, 12);
  chCtx.lineTo(90, 64);
  chCtx.lineTo(168, 116);
  chCtx.lineTo(120, 116);
  chCtx.closePath();
  chCtx.fill();
  chCtx.beginPath();
  chCtx.moveTo(132, 64);
  chCtx.lineTo(210, 12);
  chCtx.lineTo(246, 12);
  chCtx.lineTo(168, 64);
  chCtx.lineTo(246, 116);
  chCtx.lineTo(210, 116);
  chCtx.closePath();
  chCtx.fill();
  const chevronSign = register(chCanvas, true, 1, 1, true);

  return {
    asphaltMap,
    asphaltNormal,
    asphaltRoughness,
    asphaltAO,
    carbonMap,
    carbonNormal,
    carbonRoughness,
    tireTreadMap,
    tireTreadNormal,
    tireTreadRoughness,
    brakeDiscMap,
    brakeDiscNormal,
    brakeDiscRoughness,
    brakeDiscMetalness,
    terrainMap,
    terrainNormal,
    terrainRoughness,
    guardrailMap,
    guardrailNormal,
    guardrailRoughness,
    guardrailMetalness,
    concreteMap,
    concreteNormal,
    concreteRoughness,
    stoneMap,
    stoneNormal,
    stoneRoughness,
    toriiWoodMap,
    toriiWoodNormal,
    toriiWoodRoughness,
    barkMap,
    barkNormal,
    barkRoughness,
    brushedMetalNormal,
    leatherMap,
    leatherNormal,
    leatherRoughness,
    dashGaugeMap,
    smokeSprite,
    sparkSprite,
    sakuraSprite,
    contactShadow,
    tireContactPatch,
    underglowTexture,
    licensePlate,
    chevronSign,
    disposeAll: () => {
      for (const t of allTextures) t.dispose();
    },
  };
}
