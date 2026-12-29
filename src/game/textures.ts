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

      // Sobel gradients
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;

      let nx = -dx;
      let ny = -dy;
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
  // Decals & particle sprites
  smokeSprite: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
  sakuraSprite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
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

  // --- 1. ASPHALT ROAD PBR (512x512 seamless + puddles + curbs + paint relief) ---
  const aspW = 512;
  const aspH = 512;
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
      const wetMask = smoothstep(0.55, 0.71, puddle);
      // Hairline tar-sealed cracks
      const crackNoise = Math.abs(tileableFbm2D(u, v, 6, 3, 229) - 0.5);
      const crackMask = 1 - smoothstep(0.008, 0.022, crackNoise);

      const microJitter = (rng() - 0.5) * 12;
      const baseV = 28 + macro * 18 + grain * 18 + grit * 9 + microJitter - wetMask * 14 - crackMask * 14;
      const rr = Math.max(10, Math.min(88, baseV));
      const gg = Math.max(11, Math.min(90, baseV + 2));
      const bb = Math.max(14, Math.min(98, baseV + 6));

      // Wet puddles drop roughness drastically for crisp sky & streetlamp reflections
      const dryRough = 0.84 - macro * 0.12 + (grain - 0.5) * 0.14 - (grit > 0.72 ? 0.16 : 0);
      const rVal = Math.max(0.08, Math.min(0.96, dryRough * (1 - wetMask * 0.82) + crackMask * 0.12));
      const hVal = Math.max(0, Math.min(1, 0.42 + grain * 0.32 + grit * 0.22 + (macro - 0.5) * 0.16 - wetMask * 0.12 - crackMask * 0.38));
      const aoVal = Math.max(0.45, Math.min(1, 0.94 - crackMask * 0.42 - (1 - grain) * 0.14));

      for (let dy = 0; dy < stride; dy++) {
        for (let dx = 0; dx < stride; dx++) {
          const px = x + dx;
          const py = y + dy;
          const pIdx = py * aspW + px;
          const idx = pIdx * 4;
          aspData[idx] = rr;
          aspData[idx + 1] = gg;
          aspData[idx + 2] = bb;
          aspData[idx + 3] = 255;
          aspHeight[pIdx] = hVal;
          aspRough[pIdx] = rVal;
          aspAO[pIdx] = aoVal;
        }
      }
    }
  }
  actx.putImageData(aspImg, 0, 0);

  // Polished tire-track wear bands (darkened albedo + smoother sheen)
  const drawTrackBand = (cx: number, width: number, alpha: number) => {
    const g = actx.createLinearGradient(cx - width, 0, cx + width, 0);
    g.addColorStop(0, 'rgba(8,10,14,0)');
    g.addColorStop(0.5, `rgba(8,10,14,${alpha})`);
    g.addColorStop(1, 'rgba(8,10,14,0)');
    actx.fillStyle = g;
    actx.fillRect(cx - width, 0, width * 2, aspH);

    for (let x = Math.max(0, Math.floor(cx - width)); x < Math.min(aspW, Math.ceil(cx + width)); x++) {
      const f = 1 - Math.abs(x - cx) / width;
      const smoothFactor = f * f * 0.42;
      for (let y = 0; y < aspH; y++) {
        const pIdx = y * aspW + x;
        aspRough[pIdx] = Math.max(0.1, aspRough[pIdx] * (1 - smoothFactor));
        aspHeight[pIdx] = Math.max(0, aspHeight[pIdx] - f * 0.04);
      }
    }
  };
  drawTrackBand(aspW * 0.25, 42, 0.34);
  drawTrackBand(aspW * 0.37, 36, 0.26);
  drawTrackBand(aspW * 0.63, 36, 0.26);
  drawTrackBand(aspW * 0.75, 42, 0.34);

  // Red-white beveled Japanese shoulder curbing
  const stripeW = 24;
  for (let y = 0; y < aspH; y += 64) {
    const isRed = (y / 64) % 2 === 0;
    actx.fillStyle = isRed ? '#b6282e' : '#d8dce2';
    actx.fillRect(0, y, stripeW, 64);
    actx.fillRect(aspW - stripeW, y, stripeW, 64);

    // Beveled seam height + AO + slight sheen on painted curb blocks
    for (let dy = 0; dy < 64; dy++) {
      const py = y + dy;
      const joint = dy < 3 || dy > 61 ? 0.3 : 1;
      for (let dx = 0; dx < stripeW; dx++) {
        const bevel = Math.min(1, dx / 4, (stripeW - 1 - dx) / 4);
        const hBump = 0.24 * bevel * joint;
        const pL = py * aspW + dx;
        const pR = py * aspW + (aspW - 1 - dx);
        aspHeight[pL] = Math.min(1, aspHeight[pL] * 0.5 + 0.35 + hBump);
        aspHeight[pR] = Math.min(1, aspHeight[pR] * 0.5 + 0.35 + hBump);
        aspRough[pL] = 0.58;
        aspRough[pR] = 0.58;
        aspAO[pL] = joint < 1 ? 0.52 : 0.88;
        aspAO[pR] = joint < 1 ? 0.52 : 0.88;
      }
    }
  }
  actx.fillStyle = 'rgba(18,22,28,0.22)';
  actx.fillRect(0, 0, stripeW, aspH);
  actx.fillRect(aspW - stripeW, 0, stripeW, aspH);

  // Raised reflective white shoulder lines + double yellow center line
  const raisePaintRect = (x0: number, y0: number, rw: number, rh: number, color: string, rough: number) => {
    actx.fillStyle = color;
    actx.fillRect(x0, y0, rw, rh);
    for (let y = y0; y < Math.min(aspH, y0 + rh); y++) {
      for (let x = x0; x < Math.min(aspW, x0 + rw); x++) {
        const pIdx = y * aspW + x;
        aspHeight[pIdx] = Math.min(1, aspHeight[pIdx] + 0.14);
        aspRough[pIdx] = rough;
      }
    }
  };
  raisePaintRect(stripeW + 8, 0, 7, aspH, 'rgba(235,238,242,0.9)', 0.42);
  raisePaintRect(aspW - stripeW - 15, 0, 7, aspH, 'rgba(235,238,242,0.9)', 0.42);
  raisePaintRect(aspW / 2 - 9, 0, 6, aspH, 'rgba(240,178,34,0.94)', 0.4);
  raisePaintRect(aspW / 2 + 3, 0, 6, aspH, 'rgba(240,178,34,0.94)', 0.4);

  // Subtle dashed rumble ticks along shoulders
  for (let y = 0; y < aspH; y += 32) {
    raisePaintRect(stripeW + 20, y, 4, 14, 'rgba(255,255,255,0.2)', 0.5);
    raisePaintRect(aspW - stripeW - 24, y, 4, 14, 'rgba(255,255,255,0.2)', 0.5);
  }

  const asphaltMap = register(aspCanvas, true);
  const asphaltNormal = register(heightfieldToNormalCanvas(aspHeight, aspW, aspH, 2.4, true), false);
  const asphaltRoughness = register(makeGrayscaleCanvas(aspRough, aspW, aspH), false);
  const asphaltAO = register(makeGrayscaleCanvas(aspAO, aspW, aspH), false, 1, 1, false, 0);

  // --- 2. 2x2 TWILL CARBON FIBER WEAVE PBR (128x128) ---
  const cfS = 128;
  const cfCanvas = document.createElement('canvas');
  cfCanvas.width = cfS;
  cfCanvas.height = cfS;
  const cfCtx = cfCanvas.getContext('2d')!;
  const cfHeight = new Float32Array(cfS * cfS);
  const cfRough = new Float32Array(cfS * cfS);

  const cell = 8;
  for (let y = 0; y < cfS; y += cell) {
    for (let x = 0; x < cfS; x += cell) {
      const diag = (x / cell + y / cell) % 2 === 0;
      const grad = diag
        ? cfCtx.createLinearGradient(x, y, x + cell, y + cell)
        : cfCtx.createLinearGradient(x + cell, y, x, y + cell);
      grad.addColorStop(0, diag ? '#2c313b' : '#14171d');
      grad.addColorStop(0.5, diag ? '#485060' : '#262c38');
      grad.addColorStop(1, '#0e1015');
      cfCtx.fillStyle = grad;
      cfCtx.fillRect(x, y, cell, cell);

      for (let dy = 0; dy < cell; dy++) {
        for (let dx = 0; dx < cell; dx++) {
          const u = dx / cell;
          const v = dy / cell;
          const arc = diag ? Math.sin(u * Math.PI) * (0.65 + 0.35 * Math.sin(v * Math.PI)) : Math.sin(v * Math.PI) * (0.5 + 0.25 * Math.sin(u * Math.PI));
          const pIdx = (y + dy) * cfS + (x + dx);
          cfHeight[pIdx] = diag ? 0.35 + arc * 0.65 : 0.15 + arc * 0.45;
          // Fiber tops catch sharper sheen than dark epoxy resin valleys
          cfRough[pIdx] = diag ? 0.24 + (1 - arc) * 0.22 : 0.34 + (1 - arc) * 0.2;
        }
      }
    }
  }
  const carbonMap = register(cfCanvas, true, 4, 4);
  const carbonNormal = register(heightfieldToNormalCanvas(cfHeight, cfS, cfS, 2.8, true), false, 4, 4);
  const carbonRoughness = register(makeGrayscaleCanvas(cfRough, cfS, cfS), false, 4, 4);

  // --- 3. TIRE TREAD PBR (256x256) ---
  const trS = 256;
  const trCanvas = document.createElement('canvas');
  trCanvas.width = trS;
  trCanvas.height = trS;
  const trCtx = trCanvas.getContext('2d')!;
  const trHeightCanvas = document.createElement('canvas');
  trHeightCanvas.width = trS;
  trHeightCanvas.height = trS;
  const trhCtx = trHeightCanvas.getContext('2d')!;

  trCtx.fillStyle = '#1d1f24';
  trCtx.fillRect(0, 0, trS, trS);
  trhCtx.fillStyle = '#d4d4d4';
  trhCtx.fillRect(0, 0, trS, trS);

  trCtx.fillStyle = '#0c0d10';
  trhCtx.fillStyle = '#1c1c1c';
  for (const gx of [46, 98, 158, 210]) {
    trCtx.fillRect(gx, 0, 9, trS);
    trhCtx.fillRect(gx, 0, 9, trS);
  }
  trCtx.strokeStyle = '#0a0b0e';
  trCtx.lineWidth = 4.5;
  trhCtx.strokeStyle = '#202020';
  trhCtx.lineWidth = 5;
  for (let y = -32; y < 288; y += 22) {
    trCtx.beginPath();
    trCtx.moveTo(0, y);
    trCtx.lineTo(128, y + 18);
    trCtx.lineTo(256, y);
    trCtx.stroke();

    trhCtx.beginPath();
    trhCtx.moveTo(0, y);
    trhCtx.lineTo(128, y + 18);
    trhCtx.lineTo(256, y);
    trhCtx.stroke();
  }
  const trhImg = trhCtx.getImageData(0, 0, trS, trS).data;
  const trHeight = new Float32Array(trS * trS);
  const trRough = new Float32Array(trS * trS);
  for (let y = 0; y < trS; y++) {
    for (let x = 0; x < trS; x++) {
      const i = y * trS + x;
      const hVal = trhImg[i * 4] / 255;
      const rubberGrain = tileableFbm2D(x / trS, y / trS, 24, 2, 193);
      trHeight[i] = Math.max(0, Math.min(1, hVal * 0.85 + rubberGrain * 0.15));
      // Raised tread blocks slightly scuffed; deep channels stay super matte
      trRough[i] = hVal > 0.5 ? 0.78 + rubberGrain * 0.14 : 0.96;
    }
  }
  const tireTreadMap = register(trCanvas, true, 1, 3);
  const tireTreadNormal = register(heightfieldToNormalCanvas(trHeight, trS, trS, 3.2, true), false, 1, 3);
  const tireTreadRoughness = register(makeGrayscaleCanvas(trRough, trS, trS), false, 1, 3);

  // --- 4. BRAKE DISC PBR (cross-drilled brushed steel rotor) ---
  const bdS = 256;
  const bdCanvas = document.createElement('canvas');
  bdCanvas.width = bdS;
  bdCanvas.height = bdS;
  const bdCtx = bdCanvas.getContext('2d')!;
  const bdHeight = new Float32Array(bdS * bdS);
  const bdRough = new Float32Array(bdS * bdS);
  const bdMetal = new Float32Array(bdS * bdS);

  bdCtx.fillStyle = '#22262e';
  bdCtx.fillRect(0, 0, bdS, bdS);
  const bdGrad = bdCtx.createRadialGradient(128, 128, 36, 128, 128, 122);
  bdGrad.addColorStop(0, '#3a3f48');
  bdGrad.addColorStop(0.35, '#8c94a0');
  bdGrad.addColorStop(0.85, '#c2cad6');
  bdGrad.addColorStop(1, '#585f6a');
  bdCtx.fillStyle = bdGrad;
  bdCtx.beginPath();
  bdCtx.arc(128, 128, 120, 0, Math.PI * 2);
  bdCtx.fill();

  // Concentric lathe brush grooves in albedo/height/roughness/metalness
  for (let y = 0; y < bdS; y++) {
    for (let x = 0; x < bdS; x++) {
      const dx = x - 128;
      const dy = y - 128;
      const r = Math.hypot(dx, dy);
      const i = y * bdS + x;
      const ring = 0.5 + 0.5 * Math.sin(r * 2.15) * Math.cos(r * 0.43);
      if (r > 42 && r < 119) {
        bdHeight[i] = 0.65 + ring * 0.2;
        bdRough[i] = 0.18 + ring * 0.16;
        bdMetal[i] = 0.96;
      } else {
        bdHeight[i] = 0.42;
        bdRough[i] = 0.55;
        bdMetal[i] = 0.58;
      }
    }
  }
  // Cross-drilled ventilation holes & slots
  bdCtx.fillStyle = '#15181e';
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    for (const r of [66, 84, 102]) {
      const hx = 128 + Math.cos(ang + r * 0.008) * r;
      const hy = 128 + Math.sin(ang + r * 0.008) * r;
      bdCtx.beginPath();
      bdCtx.arc(hx, hy, 3.6, 0, Math.PI * 2);
      bdCtx.fill();

      const ihx = Math.round(hx);
      const ihy = Math.round(hy);
      for (let oy = -4; oy <= 4; oy++) {
        for (let ox = -4; ox <= 4; ox++) {
          if (ox * ox + oy * oy <= 14) {
            const px = Math.max(0, Math.min(bdS - 1, ihx + ox));
            const py = Math.max(0, Math.min(bdS - 1, ihy + oy));
            const idx = py * bdS + px;
            bdHeight[idx] = 0.05;
            bdRough[idx] = 0.92;
            bdMetal[idx] = 0.1;
          }
        }
      }
    }
  }
  const brakeDiscMap = register(bdCanvas, true, 1, 1, true);
  const brakeDiscNormal = register(heightfieldToNormalCanvas(bdHeight, bdS, bdS, 2.8, false), false, 1, 1, true);
  const brakeDiscRoughness = register(makeGrayscaleCanvas(bdRough, bdS, bdS), false, 1, 1, true);
  const brakeDiscMetalness = register(makeGrayscaleCanvas(bdMetal, bdS, bdS), false, 1, 1, true);

  // --- 5. TERRAIN PBR (256x256 seamless basalt, moss & humus) ---
  const terS = 256;
  const terCanvas = document.createElement('canvas');
  terCanvas.width = terS;
  terCanvas.height = terS;
  const tctx = terCanvas.getContext('2d')!;
  const terImg = tctx.createImageData(terS, terS);
  const terHeight = new Float32Array(terS * terS);
  const terRough = new Float32Array(terS * terS);

  for (let y = 0; y < terS; y += 2) {
    const v = y / terS;
    for (let x = 0; x < terS; x += 2) {
      const u = x / terS;
      const n1 = tileableFbm2D(u, v, 4, 4, 303);
      const n2 = domainWarpTileable2D(u, v, 3, 0.18, 409);
      const fine = tileableFbm2D(u, v, 18, 2, 509);
      const mossMask = smoothstep(0.32, 0.68, n2);
      const rockMask = smoothstep(0.55, 0.85, n1);

      let r = 46 + n1 * 24;
      let g = 42 + n1 * 22;
      let b = 34 + n1 * 18;
      r = r * (1 - mossMask) + (30 + n1 * 26) * mossMask;
      g = g * (1 - mossMask) + (58 + n1 * 34) * mossMask;
      b = b * (1 - mossMask) + (28 + n1 * 20) * mossMask;
      r = r * (1 - rockMask * 0.7) + (64 + n2 * 28) * (rockMask * 0.7);
      g = g * (1 - rockMask * 0.7) + (67 + n2 * 28) * (rockMask * 0.7);
      b = b * (1 - rockMask * 0.7) + (64 + n2 * 26) * (rockMask * 0.7);

      const hVal = Math.max(0, Math.min(1, n1 * 0.52 + n2 * 0.28 + fine * 0.2));
      // Basalt rock patches catch slightly sharper sky specular than velvety moss
      const rVal = Math.max(0.68, Math.min(0.98, 0.96 - rockMask * 0.24 + (fine - 0.5) * 0.08));

      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const pIdx = (y + dy) * terS + (x + dx);
          const idx = pIdx * 4;
          terImg.data[idx] = r;
          terImg.data[idx + 1] = g;
          terImg.data[idx + 2] = b;
          terImg.data[idx + 3] = 255;
          terHeight[pIdx] = hVal;
          terRough[pIdx] = rVal;
        }
      }
    }
  }
  tctx.putImageData(terImg, 0, 0);
  const terrainMap = register(terCanvas, true, 34, 34);
  const terrainNormal = register(heightfieldToNormalCanvas(terHeight, terS, terS, 3.4, true), false, 34, 34);
  const terrainRoughness = register(makeGrayscaleCanvas(terRough, terS, terS), false, 34, 34);

  // --- 6. GUARDRAIL W-BEAM GALVANIZED METAL PBR (256x128) ---
  const grW = 256;
  const grH = 128;
  const grCanvas = document.createElement('canvas');
  grCanvas.width = grW;
  grCanvas.height = grH;
  const gctx = grCanvas.getContext('2d')!;
  const trng = mulberry32(9911);

  const gg = gctx.createLinearGradient(0, 0, 0, grH);
  gg.addColorStop(0, '#9aa2ad');
  gg.addColorStop(0.22, '#dce2ea');
  gg.addColorStop(0.5, '#6d7580');
  gg.addColorStop(0.78, '#d4dbe4');
  gg.addColorStop(1, '#78818c');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, grW, grH);

  const grHeight = new Float32Array(grW * grH);
  const grRough = new Float32Array(grW * grH);
  const grMetal = new Float32Array(grW * grH);
  for (let y = 0; y < grH; y++) {
    const ny = y / grH;
    // W-beam corrugated profile: two horizontal crests + central valley
    const wProfile = 0.5 + 0.5 * Math.cos((ny - 0.25) * Math.PI * 4);
    for (let x = 0; x < grW; x++) {
      const i = y * grW + x;
      const grime = tileableFbm2D(x / grW, ny, 8, 2, 353);
      grHeight[i] = wProfile * 0.8 + grime * 0.1;
      grRough[i] = 0.26 + grime * 0.28;
      grMetal[i] = 0.88 - grime * 0.26;
    }
  }
  gctx.fillStyle = 'rgba(20,22,26,0.14)';
  for (let i = 0; i < 48; i++) {
    gctx.fillRect(trng() * grW, trng() * grH, 12 + trng() * 28, 2 + trng() * 4);
  }
  // Raised galvanized bolt heads
  gctx.fillStyle = '#484f59';
  for (const bx of [32, 128, 224]) {
    gctx.beginPath();
    gctx.arc(bx, 64, 5.5, 0, Math.PI * 2);
    gctx.fill();
    for (let oy = -6; oy <= 6; oy++) {
      for (let ox = -6; ox <= 6; ox++) {
        const d2 = ox * ox + oy * oy;
        if (d2 <= 32) {
          const px = Math.max(0, Math.min(grW - 1, bx + ox));
          const py = Math.max(0, Math.min(grH - 1, 64 + oy));
          const idx = py * grW + px;
          grHeight[idx] = Math.min(1, 0.88 + (1 - d2 / 36) * 0.12);
          grRough[idx] = 0.42;
          grMetal[idx] = 0.82;
        }
      }
    }
  }
  const guardrailMap = register(grCanvas, true);
  const guardrailNormal = register(heightfieldToNormalCanvas(grHeight, grW, grH, 3.6, true), false);
  const guardrailRoughness = register(makeGrayscaleCanvas(grRough, grW, grH), false);
  const guardrailMetalness = register(makeGrayscaleCanvas(grMetal, grW, grH), false);

  // --- 7. WEATHERED FORMWORK CONCRETE PBR (256x256) ---
  const ccS = 256;
  const concCanvas = document.createElement('canvas');
  concCanvas.width = ccS;
  concCanvas.height = ccS;
  const cctx = concCanvas.getContext('2d')!;
  const concImg = cctx.createImageData(ccS, ccS);
  const concHeight = new Float32Array(ccS * ccS);
  const concRough = new Float32Array(ccS * ccS);

  for (let y = 0; y < ccS; y += 2) {
    for (let x = 0; x < ccS; x += 2) {
      const n = tileableFbm2D(x / ccS, y / ccS, 4, 4, 617);
      const pores = tileableFbm2D(x / ccS, y / ccS, 24, 2, 653);
      const streak = tileableFbm2D(x / ccS, y / (ccS * 2), 8, 2, 701);
      const v = Math.max(36, Math.min(172, 74 + n * 48 - streak * 26 + (pores - 0.5) * 14));
      const hVal = Math.max(0, Math.min(1, 0.45 + n * 0.25 + pores * 0.26 - streak * 0.1));
      // Vertical rain-runoff streaks lower concrete roughness slightly
      const rVal = Math.max(0.6, Math.min(0.96, 0.92 - streak * 0.22 + (pores - 0.5) * 0.08));

      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const pIdx = (y + dy) * ccS + (x + dx);
          const idx = pIdx * 4;
          concImg.data[idx] = v;
          concImg.data[idx + 1] = v + 2;
          concImg.data[idx + 2] = v + 6;
          concImg.data[idx + 3] = 255;
          concHeight[pIdx] = hVal;
          concRough[pIdx] = rVal;
        }
      }
    }
  }
  cctx.putImageData(concImg, 0, 0);
  // Recessed formwork seams in albedo & height
  cctx.strokeStyle = 'rgba(22,26,32,0.52)';
  cctx.lineWidth = 2;
  for (let y = 0; y <= ccS; y += 64) {
    cctx.beginPath();
    cctx.moveTo(0, y);
    cctx.lineTo(ccS, y);
    cctx.stroke();
    for (let x = 0; x < ccS; x++) {
      const py = Math.min(ccS - 1, y);
      concHeight[py * ccS + x] = 0.08;
      if (py + 1 < ccS) concHeight[(py + 1) * ccS + x] = 0.16;
    }
  }
  for (let x = 0; x <= ccS; x += 128) {
    cctx.beginPath();
    cctx.moveTo(x, 0);
    cctx.lineTo(x, ccS);
    cctx.stroke();
    for (let y = 0; y < ccS; y++) {
      const px = Math.min(ccS - 1, x);
      concHeight[y * ccS + px] = 0.08;
      if (px + 1 < ccS) concHeight[y * ccS + px + 1] = 0.16;
    }
  }
  const concreteMap = register(concCanvas, true, 2, 1);
  const concreteNormal = register(heightfieldToNormalCanvas(concHeight, ccS, ccS, 3.0, true), false, 2, 1);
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
      const n = tileableFbm2D(x / 64, y / 512, 8, 3, 911);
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

  // --- 10. SUGI CEDAR BARK PBR (128x256) ---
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
      const furrow = tileableFbm2D(x / bkW, y / 1024, 12, 4, 977);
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
    smokeSprite,
    sparkSprite,
    sakuraSprite,
    contactShadow,
    underglowTexture,
    licensePlate,
    chevronSign,
    disposeAll: () => {
      for (const t of allTextures) t.dispose();
    },
  };
}
