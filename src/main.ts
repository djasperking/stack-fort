import './style.css';
import { Game } from './game/game';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const game = new Game(canvas);

// stop phones zooming or scrolling while you play
for (const ev of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

void document.fonts?.ready.then(() => game.redrawPads());

const home = document.getElementById('home')!;
const play = document.getElementById('play')!;
const playLabel = document.getElementById('play-label')!;
const restart = document.getElementById('restart')!;
if (game.hasSave) {
  playLabel.textContent = 'Continue';
  restart.classList.remove('hidden');
}

play.addEventListener('click', () => {
  home.classList.add('gone');
  document.body.classList.add('playing');
  game.start();
  if (matchMedia('(pointer: coarse)').matches) void document.documentElement.requestFullscreen?.().catch(() => undefined);
});
restart.addEventListener('click', () => {
  Game.reset();
  location.reload();
});

const sound = document.getElementById('sound')!;
const drawSound = () => sound.classList.toggle('off', !game.sfx.on);
drawSound();
sound.addEventListener('click', (e) => {
  e.stopPropagation();
  game.sfx.toggle();
  drawSound();
});

// on a computer, show the address to open on a phone
if (import.meta.env.DEV && !matchMedia('(pointer: coarse)').matches) {
  fetch('/__lan')
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { urls: string[] } | null) => {
      if (!d?.urls?.length) return;
      const el = document.getElementById('phone')!;
      el.querySelector('b')!.textContent = d.urls[0];
      el.classList.remove('hidden');
    })
    .catch(() => undefined);
}

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.update(dt);
  game.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
