import * as THREE from 'three';
import { PHONE } from './device';

/** meshes on this layer are drawn by the batcher, not one by one */
const HIDDEN = 7;

interface Bucket {
  geo: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  cast: boolean;
  receive: boolean;
  list: THREE.Mesh[];
  inst: THREE.InstancedMesh | null;
}

/**
 * Draws every plain mesh that shares its shape and material with others in one go (logs, planks,
 * machine parts), and skips what the camera cannot see. Call update() just before rendering.
 */
export class Batcher {
  private buckets = new Map<string, Bucket>();
  private keys = new WeakMap<object, string>();
  private n = 0;
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private ball = new THREE.Sphere();
  private group = new THREE.Group();

  constructor(private scene: THREE.Scene) {
    // the matrices are brought up to date here, once a frame
    scene.matrixWorldAutoUpdate = false;
    this.group.matrixAutoUpdate = false;
    scene.add(this.group);
  }

  private id(o: object) {
    let k = this.keys.get(o);
    if (!k) this.keys.set(o, (k = (this.n++).toString(36)));
    return k;
  }

  /** is this ball (nearly) on screen? The margin keeps shadows of things just off the edge. */
  sees(p: THREE.Vector3, r: number) {
    this.ball.center.copy(p);
    this.ball.radius = r;
    return this.frustum.intersectsSphere(this.ball);
  }

  look(camera: THREE.Camera) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }

  update(camera: THREE.Camera) {
    this.look(camera);
    this.scene.updateMatrixWorld();
    for (const b of this.buckets.values()) b.list.length = 0;
    const visit = (o: THREE.Object3D) => {
      if (!o.visible || o === this.group) return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && this.plain(mesh)) {
        const mt = mesh.material;
        const key = `${this.id(mesh.geometry)}|${Array.isArray(mt) ? mt.map((x) => this.id(x)).join() : this.id(mt)}|${+mesh.castShadow}${+mesh.receiveShadow}`;
        let b = this.buckets.get(key);
        if (!b) this.buckets.set(key, (b = { geo: mesh.geometry, material: mt, cast: mesh.castShadow, receive: mesh.receiveShadow, list: [], inst: null }));
        b.list.push(mesh);
      }
      for (const c of o.children) visit(c);
    };
    visit(this.scene);
    for (const [key, b] of this.buckets) {
      const n = b.list.length;
      if (!n) {
        if (b.inst) b.inst.visible = false;
        else this.buckets.delete(key);
        continue;
      }
      const together = n >= 3;
      for (const o of b.list) o.layers.set(together ? HIDDEN : 0);
      if (!together) {
        if (b.inst) b.inst.visible = false;
        continue;
      }
      if (!b.inst || b.inst.instanceMatrix.count < n) {
        b.inst?.removeFromParent();
        b.inst?.dispose();
        b.inst = new THREE.InstancedMesh(b.geo, b.material, Math.ceil(n * 1.5) + 4);
        b.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        b.inst.frustumCulled = false;
        b.inst.castShadow = b.cast;
        b.inst.receiveShadow = b.receive;
        this.group.add(b.inst);
      }
      if (!b.geo.boundingSphere) b.geo.computeBoundingSphere();
      const s = b.geo.boundingSphere!;
      let k = 0;
      for (const o of b.list) {
        this.ball.copy(s).applyMatrix4(o.matrixWorld);
        this.ball.radius += 3;
        if (this.frustum.intersectsSphere(this.ball)) b.inst.setMatrixAt(k++, o.matrixWorld);
      }
      b.inst.count = k;
      b.inst.visible = k > 0;
      b.inst.instanceMatrix.needsUpdate = true;
    }
  }

  private plain(m: THREE.Mesh) {
    if ((m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh) return false;
    if ((m.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry || m.renderOrder || m.morphTargetInfluences?.length) return false;
    const mt = m.material;
    return Array.isArray(mt) ? !mt.some((x) => x.transparent) : !mt.transparent;
  }
}

/**
 * Keeps the game smooth on slower devices: when frames take too long it lowers the resolution and
 * redraws the shadows less often. It never steps back up, so the picture does not flicker.
 */
export class Quality {
  level = 0;
  private avg = 16;
  private t = 0;
  private frame = 0;
  private static LEVELS = [
    { dpr: 2, every: 1 },
    { dpr: PHONE ? 1.3 : 1.5, every: 2 },
    { dpr: PHONE ? 1.05 : 1.15, every: 3 },
    { dpr: 0.85, every: 4 },
  ];

  constructor(private r: THREE.WebGLRenderer) {
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    if (PHONE) this.level = 1;
    this.apply();
  }

  private apply() {
    this.r.setPixelRatio(Math.min(devicePixelRatio, Quality.LEVELS[this.level].dpr));
  }

  /** ms: the real time since the last frame */
  tick(ms: number) {
    if (this.frame++ % Quality.LEVELS[this.level].every === 0) this.r.shadowMap.needsUpdate = true;
    // a hidden tab or a loading pause says nothing about speed
    if (ms > 400) return;
    this.avg += (ms - this.avg) * 0.05;
    this.t += ms;
    if (this.t > 3000 && this.avg > (PHONE ? 42 : 27) && this.level < Quality.LEVELS.length - 1) {
      this.level++;
      this.t = 0;
      this.avg = 16;
      this.apply();
    }
  }
}
