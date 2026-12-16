import * as THREE from 'three';
import type { Game } from '../Game';
import { clamp, damp } from '../core/math';

/** Third-person over-the-shoulder camera with mouse look, aim zoom and wall avoidance. */
export class CameraController {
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

  /** Look-direction yaw a character should face (models face +Z). */
  get facingYaw() { return this.yaw + Math.PI; }

  update(dt: number) {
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
    return out.copy(this.game.camera.position).addScaledVector(this.forward, Math.max(0, this.dist - 0.2));
  }
}
