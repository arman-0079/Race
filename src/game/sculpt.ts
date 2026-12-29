import * as THREE from 'three';

/**
 * Smooth SDF surface-nets sculptor (ported from make-it-realistic kit `sculpt.js`).
 * Generates watertight, outward-facing closed meshes with surface-snapped vertices
 * and analytic gradient normals — zero voxel stair-stepping, zero external dependencies.
 */

export const clamp = (x: number, a = 0, b = 1): number => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const len = Math.hypot;

export const smin = (a: number, b: number, k: number): number => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k);
  return mix(b, a, h) - k * h * (1 - h);
};

export const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);

/** Rounded axis-aligned box SDF with half-extents (a, b, c) and corner radius r */
export const rbox = (
  x: number,
  y: number,
  z: number,
  a: number,
  b: number,
  c: number,
  r: number
): number => {
  const X = Math.abs(x) - a + r;
  const Y = Math.abs(y) - b + r;
  const Z = Math.abs(z) - c + r;
  return (
    len(Math.max(X, 0), Math.max(Y, 0), Math.max(Z, 0)) +
    Math.min(Math.max(X, Math.max(Y, Z)), 0) -
    r
  );
};

/** Tapered capsule SDF from point A to B with endpoint radii ra, rb */
export const caps = (
  x: number,
  y: number,
  z: number,
  A: readonly [number, number, number],
  B: readonly [number, number, number],
  ra: number,
  rb: number
): number => {
  const X = B[0] - A[0];
  const Y = B[1] - A[1];
  const Z = B[2] - A[2];
  const p = x - A[0];
  const q = y - A[1];
  const s = z - A[2];
  const denom = X * X + Y * Y + Z * Z;
  const h = denom > 1e-9 ? clamp((p * X + q * Y + s * Z) / denom) : 0;
  return len(p - X * h, q - Y * h, s - Z * h) - mix(ra, rb, h);
};

/** Smooth ellipsoid SDF with semi-axes (a, b, c) */
export const ell = (x: number, y: number, z: number, a: number, b: number, c: number): number => {
  const k = len(x / a, y / b, z / c);
  const g = len(x / (a * a), y / (b * b), z / (c * c));
  return g < 1e-9 ? -Math.min(a, b, c) : (k * (k - 1)) / g;
};

export type SdfFn = (x: number, y: number, z: number) => number;

const EDGES: readonly [readonly [number, number, number], readonly [number, number, number]][] = (() => {
  const list: [readonly [number, number, number], readonly [number, number, number]][] = [];
  for (let a = 0; a < 8; a++) {
    for (const b of [1, 2, 4]) {
      if (!(a & b)) {
        list.push([
          [a & 1, (a >> 1) & 1, (a >> 2) & 1],
          [(a | b) & 1, ((a | b) >> 1) & 1, ((a | b) >> 2) & 1],
        ]);
      }
    }
  }
  return list;
})();

/**
 * Extracts a smooth closed surface-nets BufferGeometry from an SDF.
 * Uses coarse block skipping for ~10x faster build times and 2 Gauss-Newton
 * projection passes so vertices hug the true mathematical zero-isosurface.
 */
export function sculpt(
  sdf: SdfFn,
  lo: readonly [number, number, number],
  hi: readonly [number, number, number],
  cell: number
): THREE.BufferGeometry {
  const X = Math.ceil((hi[0] - lo[0]) / cell) + 1;
  const Y = Math.ceil((hi[1] - lo[1]) / cell) + 1;
  const Z = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const V = new Float32Array(X * Y * Z);
  const at = (i: number, j: number, k: number) => i + X * (j + Y * k);

  // Coarse block skip with conservative safety margin for non-unit-gradient SDFs (e.g. scaled ellipsoids)
  const B = 6;
  const R = B * cell * 1.9;
  for (let K = 0; K < Z; K += B) {
    for (let Q = 0; Q < Y; Q += B) {
      for (let U = 0; U < X; U += B) {
        const m = sdf(
          lo[0] + (U + B * 0.5) * cell,
          lo[1] + (Q + B * 0.5) * cell,
          lo[2] + (K + B * 0.5) * cell
        );
        const far = Math.abs(m) > R;
        const kEnd = Math.min(K + B, Z);
        const jEnd = Math.min(Q + B, Y);
        const iEnd = Math.min(U + B, X);
        for (let k = K; k < kEnd; k++) {
          const pz = lo[2] + k * cell;
          for (let j = Q; j < jEnd; j++) {
            const py = lo[1] + j * cell;
            for (let i = U; i < iEnd; i++) {
              V[at(i, j, k)] = far ? m : sdf(lo[0] + i * cell, py, pz);
            }
          }
        }
      }
    }
  }

  const id = new Int32Array(X * Y * Z);
  id.fill(-1);
  const P: number[] = [];
  const I: number[] = [];

  for (let k = 0; k < Z - 1; k++) {
    for (let j = 0; j < Y - 1; j++) {
      for (let i = 0; i < X - 1; i++) {
        const o = at(i, j, k);
        const q0 = V[o] < 0;
        if (
          q0 === V[o + 1] < 0 &&
          q0 === V[o + X] < 0 &&
          q0 === V[o + X + 1] < 0 &&
          q0 === V[o + X * Y] < 0 &&
          q0 === V[o + X * Y + 1] < 0 &&
          q0 === V[o + X * Y + X] < 0 &&
          q0 === V[o + X * Y + X + 1] < 0
        ) {
          continue;
        }
        let c = 0;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (let e = 0; e < EDGES.length; e++) {
          const [a, b] = EDGES[e];
          const p = V[at(i + a[0], j + a[1], k + a[2])];
          const q = V[at(i + b[0], j + b[1], k + b[2])];
          if ((p < 0) !== (q < 0)) {
            const denom = p - q;
            const t = Math.abs(denom) > 1e-8 ? p / denom : 0.5;
            sx += mix(a[0], b[0], t);
            sy += mix(a[1], b[1], t);
            sz += mix(a[2], b[2], t);
            c++;
          }
        }
        if (c > 0) {
          id[o] = P.length / 3;
          P.push(
            lo[0] + (i + sx / c) * cell,
            lo[1] + (j + sy / c) * cell,
            lo[2] + (k + sz / c) * cell
          );
        }
      }
    }
  }

  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) I.push(a, b, c, a, c, d);
    else I.push(a, c, b, a, d, c);
  };

  for (let k = 1; k < Z - 1; k++) {
    for (let j = 1; j < Y - 1; j++) {
      for (let i = 1; i < X - 1; i++) {
        const s = V[at(i, j, k)] < 0;
        if (s !== V[at(i + 1, j, k)] < 0) {
          quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], s);
        }
        if (s !== V[at(i, j + 1, k)] < 0) {
          quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], s);
        }
        if (s !== V[at(i, j, k + 1)] < 0) {
          quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], s);
        }
      }
    }
  }

  const N = new Float32Array(P.length);
  const eps = cell * 0.35;
  for (let q = 0; q < P.length; q += 3) {
    for (let r = 0; r < 3; r++) {
      const x = P[q];
      const y = P[q + 1];
      const z = P[q + 2];
      let a = sdf(x + eps, y, z) - sdf(x - eps, y, z);
      let b = sdf(x, y + eps, z) - sdf(x, y - eps, z);
      let c = sdf(x, y, z + eps) - sdf(x, y, z - eps);
      const l = len(a, b, c) || 1;
      a /= l;
      b /= l;
      c /= l;
      if (r < 2) {
        const d = clamp(sdf(x, y, z), -cell * 0.5, cell * 0.5);
        P[q] -= a * d;
        P[q + 1] -= b * d;
        P[q + 2] -= c * d;
      } else {
        N[q] = a;
        N[q + 1] = b;
        N[q + 2] = c;
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}
