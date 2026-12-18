import './style.css';
import { Game } from './game/game';
import { loadKit } from './game/kit';
import { dressScene } from './game/surfaces';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const playBtn = document.getElementById('play') as HTMLButtonElement;
playBtn.disabled = true;
await loadKit();
playBtn.disabled = false;
const game = new Game(canvas);
// real wood, brick and stone on everything built from plain shapes
dressScene(game.scene);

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

/* ---------------------------------------------------------------- account */
const cloud = game.cloud;
const $ = (id: string) => document.getElementById(id)!;
const acct = $('account'), form = $('acct-form') as HTMLFormElement, open = $('acct-open'), who = $('acct-who'), msg = $('acct-msg');
const email = $('acct-email') as HTMLInputElement, pass = $('acct-pass') as HTMLInputElement;
const drawAccount = () => {
  acct.classList.toggle('hidden', !cloud.enabled);
  who.classList.toggle('hidden', !cloud.signedIn);
  open.classList.toggle('hidden', cloud.signedIn || !form.classList.contains('hidden'));
  if (cloud.signedIn) form.classList.add('hidden');
  who.querySelector('b')!.textContent = cloud.email ?? '';
};
const say = (t: string, bad = false) => {
  msg.textContent = t;
  msg.classList.toggle('bad', bad);
};
/** After signing in: bring down a newer cloud fort, or put this browser's fort online. */
async function sync(fromLoad: boolean) {
  const remote = await cloud.load().catch(() => null);
  const local = Game.readLocal();
  const localT = Number(local?.t ?? 0);
  if (remote && remote.updated > localT + 2000 && JSON.stringify(remote.data) !== JSON.stringify(local)) {
    // the online fort is newer: load it (only from the start screen, never mid-game)
    if (!home.classList.contains('gone')) {
      if (fromLoad && sessionStorage.getItem('sf.synced')) return;
      sessionStorage.setItem('sf.synced', '1');
      Game.writeLocal({ ...remote.data, t: remote.updated });
      location.reload();
    }
  } else if (local && (!remote || localT > remote.updated)) {
    await cloud.uploadNow(local);
  }
}
open.addEventListener('click', (e) => {
  e.stopPropagation();
  form.classList.remove('hidden');
  open.classList.add('hidden');
  email.focus();
});
// typing in the form must not walk the builder
form.addEventListener('keydown', (e) => e.stopPropagation());
form.addEventListener('keyup', (e) => e.stopPropagation());
async function go(kind: 'in' | 'up') {
  const em = email.value.trim(), pw = pass.value;
  if (!/^\S+@\S+\.\S+$/.test(em)) return say('Enter your email address.', true);
  if (pw.length < 6) return say('Use a password of at least 6 characters.', true);
  say(kind === 'in' ? 'Signing in...' : 'Creating your account...');
  try {
    const r = kind === 'in' ? await cloud.signIn(em, pw) : await cloud.signUp(em, pw);
    if (r === 'confirm') {
      say('Almost there: open the link we emailed you, then sign in here.');
      return;
    }
    if (r) return say(r, true);
    pass.value = '';
    say('');
    drawAccount();
    await sync(false);
  } catch {
    say('No connection. Check your internet and try again.', true);
  }
}
form.addEventListener('submit', (e) => {
  e.preventDefault();
  void go('in');
});
$('acct-up').addEventListener('click', () => void go('up'));
$('acct-out').addEventListener('click', () => {
  cloud.flush();
  cloud.signOut();
  drawAccount();
});
drawAccount();
if (cloud.signedIn) void sync(true).then(drawAccount);
// send the last save before the page goes away
addEventListener('pagehide', () => cloud.flush());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') cloud.flush();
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
