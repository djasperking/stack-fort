import './style.css';
import { Assets } from './core/Assets';
import { Game } from './Game';

const btn = document.getElementById('start-btn') as HTMLButtonElement;
btn.disabled = true;
btn.textContent = 'Loading 0%';
Assets.load((p) => { btn.textContent = `Loading ${Math.round(p * 100)}%`; }).then(() => {
  btn.disabled = false;
  btn.textContent = 'Click to start';
  new Game(document.getElementById('app')!);
});
