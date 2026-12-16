/// <reference types="vite/client" />
import type { GameStatus, PadMsg } from './protocol';

/**
 * Phone controller. Left thumb: a floating joystick wherever it lands. Right thumb: drag to
 * look. Buttons send held keys or one-off taps. State goes to the game 30 times a second
 * over the dev server's socket.
 */
const id = Math.random().toString(36).slice(2, 10);
const held = new Set<string>();
const toggled = new Set<string>();
let taps: string[] = [];
let mx = 0, my = 0, lx = 0, ly = 0;
const LOOK_SENS = 1.6;

const $ = (s: string) => document.querySelector(s) as HTMLElement;

// ---------- never zoom, scroll, select or pop up menus ----------
// Two thumbs on the glass (stick + look) look like a pinch to the browser, and iPhones ignore
// "user-scalable=no", so every touch gesture is cancelled here. Our controls use pointer events,
// which still fire.
const stop = (e: Event) => { if (e.cancelable) e.preventDefault(); };
for (const ev of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu', 'selectstart', 'wheel'])
  document.addEventListener(ev, stop, { passive: false });
// if the page got zoomed anyway (an older browser), snap it back
const vp = document.querySelector('meta[name=viewport]') as HTMLMetaElement;
const unzoom = () => {
  if ((window.visualViewport?.scale ?? 1) > 1.01) {
    const c = vp.content;
    vp.content = c.replace('maximum-scale=1', 'maximum-scale=1.01');
    requestAnimationFrame(() => { vp.content = c; });
  }
};
window.visualViewport?.addEventListener('resize', unzoom);
setInterval(unzoom, 1000);
const buzz = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* not supported */ } };

// ---------- joystick ----------
const zone = $('#move-zone'), base = $('#stick-base'), knob = $('#stick-knob');
let stickId: number | null = null, ox = 0, oy = 0;
const R = 60;
zone.addEventListener('pointerdown', (e) => {
  if (stickId !== null) return;
  stickId = e.pointerId; zone.setPointerCapture(e.pointerId);
  const r = zone.getBoundingClientRect();
  ox = e.clientX; oy = e.clientY;
  base.style.left = `${e.clientX - r.left}px`; base.style.top = `${e.clientY - r.top}px`;
  base.classList.add('on');
  moveStick(e);
});
const moveStick = (e: PointerEvent) => {
  let dx = e.clientX - ox, dy = e.clientY - oy;
  const l = Math.hypot(dx, dy);
  if (l > R) { dx *= R / l; dy *= R / l; }
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  const dead = 0.12;
  const k = Math.min(1, l / R);
  const s = k < dead ? 0 : (k - dead) / (1 - dead);
  mx = l > 0 ? (dx / Math.min(l, R)) * s : 0;
  my = l > 0 ? (-dy / Math.min(l, R)) * s : 0;
};
zone.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
const endStick = (e: PointerEvent) => {
  if (e.pointerId !== stickId) return;
  stickId = null; mx = my = 0;
  knob.style.transform = '';
  base.style.left = base.style.top = ''; // back to its resting spot
  base.classList.remove('on');
};
zone.addEventListener('pointerup', endStick);
zone.addEventListener('pointercancel', endStick);

// ---------- look ----------
const look = $('#look-zone');
const lookPts = new Map<number, { x: number; y: number }>();
look.addEventListener('pointerdown', (e) => { look.setPointerCapture(e.pointerId); lookPts.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
look.addEventListener('pointermove', (e) => {
  const p = lookPts.get(e.pointerId);
  if (!p) return;
  lx += (e.clientX - p.x) * LOOK_SENS; ly += (e.clientY - p.y) * LOOK_SENS;
  p.x = e.clientX; p.y = e.clientY;
});
const endLook = (e: PointerEvent) => lookPts.delete(e.pointerId);
look.addEventListener('pointerup', endLook);
look.addEventListener('pointercancel', endLook);

// ---------- buttons ----------
document.querySelectorAll<HTMLButtonElement>('button[data-hold]').forEach((b) => {
  const code = b.dataset.hold!;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); b.setPointerCapture(e.pointerId);
    held.add(code); taps.push(code); b.classList.add('down'); buzz();
  });
  const up = () => { held.delete(code); b.classList.remove('down'); };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  // drag-to-aim while firing: moving a finger that started on Attack also turns the camera
  let last: { x: number; y: number } | null = null;
  b.addEventListener('pointerdown', (e) => { last = { x: e.clientX, y: e.clientY }; });
  b.addEventListener('pointermove', (e) => {
    if (!last || !held.has(code)) return;
    lx += (e.clientX - last.x) * LOOK_SENS; ly += (e.clientY - last.y) * LOOK_SENS;
    last = { x: e.clientX, y: e.clientY };
  });
});
document.querySelectorAll<HTMLButtonElement>('button[data-tap]').forEach((b) => {
  const code = b.dataset.tap!;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); taps.push(code); b.classList.add('down'); buzz();
    if (code === 'start') goFullscreen();
  });
  const up = () => b.classList.remove('down');
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
});
document.querySelectorAll<HTMLButtonElement>('button[data-toggle]').forEach((b) => {
  const code = b.dataset.toggle!;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); buzz();
    if (toggled.has(code)) { toggled.delete(code); b.classList.remove('on'); } else { toggled.add(code); b.classList.add('on'); }
  });
});

// ---------- full screen + keep the screen awake ----------
function goFullscreen() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    if (!document.fullscreenElement) (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.());
    (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {});
  } catch { /* not supported */ }
  wakeLock();
}
$('#fs').addEventListener('pointerdown', (e) => { e.preventDefault(); buzz(); goFullscreen(); });
let lock: { release(): Promise<void> } | null = null;
async function wakeLock() {
  try { lock = await (navigator as Navigator & { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* not allowed */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && lock) wakeLock(); });

// ---------- link to the game ----------
const conn = $('#conn'), connText = $('#conn em'), prompt = $('#prompt'), menu = $('#menu-overlay'), menuMsg = $('#menu-msg');
let lastStatus = 0;
const hot = import.meta.hot;
if (!hot) {
  connText.textContent = 'No link';
  menuMsg.textContent = 'This controller only works while the game runs from the dev server (npm run dev).';
}
hot?.on('ls:game', (s: GameStatus) => {
  lastStatus = performance.now();
  const mine = !s.driver || s.driver === id;
  connText.textContent = mine ? 'Connected' : 'Another phone is driving';
  conn.classList.toggle('off', !mine);
  $('#crouch').classList.toggle('on', s.crouching);
  // buttons follow what you're doing
  const mode = s.vehicle === 'heli' ? 'flying' : s.vehicle ? 'driving' : 'on-foot';
  document.body.classList.toggle('on-foot', mode === 'on-foot');
  document.body.classList.toggle('driving', mode === 'driving');
  document.body.classList.toggle('flying', mode === 'flying');
  document.body.classList.toggle('panel', !!s.panel);
  if (mode !== 'on-foot' && toggled.size) { toggled.clear(); $('#sprint').classList.remove('on'); }
  if (s.state === 'playing') {
    menu.classList.add('hidden');
    $('#hp-fill').style.width = `${Math.max(0, Math.min(100, s.hp))}%`;
    $('#st-fill').style.width = `${Math.max(0, Math.min(100, s.stamina))}%`;
    $('#weapon-name').textContent = s.weapon || '—';
    $('#weapon-ammo').textContent = s.ammo;
    if (prompt.textContent !== s.prompt) prompt.textContent = s.prompt;
  } else {
    menu.classList.remove('hidden');
    $('#start').textContent = s.state === 'dead' ? 'Try again' : 'Start';
    menuMsg.textContent = s.state === 'dead' ? 'You died.' : 'Game found on your computer. Press Start.';
  }
});
setInterval(() => {
  if (performance.now() - lastStatus > 2500) {
    connText.textContent = 'Looking for the game'; conn.classList.add('off');
    if (!menu.classList.contains('hidden')) menuMsg.textContent = 'Open the game on your computer (same Wi-Fi), then press Start.';
  }
}, 1000);

setInterval(() => {
  const msg: PadMsg = { id, mx: +mx.toFixed(3), my: +my.toFixed(3), lx: Math.round(lx * 10) / 10, ly: Math.round(ly * 10) / 10, held: [...held, ...toggled], taps };
  lx = ly = 0; taps = [];
  hot?.send('ls:pad', msg);
}, 33);
