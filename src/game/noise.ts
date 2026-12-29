// Deterministic fast 2D procedural noise utilities (Value, Tileable fBm, Ridged, Domain Warp)

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function valueNoise2D(x: number, y: number, seed = 1): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);

  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

export function tileableNoise2D(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed = 1
): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const x0 = mod(ix, periodX);
  const x1 = mod(ix + 1, periodX);
  const y0 = mod(iy, periodY);
  const y1 = mod(iy + 1, periodY);

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);

  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

export function fbm2D(x: number, y: number, octaves = 4, seed = 1): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise2D(x * freq, y * freq, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return value / (norm || 1);
}

export function ridgedNoise2D(x: number, y: number, octaves = 4, seed = 7): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, y * freq, seed + i * 47);
    const ridge = 1 - Math.abs(n * 2 - 1);
    value += amp * ridge * ridge;
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return value / (norm || 1);
}

export function tileableFbm2D(
  u: number,
  v: number,
  basePeriod: number,
  octaves = 4,
  seed = 1
): number {
  let value = 0;
  let amp = 0.5;
  let period = Math.max(1, Math.round(basePeriod));
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * tileableNoise2D(u * period, v * period, period, period, seed + i * 53);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return value / (norm || 1);
}

export function domainWarpTileable2D(
  u: number,
  v: number,
  basePeriod: number,
  warpStrength = 0.14,
  seed = 11
): number {
  const qx = tileableFbm2D(u + 0.17, v + 0.31, basePeriod, 3, seed);
  const qy = tileableFbm2D(u + 0.73, v + 0.19, basePeriod, 3, seed + 101);
  return tileableFbm2D(u + (qx - 0.5) * warpStrength, v + (qy - 0.5) * warpStrength, basePeriod, 4, seed + 211);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
