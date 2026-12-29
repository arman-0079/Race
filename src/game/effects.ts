import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures';

interface SmokeParticle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  life: number;
  startScale: number;
  grow: number;
  active: boolean;
}

interface SparkParticle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  life: number;
  active: boolean;
}

export class EffectsManager {
  public group = new THREE.Group();
  private smokePool: SmokeParticle[] = [];
  private sparkPool: SparkParticle[] = [];
  private sakuraPoints: THREE.Points;
  private sakuraVel: Float32Array;
  private sakuraCount = 260;

  // Persistent skid mark ribbon quads
  private skidMax = 650;
  private skidCursor = 0;
  private skidPositions: Float32Array;
  private skidAlphas: Float32Array;
  private skidGeo: THREE.BufferGeometry;
  private lastRearL = new THREE.Vector3();
  private lastRearR = new THREE.Vector3();
  private hasLastSkid = false;
  private _tempVec = new THREE.Vector3();

  constructor(textures: ProceduralTexturePack) {
    // Smoke pool
    for (let i = 0; i < 95; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures.smokeSprite,
        color: 0xe6ebf2,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.smokePool.push({
        sprite,
        vel: new THREE.Vector3(),
        age: 0,
        life: 1,
        startScale: 0.6,
        grow: 2.2,
        active: false,
      });
    }

    // Spark pool
    for (let i = 0; i < 65; i++) {
      const mat = new THREE.SpriteMaterial({
        map: textures.sparkSprite,
        color: 0xffd066,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.sparkPool.push({
        sprite,
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.4,
        active: false,
      });
    }

    // Floating Sakura petals surrounding the car
    const sakPos = new Float32Array(this.sakuraCount * 3);
    this.sakuraVel = new Float32Array(this.sakuraCount * 3);
    for (let i = 0; i < this.sakuraCount; i++) {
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

    // Dual persistent skid mark quads buffer (2 triangles = 6 verts per segment)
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
    const skidMesh = new THREE.Mesh(this.skidGeo, skidMat);
    skidMesh.frustumCulled = false;
    this.group.add(skidMesh);
  }

  public spawnSmoke(pos: THREE.Vector3, carVel: THREE.Vector3, intensity: number) {
    const p = this.smokePool.find((s) => !s.active);
    if (!p) return;
    p.active = true;
    p.age = 0;
    p.life = 0.72 + Math.random() * 0.65;
    p.startScale = 0.55 + intensity * 0.55;
    p.grow = 2.4 + intensity * 2.2;
    p.sprite.visible = true;
    p.sprite.position.set(
      pos.x + (Math.random() - 0.5) * 0.35,
      pos.y + 0.16,
      pos.z + (Math.random() - 0.5) * 0.35
    );
    p.vel.set(
      carVel.x * 0.16 + (Math.random() - 0.5) * 2.2,
      1.1 + Math.random() * 1.4,
      carVel.z * 0.16 + (Math.random() - 0.5) * 2.2
    );
    const mat = p.sprite.material as THREE.SpriteMaterial;
    mat.color.setHex(0xe6ebf2);
    mat.opacity = Math.min(0.68, 0.25 + intensity * 0.42);
    p.sprite.scale.setScalar(p.startScale);
  }

  public spawnRainSpray(pos: THREE.Vector3, carVel: THREE.Vector3, intensity: number) {
    const p = this.smokePool.find((s) => !s.active);
    if (!p) return;
    p.active = true;
    p.age = 0;
    p.life = 0.38 + Math.random() * 0.3;
    p.startScale = 0.42 + intensity * 0.46;
    p.grow = 1.9 + intensity * 1.8;
    p.sprite.visible = true;
    p.sprite.position.set(
      pos.x + (Math.random() - 0.5) * 0.3,
      pos.y + 0.2,
      pos.z + (Math.random() - 0.5) * 0.3
    );
    p.vel.set(
      carVel.x * 0.28 + (Math.random() - 0.5) * 1.8,
      2.1 + Math.random() * 2.2,
      carVel.z * 0.28 + (Math.random() - 0.5) * 1.8
    );
    const mat = p.sprite.material as THREE.SpriteMaterial;
    mat.color.setHex(0xbad4f0);
    mat.opacity = Math.min(0.46, 0.18 + intensity * 0.28);
    p.sprite.scale.setScalar(p.startScale);
  }

  public spawnSparks(pos: THREE.Vector3, baseVel: THREE.Vector3, count = 6, colorHex = 0xffcc44) {
    let spawned = 0;
    for (const sp of this.sparkPool) {
      if (sp.active) continue;
      sp.active = true;
      sp.age = 0;
      sp.life = 0.22 + Math.random() * 0.28;
      sp.sprite.visible = true;
      sp.sprite.position.copy(pos);
      sp.vel.set(
        baseVel.x * 0.45 + (Math.random() - 0.5) * 12,
        2.5 + Math.random() * 6.5,
        baseVel.z * 0.45 + (Math.random() - 0.5) * 12
      );
      const mat = sp.sprite.material as THREE.SpriteMaterial;
      mat.color.setHex(colorHex);
      mat.opacity = 1;
      sp.sprite.scale.setScalar(0.32 + Math.random() * 0.28);
      spawned++;
      if (spawned >= count) break;
    }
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

      // Tri 1
      this.skidPositions[idx + 0] = p0.x - rx; this.skidPositions[idx + 1] = y0; this.skidPositions[idx + 2] = p0.z - rz;
      this.skidPositions[idx + 3] = p0.x + rx; this.skidPositions[idx + 4] = y0; this.skidPositions[idx + 5] = p0.z + rz;
      this.skidPositions[idx + 6] = p1.x - rx; this.skidPositions[idx + 7] = y1; this.skidPositions[idx + 8] = p1.z - rz;
      // Tri 2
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
    // Update smoke
    for (const s of this.smokePool) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        s.sprite.visible = false;
        continue;
      }
      const t = s.age / s.life;
      s.sprite.position.addScaledVector(s.vel, dt);
      s.vel.multiplyScalar(1 - dt * 1.8);
      const scale = s.startScale + t * s.grow;
      s.sprite.scale.setScalar(scale);
      (s.sprite.material as THREE.SpriteMaterial).opacity = (1 - t) * (1 - t) * 0.56;
    }

    // Update sparks
    for (const sp of this.sparkPool) {
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        sp.sprite.visible = false;
        continue;
      }
      const t = sp.age / sp.life;
      sp.vel.y -= 18 * dt;
      sp.sprite.position.addScaledVector(sp.vel, dt);
      (sp.sprite.material as THREE.SpriteMaterial).opacity = 1 - t;
    }

    // Keep falling sakura petals swirling around the player car
    const pos = this.sakuraPoints.geometry.attributes.position as THREE.BufferAttribute;
    const range = 46;
    for (let i = 0; i < this.sakuraCount; i++) {
      let x = pos.getX(i) + this.sakuraVel[i * 3] * dt;
      let y = pos.getY(i) + this.sakuraVel[i * 3 + 1] * dt;
      let z = pos.getZ(i) + this.sakuraVel[i * 3 + 2] * dt;

      if (y < carPos.y - 3) y = carPos.y + 18 + Math.random() * 8;
      if (x - carPos.x > range) x -= range * 2;
      if (x - carPos.x < -range) x += range * 2;
      if (z - carPos.z > range) z -= range * 2;
      if (z - carPos.z < -range) z += range * 2;

      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;

    void this._tempVec;
  }

  public dispose() {
    this.smokePool.forEach((s) => s.sprite.material.dispose());
    this.sparkPool.forEach((s) => s.sprite.material.dispose());
    this.sakuraPoints.geometry.dispose();
    (this.sakuraPoints.material as THREE.Material).dispose();
    this.skidGeo.dispose();
  }
}
