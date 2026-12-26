import * as THREE from 'three';
import { Hud } from './hud';
import { Sfx } from './audio';
import { Input } from './input';
import { PHONE } from './device';

/** What all the games share: the one screen they draw on, the panels round it and the sound. */
export class Stage {
  renderer: THREE.WebGLRenderer;
  hud = new Hud();
  sfx = new Sfx();
  input: Input;
  constructor(canvas: HTMLCanvasElement) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: PHONE ? 'default' : 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    this.renderer = r;
    this.input = new Input(canvas, document.getElementById('joy')!, document.getElementById('knob')!);
    const size = () => r.setSize(innerWidth, innerHeight, false);
    size();
    addEventListener('resize', size);
  }
}
