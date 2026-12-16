import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';

export type Quality = 'low' | 'medium' | 'high';

/** Cinematic grade: richer colour, gentle S-curve contrast, teal shadows / warm highlights, soft vignette, fine grain. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    hurt: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float time; uniform float hurt;
    varying vec2 vUv;
    float rand(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, 1.14);                       // a little more colour
      c.rgb = mix(c.rgb, c.rgb * c.rgb * (3.0 - 2.0 * c.rgb), 0.35); // soft S-curve contrast
      c.rgb += vec3(-0.01, 0.004, 0.016) * (1.0 - l) * (1.0 - l); // teal in the shadows
      c.rgb *= mix(vec3(1.0), vec3(1.04, 1.01, 0.95), smoothstep(0.4, 0.9, l)); // warm highlights
      float d = distance(vUv, vec2(0.5));
      c.rgb *= smoothstep(0.95, 0.4, d) * 0.22 + 0.78;          // vignette
      c.rgb = mix(c.rgb, c.rgb * vec3(1.0, 0.55, 0.5), hurt * smoothstep(0.25, 0.75, d));
      c.rgb += (rand(vUv * 731.0 + time) - 0.5) * 0.018;        // grain
      gl_FragColor = c;
    }`,
};

/** Post-processing chain. Quality can be changed at runtime (and later from a settings menu). */
export class PostFX {
  readonly composer: EffectComposer;
  private gtao: GTAOPass;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private fxaa: FXAAPass;
  quality: Quality = 'medium';

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.gtao = new GTAOPass(scene, camera, 1, 1);
    this.gtao.blendIntensity = 0.85;
    this.gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1 });
    this.composer.addPass(this.gtao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.5, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.fxaa = new FXAAPass();
    this.composer.addPass(this.fxaa);
    const saved = localStorage.getItem('ls.quality') as Quality | null;
    this.setQuality(saved ?? 'high');
  }

  setQuality(q: Quality) {
    this.quality = q;
    localStorage.setItem('ls.quality', q);
    this.gtao.enabled = q === 'high';
    this.bloom.enabled = q !== 'low';
    this.renderer.shadowMap.enabled = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q === 'high' ? 1.5 : q === 'medium' ? 1.25 : 1));
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(w: number, h: number) {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  render(time: number, hurt: number) {
    this.grade.uniforms.time.value = time % 100;
    this.grade.uniforms.hurt.value = hurt;
    this.composer.render();
  }
}
