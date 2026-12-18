import * as THREE from 'three';
import { canvasTex, roundRect } from './util';

/** Price tile on the ground: stand on it to pay. */
export class BuyPad {
  group = new THREE.Group();
  paid = 0;
  private tex: THREE.CanvasTexture;
  private canvas: HTMLCanvasElement;
  private shownLeft = -1;
  private fill: THREE.Mesh;
  done = false;
  /** iron that must be in stock before coins are accepted */
  needIron = 0;
  constructor(public id: string, public title: string, public cost: number, public pos: THREE.Vector3, scene: THREE.Scene) {
    this.tex = canvasTex(256, 256, () => undefined);
    this.canvas = this.tex.image as HTMLCanvasElement;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = 0.04;
    plane.renderOrder = 3;
    this.fill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.62, 1.62),
      new THREE.MeshBasicMaterial({ color: 0xe8a33d, transparent: true, opacity: 0.4, depthWrite: false }),
    );
    this.fill.rotation.x = -Math.PI / 2;
    this.fill.position.y = 0.03;
    this.fill.renderOrder = 2;
    this.group.add(this.fill, plane);
    this.group.position.copy(pos);
    this.group.visible = false;
    scene.add(this.group);
    this.draw();
  }

  get left() {
    return Math.max(0, this.cost - this.paid);
  }

  draw(force = false) {
    const left = this.left;
    if (!force && left === this.shownLeft) return;
    this.shownLeft = left;
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, 256, 256);
    // dark plate with thin amber corner marks; title above, price below
    c.fillStyle = 'rgba(14, 16, 20, 0.72)';
    roundRect(c, 10, 10, 236, 236, 18);
    c.fill();
    c.strokeStyle = '#e8a33d';
    c.lineWidth = 5;
    c.lineCap = 'square';
    for (const [x, y, dx, dy] of [[18, 18, 1, 1], [238, 18, -1, 1], [18, 238, 1, -1], [238, 238, -1, -1]]) {
      c.beginPath();
      c.moveTo(x, y + dy * 34);
      c.lineTo(x, y);
      c.lineTo(x + dx * 34, y);
      c.stroke();
    }
    const F = "'Barlow Condensed', 'Arial Narrow', sans-serif";
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#c9ced4';
    let fs = 30;
    c.font = `700 ${fs}px ${F}`;
    const title = this.title.toUpperCase();
    while (c.measureText(title).width > 200 && fs > 16) c.font = `700 ${--fs}px ${F}`;
    c.fillText(title, 128, 76);
    c.fillStyle = 'rgba(255, 255, 255, 0.12)';
    c.fillRect(48, 104, 160, 2);
    // price with a flat coin
    c.font = `800 72px ${F}`;
    const txt = String(left);
    const w = c.measureText(txt).width;
    const cx = 128 - (w + 40) / 2 + 13;
    c.fillStyle = '#d9a441';
    c.beginPath();
    c.arc(cx, 166, 13, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#b58224';
    c.lineWidth = 4;
    c.stroke();
    c.fillStyle = '#ffffff';
    c.textAlign = 'left';
    c.fillText(txt, cx + 24, 170);
    this.tex.needsUpdate = true;
    const p = this.paid / this.cost;
    this.fill.scale.set(1, Math.max(0.001, p), 1);
    this.fill.position.z = (1 - p) * 0.81;
  }
}
