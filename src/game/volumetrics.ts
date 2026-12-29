import * as THREE from 'three';

const MIST_NOISE_GLSL = /* glsl */ `
  float vlHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float vlNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = vlHash(i);
    float b = vlHash(i + vec2(1.0, 0.0));
    float c = vlHash(i + vec2(0.0, 1.0));
    float d = vlHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
`;

export interface VolumetricConeHandle {
  mesh: THREE.InstancedMesh;
  material: THREE.ShaderMaterial;
  setIntensity: (intensity: number) => void;
  setTime: (t: number) => void;
  dispose: () => void;
}

/**
 * Shared Fresnel-softened additive volumetric beam material with longitudinal falloff
 * and drifting mountain mist wisps. Zero hard cone edges from any camera angle.
 */
function createBeamMaterial(colorHex: number, initialIntensity: number, fresnelPow = 2.1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: initialIntensity },
      uTime: { value: 0 },
      uFresnelPow: { value: fresnelPow },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos;
        #ifdef USE_INSTANCING
          vec4 localPos = instanceMatrix * vec4(position, 1.0);
          mvPos = modelViewMatrix * localPos;
          vNormalView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        #else
          mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
        #endif
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      uniform float uFresnelPow;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      ${MIST_NOISE_GLSL}

      void main() {
        // vUv.y = 1.0 at apex/fixture, 0.0 at wide dissipating end
        float along = clamp(vUv.y, 0.0, 1.0);
        float lengthFade = pow(max(0.0001, along), 1.85) * smoothstep(0.0, 0.16, along) * smoothstep(1.0, 0.9, along);

        vec3 V = vViewPos / max(length(vViewPos), 0.0001);
        vec3 N = vNormalView / max(length(vNormalView), 0.0001);
        float edge = pow(max(0.0001, abs(dot(N, V))), uFresnelPow);

        float mist = 0.78 + 0.34 * vlNoise(vec2(vUv.x * 5.0 + uTime * 0.09, vUv.y * 4.0 - uTime * 0.14));
        float alpha = lengthFade * edge * mist * uIntensity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(clamp(uColor * alpha, vec3(0.0), vec3(4.0)), clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}

/**
 * Single batched InstancedMesh of warm sodium volumetric light cones hanging under
 * every highway streetlamp bulb along the touge pass.
 */
export function createStreetlampVolumetricCones(bulbPositions: THREE.Vector3[]): VolumetricConeHandle {
  const height = 8.4;
  const geo = new THREE.ConeGeometry(4.6, height, 14, 1, true);
  // Shift cone so apex (y = +height/2) sits right at origin (lamp bulb) and opens downward
  geo.translate(0, -height * 0.5, 0);

  const mat = createBeamMaterial(0xffaa48, 0.24, 1.9);
  const count = Math.max(1, bulbPositions.length);
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < bulbPositions.length; i++) {
    dummy.position.copy(bulbPositions[i]);
    dummy.position.y -= 0.08;
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.count = bulbPositions.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();

  return {
    mesh,
    material: mat,
    setIntensity: (v: number) => {
      mat.uniforms.uIntensity.value = v;
    },
    setTime: (t: number) => {
      mat.uniforms.uTime.value = t;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * Single batched InstancedMesh of warm golden light curtains pouring down from
 * overhead Wangan Express Tunnel LED light strips.
 */
export function createTunnelVolumetricCurtains(stripPositions: THREE.Vector3[]): VolumetricConeHandle {
  const height = 9.2;
  const geo = new THREE.CylinderGeometry(2.6, 5.2, height, 10, 1, true);
  geo.translate(0, -height * 0.5, 0);

  const mat = createBeamMaterial(0xffb55c, 0.16, 2.2);
  const count = Math.max(1, stripPositions.length);
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < stripPositions.length; i++) {
    dummy.position.copy(stripPositions[i]);
    dummy.position.y -= 0.12;
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.count = stripPositions.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();

  return {
    mesh,
    material: mat,
    setIntensity: (v: number) => {
      mat.uniforms.uIntensity.value = v;
    },
    setTime: (t: number) => {
      mat.uniforms.uTime.value = t;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

export interface CarVolumetricRig {
  group: THREE.Group;
  update: (elapsedTime: number, braking: boolean, nightFactor: number, isNitro: boolean) => void;
  dispose: () => void;
}

/**
 * Twin volumetric LED headlight projection cones + soft rear brake-light haze plumes.
 */
export function createCarVolumetricLights(halfLength: number, width: number, headlightY: number, taillightY: number): CarVolumetricRig {
  const group = new THREE.Group();

  // Headlight volumetric cones pointing along -Z (forward)
  const hlLen = 22.0;
  const hlGeo = new THREE.ConeGeometry(3.2, hlLen, 16, 1, true);
  // Orient apex at origin pointing toward -Z
  hlGeo.translate(0, -hlLen * 0.5, 0);
  hlGeo.rotateX(Math.PI / 2);
  const hlMat = createBeamMaterial(0xddeeff, 0.22, 2.35);

  for (const side of [-1, 1] as const) {
    const beam = new THREE.Mesh(hlGeo, hlMat);
    beam.position.set(side * (width * 0.31), headlightY, -halfLength - 0.04);
    beam.rotation.x = -0.055; // gently aimed down toward wet asphalt
    beam.rotation.y = side * -0.025;
    group.add(beam);
  }

  // Subtle trailing volumetric ruby haze cones behind taillights (flare on brake)
  const tlLen = 4.6;
  const tlGeo = new THREE.ConeGeometry(1.15, tlLen, 12, 1, true);
  tlGeo.translate(0, -tlLen * 0.5, 0);
  tlGeo.rotateX(-Math.PI / 2);
  const tlMat = createBeamMaterial(0xff222e, 0.08, 2.1);

  for (const side of [-1, 1] as const) {
    const haze = new THREE.Mesh(tlGeo, tlMat);
    haze.position.set(side * (width * 0.31), taillightY, halfLength + 0.06);
    haze.rotation.x = -0.06;
    group.add(haze);
  }

  return {
    group,
    update: (elapsedTime: number, braking: boolean, nightFactor: number, isNitro: boolean) => {
      hlMat.uniforms.uTime.value = elapsedTime;
      hlMat.uniforms.uIntensity.value = (0.04 + nightFactor * 0.28) * (isNitro ? 1.2 : 1.0);
      tlMat.uniforms.uTime.value = elapsedTime;
      tlMat.uniforms.uIntensity.value = braking ? 0.34 + nightFactor * 0.16 : 0.04 + nightFactor * 0.1;
    },
    dispose: () => {
      hlGeo.dispose();
      hlMat.dispose();
      tlGeo.dispose();
      tlMat.dispose();
    },
  };
}

export interface AtmosphericGodRays {
  group: THREE.Group;
  setAtmosphere: (sunPos: [number, number, number], colorHex: number, intensity: number) => void;
  update: (elapsedTime: number, anchorPos: THREE.Vector3) => void;
  dispose: () => void;
}

/**
 * Diagonal crepuscular sun/moon god-ray shafts sweeping across Mt. Fuji and the valley.
 * Uses layered radial soft-ray billboards anchored to the player's horizon dome.
 */
export function createAtmosphericGodRays(): AtmosphericGodRays {
  const group = new THREE.Group();
  const rayMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xffc994) },
      uIntensity: { value: 0.22 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;

      ${MIST_NOISE_GLSL}

      void main() {
        // Soft tapered fan radiating from top-center downward toward horizon
        float x = abs(vUv.x - 0.5) * 2.0;
        float horiz = pow(max(0.0001, 1.0 - x), 1.85);
        float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
        float streak = 0.55 + 0.65 * vlNoise(vec2(vUv.x * 11.0 + uTime * 0.03, vUv.y * 1.4));
        float alpha = horiz * vert * streak * uIntensity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(clamp(uColor * alpha, vec3(0.0), vec3(4.0)), clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const sunDiscGeo = new THREE.CircleGeometry(46, 28);
  const sunDiscMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xffdcb0) },
      uIntensity: { value: 0.75 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - vec2(0.5)) * 2.0;
        float core = exp(-d * d * 7.5);
        float halo = exp(-d * d * 2.2) * 0.42;
        float a = (core + halo) * uIntensity;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor * a * 1.45, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const sunDisc = new THREE.Mesh(sunDiscGeo, sunDiscMat);
  group.add(sunDisc);

  const shaftGeo = new THREE.PlaneGeometry(165, 420);
  const shaftCount = 5;
  const shafts: THREE.Mesh[] = [];
  for (let i = 0; i < shaftCount; i++) {
    const m = new THREE.Mesh(shaftGeo, rayMat);
    const spread = (i - (shaftCount - 1) * 0.5) * 0.24;
    m.position.set(Math.sin(spread) * 145, -135, 0);
    m.rotation.z = -spread * 0.9;
    m.rotation.y = spread * 0.35;
    sunDisc.add(m);
    shafts.push(m);
  }

  const sunDirVec = new THREE.Vector3(-120, 48, -160).normalize();

  return {
    group,
    setAtmosphere: (sunPos: [number, number, number], colorHex: number, intensity: number) => {
      sunDirVec.set(sunPos[0], sunPos[1], sunPos[2]).normalize();
      sunDisc.position.copy(sunDirVec).multiplyScalar(690);
      sunDisc.lookAt(0, 0, 0);
      rayMat.uniforms.uColor.value.setHex(colorHex);
      rayMat.uniforms.uIntensity.value = intensity;
      sunDiscMat.uniforms.uColor.value.setHex(colorHex);
      sunDiscMat.uniforms.uIntensity.value = Math.min(1.0, intensity * 3.1 + 0.18);
    },
    update: (elapsedTime: number, anchorPos: THREE.Vector3) => {
      group.position.copy(anchorPos);
      rayMat.uniforms.uTime.value = elapsedTime;
      // Gently sway volumetric light shafts as clouds drift overhead
      for (let i = 0; i < shafts.length; i++) {
        const base = (i - (shafts.length - 1) * 0.5) * 0.24;
        shafts[i].rotation.z = -base * 0.9 + Math.sin(elapsedTime * 0.2 + i * 1.3) * 0.035;
      }
    },
    dispose: () => {
      sunDiscGeo.dispose();
      sunDiscMat.dispose();
      shaftGeo.dispose();
      rayMat.dispose();
    },
  };
}
