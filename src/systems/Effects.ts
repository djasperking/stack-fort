import * as THREE from 'three';

interface Particle { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; max: number; gravity: number }
interface Tracer { line: THREE.Line; life: number }

/** Blood, impact dust, tracers, muzzle flash and blood pools. All pooled. */
export class Effects {
  private particles: Particle[] = [];
  private tracers: Tracer[] = [];
  private decals: THREE.Mesh[] = [];
  private decalIdx = 0;
  private particleGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
  private bloodMat = new THREE.MeshBasicMaterial({ color: 0x5a0d0d });
  private dustMat = new THREE.MeshBasicMaterial({ color: 0x8c8577 });
  private sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  private tracerMat = new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.8 });
  private flash: THREE.PointLight;
  private flashMesh: THREE.Mesh;
  private flashT = 0;

  constructor(private scene: THREE.Scene) {
    this.flash = new THREE.PointLight(0xffc06a, 0, 14, 1.5);
    scene.add(this.flash);
    this.flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.9 }));
    this.flashMesh.visible = false;
    scene.add(this.flashMesh);
    const decalGeo = new THREE.CircleGeometry(1, 9);
    decalGeo.rotateX(-Math.PI / 2);
    const decalMat = new THREE.MeshBasicMaterial({ color: 0x3a0808, transparent: true, opacity: 0.75, depthWrite: false });
    for (let i = 0; i < 40; i++) {
      const d = new THREE.Mesh(decalGeo, decalMat);
      d.visible = false;
      d.renderOrder = 1;
      scene.add(d);
      this.decals.push(d);
    }
  }

  private spawn(pos: THREE.Vector3, vel: THREE.Vector3, mat: THREE.Material, life: number, gravity: number, scale = 1) {
    let p = this.particles.find((q) => q.life <= 0);
    if (!p) {
      if (this.particles.length > 260) return;
      p = { mesh: new THREE.Mesh(this.particleGeo, mat), vel: new THREE.Vector3(), life: 0, max: 1, gravity };
      this.scene.add(p.mesh);
      this.particles.push(p);
    }
    p.mesh.material = mat;
    p.mesh.position.copy(pos);
    p.mesh.scale.setScalar(scale);
    p.mesh.visible = true;
    p.vel.copy(vel);
    p.life = p.max = life;
    p.gravity = gravity;
  }

  blood(point: THREE.Vector3, dir: THREE.Vector3, amount = 10) {
    for (let i = 0; i < amount; i++) {
      const v = new THREE.Vector3(dir.x + (Math.random() - 0.5) * 1.4, Math.random() * 1.2 + 0.2, dir.z + (Math.random() - 0.5) * 1.4).multiplyScalar(2 + Math.random() * 2.5);
      this.spawn(point, v, this.bloodMat, 0.5 + Math.random() * 0.4, 14, 0.7 + Math.random() * 0.8);
    }
  }

  bloodPool(x: number, z: number, size: number) {
    const d = this.decals[this.decalIdx++ % this.decals.length];
    d.position.set(x, 0.035 + Math.random() * 0.005, z);
    d.scale.setScalar(size);
    d.rotation.y = Math.random() * 6;
    d.visible = true;
  }

  impact(point: THREE.Vector3, normal: THREE.Vector3) {
    for (let i = 0; i < 6; i++) {
      const v = normal.clone().multiplyScalar(2 + Math.random() * 2).add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2));
      this.spawn(point, v, i < 2 ? this.sparkMat : this.dustMat, 0.35 + Math.random() * 0.3, 9, 0.6);
    }
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3) {
    let t = this.tracers.find((q) => q.life <= 0);
    if (!t) {
      const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
      t = { line: new THREE.Line(geo, this.tracerMat.clone()), life: 0 };
      this.scene.add(t.line);
      this.tracers.push(t);
    }
    const pos = t.line.geometry.attributes.position as THREE.BufferAttribute;
    // start the tracer a little ahead of the muzzle so it reads as a streak
    const start = from.clone().lerp(to, Math.min(0.15, 1.5 / Math.max(1, from.distanceTo(to))));
    pos.setXYZ(0, start.x, start.y, start.z);
    pos.setXYZ(1, to.x, to.y, to.z);
    pos.needsUpdate = true;
    t.line.geometry.computeBoundingSphere();
    t.line.visible = true;
    t.life = 0.07;
  }

  muzzleFlash(at: THREE.Vector3) {
    this.flash.position.copy(at);
    this.flash.intensity = 30;
    this.flashMesh.position.copy(at);
    this.flashMesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    this.flashMesh.visible = true;
    this.flashT = 0.05;
  }

  update(dt: number) {
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.04) { p.mesh.position.y = 0.04; p.vel.set(0, 0, 0); }
      if (p.life <= 0) p.mesh.visible = false;
    }
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      (t.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, t.life / 0.07) * 0.8;
      if (t.life <= 0) t.line.visible = false;
    }
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) { this.flash.intensity = 0; this.flashMesh.visible = false; }
    }
  }
}
