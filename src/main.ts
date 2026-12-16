import './style.css';
import { Assets } from './core/Assets';
import { Game } from './Game';
import { CharLib } from './world/Characters';
import { StorySystem } from './systems/StorySystem';

const btn = document.getElementById('start-btn') as HTMLButtonElement;
btn.disabled = true;
const label = btn.querySelector('.play-label') as HTMLElement;
label.textContent = 'Loading 0%';
let pa = 0, pc = 0;
const show = () => {
  const p = pa * 0.75 + pc * 0.25;
  label.textContent = `Loading ${Math.round(p * 100)}%`;
  btn.style.setProperty('--p', String(p));
};
Promise.all([
  Assets.load((p) => { pa = p; show(); }),
  CharLib.load((p) => { pc = p; show(); }),
]).then(() => {
  btn.disabled = false;
  const saved = StorySystem.saved();
  label.textContent = saved ? 'Continue' : 'Play';
  btn.classList.add('ready');
  if (saved) {
    btn.title = saved.chapter;
    const sub = document.createElement('small'); sub.className = 'play-sub'; sub.textContent = saved.chapter;
    btn.appendChild(sub); btn.classList.add('has-sub');
    document.getElementById('newgame-btn')!.classList.remove('hidden');
  }
  new Game(document.getElementById('app')!);
});
