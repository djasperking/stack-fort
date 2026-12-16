/** Keyboard + mouse state, with "pressed this frame" edges and pointer lock. */
export class Input {
  private keys = new Set<string>();
  private pressedKeys = new Set<string>();
  private buttons = new Set<number>();
  private pressedButtons = new Set<number>();
  /** Keys/buttons held by the debug API (lets automated play-tests drive the game). */
  readonly virtualKeys = new Set<string>();
  readonly virtualButtons = new Set<number>();
  /** Held by a phone controller (see PhoneLink). */
  readonly padKeys = new Set<string>();
  readonly padButtons = new Set<number>();
  /** Phone joystick, -1..1 (x right, y forward). */
  padMoveX = 0;
  padMoveY = 0;
  mouseDX = 0;
  mouseDY = 0;
  /** Mouse wheel notches this frame (+ = scroll down / zoom out). */
  wheel = 0;
  locked = false;
  /** Overhead view: the mouse is a free cursor instead of being captured. */
  free = false;
  /** Cursor position in window pixels. */
  mouseX = window.innerWidth / 2;
  mouseY = window.innerHeight / 2;
  onLockChange: (locked: boolean) => void = () => {};
  onKey: (code: string) => void = () => {};

  constructor(private el: HTMLElement) {
    const captured = ['Tab', 'Space', 'ControlLeft', 'KeyF'];
    window.addEventListener('keydown', (e) => {
      if (captured.includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        this.pressedKeys.add(e.code);
        this.onKey(e.code);
      }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.buttons.clear(); });
    el.addEventListener('mousedown', (e) => {
      if (!this.locked && !this.free) return;
      this.buttons.add(e.button);
      this.pressedButtons.add(e.button);
    });
    window.addEventListener('mouseup', (e) => this.buttons.delete(e.button));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += Math.sign(e.deltaY); }, { passive: false });
    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) this.buttons.clear();
      this.onLockChange(this.locked);
    });
  }

  requestLock() {
    if (this.locked) return;
    try {
      const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch { /* not allowed right now */ }
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  down(code: string) { return this.keys.has(code) || this.virtualKeys.has(code) || this.padKeys.has(code); }
  pressed(code: string) { return this.pressedKeys.has(code); }
  mouseDown(b: number) { return this.buttons.has(b) || this.virtualButtons.has(b) || this.padButtons.has(b); }
  mousePressed(b: number) { return this.pressedButtons.has(b); }

  /** Simulate an edge press (used by the debug API). */
  tap(code: string) { this.pressedKeys.add(code); this.onKey(code); }
  click(b: number) { this.pressedButtons.add(b); }

  endFrame() {
    this.pressedKeys.clear();
    this.pressedButtons.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }
}
