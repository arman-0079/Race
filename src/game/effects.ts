import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';

interface ParticleSlot {
  active: boolean;
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  age: number;
  life: number;
  startScale: number;
  grow: number;
  r: number; g: number; b: number;
  baseAlpha: number;
}

function createBatchedPointMaterial(texture: THREE.Texture, additive: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uPixelRatio: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 aColor;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vAlpha = aAlpha;
        vColor = aColor;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(0.5, -mvPosition.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (340.0 / dist), 1.0, 220.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        if (vAlpha <= 0.005) discard;
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float alpha = tex.a * vAlpha;
        if (alpha <= 0.005) discard;
        gl_FragColor = vec4(tex.rgb * vColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/**
 * High-performance pooled particle & skid mark manager.
 * Collapses 160 individual Sprite draw calls + SpriteMaterials down to 2 batched GPU Points buffers
 * with O(1) ring-buffer spawning and zero per-frame allocations.
 */
export class EffectsManager {
  public group = new THREE.Group();

  private readonly smokeMax = 110;
  private smokePool: ParticleSlot[] = [];
  private smokeCursor = 0;
  private smokePosArr: Float32Array;
  private smokeSizeArr: Float32Array;
  private smokeAlphaArr: Float32Array;
  private smokeColorArr: Float32Array;
  private smokeGeo: THREE.BufferGeometry;
  private smokeMat: THREE.ShaderMaterial;
  private smokePoints: THREE.Points;

  private readonly sparkMax = 72;
  private sparkPool: ParticleSlot[] = [];
  private sparkCursor = 0;
  private sparkPosArr: Float32Array;
  private sparkSizeArr: Float32Array;
  private sparkAlphaArr: Float32Array;
  private sparkColorArr: Float32Array;
  private sparkGeo: THREE.BufferGeometry;
  private sparkMat: THREE.ShaderMaterial;
  private sparkPoints: THREE.Points;

  private sakuraPoints: THREE.Points;
  private sakuraVel: Float32Array;
  private readonly sakuraMax = 260;
  private sakuraActiveCount = 260;
  private particleScale = 1.0;

  // Persistent skid mark ribbon quads
  private readonly skidMax = 650;
  private skidCursor = 0;
  private skidPositions: Float32Array;
  private skidAlphas: Float32Array;
  private skidGeo: THREE.BufferGeometry;
  private skidMesh: THREE.Mesh;
  private lastRearL = new THREE.Vector3();
  private lastRearR = new THREE.Vector3();
  private hasLastSkid = false;
  private smokeDirty = false;
  private sparkDirty = false;

  constructor(textures: ProceduralTexturePack) {
    // --- Smoke / Rain Spray batched pool (1 draw call!) ---
    this.smokePosArr = new Float32Array(this.smokeMax * 3);
    this.smokeSizeArr = new Float32Array(this.smokeMax);
    this.smokeAlphaArr = new Float32Array(this.smokeMax);
    this.smokeColorArr = new Float32Array(this.smokeMax * 3);
    for (let i = 0; i < this.smokeMax; i++) {
      this.smokePool.push({
        active: false, px: 0, py: -999, pz: 0, vx: 0, vy: 0, vz: 0,
        age: 0, life: 1, startScale: 0.6, grow: 2.2, r: 0.9, g: 0.92, b: 0.95, baseAlpha: 0.5,
      });
      this.smokePosArr[i * 3 + 1] = -999;
    }
    this.smokeGeo = new THREE.BufferGeometry();
    this.smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePosArr, 3));
    this.smokeGeo.setAttribute('aSize', new THREE.BufferAttribute(this.smokeSizeArr, 1));
    this.smokeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.smokeAlphaArr, 1));
    this.smokeGeo.setAttribute('aColor', new THREE.BufferAttribute(this.smokeColorArr, 3));
    this.smokeMat = createBatchedPointMaterial(textures.smokeSprite, false);
    this.smokePoints = new THREE.Points(this.smokeGeo, this.smokeMat);
    this.smokePoints.frustumCulled = false;
    this.smokePoints.renderOrder = 3;
    this.group.add(this.smokePoints);

    // --- Sparks batched pool (1 draw call!) ---
    this.sparkPosArr = new Float32Array(this.sparkMax * 3);
    this.sparkSizeArr = new Float32Array(this.sparkMax);
    this.sparkAlphaArr = new Float32Array(this.sparkMax);
    this.sparkColorArr = new Float32Array(this.sparkMax * 3);
    for (let i = 0; i < this.sparkMax; i++) {
      this.sparkPool.push({
        active: false, px: 0, py: -999, pz: 0, vx: 0, vy: 0, vz: 0,
        age: 0, life: 0.35, startScale: 0.35, grow: 0, r: 1, g: 0.82, b: 0.4, baseAlpha: 1,
      });
      this.sparkPosArr[i * 3 + 1] = -999;
    }
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPosArr, 3));
    this.sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(this.sparkSizeArr, 1));
    this.sparkGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.sparkAlphaArr, 1));
    this.sparkGeo.setAttribute('aColor', new THREE.BufferAttribute(this.sparkColorArr, 3));
    this.sparkMat = createBatchedPointMaterial(textures.sparkSprite, true);
    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.sparkPoints.renderOrder = 4;
    this.group.add(this.sparkPoints);

    // --- Floating Sakura petals surrounding the car (1 draw call!) ---
    const sakPos = new Float32Array(this.sakuraMax * 3);
    this.sakuraVel = new Float32Array(this.sakuraMax * 3);
    for (let i = 0; i < this.sakuraMax; i++) {
      sakPos[i * 3] = (Math.random() - 0.5) * 90;
      sakPos[i * 3 + 1] = Math.random() * 24;
      sakPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
      this.sakuraVel[i * 3] = 1.6 + Math.random() * 1.4;
      this.sakuraVel[i * 3 + 1] = -(1.2 + Math.random() * 1.2);
      this.sakuraVel[i * 3 + 2] = 0.8 + Math.random() * 1.2;
    }
    const sakGeo = new THREE.BufferGeometry();
    sakGeo.setAttribute('position', new THREE.BufferAttribute(sakPos, 3));
    const sakMat = new THREE.PointsMaterial({
      map: textures.sakuraSprite,
      size: 0.62,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      alphaTest: 0.1,
    });
    this.sakuraPoints = new THREE.Points(sakGeo, sakMat);
    this.sakuraPoints.frustumCulled = false;
    this.group.add(this.sakuraPoints);

    // --- Dual persistent skid mark quads buffer (2 triangles = 6 verts per segment, 1 draw call!) ---
    this.skidPositions = new Float32Array(this.skidMax * 6 * 3);
    this.skidAlphas = new Float32Array(this.skidMax * 6);
    this.skidGeo = new THREE.BufferGeometry();
    this.skidGeo.setAttribute('position', new THREE.BufferAttribute(this.skidPositions, 3));
    this.skidGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.skidAlphas, 1));

    const skidMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      side: THREE.DoubleSide,
      vertexShader: `
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          gl_FragColor = vec4(0.05, 0.05, 0.06, vAlpha);
        }
      `,
    });
    this.skidMesh = new THREE.Mesh(this.skidGeo, skidMat);
    this.skidMesh.frustumCulled = false;
    this.group.add(this.skidMesh);
  }

  public setPixelRatio(pr: number) {
    this.smokeMat.uniforms.uPixelRatio.value = pr;
    this.sparkMat.uniforms.uPixelRatio.value = pr;
  }

  public setParticleScale(scale: number) {
    this.particleScale = Math.min(1, Math.max(0.2, scale));
    this.sakuraActiveCount = Math.max(24, Math.floor(this.sakuraMax * this.particleScale));
    this.sakuraPoints.geometry.setDrawRange(0, this.sakuraActiveCount);
  }

  public spawnSmoke(pos: THREE.Vector3, carVel: THREE.Vector3, intensity: number) {
    if (this.particleScale < 0.6 && Math.random() > this.particleScale * 1.25) return;
    const idx = this.smokeCursor;
    this.smokeCursor = (this.smokeCursor + 1) % this.smokeMax;
    const p = this.smokePool[idx];
    p.active = true;
    p.age = 0;
    p.life = 0.72 + Math.random() * 0.65;
    p.startScale = 0.85 + intensity * 0.75;
    p.grow = 2.6 + intensity * 2.4;
    p.px = pos.x + (Math.random() - 0.5) * 0.35;
    p.py = pos.y + 0.18;
    p.pz = pos.z + (Math.random() - 0.5) * 0.35;
    p.vx = carVel.x * 0.16 + (Math.random() - 0.5) * 2.2;
    p.vy = 1.1 + Math.random() * 1.4;
    p.vz = carVel.z * 0.16 + (Math.random() - 0.5) * 2.2;
    p.r = 0.90; p.g = 0.92; p.b = 0.95;
    p.baseAlpha = Math.min(0.62, 0.24 + intensity * 0.38);

    const i3 = idx * 3;
    this.smokeColorArr[i3] = p.r;
    this.smokeColorArr[i3 + 1] = p.g;
    this.smokeColorArr[i3 + 2] = p.b;
    this.smokePosArr[i3] = p.px;
    this.smokePosArr[i3 + 1] = p.py;
    this.smokePosArr[i3 + 2] = p.pz;
    this.smokeSizeArr[idx] = p.startScale;
    this.smokeAlphaArr[idx] = p.baseAlpha;
    this.smokeDirty = true;
  }

  public spawnRainSpray(pos: THREE.Vector3, carVel: THREE.Vector3, intensity: number) {
    if (this.particleScale < 0.6 && Math.random() > this.particleScale * 1.3) return;
    const idx = this.smokeCursor;
    this.smokeCursor = (this.smokeCursor + 1) % this.smokeMax;
    const p = this.smokePool[idx];
    p.active = true;
    p.age = 0;
    p.life = 0.38 + Math.random() * 0.3;
    p.startScale = 0.65 + intensity * 0.62;
    p.grow = 2.0 + intensity * 1.9;
    p.px = pos.x + (Math.random() - 0.5) * 0.3;
    p.py = pos.y + 0.2;
    p.pz = pos.z + (Math.random() - 0.5) * 0.3;
    p.vx = carVel.x * 0.28 + (Math.random() - 0.5) * 1.8;
    p.vy = 2.1 + Math.random() * 2.2;
    p.vz = carVel.z * 0.28 + (Math.random() - 0.5) * 1.8;
    p.r = 0.73; p.g = 0.83; p.b = 0.94;
    p.baseAlpha = Math.min(0.45, 0.16 + intensity * 0.28);

    const i3 = idx * 3;
    this.smokeColorArr[i3] = p.r;
    this.smokeColorArr[i3 + 1] = p.g;
    this.smokeColorArr[i3 + 2] = p.b;
    this.smokePosArr[i3] = p.px;
    this.smokePosArr[i3 + 1] = p.py;
    this.smokePosArr[i3 + 2] = p.pz;
    this.smokeSizeArr[idx] = p.startScale;
    this.smokeAlphaArr[idx] = p.baseAlpha;
    this.smokeDirty = true;
  }

  public spawnDust(pos: THREE.Vector3, carVel: THREE.Vector3, intensity: number) {
    if (this.particleScale < 0.6 && Math.random() > this.particleScale * 1.25) return;
    const idx = this.smokeCursor;
    this.smokeCursor = (this.smokeCursor + 1) % this.smokeMax;
    const p = this.smokePool[idx];
    p.active = true;
    p.age = 0;
    p.life = 0.56 + Math.random() * 0.42;
    p.startScale = 0.72 + intensity * 0.65;
    p.grow = 2.4 + intensity * 1.8;
    p.px = pos.x + (Math.random() - 0.5) * 0.36;
    p.py = pos.y + 0.14;
    p.pz = pos.z + (Math.random() - 0.5) * 0.36;
    p.vx = carVel.x * 0.22 + (Math.random() - 0.5) * 2.4;
    p.vy = 0.8 + Math.random() * 1.1;
    p.vz = carVel.z * 0.22 + (Math.random() - 0.5) * 2.4;
    // Warm Japanese volcanic gravel/soil tan dust plume
    p.r = 0.62; p.g = 0.54; p.b = 0.42;
    p.baseAlpha = Math.min(0.46, 0.18 + intensity * 0.28);

    const i3 = idx * 3;
    this.smokeColorArr[i3] = p.r;
    this.smokeColorArr[i3 + 1] = p.g;
    this.smokeColorArr[i3 + 2] = p.b;
    this.smokePosArr[i3] = p.px;
    this.smokePosArr[i3 + 1] = p.py;
    this.smokePosArr[i3 + 2] = p.pz;
    this.smokeSizeArr[idx] = p.startScale;
    this.smokeAlphaArr[idx] = p.baseAlpha;
    this.smokeDirty = true;
  }

  public spawnSparks(pos: THREE.Vector3, baseVel: THREE.Vector3, count = 6, colorHex = 0xffcc44) {
    const scaledCount = Math.max(1, Math.round(count * this.particleScale));
    const r = ((colorHex >> 16) & 255) / 255;
    const g = ((colorHex >> 8) & 255) / 255;
    const b = (colorHex & 255) / 255;

    for (let k = 0; k < scaledCount; k++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % this.sparkMax;
      const sp = this.sparkPool[idx];
      sp.active = true;
      sp.age = 0;
      sp.life = 0.22 + Math.random() * 0.28;
      sp.px = pos.x;
      sp.py = pos.y;
      sp.pz = pos.z;
      sp.vx = baseVel.x * 0.45 + (Math.random() - 0.5) * 12;
      sp.vy = 2.5 + Math.random() * 6.5;
      sp.vz = baseVel.z * 0.45 + (Math.random() - 0.5) * 12;
      sp.startScale = 0.42 + Math.random() * 0.34;
      sp.baseAlpha = 1.0;

      const i3 = idx * 3;
      this.sparkColorArr[i3] = r;
      this.sparkColorArr[i3 + 1] = g;
      this.sparkColorArr[i3 + 2] = b;
      this.sparkPosArr[i3] = sp.px;
      this.sparkPosArr[i3 + 1] = sp.py;
      this.sparkPosArr[i3 + 2] = sp.pz;
      this.sparkSizeArr[idx] = sp.startScale;
      this.sparkAlphaArr[idx] = 1.0;
    }
    this.sparkDirty = true;
  }

  public updateSkids(rearL: THREE.Vector3, rearR: THREE.Vector3, rightVec: THREE.Vector3, active: boolean, intensity: number) {
    if (!active) {
      this.hasLastSkid = false;
      return;
    }
    if (!this.hasLastSkid) {
      this.lastRearL.copy(rearL);
      this.lastRearR.copy(rearR);
      this.hasLastSkid = true;
      return;
    }
    const dist = this.lastRearL.distanceTo(rearL);
    if (dist < 0.35) return;

    const addSeg = (p0: THREE.Vector3, p1: THREE.Vector3) => {
      const idx = this.skidCursor * 18;
      const aIdx = this.skidCursor * 6;
      const half = 0.17;
      const rx = rightVec.x * half;
      const rz = rightVec.z * half;
      const y0 = p0.y + 0.04;
      const y1 = p1.y + 0.04;

      this.skidPositions[idx + 0] = p0.x - rx; this.skidPositions[idx + 1] = y0; this.skidPositions[idx + 2] = p0.z - rz;
      this.skidPositions[idx + 3] = p0.x + rx; this.skidPositions[idx + 4] = y0; this.skidPositions[idx + 5] = p0.z + rz;
      this.skidPositions[idx + 6] = p1.x - rx; this.skidPositions[idx + 7] = y1; this.skidPositions[idx + 8] = p1.z - rz;

      this.skidPositions[idx + 9] = p0.x + rx; this.skidPositions[idx + 10] = y0; this.skidPositions[idx + 11] = p0.z + rz;
      this.skidPositions[idx + 12] = p1.x + rx; this.skidPositions[idx + 13] = y1; this.skidPositions[idx + 14] = p1.z + rz;
      this.skidPositions[idx + 15] = p1.x - rx; this.skidPositions[idx + 16] = y1; this.skidPositions[idx + 17] = p1.z - rz;

      const alpha = Math.min(0.62, 0.22 + intensity * 0.4);
      for (let k = 0; k < 6; k++) this.skidAlphas[aIdx + k] = alpha;

      this.skidCursor = (this.skidCursor + 1) % this.skidMax;
    };

    if (dist < 4.5) {
      addSeg(this.lastRearL, rearL);
      addSeg(this.lastRearR, rearR);
      this.skidGeo.attributes.position.needsUpdate = true;
      this.skidGeo.attributes.aAlpha.needsUpdate = true;
    }

    this.lastRearL.copy(rearL);
    this.lastRearR.copy(rearR);
  }

  public clearSkids() {
    this.skidAlphas.fill(0);
    this.skidGeo.attributes.aAlpha.needsUpdate = true;
    this.hasLastSkid = false;
  }

  public update(dt: number, carPos: THREE.Vector3) {
    // --- Update batched smoke/spray buffer ---
    const drag = Math.max(0, 1 - dt * 1.8);
    let anySmoke = false;
    for (let i = 0; i < this.smokeMax; i++) {
      const s = this.smokePool[i];
      if (!s.active) continue;
      anySmoke = true;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        this.smokeAlphaArr[i] = 0;
        this.smokePosArr[i * 3 + 1] = -999;
        continue;
      }
      const t = s.age / s.life;
      s.px += s.vx * dt;
      s.py += s.vy * dt;
      s.pz += s.vz * dt;
      s.vx *= drag;
      s.vy *= drag;
      s.vz *= drag;

      const i3 = i * 3;
      this.smokePosArr[i3] = s.px;
      this.smokePosArr[i3 + 1] = s.py;
      this.smokePosArr[i3 + 2] = s.pz;
      this.smokeSizeArr[i] = s.startScale + t * s.grow;
      const inv = 1 - t;
      this.smokeAlphaArr[i] = inv * inv * s.baseAlpha;
    }
    if (anySmoke || this.smokeDirty) {
      this.smokeGeo.attributes.position.needsUpdate = true;
      this.smokeGeo.attributes.aSize.needsUpdate = true;
      this.smokeGeo.attributes.aAlpha.needsUpdate = true;
      this.smokeGeo.attributes.aColor.needsUpdate = true;
      this.smokeDirty = false;
    }

    // --- Update batched sparks buffer ---
    let anySpark = false;
    for (let i = 0; i < this.sparkMax; i++) {
      const sp = this.sparkPool[i];
      if (!sp.active) continue;
      anySpark = true;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        this.sparkAlphaArr[i] = 0;
        this.sparkPosArr[i * 3 + 1] = -999;
        continue;
      }
      const t = sp.age / sp.life;
      sp.vy -= 18 * dt;
      sp.px += sp.vx * dt;
      sp.py += sp.vy * dt;
      sp.pz += sp.vz * dt;
      const i3 = i * 3;
      this.sparkPosArr[i3] = sp.px;
      this.sparkPosArr[i3 + 1] = sp.py;
      this.sparkPosArr[i3 + 2] = sp.pz;
      this.sparkAlphaArr[i] = 1 - t;
    }
    if (anySpark || this.sparkDirty) {
      this.sparkGeo.attributes.position.needsUpdate = true;
      this.sparkGeo.attributes.aSize.needsUpdate = true;
      this.sparkGeo.attributes.aAlpha.needsUpdate = true;
      this.sparkGeo.attributes.aColor.needsUpdate = true;
      this.sparkDirty = false;
    }

    // --- Swirling Sakura petals (only updates active LOD slice!) ---
    const pos = this.sakuraPoints.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const range = 46;
    const cx = carPos.x;
    const cy = carPos.y;
    const cz = carPos.z;
    for (let i = 0; i < this.sakuraActiveCount; i++) {
      const i3 = i * 3;
      let x = arr[i3] + this.sakuraVel[i3] * dt;
      let y = arr[i3 + 1] + this.sakuraVel[i3 + 1] * dt;
      let z = arr[i3 + 2] + this.sakuraVel[i3 + 2] * dt;

      if (y < cy - 3) y = cy + 18 + Math.random() * 8;
      if (x - cx > range) x -= range * 2;
      if (x - cx < -range) x += range * 2;
      if (z - cz > range) z -= range * 2;
      if (z - cz < -range) z += range * 2;

      arr[i3] = x;
      arr[i3 + 1] = y;
      arr[i3 + 2] = z;
    }
    pos.needsUpdate = true;
  }

  public dispose() {
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.sakuraPoints.geometry.dispose();
    (this.sakuraPoints.material as THREE.Material).dispose();
    this.skidGeo.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
  }
}
