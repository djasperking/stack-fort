import './style.css';
import { Assets } from './core/Assets';
import { Game } from './Game';
import { CharLib } from './world/Characters';

const btn = document.getElementById('start-btn') as HTMLButtonElement;
btn.disabled = true;
btn.textContent = 'Loading 0%';
let pa = 0, pc = 0;
const show = () => { btn.textContent = `Loading ${Math.round((pa * 0.75 + pc * 0.25) * 100)}%`; };
Promise.all([
  Assets.load((p) => { pa = p; show(); }),
  CharLib.load((p) => { pc = p; show(); }),
]).then(() => {
  btn.disabled = false;
  btn.textContent = 'Click to start';
  new Game(document.getElementById('app')!);
});
