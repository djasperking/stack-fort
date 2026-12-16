import * as THREE from 'three';
import type { Game } from '../Game';
import { clamp, damp } from '../core/math';

export type ViewMode = 'third' | 'top';

/**
 * Two ways to see the game:
 *  - 'third': over-the-shoulder camera with mouse look, aim zoom and wall avoidance.
 *  - 'top': overhead camera, north always up; you aim at the mouse cursor.
 * yaw/forward/right always mean "where the player is aiming", so combat,
 * looting and the minimap work the same in both.
 */
export class CameraController {
  mode: ViewMode = (localStorage.getItem('ls.view2') as ViewMode) === 'top' ? 'top' : 'third';
  yaw = -Math.PI / 2;
  pitch = -0.12;
  aim = 0; // 0..1 blend
  sensitivity = 0.0022;
  /** Actual distance from the pivot after wall avoidance. */
  dist = 8;
  private shakeAmt = 0;
  private fov = 70;
  readonly forward = new THREE.Vector3();
  readonly right = new THREE.Vector3();
  private pivot = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor(private game: Game) {}

  shake(amount: number) { this.shakeAmt = Math.min(1, this.shakeAmt + amount); }

  kick(amount: number) {
    this.aimPitch = clamp(this.aimPitch + amount, -1.25, 1.0);
    this.orbitPitch = clamp(this.orbitPitch + amount * 0.4, -1.1, -0.15);
    this.yaw += (Math.random() - 0.5) * amount * 0.6;
  }

  /** Direction W walks: the camera's heading behind the shoulder, straight up the screen (north) overhead. */
  get moveYaw() { return this.mode === 'top' ? 0 : this.yaw; }

  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private ndc = new THREE.Vector2();
  private hitPt = new THREE.Vector3();
  private height = 24;

  private updateTop(dt: number) {
    const { input, player } = this.game;
    this.aim = damp(this.aim, this.game.combat.isAiming ? 1 : 0, 12, dt);
    const cam = this.game.camera;
    // camera above and a little south of the player, looking down at them
    this.height = damp(this.height, THREE.MathUtils.lerp(24, 19, this.aim), 6, dt);
    cam.position.set(player.pos.x, player.pos.y + this.height, player.pos.z + this.height * 0.38);
    if (this.shakeAmt > 0) {
      const s = this.shakeAmt * this.shakeAmt * 0.25;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.5);
    }
    cam.lookAt(player.pos.x, player.pos.y + 0.6, player.pos.z);
    if (Math.abs(cam.fov - 50) > 0.01) { cam.fov = 50; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    player.root.visible = true;
    // aim: where the cursor points on a level with the player's chest
    const rect = this.game.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((input.mouseX - rect.left) / rect.width) * 2 - 1, -((input.mouseY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, cam);
    this.plane.constant = -(player.pos.y + 1.3);
    if (this.ray.ray.intersectPlane(this.plane, this.hitPt)) {
      const dx = this.hitPt.x - player.pos.x, dz = this.hitPt.z - player.pos.z;
      if (dx * dx + dz * dz > 0.04) this.yaw = Math.atan2(-dx, -dz);
    }
    this.pitch = 0;
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.dist = 0;
  }

  /**
   * Point on the ground the player is pointing at, for placing structures:
   * the mouse cursor overhead, or the centre of the screen behind the shoulder
   * (kept between 1.5 and 7 m in front of the player).
   */
  groundAim(out: THREE.Vector3): THREE.Vector3 {
    const { player, input, camera } = this.game;
    const p = player.pos;
    if (this.mode === 'top') {
      const rect = this.game.renderer.domElement.getBoundingClientRect();
      this.ndc.set(((input.mouseX - rect.left) / rect.width) * 2 - 1, -((input.mouseY - rect.top) / rect.height) * 2 + 1);
      this.ray.setFromCamera(this.ndc, camera);
      this.plane.constant = 0;
      if (this.ray.ray.intersectPlane(this.plane, out)) return out;
      return out.copy(p);
    }
    const dir = camera.getWorldDirection(this.tmp);
    let dist = 4;
    if (dir.y < -0.02) {
      const t = -camera.position.y / dir.y;
      const hx = camera.position.x + dir.x * t, hz = camera.position.z + dir.z * t;
      dist = clamp(Math.hypot(hx - p.x, hz - p.z), 1.5, 7);
    } else dist = 7;
    const fl = Math.hypot(dir.x, dir.z) || 1;
    return out.set(p.x + (dir.x / fl) * dist, 0, p.z + (dir.z / fl) * dist);
  }

  /** Look-direction yaw a character should face (models face +Z). */
  get facingYaw() { return this.yaw + Math.PI; }

  /** Downward angle of the follow camera (mouse up/down). */
  orbitPitch = -0.7;
  /** Downward angle of the chase camera while driving: lower, so you see the road ahead. */
  drivePitch = -0.26;
  /** Look pitch while aiming over the shoulder. */
  private aimPitch = -0.05;
  /** 0 = close, 1 = far (mouse wheel). */
  zoom = clamp(parseFloat(localStorage.getItem('ls.zoom') ?? '0.4') || 0.4, 0, 1);
  private zoomS = this.zoom;
  private follow = new THREE.Vector3();
  private followInit = false;
  private look = new THREE.Vector3();
  private camWant = new THREE.Vector3();

  update(dt: number) {
    if (this.mode === 'top') { this.updateTop(dt); return; }
    const { input, player, world } = this.game;
    const wasAim = this.aim > 0.5;
    this.aim = damp(this.aim, this.game.combat.isAiming ? 1 : 0, 10, dt);
    const a = this.aim;
    const sens = this.sensitivity * (1 - a * 0.45);
    this.yaw -= input.mouseDX * sens;
    if (a > 0.5) {
      if (!wasAim) this.aimPitch = clamp(this.pitch * 0.4, -0.45, 0.3);
      this.aimPitch = clamp(this.aimPitch - input.mouseDY * sens, -1.25, 1.0);
    } else if (this.game.vehicles?.driving) {
      this.drivePitch = clamp(this.drivePitch - input.mouseDY * sens, -1.1, -0.05);
    } else {
      this.orbitPitch = clamp(this.orbitPitch - input.mouseDY * sens, -1.1, -0.15);
    }
    if (input.wheel && !this.game.uiOpen) {
      this.zoom = clamp(this.zoom + input.wheel * 0.1, 0, 1);
      localStorage.setItem('ls.zoom', this.zoom.toFixed(2));
    }
    this.zoomS = damp(this.zoomS, this.zoom, 8, dt);
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);

    // smooth follow: the camera's anchor eases after the player (snaps after teleports)
    // in a vehicle the camera chases the vehicle instead, further back and higher
    const veh = this.game.vehicles?.driving ?? null;
    const target = veh ? veh.pos : player.pos;
    if (!this.followInit || this.follow.distanceToSquared(target) > 36) { this.follow.copy(target); this.followInit = true; }
    this.follow.x = damp(this.follow.x, target.x, veh ? 9 : 12, dt);
    this.follow.z = damp(this.follow.z, target.z, veh ? 9 : 12, dt);
    this.follow.y = damp(this.follow.y, target.y, veh ? 5 : 8, dt);
    const headY = veh ? veh.spec.camHeight : THREE.MathUtils.lerp(1.5, 1.1, player.crouchBlend);
    this.pivot.set(this.follow.x, this.follow.y + headY, this.follow.z);

    // follow camera: orbits a point a little ahead of the player, ~40° down, so the
    // player stands below the crosshair; aiming pulls it to the right shoulder.
    const dist = veh ? veh.spec.camDist * THREE.MathUtils.lerp(0.75, 1.5, this.zoomS) : THREE.MathUtils.lerp(4.2, 10, this.zoomS);
    const op = veh ? this.drivePitch : this.orbitPitch, ap = this.aimPitch;
    const orbitDir = this.tmp.set(fx * Math.cos(op), Math.sin(op), fz * Math.cos(op));
    const aimDir = new THREE.Vector3(fx * Math.cos(ap), Math.sin(ap), fz * Math.cos(ap));
    const viewDir = orbitDir.clone().lerp(aimDir, a).normalize();
    const ahead = veh ? 0 : dist * 0.2 * (1 - a);
    this.look.set(this.pivot.x + fx * ahead, this.pivot.y - 0.25 * (1 - a), this.pivot.z + fz * ahead);
    const back = THREE.MathUtils.lerp(dist, 1.7, a);
    this.camWant.copy(this.look).addScaledVector(viewDir, -back).addScaledVector(this.right, 0.6 * a);
    this.camWant.y += 0.12 * a;

    // keep the camera out of walls and roofs: test from the player's head toward it
    const toCam = this.camWant.clone().sub(this.pivot);
    const len = toCam.length();
    toCam.divideScalar(len);
    const hit = world.col.raycast(this.pivot, toCam, len + 0.3);
    const allowed = hit ? Math.max(0.35, hit.dist - 0.3) : len;
    // pull in fast, ease back out
    this.dist = damp(this.dist, allowed, allowed < this.dist ? 30 : 4, dt);
    const cam = this.game.camera;
    cam.position.copy(this.pivot).addScaledVector(toCam, Math.min(this.dist, len));
    // camera squeezed against a wall: hide the character instead of filling the screen with it
    player.root.visible = this.dist > 0.9 || this.game.health.dead || !!veh;
    if (this.shakeAmt > 0) {
      const s = this.shakeAmt * this.shakeAmt * 0.08;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.5);
    }
    cam.lookAt(this.look.clone().lerp(cam.position.clone().addScaledVector(aimDir, 12), a));
    cam.getWorldDirection(this.forward);
    this.pitch = Math.asin(clamp(this.forward.y, -1, 1));
    const wantFov = THREE.MathUtils.lerp(58, 48, a) + (player.sprinting ? 3 : 0) + (veh ? Math.min(10, Math.abs(veh.speed) * 0.4) : 0);
    this.fov = damp(this.fov, wantFov, 10, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }

  /** Origin for bullets: on the camera ray, level with the player (so nothing behind them is hit). */
  rayOrigin(out: THREE.Vector3): THREE.Vector3 {
    const p = this.game.player.pos;
    if (this.mode === 'top') return out.set(p.x, p.y + 1.3, p.z).addScaledVector(this.forward, 0.3);
    const cam = this.game.camera.position;
    const along = this.tmp.copy(p).sub(cam).dot(this.forward);
    return out.copy(cam).addScaledVector(this.forward, Math.max(0, along - 0.4));
  }
}
