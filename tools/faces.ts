/** Dev-only: takes the small portraits on the story cards from the cast's own models. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(230, 280);
document.body.append(r.domElement);
(async () => {
  for (const [id, back] of [['hero', 0x3d4a38], ['archer', 0x4a3a30], ['tam', 0x2f4250], ['wren', 0x4a4a62], ['elin', 0x5a4a38]] as const) {
    const g = (await new GLTFLoader().loadAsync(`/raw/models/p_${id}.glb`)).scene;
    const s = new THREE.Scene();
    s.background = new THREE.Color(back);
    s.add(g, new THREE.HemisphereLight(0xffffff, 0x7a6a5a, 2.2));
    const d = new THREE.DirectionalLight(0xffe6c0, 3);
    d.position.set(1.5, 2.6, 2);
    s.add(d);
    g.updateMatrixWorld(true);
    g.traverse((o) => {
      if (/(Left|Right)Arm$/.test(o.name)) {
        const w = o.getWorldQuaternion(new THREE.Quaternion()), p = o.parent!.getWorldQuaternion(new THREE.Quaternion());
        const down = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), /Left/.test(o.name) ? -1.3 : 1.3);
        o.quaternion.copy(p.invert().multiply(down.multiply(w)));
      }
    });
    let head!: THREE.Object3D;
    g.traverse((o) => /Head$/.test(o.name) && (head ??= o));
    const h = head.getWorldPosition(new THREE.Vector3());
    const c = new THREE.PerspectiveCamera(24, 230 / 280, 0.1, 10);
    c.position.set(0.42, h.y + 0.08, h.z + 1.35);
    c.lookAt(0, h.y + 0.03, h.z);
    r.render(s, c);
    const b = await new Promise<Blob>((f) => r.domElement.toBlob((x) => f(x!), 'image/webp', 0.86));
    await fetch(`/__save?f=fx/face_${id}.webp`, { method: 'POST', body: b });
    const im = new Image();
    im.src = URL.createObjectURL(b);
    document.body.append(im);
  }
  document.getElementById('log')!.textContent = 'done';
})();
