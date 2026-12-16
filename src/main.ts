import './style.css';
import { Assets } from './core/Assets';
import { Game } from './Game';
import { CharLib } from './world/Characters';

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
  label.textContent = 'Play';
  btn.classList.add('ready');
  new Game(document.getElementById('app')!);
});
