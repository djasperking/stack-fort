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
  mode: ViewMode = (localStorage.getItem('ls.view') as ViewMode) === 'top' ? 'top' : 'third';
  yaw = -Math.PI / 2;
  pitch = -0.12;
  aim = 0; // 0..1 blend
  sensitivity = 0.0022;
  /** Actual distance from the pivot after wall avoidance. */
  dist = 3.6;
  private shakeAmt = 0;
  private fov = 70;
  readonly forward = new THREE.Vector3();
  readonly right = new THREE.Vector3();
  private pivot = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor(private game: Game) {}

  shake(amount: number) { this.shakeAmt = Math.min(1, this.shakeAmt + amount); }

  kick(amount: number) {
    this.pitch = clamp(this.pitch + amount, -1.25, 1.0);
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
    player.model.root.visible = true;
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

  update(dt: number) {
    if (this.mode === 'top') { this.updateTop(dt); return; }
    const { input, player, world } = this.game;
    this.yaw -= input.mouseDX * this.sensitivity * (1 - this.aim * 0.4);
    this.pitch = clamp(this.pitch - input.mouseDY * this.sensitivity * (1 - this.aim * 0.4), -1.25, 1.0);
    const aiming = this.game.combat.isAiming;
    this.aim = damp(this.aim, aiming ? 1 : 0, 12, dt);

    const cp = Math.cos(this.pitch);
    this.forward.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this.pivot.set(player.pos.x, player.pos.y + THREE.MathUtils.lerp(1.55, 1.15, player.crouchBlend), player.pos.z);
    const shoulder = THREE.MathUtils.lerp(0.55, 0.62, this.aim);
    const wantDist = THREE.MathUtils.lerp(3.6, 1.55, this.aim);
    // offset from the pivot: to the shoulder, then back along the view
    const offset = this.tmp.copy(this.right).multiplyScalar(shoulder).addScaledVector(this.forward, -wantDist);
    offset.y += 0.2;
    const len = offset.length();
    const dir = offset.clone().divideScalar(len);
    const hit = world.col.raycast(this.pivot, dir, len + 0.25);
    const allowed = hit ? Math.max(0.3, hit.dist - 0.25) : len;
    // pull in instantly, ease back out
    this.dist = allowed < this.dist ? allowed : damp(this.dist, allowed, 6, dt);
    const cam = this.game.camera;
    cam.position.copy(this.pivot).addScaledVector(dir, this.dist);
    // camera squeezed against a wall: hide the character instead of filling the screen with it
    player.model.root.visible = this.dist > 0.95 || this.game.health.dead;
    if (this.shakeAmt > 0) {
      const s = this.shakeAmt * this.shakeAmt * 0.15;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.5);
    }
    cam.lookAt(this.tmp.copy(cam.position).add(this.forward));
    const wantFov = THREE.MathUtils.lerp(70, 50, this.aim) + (player.sprinting ? 4 : 0);
    this.fov = damp(this.fov, wantFov, 10, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }

  /** Origin for bullets: on the camera ray, roughly level with the player (so nothing behind you is hit). */
  rayOrigin(out: THREE.Vector3): THREE.Vector3 {
    const p = this.game.player.pos;
    if (this.mode === 'top') return out.set(p.x, p.y + 1.3, p.z).addScaledVector(this.forward, 0.3);
    return out.copy(this.game.camera.position).addScaledVector(this.forward, Math.max(0, this.dist - 0.2));
  }
}
