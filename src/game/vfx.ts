/**
 * Effects drawn with real particle pictures (Kenney Particle Pack, CC0; public/fx/sheet.webp,
 * made by tools/convert.ts): smoke, fire, sparks, flashes, blood, burn marks, rain and ripples.
 *
 * Every particle is a picture on a little card that always faces the camera. All of one kind of
 * blending share one draw: glowing things (fire, sparks, flashes) add light, everything else
 * (smoke, blood, dust) covers what is behind it. Marks on the ground (burns, blood, ripples) lie
 * flat and fade away.
 */
import * as THREE from 'three';
import { rand } from './util';

/** cells of the sheet, see FX_CELLS in tools/convert.ts */
const C = {
  smoke: [0, 1, 2],
  burst: 3,
  wisp: 4,
  flame: 5,
  bolt: 6,
  flare: 8,
  ring: 9,
  dot: 10,
  splat: [11, 12],
  burn: [13, 14],
};

interface P {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  g: number; drag: number;
  life: number; max: number;
  s0: number; s1: number;
  rot: number; vr: number;
  cell: number;
  col: THREE.Color;
  a: number;
  /** stays on the ground when it lands (blood drops) */
  stick?: boolean;
}

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iCol;
attribute vec3 iMisc;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  float c = cos(iMisc.y), s = sin(iMisc.y);
  vec2 p = mat2(c, -s, s, c) * position.xy * iMisc.x;
#ifdef FLAT
  vec4 mv = modelViewMatrix * vec4(iPos + vec3(p.x, 0.0, p.y), 1.0);
#else
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  mv.xy += p;
#endif
  gl_Position = projectionMatrix * mv;
  vec2 g = vec2(mod(iMisc.z, 4.0), floor(iMisc.z / 4.0));
  vUv = vec2((g.x + uv.x) / 4.0, 1.0 - (g.y + 1.0 - uv.y) / 4.0);
  vCol = iCol;
}`;
const FRAG = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * vCol.a;
  if (a < 0.004) discard;
#ifdef ADD
  gl_FragColor = vec4(vCol.rgb * t.rgb * a, 1.0);
#else
  gl_FragColor = vec4(vCol.rgb * t.rgb, a);
#endif
  #include <colorspace_fragment>
}`;

class Layer {
  list: P[] = [];
  mesh: THREE.Mesh;
  private pos: THREE.InstancedBufferAttribute;
  private col: THREE.InstancedBufferAttribute;
  private misc: THREE.InstancedBufferAttribute;
  private geo: THREE.InstancedBufferGeometry;
  constructor(scene: THREE.Scene, map: THREE.Texture, readonly max: number, mode: 'add' | 'normal' | 'flat', order: number) {
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.misc = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    for (const a of [this.pos, this.col, this.misc]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.pos);
    geo.setAttribute('iCol', this.col);
    geo.setAttribute('iMisc', this.misc);
    geo.instanceCount = 0;
    this.geo = geo;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: map } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      defines: mode === 'add' ? { ADD: 1 } : mode === 'flat' ? { FLAT: 1 } : {},
      blending: mode === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
      polygonOffset: mode === 'flat',
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    scene.add(this.mesh);
  }

  add(p: P) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push(p);
  }

  update(dt: number) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.life -= dt;
      if (p.life <= 0) {
        L[i] = L[L.length - 1];
        L.pop();
        continue;
      }
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k;
      p.vz *= k;
      p.vy = p.vy * k + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.05 && p.g < 0) {
        p.y = 0.05;
        p.vx = p.vy = p.vz = 0;
        if (p.stick) p.life = Math.min(p.life, 0.25);
      }
      p.rot += p.vr * dt;
    }
    const P = this.pos.array as Float32Array, Co = this.col.array as Float32Array, M = this.misc.array as Float32Array;
    for (let i = 0; i < L.length; i++) {
      const p = L[i];
      const t = 1 - p.life / p.max;
      // quick in, slow out
      const fade = Math.min(1, t * 8) * Math.min(1, (1 - t) * 2.2);
      P[i * 3] = p.x;
      P[i * 3 + 1] = p.y;
      P[i * 3 + 2] = p.z;
      Co[i * 4] = p.col.r;
      Co[i * 4 + 1] = p.col.g;
      Co[i * 4 + 2] = p.col.b;
      Co[i * 4 + 3] = p.a * fade;
      M[i * 3] = p.s0 + (p.s1 - p.s0) * t;
      M[i * 3 + 1] = p.rot;
      M[i * 3 + 2] = p.cell;
    }
    this.geo.instanceCount = L.length;
    for (const a of [this.pos, this.col, this.misc]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, L.length * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const col = (hex: number, jitter = 0) => {
  const c = new THREE.Color(hex);
  if (jitter) c.offsetHSL(0, 0, rand(-jitter, jitter));
  return c;
};

export class Vfx {
  private glow: Layer;
  private soft: Layer;
  private ground: Layer;
  /** rain: 0 none, 1 downpour */
  rain = 0;
  private drops: THREE.LineSegments;
  private dropMat: THREE.ShaderMaterial;
  private splashT = 0;

  constructor(scene: THREE.Scene) {
    const map = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}fx/sheet.webp`);
    map.colorSpace = THREE.SRGBColorSpace;
    this.ground = new Layer(scene, map, 160, 'flat', 1);
    this.soft = new Layer(scene, map, 700, 'normal', 5);
    this.glow = new Layer(scene, map, 700, 'add', 6);

    // rain: streaks that fall through a box that follows the camera, all moved on the GPU
    const N = 4200, pos = new Float32Array(N * 6), seed = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) {
      const x = rand(-30, 30), y = rand(0, 22), z = rand(-30, 30), s = rand(0.85, 1.15);
      for (let e = 0; e < 2; e++) {
        pos.set([0, e, 0], i * 6 + e * 3);
        seed.set([x, y, z].map((v, j) => (j === 1 ? v : v)), i * 6 + e * 3);
      }
      seed[i * 6 + 1] = y;
      seed[i * 6 + 4] = y;
      // speed variation rides on the x seed's fraction
      seed[i * 6] = seed[i * 6 + 3] = x + (s - 1) * 0.001;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    this.dropMat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uA: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 seed;
        uniform float uT;
        uniform vec3 uC;
        uniform float uA;
        varying float vA;
        void main() {
          float y = mod(seed.y - uT * 19.0, 22.0);
          vec3 p = vec3(uC.x + seed.x, y, uC.z + seed.z);
          // a slanted streak; the top end is fainter
          p += position.y * vec3(0.12, 0.75, 0.05);
          vA = uA * (0.35 + 0.4 * (1.0 - position.y)) * smoothstep(0.0, 1.5, y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() { gl_FragColor = vec4(0.82, 0.88, 0.95, vA); }`,
      transparent: true,
      depthWrite: false,
    });
    this.drops = new THREE.LineSegments(g, this.dropMat);
    this.drops.frustumCulled = false;
    this.drops.renderOrder = 7;
    this.drops.visible = false;
    scene.add(this.drops);
  }

  private p(o: Partial<P> & { x: number; y: number; z: number; cell: number; col: THREE.Color }): P {
    const life = o.life ?? 1;
    return { vx: 0, vy: 0, vz: 0, g: 0, drag: 0, max: life, life, s0: 1, s1: 1, rot: rand(0, 6.28), vr: 0, a: 1, ...o };
  }

  /** Rising, spreading smoke. */
  smoke(at: THREE.Vector3, n: number, size = 1.4, dark = 0.45, life = 1.8) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.28), s = rand(0.4, 1.6);
      this.soft.add(this.p({
        x: at.x + rand(-0.3, 0.3), y: at.y + rand(0, 0.4), z: at.z + rand(-0.3, 0.3),
        vx: Math.cos(a) * s, vy: rand(0.8, 2), vz: Math.sin(a) * s, drag: 1.2, g: 0.4,
        life: life * rand(0.7, 1.2), s0: size * 0.5, s1: size * rand(1.6, 2.4), vr: rand(-0.6, 0.6),
        cell: pick(C.smoke), col: col(0xffffff).multiplyScalar(dark + rand(-0.08, 0.08)), a: 0.75,
      }));
    }
  }

  /** Ground dust kicked up: low, tan, quick. */
  dust(at: THREE.Vector3, n = 4, size = 1) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.28), s = rand(1, 2.6);
      this.soft.add(this.p({
        x: at.x, y: 0.25, z: at.z, vx: Math.cos(a) * s, vy: rand(0.3, 1), vz: Math.sin(a) * s, drag: 2.5,
        life: rand(0.6, 1.1), s0: size * 0.5, s1: size * 1.8, vr: rand(-1, 1),
        cell: pick(C.smoke), col: col(0xcdb48c, 0.05), a: 0.6,
      }));
    }
  }

  /** Bright flash and licks of flame. */
  fire(at: THREE.Vector3, n: number, size = 1) {
    this.glow.add(this.p({ x: at.x, y: at.y + 0.3, z: at.z, life: 0.18, s0: size * 2.2, s1: size * 3.4, cell: C.dot, col: col(0xffd27a), a: 1 }));
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.28), s = rand(0.5, 2.5) * size;
      this.glow.add(this.p({
        x: at.x + rand(-0.2, 0.2), y: at.y + rand(0, 0.3), z: at.z + rand(-0.2, 0.2),
        vx: Math.cos(a) * s, vy: rand(1.5, 3.5), vz: Math.sin(a) * s, drag: 2, g: 1.5,
        life: rand(0.35, 0.7), s0: size * rand(0.8, 1.3), s1: size * 0.3, vr: rand(-2, 2),
        cell: i % 3 ? C.burst : C.flame, col: col(i % 2 ? 0xff9a2a : 0xffc04a), a: 0.95,
      }));
    }
  }

  /** Hot sparks that shoot out and fall. */
  sparks(at: THREE.Vector3, n: number, speed = 6, hex = 0xffb347) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.28), s = rand(0.4, 1) * speed;
      this.glow.add(this.p({
        x: at.x, y: at.y + 0.2, z: at.z, vx: Math.cos(a) * s, vy: rand(2, 6), vz: Math.sin(a) * s, g: -14, drag: 0.6,
        life: rand(0.35, 0.8), s0: rand(0.12, 0.22), s1: 0.05, cell: C.dot, col: col(hex), a: 1,
      }));
    }
  }

  /** A burn mark left on the ground. */
  burn(x: number, z: number, size = 2) {
    this.ground.add(this.p({ x, y: 0.03, z, life: 14, s0: size, s1: size * 1.05, cell: pick(C.burn), col: col(0x0f0b08), a: 0.75 }));
  }

  /** Blood: a spray of drops and a stain on the ground. */
  blood(at: THREE.Vector3, n = 6, size = 1) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.28), s = rand(0.8, 3) * size;
      this.soft.add(this.p({
        x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * s, vy: rand(1, 3.5), vz: Math.sin(a) * s, g: -12,
        life: rand(0.4, 0.8), s0: rand(0.25, 0.45) * size, s1: rand(0.3, 0.55) * size, cell: pick(C.splat),
        col: col(0x6a0c0a, 0.05), a: 0.95, stick: true,
      }));
    }
    this.ground.add(this.p({ x: at.x + rand(-0.3, 0.3), y: 0.035, z: at.z + rand(-0.3, 0.3), life: 9, s0: 0.9 * size, s1: 1.5 * size, cell: pick(C.splat), col: col(0x4a0806), a: 0.8 }));
  }

  /** A cannon ball or boss landing: flash, fireball, sparks, smoke, dust and a burn mark. */
  explosion(at: THREE.Vector3, big = 1) {
    this.glow.add(this.p({ x: at.x, y: 1, z: at.z, life: 0.22, s0: 5 * big, s1: 8 * big, cell: C.dot, col: col(0xfff0c0), a: 1 }));
    this.glow.add(this.p({ x: at.x, y: 0.1, z: at.z, life: 0.5, s0: 1 * big, s1: 7 * big, cell: C.ring, col: col(0xffb060), a: 0.8 }));
    this.fire(at, Math.round(14 * big), 1.3 * big);
    this.sparks(at, Math.round(22 * big), 9 * big);
    this.smoke(at.clone().setY(0.6), Math.round(10 * big), 1.8 * big, 0.32, 2.6);
    this.dust(at, 6, 1.4 * big);
    this.burn(at.x, at.z, 2.4 * big);
  }

  /** Muzzle blast: a flash and a cloud of grey smoke. */
  muzzle(at: THREE.Vector3) {
    this.glow.add(this.p({ x: at.x, y: at.y, z: at.z, life: 0.12, s0: 1.8, s1: 2.6, cell: C.burst, col: col(0xffc060), a: 1 }));
    this.smoke(at, 6, 1.2, 0.7, 1.6);
  }

  /** One gout of flamethrower fire along (dx, dz). */
  flame(at: THREE.Vector3, dx: number, dz: number, speed: number) {
    for (let i = 0; i < 3; i++) {
      const s = speed * rand(0.75, 1.1);
      this.glow.add(this.p({
        x: at.x, y: at.y, z: at.z, vx: dx * s + rand(-1.2, 1.2), vy: rand(-0.3, 1.2), vz: dz * s + rand(-1.2, 1.2), drag: 1.4, g: 2.2,
        life: rand(0.45, 0.65), s0: 0.35, s1: rand(1.6, 2.4), vr: rand(-3, 3), cell: i ? C.burst : C.flame,
        col: col(i === 2 ? 0xff5a1a : 0xffa030), a: 0.9,
      }));
    }
    if (Math.random() < 0.35) this.smoke(at.clone().addScaledVector(new THREE.Vector3(dx, 0, dz), 3), 1, 1.2, 0.25, 1.2);
  }

  /** A glowing ember trailing behind a fire brick. */
  ember(at: THREE.Vector3) {
    this.glow.add(this.p({ x: at.x, y: at.y, z: at.z, vy: 0.6, life: 0.35, s0: 0.55, s1: 0.15, vr: 3, cell: C.burst, col: col(0xff8a2a), a: 0.85 }));
  }

  /** Splash: a ring on the water and a few drops. */
  splash(x: number, z: number, size = 1) {
    this.ground.add(this.p({ x, y: 0.05, z, life: 0.9, s0: 0.2 * size, s1: 2.2 * size, cell: C.ring, col: col(0xdfefff), a: 0.6 }));
    for (let i = 0; i < 5; i++) {
      const a = rand(0, 6.28), s = rand(0.5, 1.6) * size;
      this.soft.add(this.p({ x, y: 0.1, z, vx: Math.cos(a) * s, vy: rand(2, 4) * size, vz: Math.sin(a) * s, g: -14, life: 0.5, s0: 0.12, s1: 0.06, cell: C.dot, col: col(0xe8f4ff), a: 0.8 }));
    }
  }

  update(dt: number, t: number, cam: THREE.Camera, around: THREE.Vector3) {
    this.glow.update(dt);
    this.soft.update(dt);
    this.ground.update(dt);
    // rain falls around the camera's point of interest; drops hitting the ground ring outward
    this.drops.visible = this.rain > 0.02;
    if (!this.drops.visible) return;
    const u = this.dropMat.uniforms;
    u.uT.value = t;
    u.uC.value.set(around.x, 0, around.z);
    u.uA.value = this.rain;
    this.splashT += dt * this.rain * 70;
    while (this.splashT > 1) {
      this.splashT--;
      const x = around.x + rand(-18, 18), z = around.z + rand(-14, 14);
      this.ground.add(this.p({ x, y: 0.04, z, life: 0.45, s0: 0.05, s1: rand(0.35, 0.6), cell: C.ring, col: col(0xe6f0ff), a: 0.55 }));
    }
    void cam;
  }
}

/**
 * Water: two layers of ripples (three.js's water normal map) drifting in different directions,
 * a mirror-like surface that reflects a painted sky, and stronger ripples in the rain.
 */
export function waterMaterial(renderer: THREE.WebGLRenderer) {
  const n = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}fx/water.jpg`);
  n.wrapS = n.wrapT = THREE.RepeatWrapping;
  n.repeat.set(2.5, 2.5);
  n.anisotropy = 4;
  // the sky the water reflects: blue above, pale at the horizon, dark bank below
  const sky = new THREE.Scene();
  sky.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y;
      vec3 c = h > 0.0 ? mix(vec3(0.78,0.9,0.98), vec3(0.3,0.55,0.85), pow(h, 0.6)) : mix(vec3(0.45,0.5,0.4), vec3(0.2,0.24,0.18), -h);
      gl_FragColor = vec4(c, 1.0); }`,
  })));
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(sky, 0.02).texture;
  pm.dispose();
  const m = new THREE.MeshStandardMaterial({
    color: 0x1a4a66, roughness: 0.06, metalness: 0.1, envMap: env, envMapIntensity: 1.1,
    normalMap: n, normalScale: new THREE.Vector2(0.3, 0.3), transparent: true, opacity: 0.93,
  });
  const u = { uWT: { value: 0 } };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWT = u.uWT;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWT;')
      .replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = texture2D( normalMap, vNormalMapUv + vec2( uWT * 0.021, uWT * 0.013 ) ).xyz * 2.0 - 1.0;
          vec3 mapN2 = texture2D( normalMap, vNormalMapUv * 1.6 + vec2( -uWT * 0.017, uWT * 0.024 ) ).xyz * 2.0 - 1.0;
          mapN = vec3( mapN.xy + mapN2.xy, mapN.z * mapN2.z );
          mapN.xy *= normalScale;
          normal = normalize( tbn * mapN );
        #endif`,
      );
  };
  return {
    m,
    tick(t: number, rain: number) {
      u.uWT.value = t;
      const s = 0.3 + rain * 0.45;
      m.normalScale.set(s, s);
      m.roughness = 0.06 + rain * 0.14;
    },
  };
}
