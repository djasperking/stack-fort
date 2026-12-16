import * as THREE from 'three';
import type { Game } from '../Game';
import { buildHumanoid, buildWeaponModel, MUZZLE, type Humanoid } from '../world/Models';
import { damp, dampAngle } from '../core/math';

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
  model: Humanoid;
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
    this.model = buildHumanoid({ skin: 0xc49a7a, shirt: 0x4b5a3a, pants: 0x3b4252, shoes: 0x3a2a1e, hair: 0x2a1d14, backpack: 0x6b5a3e });
    game.scene.add(this.model.root);
    this.flashlight = new THREE.SpotLight(0xfff1d6, 0, 32, 0.45, 0.55, 1.2);
    game.scene.add(this.flashlight, this.flashlight.target);
  }

  get height() { return this.crouching ? 1.25 : 1.8; }

  spawn(at: THREE.Vector3, yaw: number) {
    this.pos.copy(at);
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.yaw = yaw;
    this.crouching = false;
    this.model.root.visible = true;
    this.model.root.rotation.set(0, yaw, 0);
  }

  setWeaponLook(look: string | null, isGun: boolean) {
    if ((look ?? '') === this.weaponLook) return;
    this.weaponLook = look ?? '';
    if (this.weaponModel) this.model.hand.remove(this.weaponModel);
    this.weaponModel = null;
    if (look && look !== 'fists') {
      this.weaponModel = buildWeaponModel(look);
      this.weaponModel.rotation.x = isGun ? Math.PI / 2 : 1.05;
      this.model.hand.add(this.weaponModel);
    }
  }

  muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    if (!this.weaponModel) return out.copy(this.pos).setY(this.pos.y + 1.4);
    this.model.root.updateMatrixWorld(true);
    return this.weaponModel.localToWorld(out.set(0, 0.04, MUZZLE[this.weaponLook] ?? 0.3));
  }

  playSwing(dur: number) { this.swingT = 0; this.swingDur = dur; this.faceTimer = Math.max(this.faceTimer, dur + 0.2); }
  playKick() { this.kickT = 1; this.faceTimer = 0.8; }

  update(dt: number) {
    const { input, cam, health, combat, world, inv } = this.game;
    const alive = !health.dead;

    // --- intent ---
    let fx = 0, fz = 0;
    if (alive && !this.game.uiOpen && !this.game.interact.sleeping) {
      const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
      const s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
      const my = cam.moveYaw;
      fx = -Math.sin(my) * f + Math.cos(my) * s;
      fz = (-Math.cos(my)) * f + (-Math.sin(my)) * s;
      const l = Math.hypot(fx, fz);
      if (l > 0) { fx /= l; fz /= l; }
      if (input.pressed('KeyC') || input.pressed('ControlLeft')) this.crouching = !this.crouching;
      if (input.pressed('Space') && this.grounded) {
        if (this.crouching) this.crouching = false;
        else if (health.spend(10)) { this.vy = 7.2; this.grounded = false; }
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
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    world.col.resolve(this.pos, this.radius, this.height, this.grounded ? STEP : 0.1);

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
        const radius = this.sprinting ? 14 : this.crouching ? 1.8 : 6;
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
    const m = this.model;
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
}
