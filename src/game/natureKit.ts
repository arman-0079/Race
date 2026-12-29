import * as THREE from 'three';

/**
 * Kit-inspired procedural botanical & geological geometry builders.
 * Zero external fetches, 100% offline-safe, instancing-ready, NaN-safe WebGL2 shaders.
 */

function mergeGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = list.map((g) => (g.index ? g.toNonIndexed() : g.clone()));
  let totalVerts = 0;
  for (const g of clean) totalVerts += g.attributes.position.count;

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  let offset = 0;

  for (const g of clean) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const t = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const i3 = (offset + i) * 3;
      const i2 = (offset + i) * 2;
      pos[i3] = p.getX(i);
      pos[i3 + 1] = p.getY(i);
      pos[i3 + 2] = p.getZ(i);
      norm[i3] = n.getX(i);
      norm[i3 + 1] = n.getY(i);
      norm[i3 + 2] = n.getZ(i);
      uv[i2] = t ? t.getX(i) : 0;
      uv[i2 + 1] = t ? t.getY(i) : 0;
    }
    offset += p.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

/**
 * Voronoi block/ledge/crack rock displacement (from make-it-realistic `rock()`).
 * Breaks smooth low-poly dodecahedrons into fractured basalt/granite boulders.
 */
export function displaceRockBlocks(
  geo: THREE.BufferGeometry,
  { size = 1.8, depth = 0.68, flat = 0.58, seed = 7 }: { size?: number; depth?: number; flat?: number; seed?: number } = {}
): THREE.BufferGeometry {
  const p = geo.attributes.position;
  const h = (a: number, b: number, c: number, k: number) => {
    const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + k * 53.3 + seed * 17.9) * 43758.5453;
    return v - Math.floor(v);
  };
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const N = geo.attributes.normal;
  const P = Float32Array.from(p.array);

  const blocks = (x: number, y: number, z: number, s: number) => {
    const X = x / s;
    const Y = y / (s * flat);
    const Z = z / s;
    const i = Math.floor(X);
    const j = Math.floor(Y);
    const k = Math.floor(Z);
    let d1 = 9;
    let d2 = 9;
    let v = 0;
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (let c = -1; c <= 1; c++) {
          const A = i + a;
          const B = j + b;
          const C = k + c;
          const rx = X - A - h(A, B, C, 1);
          const ry = Y - B - h(A, B, C, 2);
          const rz = Z - C - h(A, B, C, 3);
          const d = rx * rx + ry * ry + rz * rz;
          if (d < d1) {
            d2 = d1;
            d1 = d;
            v =
              h(A, B, C, 4) -
              0.5 +
              rx * (h(A, B, C, 5) - 0.5) * 0.5 -
              ry * (0.15 + h(A, B, C, 6) * 0.35) +
              rz * (h(A, B, C, 7) - 0.5) * 0.5;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
    }
    const e = Math.min(1, (Math.sqrt(d2) - Math.sqrt(d1)) * 5);
    return v * (0.35 + 0.65 * e) - 0.16 * (1 - e) * (1 - e);
  };

  for (let n = 0; n < p.count; n++) {
    const x = P[n * 3];
    const y = P[n * 3 + 1];
    const z = P[n * 3 + 2];
    const q =
      blocks(x, y, z, size) +
      0.34 * blocks(x + 31, y, z, size * 0.42) +
      0.13 * blocks(x, y + 17, z, size * 0.19);
    const g = depth * q;
    p.setXYZ(n, x + N.getX(n) * g, y + N.getY(n) * g * 0.65, z + N.getZ(n) * g);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an alpha-cutout botanical foliage card texture (painted twig + leaf/blossom cluster).
 * Gives trees real sky-showing ragged silhouettes instead of primitive spheres or cones.
 */
export function createBotanicalCardTexture(kind: 'sakura' | 'cedar'): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  let seed = kind === 'sakura' ? 31415 : 27182;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  if (kind === 'sakura') {
    // Subtle dark woody twig forks inside blossom cluster
    ctx.strokeStyle = 'rgba(54, 38, 32, 0.92)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.lineWidth = 5 - i * 0.5;
      ctx.beginPath();
      ctx.moveTo(size * 0.5 + (rnd() - 0.5) * 18, size * 0.88);
      ctx.quadraticCurveTo(
        size * (0.28 + rnd() * 0.44),
        size * (0.45 + rnd() * 0.25),
        size * (0.16 + rnd() * 0.68),
        size * (0.12 + rnd() * 0.45)
      );
      ctx.stroke();
    }

    // 26 layered 5-petal sakura blossoms clustered with real airy sky gaps
    for (let b = 0; b < 26; b++) {
      const ang = rnd() * Math.PI * 2;
      const rad = Math.pow(rnd(), 0.62) * (size * 0.36);
      const cx = size * 0.5 + Math.cos(ang) * rad;
      const cy = size * 0.48 + Math.sin(ang) * rad * 0.88;
      const pr = 11 + rnd() * 14;
      const baseRot = rnd() * Math.PI * 2;
      const light = 0.72 + rnd() * 0.26;
      const rCol = Math.round(248 * light);
      const gCol = Math.round((196 + rnd() * 32) * light);
      const bCol = Math.round((212 + rnd() * 28) * light);

      ctx.fillStyle = `rgb(${rCol},${gCol},${bCol})`;
      for (let p = 0; p < 5; p++) {
        const pa = baseRot + (p / 5) * Math.PI * 2;
        ctx.save();
        ctx.translate(cx + Math.cos(pa) * pr * 0.62, cy + Math.sin(pa) * pr * 0.62);
        ctx.rotate(pa);
        ctx.beginPath();
        ctx.ellipse(0, 0, pr * 0.68, pr * 0.44, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      // Subtle deeper rose center stamen dot
      ctx.fillStyle = `rgba(196, 98, 128, 0.9)`;
      ctx.beginPath();
      ctx.arc(cx, cy, pr * 0.24, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Japanese cedar (sugi) fan of drooping dark needle sprays
    ctx.strokeStyle = 'rgba(42, 30, 22, 0.92)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.1);
    ctx.lineTo(size * 0.5, size * 0.86);
    ctx.stroke();

    for (let i = 0; i < 42; i++) {
      const t = i / 41;
      const yBase = size * (0.14 + t * 0.72);
      const spread = Math.sin(t * Math.PI) * 0.85 + 0.18;
      for (const side of [-1, 1] as const) {
        const len = (24 + rnd() * 52) * spread;
        const drop = 14 + rnd() * 26;
        const shade = 0.68 + rnd() * 0.42;
        const r = Math.round(48 * shade);
        const g = Math.round(82 * shade);
        const b = Math.round(46 * shade);
        ctx.strokeStyle = `rgb(${r},${g},${b})`;
        ctx.lineWidth = 5 + rnd() * 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(size * 0.5, yBase);
        ctx.quadraticCurveTo(
          size * 0.5 + side * len * 0.55,
          yBase + drop * 0.25,
          size * 0.5 + side * len,
          yBase + drop
        );
        ctx.stroke();

        // Fine secondary needle tufts
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(size * 0.5 + side * len * 0.5, yBase + drop * 0.35);
        ctx.lineTo(size * 0.5 + side * len * 0.78, yBase + drop * 1.15);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Multi-branch forked Japanese cherry blossom trunk geometry (replaces straight pole).
 */
export function buildRealSakuraTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const mainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.3, 0),
    new THREE.Vector3(0.18, 1.8, -0.08),
    new THREE.Vector3(-0.08, 3.6, 0.14),
    new THREE.Vector3(0.06, 5.1, 0.02),
  ]);
  parts.push(new THREE.TubeGeometry(mainCurve, 8, 0.34, 7, false));

  // Taper main trunk base flair
  const flair = new THREE.CylinderGeometry(0.35, 0.62, 1.8, 7);
  flair.translate(0.05, 0.7, 0);
  parts.push(flair);

  // 4 sweeping gnarly primary branches reaching outward
  const bDefs: [THREE.Vector3, THREE.Vector3, THREE.Vector3, number][] = [
    [new THREE.Vector3(0, 3.1, 0.1), new THREE.Vector3(1.6, 4.4, 0.8), new THREE.Vector3(3.1, 5.3, 1.4), 0.16],
    [new THREE.Vector3(-0.05, 3.3, 0.1), new THREE.Vector3(-1.7, 4.6, -0.7), new THREE.Vector3(-3.2, 5.6, -1.2), 0.16],
    [new THREE.Vector3(0.04, 3.8, 0.05), new THREE.Vector3(-0.9, 5.0, 1.5), new THREE.Vector3(-1.8, 5.9, 2.7), 0.13],
    [new THREE.Vector3(0.06, 4.1, 0), new THREE.Vector3(1.1, 5.3, -1.4), new THREE.Vector3(2.0, 6.2, -2.5), 0.13],
  ];
  for (const [p0, p1, p2, r] of bDefs) {
    const c = new THREE.CatmullRomCurve3([p0, p1, p2]);
    parts.push(new THREE.TubeGeometry(c, 5, r, 5, false));
  }
  return mergeGeos(parts);
}

/**
 * Clustered crossed alpha-cutout blossom crown geometry with outward spherical normals
 * so the crown lights like a lush organic volume with sky peeking through.
 */
export function buildRealSakuraCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const centers: [number, number, number, number][] = [
    [0, 6.7, 0, 3.6],
    [2.7, 5.6, 1.2, 3.0],
    [-2.8, 5.8, -1.0, 3.1],
    [-1.6, 6.0, 2.4, 2.8],
    [1.8, 6.2, -2.2, 2.9],
    [0.4, 7.6, 0.3, 2.6],
    [2.2, 6.5, -0.5, 2.4],
    [-2.0, 6.4, 0.8, 2.5],
  ];

  const cardBase = new THREE.PlaneGeometry(1, 1);
  let seed = 9182;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (const [cx, cy, cz, sc] of centers) {
    // 3 crossed angled cards per clump = 24 cards total per tree (ultra fast instanced!)
    for (let k = 0; k < 3; k++) {
      const g = cardBase.clone();
      g.scale(sc * (0.95 + rnd() * 0.2), sc * (0.85 + rnd() * 0.2), 1);
      g.rotateX(-0.35 + (rnd() - 0.5) * 0.7);
      g.rotateY((k / 3) * Math.PI + (rnd() - 0.5) * 0.4);
      g.rotateZ((rnd() - 0.5) * 0.5);
      g.translate(cx + (rnd() - 0.5) * 0.4, cy + (rnd() - 0.5) * 0.35, cz + (rnd() - 0.5) * 0.4);
      parts.push(g);
    }
  }
  cardBase.dispose();

  const merged = mergeGeos(parts);
  // Point normals outward from crown center for silky volumetric daylight shading!
  const pos = merged.attributes.position;
  const norm = merged.attributes.normal;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3(0, 5.9, 0);
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(c).normalize();
    // Slight upward sky bias
    v.y = Math.max(-0.2, v.y + 0.35);
    v.normalize();
    norm.setXYZ(i, v.x, v.y, v.z);
  }
  norm.needsUpdate = true;
  return merged;
}

/**
 * Tapered straight Japanese cedar trunk geometry.
 */
export function buildRealCedarTrunkGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.14, 0.48, 13.0, 6);
  geo.translate(0, 6.2, 0);
  return geo;
}

/**
 * Multi-tier drooping Japanese cedar (sugi) bough crown made of layered alpha-cutout branch cards.
 * Replaces primitive single cones!
 */
export function buildRealCedarCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const cardBase = new THREE.PlaneGeometry(1, 1);
  const tiers = 7;
  let seed = 4421;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1); // 0 = bottom wide, 1 = top narrow
    const y = 3.2 + f * 9.8;
    const width = (1 - f * 0.72) * 6.4;
    const height = (1 - f * 0.5) * 3.8;
    const cardsInTier = f > 0.75 ? 2 : 3;
    for (let k = 0; k < cardsInTier; k++) {
      const g = cardBase.clone();
      g.scale(width * (0.9 + rnd() * 0.2), height, 1);
      g.rotateX(0.32); // droop slightly downward like real sugi boughs
      g.rotateY((k / cardsInTier) * Math.PI + t * 0.72 + rnd() * 0.25);
      g.translate(0, y, 0);
      parts.push(g);
    }
  }
  cardBase.dispose();

  const merged = mergeGeos(parts);
  const pos = merged.attributes.position;
  const norm = merged.attributes.normal;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3(0, 6.5, 0);
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(c);
    v.y *= 0.45;
    v.normalize();
    v.y += 0.3;
    v.normalize();
    norm.setXYZ(i, v.x, v.y, v.z);
  }
  norm.needsUpdate = true;
  return merged;
}

/**
 * Alpha-cutout DoubleSide foliage material with subtle subsurface backlight glow (#5 Light through leaves).
 */
export function createFoliageBacklightMaterial(
  cardTex: THREE.CanvasTexture,
  sunDir: THREE.Vector3,
  tintHex: number,
  backlightHex: number,
  alphaTest = 0.44
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: cardTex,
    color: tintHex,
    alphaTest,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.02,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = { value: sunDir.clone().normalize() };
    shader.uniforms.uBackColor = { value: new THREE.Color(backlightHex) };
    shader.uniforms.uTime = { value: 0 };
    mat.userData.uSunDir = shader.uniforms.uSunDir;
    mat.userData.uTime = shader.uniforms.uTime;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vLeafWorldPos;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float sway = smoothstep(2.0, 9.0, position.y);
        transformed.x += sin(uTime * 1.15 + position.y * 0.7 + position.z * 0.5) * 0.08 * sway;
        vec4 lp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          lp = instanceMatrix * lp;
        #endif
        vLeafWorldPos = (modelMatrix * lp).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir;\nuniform vec3 uBackColor;\nvarying vec3 vLeafWorldPos;')
      .replace(
        '#include <opaque_fragment>',
        `vec3 lvDir = normalize(cameraPosition - vLeafWorldPos);
        float sss = pow(max(0.0001, dot(lvDir, -uSunDir)), 3.2);
        outgoingLight += diffuseColor.rgb * uBackColor * sss * 0.62;
        #include <opaque_fragment>`
      );
  };
  return mat;
}

/**
 * Multi-blade bent grass tuft geometry (root dark, tip bright straw via vertex color).
 * Designed for high-density InstancedMesh placement along road shoulders and rocks (#25).
 */
export function buildGrassTuftGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blades = 6;
  for (let i = 0; i < blades; i++) {
    const ang = (i / blades) * Math.PI * 2 + (i % 2) * 0.25;
    const h = 0.34 + (i % 3) * 0.14;
    const w = 0.045;
    const bend = 0.14 + (i % 2) * 0.08;

    const g = new THREE.PlaneGeometry(w, h, 1, 2);
    g.translate(0, h * 0.5, 0);
    const p = g.attributes.position;
    const cols = new Float32Array(p.count * 3);
    for (let v = 0; v < p.count; v++) {
      const y = p.getY(v);
      const t = y / h;
      // Taper blade width to a point at the tip
      p.setX(v, p.getX(v) * (1 - t * 0.88));
      p.setZ(v, t * t * bend);
      // Root-to-tip ambient occlusion shading
      const r = 0.22 + t * 0.44;
      const gr = 0.28 + t * 0.42;
      const b = 0.12 + t * 0.2;
      cols[v * 3] = r;
      cols[v * 3 + 1] = gr;
      cols[v * 3 + 2] = b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.rotateY(ang);
    g.translate(Math.cos(ang) * 0.1, -0.05, Math.sin(ang) * 0.1);
    g.computeVertexNormals();
    parts.push(g);
  }

  // Merge preserving vertex colors
  const clean = parts.map((g) => (g.index ? g.toNonIndexed() : g.clone()));
  let total = 0;
  for (const g of clean) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const norm = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let off = 0;
  for (const g of clean) {
    pos.set(g.attributes.position.array as Float32Array, off * 3);
    norm.set(g.attributes.normal.array as Float32Array, off * 3);
    col.set(g.attributes.color.array as Float32Array, off * 3);
    off += g.attributes.position.count;
    g.dispose();
  }
  for (const g of parts) g.dispose();

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
