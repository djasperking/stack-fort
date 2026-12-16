import * as THREE from 'three';
import type { Game } from '../Game';
import { buildHumanoid, buildWeaponModel, MUZZLE, type Humanoid } from '../world/Models';
import { clamp, damp, dampAngle } from '../core/math';
import { buildBackpack, Character, CharLib, STRIDE } from '../world/Characters';

const GRAVITY = 22;
const STEP = 0.45;

/** Walk, sprint, crouch, jump, collisions, stamina use, footstep noise and character animation. */
export class PlayerController {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  vy = 0;
  grounded = true;
  yaw = Math.PI / 2;
  crouching = false;
  crouchBlend = 0;
  sprinting = false;
  speed = 0;
  readonly radius = 0.35;
  model: Humanoid | null = null;
  /** Skinned, animated body (null if the character files are missing). */
  char: Character | null = null;
  /** Gait cycle position (0..1), shared by every locomotion clip so they blend in step. */
  private gait = 0;
  private airT = 0;
  private landT = 1;
  private hurtT = 1;
  private deadT = 0;
  private shotT = 1;
  private weaponModel: THREE.Group | null = null;
  private weaponLook = '';
  private phase = 0;
  private strideDist = 0;
  private swingT = -1;
  private swingDur = 0.5;
  private kickT = 0;
  /** Keep facing the camera direction for a while after attacking. */
  faceTimer = 0;
  /** Loudness of the player's last movement noise (metres), for the HUD meter. */
  noise = 0;
  readonly flashlight: THREE.SpotLight;
  flashlightOn = false;

  constructor(private game: Game) {
    if (CharLib.ready) {
      this.char = new Character({ sex: 'male', hair: 'simpleparted', hairColor: 0x3b2a1d, beard: true, shirt: 0x5a6b44, pants: 0x34404f, boots: 0x3b2c20, sleeves: 2, jacket: true, height: 1.8 });
      const pack = buildBackpack(0x55603f);
      pack.scale.setScalar(0.82);
      this.char.back.add(pack);
    } else {
      this.model = buildHumanoid({ skin: 0xc49a7a, shirt: 0x4b5a3a, pants: 0x3b4252, shoes: 0x3a2a1e, hair: 0x2a1d14, backpack: 0x6b5a3e });
    }
    game.scene.add(this.root);
    this.flashlight = new THREE.SpotLight(0xfff1d6, 0, 32, 0.45, 0.55, 1.2);
    game.scene.add(this.flashlight, this.flashlight.target);
  }

  get height() { return this.crouching ? 1.25 : 1.8; }
  get root(): THREE.Object3D { return this.char ? this.char.root : this.model!.root; }
  /** Flinch when hurt. */
  hurt() { this.hurtT = 0; }

  spawn(at: THREE.Vector3, yaw: number) {
    this.pos.copy(at);
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.yaw = yaw;
    this.crouching = false;
    this.root.visible = true;
    this.root.rotation.set(0, yaw, 0);
    this.deadT = 0;
  }

  setWeaponLook(look: string | null, isGun: boolean) {
    if ((look ?? '') === this.weaponLook) return;
    this.weaponLook = look ?? '';
    this.weaponModel?.removeFromParent();
    this.weaponModel = null;
    if (look && look !== 'fists') {
      this.weaponModel = buildWeaponModel(look);
      if (this.char) (isGun ? this.char.gunGrip : this.char.meleeGrip).add(this.weaponModel);
      else {
        this.weaponModel.rotation.x = isGun ? Math.PI / 2 : 1.05;
        this.model!.hand.add(this.weaponModel);
      }
    }
  }

  muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    if (!this.weaponModel) return out.copy(this.pos).setY(this.pos.y + 1.4);
    this.root.updateMatrixWorld(true);
    return this.weaponModel.localToWorld(out.set(0, 0.04, MUZZLE[this.weaponLook] ?? 0.3));
  }

  playSwing(dur: number) { this.swingT = 0; this.swingDur = dur; this.faceTimer = Math.max(this.faceTimer, dur + 0.2); }
  playKick() { this.kickT = 1; this.shotT = 0; this.faceTimer = 0.8; }

  update(dt: number) {
    const { input, cam, health, combat, world, inv } = this.game;
    const alive = !health.dead;

    // riding in a vehicle: the vehicle system moves us; just sit and animate
    const veh = this.game.vehicles?.driving;
    if (veh && alive) {
      this.vel.set(0, 0, 0); this.vy = 0; this.grounded = true; this.speed = 0;
      this.sprinting = false; this.crouching = false; this.noise = 0;
      this.flashlight.intensity = 0;
      this.animate(dt);
      return;
    }

    // --- intent ---
    let fx = 0, fz = 0;
    if (alive && !this.game.uiOpen && !this.game.interact.sleeping) {
      // keyboard, plus the phone stick (analog: a light push walks, a full push jogs)
      const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0) + input.padMoveY;
      const s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0) + input.padMoveX;
      const my = cam.moveYaw;
      fx = -Math.sin(my) * f + Math.cos(my) * s;
      fz = (-Math.cos(my)) * f + (-Math.sin(my)) * s;
      const l = Math.hypot(fx, fz);
      if (l > 1) { fx /= l; fz /= l; }
      if (input.pressed('KeyC') || input.pressed('ControlLeft')) this.crouching = !this.crouching;
      if (input.pressed('Space') && this.grounded) {
        if (this.crouching) this.crouching = false;
        else if (health.spend(10)) { this.vy = 5.2; this.grounded = false; } // ~0.6 m hop
      }
    }
    const moving = fx !== 0 || fz !== 0;
    const aiming = combat.isAiming;
    const loadRatio = inv.weight / inv.capacity;
    const wantSprint = alive && moving && input.down('ShiftLeft') && !this.crouching && !aiming && !health.exhausted && !health.sprained;
    this.sprinting = wantSprint && health.stamina > 0;
    if (this.sprinting && this.crouching) this.crouching = false;
    let maxSpeed = this.crouching ? 1.9 : aiming ? 2.6 : this.sprinting ? 6.4 : 3.7;
    if (loadRatio > 0.85) maxSpeed *= 0.85;
    if (health.sprained) maxSpeed *= 0.7;
    if (this.sprinting) health.drain(17, dt);

    // --- horizontal velocity ---
    const accel = this.grounded ? 12 : 2.5;
    this.vel.x = damp(this.vel.x, fx * maxSpeed, accel, dt);
    this.vel.z = damp(this.vel.z, fz * maxSpeed, accel, dt);
    const px = this.pos.x, pz = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    world.col.resolve(this.pos, this.radius, this.height, this.grounded ? STEP : 0.1);
    this.game.vehicles?.pushOut(this.pos, this.radius);
    // keep only the movement that actually happened, so running into a wall stops the legs
    // (no moonwalking) and sliding along it plays a slower gait
    if (dt > 0) { this.vel.x = (this.pos.x - px) / dt; this.vel.z = (this.pos.z - pz) / dt; }

    // --- vertical ---
    const ground = world.col.groundAt(this.pos.x, this.pos.z, this.radius * 0.7, this.pos.y, this.grounded ? STEP : 0.08);
    if (this.grounded && this.pos.y - ground > 0.01 && this.pos.y - ground <= STEP) {
      this.pos.y = ground; // walk down small steps
    } else if (this.grounded && this.pos.y - ground > STEP) {
      this.grounded = false;
    }
    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= ground) {
        this.pos.y = ground;
        if (this.vy < -6) { this.game.sound.footstep(0.6); this.game.noise(this.pos, 7, true); }
        health.landed(-this.vy);
        this.vy = 0;
        this.grounded = true;
      }
    } else if (this.pos.y < ground) {
      this.pos.y = ground;
    }
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    // --- footsteps & noise ---
    this.noise = Math.max(0, this.noise - dt * 6);
    if (this.grounded && this.speed > 0.5) {
      this.strideDist += this.speed * dt;
      const stride = this.sprinting ? 1.9 : this.crouching ? 1.0 : 1.45;
      if (this.strideDist > stride) {
        this.strideDist = 0;
        const radius = (this.sprinting ? 14 : this.crouching ? 1.8 : 6) * this.game.weather.noiseMul;
        this.noise = Math.max(this.noise, radius);
        this.game.noise(this.pos, radius, true);
        this.game.sound.footstep(this.sprinting ? 0.35 : this.crouching ? 0.06 : 0.16);
      }
    }

    // --- facing ---
    this.faceTimer = Math.max(0, this.faceTimer - dt);
    if (aiming || this.faceTimer > 0 || (combat.holdingGun && (this.speed < 0.3 || cam.mode === 'top') && alive)) {
      this.yaw = dampAngle(this.yaw, cam.facingYaw, 18, dt);
    } else if (this.speed > 0.3) {
      this.yaw = dampAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 10, dt);
    }

    // --- flashlight ---
    if (alive && input.pressed('KeyF')) {
      if (inv.has('flashlight')) {
        this.flashlightOn = !this.flashlightOn;
        this.game.sound.click();
      } else this.game.ui.toast('You need a flashlight. Search desks, lockers and counters.');
    }
    if (this.flashlightOn && !inv.has('flashlight')) this.flashlightOn = false;
    this.flashlight.intensity = this.flashlightOn ? 40 : 0;
    if (this.flashlightOn) {
      this.flashlight.position.set(this.pos.x, this.pos.y + 1.4, this.pos.z).addScaledVector(cam.right, 0.25);
      this.flashlight.target.position.copy(this.flashlight.position).addScaledVector(cam.forward, 10);
    }

    this.animate(dt);
  }

  private animate(dt: number) {
    if (this.char) { this.animateChar(dt); return; }
    const m = this.model!;
    const { combat, cam } = this.game;
    m.root.position.copy(this.pos);
    m.root.rotation.y = this.yaw;
    this.crouchBlend = damp(this.crouchBlend, this.crouching ? 1 : 0, 12, dt);
    const cb = this.crouchBlend;

    const run = Math.min(1, this.speed / 3.7);
    this.phase += this.speed * dt * (this.sprinting ? 2.4 : 2.9);
    const amp = (this.sprinting ? 0.85 : 0.55) * run * (1 - cb * 0.4);
    const sw = Math.sin(this.phase);
    const airborne = !this.grounded;

    m.body.position.y = -0.34 * cb + Math.abs(Math.cos(this.phase)) * 0.04 * run;
    m.legL.rotation.x = airborne ? -0.5 : sw * amp - 0.85 * cb;
    m.legR.rotation.x = airborne ? 0.3 : -sw * amp - 0.85 * cb;
    m.torso.rotation.x = (this.sprinting ? 0.22 : 0.04) + cb * 0.3;
    m.head.rotation.x = -cam.pitch * 0.4 - cb * 0.2;

    // arms
    let rX = -sw * amp * 0.8, lX = sw * amp * 0.8, lZ = 0, rZ = 0;
    let twist = 0;
    if (combat.holdingGun) {
      const p = cam.pitch;
      const raise = combat.isAiming ? 1 : 0.75;
      rX = (-Math.PI / 2 - p) * raise + (-0.3) * (1 - raise);
      lX = (-1.35 - p) * raise;
      lZ = -0.55 * raise;
      rZ = 0.1;
      if (this.kickT > 0) { rX -= this.kickT * 0.35; this.kickT = Math.max(0, this.kickT - dt * 8); }
    }
    if (this.swingT >= 0) {
      const t = this.swingT / this.swingDur;
      let a: number;
      if (t < 0.3) a = THREE.MathUtils.lerp(-0.3, -2.7, t / 0.3);
      else if (t < 0.55) a = THREE.MathUtils.lerp(-2.7, -0.5, (t - 0.3) / 0.25);
      else a = THREE.MathUtils.lerp(-0.5, -0.3, (t - 0.55) / 0.45);
      rX = a;
      rZ = t < 0.3 ? 0.4 * (t / 0.3) : t < 0.55 ? THREE.MathUtils.lerp(0.4, -0.5, (t - 0.3) / 0.25) : -0.5 * (1 - (t - 0.55) / 0.45);
      twist = t < 0.3 ? 0.35 * (t / 0.3) : t < 0.55 ? THREE.MathUtils.lerp(0.35, -0.45, (t - 0.3) / 0.25) : -0.45 * (1 - (t - 0.55) / 0.45);
      this.swingT += dt;
      if (this.swingT > this.swingDur) this.swingT = -1;
    }
    m.armR.rotation.set(rX, 0, rZ);
    m.armL.rotation.set(lX, 0, lZ);
    m.torso.rotation.y = twist;
  }

  // ---------- skinned character ----------
  private animateChar(dt: number) {
    const c = this.char!;
    const a = c.anim;
    const { combat, cam, health } = this.game;
    c.root.position.copy(this.pos);
    c.root.rotation.set(0, this.yaw, 0);
    this.crouchBlend = damp(this.crouchBlend, this.crouching ? 1 : 0, 10, dt);
    const cb = this.crouchBlend;
    this.hurtT += dt; this.shotT += dt;

    const veh = this.game.vehicles?.driving;
    if (veh && !health.dead) {
      // seated, hands on the wheel / bars / stick; lean with the bike
      a.overlay = damp(a.overlay, 0, 14, dt);
      a.body('drive', this.game.time % a.dur('drive'));
      const b = veh.kind === 'bike' ? veh.mesh.root.rotation : veh.mesh.body.rotation;
      c.root.rotation.set(b.x, this.yaw, b.z, 'YXZ');
      a.update(dt, 10);
      return;
    }

    if (health.dead) {
      this.deadT += dt;
      a.overlay = 0;
      a.body('death', Math.min(this.deadT, a.dur('death') - 0.01));
      a.update(dt, 10);
      return;
    }

    // --- upper-body overlay: weapon poses, attacks, reloads, flinches ---
    let over: string | null = null, overT = 0, overW = 0;
    const gun = combat.holdingGun;
    if (this.swingT >= 0) {
      const t = this.swingT / this.swingDur;
      const fists = this.weaponLook === '' || this.weaponLook === 'fists';
      const clip = fists ? 'punch' : 'swing';
      // the strike of each clip happens around 35-45% in; map our swing timing onto it
      over = clip; overT = Math.min(t, 0.999) * a.dur(clip) * (fists ? 0.9 : 0.75); overW = 1;
      this.swingT += dt;
      if (this.swingT > this.swingDur) this.swingT = -1;
    } else if (combat.reloading > 0) {
      over = 'pistolReload'; overT = combat.reloadProgress * a.dur('pistolReload'); overW = 1;
    } else if (gun) {
      const aiming = combat.isAiming || this.shotT < 0.35;
      over = this.shotT < 0.3 ? 'pistolShoot' : aiming ? 'pistolAim' : 'pistolIdle';
      overT = over === 'pistolShoot' ? this.shotT * 1.6 : (this.game.time % a.dur(over));
      overW = 1;
    }
    else if (!gun && this.weaponLook && this.weaponLook !== 'fists' && !this.sprinting) {
      // ready stance with a melee weapon; arms swing more freely when moving
      over = 'meleeIdle'; overT = this.game.time % a.dur('meleeIdle'); overW = this.speed > 2.5 ? 0.35 : 0.75;
    }
    if (this.hurtT < 0.35) { over = 'hitChest'; overT = this.hurtT; overW = 1; }
    a.overlay = damp(a.overlay, overW, 14, dt);
    if (over) a.part(over, 'upper', overT, 1);

    // --- locomotion: idle / walk / jog / sprint, crouch, jump ---
    const s = this.speed;
    if (!this.grounded) {
      this.airT += dt;
      this.landT = 0;
      if (this.airT < 0.22) a.body('jumpStart', 0.35 + this.airT * 1.6);
      else a.body('jumpLoop', (this.airT * 1.0) % a.dur('jumpLoop'));
    } else {
      this.airT = 0;
      // gait speeds for each clip, blended by how fast we're going
      const stand: [string, number][] = [['idle', 0], ['walk', 1.6], ['jog', 3.7], ['sprint', 6.4]];
      const crouch: [string, number][] = [['crouchIdle', 0], ['crouchWalk', 1.9]];
      const blend = (pts: [string, number][], weight: number) => {
        let stride = 0;
        if (weight <= 0) return 0;
        for (let i = 0; i < pts.length; i++) {
          const [name, v] = pts[i];
          const prev = pts[i - 1]?.[1], next = pts[i + 1]?.[1];
          let w = 0;
          if (s <= v) w = prev === undefined ? 1 : clamp((s - prev) / (v - prev), 0, 1);
          else w = next === undefined ? 1 : clamp((next - s) / (next - v), 0, 1);
          if (w <= 0) continue;
          const loop = name !== 'idle' && name !== 'crouchIdle';
          const t = loop ? this.gait * a.dur(name) : (this.game.time % a.dur(name));
          a.body(name, t, w * weight);
          if (loop) stride += (STRIDE[name] ?? 2) * w;
        }
        return stride;
      };
      const strideStand = blend(stand, 1 - cb);
      const strideCrouch = blend(crouch, cb);
      const stride = strideStand * (1 - cb) + strideCrouch * cb;
      if (stride > 0.1) this.gait = (this.gait + (s * dt) / stride) % 1;
      // brief knee-bend when landing
      this.landT += dt;
      if (this.landT < 0.25) a.body('jumpLand', 0.05 + this.landT, 1.2 * (1 - this.landT / 0.25));
    }
    a.update(dt, 10);

    // --- procedural touches on top of the clips ---
    // lean the spine to aim up/down with guns; look where the camera looks otherwise
    const pitch = cam.pitch;
    if (gun && !combat.reloading) {
      rotateBoneWorld(c.bones.spine, cam.right, -pitch * 0.35);
      rotateBoneWorld(c.bones.chest, cam.right, -pitch * 0.4);
      // turn the torso so the gun lines up with the crosshair
      const twist = dampAngleDiff(cam.facingYaw, this.yaw);
      rotateBoneWorld(c.bones.chest, UP, clamp(twist, -0.6, 0.6) * 0.5);
    } else {
      rotateBoneWorld(c.bones.neck, cam.right, -pitch * 0.3);
    }
    if (this.sprinting) rotateBoneWorld(c.bones.spine1, cam.right, 0.12);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion();
/** Rotate a bone around a world-space axis, after the animation pose. */
function rotateBoneWorld(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  if (!angle) return;
  bone.parent!.getWorldQuaternion(_pq);
  _q.setFromAxisAngle(axis, angle);
  // local' = parent^-1 * q * parent * local
  bone.quaternion.premultiply(_pq.clone().invert().multiply(_q).multiply(_pq));
}
function dampAngleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
