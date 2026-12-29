import * as THREE from 'three';

/**
 * Directional torn-wisp GPU wheel spray system (from make-it-realistic kit `Spray`).
 * Emits stretched water streaks and backlit misty spray sheets instead of cotton balls.
 */
export class DirectionalSpray {
  public mesh: THREE.Mesh;
  private max: number;
  private cursor = 0;
  private p: Float32Array;
  private v: Float32Array;
  private d: Float32Array;
  private mat: THREE.ShaderMaterial;
  private geo: THREE.InstancedBufferGeometry;
  private dirty = false;

  constructor(max = 360) {
    this.max = max;
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.attributes.position);
    this.geo.setAttribute('uv', base.attributes.uv);

    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.d = new Float32Array(max * 4);
    this.geo.instanceCount = max;

    for (const [k, a, s] of [
      ['iP', this.p, 3],
      ['iV', this.v, 3],
      ['iD', this.d, 4],
    ] as const) {
      this.geo.setAttribute(
        k,
        new THREE.InstancedBufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage)
      );
    }

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(0xc8d4e0) },
        uSunDir: { value: new THREE.Vector3(-0.6, 0.35, -0.7).normalize() },
        uSunColor: { value: new THREE.Color(0xffcfa0) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 iP;
        attribute vec3 iV;
        attribute vec4 iD;
        varying vec2 vU;
        varying vec4 vD;
        varying vec3 vW;
        void main() {
          vU = uv - 0.5;
          vD = iD;
          if (iD.x <= 0.001) {
            gl_Position = vec4(9.0, 9.0, 9.0, 1.0);
            return;
          }
          vec3 up = normalize(iV + vec3(0.0, 0.05, 0.0));
          vec3 e = normalize(cameraPosition - iP);
          vec3 side = cross(up, e);
          float sl = length(side);
          side = sl > 0.001 ? side / sl : vec3(1.0, 0.0, 0.0);
          up = normalize(cross(e, side));
          float age = 1.0 - iD.x;
          float isStreak = iD.w > 0.5 ? 1.0 : 0.0;
          float w = mix(iD.z * (0.36 + 1.35 * age), 0.024, isStreak);
          float l = mix(w * 1.85, 0.14 + length(iV) * 0.018, isStreak);
          vW = iP + side * position.x * w + up * position.y * l;
          vW.y = max(vW.y, 0.04);
          gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vU;
        varying vec4 vD;
        varying vec3 vW;
        uniform vec3 uColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;

        float spHash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float spNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(spHash(i), spHash(i + vec2(1.0, 0.0)), f.x),
            mix(spHash(i + vec2(0.0, 1.0)), spHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          float age = 1.0 - vD.x;
          float r = length(vU) * 2.0;
          float alpha = 0.0;
          if (vD.w > 0.5) {
            alpha = smoothstep(1.0, 0.12, r) * 0.42 * vD.x;
          } else {
            vec2 q = vU * vec2(5.0, 3.2) + vD.y * 41.0;
            float f = spNoise(q) * 0.55 + spNoise(q * 2.3 + age * 2.0) * 0.30 + spNoise(q * 5.1) * 0.15;
            alpha = smoothstep(0.32 + age * 0.16 + r * r * 0.30, 0.80, f + 0.16)
              * smoothstep(1.0, 0.34, r) * 0.24 * vD.x * smoothstep(0.0, 0.12, age);
          }
          if (alpha < 0.005) discard;
          vec3 vDir = normalize(vW - cameraPosition);
          float back = pow(max(0.0001, dot(vDir, uSunDir)), 5.0);
          gl_FragColor = vec4(uColor * 0.42 + uSunColor * back * 0.72, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  public setAtmosphere(sunPos: [number, number, number], sunColorHex: number, mistHex = 0xc8d4e0) {
    this.mat.uniforms.uSunDir.value.set(sunPos[0], sunPos[1], sunPos[2]).normalize();
    this.mat.uniforms.uSunColor.value.setHex(sunColorHex);
    this.mat.uniforms.uColor.value.setHex(mistHex);
  }

  public emit(at: THREE.Vector3, vel: THREE.Vector3, amount = 1, size = 1.0) {
    for (let c = amount * 2.4 + Math.random(); c >= 1; c--) {
      const i = (this.cursor = (this.cursor + 1) % this.max);
      const isStreak = Math.random() < 0.46 ? 1 : 0;
      const rx = () => Math.random() - 0.5;
      this.p[i * 3] = at.x + rx() * 0.26;
      this.p[i * 3 + 1] = at.y + 0.08;
      this.p[i * 3 + 2] = at.z + rx() * 0.26;

      const dragF = 0.35 + 0.3 * Math.random();
      this.v[i * 3] = vel.x * dragF + rx() * 1.8;
      this.v[i * 3 + 1] = 0.95 + Math.random() * (isStreak ? 2.6 : 1.35);
      this.v[i * 3 + 2] = vel.z * dragF + rx() * 1.8;

      this.d[i * 4] = 1.0;
      this.d[i * 4 + 1] = Math.random();
      this.d[i * 4 + 2] = (0.38 + 0.45 * Math.random()) * size;
      this.d[i * 4 + 3] = isStreak;
      this.dirty = true;
    }
  }

  public update(dt: number) {
    let any = false;
    const p = this.p;
    const v = this.v;
    const d = this.d;
    for (let i = 0; i < this.max; i++) {
      const i4 = i * 4;
      if (d[i4] <= 0) continue;
      any = true;
      const isStreak = d[i4 + 3] > 0.5;
      const k = Math.exp(-dt * (isStreak ? 1.2 : 3.2));
      d[i4] = Math.max(0, d[i4] - dt * (isStreak ? 1.85 : 1.35));
      const i3 = i * 3;
      v[i3] *= k;
      v[i3 + 1] *= k;
      v[i3 + 2] *= k;
      p[i3] += v[i3] * dt;
      p[i3 + 1] += v[i3 + 1] * dt;
      p[i3 + 2] += v[i3 + 2] * dt;
      v[i3 + 1] -= dt * (isStreak ? 7.2 : 1.0);
      if (p[i3 + 1] < 0.04) p[i3 + 1] = 0.04;
    }
    if (any || this.dirty) {
      (this.geo.attributes.iP as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.iV as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.attributes.iD as THREE.BufferAttribute).needsUpdate = true;
      this.dirty = false;
    }
  }

  public dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
