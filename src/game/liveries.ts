import * as THREE from 'three';
import type { LiveryStyle, PaintFinish } from './types';
import { domainWarpTileable2D, smoothstep, tileableFbm2D } from './noise';

function drawForgedCarbonOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, baseColor: string) {
  ctx.save();
  ctx.fillStyle = '#0e1015';
  ctx.fillRect(0, 0, w, h);

  // Chopped forged carbon fiber shards driven by deterministic pseudo-random angles
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 680; i++) {
    const cx = rand() * w;
    const cy = rand() * h;
    const ang = rand() * Math.PI * 2;
    const sw = 12 + rand() * 28;
    const sh = 6 + rand() * 16;
    const shade = 16 + Math.floor(rand() * 48);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
    ctx.beginPath();
    ctx.moveTo(-sw * 0.5, -sh * 0.4);
    ctx.lineTo(sw * 0.45, -sh * 0.5);
    ctx.lineTo(sw * 0.5, sh * 0.35);
    ctx.lineTo(-sw * 0.42, sh * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // Subtle fBm specular sheen tint from chosen base paint color
  ctx.globalCompositeOperation = 'color';
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function drawCarbonOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.9) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const cell = 12;
  for (let y = 0; y < h; y += cell) {
    for (let x = 0; x < w; x += cell) {
      const diag = (x / cell + y / cell) % 2 === 0;
      const grad = diag
        ? ctx.createLinearGradient(x, y, x + cell, y + cell)
        : ctx.createLinearGradient(x + cell, y, x, y + cell);
      grad.addColorStop(0, diag ? '#323844' : '#181c23');
      grad.addColorStop(0.5, diag ? '#495163' : '#242a36');
      grad.addColorStop(1, '#101319');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cell, cell);
    }
  }
  ctx.restore();
}

function drawMetallicFlakes(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.14) {
  ctx.save();
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const bright = rand() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},${rand() * alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.restore();
}

export function createBodyLiveryTexture(
  baseColor: string,
  accentColor: string,
  finish: PaintFinish,
  livery: LiveryStyle,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const scale = 2;
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  // Base fill
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);

  if (finish === 'forged') {
    drawForgedCarbonOverlay(ctx, w, h, baseColor);
  } else if (finish === 'carbon') {
    drawCarbonOverlay(ctx, w, h, 0.92);
    // Tint carbon subtly with chosen paint hue
    ctx.save();
    ctx.globalCompositeOperation = 'color';
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  } else if (finish === 'metallic') {
    drawMetallicFlakes(ctx, w, h, 0.16);
  } else if (finish === 'satin') {
    // Subtle procedural brushed satin grain
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let y = 0; y < h; y += 3) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Livery graphics
  ctx.save();
  if (livery === 'camo') {
    // Domain-warped organic noise camo overlay
    const camImg = document.createElement('canvas');
    camImg.width = 128;
    camImg.height = 128;
    const camCtx = camImg.getContext('2d')!;
    const img = camCtx.createImageData(128, 128);
    const ac = new THREE.Color(accentColor);
    const ar = Math.round(ac.r * 255);
    const ag = Math.round(ac.g * 255);
    const ab = Math.round(ac.b * 255);

    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const n = domainWarpTileable2D(x / 128, y / 128, 3, 0.32, 513);
        const hi = tileableFbm2D(x / 128, y / 128, 6, 2, 709);
        const idx = (y * 128 + x) * 4;
        if (n > 0.62) {
          img.data[idx] = ar;
          img.data[idx + 1] = ag;
          img.data[idx + 2] = ab;
          img.data[idx + 3] = Math.round(smoothstep(0.61, 0.64, n) * 235);
        } else if (n < 0.38) {
          const dark = Math.round(18 + hi * 28);
          img.data[idx] = dark;
          img.data[idx + 1] = dark + 2;
          img.data[idx + 2] = dark + 6;
          img.data[idx + 3] = Math.round(smoothstep(0.39, 0.36, n) * 215);
        } else {
          img.data[idx + 3] = 0;
        }
      }
    }
    camCtx.putImageData(img, 0, 0);
    ctx.drawImage(camImg, 0, 0, w, h);
  } else if (livery === 'stripes') {
    ctx.fillStyle = accentColor;
    ctx.fillRect(w * 0.38, 0, w * 0.095, h);
    ctx.fillRect(w * 0.525, 0, w * 0.095, h);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(w * 0.365, 0, w * 0.008, h);
    ctx.fillRect(w * 0.627, 0, w * 0.008, h);
  } else if (livery === 'rising_sun') {
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.fillStyle = accentColor;
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      const a1 = a0 + Math.PI / 16;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, w * 0.85, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.stroke();
  } else if (livery === 'fuji_split') {
    // Diagonal sharp race split with geometric mountain peak motif
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.56);
    ctx.lineTo(w, h * 0.34);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Clean razor pinstripe divider
    ctx.strokeStyle = '#f5b800';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.56);
    ctx.lineTo(w, h * 0.34);
    ctx.stroke();

    // Subtle peak graphic
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.beginPath();
    ctx.moveTo(w * 0.16, h * 0.72);
    ctx.lineTo(w * 0.34, h * 0.48);
    ctx.lineTo(w * 0.52, h * 0.72);
    ctx.closePath();
    ctx.fill();
  } else if (livery === 'sakura') {
    // Flowing diagonal wind ribbon + crisp cherry blossoms
    const grad = ctx.createLinearGradient(0, h, w, 0);
    grad.addColorStop(0, accentColor);
    grad.addColorStop(0.6, accentColor);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.65);
    ctx.bezierCurveTo(w * 0.35, h * 0.45, w * 0.65, h * 0.75, w, h * 0.2);
    ctx.lineTo(w, h * 0.5);
    ctx.bezierCurveTo(w * 0.65, h * 0.92, w * 0.3, h * 0.68, 0, h * 0.95);
    ctx.closePath();
    ctx.fill();

    ctx.globalAlpha = 0.95;
    const petals = [
      [110, 340, 20, 0.3], [160, 290, 14, -0.5], [220, 320, 22, 1.0],
      [285, 250, 16, 0.8], [345, 210, 24, -0.2], [410, 165, 18, 0.6],
      [90, 220, 14, 1.2], [430, 285, 15, -0.9], [260, 150, 17, 0.4],
    ];
    for (const [px, py, r, rot] of petals) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.fillStyle = '#ffe4ec';
      for (let k = 0; k < 5; k++) {
        ctx.rotate((Math.PI * 2) / 5);
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.55, r * 0.32, r * 0.52, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#d94d78';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (livery === 'drift_spec') {
    // Classic Japanese D1-style bold angular slashes + side number plate
    ctx.fillStyle = accentColor;
    const drawSlash = (ox: number, skew: number, width: number) => {
      ctx.beginPath();
      ctx.moveTo(ox, h);
      ctx.lineTo(ox + skew, 0);
      ctx.lineTo(ox + skew + width, 0);
      ctx.lineTo(ox + width, h);
      ctx.closePath();
      ctx.fill();
    };
    drawSlash(45, 140, 64);
    drawSlash(132, 140, 26);
    drawSlash(175, 140, 12);

    // Subtle Japanese touge kanji accent stamp
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = 'bold 46px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('峠', w * 0.78, h * 0.25);
    ctx.fillStyle = accentColor;
    ctx.fillRect(w * 0.64, h * 0.29, w * 0.28, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = 'bold 28px monospace';
    ctx.fillText('NO.86', w * 0.78, h * 0.36);
  }
  ctx.restore();

  // Subtle automotive surface imperfections: hair-thin clearcoat micro-scratches & swirl highlights
  ctx.save();
  let impSeed = 7077;
  const impRand = () => {
    impSeed = (impSeed * 16807) % 2147483647;
    return (impSeed - 1) / 2147483646;
  };
  ctx.strokeStyle = 'rgba(255,255,255,0.032)';
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 65; i++) {
    const sx = impRand() * w;
    const sy = impRand() * h;
    const r = 8 + impRand() * 22;
    const a0 = impRand() * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(sx, sy, r, a0, a0 + 0.6 + impRand() * 1.1);
    ctx.stroke();
  }
  // Subtle lower rocker-panel road grime & dust gradient (tactile real-world weight)
  const dustGrad = ctx.createLinearGradient(0, h * 0.72, 0, h);
  dustGrad.addColorStop(0, 'rgba(32, 28, 24, 0)');
  dustGrad.addColorStop(1, 'rgba(36, 30, 26, 0.16)');
  ctx.fillStyle = dustGrad;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);
  ctx.restore();

  // Crisp automotive panel shutlines & bevel seam lines for realism
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(16, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function getFinishMaterialProps(finish: PaintFinish): {
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
} {
  switch (finish) {
    case 'gloss':
      return { metalness: 0.36, roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.035 };
    case 'metallic':
      return { metalness: 0.76, roughness: 0.2, clearcoat: 1.0, clearcoatRoughness: 0.045 };
    case 'matte':
      return { metalness: 0.12, roughness: 0.74, clearcoat: 0.08, clearcoatRoughness: 0.6 };
    case 'carbon':
      return { metalness: 0.32, roughness: 0.32, clearcoat: 0.96, clearcoatRoughness: 0.08 };
    case 'forged':
      return { metalness: 0.46, roughness: 0.28, clearcoat: 0.98, clearcoatRoughness: 0.06 };
    case 'satin':
      return { metalness: 0.56, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 };
  }
}

/**
 * Generates finish-specific linear PBR normal & roughness maps for car bodywork
 * so forged carbon, twill weave, metallic flake, matte, satin, and gloss react
 * realistically to sunlight, tunnel strips, and sodium streetlamps while drifting.
 */
export function createBodyFinishPBRMaps(
  finish: PaintFinish,
  maxAnisotropy: number
): { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; clearcoatNormalMap: THREE.CanvasTexture } {
  const s = 256;
  const hBuf = new Float32Array(s * s);
  const rBuf = new Float32Array(s * s);
  const aniso = Math.max(1, Math.min(16, maxAnisotropy));

  let seed = finish === 'forged' ? 4242 : finish === 'metallic' ? 1337 : 9091;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  if (finish === 'forged') {
    const hCanvas = document.createElement('canvas');
    hCanvas.width = s;
    hCanvas.height = s;
    const hCtx = hCanvas.getContext('2d')!;
    const rCanvas = document.createElement('canvas');
    rCanvas.width = s;
    rCanvas.height = s;
    const rCtx = rCanvas.getContext('2d')!;

    hCtx.fillStyle = '#383838';
    hCtx.fillRect(0, 0, s, s);
    rCtx.fillStyle = '#5a5a5a';
    rCtx.fillRect(0, 0, s, s);

    for (let i = 0; i < 240; i++) {
      const cx = rand() * s;
      const cy = rand() * s;
      const ang = rand() * Math.PI * 2;
      const sw = 8 + rand() * 16;
      const sh = 4 + rand() * 10;
      const hv = 40 + Math.floor(rand() * 200);
      const rv = 40 + Math.floor(rand() * 115);

      const drawPoly = (ctx: CanvasRenderingContext2D, fill: string) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ang);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(-sw * 0.5, -sh * 0.4);
        ctx.lineTo(sw * 0.45, -sh * 0.5);
        ctx.lineTo(sw * 0.5, sh * 0.35);
        ctx.lineTo(-sw * 0.42, sh * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawPoly(hCtx, `rgb(${hv},${hv},${hv})`);
      drawPoly(rCtx, `rgb(${rv},${rv},${rv})`);
    }
    const hd = hCtx.getImageData(0, 0, s, s).data;
    const rd = rCtx.getImageData(0, 0, s, s).data;
    for (let i = 0; i < s * s; i++) {
      hBuf[i] = hd[i * 4] / 255;
      rBuf[i] = Math.max(0.14, Math.min(0.68, rd[i * 4] / 255));
    }
  } else if (finish === 'carbon') {
    const cell = 8;
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const diag = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
        const u = (x % cell) / cell;
        const v = (y % cell) / cell;
        const arc = diag
          ? Math.sin(u * Math.PI) * (0.65 + 0.35 * Math.sin(v * Math.PI))
          : Math.sin(v * Math.PI) * (0.5 + 0.25 * Math.sin(u * Math.PI));
        const idx = y * s + x;
        hBuf[idx] = diag ? 0.35 + arc * 0.65 : 0.15 + arc * 0.45;
        rBuf[idx] = diag ? 0.2 + (1 - arc) * 0.24 : 0.32 + (1 - arc) * 0.2;
      }
    }
  } else if (finish === 'metallic') {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const idx = y * s + x;
        const peel = tileableFbm2D(x / s, y / s, 10, 2, 311);
        const flake = rand() > 0.86 ? (rand() - 0.5) * 0.55 : 0;
        hBuf[idx] = Math.max(0, Math.min(1, 0.5 + (peel - 0.5) * 0.16 + flake));
        rBuf[idx] = Math.max(0.12, Math.min(0.42, 0.22 - Math.abs(flake) * 0.16 + (peel - 0.5) * 0.08));
      }
    }
  } else if (finish === 'satin') {
    for (let y = 0; y < s; y++) {
      const brush = (rand() - 0.5) * 0.35;
      for (let x = 0; x < s; x++) {
        const idx = y * s + x;
        const n = tileableFbm2D(x / s, y / s, 6, 2, 439);
        hBuf[idx] = Math.max(0, Math.min(1, 0.5 + brush * 0.45 + (n - 0.5) * 0.15));
        rBuf[idx] = Math.max(0.32, Math.min(0.56, 0.44 + brush * 0.12));
      }
    }
  } else if (finish === 'matte') {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const idx = y * s + x;
        const grain = (rand() - 0.5) * 0.24;
        hBuf[idx] = 0.5 + grain;
        rBuf[idx] = Math.max(0.62, Math.min(0.88, 0.74 + grain * 0.2));
      }
    }
  } else {
    // Automotive gloss: ultra-subtle micro orange-peel normal variation
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const idx = y * s + x;
        const peel = tileableFbm2D(x / s, y / s, 8, 2, 277);
        hBuf[idx] = 0.5 + (peel - 0.5) * 0.08;
        rBuf[idx] = 0.16 + (peel - 0.5) * 0.04;
      }
    }
  }

  // Sobel height -> OpenGL tangent-space normal map (+Y green channel for CanvasTexture.flipY=true)
  const nCanvas = document.createElement('canvas');
  nCanvas.width = s;
  nCanvas.height = s;
  const nCtx = nCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(s, s);
  const strength =
    finish === 'carbon' ? 2.6 : finish === 'forged' ? 1.85 : finish === 'metallic' ? 0.9 : finish === 'satin' ? 0.85 : finish === 'matte' ? 0.6 : 0.34;

  const hAt = (x: number, y: number) => hBuf[(((y % s) + s) % s) * s + (((x % s) + s) % s)];
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = (hAt(x + 1, y - 1) + 2 * hAt(x + 1, y) + hAt(x + 1, y + 1) - (hAt(x - 1, y - 1) + 2 * hAt(x - 1, y) + hAt(x - 1, y + 1))) * strength;
      const dy = (hAt(x - 1, y + 1) + 2 * hAt(x, y + 1) + hAt(x + 1, y + 1) - (hAt(x - 1, y - 1) + 2 * hAt(x, y - 1) + hAt(x + 1, y - 1))) * strength;
      const inv = 1 / Math.hypot(-dx, dy, 1);
      const i = (y * s + x) * 4;
      nImg.data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      nImg.data[i + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      nImg.data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nImg.data[i + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  // Subtle clearcoat orange-peel + micro-swirl normal map for photorealistic curved reflections
  const ccS = 128;
  const ccBuf = new Float32Array(ccS * ccS);
  for (let y = 0; y < ccS; y++) {
    for (let x = 0; x < ccS; x++) {
      const peel = tileableFbm2D(x / ccS, y / ccS, 8, 2, 607);
      const fine = tileableFbm2D(x / ccS, y / ccS, 20, 1, 709);
      ccBuf[y * ccS + x] = 0.5 + (peel - 0.5) * 0.35 + (fine - 0.5) * 0.14;
    }
  }
  const ccCanvas = document.createElement('canvas');
  ccCanvas.width = ccS;
  ccCanvas.height = ccS;
  const ccCtx = ccCanvas.getContext('2d')!;
  const ccImg = ccCtx.createImageData(ccS, ccS);
  const ccAt = (x: number, y: number) => ccBuf[(((y % ccS) + ccS) % ccS) * ccS + (((x % ccS) + ccS) % ccS)];
  for (let y = 0; y < ccS; y++) {
    for (let x = 0; x < ccS; x++) {
      const dx = (ccAt(x + 1, y - 1) + 2 * ccAt(x + 1, y) + ccAt(x + 1, y + 1) - (ccAt(x - 1, y - 1) + 2 * ccAt(x - 1, y) + ccAt(x - 1, y + 1))) * 0.45;
      const dy = (ccAt(x - 1, y + 1) + 2 * ccAt(x, y + 1) + ccAt(x + 1, y + 1) - (ccAt(x - 1, y - 1) + 2 * ccAt(x, y - 1) + ccAt(x + 1, y - 1))) * 0.45;
      const inv = 1 / Math.hypot(-dx, dy, 1);
      const i = (y * ccS + x) * 4;
      ccImg.data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      ccImg.data[i + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      ccImg.data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      ccImg.data[i + 3] = 255;
    }
  }
  ccCtx.putImageData(ccImg, 0, 0);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = s;
  rCanvas.height = s;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(s, s);
  for (let i = 0; i < s * s; i++) {
    const v = Math.max(0, Math.min(255, Math.round(rBuf[i] * 255)));
    const idx = i * 4;
    rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = v;
    rImg.data[idx + 3] = 255;
  }
  rCtx.putImageData(rImg, 0, 0);

  const rep = finish === 'carbon' ? 4 : finish === 'forged' ? 3 : 2;
  const makeTex = (canvas: HTMLCanvasElement, repeatVal = rep) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatVal, repeatVal);
    t.anisotropy = aniso;
    t.needsUpdate = true;
    return t;
  };

  return {
    normalMap: makeTex(nCanvas),
    roughnessMap: makeTex(rCanvas),
    clearcoatNormalMap: makeTex(ccCanvas, 4),
  };
}
