import * as THREE from 'three';

export interface PlanarReflectionOptions {
  geometry: THREE.BufferGeometry;
  textureSize?: number;
  clipBias?: number;
  color?: number;
  mode: 'lake' | 'puddle';
}

/**
 * Reusable real-time planar reflector with Eric Lengyel oblique near-plane clipping.
 * Supports two custom GLSL surface modes:
 *  - 'lake': animated wind-rippled mountain lake with Fresnel reflection + sun glint + fog
 *  - 'puddle': world-anchored fBm rainwater puddles layered over the wet touge tarmac
 *
 * Pre-allocates all math scratch objects to guarantee zero GC allocations per frame.
 */
export class PlanarReflector {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;
  private readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly virtualCamera = new THREE.PerspectiveCamera();
  private readonly clipBias: number;
  private readonly mode: 'lake' | 'puddle';

  // Reusable scratch objects (zero per-frame allocations)
  private readonly reflectorWorldPosition = new THREE.Vector3();
  private readonly cameraWorldPosition = new THREE.Vector3();
  private readonly rotationMatrix = new THREE.Matrix4();
  private readonly normal = new THREE.Vector3();
  private readonly view = new THREE.Vector3();
  private readonly lookAtPosition = new THREE.Vector3();
  private readonly clipPlane = new THREE.Vector4();
  private readonly target = new THREE.Vector3();
  private readonly q = new THREE.Vector4();
  private readonly reflectorPlane = new THREE.Plane();
  private readonly textureMatrix = new THREE.Matrix4();

  constructor(options: PlanarReflectionOptions) {
    const texSize = options.textureSize ?? 512;
    this.clipBias = options.clipBias ?? 0.003;
    this.mode = options.mode;

    this.renderTarget = new THREE.WebGLRenderTarget(texSize, texSize, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      samples: 0,
    });

    const commonVert = /* glsl */ `
      uniform mat4 uTextureMatrix;
      varying vec4 vReflectUv;
      varying vec3 vWorldPos;
      varying vec2 vLocalUv;
      void main() {
        vLocalUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vReflectUv = uTextureMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `;

    const noiseGlsl = /* glsl */ `
      float prHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float prNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = prHash(i);
        float b = prHash(i + vec2(1.0, 0.0));
        float c = prHash(i + vec2(0.0, 1.0));
        float d = prHash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float prFbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 3; i++) {
          v += amp * prNoise(p);
          p *= 2.03;
          amp *= 0.5;
        }
        return v;
      }
    `;

    const lakeFrag = /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uHasReflection;
      uniform vec3 uWaterColor;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec4 vReflectUv;
      varying vec3 vWorldPos;
      varying vec2 vLocalUv;

      ${noiseGlsl}

      void main() {
        vec2 wp = vWorldPos.xz;
        // Layered moving wind ripples for natural mountain lake surface shimmer
        float r1 = prNoise(wp * 0.12 + vec2(uTime * 0.22, -uTime * 0.14));
        float r2 = prNoise(wp * 0.27 + vec2(-uTime * 0.18, uTime * 0.26));
        float r3 = prNoise(wp * 0.58 + vec2(uTime * 0.34, uTime * 0.19));
        vec2 ripple = (vec2(r1 - r2, r2 - r3) * 0.032);

        vec3 N = normalize(vec3((r1 - 0.5) * 0.09 + (r3 - 0.5) * 0.04, 1.0, (r2 - 0.5) * 0.09 + (r3 - 0.5) * 0.04));
        vec3 toCam = cameraPosition - vWorldPos;
        float dist = length(toCam);
        vec3 V = toCam / max(dist, 0.0001);

        // Schlick Fresnel reflection curve
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = mix(0.08, 0.92, pow(max(0.0001, 1.0 - ndotv), 3.6));

        vec3 reflCol;
        if (uHasReflection > 0.5 && vReflectUv.w > 0.0001) {
          vec2 projUv = vReflectUv.xy / vReflectUv.w + ripple * (1.0 - ndotv * 0.5);
          projUv = clamp(projUv, 0.002, 0.998);
          reflCol = texture2D(tDiffuse, projUv).rgb;
        } else {
          vec3 R = reflect(-V, N);
          float h = clamp(R.y, 0.0, 1.0);
          reflCol = mix(uSkyHorizon, uSkyTop, pow(max(0.0001, h), 0.58));
        }

        // Crisp sun/moon sparkle across lake ripples
        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = pow(max(0.0001, dot(N, H)), 180.0) * 1.6;

        vec3 col = mix(uWaterColor, reflCol, fresnel) + uSunColor * spec;

        // Soft horizon-matched exponential fog
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #ifndef LINEAR_OUTPUT
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        #endif
      }
    `;

    const puddleFrag = /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uHasReflection;
      uniform float uWetness;
      uniform float uRoadWidth;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyTop;

      varying vec4 vReflectUv;
      varying vec3 vWorldPos;
      varying vec2 vLocalUv;

      ${noiseGlsl}

      void main() {
        // World-space anchored domain-warped puddles so rainwater stays locked to tarmac as car moves!
        vec2 wp = vWorldPos.xz;
        float warpX = prFbm(wp * 0.065 + vec2(3.1, 7.4));
        float warpZ = prFbm(wp * 0.065 + vec2(11.7, 2.9));
        float puddleField = prFbm(wp * 0.095 + vec2(warpX, warpZ) * 1.45);
        float puddleMask = smoothstep(0.46, 0.64, puddleField);

        // Soft circular feather centered on the local tracking plane
        vec2 c = vLocalUv - vec2(0.5);
        float radial = 1.0 - smoothstep(0.18, 0.49, length(c));

        vec3 toCam = cameraPosition - vWorldPos;
        float dist = length(toCam);
        vec3 V = toCam / max(dist, 0.0001);
        float ndotv = clamp(V.y, 0.0, 1.0);
        float fresnel = mix(0.22, 0.9, pow(max(0.0001, 1.0 - ndotv), 2.6));

        // Very subtle micro-ripple shimmer inside standing rainwater
        float micro = prNoise(wp * 2.2 + vec2(uTime * 0.25, -uTime * 0.18));
        vec2 distUv = vec2((micro - 0.5) * 0.0045, (micro - 0.5) * 0.003);

        vec3 reflCol;
        if (uHasReflection > 0.5 && vReflectUv.w > 0.0001) {
          vec2 projUv = clamp(vReflectUv.xy / vReflectUv.w + distUv, 0.002, 0.998);
          reflCol = texture2D(tDiffuse, projUv).rgb;
        } else {
          vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0));
          float h = clamp(R.y, 0.0, 1.0);
          reflCol = mix(uSkyHorizon, uSkyTop, pow(max(0.0001, h), 0.6));
        }

        // Preserve dark road contrast while letting brake lights, underglow, Torii & car reflect richly
        float alpha = puddleMask * radial * fresnel * uWetness;
        if (alpha < 0.015) discard;

        gl_FragColor = vec4(reflCol * 0.94, clamp(alpha, 0.0, 0.62));
        #ifndef LINEAR_OUTPUT
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        #endif
      }
    `;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTextureMatrix: { value: this.textureMatrix },
        tDiffuse: { value: this.renderTarget.texture },
        uTime: { value: 0 },
        uHasReflection: { value: 0 },
        uWaterColor: { value: new THREE.Color(options.color ?? 0x0f253a) },
        uSkyTop: { value: new THREE.Color(0x182542) },
        uSkyHorizon: { value: new THREE.Color(0xd9805b) },
        uSunDir: { value: new THREE.Vector3(-0.5, 0.4, -0.7) },
        uSunColor: { value: new THREE.Color(0xffc994) },
        uFogColor: { value: new THREE.Color(0x9c6d6c) },
        uFogDensity: { value: 0.0021 },
        uWetness: { value: 0.72 },
        uRoadWidth: { value: 17.5 },
      },
      vertexShader: commonVert,
      fragmentShader: this.mode === 'lake' ? lakeFrag : puddleFrag,
      transparent: this.mode === 'puddle',
      depthWrite: this.mode === 'lake',
      polygonOffset: this.mode === 'puddle',
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.mesh = new THREE.Mesh(options.geometry, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = false;
    this.mesh.castShadow = false;
    this.mesh.renderOrder = this.mode === 'puddle' ? 2 : 0;
  }

  public setLinearOutput(isLinear: boolean) {
    const hasDefine = Boolean(this.material.defines && this.material.defines.LINEAR_OUTPUT);
    if (isLinear && !hasDefine) {
      this.material.defines = { ...(this.material.defines ?? {}), LINEAR_OUTPUT: 1 };
      this.material.needsUpdate = true;
    } else if (!isLinear && hasDefine) {
      const next = { ...(this.material.defines ?? {}) };
      delete next.LINEAR_OUTPUT;
      this.material.defines = next;
      this.material.needsUpdate = true;
    }
  }

  public setAtmosphere(params: {
    skyTop: number;
    skyHorizon: number;
    fogColor: number;
    fogDensity: number;
    sunPos: [number, number, number];
    sunColor: number;
    wetness: number;
    waterColor?: number;
  }) {
    const u = this.material.uniforms;
    u.uSkyTop.value.setHex(params.skyTop);
    u.uSkyHorizon.value.setHex(params.skyHorizon);
    u.uFogColor.value.setHex(params.fogColor);
    u.uFogDensity.value = params.fogDensity;
    u.uSunDir.value.set(params.sunPos[0], params.sunPos[1], params.sunPos[2]).normalize();
    u.uSunColor.value.setHex(params.sunColor);
    u.uWetness.value = params.wetness;
    if (params.waterColor !== undefined) {
      u.uWaterColor.value.setHex(params.waterColor);
    }
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    elapsedTime: number,
    hideList: THREE.Object3D[]
  ) {
    this.material.uniforms.uTime.value = elapsedTime;
    this.material.uniforms.uHasReflection.value = 1;

    this.mesh.updateMatrixWorld();
    this.reflectorWorldPosition.setFromMatrixPosition(this.mesh.matrixWorld);
    this.cameraWorldPosition.setFromMatrixPosition(camera.matrixWorld);

    this.rotationMatrix.extractRotation(this.mesh.matrixWorld);
    this.normal.set(0, 0, 1).applyMatrix4(this.rotationMatrix).normalize();

    this.view.subVectors(this.reflectorWorldPosition, this.cameraWorldPosition);
    // Do not render when camera is behind the reflector plane
    if (this.view.dot(this.normal) > 0) return;

    this.view.reflect(this.normal).negate();
    this.view.add(this.reflectorWorldPosition);

    this.rotationMatrix.extractRotation(camera.matrixWorld);
    this.lookAtPosition.set(0, 0, -1).applyMatrix4(this.rotationMatrix).add(this.cameraWorldPosition);

    this.target.subVectors(this.reflectorWorldPosition, this.lookAtPosition);
    this.target.reflect(this.normal).negate();
    this.target.add(this.reflectorWorldPosition);

    const vc = this.virtualCamera;
    vc.position.copy(this.view);
    vc.up.set(0, 1, 0).applyMatrix4(this.rotationMatrix).reflect(this.normal);
    vc.lookAt(this.target);

    vc.fov = camera.fov;
    vc.aspect = camera.aspect;
    vc.near = camera.near;
    vc.far = camera.far;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);

    // Build projective texture matrix mapping reflector plane vertices to reflected UV space
    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this.textureMatrix.multiply(vc.projectionMatrix);
    this.textureMatrix.multiply(vc.matrixWorldInverse);
    this.textureMatrix.multiply(this.mesh.matrixWorld);

    // Eric Lengyel oblique view-frustum near-plane clipping
    this.reflectorPlane.setFromNormalAndCoplanarPoint(this.normal, this.reflectorWorldPosition);
    this.reflectorPlane.applyMatrix4(vc.matrixWorldInverse);

    this.clipPlane.set(
      this.reflectorPlane.normal.x,
      this.reflectorPlane.normal.y,
      this.reflectorPlane.normal.z,
      this.reflectorPlane.constant
    );

    const proj = vc.projectionMatrix;
    this.q.x = (Math.sign(this.clipPlane.x) + proj.elements[8]) / proj.elements[0];
    this.q.y = (Math.sign(this.clipPlane.y) + proj.elements[9]) / proj.elements[5];
    this.q.z = -1.0;
    this.q.w = (1.0 + proj.elements[10]) / proj.elements[14];

    const denom = this.clipPlane.dot(this.q);
    if (Math.abs(denom) < 1e-4 || !Number.isFinite(denom)) {
      this.material.uniforms.uHasReflection.value = 0;
      return;
    }
    this.clipPlane.multiplyScalar(2.0 / denom);
    proj.elements[2] = this.clipPlane.x;
    proj.elements[6] = this.clipPlane.y;
    proj.elements[10] = this.clipPlane.z + 1.0 - this.clipBias;
    proj.elements[14] = this.clipPlane.w;

    // Save & swap renderer state cleanly with guaranteed restoration on any error
    const savedTarget = renderer.getRenderTarget();
    const savedXr = renderer.xr.enabled;
    const savedShadowAuto = renderer.shadowMap.autoUpdate;

    const prevVis: boolean[] = [];
    for (let i = 0; i < hideList.length; i++) {
      prevVis.push(hideList[i].visible);
      hideList[i].visible = false;
    }

    try {
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.renderTarget);
      const gl = renderer.getContext();
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        this.material.uniforms.uHasReflection.value = 0;
        return;
      }
      renderer.state.buffers.depth.setMask(true);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(scene, vc);
    } catch {
      this.material.uniforms.uHasReflection.value = 0;
    } finally {
      renderer.xr.enabled = savedXr;
      renderer.shadowMap.autoUpdate = savedShadowAuto;
      renderer.setRenderTarget(savedTarget);
      for (let i = 0; i < hideList.length; i++) {
        hideList[i].visible = prevVis[i];
      }
    }
  }

  public tickFallback(elapsedTime: number) {
    this.material.uniforms.uTime.value = elapsedTime;
    this.material.uniforms.uHasReflection.value = 0;
  }

  public dispose() {
    this.renderTarget.dispose();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
