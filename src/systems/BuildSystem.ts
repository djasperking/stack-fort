import * as THREE from 'three';
import type { Game } from '../Game';
import { STRUCTURES, type StructureDef } from '../data/structures';
import { item } from '../data/items';
import { Assets, worldUVBox } from '../core/Assets';
import type { Box } from '../world/Collision';
import { flattenStatic } from '../core/mergeGroup';

export interface Structure {
  id: number;
  def: StructureDef;
  x: number; z: number;
  /** 0: runs east-west, 1: runs north-south. */
  rot: 0 | 1;
  hp: number;
  group: THREE.Group;
  /** Door leaf (swings open). */
  leaf: THREE.Object3D | null;
  open: boolean;
  box: Box | null;
  mats: THREE.MeshStandardMaterial[];
}

export type BuildTool = StructureDef | 'repair' | 'dismantle';
export const TOOLS: BuildTool[] = [...STRUCTURES, 'repair', 'dismantle'];

const REACH = 7;

/**
 * Base building around the bunker: a ghost preview that snaps to a 2 m grid,
 * placing pieces for materials, repairing and dismantling them, doors you can
 * open and close, and structures zombies damage and destroy.
 */
export class BuildSystem {
  active = false;
  toolIdx = 0;
  rot: 0 | 1 = 0;
  structures: Structure[] = [];
  /** Why the ghost can't be placed right now (null when it can). */
  blockReason: string | null = null;
  /** Structure under the cursor for repair / dismantle. */
  aimed: Structure | null = null;
  /** Door you could open or close with E. */
  nearDoor: Structure | null = null;
  private nextId = 1;
  private ghost: THREE.Group | null = null;
  private ghostKey = '';
  private ghostOk = new THREE.MeshBasicMaterial({ color: 0x6cff8a, transparent: true, opacity: 0.38, depthWrite: false });
  private ghostBad = new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.38, depthWrite: false });
  private zoneLine: THREE.LineLoop;
  private aim = new THREE.Vector3();
  private snap = { x: 0, z: 0 };

  constructor(private game: Game) {
    const z = game.world.buildZone;
    const pts = [[z.minX, z.minZ], [z.maxX, z.minZ], [z.maxX, z.maxZ], [z.minX, z.maxZ]].map(([x, zz]) => new THREE.Vector3(x, 0.06, zz));
    this.zoneLine = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xd9a441, transparent: true, opacity: 0.8 }));
    this.zoneLine.visible = false;
    game.scene.add(this.zoneLine);
  }

  get tool(): BuildTool { return TOOLS[this.toolIdx]; }

  toggle() {
    const g = this.game;
    if (this.active) { this.setActive(false); return; }
    if (!g.world.inBuildZone(g.player.pos.x, g.player.pos.z, 4)) {
      g.ui.toast('You can only build around your bunker (the dashed area on the minimap).', '#ff8a65');
      return;
    }
    this.setActive(true);
    g.ui.toast('Build mode: 1–7 choose · LMB place · R rotate · B to exit');
  }

  setActive(v: boolean) {
    this.active = v;
    this.zoneLine.visible = v;
    document.body.classList.toggle('building', v);
    if (!v && this.ghost) { this.ghost.visible = false; }
    this.aimed = null;
  }

  // ---------- meshes ----------
  private buildMesh(def: StructureDef, mats: THREE.MeshStandardMaterial[]): { group: THREE.Group; leaf: THREE.Object3D | null } {
    const g = new THREE.Group();
    const M = (id: string, tint: number, fb: number) => { const m = Assets.surface(id, tint, fb).clone(); m.userData.base = m.color.clone(); mats.push(m); return m; };
    const add = (parent: THREE.Object3D, sx: number, sy: number, sz: number, m: THREE.MeshStandardMaterial, x: number, y: number, z: number) => {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      if (m.userData.tile) worldUVBox(geo, sx, sy, sz, m.userData.tile);
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y + sy / 2, z);
      mesh.castShadow = true; mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const [w, h] = def.size;
    const wood = () => M('weathered_planks', 0xc8b49a, 0x7a5a3c);
    const darkWood = () => M('wooden_rough_planks', 0x9a8470, 0x5a4430);
    const steel = () => M('rusty_metal_02', 0xb0b4b8, 0x6e7378);
    let leaf: THREE.Object3D | null = null;
    if (def.kind === 'wall' && def.material === 'wood') {
      const planks = wood(), frame = darkWood();
      for (const sx of [-1, 1]) add(g, 0.14, h, 0.2, frame, sx * (w / 2 - 0.07), 0, 0);
      for (const y of [0.45, 1.95]) add(g, w - 0.1, 0.12, 0.08, frame, 0, y, -0.07);
      const n = 7, bw = (w - 0.28) / n;
      for (let i = 0; i < n; i++) add(g, bw - 0.02, h - 0.1 - (i % 3) * 0.06, 0.06, planks, -w / 2 + 0.14 + bw * (i + 0.5), 0.02, 0.04);
    } else if (def.kind === 'wall') {
      const sheet = M('rusty_corrugated_iron', 0xb8b0a8, 0x7a6a5a), post = steel();
      for (const sx of [-1, 1]) add(g, 0.1, h, 0.12, post, sx * (w / 2 - 0.05), 0, 0);
      add(g, w - 0.04, h - 0.1, 0.05, sheet, 0, 0.05, 0.05);
      add(g, w - 0.1, 0.1, 0.08, post, 0, 1.2, -0.05);
    } else if (def.kind === 'door') {
      const frame = def.material === 'wood' ? darkWood() : steel();
      const panel = def.material === 'wood' ? wood() : M('rusty_corrugated_iron', 0xa8a098, 0x6a5a4a);
      for (const sx of [-1, 1]) add(g, 0.14, h, 0.22, frame, sx * (w / 2 - 0.07), 0, 0);
      add(g, w, 0.3, 0.22, frame, 0, h - 0.3, 0);
      const hinge = new THREE.Group();
      hinge.position.set(-w / 2 + 0.15, 0, 0);
      const lw = w - 0.32, lh = h - 0.38;
      add(hinge, lw, lh, 0.08, panel, lw / 2, 0.04, 0);
      add(hinge, lw - 0.1, 0.12, 0.1, frame, lw / 2, 0.5, 0);
      add(hinge, lw - 0.1, 0.12, 0.1, frame, lw / 2, lh - 0.5, 0);
      add(hinge, 0.06, 0.18, 0.14, M('rusty_metal_02', 0x404040, 0x303030), lw - 0.15, 1.0, 0);
      g.add(hinge);
      leaf = hinge;
    } else {
      // barricade: a beam on crossed logs with sharpened stakes both ways
      const logM = M('pine_bark', 0xb0a090, 0x4a3628), stakeM = darkWood();
      add(g, w, 0.16, 0.16, logM, 0, 0.75, 0);
      for (const sx of [-0.7, 0.7]) for (const a of [-0.6, 0.6]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.25, 7), logM);
        leg.position.set(sx, 0.55, 0);
        leg.rotation.x = a;
        leg.castShadow = true;
        g.add(leg);
      }
      for (let i = 0; i < 5; i++) {
        const stake = new THREE.Mesh(new THREE.ConeGeometry(0.05, 1.1, 6), stakeM);
        stake.position.set(-0.8 + i * 0.4, 0.85, 0);
        stake.rotation.x = (i % 2 ? 1 : -1) * 1.05;
        stake.castShadow = true;
        g.add(stake);
      }
    }
    if (!leaf) flattenStatic(g);
    return { group: g, leaf };
  }

  private footprint(def: StructureDef, x: number, z: number, rot: 0 | 1, shrink = 0) {
    const [w, , d] = def.size;
    const hx = (rot === 0 ? w : d) / 2 - (rot === 0 ? shrink : 0);
    const hz = (rot === 0 ? d : w) / 2 - (rot === 1 ? shrink : 0);
    return { minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
  }

  private addCollision(s: Structure) {
    const f = this.footprint(s.def, s.x, s.z, s.rot);
    s.box = this.game.world.col.add(f.minX, 0, f.minZ, f.maxX, s.def.size[1], f.maxZ, s.def.kind !== 'barricade');
    s.box.owner = s;
  }

  private removeCollision(s: Structure) {
    if (s.box) this.game.world.col.remove(s.box);
    s.box = null;
  }

  /** Zombies plan around structures; they only break through when going around is much longer. */
  private refreshNav() {
    this.game.world.nav.setSoft(this.structures.filter((s) => s.box).map((s) => s.box!), 0.35);
    // the way through changed: zombies rethink their routes right away
    for (const z of this.game.zombies.zombies) {
      z.path = null;
      z.repathT = 0;
      if (z.bashing && !this.structures.includes(z.bashing)) { z.bashing = null; z.windup = -1; }
    }
  }

  // ---------- placing ----------
  private snapTo(x: number, z: number, rot: 0 | 1) {
    if (rot === 0) { this.snap.x = Math.round((x - 1) / 2) * 2 + 1; this.snap.z = Math.round(z / 2) * 2; }
    else { this.snap.x = Math.round(x / 2) * 2; this.snap.z = Math.round((z - 1) / 2) * 2 + 1; }
    return this.snap;
  }

  private checkPlace(def: StructureDef, x: number, z: number, rot: 0 | 1): string | null {
    const g = this.game;
    const f = this.footprint(def, x, z, rot);
    const zone = g.world.buildZone;
    if (f.minX < zone.minX || f.maxX > zone.maxX || f.minZ < zone.minZ || f.maxZ > zone.maxZ) return 'Outside the build zone';
    if (Math.hypot(x - g.player.pos.x, z - g.player.pos.z) > REACH) return 'Too far away';
    if (this.structures.some((s) => s.x === x && s.z === z && s.rot === rot)) return 'Something is already built here';
    const t = this.footprint(def, x, z, rot, 0.15);
    for (const b of g.world.col.boxes) {
      if (b.owner && (b.owner as Structure).rot !== rot) continue; // walls may meet at corners
      if (b.maxY < 0.25) continue;
      if (b.maxX > t.minX && b.minX < t.maxX && b.maxZ > t.minZ && b.minZ < t.maxZ) return 'Blocked';
    }
    const p = g.player.pos;
    const inside = (px: number, pz: number, r: number) => px + r > f.minX && px - r < f.maxX && pz + r > f.minZ && pz - r < f.maxZ;
    if (inside(p.x, p.z, g.player.radius)) return "You're standing in the way";
    if (g.zombies.zombies.some((zz) => zz.alive && inside(zz.pos.x, zz.pos.z, zz.radius))) return 'A zombie is in the way';
    for (const c of def.cost) if (g.inv.count(c.id) < c.qty) return `Need ${c.qty}× ${item(c.id).name}`;
    return null;
  }

  /** Build a piece (also used by the debug API). Returns the new structure, or null with a reason toast. */
  place(def: StructureDef, x: number, z: number, rot: 0 | 1, free = false): Structure | null {
    const g = this.game;
    if (!free) {
      const why = this.checkPlace(def, x, z, rot);
      if (why) { g.ui.toast(why, '#ff8a65'); return null; }
      for (const c of def.cost) g.inv.remove(c.id, c.qty);
    }
    const mats: THREE.MeshStandardMaterial[] = [];
    const { group, leaf } = this.buildMesh(def, mats);
    group.position.set(x, 0, z);
    group.rotation.y = rot === 0 ? 0 : Math.PI / 2;
    g.scene.add(group);
    const s: Structure = { id: this.nextId++, def, x, z, rot, hp: def.hp, group, leaf, open: false, box: null, mats };
    this.structures.push(s);
    this.addCollision(s);
    this.refreshNav();
    if (!free) {
      g.sound.hit(group.position);
      g.noise(group.position, 9, true);
    }
    return s;
  }

  // ---------- damage, repair, removal ----------
  private tint(s: Structure) {
    const k = 0.4 + 0.6 * Math.max(0, s.hp / s.def.hp);
    for (const m of s.mats) m.color.copy(m.userData.base as THREE.Color).multiplyScalar(k);
    // badly damaged pieces sag a little
    s.group.rotation.z = s.hp < s.def.hp * 0.35 ? (s.id % 2 ? 0.035 : -0.035) : 0;
  }

  damage(s: Structure, amount: number) {
    if (!this.structures.includes(s)) return;
    s.hp -= amount;
    this.tint(s);
    const g = this.game;
    g.effects.impact(new THREE.Vector3(s.x, 1.1, s.z), new THREE.Vector3(0, 1, 0));
    if (s.hp <= 0) {
      this.remove(s);
      g.sound.hit(new THREE.Vector3(s.x, 1, s.z));
      g.noise(new THREE.Vector3(s.x, 0, s.z), 14, false);
      if (Math.hypot(s.x - g.player.pos.x, s.z - g.player.pos.z) < 60) g.ui.toast(`Your ${s.def.name} was destroyed!`, '#ff6b5a');
    }
  }

  private remove(s: Structure) {
    this.removeCollision(s);
    this.game.scene.remove(s.group);
    this.structures = this.structures.filter((x) => x !== s);
    if (this.aimed === s) this.aimed = null;
    if (this.nearDoor === s) this.nearDoor = null;
    this.refreshNav();
  }

  private repair(s: Structure) {
    const g = this.game;
    if (s.hp >= s.def.hp) { g.ui.toast(`${s.def.name} is in good shape.`); return; }
    if (!g.inv.has(s.def.repairWith)) { g.ui.toast(`Need 1× ${item(s.def.repairWith).name} to repair.`, '#ff8a65'); return; }
    g.inv.remove(s.def.repairWith, 1);
    s.hp = Math.min(s.def.hp, s.hp + s.def.hp * 0.35);
    this.tint(s);
    g.sound.hit(s.group.position);
    g.noise(s.group.position, 7, true);
    g.ui.toast(`Repaired ${s.def.name} (${Math.round(s.hp)}/${s.def.hp})`, '#9be37a');
  }

  private dismantle(s: Structure) {
    const g = this.game;
    const refund = s.def.cost.map((c) => ({ id: c.id, qty: Math.floor(c.qty * 0.5 * Math.max(0.3, s.hp / s.def.hp)) })).filter((c) => c.qty > 0);
    this.remove(s);
    let lost = false;
    for (const r of refund) { const got = g.inv.add(r.id, r.qty); if (got > 0) g.ui.feed(r.id, got); if (got < r.qty) lost = true; }
    g.sound.rummage();
    g.ui.toast(lost ? `Dismantled ${s.def.name}. Some materials were too heavy to carry.` : `Dismantled ${s.def.name}`);
  }

  // ---------- doors ----------
  toggleDoor(s: Structure) {
    const g = this.game;
    if (s.open) {
      const f = this.footprint(s.def, s.x, s.z, s.rot);
      const inside = (px: number, pz: number, r: number) => px + r > f.minX && px - r < f.maxX && pz + r > f.minZ && pz - r < f.maxZ;
      if (inside(g.player.pos.x, g.player.pos.z, g.player.radius) || g.zombies.zombies.some((z) => z.alive && inside(z.pos.x, z.pos.z, z.radius))) {
        g.ui.toast("Something's in the doorway.");
        return;
      }
      s.open = false;
      this.addCollision(s);
    } else {
      s.open = true;
      this.removeCollision(s);
    }
    this.refreshNav();
    g.sound.click();
    g.noise(s.group.position, 4, true);
  }

  // ---------- per frame ----------
  /** Structure the aim point is on (for repair / dismantle). */
  private structureAt(x: number, z: number): Structure | null {
    let best: Structure | null = null, bd = Infinity;
    for (const s of this.structures) {
      const f = this.footprint(s.def, s.x, s.z, s.rot);
      const dx = Math.max(f.minX - x, 0, x - f.maxX), dz = Math.max(f.minZ - z, 0, z - f.maxZ);
      const d = Math.hypot(dx, dz);
      if (d < 0.6 && d < bd && Math.hypot(s.x - this.game.player.pos.x, s.z - this.game.player.pos.z) < REACH) { bd = d; best = s; }
    }
    return best;
  }

  /** Behind the shoulder: the structure straight under the crosshair. */
  private lookedAt(): Structure | null {
    const g = this.game;
    if (g.cam.mode === 'top') return null;
    const dir = g.camera.getWorldDirection(new THREE.Vector3());
    const hit = g.world.col.raycast(g.camera.position, dir, 14);
    if (!hit) return null;
    const p = hit.point.clone().addScaledVector(dir, 0.05);
    for (const s of this.structures) {
      const b = s.box ?? { ...this.footprint(s.def, s.x, s.z, s.rot), minY: 0, maxY: s.def.size[1] };
      if (p.x > b.minX - 0.05 && p.x < b.maxX + 0.05 && p.z > b.minZ - 0.05 && p.z < b.maxZ + 0.05 && p.y < s.def.size[1] + 0.1) {
        return Math.hypot(s.x - g.player.pos.x, s.z - g.player.pos.z) < REACH ? s : null;
      }
    }
    return null;
  }

  update(dt: number) {
    const g = this.game;
    const { input } = g;
    // door swing animation
    for (const s of this.structures) if (s.leaf) s.leaf.rotation.y += ((s.open ? -Math.PI / 2 : 0) - s.leaf.rotation.y) * Math.min(1, dt * 8);

    if (this.active && (g.health.dead || g.uiOpen || !g.world.inBuildZone(g.player.pos.x, g.player.pos.z, 8))) this.setActive(false);

    // doors: E when nothing else is targeted
    this.nearDoor = null;
    if (!this.active && !g.health.dead && !g.uiOpen && !g.loot.target && !g.interact.target) {
      let bd = 2.7;
      for (const s of this.structures) {
        if (s.def.kind !== 'door') continue;
        const d = Math.hypot(s.x - g.player.pos.x, s.z - g.player.pos.z);
        if (d < bd) { bd = d; this.nearDoor = s; }
      }
      if (this.nearDoor && input.pressed('KeyE')) this.toggleDoor(this.nearDoor);
    }

    if (!this.active) { if (this.ghost) this.ghost.visible = false; return; }

    for (let i = 0; i < TOOLS.length; i++) if (input.pressed(`Digit${i + 1}`)) this.toolIdx = i;
    if (input.pressed('KeyR')) this.rot = this.rot === 0 ? 1 : 0;
    g.cam.groundAim(this.aim);
    const tool = this.tool;

    if (typeof tool === 'string') {
      if (this.ghost) this.ghost.visible = false;
      this.aimed = this.lookedAt() ?? this.structureAt(this.aim.x, this.aim.z);
      this.blockReason = this.aimed ? null : 'Aim at something you built';
      if (this.aimed && input.mousePressed(0)) {
        if (tool === 'repair') this.repair(this.aimed); else this.dismantle(this.aimed);
      }
      return;
    }

    this.aimed = null;
    const { x, z } = this.snapTo(this.aim.x, this.aim.z, this.rot);
    this.blockReason = this.checkPlace(tool, x, z, this.rot);
    const key = tool.id;
    if (!this.ghost || this.ghostKey !== key) {
      if (this.ghost) g.scene.remove(this.ghost);
      this.ghost = this.buildMesh(tool, []).group;
      this.ghost.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; } });
      this.ghostKey = key;
      g.scene.add(this.ghost);
    }
    const mat = this.blockReason ? this.ghostBad : this.ghostOk;
    this.ghost.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.material = mat; });
    this.ghost.visible = true;
    this.ghost.position.set(x, 0.01, z);
    this.ghost.rotation.y = this.rot === 0 ? 0 : Math.PI / 2;
    if (input.mousePressed(0) && !this.blockReason) this.place(tool, x, z, this.rot);
  }

  prompt(): string | null {
    const g = this.game;
    if (g.uiOpen) return null;
    if (this.active) {
      const t = this.tool;
      if (typeof t === 'string') {
        if (!this.aimed) return `<span class="dim">${this.blockReason}</span>`;
        const s = this.aimed;
        const hp = `${Math.ceil(s.hp)}/${s.def.hp}`;
        return t === 'repair' ? `[LMB] Repair ${s.def.name} <span class="dim">(${hp} · uses 1 ${item(s.def.repairWith).name})</span>`
          : `[LMB] Dismantle ${s.def.name} <span class="dim">(${hp} · get back some materials)</span>`;
      }
      return this.blockReason ? `<span class="bad">${this.blockReason}</span>` : `[LMB] Build ${t.name} <span class="dim">[R] rotate</span>`;
    }
    if (this.nearDoor) return `[E] ${this.nearDoor.open ? 'Close' : 'Open'} ${this.nearDoor.def.name} <span class="dim">(${Math.ceil(this.nearDoor.hp)}/${this.nearDoor.def.hp})</span>`;
    return null;
  }
}
