import * as THREE from 'three';
import type { Game } from '../Game';
import { buildBike, buildCar, buildHelicopter, type VehicleMesh } from '../world/VehicleModels';
import { clamp, damp } from '../core/math';
import { HALF } from '../world/World';

export type VehicleKind = 'pickup' | 'bike' | 'heli';

interface Spec {
  name: string;
  maxSpeed: number; reverse: number; accel: number; brake: number;
  steerMax: number; wheelBase: number;
  /** Collision circles along the body: [offset forward, radius]. */
  circles: [number, number][];
  camDist: number; camHeight: number;
  /** Fuel used per metre (tank = 1). */
  burn: number;
}

const SPECS: Record<VehicleKind, Spec> = {
  pickup: { name: 'Pickup truck', maxSpeed: 21, reverse: 6, accel: 7.5, brake: 16, steerMax: 0.6, wheelBase: 3.2, circles: [[-1.75, 1.0], [0, 1.0], [1.75, 1.0]], camDist: 8.5, camHeight: 2.4, burn: 1 / 3200 },
  bike: { name: 'Dirt bike', maxSpeed: 19, reverse: 3, accel: 9, brake: 14, steerMax: 0.7, wheelBase: 1.45, circles: [[-0.55, 0.45], [0.55, 0.45]], camDist: 5.6, camHeight: 1.9, burn: 1 / 4200 },
  heli: { name: 'Rescue helicopter', maxSpeed: 32, reverse: 8, accel: 6, brake: 6, steerMax: 0, wheelBase: 1, circles: [[-1.2, 1.3], [1.0, 1.3], [-4.5, 0.5]], camDist: 14, camHeight: 3.5, burn: 1 / 9000 },
};

export class Vehicle {
  readonly spec: Spec;
  pos = new THREE.Vector3();
  yaw = 0;
  /** Forward speed, m/s (negative = reversing). */
  speed = 0;
  steer = 0;
  /** Helicopter: vertical speed, sideways drift, rotor 0..1. */
  vy = 0;
  side = 0;
  rotor = 0;
  fuel = 1;
  hp = 100;
  /** Why it can't be used yet (story), or null when it works. */
  lock: string | null = null;
  private wheelSpin = 0;
  private pitchVis = 0;
  private rollVis = 0;

  constructor(readonly kind: VehicleKind, readonly mesh: VehicleMesh) {
    this.spec = SPECS[kind];
  }

  get fwd() { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  get right() { return new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw)); }
  /** Vehicle-space point to world space. */
  toWorld(local: THREE.Vector3, out = new THREE.Vector3()) {
    return out.copy(local).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).add(this.pos);
  }

  /** Copy physics state onto the model: position, wheel spin and steer, body roll/pitch, rotors. */
  sync(dt: number, accel: number) {
    const m = this.mesh;
    m.root.position.copy(this.pos);
    m.root.rotation.y = this.yaw;
    if (this.kind === 'heli') {
      // nose dips when accelerating forward, banks into turns and sideways drift
      this.pitchVis = damp(this.pitchVis, clamp(this.speed / this.spec.maxSpeed, -1, 1) * 0.22 + accel * 0.015, 3, dt);
      this.rollVis = damp(this.rollVis, -this.side * 0.04 - this.steer * 0.25, 3, dt);
      m.body.rotation.set(this.pitchVis, 0, this.rollVis);
      m.rotor!.rotation.y += this.rotor * 28 * dt;
      m.tailRotor!.rotation.x += this.rotor * 40 * dt;
      return;
    }
    this.wheelSpin += (this.speed * dt) / m.wheelRadius;
    for (const w of m.wheels) w.rotation.x = this.wheelSpin;
    for (const s of m.steer) s.rotation.y = this.steer;
    if (this.kind === 'bike') {
      // lean into turns like a real bike
      const lean = clamp(-0.7 * (this.speed * this.speed * Math.tan(this.steer)) / (this.spec.wheelBase * 9.8), -0.5, 0.5);
      this.rollVis = damp(this.rollVis, lean, 6, dt);
      m.root.rotation.z = this.rollVis;
      m.root.rotation.order = 'YZX';
    } else {
      // body squats under acceleration and rolls out in corners
      this.pitchVis = damp(this.pitchVis, clamp(-accel * 0.006, -0.05, 0.05), 6, dt);
      const lat = (this.speed * this.speed * Math.tan(this.steer)) / this.spec.wheelBase;
      this.rollVis = damp(this.rollVis, clamp(lat * 0.004, -0.06, 0.06), 5, dt);
      m.body.rotation.set(this.pitchVis, 0, this.rollVis);
    }
  }
}

/** Vehicles you can get into: the pickup (story), the farm dirt bike and the rescue helicopter. */
export class VehicleSystem {
  readonly list: Vehicle[] = [];
  driving: Vehicle | null = null;
  near: Vehicle | null = null;
  private lastMouse = 0;
  private engineT = 0;

  constructor(private game: Game) {
    const w = game.world;
    this.add('pickup', buildCar('pickup', { color: 0x2f4a5e }), w.pickupSpot, 0);
    this.add('bike', buildBike(0xc8541e), w.bikeSpot, -Math.PI * 0.5);
    const heli = this.add('heli', buildHelicopter(), w.helipad, -Math.PI / 2);
    for (const b of heli.mesh.blades ?? []) b.visible = false;
    heli.lock = 'The main rotor blades are missing.';
    this.get('bike').fuel = 0.6;
  }

  private add(kind: VehicleKind, mesh: VehicleMesh, at: THREE.Vector3, yaw: number) {
    const v = new Vehicle(kind, mesh);
    v.pos.copy(at); v.yaw = yaw;
    this.game.scene.add(mesh.root);
    v.sync(0, 0);
    this.list.push(v);
    return v;
  }

  /** Keep people (player, survivors, zombies) out of parked or moving vehicles. */
  pushOut(pos: THREE.Vector3, r: number) {
    for (const v of this.list) {
      if (v === this.driving && pos === this.game.player.pos) continue;
      if (Math.abs(pos.x - v.pos.x) > 7 || Math.abs(pos.z - v.pos.z) > 7 || pos.y > v.pos.y + 2.2) continue;
      const f = v.fwd;
      for (const [off, cr] of v.spec.circles) {
        const cx = v.pos.x + f.x * off, cz = v.pos.z + f.z * off;
        const dx = pos.x - cx, dz = pos.z - cz;
        const d = Math.hypot(dx, dz), min = cr + r;
        if (d < min && d > 1e-4) { pos.x = cx + (dx / d) * min; pos.z = cz + (dz / d) * min; }
      }
    }
  }

  get(kind: VehicleKind) { return this.list.find((v) => v.kind === kind)!; }

  /** Show or hide the helicopter's rotor blades (story: missing until repaired). */
  setBlades(on: boolean) { for (const b of this.get('heli').mesh.blades ?? []) b.visible = on; }

  enter(v: Vehicle) {
    const g = this.game;
    if (v.lock && !g.story?.tryUnlock(v)) { if (v.kind !== 'pickup' || !g.story) g.ui.toast(v.lock, '#ffb36b'); return; }
    if (v.fuel <= 0.02) {
      if (g.inv.count('fuel_can') > 0) { g.inv.remove('fuel_can', 1); v.fuel = 1; g.ui.toast('Refuelled with a fuel can.', '#9be37a'); }
      else { g.ui.toast(`The ${v.spec.name.toLowerCase()} is out of fuel. Find a fuel can.`, '#ffb36b'); return; }
    }
    if (v.hp <= 0) { g.ui.toast('Wrecked beyond repair.', '#ff8a65'); return; }
    this.driving = v;
    g.player.crouching = false;
    g.player.flashlightOn = false;
    g.cam.yaw = v.yaw + Math.PI;
    g.sound.engineStart?.(v.kind);
    g.events.emit('vehicle:enter', v.kind);
  }

  exit() {
    const v = this.driving;
    if (!v) return;
    const g = this.game;
    if (Math.abs(v.speed) > 3) { g.ui.toast('Slow down before getting out.'); return; }
    if (v.kind === 'heli' && v.pos.y > 0.4) { g.ui.toast('Land first (hold C or Ctrl to descend).'); return; }
    this.driving = null;
    const out = v.toWorld(v.mesh.exit);
    // find a free spot to stand
    out.y = 0;
    g.world.col.resolve(out, g.player.radius, g.player.height, 0.4);
    g.player.pos.copy(out);
    g.player.vel.set(0, 0, 0);
    g.player.yaw = v.yaw;
    v.steer = 0;
    g.events.emit('vehicle:exit', v.kind);
  }

  update(dt: number) {
    const g = this.game;
    const { input } = g;
    for (const v of this.list) {
      if (v !== this.driving) {
        // parked: helicopter rotor winds down, cars roll to a stop
        v.speed = damp(v.speed, 0, 3, dt);
        v.rotor = Math.max(0, v.rotor - dt * 0.25);
        if (v.kind === 'heli' && v.pos.y > 0) { v.vy -= 9.8 * dt; v.pos.y = Math.max(0, v.pos.y + v.vy * dt); if (v.pos.y === 0) v.vy = 0; }
        v.sync(dt, 0);
      }
      for (const l of v.mesh.lights) (l as THREE.SpotLight).intensity = v === this.driving && g.day.isNight ? (v.kind === 'heli' ? 60 : 40) : 0;
    }

    if (!this.driving) {
      // nearest vehicle you could get into
      this.near = null;
      if (g.health.dead || g.uiOpen) return;
      let best = 3.4;
      for (const v of this.list) {
        const d = Math.hypot(v.pos.x - g.player.pos.x, v.pos.z - g.player.pos.z) - (v.kind === 'heli' ? 1 : 0);
        if (d < best) { best = d; this.near = v; }
      }
      if (this.near && input.pressed('KeyE') && !g.loot.target && !g.interact.target && !g.survivors?.near) this.enter(this.near);
      return;
    }

    const v = this.driving;
    if (input.pressed('KeyE')) { this.exit(); if (!this.driving) return; }
    if (g.health.dead) { this.driving = null; return; }
    const fwdIn = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0) + input.padMoveY;
    const turnIn = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0) + input.padMoveX;
    const before = v.speed;
    if (v.kind === 'heli') this.fly(v, dt, clamp(fwdIn, -1, 1), clamp(turnIn, -1, 1));
    else this.drive(v, dt, clamp(fwdIn, -1, 1), clamp(turnIn, -1, 1), input.down('Space'));
    const accel = (v.speed - before) / Math.max(dt, 1e-4);
    v.fuel = Math.max(0, v.fuel - Math.abs(v.speed) * dt * v.spec.burn);
    if (v.fuel <= 0 && v.kind !== 'heli') { v.speed = damp(v.speed, 0, 1.5, dt); }
    v.sync(dt, accel);

    // the player rides in the seat: hips on the seat, following the body's lean and pitch
    // (the seated clip has its hips 0.56 m up and 0.32 m behind the character origin)
    const lean = v.kind === 'bike' ? v.mesh.root : v.mesh.body;
    lean.updateMatrixWorld(true);
    const seat = new THREE.Vector3(v.mesh.seat.x, v.mesh.seat.y - 0.56, v.mesh.seat.z + 0.32);
    if (v.kind === 'bike') v.mesh.root.localToWorld(seat); else v.mesh.body.localToWorld(seat);
    g.player.pos.copy(seat);
    g.player.yaw = v.yaw;

    // engine noise draws zombies; a moving car is loud
    this.engineT -= dt;
    if (this.engineT <= 0) {
      this.engineT = 0.6;
      const loud = v.kind === 'heli' ? 60 : v.kind === 'bike' ? 26 : 22;
      g.noise(v.pos, loud * (0.4 + Math.min(1, Math.abs(v.speed) / 10) * 0.6), true);
    }
    g.sound.engine?.(v.kind, Math.abs(v.speed) / v.spec.maxSpeed, v.rotor);

    // camera swings back behind the vehicle when you stop steering it with the mouse
    if (Math.abs(input.mouseDX) + Math.abs(input.mouseDY) > 0.5) this.lastMouse = g.time;
    if (g.time - this.lastMouse > 1.2 && (Math.abs(v.speed) > 2 || v.kind === 'heli')) {
      const want = v.yaw + Math.PI;
      let d = want - g.cam.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      g.cam.yaw += d * Math.min(1, dt * 2.2);
    }
  }

  private drive(v: Vehicle, dt: number, throttle: number, turn: number, handbrake: boolean) {
    const s = v.spec;
    const noFuel = v.fuel <= 0;
    // throttle / brake / reverse
    if (throttle > 0.05 && !noFuel) {
      if (v.speed < -0.5) v.speed = Math.min(0, v.speed + s.brake * dt);
      else v.speed = Math.min(s.maxSpeed * throttle, v.speed + s.accel * throttle * (1 - Math.max(0, v.speed) / (s.maxSpeed * 1.15)) * dt);
    } else if (throttle < -0.05 && !noFuel) {
      if (v.speed > 0.5) v.speed = Math.max(0, v.speed - s.brake * dt);
      else v.speed = Math.max(-s.reverse, v.speed - s.accel * 0.6 * dt);
    } else {
      v.speed = damp(v.speed, 0, 0.45, dt); // rolling resistance
    }
    if (handbrake) v.speed = damp(v.speed, 0, 3.5, dt);
    // steering: less lock at speed so highways feel stable
    const lock = s.steerMax / (1 + Math.abs(v.speed) * 0.06);
    v.steer = damp(v.steer, -turn * lock, 6, dt);
    v.yaw += ((v.speed * Math.tan(v.steer)) / s.wheelBase) * dt * (handbrake && Math.abs(v.speed) > 6 ? 1.5 : 1);
    const f = v.fwd;
    v.pos.addScaledVector(f, v.speed * dt);
    v.pos.y = 0;
    this.collide(v, dt);
    this.hitThings(v);
    // keep inside the map
    const lim = HALF - 3;
    v.pos.x = clamp(v.pos.x, -lim, lim); v.pos.z = clamp(v.pos.z, -lim, lim);
  }

  private fly(v: Vehicle, dt: number, fwdIn: number, turnIn: number) {
    const g = this.game, input = g.input;
    const s = v.spec;
    // rotor spins up first; you can't lift until it's at speed
    v.rotor = Math.min(1, v.rotor + dt * 0.35);
    const lift = v.rotor > 0.85;
    const up = (input.down('Space') || input.down('ShiftLeft') || input.padKeys.has('Up') ? 1 : 0) - (input.down('KeyC') || input.down('ControlLeft') || input.padKeys.has('Down') ? 1 : 0);
    if (lift) {
      // descending eases off close to the ground, so holding "down" makes a soft landing
      const want = up >= 0 ? up * 6 : Math.max(-6, -(0.8 + v.pos.y * 0.9));
      v.vy = damp(v.vy, want, 2.2, dt);
      v.yaw -= turnIn * 1.2 * dt;
      v.steer = damp(v.steer, turnIn, 4, dt);
      const airborne = v.pos.y > 0.6;
      v.speed = damp(v.speed, airborne ? fwdIn * (fwdIn > 0 ? s.maxSpeed : s.reverse) : 0, 0.8, dt);
    } else {
      v.vy = Math.min(0, v.vy - 9.8 * dt);
    }
    v.pos.addScaledVector(v.fwd, v.speed * dt);
    v.pos.y = clamp(v.pos.y + v.vy * dt, 0, 70);
    if (v.pos.y === 0) { if (v.vy < -5) this.crash(v, -v.vy * 4); v.vy = Math.max(0, v.vy); v.speed = damp(v.speed, 0, 4, dt); }
    // fly into buildings and you bounce off (low altitude only)
    if (v.pos.y < 8) this.collide(v, dt);
    const lim = HALF + 40;
    v.pos.x = clamp(v.pos.x, -lim, lim); v.pos.z = clamp(v.pos.z, -lim, lim);
    // rotor wash blows zombies back
    if (v.rotor > 0.5 && v.pos.y < 6) for (const z of g.zombies.zombies) {
      if (!z.alive) continue;
      const d = Math.hypot(z.pos.x - v.pos.x, z.pos.z - v.pos.z);
      if (d < 5.5) g.zombies.damage(z, 40 * dt, new THREE.Vector3(z.pos.x - v.pos.x, 0, z.pos.z - v.pos.z), 0.6);
    }
  }

  /** Push the vehicle out of walls and parked cars; hard hits hurt it and you. */
  private collide(v: Vehicle, _dt: number) {
    const g = this.game;
    const f = v.fwd;
    const total = new THREE.Vector3();
    let hits = 0;
    const p = new THREE.Vector3();
    for (const [off, r] of v.spec.circles) {
      p.copy(v.pos).addScaledVector(f, off);
      const before = p.clone();
      p.y = v.pos.y;
      if (g.world.col.resolve(p, r, 1.6, 0.45)) { total.add(p.sub(before).setY(0)); hits++; }
    }
    if (!hits) return;
    total.divideScalar(hits);
    v.pos.add(total);
    const n = total.clone().normalize();
    const into = -(f.x * n.x + f.z * n.z) * v.speed; // speed toward the wall
    if (into > 2) {
      this.crash(v, into);
      v.speed *= -0.25;
    } else {
      v.speed *= 0.92;
    }
  }

  private crash(v: Vehicle, impact: number) {
    const g = this.game;
    g.cam.shake?.(Math.min(1, impact / 12));
    g.sound.hit?.(v.pos);
    if (impact > 7) {
      v.hp = Math.max(0, v.hp - (impact - 6) * 4);
      g.health.damage((impact - 7) * 2.2);
      g.ui.toast(v.hp <= 0 ? `The ${v.spec.name.toLowerCase()} is wrecked!` : 'Crash!', '#ff8a65');
      if (v.hp <= 0) { this.driving = null; this.exitWreck(v); }
    }
  }

  private exitWreck(v: Vehicle) {
    const g = this.game;
    const out = v.toWorld(v.mesh.exit); out.y = 0;
    g.world.col.resolve(out, g.player.radius, g.player.height, 0.4);
    g.player.pos.copy(out);
    v.mesh.paint.color.multiplyScalar(0.35);
  }

  /** Run down zombies and animals in the way. */
  private hitThings(v: Vehicle) {
    const g = this.game;
    const sp = Math.abs(v.speed);
    if (sp < 2.5) return;
    const f = v.fwd;
    for (const z of g.zombies.zombies) {
      if (!z.alive) continue;
      for (const [off, r] of v.spec.circles) {
        const cx = v.pos.x + f.x * off, cz = v.pos.z + f.z * off;
        if (Math.hypot(z.pos.x - cx, z.pos.z - cz) < r + 0.45) {
          const dir = new THREE.Vector3(z.pos.x - cx, 0, z.pos.z - cz).add(f.clone().multiplyScalar(Math.sign(v.speed) * 2));
          g.zombies.damage(z, sp * 9, dir, Math.min(3, sp * 0.25));
          g.effects.blood?.(z.pos.clone().setY(1), dir);
          v.speed *= 0.9;
          v.hp = Math.max(1, v.hp - sp * 0.15);
          g.cam.shake?.(0.25);
          break;
        }
      }
    }
    g.events.emit('vehicle:hit', v, sp);
  }

  prompt(): string | null {
    if (this.driving) {
      const v = this.driving;
      const fuel = `fuel ${Math.round(v.fuel * 100)}%`;
      if (v.kind === 'heli') return `<span class="dim">${v.rotor < 0.85 ? 'Rotor spinning up…' : 'W/S fly · A/D turn · Space up · C down'} · alt ${Math.round(v.pos.y)} m · ${fuel} · [E] get out</span>`;
      return `<span class="dim">${Math.round(Math.abs(v.speed) * 3.6)} km/h · ${fuel} · ${Math.round(v.hp)}% · Space brake · [E] get out</span>`;
    }
    const v = this.near;
    if (!v) return null;
    if (v.lock && v.kind === 'pickup' && this.game.inv.has('car_battery') && this.game.inv.has('fuel_can')) return '[E] Fit the battery and fill the tank';
    if (v.lock) return `${v.spec.name} <span class="dim">— ${v.lock}</span>`;
    return `[E] ${v.kind === 'heli' ? 'Fly' : v.kind === 'bike' ? 'Ride' : 'Drive'} ${v.spec.name.toLowerCase()} <span class="dim">(fuel ${Math.round(v.fuel * 100)}%)</span>`;
  }
}
