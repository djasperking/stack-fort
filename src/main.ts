import './style.css';
import { Game } from './game/game';
import { loadKit } from './game/kit';
import { Stage } from './game/stage';
import { PHONE } from './game/device';
import { fetchRest } from './game/files';
import { dressScene } from './game/surfaces';
import { Forest } from './forest/forest';
import { River } from './river/river';
import { Town } from './town/town';
import { Cloud } from './game/cloud';
import { Sync } from './game/sync';
import { purse } from './game/purse';
import { Quality } from './game/batch';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const playBtn = document.getElementById('play') as HTMLButtonElement;
const stage = new Stage(canvas);

// stop phones zooming or scrolling while you play
for (const ev of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

void document.fonts?.ready.then(() => made.fort?.redrawPads());

const $ = (id: string) => document.getElementById(id)!;
const home = document.getElementById('home')!;
const play = document.getElementById('play')!;
const playLabel = document.getElementById('play-label')!;
const restart = document.getElementById('restart')!;
/* ---------------------------------------------------------------- choosing a game */
type Pick = 'fort' | 'forest' | 'river' | 'town';
const GAMES = {
  town: { kicker: 'Build and run a town', title: ['LANTERN', 'FORD'], tag: 'You are the mayor now. Lay the streets, bring the families in and keep the lamps lit, with the dead on the other side of the wall.' },
  fort: { kicker: 'Survival defence', title: ['STACK', 'FORT'], tag: 'The dead are at the fence. Quarry stone, arm the walls and hold the line, wave after wave.' },
  forest: { kicker: 'Woodland trade', title: ['TIMBER', 'CAMP'], tag: 'Fell the old pines, run them through the saw and sell planks to the travellers on the road.' },
  river: { kicker: 'Life on the water', title: ['RIVER', 'LANDING'], tag: 'Steer the hook, land the fish and sell them by the road. Something old is waiting in the deep water.' },
};
/** each game is loaded and built the first time it is chosen */
const KINDS = { fort: Game, forest: Forest, river: River, town: Town };
const made: { fort?: Game; forest?: Forest; river?: River; town?: Town } = {};
const current = () => made[chosen] ?? null;
const kept = localStorage.getItem('sf.pick');
let chosen: Pick = kept === 'forest' || kept === 'river' || kept === 'town' ? kept : 'fort';
let playing = false;
/** the shared coins, on the start screen */
function drawPurse() {
  $('purse').querySelector('b')!.textContent = Math.floor(purse.coins).toLocaleString('en-US');
}
/** the newest save is still being fetched from the account */
let held = false;
function drawPlay() {
  const there = !!made[chosen];
  playBtn.disabled = held || !there;
  playBtn.classList.toggle('loading', !there);
  (restart as HTMLButtonElement).disabled = held;
  if (there) playLabel.textContent = KINDS[chosen].hasSave ? 'Continue' : 'Play';
}
/** let the screen show the last change (a page nobody is looking at may never draw, so not for long) */
const nextFrame = () => new Promise((r) => (requestAnimationFrame(() => setTimeout(r)), setTimeout(r, 120)));
/** fetch and build a game, with the progress shown on its Play button */
async function prepare(g: Pick) {
  if (made[g]) return;
  const show = (k: number) => {
    if (chosen !== g || made[g]) return;
    playLabel.textContent = k < 1 ? `Loading ${Math.floor(k * 100)}%` : 'Nearly there';
    playBtn.style.setProperty('--done', String(k));
  };
  show(0);
  await loadKit(g, show);
  show(1);
  await nextFrame();
  // somebody may have tapped another game meanwhile
  if (chosen !== g || made[g]) return;
  const t = g === 'fort' ? (made.fort = new Game(stage)) : g === 'forest' ? (made.forest = new Forest(stage)) : g === 'river' ? (made.river = new River(stage)) : (made.town = new Town(stage));
  // real wood, brick and stone on everything built from plain shapes
  dressScene(t.scene);
  drawPlay();
  setTimeout(() => void fetchRest(), 4000);
}
const choose = (g: Pick) => {
  chosen = g;
  try {
    localStorage.setItem('sf.pick', g);
  } catch {
    /* no storage */
  }
  const info = GAMES[g];
  $('g-kicker').textContent = info.kicker;
  const spans = $('g-title').querySelectorAll('span');
  spans[0].textContent = info.title[0];
  spans[1].textContent = info.title[1];
  $('g-tag').textContent = info.tag;
  restart.classList.toggle('hidden', !KINDS[g].hasSave);
  drawPlay();
  void prepare(g);
  drawPurse();
  // the town keeps its own chest
  $('purse').classList.toggle('hidden', g === 'town');
  document.querySelector('.how')!.textContent = g === 'town' ? 'Drag to look round, pinch or scroll to zoom, tap to choose.' : 'Drag anywhere to move, or use W A S D.';
  for (const b of document.querySelectorAll<HTMLButtonElement>('#pick button')) b.setAttribute('aria-selected', String(b.dataset.g === g));
};
for (const b of document.querySelectorAll<HTMLButtonElement>('#pick button')) b.addEventListener('click', () => choose(b.dataset.g as Pick));

play.addEventListener('click', () => {
  const g = current();
  if (!g || held) return;
  home.classList.add('gone');
  document.body.classList.add('playing');
  // both trading games share the same panels
  document.body.classList.toggle('forest', chosen !== 'fort');
  document.body.classList.toggle('town', chosen === 'town');
  playing = true;
  g.start();
  if (PHONE) void document.documentElement.requestFullscreen?.().catch(() => undefined);
});
restart.addEventListener('click', () => {
  KINDS[chosen].reset();
  online.reset(chosen);
  location.reload();
});
// back to the game list: save and reload to the start screen
document.getElementById('games')!.addEventListener('click', (e) => {
  e.stopPropagation();
  current()?.save();
  // the page sends the save online as it closes
  location.reload();
});

/* ---------------------------------------------------------------- account */
const cloud = new Cloud();
const online = new Sync(cloud);
choose(chosen);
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
const note = (t: string) => ($('acct-note').textContent = t);
/** Bring this device and the account in step; on the start screen a newer save is loaded straight away. */
async function sync() {
  if (!cloud.signedIn) return;
  if (playing) return void (await online.run(chosen));
  // hold Play until the newest save is here, or an old one would be played over it
  held = true;
  drawPlay();
  let swapped = false;
  try {
    swapped = await online.run(null);
  } finally {
    if (!swapped) {
      held = false;
      drawPlay();
    }
  }
  if (swapped) location.reload();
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
    await sync();
  } catch {
    say('No connection. Check your internet and try again.', true);
  }
}
form.addEventListener('submit', (e) => {
  e.preventDefault();
  void go('in');
});
$('acct-up').addEventListener('click', () => void go('up'));
/** Signing out takes the games off this device, so first make sure the account has them. */
async function leaveAccount() {
  note('Saving...');
  try {
    await online.run(null);
  } catch {
    return note('No connection, so nothing was changed. Sign out when you are back online.');
  }
  cloud.signOut();
  online.clear();
  location.reload();
}
$('acct-out').addEventListener('click', () => {
  void leaveAccount();
});
drawAccount();
const trySync = () => sync().then(() => note('')).catch(() => note('Not saved online yet. Your progress is safe on this device.')).then(drawAccount);
if (cloud.signedIn) {
  note('Checking your saved games...');
  void trySync();
}
// while playing, save online every 20 seconds
setInterval(() => {
  if (playing && cloud.signedIn && document.visibilityState === 'visible') void trySync();
}, 20_000);
// send the last save before the page goes away
const leave = () => {
  if (!cloud.signedIn) return;
  if (playing) current()?.save();
  online.leave(playing ? chosen : null);
};
addEventListener('pagehide', leave);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') leave();
});

const sound = document.getElementById('sound')!;
const drawSound = () => sound.classList.toggle('off', !stage.sfx.on);
drawSound();
sound.addEventListener('click', (e) => {
  e.stopPropagation();
  stage.sfx.toggle();
  drawSound();
});

// on a computer, show the address to open on a phone
if (import.meta.env.DEV && !PHONE) {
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

const quality = new Quality(stage.renderer);
/**
 * A phone gets hot when it draws as often as it can. 30 pictures a second is plenty for these
 * games, and 15 will do behind the start screen; a computer draws every one its screen can show.
 */
const gap = () => (PHONE ? (playing ? 1000 / 30 : 1000 / 15) : 0);
let last = performance.now();
let idle = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const g = current();
  // a little early counts as on time, or every second picture would be missed
  if (!g || now - last < gap() - 4) return;
  if (playing) quality.tick(now - last);
  // never backwards: the first frame's clock can be a little behind
  const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
  last = now;
  g.update(dt);
  g.render();
  if (!playing && ++idle % 30 === 0) drawPurse();
}
requestAnimationFrame(frame);
