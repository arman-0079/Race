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

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  tireTreadMap: THREE.CanvasTexture;
  brakeDiscMap: THREE.CanvasTexture;
  terrainMap: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  guardrailMap: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  smokeSprite: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
  sakuraSprite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  underglowTexture: THREE.CanvasTexture;
  licensePlate: THREE.CanvasTexture;
  chevronSign: THREE.CanvasTexture;
  toriiWoodMap: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  disposeAll: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const allTextures: THREE.CanvasTexture[] = [];

  const register = (tex: THREE.CanvasTexture, isColor: boolean, repeatX = 1, repeatY = 1) => {
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = Math.min(8, maxAnisotropy);
    tex.needsUpdate = true;
    allTextures.push(tex);
    return tex;
  };

  // 1. ASPHALT ROAD (1024x1024) — realistic Japanese mountain pass tarmac
  const aspW = 512;
  const aspH = 512;
  const aspCanvas = document.createElement('canvas');
  aspCanvas.width = aspW;
  aspCanvas.height = aspH;
  const actx = aspCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = aspW;
  roughCanvas.height = aspH;
  const rctx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = aspW;
  bumpCanvas.height = aspH;
  const bctx = bumpCanvas.getContext('2d')!;

  const rng = mulberry32(4242);

  // Base tarmac generated with seamless multi-octave fBm + domain-warped damp puddles
  const aspImg = actx.createImageData(aspW, aspH);
  const rImg = rctx.createImageData(aspW, aspH);
  const bImg = bctx.createImageData(aspW, aspH);
  const aspData = aspImg.data;
  const rData = rImg.data;
  const bData = bImg.data;
  const stride = 2; // 2x2 pixel block keeps generation crisp & instant on boot

  for (let y = 0; y < aspH; y += stride) {
    const v = y / aspH;
    for (let x = 0; x < aspW; x += stride) {
      const u = x / aspW;
      const macro = tileableFbm2D(u, v, 4, 3, 17);
      const grain = tileableFbm2D(u, v, 24, 3, 53);
      const puddle = domainWarpTileable2D(u, v, 3, 0.22, 91);
      const wetMask = smoothstep(0.56, 0.72, puddle);

      const microJitter = (rng() - 0.5) * 14;
      const baseV = 26 + macro * 18 + grain * 18 + microJitter - wetMask * 14;
      const rr = Math.max(10, Math.min(82, baseV));
      const gg = Math.max(11, Math.min(85, baseV + 2));
      const bb = Math.max(14, Math.min(92, baseV + 6));

      // Damp puddles have dramatically lower roughness so they reflect twilight sky & lamps!
      const roughV = Math.max(24, Math.min(240, (195 - macro * 35 + (grain - 0.5) * 32) * (1 - wetMask * 0.82)));
      const bumpV = Math.max(15, Math.min(245, 95 + grain * 115 + (macro - 0.5) * 45));

      for (let dy = 0; dy < stride; dy++) {
        for (let dx = 0; dx < stride; dx++) {
          const idx = ((y + dy) * aspW + (x + dx)) * 4;
          aspData[idx] = rr;
          aspData[idx + 1] = gg;
          aspData[idx + 2] = bb;
          aspData[idx + 3] = 255;

          rData[idx] = rData[idx + 1] = rData[idx + 2] = roughV;
          rData[idx + 3] = 255;

          bData[idx] = bData[idx + 1] = bData[idx + 2] = bumpV;
          bData[idx + 3] = 255;
        }
      }
    }
  }
  actx.putImageData(aspImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  // Polished tire track wear lines along the two lanes
  const drawTrackBand = (cx: number, width: number, alpha: number) => {
    const g = actx.createLinearGradient(cx - width, 0, cx + width, 0);
    g.addColorStop(0, 'rgba(10,12,16,0)');
    g.addColorStop(0.5, `rgba(10,12,16,${alpha})`);
    g.addColorStop(1, 'rgba(10,12,16,0)');
    actx.fillStyle = g;
    actx.fillRect(cx - width, 0, width * 2, aspH);

    // Lower roughness in tire grooves (slight damp sheen!)
    const rg = rctx.createLinearGradient(cx - width, 0, cx + width, 0);
    rg.addColorStop(0, 'rgba(90,90,90,0)');
    rg.addColorStop(0.5, 'rgba(55,55,55,0.68)');
    rg.addColorStop(1, 'rgba(90,90,90,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(cx - width, 0, width * 2, aspH);
  };
  drawTrackBand(aspW * 0.25, 42, 0.34);
  drawTrackBand(aspW * 0.37, 36, 0.26);
  drawTrackBand(aspW * 0.63, 36, 0.26);
  drawTrackBand(aspW * 0.75, 42, 0.34);

  // Japanese red-white / weathered asphalt shoulder curbing stripes
  const stripeW = 24;
  for (let y = 0; y < aspH; y += 64) {
    const isRed = (y / 64) % 2 === 0;
    actx.fillStyle = isRed ? '#b6282e' : '#d8dce2';
    actx.fillRect(0, y, stripeW, 64);
    actx.fillRect(aspW - stripeW, y, stripeW, 64);
  }
  // Subtle wear over curbs
  actx.fillStyle = 'rgba(20,24,30,0.22)';
  actx.fillRect(0, 0, stripeW, aspH);
  actx.fillRect(aspW - stripeW, 0, stripeW, aspH);

  // Crisp white shoulder lines
  actx.fillStyle = 'rgba(235,238,242,0.88)';
  actx.fillRect(stripeW + 8, 0, 7, aspH);
  actx.fillRect(aspW - stripeW - 15, 0, 7, aspH);

  // Double yellow Japanese mountain pass center line (slightly weathered)
  actx.fillStyle = 'rgba(240,178,34,0.92)';
  actx.fillRect(aspW / 2 - 9, 0, 6, aspH);
  actx.fillRect(aspW / 2 + 3, 0, 6, aspH);

  // Subtle dashed lane rumble ticks along edges
  actx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let y = 0; y < aspH; y += 32) {
    actx.fillRect(stripeW + 20, y, 4, 14);
    actx.fillRect(aspW - stripeW - 24, y, 4, 14);
  }

  const asphaltMap = register(new THREE.CanvasTexture(aspCanvas), true, 1, 1);
  const asphaltRoughness = register(new THREE.CanvasTexture(roughCanvas), false, 1, 1);
  const asphaltBump = register(new THREE.CanvasTexture(bumpCanvas), false, 1, 1);

  // 2. CARBON FIBER WEAVE (256x256)
  const cfCanvas = document.createElement('canvas');
  cfCanvas.width = 128;
  cfCanvas.height = 128;
  const cfCtx = cfCanvas.getContext('2d')!;
  const cfBumpCanvas = document.createElement('canvas');
  cfBumpCanvas.width = 128;
  cfBumpCanvas.height = 128;
  const cfbCtx = cfBumpCanvas.getContext('2d')!;

  cfCtx.fillStyle = '#121418';
  cfCtx.fillRect(0, 0, 128, 128);
  cfbCtx.fillStyle = '#404040';
  cfbCtx.fillRect(0, 0, 128, 128);

  const cell = 8;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const diag = ((x / cell) + (y / cell)) % 2 === 0;
      const grad = diag
        ? cfCtx.createLinearGradient(x, y, x + cell, y + cell)
        : cfCtx.createLinearGradient(x + cell, y, x, y + cell);
      grad.addColorStop(0, diag ? '#2b303a' : '#16191f');
      grad.addColorStop(0.5, diag ? '#3c4352' : '#232833');
      grad.addColorStop(1, '#101216');
      cfCtx.fillStyle = grad;
      cfCtx.fillRect(x, y, cell, cell);

      cfbCtx.fillStyle = diag ? '#d8d8d8' : '#707070';
      cfbCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }
  const carbonMap = register(new THREE.CanvasTexture(cfCanvas), true, 4, 4);
  const carbonBump = register(new THREE.CanvasTexture(cfBumpCanvas), false, 4, 4);

  // 3. TIRE TREAD (256x256)
  const trCanvas = document.createElement('canvas');
  trCanvas.width = 256;
  trCanvas.height = 256;
  const trCtx = trCanvas.getContext('2d')!;
  trCtx.fillStyle = '#1b1d22';
  trCtx.fillRect(0, 0, 256, 256);
  trCtx.fillStyle = '#0d0e11';
  // Circumferential grooves
  for (const gx of [46, 98, 158, 210]) {
    trCtx.fillRect(gx, 0, 8, 256);
  }
  // Angled siping blocks
  trCtx.strokeStyle = '#0b0c0f';
  trCtx.lineWidth = 4;
  for (let y = -32; y < 288; y += 22) {
    trCtx.beginPath();
    trCtx.moveTo(0, y);
    trCtx.lineTo(128, y + 18);
    trCtx.lineTo(256, y);
    trCtx.stroke();
  }
  const tireTreadMap = register(new THREE.CanvasTexture(trCanvas), true, 1, 3);

  // 4. BRAKE DISC (cross-drilled metallic rotor)
  const bdCanvas = document.createElement('canvas');
  bdCanvas.width = 256;
  bdCanvas.height = 256;
  const bdCtx = bdCanvas.getContext('2d')!;
  bdCtx.fillStyle = '#22262e';
  bdCtx.fillRect(0, 0, 256, 256);
  const bdGrad = bdCtx.createRadialGradient(128, 128, 36, 128, 128, 122);
  bdGrad.addColorStop(0, '#3a3f48');
  bdGrad.addColorStop(0.35, '#8c94a0');
  bdGrad.addColorStop(0.85, '#b6bec9');
  bdGrad.addColorStop(1, '#585f6a');
  bdCtx.fillStyle = bdGrad;
  bdCtx.beginPath();
  bdCtx.arc(128, 128, 120, 0, Math.PI * 2);
  bdCtx.fill();
  // Cross-drilled holes & slots
  bdCtx.fillStyle = '#1b1e24';
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    for (const r of [68, 86, 102]) {
      bdCtx.beginPath();
      bdCtx.arc(128 + Math.cos(ang + r * 0.008) * r, 128 + Math.sin(ang + r * 0.008) * r, 3.2, 0, Math.PI * 2);
      bdCtx.fill();
    }
  }
  const brakeDiscMap = register(new THREE.CanvasTexture(bdCanvas), true, 1, 1);

  // 5. TERRAIN (seamless tileable fBm volcanic basalt, moss & forest floor)
  const terCanvas = document.createElement('canvas');
  terCanvas.width = 256;
  terCanvas.height = 256;
  const tctx = terCanvas.getContext('2d')!;
  const tbCanvas = document.createElement('canvas');
  tbCanvas.width = 256;
  tbCanvas.height = 256;
  const tbctx = tbCanvas.getContext('2d')!;
  const trng = mulberry32(9911);

  const terImg = tctx.createImageData(256, 256);
  const tbImg = tbctx.createImageData(256, 256);
  for (let y = 0; y < 256; y += 2) {
    const v = y / 256;
    for (let x = 0; x < 256; x += 2) {
      const u = x / 256;
      const n1 = tileableFbm2D(u, v, 4, 4, 303);
      const n2 = domainWarpTileable2D(u, v, 3, 0.18, 409);
      const mossMask = smoothstep(0.32, 0.68, n2);
      const rockMask = smoothstep(0.55, 0.85, n1);

      // Blend forest floor humus -> mossy green -> volcanic basalt gray
      let r = 46 + n1 * 24;
      let g = 42 + n1 * 22;
      let b = 34 + n1 * 18;
      r = r * (1 - mossMask) + (32 + n1 * 26) * mossMask;
      g = g * (1 - mossMask) + (56 + n1 * 34) * mossMask;
      b = b * (1 - mossMask) + (28 + n1 * 20) * mossMask;
      r = r * (1 - rockMask * 0.7) + (62 + n2 * 28) * (rockMask * 0.7);
      g = g * (1 - rockMask * 0.7) + (65 + n2 * 28) * (rockMask * 0.7);
      b = b * (1 - rockMask * 0.7) + (62 + n2 * 26) * (rockMask * 0.7);

      const bv = Math.max(0, Math.min(255, Math.round(n1 * 185 + n2 * 65)));
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const idx = ((y + dy) * 256 + (x + dx)) * 4;
          terImg.data[idx] = r;
          terImg.data[idx + 1] = g;
          terImg.data[idx + 2] = b;
          terImg.data[idx + 3] = 255;
          tbImg.data[idx] = tbImg.data[idx + 1] = tbImg.data[idx + 2] = bv;
          tbImg.data[idx + 3] = 255;
        }
      }
    }
  }
  tctx.putImageData(terImg, 0, 0);
  tbctx.putImageData(tbImg, 0, 0);
  const terrainMap = register(new THREE.CanvasTexture(terCanvas), true, 34, 34);
  const terrainBump = register(new THREE.CanvasTexture(tbCanvas), false, 34, 34);

  // 6. GUARDRAIL W-BEAM METAL
  const grCanvas = document.createElement('canvas');
  grCanvas.width = 256;
  grCanvas.height = 128;
  const gctx = grCanvas.getContext('2d')!;
  const gg = gctx.createLinearGradient(0, 0, 0, 128);
  gg.addColorStop(0, '#9aa2ad');
  gg.addColorStop(0.22, '#dce2ea');
  gg.addColorStop(0.5, '#6d7580');
  gg.addColorStop(0.78, '#d4dbe4');
  gg.addColorStop(1, '#78818c');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, 256, 128);
  // Subtle grime + reflectors
  gctx.fillStyle = 'rgba(20,22,26,0.12)';
  for (let i = 0; i < 40; i++) {
    gctx.fillRect(trng() * 256, trng() * 128, 12 + trng() * 28, 2 + trng() * 4);
  }
  // Bolt heads
  gctx.fillStyle = '#484f59';
  for (const bx of [32, 128, 224]) {
    gctx.beginPath();
    gctx.arc(bx, 64, 5, 0, Math.PI * 2);
    gctx.fill();
  }
  const guardrailMap = register(new THREE.CanvasTexture(grCanvas), true, 1, 1);

  // 7. WEATHERED CONCRETE (tunnel & retaining walls with fBm staining)
  const concCanvas = document.createElement('canvas');
  concCanvas.width = 256;
  concCanvas.height = 256;
  const cctx = concCanvas.getContext('2d')!;
  const concImg = cctx.createImageData(256, 256);
  for (let y = 0; y < 256; y += 2) {
    for (let x = 0; x < 256; x += 2) {
      const n = tileableFbm2D(x / 256, y / 256, 4, 4, 617);
      const streak = tileableFbm2D(x / 256, y / 512, 8, 2, 701);
      const v = Math.max(40, Math.min(165, 72 + n * 48 - streak * 24));
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const idx = ((y + dy) * 256 + (x + dx)) * 4;
          concImg.data[idx] = v;
          concImg.data[idx + 1] = v + 2;
          concImg.data[idx + 2] = v + 6;
          concImg.data[idx + 3] = 255;
        }
      }
    }
  }
  cctx.putImageData(concImg, 0, 0);
  // Formwork panel seams
  cctx.strokeStyle = 'rgba(26,30,36,0.48)';
  cctx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 64) {
    cctx.beginPath();
    cctx.moveTo(0, y);
    cctx.lineTo(256, y);
    cctx.stroke();
  }
  for (let x = 0; x <= 256; x += 128) {
    cctx.beginPath();
    cctx.moveTo(x, 0);
    cctx.lineTo(x, 256);
    cctx.stroke();
  }
  const concreteMap = register(new THREE.CanvasTexture(concCanvas), true, 2, 1);

  // 8. BILLOWING SMOKE PUFF SPRITE (domain-warped organic cloud noise)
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
  const smokeSprite = register(new THREE.CanvasTexture(smCanvas), true, 1, 1);
  smokeSprite.wrapS = smokeSprite.wrapT = THREE.ClampToEdgeWrapping;

  // 9. SPARK / FLAME SPRITE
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
  const sparkSprite = register(new THREE.CanvasTexture(spCanvas), true, 1, 1);
  sparkSprite.wrapS = sparkSprite.wrapT = THREE.ClampToEdgeWrapping;

  // 10. SAKURA PETAL SPRITE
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
  const sakuraSprite = register(new THREE.CanvasTexture(skCanvas), true, 1, 1);
  sakuraSprite.wrapS = sakuraSprite.wrapT = THREE.ClampToEdgeWrapping;

  // 11. SOFT CONTACT SHADOW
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
  const contactShadow = register(new THREE.CanvasTexture(csCanvas), true, 1, 1);
  contactShadow.wrapS = contactShadow.wrapT = THREE.ClampToEdgeWrapping;

  // 12. UNDERGLOW GLOW TEXTURE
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
  const underglowTexture = register(new THREE.CanvasTexture(ugCanvas), true, 1, 1);
  underglowTexture.wrapS = underglowTexture.wrapT = THREE.ClampToEdgeWrapping;

  // 13. JAPANESE LICENSE PLATE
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
  const licensePlate = register(new THREE.CanvasTexture(lpCanvas), true, 1, 1);
  licensePlate.wrapS = licensePlate.wrapT = THREE.ClampToEdgeWrapping;

  // 14. JAPANESE CORNER CHEVRON SIGN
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
  const chevronSign = register(new THREE.CanvasTexture(chCanvas), true, 1, 1);
  chevronSign.wrapS = chevronSign.wrapT = THREE.ClampToEdgeWrapping;

  // 15. TORII VERMILION WOOD (stretched procedural fBm grain)
  const twCanvas = document.createElement('canvas');
  twCanvas.width = 128;
  twCanvas.height = 256;
  const twCtx = twCanvas.getContext('2d')!;
  const twImg = twCtx.createImageData(128, 256);
  for (let y = 0; y < 256; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const n = tileableFbm2D(x / 64, y / 512, 8, 3, 911);
      const r = Math.max(95, Math.min(220, 165 + (n - 0.5) * 72));
      const g = Math.max(12, Math.min(72, 34 + (n - 0.5) * 28));
      const b = Math.max(10, Math.min(54, 24 + (n - 0.5) * 20));
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const idx = ((y + dy) * 128 + (x + dx)) * 4;
          twImg.data[idx] = r;
          twImg.data[idx + 1] = g;
          twImg.data[idx + 2] = b;
          twImg.data[idx + 3] = 255;
        }
      }
    }
  }
  twCtx.putImageData(twImg, 0, 0);
  const toriiWoodMap = register(new THREE.CanvasTexture(twCanvas), true, 1, 2);

  // 16. TREE BARK (deep ridged procedural fBm bark furrows)
  const bkCanvas = document.createElement('canvas');
  bkCanvas.width = 128;
  bkCanvas.height = 256;
  const bkCtx = bkCanvas.getContext('2d')!;
  const bkImg = bkCtx.createImageData(128, 256);
  for (let y = 0; y < 256; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const furrow = tileableFbm2D(x / 128, y / 1024, 12, 4, 977);
      const v = Math.max(20, Math.min(110, 32 + furrow * 62));
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const idx = ((y + dy) * 128 + (x + dx)) * 4;
          bkImg.data[idx] = v + 14;
          bkImg.data[idx + 1] = v;
          bkImg.data[idx + 2] = Math.max(12, v - 8);
          bkImg.data[idx + 3] = 255;
        }
      }
    }
  }
  bkCtx.putImageData(bkImg, 0, 0);
  const barkMap = register(new THREE.CanvasTexture(bkCanvas), true, 1, 2);

  return {
    asphaltMap,
    asphaltRoughness,
    asphaltBump,
    carbonMap,
    carbonBump,
    tireTreadMap,
    brakeDiscMap,
    terrainMap,
    terrainBump,
    guardrailMap,
    concreteMap,
    smokeSprite,
    sparkSprite,
    sakuraSprite,
    contactShadow,
    underglowTexture,
    licensePlate,
    chevronSign,
    toriiWoodMap,
    barkMap,
    disposeAll: () => {
      for (const t of allTextures) t.dispose();
    },
  };
}
