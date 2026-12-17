/**
 * Movement input: a floating joystick (touch or mouse, anywhere on the screen)
 * plus WASD / arrow keys.
 */
export class Input {
  private keys = new Set<string>();
  private id = -1;
  private ox = 0;
  private oy = 0;
  private dx = 0;
  private dy = 0;
  readonly R = 58;

  constructor(surface: HTMLElement, private base: HTMLElement, private knob: HTMLElement) {
    surface.addEventListener('pointerdown', (e) => {
      if (this.id !== -1) return;
      this.id = e.pointerId;
      this.ox = e.clientX;
      this.oy = e.clientY;
      this.dx = this.dy = 0;
      surface.setPointerCapture(e.pointerId);
      this.base.style.transform = `translate(${this.ox}px, ${this.oy}px)`;
      this.base.classList.add('on');
      this.drawKnob();
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.id) return;
      let dx = e.clientX - this.ox, dy = e.clientY - this.oy;
      const d = Math.hypot(dx, dy);
      if (d > this.R) {
        // drag the base along so the stick never "sticks" at the rim
        const over = d - this.R;
        this.ox += (dx / d) * over;
        this.oy += (dy / d) * over;
        dx = e.clientX - this.ox;
        dy = e.clientY - this.oy;
        this.base.style.transform = `translate(${this.ox}px, ${this.oy}px)`;
      }
      this.dx = dx;
      this.dy = dy;
      this.drawKnob();
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.id) return;
      this.id = -1;
      this.dx = this.dy = 0;
      this.base.classList.remove('on');
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
    addEventListener('keydown', (e) => this.keys.add(e.code));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  private drawKnob() {
    this.knob.style.transform = `translate(${this.dx}px, ${this.dy}px)`;
  }

  /** x right, y up; length 0..1 */
  get move() {
    const k = this.keys;
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (x || y) {
      const l = Math.hypot(x, y);
      return { x: x / l, y: y / l };
    }
    if (this.id === -1) return { x: 0, y: 0 };
    x = this.dx / this.R;
    y = -this.dy / this.R;
    const l = Math.hypot(x, y);
    if (l < 0.12) return { x: 0, y: 0 };
    const s = Math.min(1, l) / l;
    return { x: x * s, y: y * s };
  }
}
