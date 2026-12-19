import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
// \0vite/modulepreload-polyfill.js
(function polyfill() {
	const relList = document.createElement("link").relList;
	if (relList && relList.supports && relList.supports("modulepreload")) return;
	for (const link of document.querySelectorAll("link[rel=\"modulepreload\"]")) processPreload(link);
	new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			if (mutation.type !== "childList") continue;
			for (const node of mutation.addedNodes) if (node.tagName === "LINK" && node.rel === "modulepreload") processPreload(node);
		}
	}).observe(document, {
		childList: true,
		subtree: true
	});
	function getFetchOpts(link) {
		const fetchOpts = {};
		if (link.integrity) fetchOpts.integrity = link.integrity;
		if (link.referrerPolicy) fetchOpts.referrerPolicy = link.referrerPolicy;
		if (link.crossOrigin === "use-credentials") fetchOpts.credentials = "include";
		else if (link.crossOrigin === "anonymous") fetchOpts.credentials = "omit";
		else fetchOpts.credentials = "same-origin";
		return fetchOpts;
	}
	function processPreload(link) {
		if (link.ep) return;
		link.ep = true;
		const fetchOpts = getFetchOpts(link);
		fetch(link.href, fetchOpts);
	}
})();
// src/game/surfaces.ts
/**
* Real surfaces: photo-scanned bark, planks, brick and rock from Poly Haven (CC0),
* see public/textures/CREDITS.txt.
*
* Most of the fort is made of simple shapes with no texture coordinates worth using, so the
* surfaces are projected onto each part from three sides ("triplanar" mapping) in the part's
* own space: the grain stays put when a catapult arm swings or a tower turns. Colour, roughness
* and bumps (normal map) all come from the scans.
*/
var FILES = {
	bark: "bark_brown_02",
	plank: "brown_planks_03",
	brick: "red_brick_03",
	stone: "rock_wall_08"
};
/** how many times each scan repeats per metre */
var SCALE = {
	bark: .9,
	plank: .55,
	brick: .45,
	stone: .4
};
var sets = /* @__PURE__ */ new Map();
var loader = new THREE.TextureLoader();
function set(s) {
	let t = sets.get(s);
	if (t) return t;
	const base = `./textures/${FILES[s]}_`;
	const load = (k, srgb) => {
		const tex = loader.load(base + k + ".jpg");
		tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
		tex.anisotropy = 4;
		if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
		return tex;
	};
	t = {
		col: load("col", true),
		nrm: load("nrm", false),
		rgh: load("rgh", false)
	};
	sets.set(s, t);
	return t;
}
var TP_VERT = `
varying vec3 vTpPos;
varying vec3 vTpN;
varying vec3 vTpX;
varying vec3 vTpY;
varying vec3 vTpZ;
`;
var TP_FRAG = `
uniform sampler2D tpCol;
uniform sampler2D tpNrm;
uniform sampler2D tpRgh;
uniform float tpScale;
uniform float tpBump;
varying vec3 vTpPos;
varying vec3 vTpN;
varying vec3 vTpX;
varying vec3 vTpY;
varying vec3 vTpZ;
vec3 tpW() {
  vec3 b = pow(abs(normalize(vTpN)), vec3(4.0));
  return b / (b.x + b.y + b.z);
}
vec4 tpSample(sampler2D t, vec3 w) {
  vec3 p = vTpPos * tpScale;
  return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
}
`;
/** Put a scanned surface on a standard material. Keeps the material's colour as a tint. */
function surface(m, s, bump = 1) {
	if (m.userData.tp) {
		setSurface(m, s);
		return m;
	}
	const t = set(s);
	const u = {
		tpCol: { value: t.col },
		tpNrm: { value: t.nrm },
		tpRgh: { value: t.rgh },
		tpScale: { value: SCALE[s] },
		tpBump: { value: bump }
	};
	m.userData.tp = u;
	m.userData.surface = s;
	m.onBeforeCompile = (sh) => {
		Object.assign(sh.uniforms, u);
		sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + TP_VERT).replace("#include <project_vertex>", `#include <project_vertex>
        vTpPos = transformed;
        vTpN = objectNormal;
        mat3 tpM = normalMatrix;
        #ifdef USE_INSTANCING
        tpM = tpM * mat3(instanceMatrix);
        #endif
        vTpX = tpM * vec3(1.0, 0.0, 0.0);
        vTpY = tpM * vec3(0.0, 1.0, 0.0);
        vTpZ = tpM * vec3(0.0, 0.0, 1.0);`);
		sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + TP_FRAG).replace("#include <map_fragment>", "vec3 tpWt = tpW();\ndiffuseColor.rgb *= tpSample(tpCol, tpWt).rgb;").replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness * tpSample(tpRgh, tpWt).g * 1.4;").replace("#include <normal_fragment_maps>", `{
          // bumps from the scan, projected the same three ways and turned into view space
          vec3 p = vTpPos * tpScale;
          vec3 ln = normalize(vTpN);
          vec3 nx = texture2D(tpNrm, p.zy).xyz * 2.0 - 1.0;
          vec3 ny = texture2D(tpNrm, p.xz).xyz * 2.0 - 1.0;
          vec3 nz = texture2D(tpNrm, p.xy).xyz * 2.0 - 1.0;
          nx = vec3(nx.xy * tpBump + ln.zy, abs(nx.z) * ln.x);
          ny = vec3(ny.xy * tpBump + ln.xz, abs(ny.z) * ln.y);
          nz = vec3(nz.xy * tpBump + ln.xy, abs(nz.z) * ln.z);
          vec3 lN = normalize(nx.zyx * tpWt.x + ny.xzy * tpWt.y + nz.xyz * tpWt.z);
          vec3 vN = normalize(lN.x * vTpX + lN.y * vTpY + lN.z * vTpZ);
          normal = normalize(mix(normal, faceDirection * vN, 0.85));
        }`);
	};
	m.customProgramCacheKey = () => "tp";
	m.needsUpdate = true;
	return m;
}
/** Swap the scan on a material that already has one (the fence going from wood to stone). */
function setSurface(m, s) {
	const u = m.userData.tp;
	if (!u || m.userData.surface === s) return;
	const t = set(s);
	u.tpCol.value = t.col;
	u.tpNrm.value = t.nrm;
	u.tpRgh.value = t.rgh;
	u.tpScale.value = SCALE[s];
	m.userData.surface = s;
}
/** One real brick, cut out of the brick wall scan, on every face of a carried brick. */
function brickMaterial(tint = 0xffffff, emissive = 0, ei = 0) {
	const t = set("brick");
	const crop = (src) => {
		const c = src.clone();
		c.wrapS = c.wrapT = THREE.ClampToEdgeWrapping;
		c.repeat.set(.16, .052);
		c.offset.set(.405, .858);
		return c;
	};
	return new THREE.MeshStandardMaterial({
		color: tint,
		map: crop(t.col),
		normalMap: crop(t.nrm),
		roughnessMap: crop(t.rgh),
		roughness: 1,
		emissive,
		emissiveIntensity: ei
	});
}
/** A rough chunk of the rock scan for quarried stone. */
function stoneMaterial() {
	const t = set("stone");
	const c = (src) => {
		const x = src.clone();
		x.repeat.set(.3, .3);
		return x;
	};
	return new THREE.MeshStandardMaterial({
		color: new THREE.Color(0xe8e4dc).multiplyScalar(1.3),
		map: c(t.col),
		normalMap: c(t.nrm),
		roughnessMap: c(t.rgh),
		roughness: 1
	});
}
/**
* Go over everything already built and give plain-coloured parts a real surface, by their colour:
* browns become wood (dark ones bark, lighter ones sawn planks), plain greys become rock.
* Skips anything with its own texture, vertex colours, a custom shader, or a name (the 3D models).
*/
function dressScene(root) {
	const seen = /* @__PURE__ */ new WeakSet();
	const hsl = {
		h: 0,
		s: 0,
		l: 0
	};
	root.traverse((o) => {
		const mesh = o;
		if (!mesh.isMesh) return;
		const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
		for (const raw of list) {
			if (seen.has(raw)) continue;
			seen.add(raw);
			const m = raw;
			if (!m.isMeshStandardMaterial || m.map || m.vertexColors || m.name || m.userData.tp || m.userData.plain || m.transparent) continue;
			if (m.metalness > .3 || m.emissiveIntensity > .05 && m.emissive.getHex() !== 0) continue;
			m.color.getHSL(hsl, THREE.SRGBColorSpace);
			const deg = hsl.h * 360;
			if (deg >= 12 && deg <= 45 && hsl.s > .2 && hsl.s < .7 && hsl.l > .1 && hsl.l < .62) {
				const bark = hsl.l < .4;
				m.color.setHSL(hsl.h, hsl.s * .35, Math.min(.95, .55 + hsl.l * .9), THREE.SRGBColorSpace);
				surface(m, bark ? "bark" : "plank");
			} else if (hsl.s < .14 && hsl.l > .4 && hsl.l < .8 && m.roughness >= .8) {
				m.color.setHSL(hsl.h, hsl.s, Math.min(1, hsl.l + .3), THREE.SRGBColorSpace).multiplyScalar(1.35);
				surface(m, "stone");
			}
		}
	});
}
// src/game/util.ts
var clamp = (v, a, b) => Math.max(a, Math.min(b, v));
var lerp = (a, b, t) => a + (b - a) * t;
var damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
var rand = (a, b) => a + Math.random() * (b - a);
var pick$1 = (arr) => arr[Math.floor(Math.random() * arr.length)];
function dampAngle(a, b, k, dt) {
	let d = b - a;
	while (d > Math.PI) d -= Math.PI * 2;
	while (d < -Math.PI) d += Math.PI * 2;
	return a + d * (1 - Math.exp(-k * dt));
}
function easeOutBack(t) {
	return 1 + 2.9 * Math.pow(t - 1, 3) + 1.9 * Math.pow(t - 1, 2);
}
/** Seeded random numbers, so the scenery is the same every time. */
function seeded(seed) {
	let a = seed >>> 0;
	return () => {
		a = a + 0x6d2b79f5 >>> 0;
		let t = a;
		t = Math.imul(t ^ t >>> 15, t | 1);
		t ^= t + Math.imul(t ^ t >>> 7, t | 61);
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
var geoCache = /* @__PURE__ */ new Map();
/** Rounded box (shared and cached: never modify the result). */
function rbox(w, h, d, r = .06, seg = 2) {
	const k = `${w},${h},${d},${r},${seg}`;
	let g = geoCache.get(k);
	if (!g) {
		const rr = Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001);
		g = new RoundedBoxGeometry(w, h, d, seg, rr);
		geoCache.set(k, g);
	}
	return g;
}
var matCache = /* @__PURE__ */ new Map();
function mat(color, rough = .7, metal = 0, emissive = 0, ei = 1) {
	const k = `${color}|${rough}|${metal}|${emissive}|${ei}`;
	let m = matCache.get(k);
	if (!m) {
		m = new THREE.MeshStandardMaterial({
			color,
			roughness: rough,
			metalness: metal,
			emissive,
			emissiveIntensity: ei
		});
		matCache.set(k, m);
	}
	return m;
}
function part(geo, m, x = 0, y = 0, z = 0, parent) {
	const o = new THREE.Mesh(geo, m);
	o.position.set(x, y, z);
	o.castShadow = true;
	o.receiveShadow = true;
	parent?.add(o);
	return o;
}
function canvasTex(w, h, draw) {
	const cv = document.createElement("canvas");
	cv.width = w;
	cv.height = h;
	draw(cv.getContext("2d"));
	const t = new THREE.CanvasTexture(cv);
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 4;
	return t;
}
function roundRect(c, x, y, w, h, r) {
	c.beginPath();
	c.moveTo(x + r, y);
	c.arcTo(x + w, y, x + w, y + h, r);
	c.arcTo(x + w, y + h, x, y + h, r);
	c.arcTo(x, y + h, x, y, r);
	c.arcTo(x, y, x + w, y, r);
	c.closePath();
}
/** A flat textured square lying on the ground. */
function decal(tex, size, y = .075) {
	const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({
		map: tex,
		transparent: true,
		depthWrite: false
	}));
	m.rotation.x = -Math.PI / 2;
	m.position.y = y;
	m.renderOrder = 2;
	return m;
}
/**
* Fewer draws: in every group, plain mesh children that share a material are merged into one mesh.
* Groups keep their own transforms, so parts that swing as a group still swing. Meshes the game
* changes one by one (userData.keep), skinned or instanced meshes and lines are left alone.
*/
function mergeByMaterial(root) {
	const groups = [];
	root.traverse((o) => groups.push(o));
	for (const parent of groups) {
		const by = /* @__PURE__ */ new Map();
		for (const c of parent.children) {
			const m = c;
			if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh) continue;
			if (m.children.length || m.userData.keep || Array.isArray(m.material) || !m.visible) continue;
			const list = by.get(m.material) ?? [];
			list.push(m);
			by.set(m.material, list);
		}
		for (const [material, list] of by) {
			if (list.length < 2) continue;
			const geos = list.map((m) => {
				m.updateMatrix();
				let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
				g = g.applyMatrix4(m.matrix);
				for (const k of Object.keys(g.attributes)) if (![
					"position",
					"normal",
					"uv"
				].includes(k)) g.deleteAttribute(k);
				if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
				g.morphAttributes = {};
				return g;
			});
			const merged = mergeGeometries(geos, false);
			if (!merged) continue;
			for (const m of list) parent.remove(m);
			const one = new THREE.Mesh(merged, material);
			one.castShadow = list.some((m) => m.castShadow);
			one.receiveShadow = true;
			parent.add(one);
		}
	}
}
// src/game/models.ts
/** Brick press: hopper on top, a stamping piston, and a chute out to the +X side. */
function buildPress() {
	const g = new THREE.Group();
	const yellow = mat(0xf6b42b, .45), grey = mat(6121074, .75), steel = mat(0xc9d2dc, .25, .8), dark = mat(2896184, .7);
	part(rbox(2.5, .3, 2.3, .08), grey, 0, .15, 0, g);
	part(rbox(2, 1.4, 1.8, .16), yellow, 0, 1, 0, g);
	for (let i = -2; i <= 2; i++) {
		const s = part(rbox(.16, .4, .02, .01), dark, i * .38, .42, .91, g);
		s.rotation.z = .6;
	}
	const hop = part(new THREE.CylinderGeometry(1, .55, .8, 4, 1), grey, 0, 2.1, 0, g);
	hop.rotation.y = Math.PI / 4;
	part(new THREE.CylinderGeometry(.85, .85, .08, 4, 1), mat(0xb4563a, .9), 0, 2.42, 0, g).rotation.y = Math.PI / 4;
	const piston = new THREE.Group();
	piston.position.set(.55, 1.75, 0);
	g.add(piston);
	part(new THREE.CylinderGeometry(.16, .16, .7, 14), steel, 0, .3, 0, piston);
	part(rbox(.5, .18, .5, .05), dark, 0, .7, 0, piston);
	const chute = part(rbox(.9, .12, .8, .04), grey, 1.25, .62, 0, g);
	chute.rotation.z = -.35;
	return {
		group: g,
		piston,
		lamp: part(new THREE.SphereGeometry(.12, 12, 8), mat(4063098, .3, 0, 1769306, 1.5), -.7, 1.78, .6, g)
	};
}
/** Kiln that bakes red bricks into burning fire bricks. */
function buildFurnace() {
	const g = new THREE.Group();
	const brick = mat(0xa94c37, .85), stone = mat(7171960, .8), glow = mat(0xff8a1a, .4, 0, 0xff5a00, 2.2);
	part(rbox(2.5, .3, 2.5, .08), stone, 0, .15, 0, g);
	part(new THREE.CylinderGeometry(1.05, 1.25, 1.7, 22), brick, 0, 1.15, 0, g);
	part(new THREE.SphereGeometry(1.05, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), brick, 0, 2, 0, g);
	part(new THREE.CylinderGeometry(.22, .26, 1.1, 14), stone, .45, 2.9, -.3, g);
	const mouth = part(rbox(.9, .7, .3, .1), mat(2759188, .9), 0, .95, 1.05, g);
	mouth.castShadow = false;
	part(rbox(.7, .5, .05, .08), glow, 0, .95, 1.21, g);
	const light = new THREE.PointLight(0xff7a2a, 6, 7, 2);
	light.position.set(0, 1.1, 1.8);
	g.add(light);
	return {
		group: g,
		light
	};
}
var iconCache = /* @__PURE__ */ new Map();
function padIcon(kind) {
	let t = iconCache.get(kind);
	if (t) return t;
	t = canvasTex(256, 256, (c) => {
		c.strokeStyle = kind === "coin" ? "#d9a441" : kind === "fire" ? "#e8803d" : "#c9ced4";
		c.lineWidth = 6;
		c.lineCap = "square";
		for (const [x, y, dx, dy] of [
			[
				22,
				22,
				1,
				1
			],
			[
				234,
				22,
				-1,
				1
			],
			[
				22,
				234,
				1,
				-1
			],
			[
				234,
				234,
				-1,
				-1
			]
		]) {
			c.beginPath();
			c.moveTo(x, y + dy * 36);
			c.lineTo(x, y);
			c.lineTo(x + dx * 36, y);
			c.stroke();
		}
		c.lineWidth = 8;
		c.lineJoin = "round";
		c.lineCap = "round";
		if (kind === "coin") for (let i = 0; i < 3; i++) {
			c.beginPath();
			c.ellipse(128, 150 - i * 22, 40, 13, 0, 0, Math.PI * 2);
			c.stroke();
		}
		else {
			c.strokeRect(84, 120, 88, 44);
			c.beginPath();
			const up = kind === "out";
			c.moveTo(128, up ? 104 : 62);
			c.lineTo(128, up ? 62 : 104);
			c.moveTo(110, up ? 80 : 86);
			c.lineTo(128, up ? 62 : 104);
			c.lineTo(146, up ? 80 : 86);
			c.stroke();
		}
	});
	iconCache.set(kind, t);
	return t;
}
/** Square pad on the ground where items are picked up or dropped off. */
function buildPad(kind) {
	const g = new THREE.Group();
	const col = kind === "coin" ? 2828838 : 2369324;
	const base = part(rbox(1.8, .06, 1.8, .025), mat(col, .7), 0, .03, 0, g);
	base.castShadow = false;
	g.add(decal(padIcon(kind), 1.75, .065));
	return g;
}
var warnTex = null;
/** Yellow "!" sign shown over a pile that is full. */
function buildWarnSign() {
	warnTex ??= canvasTex(128, 128, (c) => {
		c.fillStyle = "#ffcf26";
		c.strokeStyle = "#d62c1a";
		c.lineWidth = 10;
		c.beginPath();
		c.moveTo(64, 10);
		c.lineTo(120, 112);
		c.lineTo(8, 112);
		c.closePath();
		c.fill();
		c.stroke();
		c.fillStyle = "#1a1a1a";
		c.font = "bold 72px system-ui, sans-serif";
		c.textAlign = "center";
		c.fillText("!", 64, 100);
	});
	const s = new THREE.Sprite(new THREE.SpriteMaterial({
		map: warnTex,
		depthTest: false
	}));
	s.scale.set(1.1, 1.1, 1);
	s.renderOrder = 10;
	return s;
}
/** Bouncing arrow over the current goal. */
function buildGoalArrow() {
	const g = new THREE.Group();
	const m = mat(0xffd23a, .35, 0, 0xffa800, .6);
	const head = part(new THREE.ConeGeometry(.55, .8, 4), m, 0, .4, 0, g);
	head.rotation.x = Math.PI;
	head.rotation.y = Math.PI / 4;
	part(rbox(.28, .6, .28, .06), m, 0, 1.05, 0, g);
	g.traverse((o) => o.castShadow = false);
	const ring = new THREE.Mesh(new THREE.RingGeometry(.85, 1.05, 40), new THREE.MeshBasicMaterial({
		color: 0xffe066,
		transparent: true,
		opacity: .8,
		depthWrite: false
	}));
	ring.rotation.x = -Math.PI / 2;
	return {
		arrow: g,
		ring
	};
}
function pineGeometries() {
	const trunk = new THREE.CylinderGeometry(.16, .22, .9, 8).translate(0, .45, 0);
	const c1 = new THREE.ConeGeometry(1.25, 1.5, 9).translate(0, 1.45, 0);
	const c2 = new THREE.ConeGeometry(1, 1.3, 9).translate(0, 2.15, 0);
	const c3 = new THREE.ConeGeometry(.7, 1.1, 9).translate(0, 2.8, 0);
	return {
		trunk,
		leaves: mergeGeometries([
			c1,
			c2,
			c3
		])
	};
}
function buildCrate() {
	const g = new THREE.Group();
	const w = mat(0xb07a45, .85), d = mat(8213808, .9);
	part(rbox(1, 1, 1, .05), w, 0, .5, 0, g);
	for (const s of [-1, 1]) {
		const a = part(rbox(1.3, .12, .04, .02), d, 0, .5, s * .51, g);
		a.rotation.z = Math.PI / 4;
		const b = part(rbox(.04, .12, 1.3, .02), d, s * .51, .5, 0, g);
		b.rotation.x = Math.PI / 4;
	}
	return g;
}
// src/game/kit.ts
/**
* Real 3D characters (Quaternius, from poly.pizza; see public/models/CREDITS.txt).
*
* The player and the workers are only a handful, so they use the model as it is: a skinned mesh
* with its own animation mixer. The horde can be hundreds strong, so each zombie model is "baked":
* every vertex of every frame of its walk, run, attack, idle and death is worked out once at load
* and stored in a texture. One instanced mesh per model then draws the whole crowd, each zombie
* picking its own frame on the GPU.
*/
/** Filled in by loadKit(); empty when the models could not be loaded (the game then draws its own figures). */
var kit = {};
/**
* Photo-scanned props from Poly Haven (CC0; see tools/convert.ts ?ph): the cannon on its carriage,
* the stone fort wall pieces by name (e.g. 'wall_thin_straight_01') and the castle gate.
* Each is missing when its file could not be loaded (the game then builds its own).
*/
var props = {};
var TEX_W = 1024;
var HUMAN_H = 1.72;
/** A clip by its short name ("Walk"), ignoring the "Armature|" prefixes exporters add. */
function clipNamed(g, name) {
	return g.animations.filter((a) => a.name.split("|").pop() === name).sort((a, b) => a.name.length - b.name.length)[0];
}
var VAT_GLSL = `
uniform highp sampler2D uVatPos;
uniform highp sampler2D uVatNrm;
uniform int uVatV;
attribute vec4 aVat;
vec3 vatAt(highp sampler2D t, float f) {
  int i = int(f + 0.5) * uVatV + gl_VertexID;
  return texelFetch(t, ivec2(i % ${TEX_W}, i / ${TEX_W}), 0).xyz;
}
`;
function vatMaterial(m, pos, nrm, V) {
	m.onBeforeCompile = (sh) => {
		sh.uniforms.uVatPos = { value: pos };
		sh.uniforms.uVatNrm = { value: nrm };
		sh.uniforms.uVatV = { value: V };
		sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + VAT_GLSL).replace("#include <begin_vertex>", "vec3 transformed = mix(vatAt(uVatPos, aVat.x), vatAt(uVatPos, aVat.y), aVat.z);").replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(mix(vatAt(uVatNrm, aVat.x), vatAt(uVatNrm, aVat.y), aVat.z));\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif");
	};
	return m;
}
/**
* Bake a skinned model. spec: clip key -> [clip name, frames, loops]. The result stands on y=0,
* HEIGHT tall in its first clip's first frame, facing +Z like everything else in the game.
*/
function bake(g, spec, height) {
	const root = g.scene;
	root.updateMatrixWorld(true);
	const meshes = [];
	root.traverse((o) => {
		if (o.isMesh) meshes.push(o);
	});
	let V = 0;
	for (const m of meshes) V += m.geometry.attributes.position.count;
	const uv = new Float32Array(V * 2), col = new Float32Array(V * 3), idx = [];
	let map = null;
	let alphaTest = 0, side = THREE.FrontSide;
	let off = 0;
	for (const m of meshes) {
		const ge = m.geometry, n = ge.attributes.position.count;
		const mt = Array.isArray(m.material) ? m.material[0] : m.material;
		map ??= mt.map ?? null;
		alphaTest = Math.max(alphaTest, mt.alphaTest);
		if (mt.side === THREE.DoubleSide) side = THREE.DoubleSide;
		const u = ge.attributes.uv, c = ge.attributes.color;
		for (let i = 0; i < n; i++) {
			if (u) uv.set([u.getX(i), u.getY(i)], (off + i) * 2);
			const r = mt.color.r * (c ? c.getX(i) : 1), gg = mt.color.g * (c ? c.getY(i) : 1), b = mt.color.b * (c ? c.getZ(i) : 1);
			col.set([
				r,
				gg,
				b
			], (off + i) * 3);
		}
		if (ge.index) for (let i = 0; i < ge.index.count; i++) idx.push(ge.index.getX(i) + off);
		else for (let i = 0; i < n; i++) idx.push(off + i);
		off += n;
	}
	const keys = Object.keys(spec);
	const F = keys.reduce((s, k) => s + spec[k][1], 0);
	const P = new Float32Array(F * V * 3), N = new Float32Array(F * V * 3);
	const mixer = new THREE.AnimationMixer(root);
	const v = new THREE.Vector3(), a = new THREE.Vector3();
	const clips = {};
	let f = 0;
	for (const k of keys) {
		const [name, n, loop] = spec[k];
		const clip = clipNamed(g, name);
		clips[k] = {
			start: f,
			n,
			loop
		};
		mixer.stopAllAction();
		const act = clip ? mixer.clipAction(clip) : null;
		if (act) {
			act.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, 1e400);
			act.clampWhenFinished = true;
		}
		for (let s = 0; s < n; s++, f++) {
			if (act && clip) {
				act.reset().play();
				mixer.setTime((loop ? s / n : s / Math.max(1, n - 1)) * clip.duration * (loop ? 1 : .999));
			}
			root.updateMatrixWorld(true);
			let o = 0;
			for (const m of meshes) {
				const ge = m.geometry, cnt = ge.attributes.position.count;
				const sk = m.isSkinnedMesh ? m : null;
				for (let i = 0; i < cnt; i++) {
					v.fromBufferAttribute(ge.attributes.position, i);
					a.fromBufferAttribute(ge.attributes.normal, i).add(v);
					if (sk) {
						sk.applyBoneTransform(i, v);
						sk.applyBoneTransform(i, a);
					}
					v.applyMatrix4(m.matrixWorld);
					a.applyMatrix4(m.matrixWorld).sub(v).normalize();
					const at = (f * V + o + i) * 3;
					P[at] = v.x;
					P[at + 1] = v.y;
					P[at + 2] = v.z;
					N[at] = a.x;
					N[at + 1] = a.y;
					N[at + 2] = a.z;
				}
				o += cnt;
			}
		}
	}
	mixer.stopAllAction();
	const f0 = clips[keys[0]].start;
	let lo = 1e400, hi = -1e400;
	for (let i = 0; i < V; i++) {
		const y = P[(f0 * V + i) * 3 + 1];
		lo = Math.min(lo, y);
		hi = Math.max(hi, y);
	}
	const k = height / (hi - lo);
	const rows = Math.ceil(F * V / TEX_W);
	const tp = new Uint16Array(rows * TEX_W * 4), tn = new Uint16Array(rows * TEX_W * 4);
	const h = THREE.DataUtils.toHalfFloat;
	for (let i = 0; i < F * V; i++) {
		tp[i * 4] = h(P[i * 3] * k);
		tp[i * 4 + 1] = h((P[i * 3 + 1] - lo) * k);
		tp[i * 4 + 2] = h(P[i * 3 + 2] * k);
		tn[i * 4] = h(N[i * 3]);
		tn[i * 4 + 1] = h(N[i * 3 + 1]);
		tn[i * 4 + 2] = h(N[i * 3 + 2]);
	}
	const tex = (d) => {
		const t = new THREE.DataTexture(d, TEX_W, rows, THREE.RGBAFormat, THREE.HalfFloatType);
		t.needsUpdate = true;
		return t;
	};
	const posT = tex(tp), nrmT = tex(tn);
	const geo = new THREE.BufferGeometry();
	const p0 = new Float32Array(V * 3);
	for (let i = 0; i < V; i++) {
		p0[i * 3] = P[(f0 * V + i) * 3] * k;
		p0[i * 3 + 1] = (P[(f0 * V + i) * 3 + 1] - lo) * k;
		p0[i * 3 + 2] = P[(f0 * V + i) * 3 + 2] * k;
	}
	geo.setAttribute("position", new THREE.BufferAttribute(p0, 3));
	geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(V * 3).fill(0), 3));
	geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
	geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
	geo.setIndex(idx);
	geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height / 2, 0), height * 2);
	return {
		geo,
		mat: vatMaterial(new THREE.MeshStandardMaterial({
			map,
			vertexColors: true,
			roughness: .85,
			alphaTest,
			side
		}), posT, nrmT, V),
		depth: vatMaterial(new THREE.MeshDepthMaterial({
			depthPacking: THREE.RGBADepthPacking,
			map: alphaTest ? map : null,
			alphaTest,
			side
		}), posT, nrmT, V),
		clips
	};
}
/** Load and prepare every model. Never throws: on any failure the game keeps its own figures. */
async function loadKit() {
	const base = `./models/`;
	const loader = new GLTFLoader();
	const get = async (f) => {
		for (let i = 0;; i++) try {
			return await loader.loadAsync(base + f);
		} catch (e) {
			if (i >= 2) throw e;
			await new Promise((r) => setTimeout(r, 800 * (i + 1)));
		}
	};
	const shade = (o) => o.traverse((c) => {
		if (c.isMesh) c.castShadow = c.receiveShadow = true;
	});
	const propsLoad = Promise.all([
		"cannon",
		"fort",
		"gate"
	].map(async (n) => {
		try {
			const g = await get(n + ".glb");
			shade(g.scene);
			const top = g.scene.children.length === 1 ? g.scene.children[0] : g.scene;
			if (n === "fort") props.fort = new Map(top.children.map((c) => [c.name, c]));
			else props[n] = g.scene;
		} catch (e) {
			console.warn(`${n} model not loaded`, e);
		}
	}));
	try {
		const [worker, cop, girl, war, para, dog] = await Promise.all([
			"worker.glb",
			"copzombie.glb",
			"zombiegirl.glb",
			"warzombie.glb",
			"parasite.glb",
			"dog.glb"
		].map(get));
		const zed = (walk, death) => ({
			idle: [
				"Idle",
				14,
				true
			],
			walk: [
				walk,
				18,
				true
			],
			run: [
				"Run",
				12,
				true
			],
			attack: [
				"Attack",
				22,
				true
			],
			death: [
				death,
				16,
				false
			],
			climb: [
				"Climb",
				16,
				false
			],
			hit: [
				"Hit",
				10,
				false
			]
		});
		kit.walker = bake(cop, zed("Walk", "Death"), HUMAN_H);
		kit.walker2 = bake(girl, zed("Shamble", "Death2"), HUMAN_H * .95);
		kit.brute = bake(war, zed("Walk", "Death"), HUMAN_H * 1.08);
		kit.boss = bake(para, zed("Walk", "Death"), HUMAN_H * 1.1);
		kit.dog = bake(dog, {
			idle: [
				"Idle",
				10,
				true
			],
			walk: [
				"Walk",
				14,
				true
			],
			run: [
				"Run",
				10,
				true
			],
			attack: [
				"Headbutt",
				10,
				true
			],
			death: [
				"Death",
				12,
				false
			],
			climb: [
				"Jump_Start",
				6,
				false
			],
			hit: [
				"Idle",
				4,
				false
			]
		}, .72);
		const box = new THREE.Box3().setFromObject(worker.scene, true);
		kit.worker = {
			gltf: worker,
			fit: HUMAN_H / (box.max.y - box.min.y)
		};
	} catch (e) {
		console.warn("3D models not loaded; using built-in figures", e);
		for (const k of Object.keys(kit)) delete kit[k];
	}
	await propsLoad;
}
// src/game/world.ts
/** The four yards, west to east. Each one opens up as a new level begins, joined onto the last. */
var YARDS = [
	[-9, 9],
	[9, 25],
	[25, 41],
	[41, 57]
];
var YARD_NAMES = [
	"THE YARD",
	"EAST YARD",
	"STONE YARD",
	"THE OUTPOST"
];
/** The quarry outside the south gate: where the miners stand, and the conveyor that carries stone in. */
var MINER_X = [
	-1.2,
	1.2,
	-3.6,
	3.6,
	-6,
	6
];
var MOUND = {
	x: 0,
	z: 17.6,
	rx: 7.4,
	rz: 3.3
};
var minerZ = (x) => MOUND.z - MOUND.rz * Math.sqrt(Math.max(0, 1 - (x / MOUND.rx) ** 2)) - .7;
var SEGMENTS = [[
	"west",
	-9,
	-12,
	-9,
	6
], [
	"fieldW",
	-9,
	-34,
	-9,
	-12
]];
YARDS.forEach(([a, b], k) => {
	SEGMENTS.push([
		`front${k}`,
		a,
		-12,
		b,
		-12
	], [
		`south${k}`,
		a,
		6,
		b,
		6
	], [
		`wall${k}`,
		b,
		-12,
		b,
		6
	], [
		`field${k}`,
		b,
		-34,
		b,
		-12
	]);
});
var WOOD$1 = [
	0xe6c8a8,
	0xf4dcc0,
	0xd9b896
];
var STONE = [
	0xe8e6e0,
	0xf6f4ee,
	0xd8d6d0
];
var Fence = class {
	logs = [];
	mesh;
	shown = /* @__PURE__ */ new Set([
		"front0",
		"west",
		"south0",
		"wall0",
		"fieldW",
		"field0"
	]);
	sections = [];
	/** section that has been broken through, if any */
	broken = null;
	/** 0 plain logs, 1 thick logs, 2 iron bands, 3 stone wall */
	level = 0;
	bands;
	spikes;
	/** 0 none, 1 wooden stakes, 2 steel spikes */
	spikeLevel = 0;
	spikePts = [];
	m = new THREE.Matrix4();
	q = new THREE.Quaternion();
	e = new THREE.Euler();
	v = new THREE.Vector3();
	s = new THREE.Vector3();
	c = new THREE.Color();
	dark = new THREE.Color(3877406);
	/** the stone wall (fence level 3): one castle wall piece per front section, from the Poly Haven fort kit */
	stones = [];
	stoneGroup = null;
	/** round stone towers on the front corners (the CASTLE TOWERS upgrade) */
	towers = [];
	towersOn = false;
	constructor(scene) {
		const r = seeded(7);
		const bar = (color) => {
			const sp = new THREE.Sprite(new THREE.SpriteMaterial({
				color,
				depthTest: false
			}));
			sp.renderOrder = 12;
			sp.visible = false;
			scene.add(sp);
			return sp;
		};
		for (const [tag, a, b, n] of YARDS.map(([a, b], k) => [
			`front${k}`,
			a,
			b,
			k === 0 ? 6 : 5
		])) for (let i = 0; i < n; i++) {
			const fill = bar(6017387);
			fill.center.set(0, .5);
			fill.renderOrder = 13;
			this.sections.push({
				tag,
				x0: a + (b - a) * i / n,
				x1: a + (b - a) * (i + 1) / n,
				hp: 100,
				max: 100,
				bg: bar(1909033),
				fill
			});
		}
		for (const [tag, ax, az, bx, bz] of SEGMENTS) {
			const len = Math.hypot(bx - ax, bz - az), n = Math.round(len / .36);
			for (let i = 0; i <= n; i++) {
				const t = i / n;
				const field = tag.startsWith("field");
				const x = ax + (bx - ax) * t;
				if (tag === "south0" && (Math.abs(x) < 1.7 || x > -8.75 && x < -7.65)) continue;
				const sec = tag.startsWith("front") ? this.sections.findIndex((q) => q.tag === tag && x >= q.x0 - .01 && x <= q.x1 + .01) : -1;
				this.logs.push({
					x,
					z: az + (bz - az) * t,
					h: (field ? 1.5 : .85) + r() * .14,
					tag,
					lean: (r() - .5) * .06,
					sec,
					shade: i % 3
				});
			}
		}
		const geo = new THREE.CapsuleGeometry(.17, 1, 3, 8).translate(0, .5, 0);
		this.mesh = new THREE.InstancedMesh(geo, surface(new THREE.MeshStandardMaterial({
			color: 0xffffff,
			roughness: .9
		}), "bark"), this.logs.length);
		this.logs.forEach((l, i) => this.mesh.setColorAt(i, this.c.set(WOOD$1[l.shade])));
		this.mesh.castShadow = true;
		this.mesh.receiveShadow = true;
		scene.add(this.mesh);
		this.bands = new THREE.Group();
		const iron = mat(4014924, .45, .7);
		for (const [x0, x1, tag] of YARDS.map(([a, b], k) => [
			a,
			b,
			`front${k}`
		])) for (const y of [.3, .68]) {
			const b = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, .09, .05), iron);
			b.position.set((x0 + x1) / 2, y, -11.8);
			b.userData.tag = tag;
			b.castShadow = true;
			this.bands.add(b);
		}
		this.bands.visible = false;
		scene.add(this.bands);
		for (const [x0, x1, tag] of YARDS.map(([a, b], k) => [
			a,
			b,
			`front${k}`
		])) for (let x = x0 + .3; x < x1 - .2; x += .62) this.spikePts.push({
			x: x + (r() - .5) * .15,
			tag,
			tilt: .75 + r() * .3,
			h: .9 + r() * .3
		});
		const sg = new THREE.ConeGeometry(.09, 1, 6).translate(0, .5, 0);
		this.spikes = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({
			color: 0xffffff,
			roughness: .6,
			metalness: .2
		}), this.spikePts.length);
		this.spikes.castShadow = true;
		scene.add(this.spikes);
		this.buildStones(scene);
		this.buildTowers(scene);
		this.refresh();
	}
	buildTowers(scene) {
		const src = props.fort?.get("tower_round");
		if (!src) return;
		for (const x of [
			-9.5,
			9,
			25.6,
			41,
			57.5
		]) {
			const g = towerAt(src, .17, x, -12.2, .225);
			g.visible = false;
			scene.add(g);
			this.towers.push({
				x,
				g
			});
		}
	}
	/** the towers make every stretch of wall a quarter stronger */
	setTowers(on) {
		this.towersOn = on;
		this.setLevel(this.level);
	}
	buildStones(scene) {
		const src = props.fort?.get("wall_thin_straight_01");
		if (!src) return;
		const size = new THREE.Box3().setFromObject(src).getSize(new THREE.Vector3());
		const k = 1.75 / size.y;
		this.stoneGroup = new THREE.Group();
		this.stoneGroup.visible = false;
		scene.add(this.stoneGroup);
		for (const sec of this.sections) {
			const g = src.clone(true);
			g.position.set(0, 0, 0);
			g.quaternion.identity();
			g.rotation.y = Math.PI / 2;
			g.scale.set(k, k, (sec.x1 - sec.x0 + .02) / size.z);
			g.position.set(sec.x0 - .01, 0, -12 + size.x * k / 2);
			const mats = [];
			g.traverse((o) => {
				const m = o;
				if (!m.isMesh) return;
				m.material = m.material.clone();
				mats.push(m.material);
				m.castShadow = m.receiveShadow = true;
			});
			this.stones.push({
				sec,
				g,
				mats,
				base: mats.map((m) => m.color.clone())
			});
			this.stoneGroup.add(g);
		}
	}
	setLevel(level) {
		this.level = level;
		const max = [
			100,
			180,
			300,
			480
		][level] * (this.towersOn ? 1.25 : 1);
		for (const s of this.sections) {
			const k = s.hp / s.max;
			s.max = max;
			s.hp = max * k;
		}
		this.refresh();
	}
	/** Lean and darken damaged logs; knock a broken section flat. */
	refresh() {
		const thick = this.level >= 3 ? 1.4 : this.level >= 1 ? 1.22 : 1;
		const stone = this.level >= 3;
		const walls = stone && !!this.stoneGroup;
		setSurface(this.mesh.material, stone && !walls ? "stone" : "bark");
		if (this.stoneGroup) this.stoneGroup.visible = walls;
		for (const t of this.towers) {
			const near = YARDS.some(([a, b], k) => this.shown.has(`front${k}`) && t.x >= a - 1 && t.x <= b + 1);
			t.g.visible = this.towersOn && near;
		}
		if (walls) for (const st of this.stones) {
			const s = st.sec;
			st.g.visible = this.shown.has(s.tag);
			const dmg = 1 - s.hp / s.max;
			st.g.scale.y = st.g.scale.x * (s === this.broken ? .3 : 1);
			st.mats.forEach((m, i) => m.color.copy(st.base[i]).lerp(this.dark, Math.min(.6, dmg * .7)));
		}
		this.logs.forEach((l, i) => {
			const vis = this.shown.has(l.tag);
			const sec = l.sec >= 0 ? this.sections[l.sec] : null;
			const dmg = sec ? 1 - sec.hp / sec.max : 0;
			const down = sec && sec === this.broken;
			const push = down ? 1.35 + l.lean * 4 : dmg * (.25 + Math.abs(l.lean) * 5);
			const sc = vis && !(walls && l.sec >= 0) ? l.sec >= 0 ? thick : 1 : 1e-4;
			this.e.set(l.lean + push, 0, l.lean * .5 + (down ? l.lean * 6 : dmg * l.lean * 3));
			this.q.setFromEuler(this.e);
			this.v.set(l.x, -.12, l.z + (down ? .2 : 0));
			this.s.set(sc, l.h * sc * (down ? .85 : 1), sc);
			this.m.compose(this.v, this.q, this.s);
			this.mesh.setMatrixAt(i, this.m);
			this.mesh.setColorAt(i, this.c.set(stone && l.sec >= 0 ? STONE[l.shade] : WOOD$1[l.shade]).lerp(this.dark, Math.min(.75, dmg * .8)));
		});
		this.mesh.instanceMatrix.needsUpdate = true;
		this.mesh.instanceColor.needsUpdate = true;
		this.bands.visible = this.level === 2;
		this.spikePts.forEach((p, i) => {
			const on = this.spikeLevel > 0 && this.shown.has(p.tag);
			this.e.set(-p.tilt, 0, 0);
			this.q.setFromEuler(this.e);
			this.v.set(p.x, 0, -12.35);
			const k = on ? 1 : 1e-4;
			this.s.set(k * (this.spikeLevel > 1 ? 1.1 : 1.3), p.h * k, k * (this.spikeLevel > 1 ? 1.1 : 1.3));
			this.m.compose(this.v, this.q, this.s);
			this.spikes.setMatrixAt(i, this.m);
			this.spikes.setColorAt(i, this.c.set(this.spikeLevel > 1 ? 0xb9c2cc : 0xd8a86a));
		});
		this.spikes.instanceMatrix.needsUpdate = true;
		if (this.spikes.instanceColor) this.spikes.instanceColor.needsUpdate = true;
		for (const b of this.bands.children) b.visible = this.shown.has(b.userData.tag);
		for (const s of this.sections) this.drawBar(s);
	}
	drawBar(s) {
		const show = this.shown.has(s.tag) && s.hp < s.max * .98 && s !== this.broken;
		s.bg.visible = s.fill.visible = show;
		if (!show) return;
		const cx = (s.x0 + s.x1) / 2, w = (s.x1 - s.x0) * .7, k = Math.max(0, s.hp / s.max);
		const y = this.level >= 3 && this.stoneGroup ? 2.1 : 1.65;
		s.bg.position.set(cx, y, -12);
		s.bg.scale.set(w + .12, .26, 1);
		s.fill.position.set(cx - w / 2, y, -12);
		s.fill.scale.set(Math.max(.001, w * k), .16, 1);
		s.fill.material.color.setHex(k > .6 ? 6017387 : k > .3 ? 0xffc23a : 0xff4a3a);
	}
};
var groundCache = /* @__PURE__ */ new Map();
/** A tiling 512 px texture: soft patches, then grass blades, cracks, pebbles or grit on top. */
function groundTex(kind) {
	let t = groundCache.get(kind);
	if (t) return t;
	const r = seeded(kind.length * 977 + kind.charCodeAt(0));
	const k = {
		grass: {
			base: "#5a9b3e",
			patches: [
				"#4c8a33",
				"#69ad48",
				"#77b752",
				"#538f38",
				"#7a9a45"
			],
			grit: [
				"#3f7a2b",
				"#86c45d",
				"#9ccf6a",
				"#4a8a30"
			]
		},
		dirt: {
			base: "#a3825a",
			patches: [
				"#8b6a46",
				"#b5916a",
				"#97754e",
				"#7d6143",
				"#ad8c62"
			],
			grit: [
				"#6f5539",
				"#c4a57c",
				"#8f8a80",
				"#5e4630"
			]
		},
		sand: {
			base: "#e0c28c",
			patches: [
				"#d2b07a",
				"#ead1a1",
				"#c9a56d",
				"#e6c996"
			],
			grit: [
				"#b8955f",
				"#f2dcb2",
				"#a89a86",
				"#9c7d52"
			]
		},
		gravel: {
			base: "#a39a8a",
			patches: [
				"#948b7c",
				"#b3aa9a",
				"#8a8274",
				"#aaa292"
			],
			grit: [
				"#cfc8bb",
				"#6f685d",
				"#bab3a6",
				"#57514a"
			]
		},
		red: {
			base: "#cc9b6a",
			patches: [
				"#b9845a",
				"#d9ab7c",
				"#a8744d",
				"#c4915f"
			],
			grit: [
				"#8f5f3c",
				"#e6c09a",
				"#9a8f84",
				"#7a4f32"
			]
		}
	}[kind];
	t = canvasTex(512, 512, (c) => {
		c.fillStyle = k.base;
		c.fillRect(0, 0, 512, 512);
		for (let i = 0; i < 150; i++) {
			const x = r() * 512, y = r() * 512, rad = 18 + r() * 70, col = k.patches[Math.floor(r() * k.patches.length)];
			for (const dx of [
				-512,
				0,
				512
			]) for (const dy of [
				-512,
				0,
				512
			]) {
				const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
				g.addColorStop(0, col + "aa");
				g.addColorStop(1, col + "00");
				c.fillStyle = g;
				c.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
			}
		}
		if (kind === "grass") {
			c.lineCap = "round";
			for (let i = 0; i < 11e3; i++) {
				const x = r() * 512, y = r() * 512, len = 3 + r() * 6, a = -Math.PI / 2 + (r() - .5) * .9;
				c.strokeStyle = k.grit[Math.floor(r() * k.grit.length)];
				c.globalAlpha = .35 + r() * .45;
				c.lineWidth = .8 + r() * 1.1;
				c.beginPath();
				c.moveTo(x, y);
				c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
				c.stroke();
			}
			for (let i = 0; i < 50; i++) {
				c.globalAlpha = .9;
				c.fillStyle = r() < .5 ? "#f4f0d8" : "#f2d34a";
				c.beginPath();
				c.arc(r() * 512, r() * 512, 1.6, 0, Math.PI * 2);
				c.fill();
			}
		} else {
			for (let i = 0; i < 7e3; i++) {
				c.globalAlpha = .25 + r() * .35;
				c.fillStyle = k.grit[Math.floor(r() * k.grit.length)];
				c.fillRect(r() * 512, r() * 512, 1 + r() * 1.5, 1 + r() * 1.5);
			}
			if (kind === "dirt" || kind === "red" || kind === "sand") {
				c.strokeStyle = kind === "sand" ? "#b8955f" : "#5e452e";
				for (let i = 0; i < (kind === "sand" ? 10 : 34); i++) {
					let x = r() * 512, y = r() * 512, a = r() * Math.PI * 2;
					c.globalAlpha = .3 + r() * .3;
					c.lineWidth = .8 + r() * 1.4;
					c.beginPath();
					c.moveTo(x, y);
					for (let j = 0; j < 6; j++) {
						a += (r() - .5) * 1.3;
						x += Math.cos(a) * (6 + r() * 12);
						y += Math.sin(a) * (6 + r() * 12);
						c.lineTo(x, y);
					}
					c.stroke();
				}
			}
			const n = kind === "gravel" ? 2600 : kind === "dirt" ? 700 : 380;
			for (let i = 0; i < n; i++) {
				const x = r() * 512, y = r() * 512, rad = kind === "gravel" ? 1.5 + r() * 3.5 : 1 + r() * 3;
				c.globalAlpha = .5;
				c.fillStyle = "#00000055";
				c.beginPath();
				c.ellipse(x + 1, y + 1.2, rad, rad * .75, 0, 0, Math.PI * 2);
				c.fill();
				c.globalAlpha = .9;
				c.fillStyle = k.grit[Math.floor(r() * k.grit.length)];
				c.beginPath();
				c.ellipse(x, y, rad, rad * .75, r() * 3, 0, Math.PI * 2);
				c.fill();
			}
		}
		c.globalAlpha = 1;
	});
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.anisotropy = 8;
	groundCache.set(kind, t);
	return t;
}
/** A flat textured patch of ground, the pattern about 7 m across. */
function groundPlane(scene, kind, w, d, x, z, y, tint = 0xffffff, tile = 7) {
	const tex = groundTex(kind).clone();
	tex.needsUpdate = true;
	tex.repeat.set(w / tile, d / tile);
	tex.offset.set((x - w / 2) / tile, (z - d / 2) / tile);
	const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({
		map: tex,
		color: tint,
		roughness: .97
	}));
	m.rotation.x = -Math.PI / 2;
	m.position.set(x, y, z);
	m.receiveShadow = true;
	scene.add(m);
	return m;
}
/** Ground, fences, forest, rocks, pond: everything that does not move. */
var World = class {
	fence;
	/** the pond's surface (its material is swapped for moving water by the game) */
	pond;
	yards = [];
	/** how many yards are open */
	open = 1;
	/** the wooden south gate (posts and beam), replaced by the stone gatehouse */
	oldGate = [];
	gateSign;
	gatehouse = null;
	setGatehouse(g) {
		this.gatehouse = g;
		for (const o of this.oldGate) o.visible = false;
		this.gateSign.position.y = 3.95;
		this.gateSign.rotation.x = -.2;
	}
	/** trees and rocks standing where each later yard goes; cleared when it opens */
	lockedTrees = [
		[],
		[],
		[],
		[]
	];
	lockedRocks = [
		null,
		null,
		null,
		null
	];
	bubbles = [];
	scene;
	get expanded() {
		return this.open > 1;
	}
	constructor(scene) {
		this.scene = scene;
		groundPlane(scene, "grass", 300, 260, 20, 0, 0, 0xffffff, 9);
		groundPlane(scene, "dirt", 66, 22.5, 24, -23, .008);
		const ground = [
			"sand",
			"sand",
			"gravel",
			"red"
		];
		YARDS.forEach(([a, b], k) => {
			const y = groundPlane(scene, ground[k], b - a, 18, (a + b) / 2, -3, .012);
			y.visible = k === 0;
			this.yards.push(y);
		});
		const pond = new THREE.Mesh(new THREE.CircleGeometry(8, 40), mat(3107478, .15, .1));
		pond.rotation.x = -Math.PI / 2;
		pond.scale.set(1, 1.35, 1);
		pond.position.set(-19.5, .02, -3);
		scene.add(pond);
		this.pond = pond;
		const shore = new THREE.Mesh(new THREE.RingGeometry(8, 8.9, 40), mat(0xe3c58f, .95));
		shore.rotation.x = -Math.PI / 2;
		shore.scale.set(1, 1.35, 1);
		shore.position.set(-19.5, .015, -3);
		shore.receiveShadow = true;
		scene.add(shore);
		this.fence = new Fence(scene);
		const r = seeded(42);
		const free = [];
		const locked = [
			[],
			[],
			[],
			[]
		];
		for (let i = 0; i < 2200 && free.length < 330; i++) {
			const x = -48 + r() * 135, z = -30 + r() * 62;
			if (x > -13.5 && x < 13.5 && z > 5.5 && z < 26) continue;
			if (x > 9 && x < 24.5 && z > 5.5 && z < 15) continue;
			const inFort = x > -10.5 && x < 58.5 && z > -36 && z < 7.5;
			if (((x + 19.5) / 9.5) ** 2 + ((z + 3) / 12.5) ** 2 < 1) continue;
			const k = YARDS.findIndex(([a, b]) => x > a + .6 && x < b - .6);
			if (k > 0 && z > -11.4 && z < 5.4) {
				if (locked[k].length < 26 && r() < .6) locked[k].push({
					x,
					z,
					s: .75 + r() * .4
				});
				continue;
			}
			if (inFort) continue;
			free.push({
				x,
				z,
				s: .8 + r() * .6
			});
		}
		this.addTrees(scene, free);
		this.addTufts(scene);
		for (let k = 1; k < 4; k++) this.lockedTrees[k] = this.addTrees(scene, locked[k]);
		const rockGeo = new THREE.DodecahedronGeometry(.9, 0);
		const rockMat = new THREE.MeshStandardMaterial({
			color: 0xa3abb5,
			roughness: .85,
			flatShading: true
		});
		const band = [];
		const field = [
			[],
			[],
			[],
			[]
		];
		const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
		for (let x = -12; x <= 61; x += 1.5) for (let z = -44; z <= -34.5; z += 1.5) {
			e.set(r() * 3, r() * 3, r() * 3);
			const s = .8 + r() * .6;
			band.push(m.clone().compose(new THREE.Vector3(x + r() * .6, .3, z + r() * .6), q.setFromEuler(e).clone(), new THREE.Vector3(s, s * .9, s)));
		}
		for (let k = 1; k < 4; k++) for (let x = YARDS[k][0] + 1; x <= YARDS[k][1] - 1; x += 1.45) for (let z = -33.5; z <= -12.8; z += 1.45) {
			e.set(r() * 3, r() * 3, r() * 3);
			const s = .72 + r() * .25;
			field[k].push(m.clone().compose(new THREE.Vector3(x + r() * .3, .35, z + r() * .3), q.setFromEuler(e).clone(), new THREE.Vector3(s, s, s)));
		}
		const inst = (list) => {
			const im = new THREE.InstancedMesh(rockGeo, rockMat, list.length);
			list.forEach((mm, i) => im.setMatrixAt(i, mm));
			im.castShadow = true;
			im.receiveShadow = true;
			scene.add(im);
			return im;
		};
		inst(band);
		for (let k = 1; k < 4; k++) this.lockedRocks[k] = inst(field[k]);
		this.buildQuarry(scene);
		for (const [x, z, ry] of [
			[
				-10.4,
				4.6,
				.2
			],
			[
				-10.6,
				3.3,
				-.3
			],
			[
				-10.2,
				3.9,
				.6
			],
			[
				59.6,
				5.2,
				.1
			],
			[
				-12,
				9.5,
				.4
			],
			[
				30,
				7.6,
				.7
			]
		]) {
			const c = buildCrate();
			c.position.set(x, 0, z);
			c.rotation.y = ry;
			c.scale.setScalar(.8);
			scene.add(c);
		}
	}
	mound;
	moundBase = [];
	signTex;
	signShown = "";
	/** Gravel pit outside the south gate, a big rock mound the miners dig into, and a reserve board. */
	buildQuarry(scene) {
		const r = seeded(77);
		groundPlane(scene, "gravel", 21, 17, 0, 14.6, .011);
		groundPlane(scene, "dirt", 3.4, 3, 0, 7.4, .014);
		groundPlane(scene, "gravel", 15, 7.5, 0, 17.6, .016, 0xc9c1b4);
		const wood = mat(8015660, .85);
		for (const x of [-1.9, 1.9]) this.oldGate.push(part(rbox(.32, 2.9, .32, .05), wood, x, 1.45, 6, scene));
		this.oldGate.push(part(rbox(4.3, .3, .3, .05), wood, 0, 2.8, 6, scene));
		const gateTex = canvasTex(256, 64, (c) => {
			c.fillStyle = "#5a3a1e";
			c.fillRect(0, 0, 256, 64);
			c.fillStyle = "#ffd34a";
			c.font = "900 40px system-ui, sans-serif";
			c.textAlign = "center";
			c.textBaseline = "middle";
			c.fillText("QUARRY", 128, 34);
		});
		const gs = new THREE.Mesh(new THREE.PlaneGeometry(2.4, .6), new THREE.MeshBasicMaterial({ map: gateTex }));
		gs.position.set(0, 2.8, 6.17);
		gs.rotation.x = -.35;
		scene.add(gs);
		this.gateSign = gs;
		const geo = new THREE.DodecahedronGeometry(.9, 0);
		const rockMat = new THREE.MeshStandardMaterial({
			color: 0xa39a8c,
			roughness: .9,
			flatShading: true
		});
		const e = new THREE.Euler();
		for (let i = 0; i < 90; i++) {
			const a = r() * Math.PI * 2, d = Math.sqrt(r());
			const x = MOUND.x + Math.cos(a) * d * MOUND.rx, z = MOUND.z + Math.sin(a) * d * MOUND.rz;
			e.set(r() * 3, r() * 3, r() * 3);
			this.moundBase.push({
				p: new THREE.Vector3(x, .3 + (1 - d) * 2.4, z),
				q: new THREE.Quaternion().setFromEuler(e),
				s: .9 + (1 - d) * 1.5 + r() * .4
			});
		}
		this.mound = new THREE.InstancedMesh(geo, rockMat, this.moundBase.length);
		this.mound.castShadow = this.mound.receiveShadow = true;
		scene.add(this.mound);
		this.setMound(1);
		const cliff = [];
		const m = new THREE.Matrix4(), q = new THREE.Quaternion();
		const put = (x, z, s) => {
			e.set(r() * 3, r() * 3, r() * 3);
			cliff.push(m.clone().compose(new THREE.Vector3(x, s * .35, z), q.setFromEuler(e).clone(), new THREE.Vector3(s, s * 1.1, s)));
		};
		for (let x = -11; x <= 11; x += 1.6) put(x + r() * .5, 22.8 + r(), 1.6 + r() * 1.2);
		for (let z = 7.5; z <= 22; z += 1.5) {
			put(-11 - r() * .6, z, 1.1 + r() * .8);
			if (z > 16.5) put(11 + r() * .6, z, 1.1 + r() * .8);
		}
		const im = new THREE.InstancedMesh(geo, rockMat, cliff.length);
		cliff.forEach((mm, i) => im.setMatrixAt(i, mm));
		im.castShadow = im.receiveShadow = true;
		scene.add(im);
		this.signTex = canvasTex(256, 128, () => void 0);
		part(rbox(.14, 2.2, .14, .03), wood, -9.4, 1.1, 9.2, scene);
		part(rbox(.14, 2.2, .14, .03), wood, -7.4, 1.1, 9.2, scene);
		const board = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.15), new THREE.MeshBasicMaterial({ map: this.signTex }));
		board.position.set(-8.4, 1.75, 9.3);
		board.rotation.x = -.3;
		scene.add(board);
		this.setReserve(1e4, false);
		this.buildLumber(scene);
	}
	/** trees of the lumber camp: felled by the woodcutters, then they grow back */
	grove = [];
	lumber = new THREE.Group();
	saw;
	logPile;
	buildLumber(scene) {
		const r = seeded(31);
		groundPlane(scene, "dirt", 15, 7.6, 16.8, 9.6, .012, 0xb59a7a);
		const g = pineGeometries();
		const trunkM = mat(8081970, .9);
		const leafM = new THREE.MeshStandardMaterial({
			color: 4160054,
			roughness: .75,
			flatShading: true
		});
		const stumpGeo = new THREE.CylinderGeometry(.24, .3, .32, 10);
		const stumpM = mat(0xc89a62, .8);
		for (const x0 of [
			18.4,
			20.2,
			22
		]) for (let i = 0; i < 4; i++) {
			const x = x0 + (r() - .5) * .4;
			const zz = 7.4 + i * 1.65 + (x0 === 20.2 ? .8 : 0) + (r() - .5) * .3;
			const stump = new THREE.Mesh(stumpGeo, stumpM);
			stump.position.set(x, .16, zz);
			stump.castShadow = stump.receiveShadow = true;
			scene.add(stump);
			const tree = new THREE.Group();
			const s = .85 + r() * .3;
			tree.scale.setScalar(s);
			tree.position.set(x, 0, zz);
			const tr = new THREE.Mesh(g.trunk, trunkM), lv = new THREE.Mesh(g.leaves, leafM);
			tr.castShadow = lv.castShadow = true;
			tree.add(tr, lv);
			scene.add(tree);
			this.grove.push({
				g: tree,
				x,
				z: zz,
				hp: 5,
				up: true,
				fall: 0,
				regrow: 0,
				shake: 0,
				claimed: false
			});
		}
		const L = this.lumber;
		L.position.set(11.6, 0, 7.6);
		const wood = mat(8015660, .85), dark = mat(4862496, .9), steel = mat(0xc9ced4, .25, .9);
		part(rbox(2.6, .7, 1.1, .06), wood, 0, .35, 0, L);
		for (const [x, z] of [
			[-1.2, -.5],
			[1.2, -.5],
			[-1.2, .5],
			[1.2, .5]
		]) part(rbox(.14, 2.3, .14, .03), dark, x, 1.15, z, L);
		const roof = part(rbox(3.1, .12, 1.7, .03), mat(9058858, .7), 0, 2.35, 0, L);
		roof.rotation.x = .12;
		this.saw = part(new THREE.CylinderGeometry(.42, .42, .03, 24), steel, 0, .82, 0, L);
		this.saw.rotation.z = Math.PI / 2;
		const log = part(new THREE.CylinderGeometry(.17, .17, 1.6, 10), trunkM, .55, .88, 0, L);
		log.rotation.z = Math.PI / 2;
		this.logPile = new THREE.Group();
		this.logPile.position.set(-2.1, 0, .1);
		L.add(this.logPile);
		for (let i = 0; i < 6; i++) {
			const sp = part(new THREE.CylinderGeometry(.025, .025, 1.7, 6), mat(0xa77a4a, .8), 1.55 + i * .12, .85, -.45, L);
			sp.rotation.z = -.25;
			const tip = part(new THREE.ConeGeometry(.05, .18, 6), steel, 1.55 + i * .12 - .21, 1.72, -.45, L);
			tip.rotation.z = -.25;
		}
		const signTex = canvasTex(256, 64, (c) => {
			c.fillStyle = "#5a3a1e";
			c.fillRect(0, 0, 256, 64);
			c.fillStyle = "#ffd34a";
			c.font = "900 32px system-ui, sans-serif";
			c.textAlign = "center";
			c.textBaseline = "middle";
			c.fillText("SAWMILL", 128, 34);
		});
		const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, .45), new THREE.MeshBasicMaterial({ map: signTex }));
		sign.position.set(0, 2.05, .87);
		L.add(sign);
		L.traverse((o) => o.castShadow = true);
		L.visible = false;
		scene.add(L);
	}
	/** Logs waiting at the sawmill, drawn as a small stack. */
	setLogs(n) {
		const want = Math.min(9, n);
		while (this.logPile.children.length > want) this.logPile.children.pop();
		while (this.logPile.children.length < want) {
			const i = this.logPile.children.length;
			const row = i < 4 ? 0 : i < 7 ? 1 : 2, k = i < 4 ? i : i < 7 ? i - 4 : i - 7;
			const m = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, 1.2, 10), mat(8081970, .9));
			m.rotation.x = Math.PI / 2;
			m.position.set((k - (row === 0 ? 1.5 : row === 1 ? 1 : .5)) * .33, .16 + row * .28, 0);
			m.castShadow = true;
			this.logPile.add(m);
		}
	}
	/** k: 1 full, 0 dug out. */
	setMound(k) {
		const m = new THREE.Matrix4(), v = new THREE.Vector3(), sc = new THREE.Vector3();
		const f = .25 + .75 * k;
		this.moundBase.forEach((b, i) => {
			v.set(b.p.x, b.p.y * f, b.p.z);
			const s = b.s * (.45 + .55 * k);
			m.compose(v, b.q, sc.set(s, s * .8, s));
			this.mound.setMatrixAt(i, m);
		});
		this.mound.instanceMatrix.needsUpdate = true;
	}
	setReserve(n, owned) {
		const txt = owned ? Math.max(0, Math.floor(n)).toLocaleString("en-US") : "FOR SALE";
		if (txt === this.signShown) return;
		this.signShown = txt;
		const c = this.signTex.image.getContext("2d");
		c.fillStyle = "#4a3019";
		c.fillRect(0, 0, 256, 128);
		c.strokeStyle = "#2c1c0e";
		c.lineWidth = 8;
		c.strokeRect(4, 4, 248, 120);
		c.textAlign = "center";
		c.fillStyle = "#e8d6b0";
		c.font = "800 24px system-ui, sans-serif";
		c.fillText("STONE RESERVE", 128, 40);
		c.fillStyle = n > 0 || !owned ? "#ffd34a" : "#ff5a4a";
		c.font = "900 44px system-ui, sans-serif";
		c.fillText(txt, 128, 98);
		this.signTex.needsUpdate = true;
	}
	/** Clumps of long grass scattered over the meadow. */
	addTufts(scene) {
		const r = seeded(9);
		const blade = (a) => new THREE.ConeGeometry(.05, .5, 3).translate(0, .25, 0).rotateZ(Math.sin(a) * .35).rotateX(Math.cos(a) * .35);
		const geo = mergeGeometries([
			0,
			1.3,
			2.6,
			3.9,
			5.2
		].map(blade));
		const pts = [];
		for (let i = 0; i < 6e3 && pts.length < 1800; i++) {
			const x = -45 + r() * 130, z = -46 + r() * 90;
			if (x > -10 && x < 58 && z > -36 && z < 7) continue;
			if (x > -12.5 && x < 12.5 && z > 5 && z < 25) continue;
			if (x > 9 && x < 24 && z > 5.5 && z < 14) continue;
			if (((x + 19.5) / 9) ** 2 + ((z + 3) / 12) ** 2 < 1) continue;
			pts.push([
				x,
				z,
				.6 + r() * .9
			]);
		}
		const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({
			color: 0xffffff,
			roughness: .9
		}), pts.length);
		const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
		pts.forEach(([x, z, sc], i) => {
			q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), x * 3 + z);
			m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(sc, sc * (.8 + i * 7 % 5 / 10), sc));
			im.setMatrixAt(i, m);
			im.setColorAt(i, c.setHSL(.24 + i * 13 % 10 / 120, .5, .3 + i * 29 % 10 / 60));
		});
		im.receiveShadow = true;
		scene.add(im);
	}
	addTrees(scene, pts) {
		const g = pineGeometries();
		const trunk = new THREE.InstancedMesh(g.trunk, mat(8081970, .9), pts.length);
		const leaves = new THREE.InstancedMesh(g.leaves, new THREE.MeshStandardMaterial({
			color: 0xffffff,
			roughness: .75,
			flatShading: true
		}), pts.length);
		const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
		pts.forEach((p, i) => {
			q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.x * 1.7 + p.z);
			m.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
			trunk.setMatrixAt(i, m);
			leaves.setMatrixAt(i, m);
			leaves.setColorAt(i, c.setHSL(.31 + i * 37 % 10 / 200, .55, .38 + i * 13 % 10 / 100));
		});
		for (const im of [trunk, leaves]) {
			im.castShadow = true;
			im.receiveShadow = true;
			scene.add(im);
		}
		return [trunk, leaves];
	}
	/** Open yard k: its fences go up, the wall it shares with the last yard comes down, trees and rocks are cleared. */
	openYard(k) {
		this.open = Math.max(this.open, k + 1);
		this.yards[k].visible = true;
		for (const t of [
			`front${k}`,
			`south${k}`,
			`wall${k}`,
			`field${k}`
		]) this.fence.shown.add(t);
		this.fence.shown.delete(`wall${k - 1}`);
		this.fence.shown.delete(`field${k - 1}`);
		this.fence.refresh();
		for (const im of this.lockedTrees[k]) im.visible = false;
		if (this.lockedRocks[k]) this.lockedRocks[k].visible = false;
	}
	/** Bubbling tar spread in front of yard k's fence. */
	addTar(k) {
		const [a, b] = YARDS[k];
		const g = new THREE.Group();
		const tar = mat(1512207, .12, .35);
		const pool = new THREE.Mesh(new THREE.PlaneGeometry(b - a - .6, 3.4), tar);
		pool.rotation.x = -Math.PI / 2;
		pool.position.set((a + b) / 2, .025, -14.1);
		pool.receiveShadow = true;
		g.add(pool);
		const rim = new THREE.Mesh(new THREE.PlaneGeometry(b - a - .2, 3.8), mat(4864812, .9));
		rim.rotation.x = -Math.PI / 2;
		rim.position.set((a + b) / 2, .02, -14.1);
		g.add(rim);
		const r = seeded(100 + k);
		for (let i = 0; i < 14; i++) {
			const blob = new THREE.Mesh(new THREE.SphereGeometry(.3 + r() * .3, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), tar);
			blob.scale.y = .25;
			blob.position.set(a + .6 + r() * (b - a - 1.2), .02, -15.6 + r() * 3);
			g.add(blob);
		}
		for (let i = 0; i < 10; i++) {
			const m = new THREE.Mesh(new THREE.SphereGeometry(.16, 10, 8), mat(2366742, .08, .4));
			g.add(m);
			this.bubbles.push({
				m,
				t: r() * 2,
				x0: a + .5,
				x1: b - .5
			});
		}
		this.scene.add(g);
	}
	update(dt) {
		for (const b of this.bubbles) {
			b.t += dt * .7;
			if (b.t >= 1) {
				b.t = 0;
				b.m.position.set(b.x0 + Math.random() * (b.x1 - b.x0), .02, -15.6 + Math.random() * 3);
			}
			const k = Math.sin(b.t * Math.PI);
			b.m.scale.set(k + .01, k * .8 + .01, k + .01);
		}
	}
};
/** A round stone tower from the fort kit, scaled by k, standing at (x, z). */
function towerAt(src, k, x, z, ky = k) {
	const g = src.clone(true);
	g.quaternion.identity();
	g.scale.set(k, ky, k);
	g.position.set(x, 0, z);
	g.traverse((o) => {
		if (o.isMesh) o.castShadow = o.receiveShadow = true;
	});
	return g;
}
/** The stone gatehouse at the south gate: the castle gate between two squat round towers. */
function buildGatehouse(world, scene) {
	if (world.gatehouse || !props.gate) return;
	const g = new THREE.Group();
	const gate = props.gate.clone(true);
	gate.scale.setScalar(1.2);
	gate.traverse((o) => {
		if (o.name === "left") o.rotation.y = -1.35;
		if (o.name === "right") o.rotation.y = 1.35;
	});
	g.add(gate);
	const tower = props.fort?.get("tower_round");
	if (tower) for (const s of [-1, 1]) g.add(towerAt(tower, .18, s * 2.65, 0, .33));
	const wall = props.fort?.get("wall_thin_straight_01");
	if (wall) {
		const size = new THREE.Box3().setFromObject(wall).getSize(new THREE.Vector3());
		const w = wall.clone(true);
		w.position.set(-1.3, 3.35, .3);
		w.quaternion.identity();
		w.rotation.y = Math.PI / 2;
		w.scale.set(.6 / size.x, .95 / size.y, 2.6 / size.z);
		w.traverse((o) => {
			if (o.isMesh) o.castShadow = o.receiveShadow = true;
		});
		g.add(w);
	}
	g.position.set(0, 0, 6);
	scene.add(g);
	world.setGatehouse(g);
	return g;
}
// src/game/story.ts
var CHAPTERS = [
	{
		tag: "Chapter 1",
		title: "The Brickworks",
		text: "The town fell three nights ago. A handful of us made it up the hill to the old brickworks, with its press and its quarry. The dead follow noise, and the noise is coming this way. Get the catapults working. Hold the fence."
	},
	{
		tag: "Chapter 2",
		title: "Smoke in the Valley",
		text: "We broke through into the old timber yard. From up here there is smoke over the valley: cooking fires. Someone else is still alive out there. A scout post would let us see them, and see what is coming for us."
	},
	{
		tag: "Chapter 3",
		title: "Stone",
		text: "The people we brought in say the dead are gathering by the thousand in the low fields. Wood will not hold what is coming. There is stone in the quarry and masons among us now. We build a castle."
	},
	{
		tag: "Chapter 4",
		title: "The Outpost",
		text: "The radio at the old outpost works. A convoy will come for us, but it is days away. Everything that walks in this valley is heading for our walls. Make every wall and every shot count."
	},
	{
		tag: "Epilogue",
		title: "Engines on the Road",
		text: "The giant horde broke on the walls. On the fifth morning we heard engines on the valley road. Everyone we brought in walked out through the gate. We held."
	}
];
/** names for the survivors you bring in */
var NAMES = [
	"Mara",
	"Tomas",
	"Old Ruth",
	"Eli",
	"Nadia",
	"Bram",
	"Sofia",
	"Jonah",
	"Ines",
	"Callum",
	"Dee",
	"Pavel",
	"Hana",
	"Owen",
	"Lucia",
	"Femi"
];
// src/game/characters.ts
var PLAYER = {
	vest: 0xff7417,
	hat: 0xffcb2e,
	shirt: 5073546,
	pants: 3097714,
	skin: 0xe6b089,
	hair: 3877406,
	glove: 9071162
};
var MINER = {
	vest: 3108822,
	hat: 0xf2c230,
	shirt: 6053734,
	pants: 3420203,
	skin: 0xc98d62,
	hair: 2760214,
	glove: 7035460
};
var ARCHER = {
	vest: 4156206,
	hat: 7031338,
	shirt: 8018486,
	pants: 4864554,
	skin: 0xe0a982,
	hair: 5913118,
	glove: 5914148
};
var WOODCUTTER = {
	vest: 0xb8322a,
	hat: 3824170,
	shirt: 9054754,
	pants: 3816006,
	skin: 0xd9a27a,
	hair: 6961694,
	glove: 5914148
};
var HELPER = {
	vest: 3126106,
	hat: 0xf3f3f3,
	shirt: 7032634,
	pants: 3817290,
	skin: 0x9a6a48,
	hair: 1906194,
	glove: 5917242
};
/** A group on a bone that cancels the bone's rest rotation and scale, so things attach in plain metres. */
function attachTo(bone) {
	const g = new THREE.Group();
	const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
	bone.matrixWorld.decompose(p, q, s);
	g.quaternion.copy(q).invert();
	g.scale.set(1 / s.x, 1 / s.y, 1 / s.z);
	bone.add(g);
	return g;
}
/** The worker model, dressed in a job's colours. */
function buildModelWorker(look) {
	const k = kit.worker;
	const root = new THREE.Group();
	const body = new THREE.Group();
	root.add(body);
	const model = SkeletonUtils.clone(k.gltf.scene);
	model.scale.setScalar(k.fit);
	const box = new THREE.Box3().setFromObject(k.gltf.scene, true);
	model.position.y = -box.min.y * k.fit;
	body.add(model);
	const paint = {
		Shirt: look.vest,
		UnderShirt: look.shirt,
		Pants: look.pants,
		Skin: look.skin,
		Hair: look.hair,
		Boots: 3811868
	};
	model.traverse((o) => {
		const m = o;
		if (!m.isMesh) return;
		m.castShadow = true;
		const src = m.material;
		const c = paint[src.name];
		if (c !== void 0) {
			m.material = src.clone();
			m.material.color.set(c);
		}
		m.frustumCulled = false;
	});
	body.updateMatrixWorld(true);
	const bone = (...names) => {
		let hit;
		for (const n of names) model.traverse((o) => {
			if (!hit && o.isBone && o.name.replace(/[.\s]/g, "").endsWith(n.replace(/[.\s]/g, ""))) hit = o;
		});
		return hit ?? model;
	};
	const head = attachTo(bone("Head"));
	const hand = attachTo(bone("RightHand", "Fist.R"));
	const hp = new THREE.Vector3();
	bone("Head").getWorldPosition(hp);
	hp.sub(body.getWorldPosition(new THREE.Vector3()));
	const top = (box.max.y - box.min.y) * k.fit - hp.y;
	const mix = new THREE.AnimationMixer(model);
	const acts = {};
	for (const [key, name] of [
		["idle", "Idle"],
		["walk", "Walk"],
		["run", "Run"],
		["work", "Work"],
		["chop", "Chop"],
		["cidle", "CarryIdle"],
		["cwalk", "CarryWalk"]
	]) {
		const c = clipNamed(k.gltf, name);
		if (c) acts[key] = mix.clipAction(c);
	}
	acts.idle?.play();
	const carry = new THREE.Group();
	carry.position.set(0, 1, .42);
	body.add(carry);
	const dummy = () => new THREE.Group();
	return {
		root,
		body,
		head,
		carry,
		legL: dummy(),
		legR: dummy(),
		kneeL: dummy(),
		kneeR: dummy(),
		armL: dummy(),
		armR: dummy(),
		elbowL: dummy(),
		elbowR: hand,
		mix,
		acts,
		cur: "idle",
		work: 0,
		handY: 0,
		headTop: top,
		bone
	};
}
var capCache = /* @__PURE__ */ new Map();
function cap(r, len, rad = 12, caps = 4) {
	const k = `${r},${len},${rad},${caps}`;
	let g = capCache.get(k);
	if (!g) capCache.set(k, g = new THREE.CapsuleGeometry(r, len, caps, rad));
	return g;
}
var sph = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
/** A builder with real proportions: hips, knees, shoulders and elbows that bend. Faces +Z. */
function buildWorker(look = PLAYER) {
	if (kit.worker) return buildModelWorker(look);
	const root = new THREE.Group();
	const body = new THREE.Group();
	root.add(body);
	const skin = mat(look.skin, .7), pants = mat(look.pants, .85), shirt = mat(look.shirt, .85);
	const vest = mat(look.vest, .55), hat = mat(look.hat, .3), hair = mat(look.hair, .9);
	const boot = mat(4862754, .8), sole = mat(1907224, .9), glove = mat(look.glove, .85);
	const strip = mat(0xf2f6d0, .25, .2, 9079408, .6);
	const white = mat(0xf7f4ee, .4), dark = mat(1709588, .4);
	const leg = (x) => {
		const hip = new THREE.Group();
		hip.position.set(x, .83, 0);
		body.add(hip);
		part(cap(.094, .24), pants, 0, -.17, 0, hip);
		const knee = new THREE.Group();
		knee.position.y = -.37;
		hip.add(knee);
		part(cap(.078, .22), pants, 0, -.15, 0, knee);
		part(rbox(.15, .13, .28, .05), boot, 0, -.37, .05, knee);
		part(rbox(.16, .04, .3, .015), sole, 0, -.435, .05, knee);
		return {
			hip,
			knee
		};
	};
	const L = leg(.11), R = leg(-.11);
	part(rbox(.34, .2, .22, .08), pants, 0, .98, 0, body);
	part(rbox(.35, .05, .23, .02), mat(3811868, .6), 0, 1.07, 0, body);
	part(cap(.16, .26), shirt, 0, 1.3, 0, body).scale.set(1.3, 1, .85);
	part(cap(.168, .2), vest, 0, 1.27, 0, body).scale.set(1.32, 1, .9);
	for (const y of [1.19, 1.33]) part(new THREE.CylinderGeometry(.171, .171, .035, 24, 1, true), strip, 0, y, 0, body).scale.set(1.33, 1, .91);
	part(rbox(.09, .08, .03, .01), mat(look.vest, .7), .09, 1.25, .155, body);
	for (const x of [.23, -.23]) part(sph(.085), shirt, x, 1.44, 0, body);
	part(new THREE.CylinderGeometry(.055, .06, .12, 12), skin, 0, 1.55, 0, body);
	const head = new THREE.Group();
	head.position.set(0, 1.58, .01);
	body.add(head);
	part(sph(.118, 20, 16), skin, 0, .12, 0, head).scale.set(.92, 1.08, 1);
	part(rbox(.15, .08, .12, .04), skin, 0, .04, .025, head);
	const nose = part(cap(.022, .03, 8), skin, 0, .115, .112, head);
	nose.rotation.x = Math.PI / 2.4;
	for (const s of [1, -1]) {
		part(sph(.032, 10, 8), skin, s * .11, .12, 0, head).scale.set(.5, 1, .8);
		part(sph(.02, 10, 8), white, s * .042, .145, .098, head);
		part(sph(.012, 8, 6), dark, s * .042, .145, .114, head);
		part(rbox(.05, .013, .016, .005), hair, s * .042, .176, .106, head);
	}
	part(rbox(.06, .012, .01, .004), mat(0xa55a4a, .6), 0, .065, .1, head);
	part(sph(.12, 16, 10), hair, 0, .13, -.025, head).scale.set(.97, .75, .92);
	part(new THREE.SphereGeometry(.135, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), hat, 0, .18, 0, head).scale.set(1, .9, 1.1);
	part(new THREE.CylinderGeometry(.16, .16, .016, 26), hat, 0, .185, .03, head).scale.set(1, 1, 1.18);
	part(rbox(.035, .025, .26, .01), hat, 0, .3, 0, head);
	const arm = (x) => {
		const sh = new THREE.Group();
		sh.position.set(x, 1.43, 0);
		body.add(sh);
		part(cap(.058, .2), shirt, 0, -.15, 0, sh);
		const el = new THREE.Group();
		el.position.y = -.3;
		sh.add(el);
		part(cap(.05, .18), skin, 0, -.12, 0, el);
		part(rbox(.08, .1, .065, .03), glove, 0, -.29, 0, el);
		return {
			sh,
			el
		};
	};
	const AL = arm(.26), AR = arm(-.26);
	const carry = new THREE.Group();
	carry.position.set(0, 1.02, .42);
	body.add(carry);
	for (const o of body.children) if (o !== L.hip && o !== R.hip) o.position.y -= .1;
	root.traverse((o) => o.castShadow = true);
	return {
		root,
		body,
		head,
		carry,
		legL: L.hip,
		legR: R.hip,
		kneeL: L.knee,
		kneeR: R.knee,
		armL: AL.sh,
		armR: AR.sh,
		elbowL: AL.el,
		elbowR: AR.el,
		handY: -.29,
		headTop: .23
	};
}
/**
* Walk / run / carry animation for a builder. The stride eases in and out instead of snapping,
* knees bend as each leg swings through, the hips bob twice a stride and the shoulders twist
* against the legs.
*/
function animateRig(rig, st, speed, maxSpeed, holding, dt) {
	st.amt = damp(st.amt ?? 0, Math.min(1, speed / maxSpeed), 6, dt);
	const amt = st.amt;
	if (rig.mix && rig.acts) {
		const A = rig.acts;
		const carry = holding && rig.carryMoves && A.cwalk;
		const workKey = rig.workMove === "chop" && A.chop ? "chop" : "work";
		const want = speed > 3.4 && !carry ? "run" : speed > .15 ? carry ? "cwalk" : "walk" : rig.work ? workKey : carry ? "cidle" : "idle";
		if (want !== rig.cur && A[want]) {
			const from = rig.cur ? A[rig.cur] : void 0;
			A[want].reset().setEffectiveWeight(1).play();
			if (from) from.crossFadeTo(A[want], .2, false);
			rig.cur = want;
		}
		if (A.walk) A.walk.timeScale = Math.min(1.7, Math.max(.6, speed / 1.5));
		if (A.run) A.run.timeScale = Math.min(1.4, Math.max(.75, speed / 5));
		if (A.work && rig.work) A.work.timeScale = A.work.getClip().duration * rig.work;
		if (A.chop && rig.work) A.chop.timeScale = A.chop.getClip().duration * rig.work;
		if (A.cwalk) A.cwalk.timeScale = Math.min(1.6, Math.max(.6, speed / 1.4));
		rig.mix.update(dt);
		return;
	}
	st.walk += dt * (3.4 + speed * 1.45) * (.35 + .65 * amt);
	const sw = Math.sin(st.walk), cw = Math.cos(st.walk);
	const ease = (v, to) => damp(v, to, 18, dt);
	rig.legL.rotation.x = ease(rig.legL.rotation.x, sw * .58 * amt);
	rig.legR.rotation.x = ease(rig.legR.rotation.x, -sw * .58 * amt);
	rig.kneeL.rotation.x = ease(rig.kneeL.rotation.x, (Math.max(0, cw) * 1 + .06) * amt);
	rig.kneeR.rotation.x = ease(rig.kneeR.rotation.x, (Math.max(0, -cw) * 1 + .06) * amt);
	const hold = -1.2;
	rig.armL.rotation.x = damp(rig.armL.rotation.x, holding ? hold : -sw * .48 * amt, 12, dt);
	rig.armR.rotation.x = damp(rig.armR.rotation.x, holding ? hold : sw * .48 * amt, 12, dt);
	rig.elbowL.rotation.x = damp(rig.elbowL.rotation.x, holding ? -.55 : -.2 - Math.max(0, -sw) * .35 * amt, 12, dt);
	rig.elbowR.rotation.x = damp(rig.elbowR.rotation.x, holding ? -.55 : -.2 - Math.max(0, sw) * .35 * amt, 12, dt);
	rig.armL.rotation.z = damp(rig.armL.rotation.z, holding ? -.1 : .07, 10, dt);
	rig.armR.rotation.z = damp(rig.armR.rotation.z, holding ? .1 : -.07, 10, dt);
	rig.body.position.y = (Math.cos(st.walk * 2) * .022 - .012) * amt;
	rig.body.rotation.x = damp(rig.body.rotation.x, amt * .08 - (holding ? .04 : 0), 8, dt);
	rig.body.rotation.y = damp(rig.body.rotation.y, sw * .07 * amt, 12, dt);
	rig.body.rotation.z = sw * .025 * amt;
	rig.head.rotation.x = -amt * .05;
	rig.head.rotation.y = -sw * .06 * amt;
}
var hash = (x, y, z) => {
	const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
	return h - Math.floor(h);
};
/** One body part: positioned, coloured per vertex (with blotchy skin), tagged with the bone that moves it. */
function piece(g, hex, bone, p, mottle = 0, blood = 0) {
	const c = g.index ? g.toNonIndexed() : g.clone();
	const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x ?? 0, p.y ?? 0, p.z ?? 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0)), new THREE.Vector3(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1));
	c.applyMatrix4(m);
	const pos = c.getAttribute("position");
	const n = pos.count;
	const col = new Float32Array(n * 3), bones = new Float32Array(n);
	const base = new THREE.Color(hex), gore = new THREE.Color(7215636), v = new THREE.Color();
	for (let i = 0; i < n; i++) {
		const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
		const k = hash(Math.round(x * 9), Math.round(y * 9), Math.round(z * 9));
		v.copy(base).multiplyScalar(1 - mottle + k * mottle * 2);
		if (blood && hash(Math.round(x * 5), Math.round(y * 5), Math.round(z * 5)) > 1 - blood) v.copy(gore);
		col[i * 3] = v.r;
		col[i * 3 + 1] = v.g;
		col[i * 3 + 2] = v.b;
		bones[i] = bone;
	}
	c.setAttribute("color", new THREE.BufferAttribute(col, 3));
	c.setAttribute("aBone", new THREE.BufferAttribute(bones, 1));
	return c;
}
/**
* Big, hunched, muscular zombie (about 1.95 m), split into a body mesh and a shirt mesh
* (the shirt takes a colour per zombie). Faces +Z. Bones: 0 torso, 1/2 legs, 3/4 arms, 5 head.
*/
function zombieGeometries() {
	const skin = 9348474, skinD = 7111520, pants = 3883606, dark = 2499882, hairC = 2827552, wound = 6166290;
	const C = (r, l) => new THREE.CapsuleGeometry(r, l, 3, 9);
	const S = (r) => new THREE.SphereGeometry(r, 11, 8);
	const B = (w, h, d, r = .03) => rbox(w, h, d, r, 1);
	const parts = [];
	for (const [side, bone] of [[1, 1], [-1, 2]]) {
		const x = side * .16;
		parts.push(piece(C(.115, .32), pants, bone, {
			x,
			y: .74
		}, .08));
		parts.push(piece(C(.1, .2), pants, bone, {
			x,
			y: .42
		}, .1, side > 0 ? .15 : 0));
		parts.push(piece(C(.08, .14), skinD, bone, {
			x,
			y: .2
		}, .25));
		parts.push(piece(B(.17, .11, .32), dark, bone, {
			x,
			y: .06,
			z: .06
		}));
	}
	parts.push(piece(B(.44, .24, .28, .09), pants, 0, { y: .98 }, .08));
	parts.push(piece(S(.18), skin, 0, {
		y: 1.1,
		z: .07,
		sx: 1.25,
		sy: .6,
		sz: .85
	}, .3));
	parts.push(piece(new THREE.CylinderGeometry(.09, .11, .18, 10), skin, 0, {
		y: 1.6,
		z: .15,
		rx: .5
	}, .3));
	for (const [side, bone] of [[1, 3], [-1, 4]]) {
		const x = side * .36;
		parts.push(piece(S(.125), skin, bone, {
			x,
			y: 1.5,
			z: .08
		}, .3));
		parts.push(piece(C(.092, .24), skin, bone, {
			x: side * .38,
			y: 1.45,
			z: .27,
			rx: 1.3
		}, .3));
		parts.push(piece(S(.095), skin, bone, {
			x: side * .38,
			y: 1.5,
			z: .27,
			sx: 1,
			sy: .9,
			sz: 1.2
		}, .3));
		parts.push(piece(C(.078, .25), skinD, bone, {
			x: side * .39,
			y: 1.42,
			z: .6,
			rx: 1.48
		}, .3, side < 0 ? .12 : 0));
		parts.push(piece(B(.13, .08, .15), skin, bone, {
			x: side * .39,
			y: 1.39,
			z: .82
		}, .3));
		for (let f = -1; f <= 1; f++) parts.push(piece(C(.02, .07), skinD, bone, {
			x: side * .39 + f * .04,
			y: 1.35,
			z: .9,
			rx: 2.3
		}, .2));
		parts.push(piece(S(.04), wound, bone, {
			x: side * .45,
			y: 1.44,
			z: .55,
			sx: .5
		}));
	}
	const H = 5;
	parts.push(piece(S(.14), skin, H, {
		y: 1.75,
		z: .21,
		sx: .95,
		sy: 1.02,
		sz: 1.05
	}, .35));
	parts.push(piece(B(.25, .05, .08, .02), skinD, H, {
		y: 1.8,
		z: .33
	}, .2));
	for (const s of [1, -1]) {
		parts.push(piece(S(.036), 1314575, H, {
			x: s * .052,
			y: 1.765,
			z: .325
		}));
		parts.push(piece(S(.016), 0xfff59a, H, {
			x: s * .052,
			y: 1.765,
			z: .352
		}));
		parts.push(piece(S(.035), skinD, H, {
			x: s * .135,
			y: 1.75,
			z: .2,
			sx: .45
		}, .2));
	}
	parts.push(piece(C(.022, .035), skinD, H, {
		y: 1.73,
		z: .36,
		rx: 1.3
	}));
	parts.push(piece(B(.15, .05, .05, .015), 2756108, H, {
		y: 1.665,
		z: .33
	}));
	parts.push(piece(B(.12, .018, .02, .006), 0xe8dcb5, H, {
		y: 1.688,
		z: .352
	}));
	parts.push(piece(B(.17, .05, .13), skin, H, {
		y: 1.625,
		z: .28,
		rx: .35
	}, .3));
	parts.push(piece(S(.08), hairC, H, {
		x: .05,
		y: 1.86,
		z: .17,
		sx: 1,
		sy: .35,
		sz: 1.2
	}));
	parts.push(piece(S(.07), hairC, H, {
		x: -.07,
		y: 1.82,
		z: .1,
		sx: 1,
		sy: .4,
		sz: 1
	}));
	return {
		body: mergeGeometries(parts),
		shirt: mergeGeometries([piece(C(.21, .26), 0xffffff, 0, {
			y: 1.33,
			z: .05,
			rx: .22,
			sx: 1.5,
			sz: .95
		}, .12, .18), piece(S(.14), 0xffffff, 0, {
			y: 1.55,
			z: .06,
			sx: 2.1,
			sy: .55,
			sz: 1.05
		}, .12, .12)])
	};
}
/**
* Zombie dog (about 0.8 m at the head), faces +Z. Bones: 6-9 legs (front left, front right,
* back left, back right), 10 tail, 11 head.
*/
function dogGeometry() {
	const fur = 7299666, furD = 4931894, rib = 0xd8ccb2, gore = 7215636;
	const C = (r, l) => new THREE.CapsuleGeometry(r, l, 3, 8);
	const S = (r) => new THREE.SphereGeometry(r, 10, 8);
	const B = (w, h, d, r = .02) => rbox(w, h, d, r, 1);
	const parts = [];
	parts.push(piece(C(.15, .5), fur, 0, {
		y: .58,
		rx: Math.PI / 2,
		sx: .85
	}, .35, .1));
	parts.push(piece(S(.19), fur, 0, {
		y: .6,
		z: .25,
		sx: .85,
		sy: 1,
		sz: 1.1
	}, .35, .12));
	for (let i = 0; i < 4; i++) for (const sd of [1, -1]) parts.push(piece(C(.018, .14), rib, 0, {
		x: sd * .135,
		y: .56,
		z: .18 - i * .075,
		rz: sd * .3
	}));
	parts.push(piece(S(.07), gore, 0, {
		x: .12,
		y: .6,
		z: .05,
		sx: .5
	}));
	parts.push(piece(S(.06), gore, 0, {
		x: -.1,
		y: .64,
		z: -.2,
		sx: .5
	}));
	for (let i = 0; i < 6; i++) parts.push(piece(S(.03), furD, 0, {
		y: .74 - Math.abs(i - 2) * .01,
		z: .3 - i * .12
	}));
	for (const [x, z, bone] of [
		[
			.12,
			.34,
			6
		],
		[
			-.12,
			.34,
			7
		],
		[
			.12,
			-.36,
			8
		],
		[
			-.12,
			-.36,
			9
		]
	]) {
		const back = z < 0 ? 1 : 0;
		parts.push(piece(C(.06, .18), fur, bone, {
			x,
			y: .4,
			z: z - back * .04,
			rx: back * .35
		}, .3));
		parts.push(piece(C(.04, .2), furD, bone, {
			x,
			y: .18,
			z
		}, .3));
		parts.push(piece(B(.08, .05, .12), 2761760, bone, {
			x,
			y: .03,
			z: z + .03
		}));
	}
	parts.push(piece(C(.03, .28), furD, 10, {
		y: .6,
		z: -.6,
		rx: -2.3
	}, .2));
	parts.push(piece(C(.08, .16), fur, 11, {
		y: .7,
		z: .45,
		rx: 1
	}, .3));
	parts.push(piece(S(.12), fur, 11, {
		y: .8,
		z: .58,
		sx: .9,
		sy: .85,
		sz: 1
	}, .3));
	parts.push(piece(B(.12, .09, .2, .03), furD, 11, {
		y: .77,
		z: .73
	}, .2));
	parts.push(piece(S(.03), 1446416, 11, {
		y: .79,
		z: .84
	}));
	parts.push(piece(B(.1, .035, .16), 3805712, 11, {
		y: .69,
		z: .71,
		rx: .4
	}));
	for (const sd of [1, -1]) {
		parts.push(piece(B(.012, .04, .012, .004), 0xf0e6c8, 11, {
			x: sd * .04,
			y: .725,
			z: .8
		}));
		parts.push(piece(S(.024), 0xffd23a, 11, {
			x: sd * .055,
			y: .83,
			z: .67
		}));
		parts.push(piece(new THREE.ConeGeometry(.04, .11, 5), furD, 11, {
			x: sd * .07,
			y: .93,
			z: .53,
			rz: -sd * .3
		}));
	}
	return mergeGeometries(parts);
}
/**
* Zombie bear: same skeleton as the dog (bones 6-9 legs, 10 tail, 11 head) so it shares the
* animation, but massive: thick legs with claws, a big hump, a broad head with an open jaw.
* Drawn at about twice the dog's size.
*/
function bearGeometry() {
	const fur = 6045482, furD = 4074012, gore = 7215636, bone = 0xd8ccb2, claw = 0xe8e0c8;
	const C = (r, l) => new THREE.CapsuleGeometry(r, l, 3, 9);
	const S = (r) => new THREE.SphereGeometry(r, 12, 9);
	const B = (w, h, d, r = .02) => rbox(w, h, d, r, 1);
	const parts = [];
	parts.push(piece(C(.24, .42), fur, 0, {
		y: .6,
		rx: Math.PI / 2,
		sx: .95
	}, .3, .08));
	parts.push(piece(S(.25), fur, 0, {
		y: .74,
		z: .18,
		sx: 1.05,
		sy: .95,
		sz: 1
	}, .3, .1));
	parts.push(piece(S(.2), fur, 0, {
		y: .66,
		z: -.28,
		sx: 1.05
	}, .3));
	for (let i = 0; i < 3; i++) parts.push(piece(C(.02, .16), bone, 0, {
		x: .215,
		y: .6,
		z: .1 - i * .08,
		rz: .25
	}));
	parts.push(piece(S(.09), gore, 0, {
		x: .2,
		y: .6,
		z: .02,
		sx: .4,
		sy: 1.1
	}));
	parts.push(piece(S(.07), gore, 0, {
		x: -.21,
		y: .7,
		z: -.15,
		sx: .4
	}));
	for (const [x, z, b] of [
		[
			.15,
			.34,
			6
		],
		[
			-.15,
			.34,
			7
		],
		[
			.15,
			-.36,
			8
		],
		[
			-.15,
			-.36,
			9
		]
	]) {
		parts.push(piece(C(.095, .2), fur, b, {
			x,
			y: .38,
			z
		}, .3));
		parts.push(piece(C(.08, .14), furD, b, {
			x,
			y: .15,
			z
		}, .3));
		parts.push(piece(B(.15, .07, .17, .03), furD, b, {
			x,
			y: .035,
			z: z + .03
		}));
		for (let f = -1; f <= 1; f++) parts.push(piece(new THREE.ConeGeometry(.014, .06, 4), claw, b, {
			x: x + f * .04,
			y: .03,
			z: z + .13,
			rx: Math.PI / 2
		}));
	}
	parts.push(piece(S(.06), furD, 10, {
		y: .68,
		z: -.5
	}));
	parts.push(piece(C(.13, .1), fur, 11, {
		y: .72,
		z: .42,
		rx: 1.2
	}, .3));
	parts.push(piece(S(.17), fur, 11, {
		y: .8,
		z: .58,
		sx: 1.05,
		sy: .9
	}, .3));
	parts.push(piece(B(.15, .11, .16, .04), 9071180, 11, {
		y: .74,
		z: .73
	}, .2));
	parts.push(piece(S(.035), 1314832, 11, {
		y: .78,
		z: .82
	}));
	parts.push(piece(B(.13, .04, .14), 3805712, 11, {
		y: .66,
		z: .7,
		rx: .45
	}));
	for (const sd of [1, -1]) {
		parts.push(piece(B(.015, .05, .015, .004), claw, 11, {
			x: sd * .05,
			y: .69,
			z: .79
		}));
		parts.push(piece(S(.026), 0xff3a1a, 11, {
			x: sd * .07,
			y: .85,
			z: .7
		}));
		parts.push(piece(S(.05), furD, 11, {
			x: sd * .12,
			y: .95,
			z: .54,
			sz: .5
		}));
	}
	parts.push(piece(S(.04), gore, 11, {
		x: -.1,
		y: .86,
		z: .62,
		sx: .5
	}));
	return mergeGeometries(parts);
}
var ZOMBIE_GLSL = `
attribute float aBone;
attribute vec4 aAnim;
mat3 zRotX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
mat3 zRotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0., -s, c, 0., 0., 0., 1.); }
mat3 zRotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat3 zBone(out vec3 piv) {
  piv = vec3(0.);
  if (aBone > 0.5 && aBone < 2.5) {
    float side = aBone < 1.5 ? 1. : -1.;
    piv = vec3(0., .95, 0.);
    return zRotX(sin(aAnim.x) * .62 * aAnim.y * side);
  }
  if (aBone > 2.5 && aBone < 4.5) {
    float side = aBone < 3.5 ? 1. : -1.;
    piv = vec3(side * .36, 1.5, .08);
    float pound = aAnim.z * (side > 0. ? 1. : -1.);
    return zRotX(-max(0., pound) * .9 + sin(aAnim.x * .5 + side) * .14 * aAnim.y);
  }
  if (aBone > 4.5 && aBone < 5.5) {
    piv = vec3(0., 1.6, .15);
    return zRotZ(aAnim.w) * zRotX(sin(aAnim.x) * .07);
  }
  if (aBone > 5.5 && aBone < 9.5) {
    float b = floor(aBone + .5);
    float front = b < 7.5 ? 1. : -1.;
    float ph = (b == 6. || b == 9.) ? 0. : 3.14159;
    piv = vec3(0., .5, .36 * front);
    return zRotX(sin(aAnim.x + ph) * .8 * aAnim.y);
  }
  if (aBone > 9.5 && aBone < 10.5) {
    piv = vec3(0., .64, -.45);
    return zRotY(sin(aAnim.w) * .7);
  }
  if (aBone > 10.5) {
    piv = vec3(0., .66, .42);
    return zRotX(aAnim.z * .45 + sin(aAnim.x * 2.) * .07 * aAnim.y);
  }
  return mat3(1.);
}
`;
/** Make a material bend legs, arms and head per zombie (instanced attribute aAnim). */
function patchZombieMaterial(m) {
	m.onBeforeCompile = (sh) => {
		sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + ZOMBIE_GLSL).replace("#include <beginnormal_vertex>", "vec3 zPn; mat3 zMn = zBone(zPn);\nvec3 objectNormal = zMn * vec3( normal );\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif").replace("#include <begin_vertex>", "vec3 zPv; mat3 zMv = zBone(zPv);\nvec3 transformed = zMv * (position - zPv) + zPv;");
	};
	m.customProgramCacheKey = () => "zombie-bones";
	return m;
}
// src/game/horde.ts
/** One instanced mesh drawing every zombie that uses one baked model. */
var Crowd = class {
	b;
	max;
	mesh;
	vat;
	n = 0;
	constructor(b, max, scene) {
		this.b = b;
		this.max = max;
		this.vat = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
		this.vat.setUsage(THREE.DynamicDrawUsage);
		const geo = b.geo.clone();
		geo.setAttribute("aVat", this.vat);
		this.mesh = new THREE.InstancedMesh(geo, b.mat, max);
		this.mesh.customDepthMaterial = b.depth;
		this.mesh.castShadow = this.mesh.receiveShadow = true;
		this.mesh.frustumCulled = false;
		this.mesh.count = 0;
		this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		const c = new THREE.Color(1, 1, 1);
		for (let i = 0; i < max; i++) this.mesh.setColorAt(i, c);
		scene.add(this.mesh);
	}
	/** Put one zombie in: clip, how far through it (0..1, wraps for loops), its matrix and tint. */
	add(clip, u, m, c) {
		if (this.n >= this.max) return;
		const cl = this.b.clips[clip];
		let fa, fb, t;
		if (cl.loop) {
			const x = (u % 1 + 1) % 1 * cl.n;
			fa = Math.floor(x);
			fb = (fa + 1) % cl.n;
			t = x - fa;
		} else {
			const x = Math.min(1, Math.max(0, u)) * (cl.n - 1);
			fa = Math.floor(x);
			fb = Math.min(cl.n - 1, fa + 1);
			t = x - fa;
		}
		const a = this.vat.array, i = this.n++;
		a[i * 4] = cl.start + fa;
		a[i * 4 + 1] = cl.start + fb;
		a[i * 4 + 2] = t;
		this.mesh.setMatrixAt(i, m);
		this.mesh.setColorAt(i, c);
	}
	flush() {
		this.mesh.count = this.n;
		this.mesh.instanceMatrix.needsUpdate = true;
		this.mesh.instanceColor.needsUpdate = true;
		this.vat.needsUpdate = true;
		this.n = 0;
	}
};
var ZKind = {
	Walker: 0,
	Brute: 1,
	Giant: 2,
	Dog: 3,
	Wolf: 4,
	Bear: 5
};
var INWARD = [
	[0, 1],
	[1, 0],
	[-1, 0]
];
/** How deep the pond is at (x, z): zombies wade through it waist-deep, shallower near the bank. */
function wade(x, z) {
	const e = ((x + 19.5) / 8) ** 2 + ((z + 3) / 10.8) ** 2;
	return e < 1 ? Math.min(.85, (1 - e) * 3) : 0;
}
var SHIRTS = [
	5997800,
	0xd95454,
	5221990,
	0xdca43b,
	9791180,
	7306380,
	0xd7dde4,
	3972768,
	0xe07fb0,
	9202250
];
var MAX = 560;
var MAXD = 200;
var MAXB = 40;
/** per kind: scale, health, speed, skin tint */
var BEAST = {
	3: [
		() => rand(1, 1.2),
		2,
		() => rand(2.3, 2.9),
		0xffffff
	],
	4: [
		() => rand(1.3, 1.45),
		6,
		() => rand(2.7, 3.2),
		0xc4ccd6
	],
	5: [
		() => rand(1.9, 2.15),
		75,
		() => rand(1.3, 1.6),
		0xffffff
	]
};
/** The horde outside the fence: hundreds of zombies, drawn as two instanced meshes. */
var Horde = class {
	list = [];
	body;
	shirt;
	dogs;
	bears;
	minX = -8.6;
	maxX = 8.6;
	fenceZ = -12;
	backZ = -33;
	/** a gap in the fence, if it has been broken */
	breach = null;
	/** how many are leaning on the fence right now */
	pressing = 0;
	pressX = 0;
	/** tar pits: anything walking through moves at a crawl */
	slow = [];
	/** the east wall line (moves as yards open) */
	eastX = 9;
	/** false once the walls are stone: nothing can climb them */
	climbable = true;
	m4 = new THREE.Matrix4();
	q = new THREE.Quaternion();
	e = new THREE.Euler(0, 0, 0, "YXZ");
	p = new THREE.Vector3();
	s = new THREE.Vector3();
	c = new THREE.Color();
	grid = /* @__PURE__ */ new Map();
	anim;
	dogAnim;
	bearAnim;
	t = 0;
	/** the real models, when they loaded: walkers (two looks), brutes and giants, dogs and wolves */
	crowds = null;
	constructor(scene) {
		const g = zombieGeometries();
		this.anim = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
		this.anim.setUsage(THREE.DynamicDrawUsage);
		g.body.setAttribute("aAnim", this.anim);
		g.shirt.setAttribute("aAnim", this.anim);
		this.body = new THREE.InstancedMesh(g.body, patchZombieMaterial(new THREE.MeshStandardMaterial({
			vertexColors: true,
			roughness: .72
		})), MAX);
		this.shirt = new THREE.InstancedMesh(g.shirt, patchZombieMaterial(new THREE.MeshStandardMaterial({
			vertexColors: true,
			roughness: .85
		})), MAX);
		for (const m of [this.body, this.shirt]) {
			m.customDepthMaterial = patchZombieMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
			m.castShadow = true;
			m.receiveShadow = true;
			m.frustumCulled = false;
			m.count = 0;
			m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
			scene.add(m);
		}
		this.dogAnim = new THREE.InstancedBufferAttribute(/* @__PURE__ */ new Float32Array(800), 4);
		this.dogAnim.setUsage(THREE.DynamicDrawUsage);
		const dg = dogGeometry();
		dg.setAttribute("aAnim", this.dogAnim);
		this.dogs = new THREE.InstancedMesh(dg, patchZombieMaterial(new THREE.MeshStandardMaterial({
			vertexColors: true,
			roughness: .85
		})), MAXD);
		this.dogs.customDepthMaterial = patchZombieMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
		this.dogs.castShadow = this.dogs.receiveShadow = true;
		this.dogs.frustumCulled = false;
		this.dogs.count = 0;
		this.dogs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		scene.add(this.dogs);
		for (let i = 0; i < MAX; i++) {
			this.body.setColorAt(i, this.c.set(0xffffff));
			this.shirt.setColorAt(i, this.c.set(pick$1(SHIRTS)));
		}
		for (let i = 0; i < MAXD; i++) this.dogs.setColorAt(i, this.c.set(0xffffff));
		this.bearAnim = new THREE.InstancedBufferAttribute(/* @__PURE__ */ new Float32Array(160), 4);
		this.bearAnim.setUsage(THREE.DynamicDrawUsage);
		const bg = bearGeometry();
		bg.setAttribute("aAnim", this.bearAnim);
		this.bears = new THREE.InstancedMesh(bg, patchZombieMaterial(new THREE.MeshStandardMaterial({
			vertexColors: true,
			roughness: .9
		})), MAXB);
		this.bears.customDepthMaterial = patchZombieMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
		this.bears.castShadow = this.bears.receiveShadow = true;
		this.bears.frustumCulled = false;
		this.bears.count = 0;
		this.bears.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		scene.add(this.bears);
		for (let i = 0; i < MAXB; i++) this.bears.setColorAt(i, this.c.set(0xffffff));
		if (kit.walker && kit.walker2 && kit.brute && kit.boss && kit.dog) this.crowds = [
			new Crowd(kit.walker, MAX, scene),
			new Crowd(kit.walker2, MAX, scene),
			new Crowd(kit.brute, MAX, scene),
			new Crowd(kit.dog, MAXD, scene),
			new Crowd(kit.boss, 12, scene)
		];
	}
	get alive() {
		let n = 0;
		for (const z of this.list) if (!z.dying) n++;
		return n;
	}
	spawn(kind = ZKind.Walker, surge = false, near = false, side = 0) {
		if (this.list.length >= MAX) return null;
		const beast = BEAST[kind];
		if ((kind === ZKind.Dog || kind === ZKind.Wolf) && this.list.filter((q) => q.kind === ZKind.Dog || q.kind === ZKind.Wolf).length >= MAXD) return null;
		if (kind === ZKind.Bear && this.list.filter((q) => q.kind === ZKind.Bear).length >= MAXB) return null;
		const scale = beast ? beast[0]() : kind === ZKind.Giant ? 2.4 : kind === ZKind.Brute ? 1.4 : rand(1, 1.15);
		const hp = beast ? beast[1] : kind === ZKind.Giant ? 160 : kind === ZKind.Brute ? 12 : 3;
		const z = {
			x: side === 1 ? rand(-21, -15) : side === 2 ? this.eastX + rand(11, 15) : rand(this.minX + .5, this.maxX - .5),
			z: side ? rand(-9.5, 3.5) : near ? rand(this.fenceZ - 14, this.fenceZ - 1) : rand(this.backZ + 6, this.backZ + 10),
			yaw: 0,
			speed: beast ? beast[2]() : kind === ZKind.Giant ? .75 : kind === ZKind.Brute ? rand(.8, .95) : rand(.85, 1.35) * (surge ? 1.1 : 1),
			hp,
			maxHp: hp,
			kind,
			boss: false,
			skinC: beast ? beast[3] : kind === ZKind.Walker ? 0xffffff : kind === ZKind.Giant ? 0xe0a090 : 0xd6c2b2,
			shirtC: kind === ZKind.Giant ? 1972762 : kind === ZKind.Brute ? 9316906 : pick$1(SHIRTS),
			scale,
			dying: 0,
			phase: rand(0, 10),
			tx: side ? rand(-10.8, 4.8) : rand(this.minX + .6, this.maxX - .6),
			inside: false,
			incoming: 0,
			surge,
			hitFlash: 0,
			moving: true,
			atFence: false,
			look: Math.random() < .55 ? 0 : 1,
			side,
			gap: 99,
			sprint: false,
			climber: kind === ZKind.Walker && Math.random() < .3,
			climbT: 0,
			climbing: 0,
			stagger: 0,
			rise: side === 1 ? 0 : 1
		};
		this.list.push(z);
		return z;
	}
	/** Damage everything within r of (x, z). Returns the ones that died. */
	hitAt(x, z, r, dmg, mult) {
		const dead = [];
		for (const q of this.list) {
			if (q.dying) continue;
			const rr = r + q.scale * .25;
			const dx = q.x - x, dz = q.z - z;
			if (dx * dx + dz * dz > rr * rr) continue;
			q.hp -= dmg * (mult ? mult(q) : 1);
			q.hitFlash = .15;
			if (q.hp > 0) this.knock(q, dmg);
			if (q.hp <= 0) {
				q.dying = .001;
				dead.push(q);
				const d = Math.hypot(dx, dz) || 1;
				q.x += dx / d * .3;
				q.z += dz / d * .3;
			}
		}
		return dead;
	}
	/** Damage everything along a line (a ballista bolt goes straight through). */
	hitLine(x0, z0, x1, z1, w, dmg, mult) {
		const dead = [];
		const lx = x1 - x0, lz = z1 - z0, l2 = lx * lx + lz * lz || 1;
		for (const q of this.list) {
			if (q.dying) continue;
			const t = Math.max(0, Math.min(1, ((q.x - x0) * lx + (q.z - z0) * lz) / l2));
			const dx = q.x - (x0 + lx * t), dz = q.z - (z0 + lz * t), rr = w + q.scale * .22;
			if (dx * dx + dz * dz > rr * rr) continue;
			q.hp -= dmg * (mult ? mult(q) : 1);
			q.hitFlash = .15;
			if (q.hp > 0) this.knock(q, dmg);
			if (q.hp <= 0) {
				q.dying = .001;
				dead.push(q);
			}
		}
		return dead;
	}
	/** A hit that does not kill: it reels and is shoved back from the wall (big ones barely move). */
	knock(q, dmg) {
		if (q.climbing) return;
		const heavy = q.boss || q.kind === ZKind.Giant || q.kind === ZKind.Bear;
		const push = Math.min(heavy ? .15 : .9, dmg * (heavy ? .01 : .12));
		q.stagger = Math.max(q.stagger, heavy ? .12 : .38);
		if (q.inside) {
			q.x -= Math.sin(q.yaw) * push;
			q.z -= Math.cos(q.yaw) * push;
		} else {
			const [nx, nz] = INWARD[q.side];
			q.x -= nx * push;
			q.z -= nz * push;
		}
	}
	/** Damage everything inside a cone (flamethrower). */
	hitCone(x, z, fx, fz, range, cosHalf, dmg, mult) {
		const dead = [];
		for (const q of this.list) {
			if (q.dying) continue;
			const dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, dz);
			if (d > range || d < .01 || (dx * fx + dz * fz) / d < cosHalf) continue;
			q.hp -= dmg * (mult ? mult(q) : 1);
			q.hitFlash = .1;
			if (q.hp <= 0) {
				q.dying = .001;
				dead.push(q);
			}
		}
		return dead;
	}
	/** Best target for a thrower at (x, z): anything inside the fort first, then whoever is closest to the fence. */
	pickTarget(x, z, range) {
		let best = null, bestScore = -1e9;
		for (const q of this.list) {
			if (q.dying || q.incoming >= q.hp) continue;
			const d = Math.hypot(q.x - x, q.z - z);
			if (d > range) continue;
			const score = q.inside ? 1e3 - d : -q.gap * 2 - d * .25 + (q.kind === ZKind.Giant ? 6 : 0);
			if (score > bestScore) {
				bestScore = score;
				best = q;
			}
		}
		return best;
	}
	cell(x, z) {
		return (Math.floor(x / .9) + 500) * 1e4 + (Math.floor(z / .9) + 500);
	}
	update(dt, player, yard, onTouch) {
		const fz = this.fenceZ;
		const br = this.breach;
		this.pressing = 0;
		this.t += dt;
		let px = 0;
		const eastX = this.eastX;
		let insideNow = 0;
		for (const q of this.list) if (q.inside && !q.dying) insideNow++;
		for (const q of this.list) {
			if (q.dying) {
				q.dying += dt;
				continue;
			}
			q.hitFlash = Math.max(0, q.hitFlash - dt);
			if (q.rise < 1) q.rise = Math.min(1, q.rise + dt * .6);
			if (q.stagger > 0) {
				q.stagger -= dt;
				q.moving = false;
				continue;
			}
			const [nx, nz] = INWARD[q.side];
			if (q.climbing > 0) {
				q.climbing += dt / 1.4;
				q.x += nx * dt * 1.6;
				q.z += nz * dt * 1.6;
				q.moving = true;
				if (q.climbing >= 1) {
					q.climbing = 0;
					q.inside = true;
					q.atFence = false;
					insideNow++;
				}
				continue;
			}
			let sp = q.speed;
			if (q.inside) {
				const dx = player.pos.x - q.x, dz = player.pos.z - q.z, d = Math.hypot(dx, dz);
				sp *= 1.55;
				q.sprint = true;
				q.moving = d > .05;
				if (q.moving) {
					const step = Math.min(d, sp * dt);
					q.x += dx / d * step;
					q.z += dz / d * step;
					q.yaw = dampAngle(q.yaw, Math.atan2(dx, dz), 6, dt);
					q.phase += dt * sp * (q.kind >= ZKind.Dog ? 5.5 : 4.2);
				}
				q.x = Math.max(-8.5, Math.min(yard.maxX - .3, q.x));
				q.z = Math.max(fz + .3, Math.min(5.4, q.z));
				if (Math.hypot(player.pos.x - q.x, player.pos.z - q.z) < .75 + q.scale * .15) onTouch(q);
				continue;
			}
			const s = q.side;
			let u = s === 0 ? q.x : q.z;
			let w = s === 0 ? q.z : s === 1 ? q.x : -q.x;
			const W = s === 0 ? fz : s === 1 ? -9 : -eastX;
			const lo = s === 0 ? this.minX : -11.4, hi = s === 0 ? this.maxX : 5.4;
			const gapOpen = s === 0 ? br : null;
			let tu, tw;
			if (gapOpen && Math.abs(u - gapOpen.x) < gapOpen.w + 1.5 && w > W - 4) {
				tu = gapOpen.x;
				tw = W + 3;
			} else {
				tu = q.tx;
				tw = W - .45;
			}
			const du = tu - u, dw = tw - w, d = Math.hypot(du, dw);
			q.gap = Math.max(0, W - w);
			q.sprint = q.kind < ZKind.Dog && q.gap < 6 && q.gap > .9 && q.rise >= 1;
			if (q.kind < ZKind.Dog) sp *= q.sprint ? 1.75 : .65 + .7 * Math.max(0, Math.sin(q.phase * .5));
			if (q.rise < 1) sp *= .35;
			for (const sl of this.slow) if (q.x > sl.x0 && q.x < sl.x1 && q.z > sl.z0 && q.z < sl.z1) sp *= .3;
			q.moving = d > .05;
			if (q.moving) {
				const step = Math.min(d, sp * dt);
				u += du / d * step;
				w += dw / d * step;
				q.phase += dt * sp * (q.kind === ZKind.Bear ? 3.2 : q.kind >= ZKind.Dog ? 5.5 : 4.2);
			} else q.phase += dt * 1.5;
			const canPass = !!gapOpen && Math.abs(u - gapOpen.x) < gapOpen.w;
			if (!canPass && w > W - .42 * q.scale) w = W - .42 * q.scale;
			if (canPass && w > W + .4) q.inside = true;
			q.atFence = w > W - .5 * q.scale - .15 && !canPass;
			if (s === 0 && w > W - 1.1 && !canPass) {
				this.pressing += q.kind === ZKind.Giant ? 8 : q.kind === ZKind.Brute ? 2 : 1;
				px += u;
			}
			u = Math.max(lo + .3, Math.min(hi - .3, u));
			if (q.atFence && q.climber && this.climbable) {
				q.climbT += dt;
				if (q.climbT > 3.5 && insideNow < 8) {
					q.climbing = .001;
					insideNow++;
				}
			}
			if (s === 0) {
				q.x = u;
				q.z = w;
			} else if (s === 1) {
				q.x = w;
				q.z = u;
			} else {
				q.x = -w;
				q.z = u;
			}
			const wx = s === 0 ? du : s === 1 ? dw : -dw, wz = s === 0 ? dw : du;
			const face = q.atFence || !q.moving ? Math.atan2(nx, nz) : Math.atan2(wx, wz);
			q.yaw = dampAngle(q.yaw, face, 5, dt);
		}
		this.pressX = this.pressing ? px / Math.max(1, this.pressing) : 0;
		this.separate();
		for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].dying > .75) {
			const last = this.list.length - 1;
			if (i !== last) this.list[i] = this.list[last];
			this.list.pop();
		}
		this.draw();
	}
	/** Push zombies apart so they pile up into a crowd instead of one spot. */
	separate() {
		const grid = this.grid;
		grid.clear();
		const L = this.list;
		for (let i = 0; i < L.length; i++) {
			if (L[i].dying) continue;
			const k = this.cell(L[i].x, L[i].z);
			let a = grid.get(k);
			if (!a) grid.set(k, a = []);
			a.push(i);
		}
		for (let i = 0; i < L.length; i++) {
			const a = L[i];
			if (a.dying) continue;
			const cx = Math.floor(a.x / .9), cz = Math.floor(a.z / .9);
			for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
				const list = grid.get((cx + ox + 500) * 1e4 + (cz + oz + 500));
				if (!list) continue;
				for (const j of list) {
					if (j <= i) continue;
					const b = L[j];
					const min = .34 * (a.scale + b.scale);
					const dx = b.x - a.x, dz = b.z - a.z;
					const d2 = dx * dx + dz * dz;
					if (d2 >= min * min || d2 < 1e-6) continue;
					const d = Math.sqrt(d2), push = (min - d) * .5;
					const nx = dx / d, nz = dz / d;
					const wa = b.scale / (a.scale + b.scale), wb = 1 - wa;
					a.x -= nx * push * wa * 2;
					a.z -= nz * push * wa * 2;
					b.x += nx * push * wb * 2;
					b.z += nz * push * wb * 2;
				}
			}
		}
	}
	draw() {
		const { m4, q, e, p, s, c } = this;
		const white = new THREE.Color(0xffffff);
		let hi = 0, di = 0, bi = 0;
		const cr = this.crowds;
		for (const z of this.list) {
			const dog = z.kind >= ZKind.Dog;
			if (cr && z.kind !== ZKind.Bear) {
				const crowd = dog ? cr[3] : z.boss ? cr[4] : z.kind === ZKind.Walker ? cr[z.look] : cr[2];
				let sc = z.scale, clip, u, y = -(1 - z.rise) * 1.9 - (z.side === 1 && !z.inside ? wade(z.x, z.z) : 0);
				if (z.dying) {
					clip = "death";
					u = z.dying / .5;
					if (z.dying > .5) sc *= Math.max(.01, 1 - (z.dying - .5) / .25);
				} else if (z.climbing > 0) {
					clip = "climb";
					u = z.climbing;
					y = Math.sin(Math.min(1, z.climbing) * Math.PI) * 1.5;
				} else if (z.stagger > 0) {
					clip = "hit";
					u = 1 - z.stagger / .38;
				} else if (z.atFence) {
					clip = "attack";
					u = this.t * (dog ? 1.6 : .9) + z.phase * .17;
				} else if (z.moving) {
					clip = dog || z.sprint ? "run" : "walk";
					u = z.phase / (Math.PI * 2) * (z.sprint && !dog ? .6 : 1);
				} else {
					clip = "idle";
					u = this.t * .4 + z.phase * .1;
				}
				if (z.hitFlash > 0) sc *= 1.06;
				e.set(0, z.yaw, 0);
				q.setFromEuler(e);
				p.set(z.x, y, z.z);
				s.set(sc, sc, sc);
				m4.compose(p, q, s);
				const shade = .78 + .22 * Math.abs(Math.sin(z.tx * 12.9898 + z.speed * 78.233));
				c.set(z.kind === ZKind.Wolf ? 0xaab4c0 : z.boss ? 0xffb0a0 : 0xffffff).multiplyScalar(z.boss ? 1 : shade);
				if (z.hitFlash > 0) c.multiplyScalar(2.6);
				crowd.add(clip, u, m4, c);
				continue;
			}
			const sw = Math.sin(z.phase);
			const shove = z.atFence ? Math.max(0, Math.sin(this.t * (dog ? 9 : 5) + z.phase)) : 0;
			let tilt = dog ? -shove * .2 : .12 + shove * .18, roll = dog ? 0 : sw * .13, y = Math.abs(sw) * (dog ? .04 : .07) * z.scale, sc = z.scale;
			if (z.dying) {
				const t = Math.min(1, z.dying / .3);
				if (dog) roll = 1.5 * t;
				else tilt = -1.5 * t;
				y = 0;
				if (z.dying > .5) sc *= Math.max(.01, 1 - (z.dying - .5) / .25);
			}
			if (z.hitFlash > 0) sc *= 1.06;
			e.set(tilt, z.yaw + (dog ? 0 : sw * .06), z.dying && !dog ? 0 : roll);
			q.setFromEuler(e);
			p.set(z.x, y - (1 - z.rise) * 2.2 - (z.side === 1 && !z.inside ? wade(z.x, z.z) : 0), z.z);
			s.set(sc, sc, sc);
			m4.compose(p, q, s);
			const flash = z.hitFlash > 0 ? .55 : 0;
			if (dog) {
				const bear = z.kind === ZKind.Bear;
				const i = bear ? bi : di;
				if (i >= (bear ? MAXB : MAXD)) continue;
				const a = (bear ? this.bearAnim : this.dogAnim).array;
				a[i * 4] = z.phase;
				a[i * 4 + 1] = z.dying ? 0 : z.moving ? 1 : .2;
				a[i * 4 + 2] = z.dying ? 0 : z.atFence ? Math.max(0, Math.sin(this.t * (bear ? 4 : 9) + z.phase)) : 0;
				a[i * 4 + 3] = this.t * (bear ? 3 : 9) + z.phase;
				const mesh = bear ? this.bears : this.dogs;
				mesh.setMatrixAt(i, m4);
				mesh.setColorAt(i, c.set(z.skinC).lerp(white, flash));
				if (bear) bi++;
				else di++;
			} else {
				const a = this.anim.array;
				a[hi * 4] = z.phase;
				a[hi * 4 + 1] = z.dying ? 0 : z.moving ? 1 : .25;
				a[hi * 4 + 2] = z.dying ? 0 : z.atFence ? Math.sin(this.t * 5 + z.phase) : Math.sin(z.phase * .3) * .25;
				a[hi * 4 + 3] = Math.sin(z.phase * .23) * .18;
				this.body.setMatrixAt(hi, m4);
				this.shirt.setMatrixAt(hi, m4);
				this.body.setColorAt(hi, c.set(z.skinC).lerp(white, flash));
				this.shirt.setColorAt(hi, c.set(z.shirtC).lerp(white, flash));
				hi++;
			}
		}
		if (cr) for (const k of cr) k.flush();
		this.body.count = this.shirt.count = hi;
		this.dogs.count = di;
		this.bears.count = bi;
		for (const m of [
			this.body,
			this.shirt,
			this.dogs,
			this.bears
		]) {
			m.instanceMatrix.needsUpdate = true;
			m.instanceColor.needsUpdate = true;
		}
		this.anim.needsUpdate = true;
		this.dogAnim.needsUpdate = true;
		this.bearAnim.needsUpdate = true;
	}
};
// src/game/input.ts
/**
* Movement input: a floating joystick (touch or mouse, anywhere on the screen)
* plus WASD / arrow keys.
*/
var Input = class {
	base;
	knob;
	keys = /* @__PURE__ */ new Set();
	id = -1;
	ox = 0;
	oy = 0;
	dx = 0;
	dy = 0;
	R = 58;
	constructor(surface, base, knob) {
		this.base = base;
		this.knob = knob;
		surface.addEventListener("pointerdown", (e) => {
			if (this.id !== -1) return;
			this.id = e.pointerId;
			this.ox = e.clientX;
			this.oy = e.clientY;
			this.dx = this.dy = 0;
			surface.setPointerCapture(e.pointerId);
			this.base.style.transform = `translate(${this.ox}px, ${this.oy}px)`;
			this.base.classList.add("on");
			this.drawKnob();
		});
		surface.addEventListener("pointermove", (e) => {
			if (e.pointerId !== this.id) return;
			let dx = e.clientX - this.ox, dy = e.clientY - this.oy;
			const d = Math.hypot(dx, dy);
			if (d > this.R) {
				const over = d - this.R;
				this.ox += dx / d * over;
				this.oy += dy / d * over;
				dx = e.clientX - this.ox;
				dy = e.clientY - this.oy;
				this.base.style.transform = `translate(${this.ox}px, ${this.oy}px)`;
			}
			this.dx = dx;
			this.dy = dy;
			this.drawKnob();
		});
		const end = (e) => {
			if (e.pointerId !== this.id) return;
			this.id = -1;
			this.dx = this.dy = 0;
			this.base.classList.remove("on");
		};
		surface.addEventListener("pointerup", end);
		surface.addEventListener("pointercancel", end);
		addEventListener("keydown", (e) => this.keys.add(e.code));
		addEventListener("keyup", (e) => this.keys.delete(e.code));
		addEventListener("blur", () => this.keys.clear());
	}
	drawKnob() {
		this.knob.style.transform = `translate(${this.dx}px, ${this.dy}px)`;
	}
	/** x right, y up; length 0..1 */
	get move() {
		const k = this.keys;
		let x = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
		let y = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
		if (x || y) {
			const l = Math.hypot(x, y);
			return {
				x: x / l,
				y: y / l
			};
		}
		if (this.id === -1) return {
			x: 0,
			y: 0
		};
		x = this.dx / this.R;
		y = -this.dy / this.R;
		const l = Math.hypot(x, y);
		if (l < .12) return {
			x: 0,
			y: 0
		};
		const s = Math.min(1, l) / l;
		return {
			x: x * s,
			y: y * s
		};
	}
};
// src/game/audio.ts
/** Small synthesised sound effects (no files to download). */
var Sfx = class {
	ctx = null;
	out = null;
	on = (() => {
		try {
			return localStorage.getItem("sf.sound") !== "off";
		} catch {
			return true;
		}
	})();
	last = /* @__PURE__ */ new Map();
	unlock() {
		if (!this.ctx) {
			this.ctx = new AudioContext();
			this.out = this.ctx.createGain();
			this.out.gain.value = .6;
			this.out.connect(this.ctx.destination);
		}
		if (this.ctx.state === "suspended") this.ctx.resume();
	}
	toggle() {
		this.on = !this.on;
		try {
			localStorage.setItem("sf.sound", this.on ? "on" : "off");
		} catch {}
		return this.on;
	}
	/** Avoid a wall of identical sounds. */
	gate(name, gap) {
		if (!this.ctx || !this.on) return false;
		const t = this.ctx.currentTime;
		if (t - (this.last.get(name) ?? -1) < gap) return false;
		this.last.set(name, t);
		return true;
	}
	tone(freq, dur, type, vol, to, delay = 0) {
		const c = this.ctx, t = c.currentTime + delay;
		const o = c.createOscillator(), g = c.createGain();
		o.type = type;
		o.frequency.setValueAtTime(freq, t);
		if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
		g.gain.setValueAtTime(1e-4, t);
		g.gain.exponentialRampToValueAtTime(vol, t + .008);
		g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
		o.connect(g).connect(this.out);
		o.start(t);
		o.stop(t + dur + .02);
	}
	noise(dur, vol, freq) {
		const c = this.ctx, t = c.currentTime;
		const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
		const d = buf.getChannelData(0);
		for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
		const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
		s.buffer = buf;
		f.type = "lowpass";
		f.frequency.value = freq;
		g.gain.value = vol;
		s.connect(f).connect(g).connect(this.out);
		s.start(t);
	}
	pick(n) {
		if (this.gate("pick", .045)) this.tone(380 + Math.min(n, 36) * 16, .07, "triangle", .09);
	}
	drop(n) {
		if (this.gate("drop", .045)) this.tone(300 - Math.min(n, 30) * 4, .07, "square", .035);
	}
	tick() {
		if (this.gate("tick", .5)) this.tone(880, .12, "square", .05);
	}
	coin() {
		if (!this.gate("coin", .05)) return;
		this.tone(1320, .06, "square", .03);
		this.tone(1980, .12, "square", .025, void 0, .05);
	}
	pay() {
		if (this.gate("pay", .06)) this.tone(880, .05, "triangle", .06, 1100);
	}
	throw() {
		if (this.gate("throw", .08)) this.noise(.12, .18, 1400);
	}
	thud() {
		if (this.gate("thud", .06)) {
			this.noise(.18, .35, 500);
			this.tone(110, .15, "sine", .12, 50);
		}
	}
	groan() {
		if (this.gate("groan", 1.6)) this.tone(110 + Math.random() * 40, .7, "sawtooth", .025, 70);
	}
	build() {
		if (!this.gate("build", .3)) return;
		[
			523,
			659,
			784,
			1047
		].forEach((f, i) => this.tone(f, .22, "triangle", .09, void 0, i * .08));
	}
	alarm() {
		if (!this.gate("alarm", .8)) return;
		this.tone(440, .25, "sawtooth", .05, 330);
		this.tone(440, .25, "sawtooth", .05, 330, .3);
	}
	creak() {
		if (this.gate("creak", .5)) {
			this.noise(.15, .12, 900);
			this.tone(180 + Math.random() * 60, .18, "sawtooth", .02, 120);
		}
	}
	boom() {
		if (!this.gate("boom", .15)) return;
		this.noise(.5, .35, 420);
		this.tone(90, .4, "sine", .2, 38);
	}
	/** distant thunder: a long low rumble */
	thunder() {
		if (this.gate("thunder", 2)) this.noise(2.2, .5, 110);
	}
	twang() {
		if (this.gate("twang", .08)) this.tone(320, .14, "triangle", .06, 160);
	}
	flame() {
		if (this.gate("flame", .12)) this.noise(.16, .06, 1800);
	}
	chip() {
		if (this.gate("chip", .12)) this.tone(900 + Math.random() * 300, .06, "square", .025, 500);
	}
	/** the saw biting into a log */
	saw() {
		if (!this.gate("saw", .45)) return;
		this.tone(1500, .42, "sawtooth", .012, 1150);
		this.noise(.4, .05, 3200);
	}
	chainsaw() {
		if (!this.gate("chainsaw", .22)) return;
		this.tone(110, .25, "sawtooth", .035, 140);
		this.noise(.22, .08, 2600);
	}
	horn() {
		if (!this.gate("horn", 1)) return;
		this.tone(330, .32, "square", .04);
		this.tone(415, .32, "square", .03);
	}
	ouch() {
		if (this.gate("ouch", .4)) this.tone(260, .25, "square", .07, 120);
	}
};
// src/game/vfx.ts
/**
* Effects drawn with real particle pictures (Kenney Particle Pack, CC0; public/fx/sheet.webp,
* made by tools/convert.ts): smoke, fire, sparks, flashes, blood, burn marks, rain and ripples.
*
* Every particle is a picture on a little card that always faces the camera. All of one kind of
* blending share one draw: glowing things (fire, sparks, flashes) add light, everything else
* (smoke, blood, dust) covers what is behind it. Marks on the ground (burns, blood, ripples) lie
* flat and fade away.
*/
/** cells of the sheet, see FX_CELLS in tools/convert.ts */
var C = {
	smoke: [
		0,
		1,
		2
	],
	burst: 3,
	wisp: 4,
	flame: 5,
	bolt: 6,
	flare: 8,
	ring: 9,
	dot: 10,
	splat: [11, 12],
	burn: [13, 14]
};
var VERT = `
attribute vec3 iPos;
attribute vec4 iCol;
attribute vec3 iMisc;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  float c = cos(iMisc.y), s = sin(iMisc.y);
  vec2 p = mat2(c, -s, s, c) * position.xy * iMisc.x;
#ifdef FLAT
  vec4 mv = modelViewMatrix * vec4(iPos + vec3(p.x, 0.0, p.y), 1.0);
#else
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  mv.xy += p;
#endif
  gl_Position = projectionMatrix * mv;
  vec2 g = vec2(mod(iMisc.z, 4.0), floor(iMisc.z / 4.0));
  vUv = vec2((g.x + uv.x) / 4.0, 1.0 - (g.y + 1.0 - uv.y) / 4.0);
  vCol = iCol;
}`;
var FRAG = `
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * vCol.a;
  if (a < 0.004) discard;
#ifdef ADD
  gl_FragColor = vec4(vCol.rgb * t.rgb * a, 1.0);
#else
  gl_FragColor = vec4(vCol.rgb * t.rgb, a);
#endif
  #include <colorspace_fragment>
}`;
var Layer = class {
	max;
	list = [];
	mesh;
	pos;
	col;
	misc;
	geo;
	constructor(scene, map, max, mode, order) {
		this.max = max;
		const base = new THREE.PlaneGeometry(1, 1);
		const geo = new THREE.InstancedBufferGeometry();
		geo.index = base.index;
		geo.setAttribute("position", base.attributes.position);
		geo.setAttribute("uv", base.attributes.uv);
		this.pos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
		this.col = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
		this.misc = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
		for (const a of [
			this.pos,
			this.col,
			this.misc
		]) a.setUsage(THREE.DynamicDrawUsage);
		geo.setAttribute("iPos", this.pos);
		geo.setAttribute("iCol", this.col);
		geo.setAttribute("iMisc", this.misc);
		geo.instanceCount = 0;
		this.geo = geo;
		const mat = new THREE.ShaderMaterial({
			uniforms: { map: { value: map } },
			vertexShader: VERT,
			fragmentShader: FRAG,
			transparent: true,
			depthWrite: false,
			defines: mode === "add" ? { ADD: 1 } : mode === "flat" ? { FLAT: 1 } : {},
			blending: mode === "add" ? THREE.AdditiveBlending : THREE.NormalBlending,
			polygonOffset: mode === "flat",
			polygonOffsetFactor: -2,
			polygonOffsetUnits: -2
		});
		this.mesh = new THREE.Mesh(geo, mat);
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = order;
		scene.add(this.mesh);
	}
	add(p) {
		if (this.list.length >= this.max) this.list.shift();
		this.list.push(p);
	}
	update(dt) {
		const L = this.list;
		for (let i = L.length - 1; i >= 0; i--) {
			const p = L[i];
			p.life -= dt;
			if (p.life <= 0) {
				L[i] = L[L.length - 1];
				L.pop();
				continue;
			}
			const k = Math.max(0, 1 - p.drag * dt);
			p.vx *= k;
			p.vz *= k;
			p.vy = p.vy * k + p.g * dt;
			p.x += p.vx * dt;
			p.y += p.vy * dt;
			p.z += p.vz * dt;
			if (p.y < .05 && p.g < 0) {
				p.y = .05;
				p.vx = p.vy = p.vz = 0;
				if (p.stick) p.life = Math.min(p.life, .25);
			}
			p.rot += p.vr * dt;
		}
		const P = this.pos.array, Co = this.col.array, M = this.misc.array;
		for (let i = 0; i < L.length; i++) {
			const p = L[i];
			const t = 1 - p.life / p.max;
			const fade = Math.min(1, t * 8) * Math.min(1, (1 - t) * 2.2);
			P[i * 3] = p.x;
			P[i * 3 + 1] = p.y;
			P[i * 3 + 2] = p.z;
			Co[i * 4] = p.col.r;
			Co[i * 4 + 1] = p.col.g;
			Co[i * 4 + 2] = p.col.b;
			Co[i * 4 + 3] = p.a * fade;
			M[i * 3] = p.s0 + (p.s1 - p.s0) * t;
			M[i * 3 + 1] = p.rot;
			M[i * 3 + 2] = p.cell;
		}
		this.geo.instanceCount = L.length;
		for (const a of [
			this.pos,
			this.col,
			this.misc
		]) {
			a.clearUpdateRanges();
			a.addUpdateRange(0, L.length * a.itemSize);
			a.needsUpdate = true;
		}
	}
};
var pick = (a) => a[Math.floor(Math.random() * a.length)];
var col = (hex, jitter = 0) => {
	const c = new THREE.Color(hex);
	if (jitter) c.offsetHSL(0, 0, rand(-jitter, jitter));
	return c;
};
var Vfx = class {
	glow;
	soft;
	ground;
	/** rain: 0 none, 1 downpour */
	rain = 0;
	drops;
	dropMat;
	splashT = 0;
	constructor(scene) {
		const map = new THREE.TextureLoader().load(`./fx/sheet.webp`);
		map.colorSpace = THREE.SRGBColorSpace;
		this.ground = new Layer(scene, map, 160, "flat", 1);
		this.soft = new Layer(scene, map, 700, "normal", 5);
		this.glow = new Layer(scene, map, 700, "add", 6);
		const N = 4200, pos = new Float32Array(N * 6), seed = new Float32Array(N * 6);
		for (let i = 0; i < N; i++) {
			const x = rand(-30, 30), y = rand(0, 22), z = rand(-30, 30), s = rand(.85, 1.15);
			for (let e = 0; e < 2; e++) {
				pos.set([
					0,
					e,
					0
				], i * 6 + e * 3);
				seed.set([
					x,
					y,
					z
				].map((v, j) => j === 1 ? v : v), i * 6 + e * 3);
			}
			seed[i * 6 + 1] = y;
			seed[i * 6 + 4] = y;
			seed[i * 6] = seed[i * 6 + 3] = x + (s - 1) * .001;
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
		g.setAttribute("seed", new THREE.BufferAttribute(seed, 3));
		this.dropMat = new THREE.ShaderMaterial({
			uniforms: {
				uT: { value: 0 },
				uC: { value: new THREE.Vector3() },
				uA: { value: 0 }
			},
			vertexShader: `
        attribute vec3 seed;
        uniform float uT;
        uniform vec3 uC;
        uniform float uA;
        varying float vA;
        void main() {
          float y = mod(seed.y - uT * 19.0, 22.0);
          vec3 p = vec3(uC.x + seed.x, y, uC.z + seed.z);
          // a slanted streak; the top end is fainter
          p += position.y * vec3(0.12, 0.75, 0.05);
          vA = uA * (0.35 + 0.4 * (1.0 - position.y)) * smoothstep(0.0, 1.5, y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
			fragmentShader: `
        varying float vA;
        void main() { gl_FragColor = vec4(0.82, 0.88, 0.95, vA); }`,
			transparent: true,
			depthWrite: false
		});
		this.drops = new THREE.LineSegments(g, this.dropMat);
		this.drops.frustumCulled = false;
		this.drops.renderOrder = 7;
		this.drops.visible = false;
		scene.add(this.drops);
	}
	p(o) {
		const life = o.life ?? 1;
		return {
			vx: 0,
			vy: 0,
			vz: 0,
			g: 0,
			drag: 0,
			max: life,
			life,
			s0: 1,
			s1: 1,
			rot: rand(0, 6.28),
			vr: 0,
			a: 1,
			...o
		};
	}
	/** Rising, spreading smoke. */
	smoke(at, n, size = 1.4, dark = .45, life = 1.8) {
		for (let i = 0; i < n; i++) {
			const a = rand(0, 6.28), s = rand(.4, 1.6);
			this.soft.add(this.p({
				x: at.x + rand(-.3, .3),
				y: at.y + rand(0, .4),
				z: at.z + rand(-.3, .3),
				vx: Math.cos(a) * s,
				vy: rand(.8, 2),
				vz: Math.sin(a) * s,
				drag: 1.2,
				g: .4,
				life: life * rand(.7, 1.2),
				s0: size * .5,
				s1: size * rand(1.6, 2.4),
				vr: rand(-.6, .6),
				cell: pick(C.smoke),
				col: col(0xffffff).multiplyScalar(dark + rand(-.08, .08)),
				a: .75
			}));
		}
	}
	/** Ground dust kicked up: low, tan, quick. */
	dust(at, n = 4, size = 1) {
		for (let i = 0; i < n; i++) {
			const a = rand(0, 6.28), s = rand(1, 2.6);
			this.soft.add(this.p({
				x: at.x,
				y: .25,
				z: at.z,
				vx: Math.cos(a) * s,
				vy: rand(.3, 1),
				vz: Math.sin(a) * s,
				drag: 2.5,
				life: rand(.6, 1.1),
				s0: size * .5,
				s1: size * 1.8,
				vr: rand(-1, 1),
				cell: pick(C.smoke),
				col: col(0xcdb48c, .05),
				a: .6
			}));
		}
	}
	/** Bright flash and licks of flame. */
	fire(at, n, size = 1) {
		this.glow.add(this.p({
			x: at.x,
			y: at.y + .3,
			z: at.z,
			life: .18,
			s0: size * 2.2,
			s1: size * 3.4,
			cell: C.dot,
			col: col(0xffd27a),
			a: 1
		}));
		for (let i = 0; i < n; i++) {
			const a = rand(0, 6.28), s = rand(.5, 2.5) * size;
			this.glow.add(this.p({
				x: at.x + rand(-.2, .2),
				y: at.y + rand(0, .3),
				z: at.z + rand(-.2, .2),
				vx: Math.cos(a) * s,
				vy: rand(1.5, 3.5),
				vz: Math.sin(a) * s,
				drag: 2,
				g: 1.5,
				life: rand(.35, .7),
				s0: size * rand(.8, 1.3),
				s1: size * .3,
				vr: rand(-2, 2),
				cell: i % 3 ? C.burst : C.flame,
				col: col(i % 2 ? 0xff9a2a : 0xffc04a),
				a: .95
			}));
		}
	}
	/** Hot sparks that shoot out and fall. */
	sparks(at, n, speed = 6, hex = 0xffb347) {
		for (let i = 0; i < n; i++) {
			const a = rand(0, 6.28), s = rand(.4, 1) * speed;
			this.glow.add(this.p({
				x: at.x,
				y: at.y + .2,
				z: at.z,
				vx: Math.cos(a) * s,
				vy: rand(2, 6),
				vz: Math.sin(a) * s,
				g: -14,
				drag: .6,
				life: rand(.35, .8),
				s0: rand(.12, .22),
				s1: .05,
				cell: C.dot,
				col: col(hex),
				a: 1
			}));
		}
	}
	/** A burn mark left on the ground. */
	burn(x, z, size = 2) {
		this.ground.add(this.p({
			x,
			y: .03,
			z,
			life: 14,
			s0: size,
			s1: size * 1.05,
			cell: pick(C.burn),
			col: col(985864),
			a: .75
		}));
	}
	/** Blood: a spray of drops and a stain on the ground. */
	blood(at, n = 6, size = 1) {
		for (let i = 0; i < n; i++) {
			const a = rand(0, 6.28), s = rand(.8, 3) * size;
			this.soft.add(this.p({
				x: at.x,
				y: at.y,
				z: at.z,
				vx: Math.cos(a) * s,
				vy: rand(1, 3.5),
				vz: Math.sin(a) * s,
				g: -12,
				life: rand(.4, .8),
				s0: rand(.25, .45) * size,
				s1: rand(.3, .55) * size,
				cell: pick(C.splat),
				col: col(6949898, .05),
				a: .95,
				stick: true
			}));
		}
		this.ground.add(this.p({
			x: at.x + rand(-.3, .3),
			y: .035,
			z: at.z + rand(-.3, .3),
			life: 9,
			s0: .9 * size,
			s1: 1.5 * size,
			cell: pick(C.splat),
			col: col(4851718),
			a: .8
		}));
	}
	/** A cannon ball or boss landing: flash, fireball, sparks, smoke, dust and a burn mark. */
	explosion(at, big = 1) {
		this.glow.add(this.p({
			x: at.x,
			y: 1,
			z: at.z,
			life: .22,
			s0: 5 * big,
			s1: 8 * big,
			cell: C.dot,
			col: col(0xfff0c0),
			a: 1
		}));
		this.glow.add(this.p({
			x: at.x,
			y: .1,
			z: at.z,
			life: .5,
			s0: 1 * big,
			s1: 7 * big,
			cell: C.ring,
			col: col(0xffb060),
			a: .8
		}));
		this.fire(at, Math.round(14 * big), 1.3 * big);
		this.sparks(at, Math.round(22 * big), 9 * big);
		this.smoke(at.clone().setY(.6), Math.round(10 * big), 1.8 * big, .32, 2.6);
		this.dust(at, 6, 1.4 * big);
		this.burn(at.x, at.z, 2.4 * big);
	}
	/** Muzzle blast: a flash and a cloud of grey smoke. */
	muzzle(at) {
		this.glow.add(this.p({
			x: at.x,
			y: at.y,
			z: at.z,
			life: .12,
			s0: 1.8,
			s1: 2.6,
			cell: C.burst,
			col: col(0xffc060),
			a: 1
		}));
		this.smoke(at, 6, 1.2, .7, 1.6);
	}
	/** One gout of flamethrower fire along (dx, dz). */
	flame(at, dx, dz, speed) {
		for (let i = 0; i < 3; i++) {
			const s = speed * rand(.75, 1.1);
			this.glow.add(this.p({
				x: at.x,
				y: at.y,
				z: at.z,
				vx: dx * s + rand(-1.2, 1.2),
				vy: rand(-.3, 1.2),
				vz: dz * s + rand(-1.2, 1.2),
				drag: 1.4,
				g: 2.2,
				life: rand(.45, .65),
				s0: .35,
				s1: rand(1.6, 2.4),
				vr: rand(-3, 3),
				cell: i ? C.burst : C.flame,
				col: col(i === 2 ? 0xff5a1a : 0xffa030),
				a: .9
			}));
		}
		if (Math.random() < .35) this.smoke(at.clone().addScaledVector(new THREE.Vector3(dx, 0, dz), 3), 1, 1.2, .25, 1.2);
	}
	/** A glowing ember trailing behind a fire brick. */
	ember(at) {
		this.glow.add(this.p({
			x: at.x,
			y: at.y,
			z: at.z,
			vy: .6,
			life: .35,
			s0: .55,
			s1: .15,
			vr: 3,
			cell: C.burst,
			col: col(0xff8a2a),
			a: .85
		}));
	}
	/** Splash: a ring on the water and a few drops. */
	splash(x, z, size = 1) {
		this.ground.add(this.p({
			x,
			y: .05,
			z,
			life: .9,
			s0: .2 * size,
			s1: 2.2 * size,
			cell: C.ring,
			col: col(0xdfefff),
			a: .6
		}));
		for (let i = 0; i < 5; i++) {
			const a = rand(0, 6.28), s = rand(.5, 1.6) * size;
			this.soft.add(this.p({
				x,
				y: .1,
				z,
				vx: Math.cos(a) * s,
				vy: rand(2, 4) * size,
				vz: Math.sin(a) * s,
				g: -14,
				life: .5,
				s0: .12,
				s1: .06,
				cell: C.dot,
				col: col(0xe8f4ff),
				a: .8
			}));
		}
	}
	update(dt, t, cam, around) {
		this.glow.update(dt);
		this.soft.update(dt);
		this.ground.update(dt);
		this.drops.visible = this.rain > .02;
		if (!this.drops.visible) return;
		const u = this.dropMat.uniforms;
		u.uT.value = t;
		u.uC.value.set(around.x, 0, around.z);
		u.uA.value = this.rain;
		this.splashT += dt * this.rain * 70;
		while (this.splashT > 1) {
			this.splashT--;
			const x = around.x + rand(-18, 18), z = around.z + rand(-14, 14);
			this.ground.add(this.p({
				x,
				y: .04,
				z,
				life: .45,
				s0: .05,
				s1: rand(.35, .6),
				cell: C.ring,
				col: col(0xe6f0ff),
				a: .55
			}));
		}
	}
};
/**
* Water: two layers of ripples (three.js's water normal map) drifting in different directions,
* a mirror-like surface that reflects a painted sky, and stronger ripples in the rain.
*/
function waterMaterial(renderer) {
	const n = new THREE.TextureLoader().load(`./fx/water.jpg`);
	n.wrapS = n.wrapT = THREE.RepeatWrapping;
	n.repeat.set(2.5, 2.5);
	n.anisotropy = 4;
	const sky = new THREE.Scene();
	sky.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
		side: THREE.BackSide,
		vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
		fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y;
      vec3 c = h > 0.0 ? mix(vec3(0.78,0.9,0.98), vec3(0.3,0.55,0.85), pow(h, 0.6)) : mix(vec3(0.45,0.5,0.4), vec3(0.2,0.24,0.18), -h);
      gl_FragColor = vec4(c, 1.0); }`
	})));
	const pm = new THREE.PMREMGenerator(renderer);
	const env = pm.fromScene(sky, .02).texture;
	pm.dispose();
	const m = new THREE.MeshStandardMaterial({
		color: 1722982,
		roughness: .06,
		metalness: .1,
		envMap: env,
		envMapIntensity: 1.1,
		normalMap: n,
		normalScale: new THREE.Vector2(.3, .3),
		transparent: true,
		opacity: .93
	});
	const u = { uWT: { value: 0 } };
	m.onBeforeCompile = (sh) => {
		sh.uniforms.uWT = u.uWT;
		sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uWT;").replace("#include <normal_fragment_maps>", `#ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = texture2D( normalMap, vNormalMapUv + vec2( uWT * 0.021, uWT * 0.013 ) ).xyz * 2.0 - 1.0;
          vec3 mapN2 = texture2D( normalMap, vNormalMapUv * 1.6 + vec2( -uWT * 0.017, uWT * 0.024 ) ).xyz * 2.0 - 1.0;
          mapN = vec3( mapN.xy + mapN2.xy, mapN.z * mapN2.z );
          mapN.xy *= normalScale;
          normal = normalize( tbn * mapN );
        #endif`);
	};
	return {
		m,
		tick(t, rain) {
			u.uWT.value = t;
			const s = .3 + rain * .45;
			m.normalScale.set(s, s);
			m.roughness = .06 + rain * .14;
		}
	};
}
// src/game/hud.ts
var $$1 = (id) => document.getElementById(id);
/** On-screen panels: coins, current goal, fence health, banners, off-screen goal arrow. */
var Hud = class {
	coins = $$1("coin-n");
	coinBox = $$1("coins");
	qNum = $$1("q-num");
	level = $$1("level");
	stoneN = $$1("stone-n");
	reserveN = $$1("reserve-n");
	stoneKey = "";
	levelText = "";
	qText = $$1("q-text");
	qBar = $$1("q-bar");
	qFill = $$1("q-fill");
	quest = $$1("quest");
	fence = $$1("fence");
	upBtn = $$1("upgrade");
	upT = $$1("up-t");
	upC = $$1("up-c");
	upKey = "";
	onUpgrade = () => void 0;
	stockN = $$1("stock-n");
	stockKey = "";
	waveBox = $$1("wave");
	waveT = $$1("wave-t");
	waveS = $$1("wave-s");
	waveFill = $$1("wave-fill");
	waveKey = "";
	boss = $$1("boss");
	bossFill = $$1("boss-fill");
	fenceFill = $$1("fence-fill");
	banner = $$1("banner");
	edge = $$1("edge");
	flashEl = $$1("flash");
	shown = -1;
	qKey = "";
	bannerT = 0;
	story = $$1("story");
	storyT = 0;
	setCoins(n) {
		const v = Math.floor(n);
		if (v === this.shown) return;
		if (v > this.shown && this.shown >= 0) {
			this.coinBox.classList.remove("bump");
			this.coinBox.offsetWidth;
			this.coinBox.classList.add("bump");
		}
		this.shown = v;
		this.coins.textContent = v >= 1e4 ? `${(v / 1e3).toFixed(1)}k` : String(v);
	}
	setQuest(num, text, progress) {
		const key = `${num}|${text}`;
		if (key !== this.qKey) {
			this.qKey = key;
			this.qNum.textContent = String(num);
			this.qText.textContent = text;
			this.quest.classList.remove("new");
			this.quest.offsetWidth;
			this.quest.classList.add("new");
		}
		this.qBar.classList.toggle("hidden", progress === null);
		if (progress !== null) this.qFill.style.width = `${Math.round(progress * 100)}%`;
	}
	setStone(stock, reserve) {
		const r = reserve === null ? "no quarry yet" : reserve >= 1e4 ? `${Math.floor(reserve / 1e3)}k left` : `${Math.max(0, reserve).toLocaleString("en-US")} left`;
		const key = `${stock}|${r}`;
		if (key === this.stoneKey) return;
		this.stoneKey = key;
		this.stoneN.textContent = String(stock);
		this.reserveN.textContent = r;
	}
	/** The Upgrade button: what it upgrades and the price, or hidden. */
	setUpgrade(label, coins, iron, ok) {
		const key = label === null ? "" : `${label}|${coins}|${iron}|${ok}`;
		if (key === this.upKey) return;
		if (!this.upKey && key) this.upBtn.onclick = (e) => {
			e.stopPropagation();
			this.onUpgrade();
		};
		this.upKey = key;
		this.upBtn.classList.toggle("hidden", label === null);
		if (label === null) return;
		this.upT.textContent = label;
		this.upC.textContent = `${coins} coins` + (iron ? ` \u00b7 ${iron} iron` : "");
		this.upBtn.classList.toggle("short", !ok);
	}
	setStock(iron, spears, villagers = 0) {
		const key = `${iron}|${spears}|${villagers}`;
		if (key === this.stockKey) return;
		this.stockKey = key;
		this.stockN.textContent = `iron ${iron} \u00b7 spears ${spears}` + (villagers ? ` \u00b7 villagers ${villagers}` : "");
	}
	setLevel(text) {
		if (text === this.levelText) return;
		this.levelText = text;
		this.level.textContent = text;
	}
	/** Big panel at the bottom: the current wave and how much is left, or the countdown to the next. */
	setWave(title, sub, k, urgent) {
		const key = `${title}|${sub}|${urgent}`;
		if (key !== this.waveKey) {
			this.waveKey = key;
			this.waveT.textContent = title;
			this.waveS.textContent = sub;
			this.waveBox.classList.toggle("urgent", urgent);
		}
		this.waveFill.style.width = k === null ? "100%" : `${Math.round(k * 100)}%`;
	}
	setBoss(k) {
		this.boss.classList.toggle("hidden", k === null);
		if (k !== null) this.bossFill.style.width = `${Math.max(0, k) * 100}%`;
	}
	setFence(hp) {
		this.fence.classList.toggle("hidden", hp === null);
		if (hp !== null) {
			this.fenceFill.style.width = `${Math.max(0, hp)}%`;
			this.fence.classList.toggle("low", hp < 35);
		}
	}
	/** A story card at the bottom of the screen; it goes after a while or when tapped. */
	showStory(tag, title, text) {
		this.story.querySelector("small").textContent = tag;
		this.story.querySelector("h3").textContent = title;
		this.story.querySelector("p").textContent = text;
		this.story.classList.add("on");
		this.storyT = 9 + text.length / 22;
		this.story.querySelector("button").onclick = () => this.hideStory();
	}
	hideStory() {
		this.story.classList.remove("on");
		this.storyT = 0;
	}
	showBanner(title, sub = "", secs = 2.6) {
		this.banner.querySelector("h2").textContent = title;
		this.banner.querySelector("p").textContent = sub;
		this.banner.classList.remove("on");
		this.banner.offsetWidth;
		this.banner.classList.add("on");
		this.bannerT = secs;
	}
	tick(dt) {
		if (this.storyT > 0) {
			this.storyT -= dt;
			if (this.storyT <= 0) this.hideStory();
		}
		if (this.bannerT > 0) {
			this.bannerT -= dt;
			if (this.bannerT <= 0) this.banner.classList.remove("on");
		}
	}
	/** Arrow at the screen edge pointing at an off-screen goal. */
	setEdge(x, y, angle, show) {
		this.edge.classList.toggle("on", show);
		if (show) this.edge.style.transform = `translate(${x}px, ${y}px) rotate(${angle}rad)`;
	}
	flash() {
		this.flashEl.classList.remove("on");
		this.flashEl.offsetWidth;
		this.flashEl.classList.add("on");
	}
};
// src/game/cloud.ts
/**
* Player accounts and cloud saves on Supabase, talked to directly over HTTPS (no extra packages).
* The project address and its public key come from .env.local at build time:
*   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
* The public key is meant to ship in the page; the saves table's row-level security lets each
* player read and write only their own save.
*/
var URL_ = "";
var KEY = "";
var AUTH = "sf.auth";
var store = {
	get() {
		try {
			return JSON.parse(localStorage.getItem(AUTH) ?? "null");
		} catch {
			return null;
		}
	},
	set(s) {
		try {
			if (s) localStorage.setItem(AUTH, JSON.stringify(s));
			else localStorage.removeItem(AUTH);
		} catch {}
	}
};
/** Turn Supabase's error bodies into one short sentence for the player. */
function reason(body, fallback) {
	const m = String(body.error_description ?? body.msg ?? body.message ?? body.error ?? "");
	if (/invalid login/i.test(m)) return "That email and password do not match.";
	if (/already registered|already been registered/i.test(m)) return "There is already an account with that email. Sign in instead.";
	if (/not confirmed/i.test(m)) return "Confirm your email first: open the link we sent you.";
	if (/password/i.test(m) && /6|short|weak/i.test(m)) return "Use a password of at least 6 characters.";
	if (/rate|too many/i.test(m)) return "Too many tries. Wait a minute and try again.";
	return m || fallback;
}
var Cloud = class {
	s = store.get();
	pending = null;
	timer = 0;
	/** false when the build has no Supabase project configured: the game then plays offline only */
	get enabled() {
		return false;
	}
	get email() {
		return this.s?.email ?? null;
	}
	get signedIn() {
		return !!this.s;
	}
	async auth(path, body) {
		const r = await fetch(`${URL_}/auth/v1/${path}`, {
			method: "POST",
			headers: {
				apikey: KEY,
				"Content-Type": "application/json"
			},
			body: JSON.stringify(body)
		});
		const j = await r.json().catch(() => ({}));
		return {
			ok: r.ok,
			j
		};
	}
	keep(j) {
		const u = j.user;
		this.s = {
			access: String(j.access_token),
			refresh: String(j.refresh_token),
			expires: Date.now() + Number(j.expires_in ?? 3600) * 1e3,
			uid: u.id,
			email: u.email
		};
		store.set(this.s);
	}
	/** Create an account. Returns null when signed in, 'confirm' when an email link must be opened first, or an error. */
	async signUp(email, password) {
		const { ok, j } = await this.auth("signup", {
			email,
			password
		});
		if (!ok) return reason(j, "Could not create the account.");
		if (j.access_token) {
			this.keep(j);
			return null;
		}
		const ids = j.identities;
		if (Array.isArray(ids) && ids.length === 0) return "There is already an account with that email. Sign in instead.";
		return "confirm";
	}
	async signIn(email, password) {
		const { ok, j } = await this.auth("token?grant_type=password", {
			email,
			password
		});
		if (!ok) return reason(j, "Could not sign in.");
		this.keep(j);
		return null;
	}
	signOut() {
		const s = this.s;
		this.s = null;
		store.set(null);
		if (s) fetch(`${URL_}/auth/v1/logout`, {
			method: "POST",
			headers: {
				apikey: KEY,
				Authorization: `Bearer ${s.access}`
			}
		}).catch(() => void 0);
	}
	/** A valid access token, refreshed when close to expiry; null when signed out. */
	async token() {
		if (!this.s) return null;
		if (Date.now() < this.s.expires - 6e4) return this.s.access;
		const { ok, j } = await this.auth("token?grant_type=refresh_token", { refresh_token: this.s.refresh });
		if (!ok) {
			this.s = null;
			store.set(null);
			return null;
		}
		this.keep(j);
		return this.s.access;
	}
	async load() {
		const t = await this.token();
		if (!t || !this.s) return null;
		const r = await fetch(`${URL_}/rest/v1/saves?select=data,updated_at&user_id=eq.${encodeURIComponent(this.s.uid)}`, { headers: {
			apikey: KEY,
			Authorization: `Bearer ${t}`
		} });
		if (!r.ok) return null;
		const rows = await r.json();
		return rows[0] ? {
			data: rows[0].data,
			updated: Date.parse(rows[0].updated_at)
		} : null;
	}
	async put(data) {
		const t = await this.token();
		if (!t || !this.s) return false;
		return (await fetch(`${URL_}/rest/v1/saves?on_conflict=user_id`, {
			method: "POST",
			headers: {
				apikey: KEY,
				Authorization: `Bearer ${t}`,
				"Content-Type": "application/json",
				Prefer: "resolution=merge-duplicates,return=minimal"
			},
			body: JSON.stringify({
				user_id: this.s.uid,
				data,
				updated_at: (/* @__PURE__ */ new Date()).toISOString()
			})
		})).ok;
	}
	/** Save soon: at most every 15 seconds, so frequent game saves do not flood the server. */
	queue(data) {
		if (!this.enabled || !this.s) return;
		this.pending = data;
		if (this.timer) return;
		this.timer = window.setTimeout(() => this.flush(), 15e3);
	}
	/** Send any waiting save now (also when the page is hidden or closed). */
	flush() {
		if (this.timer) clearTimeout(this.timer);
		this.timer = 0;
		const d = this.pending;
		this.pending = null;
		if (d) this.put(d).catch(() => this.pending ??= d);
	}
	/** Upload right away (used after signing in, to keep a fort made before the account). */
	async uploadNow(data) {
		return this.put(data).catch(() => false);
	}
};
// src/game/items.ts
var coinGeo = new THREE.CylinderGeometry(.19, .19, .07, 18);
var MATS = {
	brick: brickMaterial(),
	fire: brickMaterial(0xffc08a, 0xff4a00, .55),
	coin: mat(0xffc83a, .28, .65, 6963712, .35),
	stone: stoneMaterial(),
	iron: mat(6965822, .45, .7),
	log: surface(new THREE.MeshStandardMaterial({
		color: 0xd8bfa0,
		roughness: .95
	}), "bark"),
	plank: surface(new THREE.MeshStandardMaterial({
		color: 0xf0d6b0,
		roughness: .8
	}), "plank"),
	crate: mat(0xb07a45, .85)
};
var endGrain = new THREE.MeshStandardMaterial({
	color: 0xd9b27a,
	roughness: .85
});
var logGeo = new THREE.CylinderGeometry(.15, .16, .95, 12).rotateZ(Math.PI / 2);
var plankGeo = rbox(1.05, .065, .24, .015);
function itemMesh(k) {
	if (k === "log" || k === "plank") {
		const m = new THREE.Mesh(k === "log" ? logGeo : plankGeo, k === "log" ? [
			MATS.log,
			endGrain,
			endGrain
		] : MATS.plank);
		m.castShadow = m.receiveShadow = true;
		return m;
	}
	const m = new THREE.Mesh(k === "coin" ? coinGeo : k === "stone" ? rbox(.42, .32, .38, .09) : k === "iron" ? rbox(.3, .24, .28, .08) : k === "crate" ? rbox(.7, .5, .55, .03) : rbox(.5, .24, .32, .05), MATS[k]);
	m.castShadow = true;
	m.receiveShadow = true;
	return m;
}
/**
* A stack of items: the player's arms, a pile on a pad, a thrower's ammo.
* Items belong to the stack as soon as they are reserved, even while still flying in,
* so two things can never fill the same slot.
*/
var Stack = class Stack {
	parent;
	cap;
	layout;
	items = [];
	constructor(parent, cap, layout) {
		this.parent = parent;
		this.cap = cap;
		this.layout = layout;
	}
	get count() {
		return this.items.length;
	}
	get room() {
		return this.cap - this.items.length;
	}
	/** Kind on top (what you would pick up next). */
	get top() {
		return this.items.length ? this.items[this.items.length - 1].k : null;
	}
	static v = new THREE.Vector3();
	slotWorld(i, out) {
		this.parent.updateWorldMatrix(true, false);
		return this.parent.localToWorld(this.layout(i, out));
	}
	/** Put an item straight in (no animation). */
	addNow(k, m = itemMesh(k)) {
		const e = {
			k,
			m,
			fly: false
		};
		this.items.push(e);
		this.place(e);
		return e;
	}
	/** Claim a slot for an item that will fly in; call land() when it arrives. */
	reserve(k, m) {
		const e = {
			k,
			m,
			fly: true
		};
		this.items.push(e);
		return e;
	}
	land(e) {
		if (!this.items.includes(e)) return false;
		e.fly = false;
		this.place(e);
		return true;
	}
	place(e) {
		const i = this.items.indexOf(e);
		this.parent.add(e.m);
		this.layout(i, e.m.position);
		e.m.rotation.set(0, i * .37 % .08 - .04, 0);
	}
	/** Take the top item if it is already in place. */
	pop(filter) {
		const e = this.items[this.items.length - 1];
		if (!e || e.fly || filter && !filter(e.k)) return null;
		this.items.pop();
		return e;
	}
	/** Re-place every landed item (after slots shift). */
	relayout() {
		for (let i = 0; i < this.items.length; i++) {
			const e = this.items[i];
			if (!e.fly) this.layout(i, e.m.position);
		}
	}
	clear() {
		for (const e of this.items) e.m.removeFromParent();
		this.items.length = 0;
	}
	static get tmp() {
		return Stack.v;
	}
};
/** 2 x 2 columns of bricks, growing upward (the tall towers on pads). */
function pileLayout(i, out) {
	const c = i % 4, l = Math.floor(i / 4);
	return out.set((c % 2 - .5) * .54, .19 + l * .25, (Math.floor(c / 2) - .5) * .36);
}
/** 3 x 3 columns of coins. */
function coinLayout(i, out) {
	const c = i % 9, l = Math.floor(i / 9);
	return out.set((c % 3 - 1) * .42, .1 + l * .075, (Math.floor(c / 3) - 1) * .42);
}
// src/game/weapons.ts
var WOOD = () => mat(0xa8713f, .78);
var WOOD_DARK = () => mat(7226918, .85);
var IRON = () => {
	const m = mat(3815478, .72, .65);
	m.name = "iron";
	m.envMapIntensity = .35;
	return m;
};
var LEATHER = () => {
	const m = mat(5978658, .65);
	m.name = "leather";
	return m;
};
/** Twisted hemp rope: strands wound at an angle, drawn once on a canvas. */
var ropeTex = null;
function ropeTexture() {
	if (ropeTex) return ropeTex;
	const c = document.createElement("canvas");
	c.width = c.height = 128;
	const x = c.getContext("2d");
	x.fillStyle = "#8a6e45";
	x.fillRect(0, 0, 128, 128);
	for (let i = -128; i < 256; i += 16) {
		const g = x.createLinearGradient(i, 0, i + 16, 0);
		g.addColorStop(0, "#4f3c22");
		g.addColorStop(.45, "#d8bf8c");
		g.addColorStop(.6, "#c2a571");
		g.addColorStop(1, "#4f3c22");
		x.save();
		x.translate(64, 64);
		x.rotate(Math.PI / 4);
		x.translate(-64, -64);
		x.fillStyle = g;
		x.fillRect(i, -64, 16, 256);
		x.restore();
	}
	for (let i = 0; i < 500; i++) {
		x.strokeStyle = `rgba(${Math.random() < .5 ? "255,240,200" : "40,28,14"},0.25)`;
		const px = Math.random() * 128, py = Math.random() * 128;
		x.beginPath();
		x.moveTo(px, py);
		x.lineTo(px + 4, py + 4);
		x.stroke();
	}
	ropeTex = new THREE.CanvasTexture(c);
	ropeTex.colorSpace = THREE.SRGBColorSpace;
	ropeTex.wrapS = ropeTex.wrapT = THREE.RepeatWrapping;
	ropeTex.anisotropy = 4;
	return ropeTex;
}
/** rope wound around a cylinder: `turns` strands around, `along` repeats down its length */
var ROPE = (turns = 4, along = 3) => {
	const t = ropeTexture().clone();
	t.repeat.set(turns, along);
	t.needsUpdate = true;
	const m = new THREE.MeshStandardMaterial({
		map: t,
		roughness: .95,
		bumpMap: t,
		bumpScale: 2
	});
	m.name = "rope";
	return m;
};
/** a round-headed iron bolt or rivet */
function rivet(parent, x, y, z, r = .035) {
	return part(new THREE.SphereGeometry(r, 8, 6), IRON(), x, y, z, parent);
}
/** an iron strap wrapped round a square beam of thickness t at a point along it */
function strap(parent, a, b, t, k) {
	const p = a.clone().lerp(b, k);
	const o = part(rbox(t + .03, .05, t + .03, .01), IRON(), 0, 0, 0, parent);
	o.position.copy(p);
	o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
	return o;
}
/** Spoked wooden wheel with an iron tyre, axle along X. */
function wheel(r, w, parent, x, y, z) {
	const g = new THREE.Group();
	g.position.set(x, y, z);
	const tyre = part(new THREE.CylinderGeometry(r + .012, r + .012, w * .85, 28, 1, true), IRON(), 0, 0, 0, g);
	tyre.material.side = THREE.DoubleSide;
	tyre.rotation.z = Math.PI / 2;
	for (let i = 0; i < 10; i++) {
		const a = i / 10 * Math.PI * 2;
		part(new THREE.SphereGeometry(.016, 6, 4), IRON(), 0, Math.cos(a) * (r + .012), Math.sin(a) * (r + .012), g);
	}
	const rim = part(new THREE.TorusGeometry(r - .045, .05, 6, 24), WOOD_DARK(), 0, 0, 0, g);
	rim.rotation.y = Math.PI / 2;
	rim.scale.z = 1.5;
	const hub = part(new THREE.CylinderGeometry(.1, .1, w, 10), IRON(), 0, 0, 0, g);
	hub.rotation.z = Math.PI / 2;
	for (let i = 0; i < 8; i++) {
		const s = part(rbox(.04, r * 2 - .12, .05, .01), WOOD(), 0, 0, 0, g);
		s.rotation.x = i / 8 * Math.PI;
	}
	parent.add(g);
	return g;
}
/** Beam between two points. */
function beam(a, b, t, m, parent) {
	const o = part(rbox(t, a.distanceTo(b), t, Math.min(.03, t / 3)), m, 0, 0, 0, parent);
	o.position.copy(a).add(b).multiplyScalar(.5);
	o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
	return o;
}
var V$2 = (x, y, z) => new THREE.Vector3(x, y, z);
/** Wheeled siege catapult: twisted-rope pivot, A-frame uprights, padded stop beam, sling bucket. */
function catapult() {
	const g = new THREE.Group();
	const wood = WOOD(), dark = WOOD_DARK(), iron = IRON();
	for (const x of [-.55, .55]) part(rbox(.16, .16, 2, .04), dark, x, .42, 0, g);
	for (const z of [
		-.85,
		0,
		.85
	]) part(rbox(1.26, .14, .14, .04), dark, 0, .42, z, g);
	for (const z of [-.7, .7]) {
		wheel(.36, .14, g, -.72, .36, z);
		wheel(.36, .14, g, .72, .36, z);
	}
	for (const x of [-.5, .5]) {
		for (const [a, b] of [[V$2(x, .45, .55), V$2(x, 1.75, -.25)], [V$2(x, .45, -.85), V$2(x, 1.75, -.25)]]) {
			beam(a, b, .13, wood, g);
			strap(g, a, b, .13, .12);
			strap(g, a, b, .13, .88);
		}
		for (const z of [
			-.85,
			0,
			.85
		]) {
			part(rbox(.2, .2, .02, .005), iron, x, .42, z + .08, g);
			rivet(g, x, .42, z + .1);
		}
	}
	part(rbox(1.15, .16, .16, .04), wood, 0, 1.72, -.25, g);
	part(new THREE.CylinderGeometry(.13, .13, .46, 12), LEATHER(), 0, 1.72, -.12, g).rotation.z = Math.PI / 2;
	for (const x of [-.2, .2]) part(new THREE.TorusGeometry(.135, .022, 6, 14), ROPE(6, 1), x, 1.72, -.12, g).rotation.y = Math.PI / 2;
	const bundle = part(new THREE.CylinderGeometry(.17, .17, 1, 16), ROPE(5, 6), 0, .62, .35, g);
	bundle.rotation.z = Math.PI / 2;
	for (const x of [-.42, .42]) {
		part(new THREE.CylinderGeometry(.21, .21, .08, 16), iron, x, .62, .35, g).rotation.z = Math.PI / 2;
		const bar = part(rbox(.05, .62, .05, .01), wood, x * 1.18, .62, .35, g);
		bar.rotation.x = .6;
	}
	const arm = new THREE.Group();
	arm.position.set(0, .62, .35);
	g.add(arm);
	part(rbox(.15, .15, 1.7, .04), wood, 0, 0, .78, arm);
	for (const z of [
		.3,
		.9,
		1.4
	]) {
		part(rbox(.18, .18, .06, .02), iron, 0, 0, z, arm);
		rivet(arm, .09, 0, z, .025);
		rivet(arm, -.09, 0, z, .025);
	}
	const cup = new THREE.Group();
	cup.position.set(0, .1, 1.6);
	arm.add(cup);
	const bowl = part(new THREE.CylinderGeometry(.3, .2, .18, 14, 1, true), dark, 0, .12, 0, cup);
	bowl.material.side = THREE.DoubleSide;
	part(new THREE.CylinderGeometry(.2, .2, .03, 14), dark, 0, .03, 0, cup);
	part(new THREE.TorusGeometry(.3, .02, 6, 20), iron, 0, .21, 0, cup).rotation.x = Math.PI / 2;
	for (let i = 0; i < 4; i++) {
		const s = part(rbox(.04, .2, .012, .004), iron, Math.cos(i * Math.PI / 2) * .26, .11, Math.sin(i * Math.PI / 2) * .26, cup);
		s.rotation.y = -(i * Math.PI) / 2 + Math.PI / 2;
	}
	arm.rotation.x = .12;
	return {
		group: g,
		muzzle: V$2(0, 2.3, -.6),
		pose: (s) => {
			arm.rotation.x = s > .7 ? .12 - (1 - (s - .7) / .3) * 2.2 : .12 - s / .7 * 2.08;
		}
	};
}
/** Giant crossbow on a turntable: curved bow arms, taut string, a loaded bolt. */
function ballista() {
	const g = new THREE.Group();
	const wood = WOOD(), dark = WOOD_DARK(), iron = IRON();
	const top0 = V$2(0, .92, 0);
	const feet = [
		0,
		1,
		2
	].map((i) => V$2(Math.sin(i / 3 * Math.PI * 2) * .85, 0, Math.cos(i / 3 * Math.PI * 2) * .85));
	for (const f of feet) {
		beam(f, top0, .13, dark, g);
		strap(g, f, top0, .13, .8);
		part(rbox(.22, .06, .22, .01), dark, f.x, .03, f.z, g);
	}
	for (let i = 0; i < 3; i++) beam(feet[i].clone().lerp(top0, .45), feet[(i + 1) % 3].clone().lerp(top0, .45), .07, wood, g);
	part(new THREE.CylinderGeometry(.2, .24, .18, 12), dark, 0, .86, 0, g);
	part(new THREE.CylinderGeometry(.33, .33, .06, 18), iron, 0, .95, 0, g);
	for (let i = 0; i < 8; i++) rivet(g, Math.cos(i / 8 * Math.PI * 2) * .28, .985, Math.sin(i / 8 * Math.PI * 2) * .28, .025);
	const top = new THREE.Group();
	top.position.y = 1.05;
	top.rotation.x = -.08;
	g.add(top);
	part(rbox(.22, .16, 2.1, .04), wood, 0, 0, .1, top);
	part(rbox(.06, .04, 2, .01), iron, 0, .09, .1, top);
	part(rbox(.62, .08, .3, .02), dark, 0, .24, -.72, top);
	part(rbox(.62, .08, .3, .02), dark, 0, -.2, -.72, top);
	for (const s of [-1, 1]) {
		part(new THREE.CylinderGeometry(.085, .085, .38, 14), ROPE(4, 3), s * .2, .02, -.72, top);
		part(new THREE.CylinderGeometry(.11, .11, .04, 14), iron, s * .2, .29, -.72, top);
		part(new THREE.CylinderGeometry(.11, .11, .04, 14), iron, s * .2, -.25, -.72, top);
		part(rbox(.06, .5, .32, .01), wood, s * .33, .02, -.72, top);
		const c = new THREE.CatmullRomCurve3([
			V$2(s * .2, .05, -.72),
			V$2(s * .55, .05, -.64),
			V$2(s * .82, .05, -.5),
			V$2(s * .96, .05, -.43)
		]);
		const arm = part(new THREE.TubeGeometry(c, 10, .045, 7), wood, 0, 0, 0, top);
		arm.castShadow = true;
		part(new THREE.SphereGeometry(.04, 8, 6), iron, s * .96, .05, -.43, top);
	}
	const slide = new THREE.Group();
	top.add(slide);
	const sMat = mat(0xe8dcc0, .9);
	const tipL = V$2(-.96, .05, -.43), tipR = V$2(.96, .05, -.43), nock = V$2(0, .1, .45);
	const sl = beam(tipL, nock, .025, sMat, slide);
	const sr = beam(tipR, nock, .025, sMat, slide);
	sl.userData.keep = sr.userData.keep = true;
	const bolt = new THREE.Group();
	bolt.position.set(0, .14, -.1);
	slide.add(bolt);
	part(new THREE.CylinderGeometry(.035, .035, 1.3, 8), mat(9199413, .7), 0, 0, 0, bolt).rotation.x = Math.PI / 2;
	const tip = part(new THREE.ConeGeometry(.07, .24, 8), iron, 0, 0, -.74, bolt);
	tip.rotation.x = -Math.PI / 2;
	for (let i = 0; i < 3; i++) part(rbox(.1, .012, .22, .003), mat(0xcbb48a, .85), 0, 0, .5, bolt).rotation.z = i * Math.PI / 3;
	const crank = new THREE.Group();
	crank.position.set(0, 0, 1.08);
	top.add(crank);
	part(new THREE.CylinderGeometry(.05, .05, .42, 10), dark, 0, 0, 0, crank).rotation.z = Math.PI / 2;
	for (const x of [-.22, .22]) for (let i = 0; i < 4; i++) {
		const sp = part(rbox(.035, .36, .035, .008), wood, x, 0, 0, crank);
		sp.rotation.x = i * Math.PI / 4;
	}
	return {
		group: g,
		muzzle: V$2(0, 1.2, -1),
		pose: (s, t) => {
			const k = s > .6 ? 0 : 1 - s / .6;
			const pull = k * .55;
			sl.scale.y = sr.scale.y = .7 + k * .3;
			slide.position.z = pull - .55;
			bolt.visible = s < .35;
			crank.rotation.x = t * (s > 0 ? 12 : 0);
		}
	};
}
/** Bronze-and-iron field cannon on a two-wheel carriage. */
/**
* The photo-scanned cast-iron cannon on its four-wheeled wooden carriage, up on a plank gun deck so
* it fires over the fence. It rolls back on its wheels when it fires.
*/
function realCannon(src) {
	const g = new THREE.Group();
	const deckH = .42;
	const planks = surface(new THREE.MeshStandardMaterial({
		color: 0xc9a27a,
		roughness: .9
	}), "plank");
	const post = WOOD_DARK();
	part(rbox(2.3, .12, 2.9, .02), planks, 0, .36, .15, g).receiveShadow = true;
	for (const [x, z] of [
		[-1.05, -1.2],
		[1.05, -1.2],
		[-1.05, 1.5],
		[1.05, 1.5]
	]) part(rbox(.16, deckH, .16, .02), post, x, deckH / 2 - .06, z, g);
	part(rbox(2.32, .14, .1, .02), post, 0, .31999999999999995, -1.36, g);
	const ramp = part(rbox(1.1, .07, 1, .02), planks, 0, deckH / 2 - .02, 2, g);
	ramp.rotation.x = -.42;
	const turret = new THREE.Group();
	turret.position.y = deckH;
	g.add(turret);
	const gun = src.clone(true);
	gun.rotation.y = Math.PI;
	const S = 1.3;
	gun.scale.setScalar(S);
	gun.position.z = .55;
	turret.add(gun);
	return {
		group: g,
		turret,
		muzzle: V$2(0, 1.226, .55 - 1.62 * S),
		pose: (s) => {
			const k = s > .85 ? (1 - s) / .15 : s / .85;
			gun.position.z = .55 + k * .42;
			gun.rotation.x = -k * .03;
		}
	};
}
function cannon() {
	if (props.cannon) return realCannon(props.cannon);
	const g = new THREE.Group();
	const dark = WOOD_DARK(), iron = mat(3093304, .38, .85), brass = mat(0xb8893a, .35, .8);
	for (const x of [-.3, .3]) {
		const c = part(rbox(.12, .42, 1.7, .04), dark, x, .55, .45, g);
		c.rotation.x = -.28;
	}
	part(rbox(.6, .12, .3, .03), dark, 0, .32, 1.15, g);
	const axle = part(new THREE.CylinderGeometry(.06, .06, 1.3, 8), iron, 0, .55, -.1, g);
	axle.rotation.z = Math.PI / 2;
	wheel(.55, .16, g, -.62, .55, -.1);
	wheel(.55, .16, g, .62, .55, -.1);
	const barrel = new THREE.Group();
	barrel.position.set(0, .95, 0);
	barrel.rotation.x = .32;
	g.add(barrel);
	const tube = part(new THREE.CylinderGeometry(.17, .25, 1.9, 18), iron, 0, 0, -.35, barrel);
	tube.rotation.x = Math.PI / 2;
	for (const [z, r] of [
		[-1.28, .21],
		[-.6, .22],
		[.2, .27]
	]) {
		const band = part(new THREE.TorusGeometry(r, .035, 6, 18), brass, 0, 0, z, barrel);
		band.castShadow = false;
	}
	const mouth = part(new THREE.CylinderGeometry(.11, .11, .06, 14), mat(723723, 1), 0, 0, -1.31, barrel);
	mouth.rotation.x = Math.PI / 2;
	part(new THREE.SphereGeometry(.26, 14, 10), iron, 0, 0, .62, barrel);
	part(new THREE.SphereGeometry(.09, 10, 8), iron, 0, 0, .92, barrel);
	const trun = part(new THREE.CylinderGeometry(.07, .07, .72, 10), iron, 0, 0, 0, barrel);
	trun.rotation.z = Math.PI / 2;
	for (const [x, z] of [
		[.75, .9],
		[.95, .9],
		[.85, 1.07]
	]) part(new THREE.SphereGeometry(.11, 10, 8), iron, x, .11, z, g);
	part(new THREE.SphereGeometry(.11, 10, 8), iron, .85, .27, .96, g);
	return {
		group: g,
		muzzle: V$2(0, 1.4, -1.35),
		pose: (s) => {
			const k = s > .8 ? (1 - s) / .2 : s / .8;
			barrel.position.z = k * .32;
			barrel.rotation.x = .32 + k * .08;
		}
	};
}
/** Flamethrower tower: fuel tanks, pressure gauge, swivelling nozzle with a pilot flame. */
function flamer() {
	const g = new THREE.Group();
	const steel = mat(7107710, .4, .7), dark = mat(3159355, .5, .6), red = mat(0xb3261e, .45, .3);
	part(rbox(1.5, .2, 1.5, .05), dark, 0, .1, 0, g);
	for (const x of [-.42, .42]) {
		part(new THREE.CylinderGeometry(.28, .28, 1.15, 16), red, x, .8, .38, g);
		part(new THREE.SphereGeometry(.28, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), red, x, 1.37, .38, g);
		for (const y of [.45, 1.15]) part(new THREE.TorusGeometry(.29, .025, 6, 18), steel, x, y, .38, g).rotation.x = Math.PI / 2;
		part(new THREE.CylinderGeometry(.05, .05, .16, 8), steel, x, 1.68, .38, g);
	}
	const gauge = part(new THREE.CylinderGeometry(.1, .1, .04, 16), mat(0xf1efe8, .4), 0, 1.25, .72, g);
	gauge.rotation.x = Math.PI / 2;
	part(new THREE.CylinderGeometry(.08, .1, 1.2, 10), steel, 0, .75, -.25, g);
	const head = new THREE.Group();
	head.position.set(0, 1.4, -.25);
	g.add(head);
	part(new THREE.SphereGeometry(.17, 12, 10), steel, 0, 0, 0, head);
	const pipe = part(new THREE.CylinderGeometry(.07, .09, .95, 12), dark, 0, -.05, -.48, head);
	pipe.rotation.x = Math.PI / 2 + .12;
	const nz = part(new THREE.CylinderGeometry(.11, .08, .16, 12), steel, 0, -.1, -.95, head);
	nz.rotation.x = Math.PI / 2;
	const pilot = part(new THREE.ConeGeometry(.06, .2, 8), mat(7321343, .3, 0, 2783999, 2.5), 0, -.02, -1.08, head);
	pilot.rotation.x = -Math.PI / 2;
	pilot.userData.keep = true;
	pilot.castShadow = false;
	const glow = new THREE.PointLight(0xff7a1a, 0, 6, 2);
	glow.position.set(0, -.1, -1.6);
	head.add(glow);
	return {
		group: g,
		muzzle: V$2(0, 1.3, -1.3),
		pose: (_s, t, firing) => {
			pilot.scale.setScalar(1 + Math.sin(t * 40) * .2);
			glow.intensity = firing ? 5 + Math.sin(t * 31) * 2 : 0;
			head.rotation.x = firing ? Math.sin(t * 9) * .04 : 0;
		}
	};
}
/** Wooden lookout tower with an archer on top who draws and looses arrows. */
function archer() {
	const g = new THREE.Group();
	const wood = WOOD(), dark = WOOD_DARK();
	for (const [x, z] of [
		[-.55, -.55],
		[.55, -.55],
		[-.55, .55],
		[.55, .55]
	]) part(rbox(.13, 1.85, .13, .03), dark, x, .92, z, g);
	for (const y of [.5, 1.2]) {
		beam(V$2(-.55, y, -.55), V$2(.55, y + .5, -.55), .07, wood, g);
		beam(V$2(-.55, y, .55), V$2(.55, y + .5, .55), .07, wood, g);
	}
	part(rbox(1.45, .12, 1.45, .03), wood, 0, 1.86, 0, g);
	for (const [x, z, w, d] of [
		[
			0,
			-.7,
			1.45,
			.06
		],
		[
			-.7,
			0,
			.06,
			1.45
		],
		[
			.7,
			0,
			.06,
			1.45
		]
	]) part(rbox(w, .08, d, .02), wood, x, 2.35, z, g);
	for (const [x, z] of [
		[-.7, -.7],
		[.7, -.7],
		[-.7, .7],
		[.7, .7]
	]) part(rbox(.08, .5, .08, .02), dark, x, 2.12, z, g);
	for (const x of [-.2, .2]) beam(V$2(x, 0, 1.05), V$2(x, 1.9, .62), .06, dark, g);
	for (let i = 1; i < 7; i++) {
		const k = i / 7;
		part(rbox(.42, .04, .04, .01), wood, 0, 1.9 * k, 1.05 - .43 * k, g);
	}
	const turret = new THREE.Group();
	turret.position.y = 1.92;
	g.add(turret);
	const rig = buildWorker(ARCHER);
	rig.root.rotation.y = Math.PI;
	rig.root.scale.setScalar(.95);
	turret.add(rig.root);
	if (rig.bone && rig.mix) return modelArcher(g, turret, rig, dark);
	part(new THREE.TorusGeometry(.45, .025, 6, 18, Math.PI * .9), dark, 0, -.3, .05, rig.elbowL).rotation.set(0, Math.PI / 2, Math.PI / 2 + Math.PI * .05);
	const quiver = part(new THREE.CylinderGeometry(.08, .07, .5, 10), mat(8014372, .8), .1, 1.35, -.2, rig.body);
	quiver.rotation.z = .3;
	rig.armL.rotation.set(-1.45, 0, .12);
	return {
		group: g,
		turret,
		muzzle: V$2(0, 1.45, -.6),
		pose: (s) => {
			const draw = s > .75 ? 0 : 1 - s / .75;
			rig.armR.rotation.x = -1.45 + draw * .1;
			rig.elbowR.rotation.x = -draw * 1.5;
			rig.armR.rotation.z = -.1;
		}
	};
}
/**
* The real (Mixamo) archer: there is no bow animation, so the arm bones are aimed by hand each frame.
* The left arm holds the bow out at the target; the right hand draws the string to the cheek and lets go.
* Directions are in the turret's space, where the archer faces -Z and his right side is +X.
*/
function modelArcher(g, turret, rig, wood) {
	const B = rig.bone;
	const bones = {
		spine: B("Spine2", "Spine1"),
		armL: B("LeftArm"),
		foreL: B("LeftForeArm"),
		handL: B("LeftHand"),
		armR: B("RightArm"),
		foreR: B("RightForeArm"),
		handR: B("RightHand"),
		head: B("Head")
	};
	const rest = /* @__PURE__ */ new Map();
	for (const b of Object.values(bones)) rest.set(b, b.quaternion.clone());
	const bow = new THREE.Group();
	const H = .46, D = .16;
	for (const sy of [1, -1]) {
		const c = new THREE.CubicBezierCurve3(V$2(0, 0, 0), V$2(0, sy * H * .5, .02), V$2(0, sy * H * .95, D * .8), V$2(0, sy * H, D));
		const limb = new THREE.Mesh(new THREE.TubeGeometry(c, 12, .017, 6), wood);
		limb.castShadow = true;
		bow.add(limb);
	}
	const grip = new THREE.Mesh(new THREE.CylinderGeometry(.024, .024, .11, 8), mat(3810324, .9));
	bow.add(grip);
	turret.add(bow);
	const tipA = new THREE.Vector3(), tipB = new THREE.Vector3();
	const strGeo = new THREE.BufferGeometry().setFromPoints([
		tipA,
		tipA,
		tipB
	]);
	const string = new THREE.Line(strGeo, new THREE.LineBasicMaterial({ color: 0xe8e2d0 }));
	string.frustumCulled = false;
	turret.add(string);
	const arrow = arrowMesh();
	arrow.scale.setScalar(.62);
	turret.add(arrow);
	const a = new THREE.Vector3(), b = new THREE.Vector3(), cur = new THREE.Vector3(), want = new THREE.Vector3();
	const q = new THREE.Quaternion(), pq = new THREE.Quaternion(), tq = new THREE.Quaternion();
	/** turn a bone so it points from itself to its child along dir (turret space) */
	const aim = (bone, child, dir) => {
		bone.updateWorldMatrix(true, true);
		bone.getWorldPosition(a);
		child.getWorldPosition(b);
		cur.subVectors(b, a).normalize();
		turret.getWorldQuaternion(tq);
		want.copy(dir).normalize().applyQuaternion(tq);
		q.setFromUnitVectors(cur, want);
		bone.getWorldQuaternion(pq);
		pq.premultiply(q);
		bone.parent.getWorldQuaternion(q);
		bone.quaternion.copy(q.invert().multiply(pq));
	};
	const loc = (o, out) => turret.worldToLocal(o.getWorldPosition(out));
	const dUpR = new THREE.Vector3(), dForeR = new THREE.Vector3();
	const handL = new THREE.Vector3(), handR = new THREE.Vector3(), cheek = new THREE.Vector3();
	return {
		group: g,
		turret,
		muzzle: V$2(0, 1.45, -.6),
		pose: (s) => {
			const draw = s > .75 ? 0 : 1 - s / .75;
			for (const [bn, r] of rest) bn.quaternion.copy(r);
			bones.spine.rotateY(.55);
			aim(bones.armL, bones.foreL, V$2(.12, .1, -1));
			aim(bones.foreL, bones.handL, V$2(.1, .1, -1));
			dUpR.set(.05, .05, -1).lerp(V$2(.55, .12, .85), draw);
			aim(bones.armR, bones.foreR, dUpR);
			loc(bones.head, cheek).add(V$2(.02, .03, -.06));
			loc(bones.foreR, a);
			dForeR.subVectors(cheek, a);
			dForeR.lerp(V$2(0, .05, -1), 1 - draw);
			aim(bones.foreR, bones.handR, dForeR);
			bones.head.rotateY(-.5);
			loc(bones.handL, handL);
			loc(bones.handR, handR);
			bow.position.copy(handL);
			tipA.set(handL.x, handL.y + H, handL.z + D);
			tipB.set(handL.x, handL.y - H, handL.z + D);
			const nock = draw > .05 ? handR : V$2(handL.x, handL.y, handL.z + D);
			const p = strGeo.attributes.position;
			p.setXYZ(0, tipA.x, tipA.y, tipA.z);
			p.setXYZ(1, nock.x, nock.y, nock.z);
			p.setXYZ(2, tipB.x, tipB.y, tipB.z);
			p.needsUpdate = true;
			arrow.visible = draw > .15;
			arrow.position.copy(nock).lerp(handL, .5);
			arrow.lookAt(turret.localToWorld(a.copy(nock).multiplyScalar(2).sub(handL)));
		}
	};
}
/** Arrow in flight (points along -Z). */
function arrowMesh() {
	const g = new THREE.Group();
	part(new THREE.CylinderGeometry(.018, .018, .8, 6), mat(0xc79a5a, .7), 0, 0, 0, g).rotation.x = Math.PI / 2;
	const tip = part(new THREE.ConeGeometry(.04, .12, 6), IRON(), 0, 0, -.45, g);
	tip.rotation.x = -Math.PI / 2;
	for (const s of [-1, 1]) part(rbox(.1, .01, .14, .004), mat(0xf2f2f2, .8), s * .04, 0, .34, g).rotation.z = s * .5;
	return g;
}
function buildWeapon(type) {
	const w = type === "archer" ? archer() : type === "catapult" ? catapult() : type === "ballista" ? ballista() : type === "cannon" ? cannon() : flamer();
	mergeByMaterial(w.group);
	return w;
}
/** Ballista bolt in flight (points along -Z). */
function boltMesh() {
	const g = new THREE.Group();
	part(new THREE.CylinderGeometry(.035, .035, 1.3, 8), mat(9199413, .7), 0, 0, 0, g).rotation.x = Math.PI / 2;
	const tip = part(new THREE.ConeGeometry(.07, .24, 8), IRON(), 0, 0, -.74, g);
	tip.rotation.x = -Math.PI / 2;
	for (let i = 0; i < 3; i++) part(rbox(.1, .012, .22, .003), mat(0xcbb48a, .85), 0, 0, .5, g).rotation.z = i * Math.PI / 3;
	return g;
}
var ballGeo = new THREE.SphereGeometry(.2, 14, 10);
function cannonBall(fire) {
	const m = new THREE.Mesh(ballGeo, fire ? mat(3809814, .5, .5, 0xff5a00, 1.6) : mat(2369323, .35, .85));
	m.castShadow = true;
	return m;
}
// src/game/pads.ts
/** Price tile on the ground: stand on it to pay. */
var BuyPad = class {
	id;
	title;
	cost;
	pos;
	group = new THREE.Group();
	paid = 0;
	tex;
	canvas;
	shownLeft = -1;
	fill;
	done = false;
	/** iron that must be in stock before coins are accepted */
	needIron = 0;
	constructor(id, title, cost, pos, scene) {
		this.id = id;
		this.title = title;
		this.cost = cost;
		this.pos = pos;
		this.tex = canvasTex(256, 256, () => void 0);
		this.canvas = this.tex.image;
		const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({
			map: this.tex,
			transparent: true,
			depthWrite: false
		}));
		plane.rotation.x = -Math.PI / 2;
		plane.position.y = .04;
		plane.renderOrder = 3;
		this.fill = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 1.62), new THREE.MeshBasicMaterial({
			color: 0xe8a33d,
			transparent: true,
			opacity: .4,
			depthWrite: false
		}));
		this.fill.rotation.x = -Math.PI / 2;
		this.fill.position.y = .03;
		this.fill.renderOrder = 2;
		this.group.add(this.fill, plane);
		this.group.position.copy(pos);
		this.group.visible = false;
		scene.add(this.group);
		this.draw();
	}
	get left() {
		return Math.max(0, this.cost - this.paid);
	}
	draw(force = false) {
		const left = this.left;
		if (!force && left === this.shownLeft) return;
		this.shownLeft = left;
		const c = this.canvas.getContext("2d");
		c.clearRect(0, 0, 256, 256);
		c.fillStyle = "rgba(14, 16, 20, 0.72)";
		roundRect(c, 10, 10, 236, 236, 18);
		c.fill();
		c.strokeStyle = "#e8a33d";
		c.lineWidth = 5;
		c.lineCap = "square";
		for (const [x, y, dx, dy] of [
			[
				18,
				18,
				1,
				1
			],
			[
				238,
				18,
				-1,
				1
			],
			[
				18,
				238,
				1,
				-1
			],
			[
				238,
				238,
				-1,
				-1
			]
		]) {
			c.beginPath();
			c.moveTo(x, y + dy * 34);
			c.lineTo(x, y);
			c.lineTo(x + dx * 34, y);
			c.stroke();
		}
		const F = "'Barlow Condensed', 'Arial Narrow', sans-serif";
		c.textAlign = "center";
		c.textBaseline = "middle";
		c.fillStyle = "#c9ced4";
		let fs = 30;
		c.font = `700 ${fs}px ${F}`;
		const title = this.title.toUpperCase();
		while (c.measureText(title).width > 200 && fs > 16) c.font = `700 ${--fs}px ${F}`;
		c.fillText(title, 128, 76);
		c.fillStyle = "rgba(255, 255, 255, 0.12)";
		c.fillRect(48, 104, 160, 2);
		c.font = `800 72px ${F}`;
		const txt = String(left);
		const cx = 128 - (c.measureText(txt).width + 40) / 2 + 13;
		c.fillStyle = "#d9a441";
		c.beginPath();
		c.arc(cx, 166, 13, 0, Math.PI * 2);
		c.fill();
		c.strokeStyle = "#b58224";
		c.lineWidth = 4;
		c.stroke();
		c.fillStyle = "#ffffff";
		c.textAlign = "left";
		c.fillText(txt, cx + 24, 170);
		this.tex.needsUpdate = true;
		const p = this.paid / this.cost;
		this.fill.scale.set(1, Math.max(.001, p), 1);
		this.fill.position.z = (1 - p) * .81;
	}
};
// src/game/game.ts
var V$1 = (x, z, y = 0) => new THREE.Vector3(x, y, z);
var tmp = new THREE.Vector3();
/** test runs (?debug) keep their own save so they never touch the real one */
var SAVE$1 = location.search.includes("debug") ? "sf.save.debug" : "sf.save";
var near$1 = (p, c, half = .95) => Math.abs(p.x - c.x) < half && Math.abs(p.z - c.z) < half;
/** A conveyor belt that carries items along a path to a catapult. */
var Belt$1 = class {
	pts;
	target;
	src;
	sink;
	group = new THREE.Group();
	items = [];
	lens = [];
	total = 0;
	active = false;
	speed = 5.2;
	cap = 60;
	constructor(pts, target, src, tex, sink) {
		this.pts = pts;
		this.target = target;
		this.src = src;
		this.sink = sink;
		const belt = new THREE.MeshStandardMaterial({
			map: tex,
			roughness: .75
		});
		const steel = mat(6120299, .45, .7), guard = mat(0xe0a21c, .5, .3), roller = mat(0xa9b0b8, .3, .85), foot = mat(3356477, .7, .5);
		for (let i = 0; i < pts.length - 1; i++) {
			const a = pts[i], b = pts[i + 1];
			const len = a.distanceTo(b);
			this.lens.push(len);
			this.total += len;
			const mid = a.clone().add(b).multiplyScalar(.5);
			const yaw = Math.atan2(b.x - a.x, b.z - a.z);
			const seg = new THREE.Group();
			seg.position.set(mid.x, 0, mid.z);
			seg.rotation.y = yaw;
			this.group.add(seg);
			const base = new THREE.Mesh(rbox(.66, .1, len + .66, .02), steel);
			base.position.y = .09;
			base.receiveShadow = true;
			seg.add(base);
			const g = new THREE.PlaneGeometry(.56, len + .6);
			const uv = g.getAttribute("uv");
			for (let j = 0; j < uv.count; j++) uv.setY(j, uv.getY(j) * (len + .6) * 1.4);
			const top = new THREE.Mesh(g, belt);
			top.rotation.x = -Math.PI / 2;
			top.rotation.z = Math.PI;
			top.position.y = .165;
			top.receiveShadow = true;
			seg.add(top);
			for (const sd of [-1, 1]) {
				const ch = new THREE.Mesh(rbox(.05, .2, len + .7, .01), steel);
				ch.position.set(sd * .33, .12, 0);
				ch.castShadow = true;
				seg.add(ch);
				const lip = new THREE.Mesh(rbox(.09, .04, len + .7, .01), guard);
				lip.position.set(sd * .33, .235, 0);
				seg.add(lip);
			}
			const ends = [], feet = [];
			for (let d = -len / 2; d <= len / 2 + .001; d += .5) for (const sd of [-1, 1]) ends.push(new THREE.CylinderGeometry(.035, .035, .03, 8).rotateZ(Math.PI / 2).translate(sd * .37, .14, d));
			for (let d = -len / 2; d <= len / 2 + .001; d += 1.5) for (const sd of [-1, 1]) feet.push(rbox(.14, .05, .18, .01).translate(sd * .36, .025, d));
			seg.add(new THREE.Mesh(mergeGeometries(ends), roller), new THREE.Mesh(mergeGeometries(feet), foot));
		}
		for (const [p, q] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
			const yaw = Math.atan2(p.x - q.x, p.z - q.z);
			const dr = new THREE.Mesh(new THREE.CylinderGeometry(.11, .11, .6, 14), roller);
			dr.rotation.set(0, yaw, Math.PI / 2, "YXZ");
			dr.position.set(p.x + Math.sin(yaw) * .3, .12, p.z + Math.cos(yaw) * .3);
			this.group.add(dr);
		}
		const yaw0 = Math.atan2(pts[1].x - pts[0].x, pts[1].z - pts[0].z);
		const motor = new THREE.Mesh(rbox(.26, .26, .34, .04), mat(3108822, .5, .3));
		motor.position.set(pts[0].x + Math.cos(yaw0) * .5, .15, pts[0].z - Math.sin(yaw0) * .5);
		motor.rotation.y = yaw0;
		motor.castShadow = true;
		this.group.add(motor);
		this.group.visible = false;
	}
	pointAt(s, out) {
		let d = s;
		for (let i = 0; i < this.lens.length; i++) {
			if (d <= this.lens[i] || i === this.lens.length - 1) return out.lerpVectors(this.pts[i], this.pts[i + 1], clamp(d / this.lens[i], 0, 1));
			d -= this.lens[i];
		}
		return out.copy(this.pts[this.pts.length - 1]);
	}
	canAccept() {
		return this.active && this.items.length < this.cap && (this.items.length === 0 || this.items[this.items.length - 1].s > .52);
	}
	push(k, m) {
		this.items.push({
			k,
			m,
			s: 0
		});
	}
	/** Drop an item on part-way along (items stay ordered, front first). */
	pushAt(k, m, s) {
		let i = 0;
		while (i < this.items.length && this.items[i].s > s) i++;
		this.items.splice(i, 0, {
			k,
			m,
			s
		});
	}
	update(dt, game) {
		for (let i = 0; i < this.items.length; i++) {
			const it = this.items[i];
			const max = i === 0 ? this.total : this.items[i - 1].s - .5;
			it.s = Math.min(Math.max(it.s, Math.min(it.s + this.speed * dt, max)), this.total);
			this.pointAt(it.s, it.m.position);
			it.m.position.y = .3;
			const a = this.pointAt(Math.min(this.total, it.s + .05), tmp);
			it.m.rotation.set(0, Math.atan2(a.x - it.m.position.x, a.z - it.m.position.z) + Math.PI / 2, 0);
		}
		const first = this.items[0];
		if (!first || first.s < this.total - .001) return;
		if (this.sink) {
			if (this.sink(first.k, first.m)) this.items.shift();
		} else if (this.target && this.target.pile.room > 0) {
			this.items.shift();
			game.hop(first.m, this.target.pile, first.k, .18, .8);
		}
	}
};
var WSPEC = {
	catapult: {
		rate: .36,
		range: 30
	},
	archer: {
		rate: .5,
		range: 24
	},
	ballista: {
		rate: .34,
		range: 32
	},
	cannon: {
		rate: 1.25,
		range: 34
	},
	flamer: {
		rate: 0,
		range: 8.5
	}
};
var WNAME = {
	catapult: "Catapult",
	ballista: "Ballista",
	cannon: "Cannon",
	flamer: "Flamethrower",
	archer: "Archer tower"
};
/** Coins for the next upgrade level, times the current level. */
var UP_BASE = {
	catapult: 60,
	archer: 50,
	ballista: 110,
	cannon: 150,
	flamer: 150
};
/** A weapon on the fence line: takes bricks from its pad as ammo and fires into the horde. */
var Thrower = class {
	id;
	type;
	pos;
	padPos;
	model;
	pad = buildPad("in");
	pile;
	active = false;
	cool = 0;
	swing = 0;
	aim = 0;
	/** flamethrower: seconds of fuel left, and whether it is burning a fire brick */
	fuel = 0;
	hot = false;
	firing = false;
	/** upgrade level 1-5: harder hits, faster reload, longer reach */
	lvl = 1;
	up;
	badge = null;
	get range() {
		return WSPEC[this.type].range + (this.lvl - 1) * (this.type === "flamer" ? .8 : 2);
	}
	get power() {
		return 1 + (this.lvl - 1) * .4;
	}
	constructor(id, type, pos, padPos, scene) {
		this.id = id;
		this.type = type;
		this.pos = pos;
		this.padPos = padPos;
		this.model = buildWeapon(type);
		this.model.group.position.copy(pos);
		this.pad.position.copy(padPos);
		this.pile = new Stack(this.pad, 48, pileLayout);
		scene.add(this.model.group, this.pad);
		this.model.group.visible = this.pad.visible = false;
	}
	update(dt, game) {
		this.cool -= dt;
		this.swing = Math.max(0, this.swing - dt * (this.type === "cannon" ? 1.6 : this.type === "archer" ? 2.4 : 4.2));
		this.model.pose(this.swing, game.time, this.firing);
		const aimer = this.model.turret ?? this.model.group;
		aimer.rotation.y = dampAngle(aimer.rotation.y, this.aim, 9, dt);
		if (this.type === "flamer") return this.flame(dt, game);
		const free = this.type === "archer";
		if (this.cool > 0 || !free && this.pile.count === 0) return;
		const t = game.horde.pickTarget(this.pos.x, this.pos.z, this.range);
		if (!t) return;
		const e = free ? {
			k: "brick",
			m: null
		} : this.pile.pop();
		if (!e) return;
		this.aim = Math.atan2(-(t.x - this.pos.x), -(t.z - this.pos.z));
		this.swing = 1;
		this.cool = WSPEC[this.type].rate * game.reloadK * (1 - (this.lvl - 1) * .1);
		if (free && game.spears <= 0) this.cool *= 1.7;
		game.launch(e.k, e.m, this, t);
	}
	flame(dt, game) {
		if (this.fuel <= 0) {
			const e = this.pile.pop();
			if (e) {
				e.m.removeFromParent();
				this.fuel = e.k === "fire" ? 4 : 2.2;
				this.hot = e.k === "fire";
			}
		}
		const t = this.fuel > 0 ? game.horde.pickTarget(this.pos.x, this.pos.z, this.range) : null;
		this.firing = !!t;
		if (!t) return;
		this.aim = Math.atan2(-(t.x - this.pos.x), -(t.z - this.pos.z));
		this.fuel -= dt;
		game.spray(this, dt);
	}
};
/** Machine that makes bricks: onto its belts first, onto its pile when the belts are full. */
var Press = class {
	pos;
	padPos;
	active;
	model = buildPress();
	pad = buildPad("out");
	pile;
	belts = [];
	warn = buildWarnSign();
	t = 0;
	interval = .5;
	rr = 0;
	made = 0;
	cuts = 0;
	constructor(pos, padPos, scene, active = true) {
		this.pos = pos;
		this.padPos = padPos;
		this.active = active;
		this.model.group.position.copy(pos);
		this.pad.position.copy(padPos);
		this.pile = new Stack(this.pad, 64, pileLayout);
		this.warn.visible = false;
		scene.add(this.model.group, this.pad, this.warn);
		this.model.group.visible = this.pad.visible = active;
	}
	update(dt, game) {
		this.t += dt;
		const k = this.t / this.interval;
		this.model.piston.position.y = 1.75 - Math.max(0, Math.sin(Math.min(1, k) * Math.PI)) * .35;
		const full = this.pile.room === 0 && !this.belts.some((b) => b.canAccept()) || this.cuts === 0 && game.stone < 1;
		this.warn.visible = full;
		if (full) this.warn.position.set(this.padPos.x, .19 + Math.ceil(this.pile.count / 4) * .25 + .9 + Math.sin(game.time * 5) * .12, this.padPos.z);
		this.model.lamp.material.emissive.setHex(full ? 0xff2a1a : 1769306);
		if (this.t < this.interval) return;
		if (full) {
			this.t = this.interval;
			return;
		}
		this.t = 0;
		if (this.cuts === 0) {
			game.stone--;
			this.cuts = 3;
		}
		this.cuts--;
		const m = itemMesh("brick");
		this.made++;
		const toPile = this.made % 3 === 0 && this.pile.room > 0;
		for (let i = 0; i < (toPile ? 0 : this.belts.length); i++) {
			const b = this.belts[(this.rr + i) % this.belts.length];
			if (b.canAccept()) {
				this.rr = (this.rr + i + 1) % this.belts.length;
				game.scene.add(m);
				b.push("brick", m);
				b.pointAt(0, m.position);
				m.position.y = .3;
				return;
			}
		}
		game.scene.add(m);
		m.position.set(this.pos.x + 1.1, .9, this.pos.z);
		game.hop(m, this.pile, "brick", .3, 1.2);
		game.fx.emit(V$1(this.pos.x, this.pos.z, 2.6), 0xd9c7a8, 2, 1.2, .8, 1.4, 2, 2.5);
	}
};
/** Kiln: red bricks in, fire bricks out. */
var Furnace = class {
	pos;
	inPos;
	outPos;
	model = buildFurnace();
	inPad = buildPad("in");
	outPad = buildPad("fire");
	input;
	output;
	belts = [];
	active = false;
	t = 0;
	interval = .3;
	rr = 0;
	constructor(pos, inPos, outPos, scene) {
		this.pos = pos;
		this.inPos = inPos;
		this.outPos = outPos;
		this.model.group.position.copy(pos);
		this.model.group.rotation.y = 0;
		this.inPad.position.copy(inPos);
		this.outPad.position.copy(outPos);
		this.input = new Stack(this.inPad, 48, pileLayout);
		this.output = new Stack(this.outPad, 64, pileLayout);
		scene.add(this.model.group, this.inPad, this.outPad);
		this.model.group.visible = this.inPad.visible = this.outPad.visible = false;
	}
	update(dt, game) {
		this.model.light.intensity = 5 + Math.sin(game.time * 9) * 1.2 + (this.input.count ? 3 : 0);
		if (Math.random() < dt * 3) game.fx.emit(V$1(this.pos.x + .45, this.pos.z - .3, 3.5), 9079434, 1, .6, 1.6, 2.2, 1.5, 1.5);
		this.t += dt;
		if (this.t < this.interval || this.input.count === 0) return;
		const e = this.input.pop();
		if (!e) return;
		this.t = 0;
		e.m.removeFromParent();
		game.stats.baked++;
		const m = itemMesh("fire");
		for (let i = 0; i < this.belts.length; i++) {
			const b = this.belts[(this.rr + i) % this.belts.length];
			if (b.canAccept()) {
				this.rr = (this.rr + i + 1) % this.belts.length;
				game.scene.add(m);
				b.push("fire", m);
				b.pointAt(0, m.position);
				return;
			}
		}
		if (this.output.room > 0) {
			game.scene.add(m);
			m.position.set(this.pos.x + 1, 1, this.pos.z);
			game.hop(m, this.output, "fire", .3, 1.2);
		} else {
			this.input.addNow("brick", e.m);
			game.stats.baked--;
		}
	}
};
/** Where the coins from killed zombies land, inside the fence. */
var CoinPad = class {
	pos;
	pad = buildPad("coin");
	value = 0;
	stack;
	active = false;
	constructor(pos, scene) {
		this.pos = pos;
		this.pad.position.copy(pos);
		this.stack = new Stack(this.pad, 81, coinLayout);
		scene.add(this.pad);
		this.pad.visible = false;
	}
	add(v, m) {
		this.value += v;
		if (this.stack.count < 81) this.stack.addNow("coin", m);
		else m.removeFromParent();
	}
};
var Game = class Game {
	scene = new THREE.Scene();
	camera = new THREE.PerspectiveCamera(45, 1, .5, 220);
	renderer;
	world;
	horde;
	input;
	sfx = new Sfx();
	hud = new Hud();
	/** player account and cloud saves (does nothing when no project is configured or nobody is signed in) */
	cloud = new Cloud();
	fx;
	/** survivors brought in: they live in the yard and earn coins */
	villagers = 0;
	folk = [];
	/** a survivor out by the quarry, waiting to be fetched, then following you in */
	survivor = null;
	rescues = 0;
	folkPay = 0;
	scoutPost = null;
	scoutSaid = false;
	/** picture effects: smoke, fire, blood, rain */
	vfx;
	water;
	/** 0 clear .. 1 storm, easing toward stormTo */
	storm = 0;
	stormTo = 0;
	flash = 0;
	hemi;
	skyClear = new THREE.Color(9425138);
	skyStorm = new THREE.Color(5661292);
	time = 0;
	running = false;
	rig = buildWorker();
	pos = V$1(0, 0);
	vel = new THREE.Vector3();
	yaw = Math.PI;
	carry;
	sway = 0;
	walk = 0;
	invuln = 0;
	wallet = 25;
	stats = {
		delivered: 0,
		collected: 0,
		baked: 0,
		kills: 0
	};
	fenceRefreshT = 0;
	helpers;
	helperSpeed = 3.4;
	/** stone in the fort's store, waiting for the presses */
	stone = 40;
	/** iron ore from the quarry: needed for the higher weapon upgrades */
	iron = 0;
	/** logs from the lumber camp, and spears made from them for the archers */
	wood = 0;
	spears = 0;
	stoneUse = 0;
	lumberOn = false;
	sawT = 0;
	cutters = [];
	/** stone still in the ground at the quarry */
	reserve = 1e4;
	quarryOn = false;
	/** quarry size: 0 = 10,000, 1 = +100,000, 2 = +1,000,000 */
	digTier = 0;
	pickK = .75;
	miners = [];
	qbelt;
	dig;
	/** attack waves */
	wave = 0;
	/** which walls this wave attacks: 0 north, 1 west, 2 east */
	waveSides = [0];
	eastTower;
	waveLeft = 0;
	inWave = false;
	calm = 10;
	waveSize = 1;
	waveT = 0;
	bossZ = null;
	upT = null;
	lastTick = 0;
	bossCleared = false;
	emptyWarned = false;
	presses;
	/** weapon upgrades */
	powerK = 1;
	reloadK = 1;
	/** damage per second the fence spikes do to anything leaning on them */
	spikeDps = 0;
	bossLive = false;
	shake = 0;
	repair;
	press;
	furnace;
	throwers;
	belts;
	coinPads;
	quests;
	qi = 0;
	doneIds = /* @__PURE__ */ new Set();
	bought = 0;
	flyers = [];
	shots = [];
	pops = [];
	xferT = 0;
	pendingBuys = [];
	spawnAcc = 0;
	saveT = 0;
	marker = buildGoalArrow();
	light;
	beltTex;
	camTarget = new THREE.Vector3();
	constructor(canvas) {
		const r = new THREE.WebGLRenderer({
			canvas,
			antialias: true,
			powerPreference: "high-performance"
		});
		r.setPixelRatio(Math.min(devicePixelRatio, 2));
		r.shadowMap.enabled = true;
		r.shadowMap.type = THREE.PCFShadowMap;
		r.toneMapping = THREE.ACESFilmicToneMapping;
		r.toneMappingExposure = 1.05;
		this.renderer = r;
		const s = this.scene;
		s.background = new THREE.Color(9425138);
		s.fog = new THREE.Fog(9425138, 55, 120);
		this.hemi = new THREE.HemisphereLight(0xe8f6ff, 9075285, 1.55);
		s.add(this.hemi);
		const sun = new THREE.DirectionalLight(0xfff1d6, 2.5);
		sun.position.set(-9, 20, 8);
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		sun.shadow.camera.left = sun.shadow.camera.bottom = -26;
		sun.shadow.camera.right = sun.shadow.camera.top = 26;
		sun.shadow.camera.near = 1;
		sun.shadow.camera.far = 70;
		sun.shadow.bias = -6e-4;
		sun.shadow.normalBias = .03;
		s.add(sun, sun.target);
		this.light = sun;
		this.world = new World(s);
		this.horde = new Horde(s);
		this.fx = new Fx(s);
		this.vfx = new Vfx(s);
		this.water = waterMaterial(r);
		this.world.pond.material = this.water.m;
		this.hud.onUpgrade = () => this.tryUpgrade();
		this.input = new Input(canvas, document.getElementById("joy"), document.getElementById("knob"));
		s.add(this.rig.root);
		this.rig.root.traverse((o) => o.castShadow = true);
		this.carry = new Stack(this.rig.carry, 12, (i, out) => out.set(this.sway * i * i * .0035, i * .25 + .12, -Math.abs(this.sway) * i * i * .002));
		this.beltTex = canvasTex(64, 64, (c) => {
			c.fillStyle = "#26282c";
			c.fillRect(0, 0, 64, 64);
			for (let i = 0; i < 160; i++) {
				c.fillStyle = Math.random() < .5 ? "#2e3136" : "#1f2124";
				c.fillRect(Math.random() * 64, Math.random() * 64, 2, 1);
			}
			c.fillStyle = "#3a3d43";
			c.fillRect(0, 26, 64, 9);
			c.fillStyle = "#4a4e55";
			c.fillRect(0, 26, 64, 2);
			c.fillStyle = "#17181a";
			c.fillRect(0, 35, 64, 2);
		});
		this.beltTex.wrapS = this.beltTex.wrapT = THREE.RepeatWrapping;
		this.press = new Press(V$1(-6.2, 2.2), V$1(-3.55, 2.2), s);
		const press2 = new Press(V$1(27, 2.2), V$1(29.65, 2.2), s, false);
		const press3 = new Press(V$1(43, 2.2), V$1(45.65, 2.2), s, false);
		press2.interval = press3.interval = .32;
		this.presses = [
			this.press,
			press2,
			press3
		];
		const W = (id, type, x) => new Thrower(id, type, V$1(x, -10.5), V$1(x, -8.3), s);
		const t1 = W("t1", "catapult", -4.5), t2 = W("t2", "catapult", 4.5), t3 = W("t3", "catapult", 13.5), t4 = W("t4", "ballista", 20.2);
		const t5 = W("t5", "cannon", 29.5), t6 = W("t6", "ballista", 36.5), t7 = W("t7", "flamer", 45.5), t8 = W("t8", "cannon", 52.5);
		const A = (id, x) => new Thrower(id, "archer", V$1(x, -11), V$1(x, -9), s);
		const tw = new Thrower("tw", "archer", V$1(-7.9, -3.4), V$1(-7.9, -5.6), s);
		const te = new Thrower("te", "archer", V$1(23.9, -3.4), V$1(23.9, -5.6), s);
		this.throwers = [
			t1,
			t2,
			t3,
			t4,
			t5,
			t6,
			t7,
			t8,
			A("a1", -7.6),
			A("a2", 0),
			A("a3", 11),
			A("a4", 23.6),
			A("a5", 33),
			A("a6", 49),
			tw,
			te
		];
		this.eastTower = te;
		for (const t of this.throwers) {
			const at = t.type === "archer" ? V$1(t.pos.x, -6.9) : V$1(t.pos.x + 2, -8.3);
			t.up = new BuyPad("up-" + t.id, "UPGRADE", 1, at, s);
			this.priceUp(t);
		}
		this.furnace = new Furnace(V$1(19.4, 2.6), V$1(16.75, 2.6), V$1(22.2, 2.6), s);
		const p1 = this.press, f = this.furnace, tx = this.beltTex;
		this.belts = [
			new Belt$1([
				V$1(-6.2, 1),
				V$1(-6.2, -8.3),
				V$1(-5.45, -8.3)
			], t1, p1, tx),
			new Belt$1([
				V$1(-5.35, 1),
				V$1(-5.35, -1.6),
				V$1(4.5, -1.6),
				V$1(4.5, -7.35)
			], t2, p1, tx),
			new Belt$1([
				V$1(19, 1.3),
				V$1(19, -2),
				V$1(13.5, -2),
				V$1(13.5, -7.35)
			], t3, f, tx),
			new Belt$1([V$1(20.2, 1.3), V$1(20.2, -7.35)], t4, f, tx),
			new Belt$1([
				V$1(27, 1),
				V$1(27, -8.3),
				V$1(28.55, -8.3)
			], t5, press2, tx),
			new Belt$1([
				V$1(27.85, 1),
				V$1(27.85, -1.6),
				V$1(36.5, -1.6),
				V$1(36.5, -7.35)
			], t6, press2, tx),
			new Belt$1([
				V$1(43, 1),
				V$1(43, -8.3),
				V$1(44.55, -8.3)
			], t7, press3, tx),
			new Belt$1([
				V$1(43.85, 1),
				V$1(43.85, -1.6),
				V$1(52.5, -1.6),
				V$1(52.5, -7.35)
			], t8, press3, tx)
		];
		for (const b of this.belts) s.add(b.group);
		this.qbelt = new Belt$1([
			V$1(6.8, 12.8),
			V$1(-8.2, 12.8),
			V$1(-8.2, 2.2),
			V$1(-7.55, 2.2)
		], null, { belts: [] }, tx, (_k, m) => {
			if (this.stone >= 500) return false;
			m.removeFromParent();
			this.stone++;
			return true;
		});
		this.qbelt.cap = 120;
		s.add(this.qbelt.group);
		this.miners = MINER_X.map((x) => {
			const rig = buildWorker(MINER);
			const pick = new THREE.Group();
			pick.position.set(0, rig.handY, 0);
			rig.elbowR.add(pick);
			const handle = new THREE.Mesh(new THREE.CylinderGeometry(.025, .03, .85, 8), mat(9067058, .8));
			handle.rotation.x = Math.PI / 2;
			handle.position.z = .3;
			const head = new THREE.Mesh(rbox(.06, .62, .07, .02), mat(5264990, .4, .7));
			head.position.z = .7;
			head.rotation.x = .25;
			pick.add(handle, head);
			const lamp = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, .03, 10), mat(0xfff3b0, .3, 0, 0xffe680, 2));
			lamp.rotation.x = Math.PI / 2;
			lamp.position.set(0, rig.headTop - .1, .2);
			rig.head.add(lamp);
			rig.root.traverse((o) => o.castShadow = true);
			rig.root.visible = false;
			const z = minerZ(x);
			rig.root.position.set(x, 0, z);
			s.add(rig.root);
			return {
				rig,
				x,
				z,
				active: false,
				t: Math.random(),
				hits: 0,
				st: { walk: 0 }
			};
		});
		this.cutters = [
			V$1(16.6, 8),
			V$1(16.6, 9.8),
			V$1(16.6, 11.6)
		].map((p) => {
			const rig = buildWorker(WOODCUTTER);
			const axe = new THREE.Group();
			axe.position.set(0, rig.handY, 0);
			rig.elbowR.add(axe);
			const handle = new THREE.Mesh(new THREE.CylinderGeometry(.025, .03, .8, 8), mat(9067058, .8));
			handle.rotation.x = Math.PI / 2;
			handle.position.z = .3;
			const blade = new THREE.Mesh(rbox(.04, .24, .2, .015), mat(9344414, .3, .8));
			blade.position.set(0, -.08, .64);
			axe.add(handle, blade);
			rig.root.traverse((o) => o.castShadow = true);
			rig.root.visible = false;
			rig.root.position.copy(p);
			s.add(rig.root);
			return {
				rig,
				x: p.x,
				z: p.z,
				tree: -1,
				t: 0,
				hits: 0,
				active: false,
				st: { walk: 0 }
			};
		});
		this.dig = new BuyPad("dig", "DIG DEEPER", 200, V$1(6.6, 7.9), s);
		this.coinPads = [
			0,
			17,
			33,
			49
		].map((x) => new CoinPad(V$1(x, -9.4), s));
		this.repair = new BuyPad("repair", "REPAIR", 15, V$1(0, -5.6), s);
		this.marker.arrow.renderOrder = 5;
		s.add(this.marker.arrow, this.marker.ring);
		this.helpers = [
			V$1(-1.5, 3.4),
			V$1(12.2, 3.4),
			V$1(32.2, 3.2),
			V$1(48.5, 3.2)
		].map((home) => {
			const rig = buildWorker(HELPER);
			rig.root.visible = false;
			s.add(rig.root);
			const h = {
				rig,
				pos: home.clone(),
				home,
				yaw: Math.PI,
				walk: 0,
				carry: null,
				active: false,
				goal: "get",
				dest: null,
				tick: 0
			};
			h.carry = new Stack(rig.carry, 8, (i, out) => out.set(0, i * .25 + .12, 0));
			return h;
		});
		this.quests = this.makeQuests();
		this.reveal(t1, true);
		this.coinPads[0].active = true;
		for (let i = 0; i < 8; i++) this.press.pile.addNow("brick");
		for (let i = 0; i < 26; i++) this.horde.spawn(ZKind.Walker, true, true);
		this.wave = 1;
		this.inWave = true;
		this.waveSize = 30;
		this.waveLeft = 4;
		const sky = this.water.m.envMap;
		this.scene.traverse((o) => {
			const m = o.material;
			if (m?.isMeshStandardMaterial && !m.envMap && (m.metalness > .3 || m.metalnessMap)) {
				m.envMap = sky;
				if (m.name !== "iron") m.envMapIntensity = .7;
			}
		});
		this.load();
		this.resize();
		addEventListener("resize", () => this.resize());
		this.debug();
	}
	makeQuests() {
		const [t1, t2, t3, t4, t5, t6, t7, t8, a1, a2, a3, a4, a5, a6, tw, te] = this.throwers;
		const [b1, b2, b3, b4, b5, b6, b7, b8] = this.belts;
		const [, press2, press3] = this.presses;
		const reveal = (o) => (instant) => this.reveal(o, instant);
		const boss = (id, lvl, text, x) => ({
			id,
			text,
			boss: lvl,
			target: () => V$1(x, -16),
			start: () => this.startBoss(lvl),
			done: () => this.bossCleared,
			unlock: (i) => this.levelDone(lvl, i)
		});
		const miner = (id, n, cost, x, z) => ({
			id,
			title: "HIRE MINER",
			cost,
			at: V$1(x, z),
			text: "Hire another miner for the quarry",
			unlock: (i) => this.hireMiner(n, i)
		});
		const archer = (id, a, cost, text = "Build an archer tower") => ({
			id,
			title: "ARCHER",
			cost,
			at: V$1(a.pos.x, -6.6),
			text,
			unlock: reveal(a)
		});
		const L1 = [
			{
				id: "pick",
				text: "Pick up bricks from the press",
				target: () => this.press.padPos,
				done: () => this.carry.count > 0 || this.stats.delivered > 0
			},
			{
				id: "load",
				text: "Load the catapult with bricks",
				target: () => t1.padPos,
				done: () => this.stats.delivered > 0
			},
			{
				id: "cash",
				text: "Kill zombies: their coins fly to you",
				target: () => t1.pos,
				done: () => this.stats.collected > 0
			},
			{
				id: "quarry",
				title: "QUARRY",
				cost: 15,
				at: V$1(0, 10.2),
				text: "Go out the south gate and buy the quarry",
				unlock: (i) => this.openQuarry(i)
			},
			{
				id: "b1",
				title: "CONVEYOR",
				cost: 20,
				at: V$1(-3.4, -4.2),
				text: "Buy a conveyor to feed the catapult",
				unlock: reveal(b1)
			},
			miner("miner2", 1, 40, -3.3, 10.2),
			{
				id: "t2",
				title: "CATAPULT",
				cost: 40,
				at: t2.padPos,
				text: "Build a second catapult",
				unlock: reveal(t2)
			},
			{
				id: "tw",
				title: "WEST TOWER",
				cost: 45,
				at: tw.padPos,
				text: "Scouts saw the dead crawl out of the pond: build a west tower",
				unlock: reveal(tw)
			},
			archer("archer1", a1, 50, "Build an archer tower: arrows, no bricks needed"),
			{
				id: "lumber",
				title: "LUMBER CAMP",
				cost: 60,
				at: V$1(7.9, 8.6),
				text: "Buy the lumber camp: spears for the archers",
				unlock: (i) => this.openLumber(i)
			},
			{
				id: "b2",
				title: "CONVEYOR",
				cost: 60,
				at: V$1(1.5, .4),
				text: "Conveyor to the new catapult",
				unlock: reveal(b2)
			},
			{
				id: "helper",
				title: "HIRE HELPER",
				cost: 70,
				at: V$1(-1.5, 4),
				text: "Hire a helper to carry bricks",
				unlock: (i) => this.hire(0, i)
			},
			{
				id: "arms",
				title: "STRONG ARMS",
				cost: 60,
				at: V$1(4.5, 3.4),
				text: "Carry twice as many bricks",
				unlock: () => this.carry.cap = 24
			},
			miner("miner3", 2, 70, 3.3, 10.2),
			{
				id: "wood1",
				title: "THICK LOGS",
				cost: 80,
				at: V$1(-2.2, -6.4),
				text: "Stronger wood: thicker fence logs",
				unlock: (i) => this.upgradeWood(1, i)
			},
			{
				id: "tar1",
				title: "TAR PIT",
				cost: 70,
				at: V$1(2.8, -4.4),
				text: "Pour a tar pit: it slows the horde",
				unlock: (i) => this.pourTar(0, i)
			},
			archer("archer2", a2, 90),
			{
				id: "press",
				title: "FAST PRESS",
				cost: 90,
				at: V$1(-1.2, 1.6),
				text: "Make the press work faster",
				unlock: () => this.press.interval = .28
			},
			boss("boss1", 1, "Level 1: survive the horde!", 0)
		];
		const L2 = [
			{
				id: "expand",
				title: "NEW YARD",
				cost: 150,
				at: V$1(7.3, 1.5),
				text: "Open the East Yard",
				unlock: (i) => this.openYard(1, i)
			},
			{
				id: "te",
				title: "EAST TOWER",
				cost: 120,
				at: te.padPos,
				text: "The east is open now: build a tower on the east wall",
				unlock: reveal(te)
			},
			{
				id: "scout",
				title: "SCOUT POST",
				cost: 100,
				at: V$1(5.6, 3.6),
				text: "Build a scout post: see what is coming, spot survivors",
				unlock: (i) => this.buildScout(i)
			},
			{
				id: "furnace",
				title: "FURNACE",
				cost: 80,
				at: V$1(16.75, 2.6),
				text: "Build a furnace for fire bricks",
				unlock: reveal(this.furnace)
			},
			{
				id: "bake",
				text: "Carry bricks into the furnace",
				target: () => this.furnace.inPos,
				done: () => this.stats.baked > 0
			},
			{
				id: "t3",
				title: "CATAPULT",
				cost: 100,
				at: t3.padPos,
				text: "Build a catapult in the new yard",
				unlock: reveal(t3)
			},
			miner("miner4", 3, 120, -6.6, 10.2),
			{
				id: "cutter2",
				title: "WOODCUTTER",
				cost: 110,
				at: V$1(14, 10.6),
				text: "Hire a second woodcutter",
				unlock: (i) => this.hireCutter(1, i)
			},
			archer("archer3", a3, 120),
			{
				id: "helper2",
				title: "HIRE HELPER",
				cost: 140,
				at: V$1(12.2, 3.8),
				text: "Hire a second helper",
				unlock: (i) => this.hire(1, i)
			},
			{
				id: "b3",
				title: "FIRE BELT",
				cost: 90,
				at: V$1(16.3, -4.6),
				text: "Conveyor from the furnace",
				unlock: reveal(b3)
			},
			{
				id: "picks",
				title: "STEEL PICKS",
				cost: 150,
				at: V$1(6.6, 10.2),
				text: "Miners dig almost twice as fast",
				unlock: (i) => {
					this.pickK = 1.2;
					if (!i) this.hud.showBanner("STEEL PICKS!", "Miners dig almost twice as fast");
				}
			},
			{
				id: "spikes",
				title: "SPIKES",
				cost: 120,
				at: V$1(10.8, -.6),
				text: "Sharp stakes that stab zombies at the fence",
				unlock: (i) => this.setSpikes(1, i)
			},
			archer("archer4", a4, 160),
			{
				id: "wood2",
				title: "IRON BANDS",
				cost: 180,
				at: V$1(-2.2, -6.4),
				text: "Strongest wood: iron-banded fence",
				unlock: (i) => this.upgradeWood(2, i)
			},
			{
				id: "t4",
				title: "BALLISTA",
				cost: 150,
				at: t4.padPos,
				text: "Build a ballista: bolts pierce the crowd",
				unlock: reveal(t4)
			},
			{
				id: "b4",
				title: "FIRE BELT",
				cost: 130,
				at: V$1(22.6, -4.6),
				text: "Fire conveyor to the ballista",
				unlock: reveal(b4)
			},
			{
				id: "helperUp",
				title: "FAST HELPERS",
				cost: 160,
				at: V$1(-1.5, 4),
				text: "Upgrade helpers: faster, carry more",
				unlock: (i) => {
					this.helperSpeed = 4.8;
					for (const h of this.helpers) h.carry.cap = 16;
					if (!i) this.hud.showBanner("HELPERS UPGRADED", "Faster legs, bigger loads");
				}
			},
			{
				id: "tar2",
				title: "TAR PIT",
				cost: 140,
				at: V$1(22.8, -7.6),
				text: "Tar pit in front of the East Yard",
				unlock: (i) => this.pourTar(1, i)
			},
			boss("boss", 2, "Level 2: hold off the Big Horde!", 8)
		];
		const L3 = [
			{
				id: "expand2",
				title: "STONE YARD",
				cost: 260,
				at: V$1(23.4, -1),
				text: "Open the Stone Yard",
				unlock: (i) => this.openYard(2, i)
			},
			{
				id: "press2",
				title: "BRICK PRESS",
				cost: 180,
				at: V$1(27, 2.2),
				text: "Build a second brick press",
				unlock: reveal(press2)
			},
			{
				id: "t5",
				title: "CANNON",
				cost: 240,
				at: t5.padPos,
				text: "Build a cannon: huge blasts",
				unlock: reveal(t5)
			},
			{
				id: "b5",
				title: "CONVEYOR",
				cost: 150,
				at: V$1(30.2, -4.5),
				text: "Conveyor to the cannon",
				unlock: reveal(b5)
			},
			miner("miner5", 4, 200, -3.3, 7.9),
			{
				id: "cutter3",
				title: "WOODCUTTER",
				cost: 190,
				at: V$1(14, 8.2),
				text: "Hire a third woodcutter",
				unlock: (i) => this.hireCutter(2, i)
			},
			{
				id: "t6",
				title: "BALLISTA",
				cost: 220,
				at: t6.padPos,
				text: "Build a second ballista",
				unlock: reveal(t6)
			},
			{
				id: "b6",
				title: "CONVEYOR",
				cost: 180,
				at: V$1(33, -4.2),
				text: "Conveyor to the ballista",
				unlock: reveal(b6)
			},
			{
				id: "helper3",
				title: "HIRE HELPER",
				cost: 200,
				at: V$1(32.2, 3.8),
				text: "Hire a helper for the Stone Yard",
				unlock: (i) => this.hire(2, i)
			},
			archer("archer5", a5, 220),
			{
				id: "wood3",
				title: "STONE WALL",
				cost: 320,
				at: V$1(34.5, 1),
				text: "Rebuild the fence in stone",
				unlock: (i) => this.upgradeWood(3, i)
			},
			{
				id: "gatehouse",
				title: "GATEHOUSE",
				cost: 280,
				at: V$1(2.6, 4.4),
				text: "Build a stone gatehouse: villagers earn half as much again",
				unlock: (i) => this.buildGate(i)
			},
			{
				id: "tar3",
				title: "TAR PIT",
				cost: 200,
				at: V$1(38.6, -5),
				text: "Tar pit in front of the Stone Yard",
				unlock: (i) => this.pourTar(2, i)
			},
			{
				id: "power",
				title: "HEAVY AMMO",
				cost: 300,
				at: V$1(31.8, .4),
				text: "Every weapon hits 50% harder",
				unlock: (i) => {
					this.powerK = 1.5;
					if (!i) this.hud.showBanner("HEAVY AMMO!", "Every weapon hits harder");
				}
			},
			boss("boss3", 3, "Level 3: the Stone Yard horde is coming!", 24)
		];
		const L4 = [
			{
				id: "expand3",
				title: "THE OUTPOST",
				cost: 400,
				at: V$1(39.4, -1),
				text: "Open the Outpost",
				unlock: (i) => this.openYard(3, i)
			},
			{
				id: "press3",
				title: "BRICK PRESS",
				cost: 260,
				at: V$1(43, 2.2),
				text: "Build a third brick press",
				unlock: reveal(press3)
			},
			{
				id: "t7",
				title: "FLAMETHROWER",
				cost: 320,
				at: t7.padPos,
				text: "Build a flamethrower: burns everything close",
				unlock: reveal(t7)
			},
			{
				id: "b7",
				title: "CONVEYOR",
				cost: 200,
				at: V$1(46.2, -4.5),
				text: "Conveyor to the flamethrower",
				unlock: reveal(b7)
			},
			miner("miner6", 5, 300, 3.3, 7.9),
			{
				id: "helper4",
				title: "HIRE HELPER",
				cost: 260,
				at: V$1(48.5, 3.8),
				text: "Hire a helper for the Outpost",
				unlock: (i) => this.hire(3, i)
			},
			{
				id: "t8",
				title: "CANNON",
				cost: 360,
				at: t8.padPos,
				text: "Build a second cannon",
				unlock: reveal(t8)
			},
			{
				id: "b8",
				title: "CONVEYOR",
				cost: 240,
				at: V$1(49, -4.2),
				text: "Conveyor to the cannon",
				unlock: reveal(b8)
			},
			archer("archer6", a6, 280),
			{
				id: "spikes2",
				title: "STEEL SPIKES",
				cost: 380,
				at: V$1(54.6, -5.2),
				text: "Steel spikes: deadlier stakes",
				unlock: (i) => this.setSpikes(2, i)
			},
			{
				id: "towers",
				title: "CASTLE TOWERS",
				cost: 420,
				at: V$1(51.6, 1),
				text: "Stone towers on the wall corners: the wall holds a quarter more",
				unlock: (i) => this.buildTowers(i)
			},
			{
				id: "reload",
				title: "FAST RELOAD",
				cost: 420,
				at: V$1(47.8, .4),
				text: "Every weapon fires faster",
				unlock: (i) => {
					this.reloadK = .65;
					if (!i) this.hud.showBanner("FAST RELOAD!", "Every weapon fires faster");
				}
			},
			{
				id: "tar4",
				title: "TAR PIT",
				cost: 260,
				at: V$1(54.6, -1),
				text: "Tar pit in front of the Outpost",
				unlock: (i) => this.pourTar(3, i)
			},
			boss("boss4", 4, "Final level: the Giant Horde!", 40),
			{
				id: "end",
				text: "You won! The fort is safe",
				start: () => {
					this.hud.showBanner("YOU WON!", "All four levels held. The horde is beaten", 5);
					setTimeout(() => this.tellChapter(4), 4500);
					this.sfx.build();
					for (let i = 0; i < 6; i++) this.fx.emit(this.pos.clone().setY(1.5), [
						0xffd34a,
						6012144,
						0xff7417
					][i % 3], 20, 6, 1.2, 1.3, -10, 8);
				}
			}
		];
		[
			L1,
			L2,
			L3,
			L4
		].forEach((L, i) => L.forEach((q) => q.lvl = i + 1));
		return [
			...L1,
			...L2,
			...L3,
			...L4
		];
	}
	get quest() {
		return this.quests[this.qi];
	}
	/** Price tiles: the current goal and the next one are on the ground. */
	refreshPads() {
		let shown = 0;
		for (let i = 0; i < this.quests.length; i++) {
			const q = this.quests[i];
			if (!q.cost) continue;
			if (!q.pad) q.pad = new BuyPad(q.id, q.title, q.cost, q.at, this.scene);
			const vis = !this.doneIds.has(q.id) && i >= this.qi && this.qi >= 3 && shown < 2 && !q.pad.done;
			if (vis && !q.pad.group.visible) this.popIn(q.pad.group);
			q.pad.group.visible = vis;
			if (vis) shown++;
			if (i >= this.qi && q.cost) {}
		}
	}
	completeQuest(instant = false, q = this.quest) {
		if (this.doneIds.has(q.id)) return;
		this.doneIds.add(q.id);
		q.unlock?.(instant);
		if (q.cost) {
			this.bought++;
			q.pad ??= new BuyPad(q.id, q.title, q.cost, q.at, this.scene);
			q.pad.done = true;
			q.pad.group.visible = false;
		}
		const next = this.quests.findIndex((x) => !this.doneIds.has(x.id));
		this.qi = next < 0 ? this.quests.length - 1 : next;
		if (!instant) {
			this.sfx.build();
			this.save();
			this.quest.start?.();
		}
		this.refreshPads();
	}
	reveal(o, instant) {
		const objs = o instanceof Thrower ? o.type === "archer" ? [o.model.group] : [o.model.group, o.pad] : o instanceof Belt$1 ? [o.group] : o instanceof Press ? [o.model.group, o.pad] : [
			o.model.group,
			o.inPad,
			o.outPad
		];
		o.active = true;
		for (const g of objs) {
			g.visible = true;
			if (!instant) this.popIn(g);
		}
		if (o instanceof Belt$1) o.src.belts.push(o);
		if (!instant) {
			const p = o instanceof Belt$1 ? o.pts[1] : o.pos;
			this.fx.emit(V$1(p.x, p.z, .6), 0xffe37a, 26, 5, .9, 1.3, -12, 6);
		}
	}
	/** Open the next area: it joins onto the fort and the horde spreads along its fence. */
	openYard(k, instant) {
		this.world.openYard(k);
		this.horde.maxX = YARDS[k][1] - .4;
		if (k >= 1) {
			const t = this.eastTower, x = YARDS[k][1] - 1.1;
			t.pos.x = t.padPos.x = x;
			t.model.group.position.x = x;
			t.pad.position.x = x;
			t.up.group.position.x = x + 2;
		}
		this.coinPads[k].active = true;
		if (!instant) {
			this.hud.showBanner(`LEVEL ${k + 1}: ${YARD_NAMES[k]}`, "A new area joins the fort", 3);
			const [a, b] = YARDS[k];
			for (let i = 0; i < 40; i++) this.fx.emit(V$1(rand(a + 1, b - 1), rand(-33, 5)), 0xb5bcc6, 3, 3, .8, 2.5, 4, 5);
			for (let i = 0; i < 40; i++) this.horde.spawn();
		}
	}
	pourTar(k, instant) {
		this.world.addTar(k);
		const [a, b] = YARDS[k];
		this.horde.slow.push({
			x0: a,
			x1: b,
			z0: -15.9,
			z1: -12.2
		});
		if (!instant) {
			this.hud.showBanner("TAR PIT!", "Zombies wading through it slow to a crawl");
			this.fx.emit(V$1((a + b) / 2, -14, .4), 1906450, 30, 4, .9, 1.6, -12, 4);
		}
	}
	setSpikes(level, instant) {
		const f = this.world.fence;
		f.spikeLevel = level;
		f.refresh();
		this.spikeDps = [
			0,
			.6,
			1.6
		][level];
		if (!instant) this.hud.showBanner(level === 1 ? "SPIKES!" : "STEEL SPIKES!", "Zombies pushing on the fence get stabbed");
	}
	levelDone(lvl, instant) {
		this.bossLive = false;
		this.bossCleared = false;
		if (instant || lvl >= 4) return;
		this.hud.showBanner(`LEVEL ${lvl} COMPLETE!`, `Next: ${YARD_NAMES[lvl]}`, 3.4);
		setTimeout(() => this.tellChapter(lvl), 3600);
		for (let i = 0; i < 5; i++) this.fx.emit(this.pos.clone().setY(1.5), [
			0xffd34a,
			6012144,
			5886827
		][i % 3], 18, 6, 1.2, 1.3, -10, 8);
	}
	popIn(o) {
		o.scale.setScalar(.01);
		this.pops.push({
			o,
			t: 0
		});
	}
	/** A boss quest: the next wave is the level's big horde, and it comes soon. */
	startBoss(lvl) {
		const at = BOSS_WAVE[lvl - 1];
		if (this.wave + 1 < at) {
			this.hud.showBanner(`HOLD OUT UNTIL WAVE ${at}`, `Then the ${lvl === 4 ? "giant horde" : `level ${lvl} horde`} comes. Build up while you can`, 3.4);
			return;
		}
		if (!this.inWave) this.calm = Math.min(this.calm, 8);
		this.hud.showBanner(lvl === 4 ? "THE GIANT HORDE IS COMING" : `LEVEL ${lvl} HORDE IS COMING`, "Load every weapon", 3);
	}
	/** The level's big horde, if the next wave is it: each level needs enough waves held first. */
	hordeDue(next = this.wave) {
		const lvl = this.quest.boss;
		return lvl && next >= BOSS_WAVE[lvl - 1] ? lvl : 0;
	}
	openQuarry(instant) {
		this.quarryOn = true;
		this.qbelt.active = true;
		this.qbelt.group.visible = true;
		this.hireMiner(0, instant);
		if (!instant) {
			this.popIn(this.qbelt.group);
			this.hud.showBanner("QUARRY BOUGHT!", "Miners dig stone and the belt carries it to the press", 3);
		}
	}
	openLumber(instant) {
		this.lumberOn = true;
		this.world.lumber.visible = true;
		this.hireCutter(0, instant);
		if (!instant) {
			this.popIn(this.world.lumber);
			this.hud.showBanner("LUMBER CAMP!", "Logs become spears: archers hit animals three times harder", 3.2);
		}
	}
	hireCutter(i, instant) {
		const c = this.cutters[i];
		c.active = true;
		c.rig.root.visible = true;
		if (!instant) {
			this.popIn(c.rig.root);
			this.hud.showBanner("WOODCUTTER HIRED!", "More logs for spears");
			this.fx.emit(V$1(c.x, c.z, 1), 0xb8322a, 20, 4, .8, 1.2, -10, 5);
		}
	}
	/** Woodcutters walk to a standing tree, chop it down, and the log goes to the sawmill. */
	updateLumber(dt) {
		const W = this.world;
		for (const tr of W.grove) {
			if (tr.shake > 0) {
				tr.shake = Math.max(0, tr.shake - dt);
				tr.g.rotation.x = Math.sin(tr.shake * 60) * tr.shake * .15;
			}
			if (tr.fall > 0) {
				tr.fall += dt;
				const k = Math.min(1, tr.fall / 1.3);
				tr.g.rotation.z = k * k * 1.5;
				if (tr.fall > 2.6) {
					tr.fall = 0;
					tr.g.visible = false;
					tr.regrow = 50;
				}
			} else if (tr.regrow > 0) {
				tr.regrow -= dt;
				if (tr.regrow <= 0) {
					tr.g.visible = true;
					tr.g.rotation.set(0, 0, 0);
					tr.g.scale.setScalar(.2);
				}
			} else if (!tr.up && tr.g.visible) {
				const s = Math.min(1, tr.g.scale.x + dt * .12);
				tr.g.scale.setScalar(s);
				if (s >= 1) {
					tr.up = true;
					tr.hp = 5;
				}
			}
		}
		if (!this.lumberOn) return;
		for (const c of this.cutters) {
			if (!c.active) continue;
			const r = c.rig;
			let tr = W.grove[c.tree];
			if (!tr || !tr.up) {
				if (tr) tr.claimed = false;
				let best = -1, bd = 1e9;
				W.grove.forEach((q, i) => {
					if (!q.up || q.claimed) return;
					const d = Math.hypot(q.x - c.x, q.z - c.z);
					if (d < bd) {
						bd = d;
						best = i;
					}
				});
				c.tree = best;
				tr = W.grove[best];
				if (tr) tr.claimed = true;
			}
			if (!tr) {
				animateRig(r, c.st, 0, 2, false, dt);
				continue;
			}
			const sx = tr.x - 1.05, sz = tr.z + .45;
			const dx = sx - c.x, dz = sz - c.z, d = Math.hypot(dx, dz);
			if (d > .08) {
				const step = Math.min(d, 1.7 * dt);
				c.x += dx / d * step;
				c.z += dz / d * step;
				r.root.position.set(c.x, 0, c.z);
				r.root.rotation.y = dampAngle(r.root.rotation.y, Math.atan2(dx, dz), 8, dt);
				r.work = 0;
				animateRig(r, c.st, 1.7, 2, false, dt);
				r.armR.rotation.x = -.4;
				continue;
			}
			r.work = .6;
			animateRig(r, c.st, 0, 2, false, dt);
			r.root.rotation.y = dampAngle(r.root.rotation.y, Math.atan2(tr.x - c.x, tr.z - c.z), 8, dt);
			c.t += dt * .6;
			const ph = c.t % 1;
			r.armR.rotation.x = ph < .55 ? -.4 - ph / .55 * 2.3 : ph < .68 ? -2.7 + (ph - .55) / .13 * 2.4 : -.3 - (1 - ph) * .3;
			r.armR.rotation.z = -.5;
			r.armL.rotation.x = r.armR.rotation.x * .8;
			r.body.rotation.y = ph > .55 && ph < .8 ? -.35 : .2;
			const hits = Math.floor(c.t - .68);
			if (hits > c.hits) {
				c.hits = hits;
				tr.hp--;
				tr.shake = .3;
				this.fx.emit(V$1(tr.x, tr.z - .25, .6), 0xd8b07a, 5, 2.5, .5, .9, -14, 3);
				if (this.running && Math.hypot(this.pos.x - c.x, this.pos.z - c.z) < 10) this.sfx.chip();
				if (tr.hp <= 0) {
					tr.up = false;
					tr.claimed = false;
					tr.fall = .001;
					const log = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, 1.2, 10), mat(8081970, .9));
					log.rotation.x = Math.PI / 2;
					log.position.set(tr.x, .4, tr.z);
					this.scene.add(log);
					this.fly(log, () => V$1(W.lumber.position.x - 2.1, W.lumber.position.z, .4), 1.1, 1.8, () => {
						log.removeFromParent();
						this.wood++;
					}, 1.2);
				}
			}
		}
		W.setLogs(this.wood);
		if (this.wood > 0 && this.spears < 400) {
			this.sawT += dt;
			W.saw.rotation.x += dt * 30;
			if (this.sawT > 2.4) {
				this.sawT = 0;
				this.wood--;
				this.spears += 4;
				this.fx.emit(V$1(W.lumber.position.x, W.lumber.position.z, .9), 0xe8c890, 8, 3, .5, .8, -12, 3);
			}
		}
	}
	hireMiner(i, instant) {
		const m = this.miners[i];
		m.active = true;
		m.rig.root.visible = true;
		if (!instant) {
			this.popIn(m.rig.root);
			this.hud.showBanner("MINER HIRED!", "More stone for the presses");
			this.fx.emit(V$1(m.x, m.z, 1), 3108822, 20, 4, .8, 1.2, -10, 5);
		}
	}
	/** Miners swing at the rock; each strike cuts a block of stone onto the belt. */
	updateMiners(dt) {
		if (!this.quarryOn) return;
		for (const m of this.miners) {
			if (!m.active) continue;
			const working = this.reserve > 0;
			if (working) m.t += dt * this.pickK;
			const ph = m.t % 1;
			const r = m.rig;
			const ax = !working ? -.2 : ph < .55 ? -.3 - ph / .55 * 2.5 : ph < .68 ? -2.8 + (ph - .55) / .13 * 2.6 : -.2 - (1 - ph) * .2;
			r.armR.rotation.x = ax;
			r.armL.rotation.x = ax * .9;
			r.work = working ? this.pickK : 0;
			if (r.mix) animateRig(r, m.st, 0, 2, false, dt);
			r.armL.rotation.z = -.35;
			r.elbowR.rotation.x = r.elbowL.rotation.x = -.3;
			r.body.rotation.x = ph > .55 && ph < .8 && working ? .28 : .05;
			const hits = Math.floor(m.t - .68);
			if (hits > m.hits) {
				m.hits = hits;
				if (this.reserve <= 0) continue;
				this.reserve--;
				this.fx.emit(V$1(m.x, m.z + 1.1, .5), 0xb9b0a1, 4, 2.5, .5, 1, -14, 3);
				if (this.running && Math.hypot(this.pos.x - m.x, this.pos.z - m.z) < 9) this.sfx.chip();
				if (Math.random() < .08) {
					const ore = itemMesh("iron");
					ore.position.set(m.x, .9, m.z + .5);
					this.scene.add(ore);
					this.fly(ore, () => V$1(-8.4, 8.6, .3), .6, 1.6, () => {
						ore.removeFromParent();
						this.iron++;
						this.fx.emit(V$1(-8.4, 8.6, .4), 0xd9773a, 4, 2, .4, .8, -10, 2);
					});
					continue;
				}
				const st = itemMesh("stone");
				st.position.set(m.x, .9, m.z + .5);
				this.scene.add(st);
				const sAt = 6.8 - m.x;
				this.fly(st, () => V$1(m.x, 12.8, .3), .35, 1, () => {
					st.rotation.set(0, 0, 0);
					this.qbelt.pushAt("stone", st, sAt);
				});
			}
		}
		this.world.setReserve(this.reserve, true);
		const size = [
			1e4,
			1e5,
			1e6
		][this.digTier];
		this.world.setMound(Math.min(1, this.reserve / size));
		if (this.reserve < size * .1 && this.digTier < 2 && !this.dig.group.visible) {
			this.dig.cost = [200, 700][this.digTier];
			this.dig.paid = 0;
			this.dig.done = false;
			this.dig.draw(true);
			this.dig.group.visible = true;
			this.popIn(this.dig.group);
		}
		if (this.reserve <= 0 && !this.emptyWarned) {
			this.emptyWarned = true;
			this.hud.showBanner("THE QUARRY IS EMPTY!", this.digTier < 2 ? "Pay to dig deeper" : "Every last stone has been dug out", 3);
		}
	}
	digDeeper() {
		this.digTier++;
		this.reserve += [
			1e4,
			1e5,
			1e6
		][this.digTier];
		this.emptyWarned = false;
		this.hud.showBanner("DUG DEEPER!", `${[
			1e4,
			1e5,
			1e6
		][this.digTier].toLocaleString("en-US")} more stone to mine`, 3);
		for (let i = 0; i < 20; i++) this.fx.emit(V$1(rand(-6, 6), rand(15, 20), 1), 0xa39a8c, 3, 4, .9, 1.5, -10, 6);
	}
	/** Animate an item from where it is into a stack slot. */
	hop(m, into, k, dur, h, after) {
		const e = into.reserve(k, m);
		const idx = () => into.items.indexOf(e);
		this.scene.attach(m);
		this.flyers.push({
			m,
			from: m.position.clone(),
			to: () => into.slotWorld(Math.max(0, idx()), tmp),
			t: 0,
			dur,
			h,
			spin: k === "coin" ? 8 : 0,
			done: () => {
				into.land(e);
				after?.();
			}
		});
	}
	/** Fly something to a moving point and then call done (removes nothing by itself). */
	fly(m, to, dur, h, done, delay = 0) {
		this.scene.attach(m);
		this.flyers.push({
			m,
			from: m.position.clone(),
			to,
			t: -delay,
			dur,
			h,
			spin: 10,
			done
		});
	}
	launch(k, m, th, t) {
		const fire = k === "fire", P = this.powerK * th.power;
		let spear = false;
		const aimer = th.model.turret ?? th.model.group;
		aimer.updateWorldMatrix(true, true);
		const from = aimer.localToWorld(th.model.muzzle.clone());
		const dist = Math.hypot(t.x - th.pos.x, t.z - th.pos.z);
		let proj = m, dur, h, dmg, r;
		if (th.type === "archer") {
			spear = this.spears > 0;
			if (spear) this.spears--;
			proj = arrowMesh();
			if (spear) proj.scale.set(1.5, 1.5, 1.7);
			dur = .22 + dist * .016;
			h = .8 + dist * .05;
			dmg = (spear ? 2.5 : 1) * P;
			r = .4;
			this.scene.add(proj);
			this.sfx.twang();
		} else if (th.type === "catapult") {
			this.scene.attach(m);
			dur = .35 + dist * .016;
			h = 2.2 + dist * .16;
			dmg = (fire ? 3 : 1) * P;
			r = fire ? 1.9 : .75;
			this.sfx.throw();
		} else {
			m.removeFromParent();
			if (th.type === "ballista") {
				proj = boltMesh();
				dur = .16 + dist * .011;
				h = .5;
				dmg = (fire ? 4 : 2) * P;
				r = .45;
				this.sfx.twang();
			} else {
				proj = cannonBall(fire);
				dur = .55 + dist * .02;
				h = 3 + dist * .13;
				dmg = (fire ? 7 : 4) * P;
				r = fire ? 3.2 : 2.5;
				this.sfx.boom();
				this.shake = Math.max(this.shake, .18);
				this.vfx.muzzle(from);
			}
			this.scene.add(proj);
		}
		const lead = t.inside ? .4 : 1;
		const to = V$1(t.x + Math.sin(t.yaw) * t.speed * dur * lead * .6, t.z + Math.cos(t.yaw) * t.speed * dur * lead * .6, .2);
		if (t.inside) to.z = Math.min(to.z, 9);
		else if (t.side === 0) to.z = Math.min(to.z, this.horde.fenceZ - .3);
		else if (t.side === 1) to.x = Math.min(to.x, -9.3);
		else to.x = Math.max(to.x, this.horde.eastX + .3);
		proj.position.copy(from);
		t.incoming += dmg;
		this.shots.push({
			m: proj,
			from,
			to,
			t: 0,
			dur,
			h,
			k,
			target: t,
			w: th.type,
			th,
			dmg,
			r,
			spear
		});
	}
	impact(s) {
		s.target.incoming = Math.max(0, s.target.incoming - s.dmg);
		const fire = s.k === "fire";
		let dead;
		if (s.w === "ballista") {
			const dx = s.to.x - s.th.pos.x, dz = s.to.z - s.th.pos.z, d = Math.hypot(dx, dz) || 1;
			dead = this.horde.hitLine(s.th.pos.x, s.th.pos.z, s.to.x + dx / d * 3.5, s.to.z + dz / d * 3.5, .4, s.dmg, this.vs(s.w, s.k, false));
			this.fx.emit(s.to, 0x9b6b3d, 5, 2.5, .5, .8, -14, 3);
			this.vfx.dust(s.to, 3, .8);
		} else {
			dead = this.horde.hitAt(s.to.x, s.to.z, s.r, s.dmg, this.vs(s.w, s.k, !!s.spear));
			if (s.w === "cannon") {
				this.fx.emit(s.to, 9071434, 14, 5, .9, 1.1, -14, 7);
				this.vfx.explosion(s.to, fire ? 1.25 : 1);
				this.shake = Math.max(this.shake, .12);
			} else if (s.w === "archer") this.vfx.blood(s.to.clone().setY(1), 3, .6);
			else {
				this.fx.emit(s.to, 0xd9452e, fire ? 4 : 6, 3.5, .6, .8, -16, 4);
				if (fire) {
					this.vfx.fire(s.to, 10, 1.1);
					this.vfx.smoke(s.to.clone().setY(.5), 3, 1.2, .3);
					this.vfx.burn(s.to.x, s.to.z, 1.6);
				} else this.vfx.dust(s.to, 5, 1.1);
			}
		}
		s.m.removeFromParent();
		if (s.w !== "archer") this.sfx.thud();
		for (const z of dead) this.dropCoins(z);
	}
	/**
	* What works on what: spears tear into animals, fire burns the walking dead, and bosses and
	* bears shrug off light weapons (only cannons and ballistas hit them at full strength).
	*/
	vs(w, k, spear) {
		return (q) => {
			const beast = q.kind >= ZKind.Dog;
			let m = 1;
			if (spear && beast) m *= 3;
			if (k === "fire" && !beast) m *= 1.4;
			if (q.boss || q.kind === ZKind.Bear) {
				if (!(w === "cannon" || w === "ballista" || spear && q.kind === ZKind.Bear)) m *= Math.max(.35, 1 - this.wave * .07);
			}
			return m;
		};
	}
	/** Flamethrower: burns everything in a cone in front of it. */
	spray(th, dt) {
		const fx = -Math.sin(th.aim), fz = -Math.cos(th.aim);
		const dead = this.horde.hitCone(th.pos.x, th.pos.z, fx, fz, th.range, .93, (th.hot ? 5 : 3.2) * this.powerK * th.power * dt, this.vs("flamer", th.hot ? "fire" : "brick", false));
		for (const z of dead) this.dropCoins(z);
		th.model.group.updateWorldMatrix(true, true);
		const from = th.model.group.localToWorld(th.model.muzzle.clone());
		this.vfx.flame(from, fx, fz, 11);
		this.sfx.flame();
	}
	dropCoins(z) {
		this.stats.kills++;
		if (z.kind !== ZKind.Bear) this.vfx.blood(tmp3.set(z.x, 1.1 * z.scale, z.z), z.boss ? 18 : 6, z.boss ? 2 : 1);
		if (z.boss) this.vfx.explosion(tmp3.set(z.x, .3, z.z), 1.4);
		const value = z.boss ? 150 + this.wave * 25 : z.kind === ZKind.Giant ? 60 : z.kind === ZKind.Bear ? 15 : z.kind === ZKind.Brute ? 8 : z.kind === ZKind.Wolf ? 5 : z.kind === ZKind.Dog ? 3 : 2;
		const n = Math.min(value, z.boss ? 18 : z.kind === ZKind.Walker || z.kind === ZKind.Dog ? 2 : 5);
		if (z.boss) this.hud.showBanner("BOSS DOWN", `+${value} coins`, 2.2);
		const busy = this.flyers.length > 220 && !z.boss;
		const get = (v) => {
			this.wallet += v;
			this.stats.collected += v;
			this.sfx.coin();
		};
		for (let i = 0; i < n; i++) {
			const v = Math.floor(value / n) + (i < value % n ? 1 : 0);
			if (busy) {
				get(v);
				continue;
			}
			const m = itemMesh("coin");
			m.position.set(z.x + rand(-.3, .3), .4, z.z + rand(-.3, .3));
			this.scene.add(m);
			const d = Math.hypot(this.pos.x - z.x, this.pos.z - z.z);
			this.fly(m, () => this.pos.clone().setY(1.3), .6 + Math.min(1, d / 30) + rand(0, .2), 4.2, () => {
				m.removeFromParent();
				get(v);
			}, .25 + i * .06);
		}
		if (Math.random() < .3) this.sfx.groan();
	}
	movePlayer(dt) {
		const mv = this.input.move;
		const off = this.camOffset();
		const fx = -off.x, fz = -off.z, fl = Math.hypot(fx, fz);
		const f = {
			x: fx / fl,
			z: fz / fl
		};
		const r = {
			x: -f.z,
			z: f.x
		};
		const speed = 6.4;
		const wx = (r.x * mv.x + f.x * mv.y) * speed, wz = (r.z * mv.x + f.z * mv.y) * speed;
		this.vel.x = damp(this.vel.x, wx, 16, dt);
		this.vel.z = damp(this.vel.z, wz, 16, dt);
		this.pos.x += this.vel.x * dt;
		this.pos.z += this.vel.z * dt;
		const ax = Math.abs(this.pos.x);
		const goingOut = this.pos.z > 2.8 && this.pos.z < 6.2 && this.vel.z > .4;
		const comingIn = this.pos.z > 5.8 && this.pos.z < 8.2 && this.vel.z < -.4;
		if (ax < 7 && ax > .4 && (goingOut || comingIn)) this.pos.x = damp(this.pos.x, 0, 7, dt);
		this.collide();
		const sp = Math.hypot(this.vel.x, this.vel.z);
		if (sp > .3) this.yaw = dampAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 14, dt);
		this.invuln = Math.max(0, this.invuln - dt);
		const rig = this.rig;
		const amt = clamp(sp / speed, 0, 1);
		animateRig(rig, this, sp, speed, this.carry.count > 0, dt);
		rig.root.position.copy(this.pos);
		rig.root.rotation.y = this.yaw;
		rig.root.visible = this.invuln <= 0 || Math.floor(this.time * 14) % 2 === 0;
		this.sway = damp(this.sway, -amt * 1 * Math.sign(Math.sin(this.walk * .5)) * .15 + (sp > .3 ? 0 : 0), 6, dt);
		const lean = damp(rig.carry.rotation.x, -amt * .08, 6, dt);
		rig.carry.rotation.x = lean;
		this.carry.relayout();
	}
	yardMaxX() {
		return YARDS[this.world.open - 1][1] - .45;
	}
	collide(p = this.pos) {
		if (p.z > 6.05) {
			p.x = clamp(p.x, -9.4, this.lumberOn ? 16.6 : 9.4);
			p.z = clamp(p.z, 6.05, p.x > 10 ? 12.2 : 12.3);
			if (p.z < 6.7 && Math.abs(p.x) > 1.5) p.z = 6.7;
		} else {
			p.x = clamp(p.x, -8.55, this.yardMaxX());
			p.z = clamp(p.z, -11.4, Math.abs(p.x) < 1.5 ? 6.5 : 5.45);
		}
		const solids = [];
		for (const pr of this.presses) if (pr.active) solids.push([pr.pos, 1.45]);
		if (this.furnace.active) solids.push([this.furnace.pos, 1.5]);
		if (this.lumberOn) solids.push([this.world.lumber.position, 1.5]);
		if (this.scoutPost) solids.push([this.scoutPost.position, 1]);
		if (this.world.gatehouse) for (const t of GATE_TOWERS) solids.push([t, 1.5]);
		for (const t of this.throwers) if (t.active) solids.push([t.pos, t.type === "archer" ? .85 : 1.1]);
		for (const [c, r] of solids) {
			const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
			if (d < r && d > 1e-4) {
				p.x = c.x + dx / d * r;
				p.z = c.z + dz / d * r;
			}
		}
	}
	hitPlayer(z) {
		if (this.invuln > 0) return;
		this.invuln = 1.4;
		this.sfx.ouch();
		this.hud.flash();
		const dx = this.pos.x - z.x, dz = this.pos.z - z.z, d = Math.hypot(dx, dz) || 1;
		this.vel.set(dx / d * 14, 0, dz / d * 14);
		for (const e of this.carry.items) {
			this.scene.attach(e.m);
			const m = e.m;
			this.fly(m, () => V$1(m.position.x + rand(-2, 2), m.position.z + rand(-2, 2), .1), .5, 1.5, () => {
				this.fx.emit(m.position, 0xd9452e, 3, 2, .4);
				m.removeFromParent();
			});
		}
		this.carry.items.length = 0;
	}
	tellChapter(i) {
		const c = CHAPTERS[i];
		if (c) this.hud.showStory(c.tag, c.title, c.text);
	}
	/** A tall lookout of poles with a thatched roof and a flag, in the first yard. */
	buildScout(instant) {
		if (this.scoutPost) return;
		const g = new THREE.Group();
		const wood = mat(8015660, .85), dark = mat(5913122, .9);
		for (const [x, z] of [
			[-.6, -.6],
			[.6, -.6],
			[-.6, .6],
			[.6, .6]
		]) {
			const p = new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, 4.2, 8), dark);
			p.position.set(x * .85, 2.1, z * .85);
			p.rotation.set(z * .05, 0, -x * .05);
			p.castShadow = true;
			g.add(p);
		}
		for (const y of [1.2, 2.4]) for (const [x, z, ry] of [
			[
				0,
				-.52,
				0
			],
			[
				0,
				.52,
				0
			],
			[
				-.52,
				0,
				Math.PI / 2
			],
			[
				.52,
				0,
				Math.PI / 2
			]
		]) {
			const b = new THREE.Mesh(rbox(1.1, .08, .08, .02), wood);
			b.position.set(x, y, z);
			b.rotation.y = ry;
			g.add(b);
		}
		const deck = new THREE.Mesh(rbox(1.5, .12, 1.5, .03), wood);
		deck.position.y = 3.5;
		deck.castShadow = true;
		g.add(deck);
		const roof = new THREE.Mesh(new THREE.ConeGeometry(1.25, .9, 4), mat(0xb59a5a, .95));
		roof.position.y = 4.65;
		roof.rotation.y = Math.PI / 4;
		roof.castShadow = true;
		g.add(roof);
		const pole = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 1.4, 6), dark);
		pole.position.y = 5.6;
		g.add(pole);
		const flag = new THREE.Mesh(new THREE.PlaneGeometry(.7, .42), new THREE.MeshStandardMaterial({
			color: 0xd9452e,
			roughness: .8,
			side: THREE.DoubleSide
		}));
		flag.position.set(.36, 6.05, 0);
		flag.name = "flag";
		g.add(flag);
		const rig = buildWorker(HELPER);
		rig.root.position.y = 3.56;
		rig.root.rotation.y = Math.PI;
		g.add(rig.root);
		g.userData.rig = rig;
		g.userData.walk = 0;
		g.position.set(7.2, 0, 4.4);
		this.scene.add(g);
		this.scoutPost = g;
		if (!instant) {
			this.popIn(g);
			this.hud.showBanner("SCOUT POST BUILT!", "The scout reports each wave and spots survivors", 3);
		}
	}
	buildGate(instant) {
		const g = buildGatehouse(this.world, this.scene);
		if (g && !instant) {
			this.popIn(g);
			this.shake = .3;
			this.vfx.dust(V$1(0, 6, .4), 12, 1.6);
			this.hud.showBanner("GATEHOUSE BUILT!", "Villagers feel safe: they earn half as much again", 3);
		}
	}
	buildTowers(instant) {
		this.world.fence.setTowers(true);
		if (!instant) {
			this.shake = .3;
			this.hud.showBanner("CASTLE TOWERS!", "Every stretch of wall holds a quarter more", 3);
		}
	}
	/** What the next wave holds, as the scout sees it. */
	scoutReport() {
		this.scoutSaid = true;
		const sides = [0];
		if (this.doneIds.has("tw")) sides.push(1);
		if (this.doneIds.has("te")) sides.push(2);
		const names = sides.map((k) => [
			"the north",
			"the pond",
			"the east"
		][k]);
		const from = names.length === 1 ? names[0] : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
		const w = this.wave + 1, lvl = this.hordeDue(w);
		const n = lvl ? [
			90,
			175,
			245,
			330
		][lvl - 1] : Math.min(260, 20 + w * 8 + (this.world.open - 1) * 20) + (w >= 4 ? Math.min(10, Math.floor((w - 2) / 2)) : 0);
		const extra = lvl ? ", the whole horde of this valley" : w >= 10 ? ", with a giant leading them" : w >= 4 ? ", bears among them" : "";
		const storm = w >= 3 && w % 3 === 0 ? " A storm is coming with them." : "";
		this.hud.showBanner("SCOUT REPORT", `About ${n} dead from ${from}${extra}.${storm}`, 4.5);
	}
	/** A survivor turns up out by the quarry. Walk to them and they follow you in through the gate. */
	spawnSurvivor() {
		if (this.survivor || this.inWave) return;
		const spots = [
			V$1(-8.6, 11.6),
			V$1(8.6, 11.8),
			V$1(-8.5, 7.4),
			V$1(8.6, 7.3)
		];
		const pos = spots[this.rescues % spots.length].clone();
		const rig = buildWorker(HELPER);
		this.tint(rig, this.rescues);
		rig.root.position.copy(pos);
		this.scene.add(rig.root);
		const beacon = new THREE.Mesh(new THREE.CylinderGeometry(.5, .7, 9, 16, 1, true), new THREE.MeshBasicMaterial({
			color: 0xffd98a,
			transparent: true,
			opacity: .22,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
			side: THREE.DoubleSide
		}));
		beacon.position.set(pos.x, 4.5, pos.z);
		this.scene.add(beacon);
		const name = NAMES[this.rescues % NAMES.length];
		this.rescues++;
		this.survivor = {
			rig,
			pos,
			name,
			follow: false,
			st: { walk: 0 },
			yaw: 0,
			beacon
		};
		this.hud.showBanner("SURVIVOR SPOTTED!", `The scout sees ${name} hiding by the quarry. Go out the south gate and bring them in`, 4.5);
	}
	/** Each person a slightly different shade, so the builder model does not look like one man many times over. */
	tint(rig, i) {
		const shades = [
			0xffffff,
			0xe6ecff,
			0xfff0dc,
			0xe8ffe8,
			0xffe6e6,
			0xf0e6ff
		];
		rig.root.traverse((o) => {
			const m = o;
			if (!m.isMesh) return;
			m.material = m.material.clone();
			m.material.color.setHex(shades[i % shades.length]);
		});
	}
	addVillager(at, rig) {
		this.villagers++;
		if (this.folk.length >= 8) {
			if (rig) this.scene.remove(rig.root);
			return;
		}
		if (!rig) {
			rig = buildWorker(HELPER);
			this.tint(rig, this.villagers);
			this.scene.add(rig.root);
		}
		this.folk.push({
			rig,
			pos: at.clone(),
			to: at.clone(),
			st: { walk: 0 },
			wait: rand(0, 3),
			yaw: 0
		});
	}
	updatePeople(dt) {
		if (this.scoutPost) {
			const flag = this.scoutPost.getObjectByName("flag");
			if (flag) flag.rotation.y = Math.sin(this.time * 3) * .35;
			animateRig(this.scoutPost.userData.rig, this.scoutPost.userData, 0, 2, false, dt);
		}
		if (this.villagers > 0) {
			this.folkPay += dt;
			if (this.folkPay >= 10) {
				this.folkPay -= 10;
				this.wallet += this.villagers * 2 * (this.world.gatehouse ? 1.5 : 1);
			}
		}
		for (const f of this.folk) {
			const d = tmp4.subVectors(f.to, f.pos).setY(0);
			const len = d.length();
			let sp = 0;
			if (len > .2) {
				sp = 1.3;
				d.multiplyScalar(Math.min(1, sp * dt / len));
				f.pos.add(d);
				f.yaw = dampAngle(f.yaw, Math.atan2(d.x, d.z), 8, dt);
				this.collide(f.pos);
			} else if ((f.wait -= dt) <= 0) {
				f.wait = rand(2, 7);
				f.to.set(rand(-7, this.yardMaxX() - 1), 0, rand(-7.5, 4.5));
			}
			animateRig(f.rig, f.st, sp, 2, false, dt);
			f.rig.root.position.copy(f.pos);
			f.rig.root.rotation.y = f.yaw;
		}
		const sv = this.survivor;
		if (!sv) return;
		sv.beacon.material.opacity = sv.follow ? 0 : .16 + Math.sin(this.time * 3) * .06;
		let sp = 0;
		if (!sv.follow) {
			if (this.pos.distanceTo(sv.pos) < 2.2) {
				sv.follow = true;
				this.hud.showBanner(`${sv.name.toUpperCase()} IS WITH YOU`, "Lead them in through the south gate", 2.6);
			}
		} else {
			const want = tmp4.copy(this.pos);
			if (sv.pos.z > 6 && this.pos.z < 6.4) want.set(0, 0, Math.abs(sv.pos.x) > .8 ? 7.4 : 4.5);
			const d = want.sub(sv.pos).setY(0);
			const len = d.length();
			if (len > 1.3) {
				sp = Math.min(6.2, 2 + len * 1.6);
				d.multiplyScalar(Math.min(1, sp * dt / len));
				sv.pos.add(d);
				sv.yaw = dampAngle(sv.yaw, Math.atan2(d.x, d.z), 10, dt);
				this.collide(sv.pos);
			}
			if (sv.pos.z < 4.8) {
				const reward = 25 + 15 * this.world.open;
				this.wallet += reward;
				this.scene.remove(sv.beacon);
				this.addVillager(sv.pos, sv.rig);
				this.survivor = null;
				this.sfx.build();
				this.vfx.sparks(sv.pos.clone().setY(1.5), 14, 3, 0xffd34a);
				this.hud.showBanner("SURVIVOR RESCUED!", `${sv.name} joins the fort (+${reward} coins). Villagers earn coins for you`, 3.2);
				this.save();
				return;
			}
		}
		animateRig(sv.rig, sv.st, sp, 6, false, dt);
		sv.rig.root.position.copy(sv.pos);
		sv.rig.root.rotation.y = sv.yaw;
	}
	hire(i, instant) {
		const h = this.helpers[i];
		h.active = true;
		h.pos.copy(h.home);
		h.rig.root.visible = true;
		h.rig.root.position.copy(h.pos);
		if (!instant) {
			this.popIn(h.rig.root);
			this.hud.showBanner("HELPER HIRED!", "They carry bricks to the catapults for you");
			this.fx.emit(h.pos.clone().setY(1), 3126106, 24, 4, .8, 1.2, -10, 5);
		}
	}
	upgradeWood(level, instant) {
		this.world.fence.setLevel(level);
		if (!instant) {
			this.hud.showBanner([
				"",
				"THICK LOGS!",
				"IRON BANDS!",
				"STONE WALL!"
			][level], "The fence can take a lot more punishment");
			for (const s of this.world.fence.sections) if (this.world.fence.shown.has(s.tag)) this.fx.emit(V$1((s.x0 + s.x1) / 2, this.horde.fenceZ, .8), [
				0,
				0xc27e45,
				6120558,
				0xa7a49b
			][level], 8, 3, .8, 1.2, -10, 4);
		}
	}
	/** Where a helper's load is most needed: the furnace when it runs low (red bricks only), else the emptiest catapult. */
	neediest(kind, from) {
		const f = this.furnace;
		if (kind === "brick" && f.active && f.input.count < 6 && from.distanceTo(f.inPos) < 22) return {
			st: f.input,
			at: f.inPos
		};
		let best = null, bs = 1e9;
		for (const t of this.throwers) {
			if (!t.active || t.type === "archer" || t.pile.room <= 0) continue;
			const sc = t.pile.count + from.distanceTo(t.padPos) * .5;
			if (sc < bs) {
				bs = sc;
				best = t;
			}
		}
		return best ? {
			st: best.pile,
			at: best.padPos
		} : null;
	}
	/** Helpers fetch bricks from the press (or fire bricks from the furnace) and keep the catapults full. */
	updateHelpers(dt) {
		for (const h of this.helpers) {
			if (!h.active) continue;
			let src = null;
			let bd = 1e9;
			for (const [st, at, min] of [...this.presses.filter((pr) => pr.active).map((pr) => [
				pr.pile,
				pr.padPos,
				3
			]), ...this.furnace.active ? [[
				this.furnace.output,
				this.furnace.outPos,
				0
			]] : []]) {
				const d = h.pos.distanceTo(at);
				if (st.count > min && d < bd) {
					bd = d;
					src = {
						st,
						at
					};
				}
			}
			let target = h.home;
			if (h.goal === "get") {
				const mismatch = src && h.carry.count > 0 && src.st.top !== h.carry.top;
				if (h.carry.room === 0 || h.carry.count > 0 && (!src || mismatch)) h.goal = "give";
				else if (src) target = src.at;
			}
			if (h.goal === "give") {
				if (!h.dest || h.dest.st.room === 0) h.dest = this.neediest(h.carry.top, h.pos);
				if (h.carry.count === 0) {
					h.goal = "get";
					h.dest = null;
					if (src) target = src.at;
				} else if (h.dest) target = h.dest.at;
			}
			const dx = target.x - h.pos.x, dz = target.z - h.pos.z, d = Math.hypot(dx, dz);
			let sp = 0;
			if (d > .3) {
				const step = Math.min(d, this.helperSpeed * dt);
				h.pos.x += dx / d * step;
				h.pos.z += dz / d * step;
				sp = this.helperSpeed;
				h.yaw = dampAngle(h.yaw, Math.atan2(dx, dz), 10, dt);
			}
			this.collide(h.pos);
			h.tick += dt;
			if (h.tick >= .08) {
				h.tick = 0;
				if (h.goal === "get" && src && near$1(h.pos, src.at) && h.carry.room > 0) {
					const want = h.carry.top;
					const e = src.st.pop((k) => want === null || k === want);
					if (e) this.hop(e.m, h.carry, e.k, .22, .9);
				} else if (h.goal === "give" && h.dest && near$1(h.pos, h.dest.at) && h.dest.st.room > 0) {
					const e = h.carry.pop((k) => h.dest.st !== this.furnace.input || k === "brick");
					if (e) this.hop(e.m, h.dest.st, e.k, .22, 1);
					else h.dest = this.neediest(h.carry.top === "brick" ? null : h.carry.top, h.pos);
				}
			}
			animateRig(h.rig, h, sp, this.helperSpeed, h.carry.count > 0, dt);
			h.rig.root.position.copy(h.pos);
			h.rig.root.rotation.y = h.yaw;
		}
	}
	interact(dt) {
		this.xferT += dt;
		if (this.xferT < .04) return;
		this.xferT = 0;
		const p = this.pos;
		const sources = [];
		for (const pr of this.presses) if (pr.active && near$1(p, pr.padPos)) sources.push(pr.pile);
		if (this.furnace.active && near$1(p, this.furnace.outPos)) sources.push(this.furnace.output);
		for (const src of sources) {
			if (this.carry.room <= 0) break;
			const want = this.carry.top;
			const e = src.pop((k) => want === null || k === want);
			if (e) {
				this.hop(e.m, this.carry, e.k, .22, .9);
				this.sfx.pick(this.carry.count);
			}
		}
		for (const t of this.throwers) {
			if (!t.active || t.type === "archer" || !near$1(p, t.padPos) || t.pile.room <= 0) continue;
			const e = this.carry.pop();
			if (e) {
				this.stats.delivered++;
				this.hop(e.m, t.pile, e.k, .22, 1);
				this.sfx.drop(this.carry.count);
			}
		}
		if (this.furnace.active && near$1(p, this.furnace.inPos) && this.furnace.input.room > 0) {
			const e = this.carry.pop((k) => k === "brick");
			if (e) {
				this.hop(e.m, this.furnace.input, e.k, .22, 1);
				this.sfx.drop(this.carry.count);
			}
		}
		for (const cp of this.coinPads) {
			if (!cp.active || !near$1(p, cp.pos) || cp.value <= 0) continue;
			const n = Math.min(cp.value, Math.max(1, Math.ceil(cp.value / 18)));
			cp.value -= n;
			let m;
			const e = cp.stack.count > Math.min(cp.value, 81) ? cp.stack.pop() : null;
			if (e) m = e.m;
			else {
				m = itemMesh("coin");
				m.position.copy(cp.pos).setY(.3);
				this.scene.add(m);
			}
			while (cp.stack.count > Math.min(cp.value, 81)) cp.stack.pop()?.m.removeFromParent();
			this.fly(m, () => this.pos.clone().setY(1.3), .25, 1.2, () => {
				m.removeFromParent();
				this.wallet += n;
				this.stats.collected += n;
				this.sfx.coin();
			});
		}
		const pads = this.quests.filter((q) => q.pad?.group.visible).map((q) => q.pad);
		if (this.repair.group.visible) pads.push(this.repair);
		if (this.dig.group.visible) pads.push(this.dig);
		for (const t of this.throwers) if (t.up.group.visible) pads.push(t.up);
		for (const bp of pads) {
			if (bp.done || !near$1(p, bp.pos, 1) || this.wallet < 1 || bp.needIron > this.iron) continue;
			const chunk = Math.min(Math.floor(this.wallet), bp.left, Math.max(1, Math.ceil(bp.cost / 25)));
			this.wallet -= chunk;
			bp.paid += chunk;
			bp.draw();
			const m = itemMesh("coin");
			m.position.copy(p).setY(1.3);
			this.scene.add(m);
			this.fly(m, () => bp.pos.clone().setY(.1), .22, 1.1, () => m.removeFromParent());
			this.sfx.pay();
			if (bp.left === 0) {
				bp.done = true;
				this.pendingBuys.push({
					bp,
					t: .25
				});
			}
		}
	}
	/** Price tiles are drawn on canvases: redraw them once the web font has arrived. */
	redrawPads() {
		for (const q of this.quests) q.pad?.draw(true);
		for (const t of this.throwers) t.up.draw(true);
		this.repair.draw(true);
		this.dig.draw(true);
	}
	priceUp(t) {
		const next = t.lvl + 1;
		t.up.cost = UP_BASE[t.type] * t.lvl;
		t.up.needIron = [
			0,
			0,
			0,
			8,
			20,
			40
		][next] ?? 0;
		t.up.paid = 0;
		t.up.done = false;
		this.titleUp(t);
		t.up.draw(true);
	}
	titleUp(t) {
		const bp = t.up, next = t.lvl + 1;
		const title = bp.needIron > this.iron ? `LV${next}: NEED ${bp.needIron} IRON` : bp.needIron ? `LV${next} +${bp.needIron} IRON` : `UPGRADE LV${next}`;
		if (title !== bp.title) {
			bp.title = title;
			bp.draw(true);
		}
	}
	/** Stand next to a built weapon and an Upgrade button shows its price; nothing is spent until you tap it. */
	updateUpPads() {
		let best = null, bd = 3.6;
		for (const t of this.throwers) {
			t.up.group.visible = false;
			if (!t.active || t.lvl >= 5) continue;
			const d = Math.min(Math.hypot(this.pos.x - t.pos.x, this.pos.z - t.pos.z), t.type === "archer" ? 99 : Math.hypot(this.pos.x - t.padPos.x, this.pos.z - t.padPos.z));
			if (d < bd) {
				bd = d;
				best = t;
			}
		}
		this.upT = this.running ? best : null;
		const t = this.upT;
		if (!t) {
			this.hud.setUpgrade(null, 0, 0, false);
			return;
		}
		const cost = t.up.cost, iron = t.up.needIron;
		this.hud.setUpgrade(`${WNAME[t.type]} \u00b7 Lv ${t.lvl + 1}`, cost, iron, this.wallet >= cost && this.iron >= iron);
	}
	tryUpgrade() {
		const t = this.upT;
		if (!t) return;
		const cost = t.up.cost, iron = t.up.needIron;
		if (this.wallet < cost || this.iron < iron) {
			this.hud.showBanner(this.iron < iron ? "NEED MORE IRON" : "NOT ENOUGH COINS", this.iron < iron ? `${iron} iron from the quarry` : `${cost} coins`, 1.6);
			return;
		}
		this.wallet -= cost;
		this.upgradeWeapon(t, false);
	}
	upgradeWeapon(t, instant) {
		if (!instant) this.iron = Math.max(0, this.iron - t.up.needIron);
		t.lvl++;
		t.model.group.scale.setScalar(1 + (t.lvl - 1) * .05);
		if (!t.badge) {
			t.badge = new THREE.Sprite(new THREE.SpriteMaterial({
				map: canvasTex(128, 48, () => void 0),
				depthTest: false
			}));
			t.badge.scale.set(1.5, .56, 1);
			t.badge.renderOrder = 12;
			t.badge.position.set(t.pos.x, t.type === "archer" ? 5.2 : 3.4, t.pos.z);
			this.scene.add(t.badge);
		}
		const tex = t.badge.material.map;
		const c = tex.image.getContext("2d");
		c.clearRect(0, 0, 128, 48);
		c.fillStyle = "rgba(14, 16, 20, 0.8)";
		roundRect(c, 4, 4, 120, 40, 10);
		c.fill();
		c.fillStyle = "#e8a33d";
		c.font = "700 26px 'Barlow Condensed', 'Arial Narrow', sans-serif";
		c.textAlign = "center";
		c.textBaseline = "middle";
		c.fillText("LV " + t.lvl, 64, 26);
		tex.needsUpdate = true;
		if (t.lvl < 5) this.priceUp(t);
		else t.up.group.visible = false;
		if (!instant) {
			this.hud.showBanner(`${WNAME[t.type].toUpperCase()} LEVEL ${t.lvl}`, "Hits harder, fires faster, reaches further", 2.2);
			this.fx.emit(t.pos.clone().setY(1.5), 0xffd34a, 30, 5, .9, 1.2, -10, 6);
			this.sfx.build();
			this.save();
		}
	}
	buy(bp) {
		this.fx.emit(bp.pos.clone().setY(.3), 0xffd34a, 30, 5, .9, 1.2, -12, 6);
		bp.group.visible = false;
		const up = this.throwers.find((t) => t.up === bp);
		if (up) {
			this.upgradeWeapon(up, false);
			return;
		}
		if (bp === this.repair) {
			this.fixFence();
			return;
		}
		if (bp === this.dig) {
			this.digDeeper();
			return;
		}
		const q = this.quests.find((x) => x.pad === bp);
		if (q) this.completeQuest(false, q);
	}
	/** Zombies leaning on a section wear its wood down; the wood slowly recovers when left alone. */
	updateFence(dt) {
		const h = this.horde, f = this.world.fence;
		const secs = f.sections.filter((q) => f.shown.has(q.tag));
		const press = /* @__PURE__ */ new Map();
		for (const z of h.list) {
			if (z.dying || z.inside || z.side !== 0 || z.z < h.fenceZ - 1.2) continue;
			const sec = secs.find((q) => z.x >= q.x0 && z.x < q.x1);
			if (sec) press.set(sec, (press.get(sec) ?? 0) + (z.kind === ZKind.Giant ? 12 : z.kind === ZKind.Brute ? 3 : z.kind === ZKind.Bear ? 4 : z.kind === ZKind.Wolf ? 1.2 : z.kind === ZKind.Dog ? .8 : 1.3 * z.scale));
		}
		const armor = [
			1,
			.7,
			.45,
			.3
		][f.level];
		let changed = false;
		for (const sec of secs) {
			if (sec === f.broken) continue;
			const p = press.get(sec) ?? 0;
			const before = sec.hp;
			if (p > 5) {
				sec.hp -= (p - 5) * 1.1 * armor * dt;
				if (Math.random() < dt * (p - 5) * .25) {
					this.fx.emit(V$1(rand(sec.x0, sec.x1), h.fenceZ + .2, .8), 0xb8723d, 2, 2.5, .6, .9, -12, 3);
					this.sfx.creak();
				}
			} else if (p < 3 && sec.hp < sec.max) {
				const fast = this.stone >= 1;
				const add = (fast ? 5 : 2) * dt;
				sec.hp += add;
				if (fast) {
					this.stoneUse += add / 12;
					if (this.stoneUse >= 1) {
						this.stoneUse -= 1;
						this.stone--;
					}
				}
			}
			sec.hp = clamp(sec.hp, 0, sec.max);
			if (Math.abs(sec.hp - before) > 1e-4) changed = true;
			if (sec.hp <= 0 && !f.broken) this.breakSection(sec);
		}
		this.fenceRefreshT += dt;
		if (changed && this.fenceRefreshT > .15) {
			this.fenceRefreshT = 0;
			f.refresh();
		}
	}
	breakSection(sec) {
		const f = this.world.fence, h = this.horde;
		f.broken = sec;
		const x = (sec.x0 + sec.x1) / 2;
		h.breach = {
			x,
			w: (sec.x1 - sec.x0) / 2
		};
		f.refresh();
		this.repair.pos.set(clamp(x, -6, YARDS[this.world.open - 1][1] - 2.5), 0, -5.2);
		this.repair.group.position.copy(this.repair.pos);
		this.repair.paid = 0;
		this.repair.done = false;
		this.repair.draw();
		this.popIn(this.repair.group);
		this.repair.group.visible = true;
		this.hud.showBanner("THE WOOD GAVE WAY!", "Pay to repair it, and watch out", 3);
		this.sfx.alarm();
		this.fx.emit(V$1(x, h.fenceZ, .6), 0xc27e45, 30, 5, .9, 1.6, -12, 5);
	}
	fixFence() {
		const f = this.world.fence;
		for (const s of f.sections) s.hp = s.max;
		f.broken = null;
		this.horde.breach = null;
		this.repair.group.visible = false;
		f.refresh();
		const used = Math.min(25, Math.floor(this.stone));
		this.stone -= used;
		this.hud.showBanner("FENCE REPAIRED", used ? `${used} stone used` : "", 1.8);
	}
	/** Weakest section, as a percentage. */
	woodPct() {
		const f = this.world.fence;
		let k = 1;
		for (const s of f.sections) if (f.shown.has(s.tag)) k = Math.min(k, s.hp / s.max);
		return k * 100;
	}
	updateHorde(dt) {
		const h = this.horde;
		if (this.running) this.updateWaves(dt);
		h.eastX = this.yardMaxX() + .45;
		h.climbable = this.world.fence.level < 3;
		h.update(dt, { pos: this.pos }, { maxX: this.yardMaxX() }, (z) => this.hitPlayer(z));
		if (this.spikeDps > 0) for (const z of h.list) {
			if (z.dying || !z.atFence || z.side !== 0) continue;
			z.hp -= this.spikeDps * dt;
			if (z.hp <= 0) {
				z.dying = .001;
				this.fx.emit(V$1(z.x, z.z, .8), 8003354, 4, 2, .5, .9, -14, 3);
				this.dropCoins(z);
			}
		}
	}
	/** Attacks come in waves with a break between them; each level ends with a big horde, and the last one ends the game. */
	updateWaves(dt) {
		const h = this.horde;
		if (!this.inWave) {
			if (this.quest.id === "end") return;
			this.calm -= dt;
			if (this.scoutPost && !this.scoutSaid && this.calm < 21 && this.calm > 4) this.scoutReport();
			if (this.calm <= 0) this.startWave();
			return;
		}
		if (this.waveLeft > 0) {
			this.spawnAcc += dt * 3.5;
			while (this.spawnAcc >= 1 && this.waveLeft > 0) {
				this.spawnAcc -= 1;
				this.waveLeft--;
				const w = this.wave;
				const brute = Math.min(.22, .03 + w * .012);
				const dog = w >= 2 ? Math.min(.25, .08 + w * .015) : 0;
				const wolf = w >= 3 ? Math.min(.12, (w - 2) * .02) : 0;
				const r = Math.random();
				if (r < wolf) {
					const lead = this.spawnFoe(ZKind.Wolf);
					for (let k = 0; k < 2 && lead; k++) {
						const m = this.spawnFoe(ZKind.Wolf);
						if (m) {
							m.side = lead.side;
							m.rise = lead.rise;
							m.x = lead.side ? lead.x + rand(-1, 1) : clamp(lead.x + rand(-1.2, 1.2), h.minX + .5, h.maxX - .5);
							m.z = lead.z + rand(-1, 1);
							m.tx = lead.tx + rand(-1, 1);
						}
					}
				} else this.spawnFoe(r < wolf + dog ? ZKind.Dog : r < wolf + dog + brute ? ZKind.Brute : ZKind.Walker);
			}
		} else {
			this.waveT += dt;
			if (!h.list.some((z) => z.surge && !z.dying) || this.waveT > 100 && !this.bossLive) {
				for (const z of h.list) z.surge = false;
				this.endWave();
			}
		}
	}
	/** Storm light: dark sky, rain, lightning and thunder; and the water's ripples. */
	updateWeather(dt) {
		this.storm += (this.stormTo - this.storm) * Math.min(1, dt * .35);
		const k = this.storm;
		if (k > .6 && Math.random() < dt * .12) {
			this.flash = 1;
			setTimeout(() => this.sfx.thunder(), 300 + Math.random() * 1500);
		}
		this.flash = Math.max(0, this.flash - dt * 5);
		const f = this.flash > .5 || this.flash > .2 && this.flash < .35 ? this.flash : 0;
		this.light.intensity = 2.5 * (1 - .72 * k) + f * 3;
		this.hemi.intensity = 1.55 * (1 - .42 * k) + f * 2;
		this.renderer.toneMappingExposure = 1.05 - .17 * k;
		const sky = this.scene.background;
		sky.copy(this.skyClear).lerp(this.skyStorm, k);
		if (f) sky.lerp(new THREE.Color(0xdfe8f5), f * .6);
		const fog = this.scene.fog;
		fog.color.copy(sky);
		fog.near = 55 - 30 * k;
		fog.far = 120 - 45 * k;
		this.vfx.rain = k;
		this.water.tick(this.time, k);
	}
	startWave() {
		this.wave++;
		this.inWave = true;
		this.waveSides = [0];
		if (this.doneIds.has("tw")) this.waveSides.push(1);
		if (this.doneIds.has("te")) this.waveSides.push(2);
		this.waveT = 0;
		const lvl = this.hordeDue();
		if (lvl) {
			this.bossLive = true;
			const [n, brutes, big] = [
				[
					80,
					7,
					0
				],
				[
					150,
					20,
					1
				],
				[
					210,
					30,
					2
				],
				[
					280,
					42,
					4
				]
			][lvl - 1];
			const giants = this.wave >= 10 ? big : 0;
			for (let i = 0; i < brutes + (big - giants) * 4; i++) this.spawnFoe(ZKind.Brute);
			for (let i = 0; i < lvl * 3; i++) this.spawnFoe(ZKind.Bear);
			for (let i = 0; i < giants; i++) this.spawnBoss(250 + lvl * 300, i === 0);
			this.waveLeft = n;
			this.waveSize = n + brutes + (big - giants) * 4 + giants + lvl * 3;
			this.hud.showBanner(lvl === 4 ? "THE GIANT HORDE!" : `LEVEL ${lvl} HORDE!`, "Hold the fence", 3);
		} else {
			const open = this.world.open;
			this.waveLeft = Math.min(260, 20 + this.wave * 8 + (open - 1) * 20);
			this.waveSize = this.waveLeft;
			const boss = this.wave >= 10 ? 1 : 0;
			if (boss) this.spawnBoss(40 + this.wave * 40 + (open - 1) * 60, true);
			const bears = this.wave >= 4 ? Math.min(10, Math.floor((this.wave - 2) / 2)) : 0;
			for (let i = 0; i < bears; i++) this.spawnFoe(ZKind.Bear);
			this.waveSize += boss + bears;
			this.hud.showBanner(`WAVE ${this.wave}`, `From ${this.sideNames()}!`, 2.4);
		}
		this.stormTo = this.wave >= 3 && this.wave % 3 === 0 ? 1 : 0;
		this.sfx.alarm();
	}
	/** One member of a wave: every wave they are a little tougher and faster. */
	/** Which wall the next zombie goes for: the north always, the flanks once their towers stand. */
	pickSide() {
		const s = this.waveSides;
		if (s.length === 1 || Math.random() < .5) return 0;
		return s[1 + Math.floor(Math.random() * (s.length - 1))];
	}
	spawnFoe(kind) {
		const z = this.horde.spawn(kind, true, false, this.pickSide());
		if (!z) return null;
		const w = Math.max(0, this.wave - 1);
		z.hp = z.maxHp = Math.ceil(z.hp * (1 + w * .1));
		z.speed *= Math.min(1.35, 1 + w * .02);
		return z;
	}
	/** A giant leading the wave: huge, tough, and worth a lot of coins. */
	spawnBoss(hp, announce) {
		const z = this.horde.spawn(ZKind.Giant, true);
		if (!z) return;
		z.boss = true;
		z.hp = z.maxHp = hp;
		if (announce) this.bossZ = z;
	}
	sideNames() {
		const n = this.waveSides.map((k) => [
			"the north",
			"the pond",
			"the east"
		][k]);
		return n.length === 1 ? n[0] : n.slice(0, -1).join(", ") + " and " + n[n.length - 1];
	}
	endWave() {
		this.inWave = false;
		this.calm = 30;
		if (this.bossLive) {
			this.bossCleared = true;
			return;
		}
		this.hud.showBanner(`WAVE ${this.wave} BEATEN!`, `Next wave in ${this.calm} seconds`, 2.4);
		this.scoutSaid = false;
		if (this.scoutPost && this.wave % 2 === 0 && !this.survivor) setTimeout(() => this.spawnSurvivor(), 3200);
	}
	update(dt) {
		this.time += dt;
		if (this.running) {
			this.movePlayer(dt);
			this.interact(dt);
		}
		for (const pr of this.presses) if (pr.active) pr.update(dt, this);
		this.world.update(dt);
		if (this.furnace.active) this.furnace.update(dt, this);
		for (const b of this.belts) if (b.active) b.update(dt, this);
		this.beltTex.offset.y -= dt * 5.2 * 1.4;
		for (const t of this.throwers) if (t.active) t.update(dt, this);
		this.updateHelpers(dt);
		this.updatePeople(dt);
		this.updateMiners(dt);
		this.updateLumber(dt);
		this.updateUpPads();
		if (this.qbelt.active) this.qbelt.update(dt, this);
		this.updateShots(dt);
		this.updateFlyers(dt);
		this.updatePops(dt);
		for (let i = this.pendingBuys.length - 1; i >= 0; i--) {
			const b = this.pendingBuys[i];
			b.t -= dt;
			if (b.t <= 0) {
				this.pendingBuys.splice(i, 1);
				this.buy(b.bp);
			}
		}
		this.fx.update(dt);
		this.updateWeather(dt);
		this.vfx.update(dt, this.time, this.camera, this.camTarget);
		this.updateHorde(dt);
		this.updateFence(dt);
		this.updateQuest();
		this.updateCamera(dt);
		this.updateHud(dt);
		this.saveT += dt;
		if (this.saveT > 4) {
			this.saveT = 0;
			this.save();
		}
	}
	updateShots(dt) {
		for (let i = this.shots.length - 1; i >= 0; i--) {
			const s = this.shots[i];
			s.t += dt / s.dur;
			const t = Math.min(1, s.t);
			const prev = tmp.copy(s.m.position);
			s.m.position.lerpVectors(s.from, s.to, t);
			s.m.position.y += s.h * 4 * t * (1 - t);
			if (s.w === "ballista" || s.w === "archer") s.m.lookAt(prev);
			else {
				s.m.rotation.x += dt * 9;
				s.m.rotation.z += dt * 5;
			}
			if (s.k === "fire" && s.w !== "ballista" && s.w !== "archer" && Math.random() < .8) this.vfx.ember(s.m.position);
			if (s.t >= 1) {
				this.shots.splice(i, 1);
				this.impact(s);
			}
		}
	}
	updateFlyers(dt) {
		for (let i = this.flyers.length - 1; i >= 0; i--) {
			const f = this.flyers[i];
			f.t += dt / f.dur;
			if (f.t <= 0) continue;
			const t = Math.min(1, f.t);
			const to = f.to();
			f.m.position.lerpVectors(f.from, to, t);
			f.m.position.y += f.h * 4 * t * (1 - t);
			if (f.spin) f.m.rotation.y += dt * f.spin;
			if (f.t >= 1) {
				this.flyers.splice(i, 1);
				f.done();
			}
		}
	}
	updatePops(dt) {
		for (let i = this.pops.length - 1; i >= 0; i--) {
			const p = this.pops[i];
			p.t += dt / .5;
			p.o.scale.setScalar(Math.max(.01, easeOutBack(Math.min(1, p.t))));
			if (p.t >= 1) {
				p.o.scale.setScalar(1);
				this.pops.splice(i, 1);
			}
		}
	}
	updateQuest() {
		const q = this.quest;
		if (q.done?.() && !q.cost && q.id !== "end") this.completeQuest();
	}
	goal() {
		if (this.repair.group.visible) return this.repair.pos;
		if (this.dig.group.visible && this.reserve <= 0) return this.dig.pos;
		const sv = this.survivor;
		if (sv && !this.inWave) return sv.follow ? sv.pos.z > 5.6 ? tmp4.set(0, 0, 3) : null : sv.pos;
		const q = this.quest;
		if (q.cost && q.pad) return q.pad.pos;
		return q.target?.() ?? null;
	}
	camOffset() {
		return this.camera.aspect < .9 ? tmp2.set(3.6, 15.5, 10.2) : tmp2.set(5.5, 14, 10);
	}
	updateCamera(dt) {
		const off = this.camOffset();
		const want = tmp3.set(this.pos.x + .3, 0, this.pos.z > 5 ? this.pos.z + 1.5 : Math.max(this.pos.z - 6, -16));
		if (!this.running) want.set(0 + Math.sin(this.time * .15) * 3, 0, -5);
		this.camTarget.x = damp(this.camTarget.x, want.x, 5, dt);
		this.camTarget.z = damp(this.camTarget.z, want.z, 5, dt);
		this.camera.position.copy(this.camTarget).add(off);
		this.camera.lookAt(this.camTarget);
		if (this.shake > 0) {
			this.shake = Math.max(0, this.shake - dt);
			this.camera.position.x += rand(-1, 1) * this.shake;
			this.camera.position.y += rand(-1, 1) * this.shake;
		}
		this.light.position.set(this.camTarget.x - 9, 20, this.camTarget.z + 8);
		this.light.target.position.set(this.camTarget.x, 0, this.camTarget.z);
	}
	updateHud(dt) {
		const h = this.hud;
		h.tick(dt);
		h.setCoins(this.wallet);
		const q = this.quest;
		const repairing = this.repair.group.visible;
		const waitFor = q.boss && !this.bossLive ? BOSS_WAVE[q.boss - 1] : 0;
		const early = waitFor && this.wave + 1 < waitFor;
		const text = repairing ? "The fence is broken: repair it!" : early ? `Hold out until wave ${waitFor}: then the ${q.boss === 4 ? "giant horde" : `level ${q.boss} horde`} comes` : q.text;
		let prog = null;
		if (!repairing && q.cost && q.pad) prog = q.pad.paid / q.cost;
		if (!repairing && early) prog = clamp(this.wave / (waitFor - 1), 0, 1);
		if (!repairing && q.boss && this.bossLive && this.inWave) prog = clamp(1 - (this.horde.list.filter((z) => z.surge && !z.dying).length + this.waveLeft) / this.waveSize, 0, 1);
		const lvl = q.lvl ?? 4;
		const wv = q.id === "end" ? "ALL WAVES BEATEN" : this.inWave ? `WAVE ${this.wave}` : `NEXT WAVE ${Math.ceil(this.calm)}s`;
		h.setLevel(`LEVEL ${lvl} · ${YARD_NAMES[lvl - 1]} · ${wv}`);
		if (q.id === "end") h.setWave("ALL WAVES BEATEN", "", null, false);
		else if (this.inWave) {
			const left = this.horde.list.filter((z) => z.surge && !z.dying).length + this.waveLeft;
			h.setWave(q.boss && this.bossLive ? `LEVEL ${q.boss} HORDE` : `WAVE ${this.wave}`, `${left} left · ${this.waveSides.map((k) => [
				"north",
				"west",
				"east"
			][k]).join(" · ")}`, clamp(1 - left / Math.max(1, this.waveSize), 0, 1), false);
		} else {
			const sec = Math.ceil(this.calm);
			h.setWave(`WAVE ${this.wave + 1} IN ${sec}`, this.hordeDue(this.wave + 1) ? "The level horde is next!" : "Get the weapons loaded", 1 - this.calm / 30, sec <= 5);
			if (sec <= 5 && sec !== this.lastTick && this.running) {
				this.lastTick = sec;
				this.sfx.tick();
			}
		}
		h.setStone(this.stone, this.quarryOn ? this.reserve : null);
		h.setStock(this.iron, this.spears, this.villagers);
		const b = this.bossZ;
		if (b && (b.dying || !this.horde.list.includes(b))) this.bossZ = null;
		h.setBoss(this.bossZ ? this.bossZ.hp / this.bossZ.maxHp : null);
		h.setQuest(this.quests.filter((x) => x.lvl === lvl && this.doneIds.has(x.id)).length + 1, text, prog);
		const wood = this.woodPct();
		h.setFence(wood < 90 || this.horde.breach ? wood : null);
		const g = this.running ? this.goal() : null;
		const mk = this.marker;
		mk.arrow.visible = mk.ring.visible = !!g;
		if (g) {
			const over = this.quest.boss ? 0 : 1.1;
			mk.arrow.position.set(g.x, over + .6 + Math.abs(Math.sin(this.time * 3.5)) * .45, g.z);
			mk.arrow.rotation.y = this.time * 1.5;
			mk.arrow.visible = !this.quest.boss || repairing;
			mk.ring.position.set(g.x, .09, g.z);
			mk.ring.scale.setScalar(1 + Math.sin(this.time * 4) * .06);
			mk.ring.visible = mk.arrow.visible && Math.hypot(g.x - this.pos.x, g.z - this.pos.z) > 1.4;
			const p = tmp3.copy(g).setY(1).project(this.camera);
			if ((p.z > 1 || Math.abs(p.x) > .92 || Math.abs(p.y) > .88) && mk.arrow.visible) {
				let x = p.x, y = p.y;
				if (p.z > 1) {
					x = -x;
					y = -y;
				}
				const k = Math.max(Math.abs(x) / .85, Math.abs(y) / .78);
				x /= k;
				y /= k;
				const W = innerWidth, H = innerHeight;
				h.setEdge((x + 1) / 2 * W, (1 - y) / 2 * H, Math.atan2(-y, x), true);
			} else h.setEdge(0, 0, 0, false);
		} else h.setEdge(0, 0, 0, false);
	}
	render() {
		this.renderer.render(this.scene, this.camera);
	}
	resize() {
		const w = innerWidth, h = innerHeight;
		this.renderer.setSize(w, h, false);
		this.camera.aspect = w / h;
		this.camera.fov = this.camera.aspect < .9 ? 50 : 42;
		this.camera.updateProjectionMatrix();
	}
	start() {
		this.running = true;
		this.sfx.unlock();
		this.camTarget.set(this.pos.x, 0, this.pos.z);
		if (this.qi === 0) {
			this.hud.showBanner("HOLD THE FORT", "Feed the catapults, stop the horde", 2.8);
			setTimeout(() => this.tellChapter(0), 3e3);
		}
		this.refreshPads();
	}
	save() {
		const data = {
			v: 2,
			t: Date.now(),
			done: [...this.doneIds],
			wallet: Math.floor(this.wallet),
			kills: this.stats.kills,
			stone: this.stone,
			reserve: this.reserve,
			dig: this.digTier,
			wave: this.wave,
			iron: this.iron,
			wood: this.wood,
			spears: this.spears,
			lv: this.throwers.map((t) => t.lvl),
			folk: this.villagers
		};
		Game.writeLocal(data);
		this.cloud.queue(data);
	}
	/** The save kept in this browser, or null. */
	static readLocal() {
		try {
			return JSON.parse(localStorage.getItem(SAVE$1) ?? "null");
		} catch {
			return null;
		}
	}
	static writeLocal(data) {
		try {
			localStorage.setItem(SAVE$1, JSON.stringify(data));
		} catch {}
	}
	load() {
		let s = null;
		try {
			s = JSON.parse(localStorage.getItem(SAVE$1) ?? "null");
		} catch {
			s = null;
		}
		if (!s) return;
		const done = new Set(s.v === 1 ? [
			"pick",
			"load",
			"cash",
			"b1",
			"t2",
			"b2",
			"arms",
			"press",
			"expand",
			"furnace",
			"bake",
			"t3",
			"b3",
			"t4",
			"b4",
			"boss",
			"end"
		].slice(0, s.qi ?? 0) : s.v === 2 ? s.done ?? [] : []);
		if (done.has("expand")) done.add("boss1");
		for (const [id, after] of [
			["scout", "boss"],
			["gatehouse", "boss3"],
			["towers", "boss4"]
		]) if (done.has(after)) done.add(id);
		for (const q of this.quests) if (done.has(q.id)) this.completeQuest(true, q);
		if (done.has("load")) this.stats.delivered = 1;
		if (done.has("cash")) this.stats.collected = 1;
		this.wallet = s.wallet ?? 0;
		if (!done.has("quarry")) this.wallet = Math.max(this.wallet, 15);
		this.stats.kills = s.kills ?? 0;
		this.stone = s.stone ?? 80;
		this.reserve = s.reserve ?? 1e4;
		this.digTier = s.dig ?? 0;
		this.wave = s.wave ?? this.wave;
		this.iron = s.iron ?? 0;
		this.wood = s.wood ?? 0;
		this.spears = s.spears ?? 0;
		for (let i = 0; i < (s.folk ?? 0); i++) this.addVillager(V$1(rand(-6, 6), rand(-6, 3)));
		(s.lv ?? []).forEach((n, i) => {
			const t = this.throwers[i];
			while (t && t.lvl < Math.min(5, n)) this.upgradeWeapon(t, true);
		});
		if (this.quest.id === "end") {
			this.inWave = false;
			for (const z of this.horde.list) z.dying = .6;
		}
	}
	static reset() {
		try {
			localStorage.removeItem(SAVE$1);
		} catch {}
	}
	get hasSave() {
		return this.doneIds.size > 0;
	}
	debug() {
		if (!location.search.includes("debug")) return;
		window.__sf = {
			game: this,
			tp: (x, z) => this.pos.set(x, 0, z),
			coins: (n) => this.wallet += n,
			skip: () => this.completeQuest()
		};
	}
};
var tmp2 = new THREE.Vector3();
var tmp3 = new THREE.Vector3();
var tmp4 = new THREE.Vector3();
/** each level's big horde comes no sooner than this wave */
var BOSS_WAVE = [
	6,
	14,
	24,
	36
];
var GATE_TOWERS = [new THREE.Vector3(-2.65, 0, 6), new THREE.Vector3(2.65, 0, 6)];
var Fx = class {
	scene;
	live = [];
	free = [];
	geo = new THREE.BoxGeometry(.14, .14, .14);
	mats = /* @__PURE__ */ new Map();
	constructor(scene) {
		this.scene = scene;
	}
	/** Little cubes that burst out and fall. */
	emit(at, color, n, speed, life = .6, size = 1, g = -14, up = 4) {
		let m = this.mats.get(color);
		if (!m) this.mats.set(color, m = new THREE.MeshStandardMaterial({
			color,
			roughness: .7
		}));
		for (let i = 0; i < n && this.live.length < 420; i++) {
			const mesh = this.free.pop() ?? new THREE.Mesh(this.geo, m);
			mesh.material = m;
			mesh.position.copy(at);
			mesh.rotation.set(rand(0, 3), rand(0, 3), 0);
			const a = rand(0, Math.PI * 2), s = speed * rand(.4, 1);
			this.live.push({
				m: mesh,
				v: new THREE.Vector3(Math.cos(a) * s, up * rand(.6, 1.2), Math.sin(a) * s),
				life,
				max: life,
				g,
				s: size * rand(.7, 1.3)
			});
			this.scene.add(mesh);
		}
	}
	/** Jet of flame particles that rise as they fly. */
	spray(at, dx, dz, n, speed) {
		const cols = [
			0xffe15a,
			0xffa21a,
			0xff5a1a
		];
		for (let i = 0; i < n && this.live.length < 420; i++) {
			const color = cols[i % 3];
			let m = this.mats.get(color);
			if (!m) this.mats.set(color, m = new THREE.MeshStandardMaterial({
				color,
				roughness: .6,
				emissive: color,
				emissiveIntensity: .8
			}));
			const mesh = this.free.pop() ?? new THREE.Mesh(this.geo, m);
			mesh.material = m;
			mesh.position.copy(at);
			const s = speed * rand(.7, 1.1);
			const life = rand(.45, .7);
			this.live.push({
				m: mesh,
				v: new THREE.Vector3(dx * s + rand(-1.4, 1.4), rand(-.6, .9), dz * s + rand(-1.4, 1.4)),
				life,
				max: life,
				g: 2.5,
				s: rand(1.6, 2.6)
			});
			this.scene.add(mesh);
		}
	}
	update(dt) {
		for (let i = this.live.length - 1; i >= 0; i--) {
			const b = this.live[i];
			b.life -= dt;
			if (b.life <= 0) {
				b.m.removeFromParent();
				this.free.push(b.m);
				this.live.splice(i, 1);
				continue;
			}
			b.v.y += b.g * dt;
			b.m.position.addScaledVector(b.v, dt);
			if (b.m.position.y < .05) {
				b.m.position.y = .05;
				b.v.multiplyScalar(.5);
				b.v.y = Math.abs(b.v.y) * .3;
			}
			b.m.rotation.x += dt * 6;
			b.m.scale.setScalar(b.s * Math.min(1, b.life / b.max * 2));
		}
	}
};
// src/forest/models.ts
/**
* Timber Camp models: pines, saw benches, conveyor belts, trucks, forklifts, the crew bus,
* the warehouse and the furniture factory. All built from simple shapes and the shared wood,
* bark and steel surfaces.
*/
var V = (x, z, y = 0) => new THREE.Vector3(x, y, z);
var woodM = null;
/** sawn boards, with the shared wood-grain surface */
function wood() {
	return woodM ??= surface(new THREE.MeshStandardMaterial({
		color: 0xc9a27a,
		roughness: .9
	}), "plank");
}
function adder(g) {
	return (geo, m, x, y, z, parent = g) => {
		const o = new THREE.Mesh(geo, m);
		o.position.set(x, y, z);
		o.castShadow = o.receiveShadow = true;
		parent.add(o);
		return o;
	};
}
/** Pine needles painted on a canvas: dark green with lighter strokes. */
function needleTexture() {
	const t = canvasTex(256, 256, (c) => {
		c.fillStyle = "#2d4a2a";
		c.fillRect(0, 0, 256, 256);
		const r = seeded(5);
		for (let i = 0; i < 2600; i++) {
			const x = r() * 256, y = r() * 256, l = 6 + r() * 12;
			const g = 60 + r() * 70;
			c.strokeStyle = `rgba(${g * .55},${g + 30},${g * .5},${.35 + r() * .4})`;
			c.lineWidth = 1 + r();
			c.beginPath();
			c.moveTo(x, y);
			c.lineTo(x + (r() - .5) * 6, y + l);
			c.stroke();
		}
	});
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.repeat.set(3, 2);
	return t;
}
var pine = null;
/** A pine: a tapering trunk and five drooping tiers of needles. Geometry stands at the origin. */
function pineParts() {
	if (pine) return pine;
	const trunk = new THREE.CylinderGeometry(.13, .27, 4.6, 10).translate(0, 2.3, 0);
	const pos = [], nor = [], uv = [];
	for (let i = 0; i < 5; i++) {
		const k = i / 4;
		const r = 1.7 - k * 1.15, h = 1.5 - k * .35;
		const c = new THREE.ConeGeometry(r, h, 11, 2, true).translate(0, 1.9 + i * .82, 0);
		const p = c.attributes.position;
		for (let j = 0; j < p.count; j++) {
			const x = p.getX(j), z = p.getZ(j), d = Math.hypot(x, z);
			const wob = 1 + Math.sin(Math.atan2(z, x) * 5 + i * 1.7) * .08;
			p.setXYZ(j, x * wob, p.getY(j) - d / r * .22, z * wob);
		}
		c.computeVertexNormals();
		const n = c.toNonIndexed();
		pos.push(...n.attributes.position.array);
		nor.push(...n.attributes.normal.array);
		uv.push(...n.attributes.uv.array);
	}
	const leaves = new THREE.BufferGeometry();
	leaves.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
	leaves.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
	leaves.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
	const bark = surface(new THREE.MeshStandardMaterial({
		color: 0xcfb69a,
		roughness: .95
	}), "bark");
	const needles = new THREE.MeshStandardMaterial({
		map: needleTexture(),
		roughness: .9,
		side: THREE.DoubleSide
	});
	needles.name = "needles";
	return pine = {
		trunk,
		leaves,
		bark,
		needles
	};
}
/** A small sign: a few words and, if given, a patience bar that runs from green to red. */
var Tag = class {
	sprite;
	c;
	tex;
	key = "";
	constructor(scene, w = 1.25) {
		this.c = document.createElement("canvas");
		this.c.width = 192;
		this.c.height = 72;
		this.tex = new THREE.CanvasTexture(this.c);
		this.tex.colorSpace = THREE.SRGBColorSpace;
		this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({
			map: this.tex,
			depthTest: false,
			transparent: true
		}));
		this.sprite.scale.set(w, w * .375, 1);
		this.sprite.renderOrder = 6;
		scene.add(this.sprite);
	}
	draw(text, p, color = "#ffffff", plate = true) {
		const q = p === null ? -1 : Math.round(clamp(p, 0, 1) * 24);
		const key = `${text}|${q}|${color}`;
		if (key === this.key) return;
		this.key = key;
		const c = this.c.getContext("2d");
		c.clearRect(0, 0, 192, 72);
		if (plate) {
			c.fillStyle = "rgba(14, 16, 20, 0.78)";
			roundRect(c, 4, 4, 184, 64, 14);
			c.fill();
		}
		let fs = 32;
		c.font = `800 ${fs}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
		while (c.measureText(text).width > 172 && fs > 18) c.font = `800 ${--fs}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
		c.textAlign = "center";
		c.textBaseline = "middle";
		if (!plate) {
			c.lineWidth = 6;
			c.strokeStyle = "rgba(0, 0, 0, 0.6)";
			c.strokeText(text, 96, 37);
		}
		c.fillStyle = color;
		c.fillText(text, 96, p === null ? 37 : 28);
		if (p !== null) {
			c.fillStyle = "rgba(255, 255, 255, 0.15)";
			roundRect(c, 20, 48, 152, 10, 5);
			c.fill();
			if (q > 0) {
				c.fillStyle = `hsl(${q / 24 * 115}, 75%, 50%)`;
				roundRect(c, 20, 48, Math.max(10, 152 * q / 24), 10, 5);
				c.fill();
			}
		}
		this.tex.needsUpdate = true;
	}
	dispose() {
		this.sprite.removeFromParent();
		this.tex.dispose();
		this.sprite.material.dispose();
	}
};
/** A big painted sign board (for the warehouse and the factory). */
function signBoard(text, w, h) {
	const tex = canvasTex(512, Math.round(512 * h / w), (c) => {
		c.fillStyle = "#2a2e34";
		c.fillRect(0, 0, c.canvas.width, c.canvas.height);
		c.fillStyle = "#ffd98a";
		c.font = `800 ${Math.round(c.canvas.height * .62)}px 'Barlow Condensed', sans-serif`;
		c.textAlign = "center";
		c.textBaseline = "middle";
		c.fillText(text, 256, c.canvas.height * .54);
	});
	return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
}
/**
* An open-air saw bench, built along +x with the blade at the origin: a roller table, a big guarded
* blade, a motor with a belt and a control box. The log runs from -x to +x.
*/
function buildSawBench() {
	const g = new THREE.Group();
	const add = adder(g);
	const steel = mat(8028812, .45, .3), dark = mat(3816770, .6, .25), orange = mat(0xe07a1f, .5, .1), yellow = mat(0xe8b923, .55, .05);
	add(rbox(6.4, .1, 2.6, .02), wood(), 0, .05, 0);
	for (const z of [-.36, .36]) {
		add(rbox(5.4, .1, .08, .01), steel, 0, .88, z);
		for (const x of [
			-2.5,
			-1.2,
			1.2,
			2.5
		]) add(rbox(.08, .8, .08, .01), steel, x, .45, z);
	}
	const rollers = [];
	for (let x = -2.45; x <= 2.5; x += .42) {
		if (Math.abs(x) < .4) continue;
		const r = add(new THREE.CylinderGeometry(.05, .05, .7, 10), mat(0xb0b6be, .35, .35), x, .9, 0);
		r.rotation.x = Math.PI / 2;
		r.userData.keep = true;
		rollers.push(r);
	}
	const blade = new THREE.Group();
	blade.position.set(0, .72, 0);
	const disc = new THREE.Mesh(new THREE.CylinderGeometry(.62, .62, .025, 40), mat(0xd8dde3, .3, .35));
	disc.rotation.x = Math.PI / 2;
	const hub = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, .06, 16), dark);
	hub.rotation.x = Math.PI / 2;
	blade.add(disc, hub);
	for (let i = 0; i < 30; i++) {
		const tooth = new THREE.Mesh(new THREE.ConeGeometry(.04, .09, 4), mat(0xb8bec6, .3, .4));
		const a = i / 30 * Math.PI * 2;
		tooth.position.set(Math.cos(a) * .65, Math.sin(a) * .65, 0);
		tooth.rotation.z = a - Math.PI / 2;
		blade.add(tooth);
	}
	for (let i = 0; i < 3; i++) {
		const s = new THREE.Mesh(rbox(.9, .05, .03, .005), mat(5922920, .4, .3));
		s.rotation.z = i * Math.PI / 3;
		blade.add(s);
	}
	blade.traverse((o) => {
		o.userData.keep = true;
		o.castShadow = true;
	});
	g.add(blade);
	for (const z of [-.07, .07]) {
		const guard = add(new THREE.TorusGeometry(.76, .035, 6, 28, Math.PI * .8), orange, 0, .72, z);
		guard.rotation.z = Math.PI * .1;
	}
	const motor = add(new THREE.CylinderGeometry(.22, .22, .5, 16), yellow, -.7, .3, .6);
	motor.rotation.x = Math.PI / 2;
	const belt = add(rbox(.06, .7, .04, .01), dark, -.35, .5, .45);
	belt.rotation.z = -.95;
	add(rbox(.06, .95, .06, .01), steel, -1.6, .5, .75);
	add(rbox(.3, .4, .18, .03), yellow, -1.6, 1.15, .75);
	const btn = add(new THREE.CylinderGeometry(.05, .05, .04, 12), mat(0xd02020, .4, 0, 0xa00000, .4), -1.6, 1.2, .85);
	btn.rotation.x = Math.PI / 2;
	mergeByMaterial(g);
	return {
		g,
		blade,
		rollers
	};
}
var cutMats = /* @__PURE__ */ new Map();
/**
* The log being cut and the planks coming out of it, clipped at the blade so the part before the blade
* is still a log and the part past it is boards. `axis` is the way the log travels; `at` is the blade's
* world coordinate along it.
*/
function cutPieces(axis, at) {
	const key = `${axis}${at}`;
	let m = cutMats.get(key);
	if (!m) {
		const n = axis === "x" ? V(1, 0) : V(0, 0);
		if (axis === "z") n.set(0, 0, 1);
		const before = new THREE.Plane(n.clone().negate(), at), after = new THREE.Plane(n.clone(), -at);
		const copy = (src, p) => {
			const c = src.clone();
			c.onBeforeCompile = src.onBeforeCompile;
			c.customProgramCacheKey = src.customProgramCacheKey;
			c.clippingPlanes = [p];
			return c;
		};
		m = {
			log: itemMesh("log").material.map((x) => copy(x, before)),
			plank: copy(itemMesh("plank").material, after)
		};
		cutMats.set(key, m);
	}
	const log = itemMesh("log");
	log.material = m.log;
	const planks = new THREE.Group();
	for (let i = 0; i < 3; i++) {
		const p = itemMesh("plank");
		p.material = m.plank;
		p.scale.set(.9, 1, 1.15);
		p.position.y = -.08 + i * .075;
		planks.add(p);
	}
	if (axis === "z") log.rotation.y = planks.rotation.y = Math.PI / 2;
	log.visible = planks.visible = false;
	return {
		log,
		planks
	};
}
var beltTex = null;
function beltTexture() {
	if (beltTex) return beltTex;
	const t = canvasTex(64, 64, (c) => {
		c.fillStyle = "#25272b";
		c.fillRect(0, 0, 64, 64);
		c.strokeStyle = "#3d4046";
		c.lineWidth = 7;
		c.beginPath();
		c.moveTo(4, 44);
		c.lineTo(32, 20);
		c.lineTo(60, 44);
		c.stroke();
	});
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	return beltTex = t;
}
/**
* A conveyor belt along a path of straight runs. Items ride it in order and queue up behind each other;
* the one at the end waits until `accept` lets it off.
*/
var Belt = class {
	speed;
	gap;
	h;
	items = [];
	len = 0;
	segs = [];
	texs = [];
	moving = false;
	constructor(scene, pts, speed = 2.2, gap = 1.05, h = .72, look) {
		this.speed = speed;
		this.gap = gap;
		this.h = h;
		const steel = mat(look?.rail ?? 8028812, .45, .3), dark = mat(look?.frame ?? 3816770, .6, .25);
		for (let i = 0; i < pts.length - 1; i++) {
			const a = pts[i], b = pts[i + 1];
			const d = b.clone().sub(a).setY(0);
			const l = d.length();
			d.normalize();
			this.segs.push({
				a,
				d,
				s0: this.len,
				l
			});
			this.len += l;
			const g = new THREE.Group();
			g.position.copy(a).add(b).multiplyScalar(.5);
			g.rotation.y = Math.atan2(d.x, d.z);
			const add = adder(g);
			const t = beltTexture().clone();
			t.needsUpdate = true;
			t.repeat.set(1, l / 1);
			this.texs.push(t);
			const top = new THREE.Mesh(new THREE.PlaneGeometry(.9, l + .9), new THREE.MeshStandardMaterial({
				map: t,
				roughness: .85,
				color: look?.tint ?? 0xffffff
			}));
			top.rotation.x = -Math.PI / 2;
			top.position.y = h;
			top.receiveShadow = true;
			g.add(top);
			add(rbox(.9, .12, l + .9, .02), dark, 0, h - .08, 0);
			for (const x of [-.5, .5]) add(rbox(.06, .14, l + .9, .01), steel, x, h + .02, 0);
			for (let z = -l / 2; z <= l / 2 + .01; z += 2.4) for (const x of [-.42, .42]) add(rbox(.07, h - .1, .07, .01), steel, x, (h - .1) / 2, z);
			mergeByMaterial(g);
			scene.add(g);
		}
	}
	/** a point on the belt, s metres from its start */
	at(s, out = new THREE.Vector3()) {
		const sg = this.seg(s);
		return out.copy(sg.a).addScaledVector(sg.d, clamp(s - sg.s0, 0, sg.l)).setY(this.h + .12);
	}
	seg(s) {
		for (const sg of this.segs) if (s <= sg.s0 + sg.l + 1e-4) return sg;
		return this.segs[this.segs.length - 1];
	}
	/** how far along the belt a point on it is (for the runs along x or z) */
	sAt(p) {
		let best = 0, bd = 1e9;
		for (const sg of this.segs) {
			const t = clamp(p.clone().sub(sg.a).dot(sg.d), 0, sg.l);
			const d = sg.a.clone().addScaledVector(sg.d, t).distanceTo(p.clone().setY(sg.a.y));
			if (d < bd) {
				bd = d;
				best = sg.s0 + t;
			}
		}
		return best;
	}
	canInsert(s) {
		return this.items.every((it) => Math.abs(it.s - s) >= this.gap * .98);
	}
	insert(m, k, s) {
		const it = {
			m,
			s,
			k
		};
		this.items.push(it);
		this.items.sort((a, b) => a.s - b.s);
		this.place(it);
		return it;
	}
	remove(it) {
		const i = this.items.indexOf(it);
		if (i >= 0) this.items.splice(i, 1);
	}
	place(it) {
		this.at(it.s, it.m.position);
		const d = this.seg(it.s).d;
		it.m.rotation.set(0, Math.atan2(d.x, d.z), 0);
	}
	/** move everything along; `accept` says whether the item at the end can come off */
	update(dt, accept) {
		this.moving = false;
		let limit = this.len;
		for (let i = this.items.length - 1; i >= 0; i--) {
			const it = this.items[i];
			if (i === this.items.length - 1 && it.s >= this.len - .02 && accept(it)) {
				this.items.splice(i, 1);
				limit = this.len;
				continue;
			}
			const s = Math.min(it.s + this.speed * dt, limit);
			if (s > it.s + 1e-4) this.moving = true;
			it.s = Math.max(it.s, s);
			this.place(it);
			limit = it.s - this.gap;
		}
		if (this.moving || !this.items.length) for (const t of this.texs) t.offset.y += this.speed * dt / 1;
	}
};
var TRUCKS = [
	{
		name: "PICKUP",
		want: 12,
		len: 4.4,
		body: 3108773,
		pat: 95,
		cargo: "plank"
	},
	{
		name: "FLATBED",
		want: 24,
		len: 6.2,
		body: 0xb8322a,
		pat: 130,
		cargo: "plank"
	},
	{
		name: "LORRY",
		want: 40,
		len: 8.4,
		body: 0xd9a21f,
		pat: 175,
		cargo: "plank"
	},
	{
		name: "TIMBER SEMI",
		want: 80,
		len: 11.5,
		body: 3828538,
		pat: 240,
		cargo: "plank",
		semi: true
	},
	{
		name: "BOX VAN",
		want: 8,
		len: 6.2,
		body: 0xe8e4dc,
		pat: 140,
		cargo: "good",
		box: true
	},
	{
		name: "FURNITURE TRUCK",
		want: 18,
		len: 8.6,
		body: 7032736,
		pat: 200,
		cargo: "good",
		box: true
	},
	{
		name: "LOG TRUCK",
		want: 30,
		len: 9.4,
		body: 5913892,
		pat: 190,
		cargo: "log"
	}
];
/** A truck facing +x: cab at the front, a bed (or a closed box) behind. */
function buildTruck(T) {
	const L = T.len;
	const g = new THREE.Group();
	const add = adder(g);
	const paint = mat(T.body, .45, .3), black = mat(1908514, .85), chrome = mat(0xc0c4c8, .25, .9);
	const glass = mat(1976888, .08, .6), deckM = wood();
	const cabL = T.semi ? 2.3 : 1.7, gapL = T.semi ? .5 : .15;
	const bedL = L - cabL - gapL, bedX = -L / 2 + bedL / 2;
	add(rbox(L, .22, 1.5, .04), black, 0, .58, 0);
	const cabX = L / 2 - cabL / 2;
	add(rbox(cabL, T.semi ? 1.7 : 1.35, 2, .12), paint, cabX, T.semi ? 1.52 : 1.35, 0);
	add(rbox(.05, .55, 1.7, .02), glass, L / 2 + .01, T.semi ? 1.9 : 1.66, 0);
	add(rbox(.8, .45, 2.02, .02), glass, cabX + .15, T.semi ? 1.92 : 1.68, 0);
	add(rbox(.05, .4, 1.3, .02), chrome, L / 2 + .02, .98, 0);
	add(rbox(.14, .22, 2.04, .04), black, L / 2 + .04, .62, 0);
	for (const z of [-.78, .78]) add(rbox(.04, .16, .26, .02), mat(0xfff2c0, .3, 0, 0xfff2c0, .6), L / 2 + .03, 1, z);
	if (T.semi) for (const z of [-.6, .6]) add(new THREE.CylinderGeometry(.06, .06, 1.1, 8), chrome, cabX - cabL / 2 - .05, 2, z);
	add(rbox(bedL, .12, 2, .02), T.semi ? paint : deckM, bedX, .78, 0);
	if (T.box) {
		add(rbox(bedL, 2, 2.1, .05), paint, bedX, 1.84, 0);
		const stripe = add(rbox(bedL * .9, .18, 2.12, .01), mat(2764340, .6), bedX, 1.6, 0);
		stripe.castShadow = false;
	} else {
		for (const z of [-.97, .97]) add(rbox(bedL, .34, .06, .01), paint, bedX, 1, z);
		add(rbox(.06, .34, 2, .01), paint, -L / 2 + .03, 1, 0);
		add(rbox(.08, 1.1, 2, .02), black, bedX + bedL / 2 + .04, 1.35, 0);
		if (T.semi) for (let x = -bedL / 2 + 1; x < bedL / 2; x += 2.2) for (const z of [-.98, .98]) add(rbox(.08, 1, .08, .01), black, bedX + x, 1.3, z);
	}
	const axles = T.semi ? [
		L / 2 - 1,
		L / 2 - 2.3,
		-L / 2 + 1,
		-L / 2 + 2.1,
		-L / 2 + 3.2
	] : L > 8 ? [
		L / 2 - .9,
		-L / 2 + 1,
		-L / 2 + 2.15
	] : [L / 2 - .85, -L / 2 + 1];
	const wheels = [];
	for (const x of axles) for (const z of [-.88, .88]) {
		const w = new THREE.Group();
		w.position.set(x, .42, z);
		const tyre = add(new THREE.CylinderGeometry(.42, .42, .3, 18), black, 0, 0, 0, w);
		tyre.rotation.x = Math.PI / 2;
		const hub = add(new THREE.CylinderGeometry(.2, .2, .32, 10), chrome, 0, 0, 0, w);
		hub.rotation.x = Math.PI / 2;
		g.add(w);
		wheels.push(w);
	}
	const bedG = new THREE.Group();
	bedG.position.set(bedX, .84, 0);
	bedG.visible = !T.box;
	g.add(bedG);
	return {
		g,
		bedG,
		bedL,
		bedX,
		wheels
	};
}
/** A yellow forklift facing +z, with a seated driver and a fork carriage that lifts. */
function buildForklift() {
	const g = new THREE.Group();
	const add = adder(g);
	const yellow = mat(0xf0b419, .5, .2), dark = mat(2500652, .7, .4), black = mat(1381911, .85), steel = mat(9080984, .4, .4);
	add(rbox(1.15, .6, 1.7, .1), yellow, 0, .58, -.1);
	add(rbox(1.15, .6, .38, .1), dark, 0, .78, -.98);
	add(rbox(.5, .12, .45, .03), black, 0, .93, -.35);
	add(rbox(.5, .45, .1, .03), black, 0, 1.16, -.6);
	for (const x of [-.52, .52]) for (const z of [.45, -.75]) add(rbox(.06, 1.25, .06, .01), dark, x, 1.5, z);
	add(rbox(1.15, .06, 1.3, .02), dark, 0, 2.12, -.15);
	add(new THREE.CylinderGeometry(.07, .07, .1, 10), mat(0xff8a1a, .4, 0, 0xff6a00, .8), 0, 2.2, -.6);
	const wheel = add(new THREE.TorusGeometry(.14, .02, 6, 16), black, 0, 1.18, .12);
	wheel.rotation.x = -.9;
	add(rbox(.42, .5, .26, .08), mat(0xff7417, .7), 0, 1.25, -.38);
	add(new THREE.SphereGeometry(.13, 12, 10), mat(0xd9a27a, .8), 0, 1.65, -.36);
	add(new THREE.SphereGeometry(.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xffcb2e, .5), 0, 1.7, -.36);
	for (const x of [-.25, .25]) {
		const arm = add(rbox(.1, .42, .1, .03), mat(5073546, .8), x, 1.25, -.12);
		arm.rotation.x = -1;
	}
	for (const x of [-.3, .3]) add(rbox(.08, 2, .1, .01), steel, x, 1.1, .82);
	add(rbox(.7, .08, .1, .01), steel, 0, 2.08, .82);
	const carriage = new THREE.Group();
	carriage.position.set(0, .14, .9);
	g.add(carriage);
	add(rbox(.75, .45, .05, .01), dark, 0, .24, 0, carriage);
	for (const x of [-.22, .22]) add(rbox(.1, .05, 1, .01), steel, x, 0, .5, carriage);
	const wheels = [];
	for (const [z, r] of [[.45, .32], [-.8, .26]]) for (const x of [-.5, .5]) {
		const w = new THREE.Group();
		w.position.set(x, r, z);
		const tyre = add(new THREE.CylinderGeometry(r, r, .22, 16), black, 0, 0, 0, w);
		tyre.rotation.z = Math.PI / 2;
		g.add(w);
		wheels.push(w);
	}
	return {
		g,
		carriage,
		wheels
	};
}
/** The crew bus that brings new workers, facing +x. */
function buildBus() {
	const g = new THREE.Group();
	const add = adder(g);
	const white = mat(0xeeeae2, .45, .2), blue = mat(2775706, .45, .2), glass = mat(1976888, .08, .6), black = mat(1908514, .85);
	add(rbox(7, 2.3, 2.3, .25), white, 0, 1.65, 0);
	add(rbox(7.04, .3, 2.34, .02), blue, 0, 1, 0);
	add(rbox(6, .7, 2.34, .05), glass, -.3, 2.15, 0);
	add(rbox(.05, 1, 2, .02), glass, 3.51, 2.05, 0);
	const sign = signBoard("CREW BUS", 2.2, .4);
	sign.position.set(0, 2.65, 1.18);
	g.add(sign);
	const sign2 = sign.clone();
	sign2.position.z = -1.18;
	sign2.rotation.y = Math.PI;
	g.add(sign2);
	const wheels = [];
	for (const x of [2.3, -2.3]) for (const z of [-1, 1]) {
		const w = new THREE.Group();
		w.position.set(x, .45, z);
		const tyre = add(new THREE.CylinderGeometry(.45, .45, .3, 18), black, 0, 0, 0, w);
		tyre.rotation.x = Math.PI / 2;
		g.add(w);
		wheels.push(w);
	}
	return {
		g,
		wheels
	};
}
/**
* The warehouse: a concrete floor, low walls with a door in the north and south sides, openings in the
* west wall for the belts and four dock doors in the east wall, an open roof frame so the stock shows,
* and pallet racks. Spans x 26..40, z 20..36.
*/
function buildWarehouse() {
	const g = new THREE.Group();
	const add = adder(g);
	const concrete = mat(0x9a9890, .95), wall = mat(9067066, .85), steel = mat(5923952, .5, .3), orange = mat(0xd8641c, .55);
	add(rbox(14, .12, 16, .02), concrete, 33, .06, 28);
	const H = 2.4;
	add(rbox(3.8, H, .25, .03), wall, 29.1, H / 2, 20);
	add(rbox(5, H, .25, .03), wall, 28.5, H / 2, 36);
	for (const z of [20, 36]) add(rbox(5, H, .25, .03), wall, 37.5, H / 2, z);
	for (const [z0, z1] of [
		[20, 26.8],
		[28.4, 30],
		[32, 33.7]
	]) add(rbox(.25, H, z1 - z0, .03), wall, 26, H / 2, (z0 + z1) / 2);
	add(rbox(.25, H, .7, .03), wall, 26, H / 2, 35.65);
	for (const z of [
		20.2,
		24,
		28,
		32,
		35.8
	]) add(rbox(.3, 3, .6, .03), wall, 40, 1.5, z);
	for (const z of [
		22,
		26,
		30,
		34
	]) {
		const lip = add(rbox(.9, .1, 2.6, .02), orange, 40.4, .66, z);
		lip.castShadow = false;
	}
	for (let z = 20; z <= 36.01; z += 4) add(rbox(14.4, .16, .16, .02), steel, 33, 3.15, z);
	for (const x of [
		26,
		33,
		40
	]) add(rbox(.16, .16, 16.2, .02), steel, x, 3.15, 28);
	for (const [x, z] of [
		[26, 20],
		[26, 36],
		[40, 20],
		[40, 36]
	]) add(rbox(.2, 3.15, .2, .02), steel, x, 1.575, z);
	const slots = [];
	for (const z of [
		24,
		28,
		32
	]) {
		for (const x of [27.6, 31.4]) for (const dz of [-.6, .6]) add(rbox(.08, 2.3, .08, .01), orange, x, 1.15, z + dz);
		for (const y of [
			.25,
			1.05,
			1.85
		]) {
			for (const dz of [-.6, .6]) add(rbox(3.9, .08, .08, .01), orange, 29.5, y, z + dz);
			for (const x of [
				28.25,
				29.5,
				30.75
			]) slots.push(V(x, z, y + .05));
		}
	}
	const sign = signBoard("WAREHOUSE", 5, .9);
	sign.position.set(33, 3.65, 19.85);
	sign.rotation.y = Math.PI;
	g.add(sign);
	const sign2 = signBoard("WAREHOUSE", 5, .9);
	sign2.position.set(33, 3.65, 36.15);
	g.add(sign2);
	mergeByMaterial(g);
	return {
		g,
		slots
	};
}
/** A bundle of boards strapped together, for the warehouse racks. */
function bundleMesh() {
	const g = new THREE.Group();
	const b = new THREE.Mesh(rbox(1.1, .5, 1, .02), wood());
	b.position.y = .25;
	b.castShadow = b.receiveShadow = true;
	g.add(b);
	for (const x of [-.3, .3]) {
		const s = new THREE.Mesh(rbox(.05, .52, 1.02, .01), mat(2763824, .6));
		s.position.set(x, .25, 0);
		g.add(s);
	}
	return g;
}
/**
* The furniture factory: a concrete hall with low walls and an open roof frame, and fifteen work benches.
* Spans x -8..14, z 33..43; planks come in on the north side, crates leave on the east belt.
*/
function buildFactory() {
	const g = new THREE.Group();
	const add = adder(g);
	const concrete = mat(0x9a9890, .95), brick = mat(0x9a4a3a, .85), steel = mat(5923952, .5, .3);
	add(rbox(22, .12, 10, .02), concrete, 3, .06, 38);
	const H = 2.2;
	add(rbox(22, H, .25, .03), brick, 3, H / 2, 43);
	add(rbox(.25, H, 10, .03), brick, -8, H / 2, 38);
	add(rbox(8, H, .25, .03), brick, -4, H / 2, 33);
	add(rbox(8, H, .25, .03), brick, 10, H / 2, 33);
	add(rbox(.25, H, 8.6, .03), brick, 14, H / 2, 38.7);
	for (let x = -8; x <= 14.01; x += 5.5) add(rbox(.16, .16, 10.2, .02), steel, x, 3, 38);
	add(rbox(22.4, .16, .16, .02), steel, 3, 3, 33);
	add(rbox(22.4, .16, .16, .02), steel, 3, 3, 43);
	for (const [x, z] of [
		[-8, 33],
		[-8, 43],
		[14, 33],
		[14, 43]
	]) add(rbox(.2, 3, .2, .02), steel, x, 1.5, z);
	const seats = [];
	const top = wood(), legs = mat(5916210, .9), vice = mat(3829413, .5, .2);
	for (const z of [
		36.2,
		38.8,
		41.4
	]) for (const x of [
		-5,
		-1,
		3,
		7,
		11
	]) {
		add(rbox(2.2, .08, .9, .02), top, x, .9, z);
		for (const dx of [-1, 1]) for (const dz of [-.35, .35]) add(rbox(.08, .86, .08, .01), legs, x + dx, .45, z + dz);
		add(rbox(.22, .16, .2, .02), vice, x + .8, 1, z);
		add(rbox(.45, .06, .45, .01), top, x - .3, 1.2, z);
		for (const [cx, cz] of [
			[-.18, -.18],
			[.18, -.18],
			[-.18, .18],
			[.18, .18]
		]) add(rbox(.05, .3, .05, .01), legs, x - .3 + cx, 1, z + cz);
		seats.push(V(x, z - .8));
	}
	const sign = signBoard("FURNITURE FACTORY", 7, .8);
	sign.position.set(-4, 2.75, 32.85);
	sign.rotation.y = Math.PI;
	g.add(sign);
	mergeByMaterial(g);
	return {
		g,
		seats
	};
}
/** A pile of logs at the log drop, built up to the given count (max 30 shown). */
function logPileSlots() {
	const out = [];
	for (let row = 0; row < 4; row++) {
		const n = 4 - row;
		for (let layer = 0; layer < n; layer++) for (let k = 0; k < 2; k++) out.push(V(k * 1 - .5, (layer - (n - 1) / 2) * .32, .16 + row * .27));
	}
	return out;
}
// src/forest/forest.ts
/**
* Timber Camp: the second game. It starts as one person with an axe, a saw bench and a roadside stall,
* and grows into a timber industry: up to 50 workers, 20 forklifts, 10 sawmills on conveyor belts,
* a warehouse with truck docks and a furniture factory, fed by six groves of pines.
*
* Everything is bought on price tiles, and most tiles can be bought again (each time a little dearer),
* so there is always something to save up for. Customers and trucks have patience: keep them waiting
* and they leave angry, the camp pays for it, and fewer come.
*
* It borrows the fort's renderer, controls, sound and on-screen panels (only one game runs at a time)
* and has its own scene, camera and save.
*/
var SAVE = location.search.includes("debug") ? "sf.forest.debug" : "sf.forest";
var near = (a, b, r = 1.15) => Math.hypot(a.x - b.x, a.z - b.z) < r;
/** six groves: the first is open from the start, the rest are bought */
var GROVES = [
	{
		x0: -12,
		x1: 12,
		z0: -22,
		z1: -6,
		n: 34
	},
	{
		x0: 17.5,
		x1: 32,
		z0: -22,
		z1: 1.5,
		n: 24
	},
	{
		x0: -32,
		x1: -15,
		z0: -22,
		z1: 2,
		n: 40
	},
	{
		x0: -14,
		x1: 14,
		z0: -46,
		z1: -26,
		n: 40
	},
	{
		x0: 16,
		x1: 40,
		z0: -46,
		z1: -26,
		n: 36
	},
	{
		x0: -40,
		x1: -16,
		z0: -46,
		z1: -26,
		n: 48
	},
	{
		x0: -48,
		x1: -36,
		z0: -46,
		z1: 10,
		n: 70
	}
];
/** the timber works' sawmills stand in a row south of the log belt */
var MILL_X = (i) => -9 + 3.6 * i;
var MILL_Z = 23.2;
/** the warehouse's four truck docks, on its east side */
var DOCK_Z = (i) => 22 + 4 * i;
var LOG_DROP = V(-11.2, 1.2);
/** the five saw benches by the stall: the first runs along x, the others along z (logs in from the forest side) */
var SAW_SITES = [
	{
		c: V(-1, 3),
		axis: "x"
	},
	{
		c: V(5.2, -1),
		axis: "z"
	},
	{
		c: V(8.7, -1),
		axis: "z"
	},
	{
		c: V(12.2, -1),
		axis: "z"
	},
	{
		c: V(15.7, -1),
		axis: "z"
	}
];
var MAX_STALLS = 15;
/** the stalls stand in one straight row along the road, just north of the saws */
var STALL_POS = (i) => V(4.6 + 2.9 * i, 5.6);
/** the belt runs behind the stalls, from the saws to the plank pile at its end */
var BELT_Z = 4;
var END_POS = V(48.8, BELT_Z);
/** the path customers walk along, in front of the queues */
var WALK_Z = 10;
var ARRIVE_X = 52;
var LEAVE_X = 54;
var SPARE = V(-7.9, 3.4);
var STORE_OUT = V(31, 17);
var BUS_STOP = V(38, 13.4);
/** the roadside loading bay's lane */
var LANE_Z = 11.6;
/** up to 20 lumberjacks and 30 log haulers, plus the sawyers and the factory crew */
var MAX_WORKERS = 80;
/** the forklifts' road map: stops and the links between them */
var NODES = [
	{
		p: V(END_POS.x, 6),
		face: END_POS
	},
	{ p: V(50.5, 9.6) },
	{ p: V(6.4, 10.8) },
	{ p: V(12, 14.6) },
	{
		p: V(18, 14.4),
		face: V(18, LANE_Z)
	},
	{ p: V(24, 15.6) },
	{ p: V(33, 17.6) },
	{ p: V(33, 22) },
	{ p: V(33, 26) },
	{ p: V(33, 30) },
	{ p: V(33, 34) },
	{
		p: V(38.4, 22),
		face: V(42, 22)
	},
	{
		p: V(38.4, 26),
		face: V(42, 26)
	},
	{
		p: V(38.4, 30),
		face: V(42, 30)
	},
	{
		p: V(38.4, 34),
		face: V(42, 34)
	},
	{ p: V(24.4, 31) },
	{
		p: V(3, 30.2),
		face: V(3, 31.8)
	},
	{ p: V(33, 39.5) },
	{
		p: V(-11.2, 4.4),
		face: V(-11.2, 1.2)
	}
];
var LINKS = [
	[0, 1],
	[1, 5],
	[2, 3],
	[3, 4],
	[3, 5],
	[4, 5],
	[5, 6],
	[6, 7],
	[7, 8],
	[8, 9],
	[9, 10],
	[7, 11],
	[8, 12],
	[9, 13],
	[10, 14],
	[9, 15],
	[15, 16],
	[10, 17],
	[18, 2]
];
var PARK = 17;
/** next stop on the shortest way from each stop to each other stop */
var NEXT = (() => {
	const n = NODES.length;
	const d = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? 0 : 1e400));
	const nx = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? j : -1));
	for (const [a, b] of LINKS) {
		const l = NODES[a].p.distanceTo(NODES[b].p);
		d[a][b] = d[b][a] = l;
		nx[a][b] = b;
		nx[b][a] = a;
	}
	for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (d[i][k] + d[k][j] < d[i][j]) {
		d[i][j] = d[i][k] + d[k][j];
		nx[i][j] = nx[i][k];
	}
	return nx;
})();
var TUTORIAL = [
	"Walk up to a pine to chop it down, then pick up the logs",
	"Carry the logs to the saw",
	"The belt carries your planks to the stall. Watch it fill",
	"Sell 12 planks. Keep the queue moving: people who wait too long leave angry"
];
var Forest = class {
	fort;
	scene = new THREE.Scene();
	camera = new THREE.PerspectiveCamera(45, 1, .5, 260);
	running = false;
	time = 0;
	wallet = 0;
	/** how happy customers are with the camp, 0..1: a happy camp draws bigger crowds and tips */
	sat = .7;
	vfx;
	light;
	camTarget = new THREE.Vector3();
	frame = 0;
	pos = V(0, 8);
	vel = new THREE.Vector3();
	yaw = Math.PI;
	rig;
	st = {
		walk: 0,
		amt: 0
	};
	carry;
	axePower = 1;
	chainsaw = false;
	crewSaws = false;
	hitT = 0;
	xferT = 0;
	trees = [];
	trunks;
	leaves;
	loose = [];
	open = [
		true,
		false,
		false,
		false,
		false,
		false,
		false
	];
	ropes = [];
	saws = [];
	/** logs waiting on the ground beside the first saw when every saw is full */
	spare = 0;
	spareMeshes = [];
	spareT = 0;
	sawEvery = 2.2;
	perLog = 2;
	stalls = [];
	customers = [];
	spawnT = 2;
	queueMax = 8;
	price = 3;
	warnT = -99;
	yard = false;
	yardFence;
	logPile = 0;
	pileMeshes = [];
	dropPad;
	logBelt = null;
	plankBelt = null;
	goodsBelt = null;
	/** the belt from the saws, behind the stalls */
	belt;
	endPile;
	loadT = 0;
	mills = [];
	store = {
		planks: 0,
		goods: 0,
		logs: 0,
		cap: 200
	};
	resv = {
		plank: 0,
		good: 0,
		log: 0
	};
	/** logs in the pile kept back for log trucks (not yet booked by a forklift) */
	keep = 0;
	keepFlip = false;
	/** haulers and sawyers with nothing to fetch, from the last frame */
	freeHands = 0;
	storeLevel = 0;
	bundles = [];
	/** the logs on the warehouse's log rack */
	rackLogs = [];
	crates = [];
	storeTag = null;
	storePad;
	factory = {
		on: false,
		level: 0,
		intake: null,
		incoming: 0
	};
	seats = [];
	docks = [];
	trucks = [];
	lifts = [];
	bus = null;
	workers = [];
	nextId = 0;
	flyers = [];
	floats = [];
	items;
	tut = 0;
	stats = {
		logs: 0,
		sawn: 0,
		stocked: 0,
		sold: 0
	};
	marker = buildGoalArrow();
	bounds = {
		x0: -50,
		x1: 61,
		z0: -48,
		z1: 14.6
	};
	moodEl = document.getElementById("mood");
	moodFill = document.getElementById("mood-fill");
	moodN = document.getElementById("mood-n");
	worksEl = document.getElementById("works");
	worksKey = "";
	constructor(fort) {
		this.fort = fort;
		const s = this.scene;
		s.background = new THREE.Color(0x9fc9d8);
		s.fog = new THREE.Fog(0x9fc9d8, 50, 130);
		s.add(new THREE.HemisphereLight(0xeaf6ff, 6978117, 1.5));
		const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		const sc = sun.shadow.camera;
		sc.left = sc.bottom = -24;
		sc.right = sc.top = 24;
		sc.near = 1;
		sc.far = 80;
		sun.shadow.bias = -4e-4;
		s.add(sun, sun.target);
		this.light = sun;
		this.vfx = new Vfx(s);
		fort.renderer.localClippingEnabled = true;
		this.buildGround();
		const { trunks, leaves } = this.buildTrees();
		this.trunks = trunks;
		this.leaves = leaves;
		this.buildBorder();
		this.buildRopes();
		this.addSaw(0, true);
		for (let i = 0; i < 5; i++) {
			const b = itemMesh("plank");
			b.position.set(1.3, .14 + i * .07, 1.95);
			s.add(b);
		}
		for (let layer = 0, k = 0; layer < 5; layer++) for (let i = 0; i < 6 - layer; i++) for (const x of [-.6, .6]) {
			const m = itemMesh("log");
			m.position.set(SPARE.x + x, .16 + layer * .28, SPARE.z + (i - (5 - layer) / 2) * .33);
			m.visible = false;
			m.userData.k = k++;
			s.add(m);
			this.spareMeshes.push(m);
		}
		this.spareMeshes.sort((a, b) => a.position.y - b.position.y || a.userData.k - b.userData.k);
		this.belt = new Belt(s, [V(1.4, BELT_Z), V(END_POS.x - 1.2, BELT_Z)], 2.2, .55, .72, {
			rail: 0xf2b632,
			frame: 3107646,
			tint: 0x9fe0a0
		});
		const endPad = buildPad("out");
		endPad.position.copy(END_POS);
		s.add(endPad);
		this.endPile = {
			out: new Stack(endPad, 40, (k, o) => o.set(0, .1 + Math.floor(k / 2) * .07, (k % 2 - .5) * .3)),
			outPos: END_POS,
			resv: 0,
			node: 0
		};
		this.addStall(0, true);
		const roadPad = buildPad("in");
		roadPad.position.set(18, 0, 13.5);
		roadPad.visible = false;
		s.add(roadPad);
		this.docks.push({
			i: 0,
			road: true,
			on: false,
			truck: null,
			timer: 8,
			pad: roadPad,
			padPos: V(18, 13.5),
			node: 4,
			z: LANE_Z
		});
		for (let i = 0; i < 4; i++) {
			const p = buildPad("in");
			const at = V(38.6, DOCK_Z(i) - 1.8);
			p.position.copy(at);
			p.visible = false;
			s.add(p);
			this.docks.push({
				i: i + 1,
				road: false,
				on: false,
				truck: null,
				timer: 4 + i * 3,
				pad: p,
				padPos: at,
				node: 11 + i,
				z: DOCK_Z(i)
			});
		}
		this.yardFence = this.buildYardFence();
		this.dropPad = buildPad("in");
		this.dropPad.position.copy(LOG_DROP);
		this.dropPad.visible = false;
		s.add(this.dropPad);
		this.storePad = buildPad("out");
		this.storePad.position.copy(STORE_OUT);
		this.storePad.visible = false;
		s.add(this.storePad);
		this.rig = buildWorker(PLAYER);
		this.rig.carryMoves = true;
		this.rig.workMove = "chop";
		this.giveAxe(this.rig);
		s.add(this.rig.root);
		this.carry = new Stack(this.rig.carry, 6, (i, o) => this.carry?.items[0]?.k === "plank" ? o.set(0, .12 + i * .075, 0) : o.set((i % 3 - 1) * .32, .12 + Math.floor(i / 3) * .28, 0));
		this.marker.arrow.renderOrder = 5;
		s.add(this.marker.arrow, this.marker.ring);
		this.items = this.makeItems();
		this.load();
		this.refreshPads();
		this.resize();
		addEventListener("resize", () => this.resize());
		if (location.search.includes("debug")) window.__forest = this;
	}
	buildGround() {
		const s = this.scene;
		groundPlane(s, "grass", 220, 190, 6, 0, 0, 0xc8d8a8);
		groundPlane(s, "dirt", 24, 14, 1, 5.5, .01);
		groundPlane(s, "dirt", 58, 8.6, 37, 10.6, .012, 0xd8c8a8);
		groundPlane(s, "dirt", 52, 4.4, 24, 4.8, .011, 0xd8c8a8);
		groundPlane(s, "dirt", 14, 28, 51, 28, .013, 0xd8c8a8);
		groundPlane(s, "sand", 10, 4.5, -1, 3, .015, 0xe8d2a0);
		groundPlane(s, "gravel", 58, 31, 13, 31, .009, 0xc8c4b8);
	}
	buildTrees() {
		const r = seeded(31);
		GROVES.forEach((g, gi) => {
			let tries = 0, n = 0;
			while (n < g.n && tries++ < 3e3) {
				const x = g.x0 + r() * (g.x1 - g.x0), z = g.z0 + r() * (g.z1 - g.z0);
				if (this.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) continue;
				this.trees.push({
					x,
					z,
					grove: gi,
					size: .8 + r() * .45,
					hp: 4,
					state: "stand",
					t: 0,
					dir: 0,
					shake: 0,
					claimed: false,
					set: false
				});
				n++;
			}
		});
		const P = pineParts();
		const tm = new THREE.InstancedMesh(P.trunk, P.bark, this.trees.length);
		const lm = new THREE.InstancedMesh(P.leaves, P.needles, this.trees.length);
		tm.castShadow = lm.castShadow = true;
		tm.receiveShadow = lm.receiveShadow = true;
		const c = new THREE.Color();
		this.trees.forEach((_, i) => lm.setColorAt(i, c.setHSL(.27 + (r() - .5) * .05, .35 + r() * .2, .42 + r() * .16)));
		this.scene.add(tm, lm);
		return {
			trunks: tm,
			leaves: lm
		};
	}
	/** Thick forest all round the edge, never cut: it closes the world in. */
	buildBorder() {
		const r = seeded(97);
		const spots = [];
		for (let i = 0; i < 9e3 && spots.length < 620; i++) {
			const x = -92 + r() * 196, z = -76 + r() * 146;
			if (x > -53 && x < 62 && z > -50 && z < 50 || z > 5.5 && z < 15 && x > 8) continue;
			if (spots.some(([a, b]) => Math.abs(a - x) < 2.6 && Math.hypot(a - x, b - z) < 2.6)) continue;
			spots.push([
				x,
				z,
				.9 + r() * .6
			]);
		}
		const P = pineParts();
		const tm = new THREE.InstancedMesh(P.trunk, P.bark, spots.length);
		const lm = new THREE.InstancedMesh(P.leaves, P.needles, spots.length);
		const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
		spots.forEach(([x, z, k], i) => {
			q.setFromEuler(e.set(0, r() * 6, 0));
			m.compose(V(x, z), q, new THREE.Vector3(k, k, k));
			tm.setMatrixAt(i, m);
			lm.setMatrixAt(i, m);
			lm.setColorAt(i, c.setHSL(.27 + (r() - .5) * .05, .3 + r() * .2, .36 + r() * .14));
		});
		tm.castShadow = lm.castShadow = true;
		this.scene.add(tm, lm);
	}
	/** Rope fences round each grove that is still for sale. */
	buildRopes() {
		const post = mat(7226918, .9), rope = mat(0xc9b07a, .95);
		GROVES.forEach((gr, gi) => {
			const g = new THREE.Group();
			if (gi > 0) {
				const x0 = gr.x0 - 1.2, x1 = gr.x1 + 1.2, z0 = gr.z0 - 1.2, z1 = gr.z1 + 1.2;
				const side = (ax, az, bx, bz) => {
					const l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / 3));
					for (let i = 0; i <= n; i++) {
						const p = new THREE.Mesh(rbox(.14, 1.1, .14, .03), post);
						p.position.set(ax + (bx - ax) * i / n, .55, az + (bz - az) * i / n);
						p.castShadow = true;
						g.add(p);
					}
					for (const y of [.55, .95]) {
						const r = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, l, 5), rope);
						r.position.set((ax + bx) / 2, y, (az + bz) / 2);
						if (az === bz) r.rotation.set(0, 0, Math.PI / 2);
						else r.rotation.set(Math.PI / 2, 0, 0);
						g.add(r);
					}
				};
				side(x0, z0, x1, z0);
				side(x0, z1, x1, z1);
				side(x0, z0, x0, z1);
				side(x1, z0, x1, z1);
			}
			this.scene.add(g);
			this.ropes.push(g);
		});
	}
	/** The timber works land: a wire fence and a FOR SALE board until it is bought. */
	buildYardFence() {
		const g = new THREE.Group();
		const post = mat(5922920, .5, .3), wire = mat(0x9aa0a8, .5, .3);
		for (let x = -16; x <= 42; x += 3) {
			const p = new THREE.Mesh(rbox(.1, 1.6, .1, .02), post);
			p.position.set(x, .8, 16.2);
			g.add(p);
		}
		for (const y of [
			.5,
			1,
			1.5
		]) {
			const w = new THREE.Mesh(rbox(58, .03, .03, .01), wire);
			w.position.set(13, y, 16.2);
			g.add(w);
		}
		const sign = signBoard("TIMBER WORKS LAND · FOR SALE", 6, .7);
		sign.position.set(0, 1.9, 16.3);
		g.add(sign);
		this.scene.add(g);
		return g;
	}
	/** A roadside stall: a counter, a striped awning and a sign. */
	buildStall(at, rotY = 0) {
		const g = new THREE.Group();
		const post = mat(7226918, .85);
		const top = new THREE.Mesh(rbox(1.3, .08, 2.6, .02), mat(0xe2c391, .8));
		top.position.y = .7;
		top.castShadow = top.receiveShadow = true;
		g.add(top);
		for (const [x, z] of [
			[-.55, -1.2],
			[.55, -1.2],
			[-.55, 1.2],
			[.55, 1.2]
		]) {
			const leg = new THREE.Mesh(rbox(.09, .66, .09, .01), post);
			leg.position.set(x, .33, z);
			g.add(leg);
		}
		const steel = mat(0xf2b632, .45, .3);
		const chute = new THREE.Mesh(rbox(1, .04, 1.2, .01), steel);
		chute.position.set(-1.05, .83, 0);
		chute.rotation.z = -.12;
		g.add(chute);
		for (const z of [-.62, .62]) {
			const lip = new THREE.Mesh(rbox(1, .12, .04, .01), steel);
			lip.position.set(-1.05, .88, z);
			lip.rotation.z = -.12;
			g.add(lip);
		}
		for (const [x, z] of [
			[-.6, -1.3],
			[.6, -1.3],
			[-.6, 1.3],
			[.6, 1.3]
		]) {
			const p = new THREE.Mesh(rbox(.1, 2.5, .1, .02), post);
			p.position.set(x, 1.25, z);
			g.add(p);
		}
		const stripes = canvasTex(64, 64, (c) => {
			for (let i = 0; i < 8; i++) {
				c.fillStyle = i % 2 ? "#f2e8d2" : "#c8452f";
				c.fillRect(0, i * 8, 64, 8);
			}
		});
		const awning = new THREE.Mesh(new THREE.PlaneGeometry(.9, 2.8), new THREE.MeshStandardMaterial({
			map: stripes,
			roughness: .9,
			side: THREE.DoubleSide
		}));
		awning.rotation.x = -Math.PI / 2;
		awning.position.set(-1, 2.25, 0);
		awning.castShadow = true;
		g.add(awning);
		const sg = signBoard("TIMBER FOR SALE", 2.2, .55);
		sg.position.set(-.62, 2.45, 0);
		sg.rotation.y = Math.PI / 2;
		g.add(sg);
		g.position.copy(at);
		g.rotation.y = rotY;
		this.scene.add(g);
	}
	giveAxe(rig) {
		rig.root.userData.tool?.removeFromParent();
		const axe = new THREE.Group();
		axe.position.set(0, rig.handY, 0);
		rig.elbowR.add(axe);
		const handle = new THREE.Mesh(new THREE.CylinderGeometry(.022, .028, .75, 8), mat(9067058, .8));
		handle.rotation.x = Math.PI / 2;
		handle.position.z = .28;
		const blade = new THREE.Mesh(rbox(.035, .2, .17, .012), mat(9344414, .3, .8));
		blade.position.set(0, -.07, .6);
		axe.add(handle, blade);
		rig.root.userData.tool = axe;
		rig.root.traverse((o) => o.castShadow = true);
	}
	giveChainsaw(rig) {
		rig.root.userData.tool?.removeFromParent();
		const s = new THREE.Group();
		s.position.set(0, rig.handY, 0);
		rig.elbowR.add(s);
		const body = new THREE.Mesh(rbox(.13, .17, .3, .03), mat(0xe8641c, .5, .1));
		body.position.z = .08;
		const grip = new THREE.Mesh(new THREE.TorusGeometry(.07, .014, 6, 14, Math.PI), mat(2236962, .7));
		grip.position.set(0, .09, .08);
		grip.rotation.y = Math.PI / 2;
		const bar = new THREE.Mesh(rbox(.035, .07, .55, .012), mat(0xb8bec6, .3, .8));
		bar.position.set(0, -.02, .48);
		const chain = new THREE.Mesh(rbox(.028, .095, .58, .02), mat(2763306, .6, .6));
		chain.position.copy(bar.position);
		s.add(body, grip, chain, bar);
		rig.root.userData.tool = s;
		rig.root.traverse((o) => o.castShadow = true);
	}
	lvl(id) {
		return this.items?.find((i) => i.id === id)?.n ?? 0;
	}
	makeItems() {
		const tut = () => this.tut >= 4;
		const has = (id) => this.lvl(id) > 0;
		const one = (id, name, cost, at, text, req, buy) => ({
			id,
			name,
			text,
			max: 1,
			cost: () => cost,
			at: () => at,
			req,
			buy,
			n: 0,
			pad: null
		});
		const many = (id, name, max, base, grow, at, text, req, buy) => ({
			id,
			name,
			text,
			max,
			cost: (n) => Math.round(base * Math.pow(grow, n) / 5) * 5,
			at,
			req,
			buy,
			n: 0,
			pad: null
		});
		return [
			one("axe", "STEEL AXE", 25, V(-3.4, 7.4), "Pines fall in half the swings", tut, () => this.axePower = 2),
			one("pack", "BIG PACK", 40, V(-1, 7.4), "Carry twice as much", tut, () => this.carry.cap = 12),
			many("jack", "LUMBERJACK", 20, 70, 1.25, () => V(-6.4, 6.4), "Fells pines; the log haulers carry the logs", tut, (n, i) => this.hire("jack", i, n)),
			one("grove2", "EAST GROVE", 220, V(18.4, 2.4), "More pines, and flatbed trucks start coming", () => has("jack"), (_, i) => this.openGrove(1, i)),
			one("bay", "LOADING BAY", 110, V(12.5, 12.8), "Trucks back in by the stall to buy planks by the load", () => has("jack"), () => this.docks[0].on = true),
			one("chainsaw", "CHAINSAW", 150, V(-3.4, 10), "Pines come down in seconds", () => has("axe"), () => {
				this.chainsaw = true;
				this.giveChainsaw(this.rig);
			}),
			many("bench", "SAW BENCH", 4, 260, 1.55, (n) => SAW_SITES[n + 1].c, "Another saw by the stall: more logs become planks", () => has("jack"), (n, i) => this.addSaw(n + 1, i)),
			many("stall", "STALL", 14, 260, 1.3, (n) => STALL_POS(n + 1), "Another stall in the row: the belt stocks it, more customers come", () => has("queue"), (n, i) => this.addStall(n + 1, i)),
			one("saw2", "FAST SAWS", 160, V(1.5, 6.2), "Faster blades on every saw", () => has("jack"), () => this.sawEvery = 1.3),
			one("queue", "LONGER QUEUES", 140, V(-6.4, 12.4), "Three people can queue at each stall. Serve them fast or they leave angry", tut, () => this.queueMax = 12),
			one("porter", "FAST BELT", 180, V(1.8, 9.6), "The belt to the stalls runs faster", () => has("saw2"), () => this.belt.speed = 3.6),
			many("forklift", "FORKLIFT", 20, 300, 1.22, (n) => n === 0 ? V(8.8, 12.8) : V(35.5, 41.5), "Moves planks and crates to trucks, the warehouse and the factory", () => this.lvl("forklift") === 0 ? has("bay") : this.yard, (n, i) => this.buyLift(n, i)),
			one("price", "FINE PLANKS", 300, V(-9.2, 12.4), "Planks sell for 5 coins", () => has("porter"), () => this.price = Math.max(this.price, 5)),
			one("pack2", "LOG SLING", 260, V(-1, 9.8), "Carry 20 at once", () => has("pack") && has("chainsaw"), () => this.carry.cap = 20),
			one("grove3", "WEST GROVE", 400, V(-12, -3), "Another grove of pines", () => has("grove2"), (_, i) => this.openGrove(2, i)),
			many("hauler", "LOG HAULER", 30, 90, 1.17, () => V(-8.8, 3.6), "Carries felled logs to their own saw", () => has("jack"), (n, i) => this.hire("hauler", i, n)),
			one("crewsaws", "CREW CHAINSAWS", 450, V(-6.4, 9.6), "Chainsaws for every lumberjack", () => this.lvl("jack") >= 3, () => {
				this.crewSaws = true;
				for (const w of this.workers) if (w.job === "jack") this.giveChainsaw(w.rig);
			}),
			one("yard", "TIMBER WORKS", 900, V(0, 14), "A log conveyor, a sawmill, a warehouse and a truck dock", () => has("forklift") && this.lvl("jack") >= 2, (_, i) => this.buildYard(i)),
			many("mill", "SAWMILL", 8, 500, 1.5, (n) => V(MILL_X(n + 1) + 1.6, 26.6), "Another sawmill on the log conveyor, with its sawyer", () => this.yard, (n, i) => this.addMill(n + 1, i)),
			many("store", "BIGGER WAREHOUSE", 6, 600, 1.6, () => V(24, 22.4), "Room for 200 more planks and crates", () => this.yard, () => {
				this.storeLevel++;
				this.store.cap = 200 + 200 * this.storeLevel;
			}),
			many("dock", "TRUCK DOCK", 3, 700, 1.8, (n) => V(45, DOCK_Z(n + 1)), "Another dock: more trucks, and timber semis come", () => this.yard, (n) => this.docks[n + 2].on = true),
			one("saw3", "TWIN BLADES", 500, V(-3.6, 12.4), "Three planks from every log", () => this.yard, () => this.perLog = 3),
			one("queue2", "ROADSIDE SIGNS", 600, V(4.6, 12.4), "Four people can queue at each stall", () => has("queue") && has("price"), () => this.queueMax = 16),
			one("varnish", "VARNISHED BOARDS", 750, V(-10.4, 6.8), "Planks sell for 7 coins", () => has("price") && this.yard, () => this.price = 7),
			one("saw4", "STEAM SAWS", 1e3, V(-6, 2), "Logs fly through every blade", () => has("saw3"), () => this.sawEvery = .8),
			one("factory", "FURNITURE FACTORY", 2500, V(3, 38), "Turns planks into furniture crates worth far more", () => this.mills.length >= 2, (_, i) => this.buildFactoryNow(i)),
			many("fstaff", "FACTORY WORKER", 15, 150, 1.25, () => V(16.5, 40.5), "Builds furniture at a bench", () => this.factory.on && this.lvl("fstaff") < 3 + 3 * this.factory.level, (n, i) => this.hire("staff", i, n)),
			many("flevel", "FACTORY UPGRADE", 4, 2e3, 1.9, () => V(-10.2, 37.5), "Faster benches, dearer furniture, three more benches", () => this.factory.on, () => this.factory.level++),
			one("grove4", "NORTH FOREST", 1500, V(0, -24), "A big stand of old pines", () => has("grove2") && has("grove3"), (_, i) => this.openGrove(3, i)),
			one("grove5", "NORTH-EAST FOREST", 3e3, V(22, -24), "Even more pines", () => has("grove4"), (_, i) => this.openGrove(4, i)),
			one("grove6", "NORTH-WEST FOREST", 3e3, V(-22, -24), "The last of the old forest", () => has("grove4"), (_, i) => this.openGrove(5, i)),
			one("grove7", "FAR WEST FOREST", 2e3, V(-31.5, 12), "A long belt of tall pines to the west", () => has("grove3"), (_, i) => this.openGrove(6, i))
		];
	}
	padTitle(it) {
		return it.max > 1 ? `${it.name} ${it.n + 1}/${it.max}` : it.name;
	}
	/** Show a price tile for everything that can be bought now. */
	refreshPads() {
		for (const it of this.items) {
			const vis = it.n < it.max && it.req();
			if (vis && !it.pad) it.pad = new BuyPad(it.id, this.padTitle(it), it.cost(it.n), it.at(it.n), this.scene);
			if (!it.pad) continue;
			it.pad.group.visible = vis;
			if (vis) {
				const at = it.at(it.n);
				it.pad.pos.copy(at);
				it.pad.group.position.copy(at);
				const title = this.padTitle(it), cost = it.cost(it.n);
				if (title !== it.pad.title || cost !== it.pad.cost) {
					it.pad.title = title;
					it.pad.cost = cost;
					it.pad.draw(true);
				}
			}
		}
	}
	buyItem(it, instant = false) {
		const n = it.n;
		it.n++;
		it.buy(n, instant);
		if (it.pad) it.pad.paid = 0;
		if (!instant) {
			this.fort.sfx.build();
			this.fort.hud.showBanner(it.max > 1 ? `${it.name} ${n + 1}` : it.name, it.text, 2.4);
			this.save();
		}
		this.refreshPads();
	}
	/** A new worker: they arrive on the crew bus (or, when loading a save, are already at work). */
	hire(job, instant, slot) {
		if (this.workers.length >= MAX_WORKERS) return;
		const rig = buildWorker(job === "jack" ? WOODCUTTER : job === "staff" || job === "sawyer" ? PLAYER : HELPER);
		rig.carryMoves = true;
		rig.workMove = job === "jack" ? "chop" : "work";
		if (job === "jack") {
			if (this.crewSaws) this.giveChainsaw(rig);
			else this.giveAxe(rig);
		}
		rig.root.traverse((o) => o.castShadow = true);
		const { home, face } = this.post(job, slot);
		const big = job === "jack" || job === "hauler";
		const w = {
			id: this.nextId++,
			rig,
			pos: home.clone(),
			yaw: face,
			st: {
				walk: 0,
				amt: 0
			},
			job,
			tree: null,
			phase: "",
			hitT: 0,
			home,
			face,
			riding: !instant,
			arriving: false,
			slot,
			status: "",
			idleT: 0,
			tag: null,
			loot: null,
			detour: 0,
			aim: 0,
			carry: new Stack(rig.carry, big ? 6 : 10, (i, o) => w.carry.items[0]?.k === "log" ? o.set((i % 2 - .5) * .32, .12 + Math.floor(i / 2) * .28, 0) : o.set(0, .12 + i * .075, 0))
		};
		w.phase = job === "jack" ? "go" : job === "porter" ? "fetch" : job === "hauler" ? "collect" : job === "staff" ? "wait" : "post";
		rig.root.position.copy(w.pos);
		rig.root.visible = instant;
		this.scene.add(rig.root);
		this.workers.push(w);
	}
	/** where each kind of worker stands (or waits) */
	post(job, slot) {
		switch (job) {
			case "jack": return {
				home: V(-3 - slot % 5 * 1.3, 12 + Math.floor(slot / 5) * 1.2),
				face: Math.PI
			};
			case "hauler": return {
				home: V(-8.5 + slot % 10 * .75, -1.2 - Math.floor(slot / 10) * .9),
				face: Math.PI
			};
			case "porter": return {
				home: V(1.5, 6.5),
				face: 0
			};
			case "clerk": return {
				home: V(STALL_POS(slot * 3).x, 4.75),
				face: 0
			};
			case "sawyer": return {
				home: V(MILL_X(slot) - 1.3, 21.6),
				face: Math.PI / 2
			};
			case "staff": return {
				home: (this.seats[slot] ?? V(3, 37)).clone(),
				face: 0
			};
		}
	}
	/** Saws load their planks onto the belt; each stall takes what it needs as they pass behind the counter. */
	updateBelt(dt) {
		const b = this.belt;
		this.loadT += dt;
		if (this.loadT > .15) {
			this.loadT = 0;
			let best = null;
			for (const sw of this.saws) {
				const n = sw.out.count - sw.resv;
				if (n > 0 && b.canInsert(b.sAt(sw.outPos)) && (!best || n > best.out.count - best.resv)) best = sw;
			}
			if (best) {
				const e = best.out.pop();
				if (e) {
					this.scene.attach(e.m);
					b.insert(e.m, "plank", b.sAt(best.outPos));
				}
			}
		}
		for (const st of this.stalls) {
			if (st.stock.room <= 0 || st.stock.count >= 14) continue;
			if (this.stalls.some((x) => x.beltS > st.beltS && x.stock.count < st.stock.count - 1)) continue;
			const it = b.items.find((x) => Math.abs(x.s - st.beltS) < .3);
			if (it) {
				b.remove(it);
				this.hop(it.m, st.stock, "plank", .45, .2);
				this.stats.stocked++;
			}
		}
		b.update(dt, (it) => {
			if (this.endPile.out.room <= 0) return false;
			this.hop(it.m, this.endPile.out, "plank", .3, .5);
			return true;
		});
	}
	/** A saw bench with its log stack (in) and plank pile (out). */
	addSaw(i, instant) {
		const site = SAW_SITES[i];
		const c = site.c, alongZ = site.axis === "z";
		const dir = alongZ ? V(0, 1) : V(1, 0);
		const bench = buildSawBench();
		bench.g.position.copy(c);
		bench.g.rotation.y = alongZ ? -Math.PI / 2 : 0;
		this.scene.add(bench.g);
		const cp = cutPieces(site.axis, alongZ ? c.z : c.x);
		this.scene.add(cp.log, cp.planks);
		const inPos = c.clone().addScaledVector(dir, -3.6), outPos = c.clone().addScaledVector(dir, 3.6);
		const inPad = buildPad("in"), outPad = buildPad("out");
		inPad.position.copy(inPos);
		outPad.position.copy(outPos);
		if (alongZ) inPad.rotation.y = outPad.rotation.y = Math.PI / 2;
		this.scene.add(inPad, outPad);
		this.saws.push({
			i,
			axis: site.axis,
			c,
			inPos,
			outPos,
			blade: bench.blade,
			log: cp.log,
			planks: cp.planks,
			rollers: bench.rollers,
			busy: false,
			t: 0,
			resv: 0,
			node: 0,
			in: new Stack(inPad, 16, (k, o) => o.set(0, .2 + Math.floor(k / 4) * .3, (k % 4 - 1.5) * .33)),
			out: new Stack(outPad, 40, (k, o) => o.set(0, .1 + Math.floor(k / 2) * .07, (k % 2 - .5) * .3))
		});
		if (!instant) this.vfx.dust(c.clone().setY(.5), 18, 2);
	}
	/** The i-th stall in the row: its counter faces the road, the belt runs behind it. */
	addStall(i, instant) {
		const pos = STALL_POS(i);
		this.buildStall(pos, -Math.PI / 2);
		const counter = new THREE.Group();
		counter.position.set(pos.x, .78, pos.z);
		this.scene.add(counter);
		this.stalls.push({
			i: this.stalls.length,
			pos,
			padPos: pos,
			beltS: this.belt.sAt(pos),
			stock: new Stack(counter, 20, (k, o) => o.set((k % 2 - .5) * 1.15, Math.floor(k / 2) * .07, .1))
		});
		if (!instant) this.vfx.dust(pos.clone().setY(.5), 16, 2);
	}
	openGrove(k, instant) {
		this.open[k] = true;
		this.ropes[k].visible = false;
		if (!instant) {
			const g = GROVES[k];
			this.vfx.dust(V((g.x0 + g.x1) / 2, Math.max(g.z0, g.z1 - 2), .5), 16, 2);
		}
	}
	/** The timber works: a log drop with a conveyor to a row of sawmills, a plank belt into a warehouse, and its first dock. */
	buildYard(instant) {
		this.yard = true;
		this.bounds.z1 = 47;
		this.yardFence.visible = false;
		this.dropPad.visible = true;
		this.storePad.visible = true;
		const s = this.scene;
		this.logBelt = new Belt(s, [
			V(-13.5, 1.2),
			V(-13.5, 19),
			V(26.6, 19),
			V(26.6, 21.6)
		], 2.4, 1.1);
		this.plankBelt = new Belt(s, [V(-11.5, 27.6), V(26.6, 27.6)], 2.6, .5);
		for (const p of logPileSlots()) {
			const m = itemMesh("log");
			m.position.set(LOG_DROP.x + 2.4 + p.x, p.y, LOG_DROP.z + p.z);
			m.rotation.y = Math.PI / 2;
			m.visible = false;
			s.add(m);
			this.pileMeshes.push(m);
		}
		const wh = buildWarehouse();
		s.add(wh.g);
		for (const p of wh.slots) {
			const b = bundleMesh();
			b.position.copy(p);
			b.visible = false;
			s.add(b);
			this.bundles.push(b);
		}
		for (let i = 0; i < 20; i++) {
			const c = itemMesh("crate");
			c.position.set(35 + i % 5 * .85, .37 + Math.floor(i / 10) * .52, 31.4 + Math.floor(i / 5) % 2 * .75);
			c.visible = false;
			s.add(c);
			this.crates.push(c);
		}
		const orange = mat(0xd8641c, .55);
		for (const x of [
			27.4,
			28.6,
			29.8,
			31
		]) for (const z of [20.7, 22.5]) {
			const up = new THREE.Mesh(rbox(.08, 1.5, .08, .01), orange);
			up.position.set(x, .75, z);
			s.add(up);
		}
		for (const z of [20.7, 22.5]) {
			const rail = new THREE.Mesh(rbox(3.7, .08, .08, .01), orange);
			rail.position.set(29.2, .1, z);
			s.add(rail);
		}
		const rackSign = signBoard("LOGS", 1.2, .4);
		rackSign.position.set(29.2, 1.75, 22.56);
		s.add(rackSign);
		for (let layer = 0; layer < 4; layer++) for (let bay = 0; bay < 3; bay++) for (let k = 0; k < 5; k++) {
			const m = itemMesh("log");
			m.position.set(28 + bay * 1.2, .3 + layer * .31, 20.92 + k * .34);
			m.visible = false;
			s.add(m);
			this.rackLogs.push(m);
		}
		this.storeTag = new Tag(s, 4.2);
		this.storeTag.sprite.position.set(33, 5.3, 20);
		this.docks[1].on = true;
		this.addMill(0, instant);
		if (!instant) {
			this.vfx.dust(V(0, 24, .5), 30, 4);
			this.fort.hud.showStory("Timber Camp", "The Timber Works", "Logs dropped at the log pile ride the conveyor to the sawmills; planks ride on into the warehouse, and trucks back up to its docks. Buy more sawmills, docks and forklifts as the trucks come thicker, and keep the lumberjacks felling.");
		}
	}
	addMill(i, instant) {
		if (!this.logBelt || !this.plankBelt) return;
		const x = MILL_X(i);
		const bench = buildSawBench();
		bench.g.position.set(x, 0, MILL_Z);
		bench.g.rotation.y = -Math.PI / 2;
		this.scene.add(bench.g);
		const cp = cutPieces("z", MILL_Z);
		this.scene.add(cp.log, cp.planks);
		this.mills.push({
			x,
			pickS: this.logBelt.sAt(V(x, 19)),
			outS: this.plankBelt.sAt(V(x, 27.6)),
			blade: bench.blade,
			rollers: bench.rollers,
			log: cp.log,
			planks: cp.planks,
			busy: false,
			t: 0,
			pending: 0,
			idle: 0
		});
		this.hire("sawyer", instant, i);
		if (!instant) this.vfx.dust(V(x, MILL_Z, .5), 18, 2);
	}
	buildFactoryNow(instant) {
		const f = buildFactory();
		this.scene.add(f.g);
		this.seats = f.seats;
		const pad = buildPad("in");
		pad.position.set(3, 0, 31.8);
		this.scene.add(pad);
		this.factory.intake = new Stack(pad, 40, (i, o) => o.set(0, .1 + Math.floor(i / 2) * .07, (i % 2 - .5) * .3));
		this.goodsBelt = new Belt(this.scene, [V(13, 34.5), V(26.6, 34.5)], 2, .85);
		this.factory.on = true;
		if (!instant) this.vfx.dust(V(3, 38, .5), 30, 4);
	}
	buyLift(n, instant) {
		const b = buildForklift();
		const pos = n === 0 ? V(2.6, 4.7) : V(26 + n % 8 * 1.6, 41.5 + Math.floor(n / 8) * 2.4);
		b.g.position.copy(pos);
		this.scene.add(b.g);
		const load = new Stack(b.carriage, 16, (i, o) => load.items[0]?.k === "crate" ? o.set(0, .3 + i * .52, .5) : load.items[0]?.k === "log" ? o.set((i % 3 - 1) * .33, .2 + Math.floor(i / 3) * .3, .55) : o.set(0, .06 + Math.floor(i / 2) * .07, .5 + (i % 2 - .5) * .32));
		this.lifts.push({
			g: b.g,
			pos,
			yaw: Math.PI,
			carriage: b.carriage,
			wheels: b.wheels,
			load,
			node: n === 0 ? 0 : PARK,
			path: [],
			job: null,
			t: 0,
			phase: "idle"
		});
		if (!instant) this.vfx.sparks(pos.clone().setY(1.2), 12, 3, 0xffd25a);
	}
	start() {
		this.running = true;
		this.fort.sfx.unlock();
		this.camTarget.copy(this.pos);
		if (this.tut === 0) {
			this.fort.hud.showBanner("TIMBER CAMP", "Fell the pines, saw the logs, sell the planks", 2.8);
			setTimeout(() => this.fort.hud.showStory("Timber Camp", "The Clearing", "The road out of the valley runs through the old pine forest. Everyone heading for the coast needs timber. Start with an axe, a saw and a stall by the road, and build it into a timber works: sawmills, conveyors, a warehouse, forklifts, a furniture factory and fifty workers."), 3e3);
		}
	}
	update(dt) {
		this.time += dt;
		this.frame++;
		if (this.running) {
			this.movePlayer(dt);
			this.chop(dt);
			this.interact(dt);
		}
		this.updateTrees(dt);
		this.updateSaw(dt);
		this.updateWorks(dt);
		this.updateBelt(dt);
		this.updateStall(dt);
		this.updateTrucks(dt);
		this.updateLifts(dt);
		this.updateBus(dt);
		this.updateWorkers(dt);
		this.updateFlyers(dt);
		this.updateFloats(dt);
		if (this.tut < 4) {
			if ([
				this.stats.logs > 0,
				this.stats.sawn > 0,
				this.stats.stocked > 0,
				this.stats.sold >= 12
			][this.tut]) {
				this.tut++;
				this.fort.sfx.build();
				if (this.tut === 4) this.fort.hud.showBanner("WELL DONE", "Price tiles have appeared: grow the camp", 2.6);
				this.refreshPads();
				this.save();
			}
		}
		this.vfx.update(dt, this.time, this.camera, this.camTarget);
		this.updateCamera(dt);
		this.updateHud(dt);
	}
	render() {
		this.fort.renderer.toneMappingExposure = 1.05;
		this.fort.renderer.render(this.scene, this.camera);
	}
	resize() {
		this.camera.aspect = innerWidth / innerHeight;
		this.camera.updateProjectionMatrix();
	}
	camOffset() {
		return this.camera.aspect < .9 ? V(4.2, 14.5, 19) : V(6.5, 14, 18);
	}
	movePlayer(dt) {
		const mv = this.fort.input.move;
		const off = this.camOffset();
		const fl = Math.hypot(off.x, off.z);
		const f = {
			x: -off.x / fl,
			z: -off.z / fl
		};
		const r = {
			x: -f.z,
			z: f.x
		};
		const speed = 6.4;
		this.vel.x = damp(this.vel.x, (r.x * mv.x + f.x * mv.y) * speed, 16, dt);
		this.vel.z = damp(this.vel.z, (r.z * mv.x + f.z * mv.y) * speed, 16, dt);
		this.pos.x += this.vel.x * dt;
		this.pos.z += this.vel.z * dt;
		this.collide(this.pos);
		const sp = Math.hypot(this.vel.x, this.vel.z);
		if (sp > .3) this.yaw = dampAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 14, dt);
		animateRig(this.rig, this.st, sp, speed, this.carry.count > 0, dt);
		this.rig.root.position.copy(this.pos);
		this.rig.root.rotation.y = this.yaw;
	}
	/** keep people out of trunks, closed groves, the saw benches, the stall and parked trucks */
	collide(p) {
		const b = this.bounds;
		p.x = clamp(p.x, b.x0, b.x1);
		p.z = clamp(p.z, b.z0, b.z1);
		GROVES.forEach((g, gi) => {
			if (this.open[gi]) return;
			const x0 = g.x0 - .9, x1 = g.x1 + .9, z0 = g.z0 - .9, z1 = g.z1 + .9;
			if (p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1) {
				const dl = p.x - x0, dr = x1 - p.x, dn = p.z - z0, ds = z1 - p.z, m = Math.min(dl, dr, dn, ds);
				if (m === dl) p.x = x0;
				else if (m === dr) p.x = x1;
				else if (m === dn) p.z = z0;
				else p.z = z1;
			}
		});
		for (const t of this.trees) {
			if (t.state !== "stand" && t.state !== "grow") continue;
			const dx = p.x - t.x, dz = p.z - t.z;
			if (Math.abs(dx) > 1 || Math.abs(dz) > 1) continue;
			const d = Math.hypot(dx, dz), rr = .45 * t.size;
			if (d < rr && d > 1e-4) {
				p.x = t.x + dx / d * rr;
				p.z = t.z + dz / d * rr;
			}
		}
		const box = (cx, cz, hx, hz) => {
			const dx = p.x - cx, dz = p.z - cz;
			if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
				if (hx - Math.abs(dx) < hz - Math.abs(dz)) p.x = cx + Math.sign(dx || 1) * hx;
				else p.z = cz + Math.sign(dz || 1) * hz;
			}
		};
		for (const sw of this.saws) if (sw.axis === "x") box(sw.c.x, sw.c.z, 2.9, .75);
		else box(sw.c.x, sw.c.z, .75, 2.9);
		for (const m of this.mills) box(m.x, MILL_Z, .6, 2.9);
		for (const t of this.trucks) if (t.state === "load") box(t.pos.x, t.pos.z, t.len / 2 + .1, 1.15);
	}
	nearestTree(from, free = false) {
		let best = null, bd = 1e9;
		for (const t of this.trees) {
			if (t.state !== "stand" || !this.open[t.grove] || free && t.claimed) continue;
			const d = Math.abs(t.x - from.x) + Math.abs(t.z - from.z);
			if (d < bd) {
				bd = d;
				best = t;
			}
		}
		return best ? {
			tree: best,
			pos: V(best.x, best.z),
			d: Math.hypot(best.x - from.x, best.z - from.z)
		} : null;
	}
	/** Swing at the pine you are standing at. */
	chop(dt) {
		const n = this.nearestTree(this.pos);
		const moving = Math.hypot(this.vel.x, this.vel.z) > .8;
		const at = n && n.d < 1.25 + .3 * n.tree.size && !moving && this.carry.room > 0 ? n.tree : null;
		this.rig.work = at ? this.chainsaw ? 2.2 : 1.25 : 0;
		if (!at) {
			this.hitT = 0;
			return;
		}
		this.yaw = dampAngle(this.yaw, Math.atan2(at.x - this.pos.x, at.z - this.pos.z), 10, dt);
		this.hitT += dt;
		const every = this.chainsaw ? .3 : .8;
		if (this.hitT >= every) {
			this.hitT -= every;
			this.hit(at, this.chainsaw ? 2 : this.axePower, this.pos, this.chainsaw, true);
		}
	}
	hit(t, power, from, saw, loud) {
		if (t.state !== "stand") return;
		t.hp -= power;
		t.shake = 1;
		const heard = loud || Math.hypot(from.x - this.pos.x, from.z - this.pos.z) < 14;
		if (heard) {
			if (saw) this.fort.sfx.chainsaw();
			else this.fort.sfx.chip();
			const p = V(t.x + (from.x - t.x) * .15, t.z + (from.z - t.z) * .15, .9);
			this.vfx.sparks(p, 5, 2.2, 0xd8b27a);
		}
		if (t.hp <= 0) {
			t.state = "fall";
			t.t = 0;
			t.dir = Math.atan2(t.x - from.x, t.z - from.z);
			if (heard) this.fort.sfx.creak();
		}
	}
	updateTrees(dt) {
		const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), axis = new THREE.Vector3();
		let changed = false;
		this.trees.forEach((t, i) => {
			let fall = 0, k = t.size, stump = false;
			if (t.state === "fall") {
				t.t += dt;
				const u = Math.min(1, t.t / 1.3);
				fall = u * u * (Math.PI / 2) * .98;
				if (u >= 1) {
					this.landed(t);
					t.state = "stump";
					t.t = 0;
				}
			} else if (t.state === "stump") {
				t.t += dt;
				stump = true;
				if (t.t > 40) {
					t.state = "grow";
					t.t = 0;
				}
			} else if (t.state === "grow") {
				t.t += dt;
				const u = Math.min(1, t.t / 25);
				k = t.size * (.12 + .88 * u);
				if (u >= 1) {
					t.state = "stand";
					t.hp = 4;
					t.claimed = false;
				}
			}
			t.shake = Math.max(0, t.shake - dt * 4);
			const still = t.state === "stand" && t.shake <= 0;
			if (still && t.set) return;
			t.set = still;
			if (t.state === "stump" && t.t > dt * 1.5) return;
			changed = true;
			const wob = Math.sin(this.time * 40) * .03 * t.shake;
			axis.set(Math.cos(t.dir), 0, -Math.sin(t.dir));
			q.setFromAxisAngle(axis, fall + wob).multiply(q2.setFromEuler(e.set(0, i * 2.1, 0)));
			sc.set(k, stump ? .09 : k, k);
			m.compose(V(t.x, t.z), q, sc);
			this.trunks.setMatrixAt(i, m);
			if (stump) sc.set(0, 0, 0);
			else sc.set(k, k, k);
			m.compose(V(t.x, t.z), q, sc);
			this.leaves.setMatrixAt(i, m);
		});
		if (changed) {
			this.trunks.instanceMatrix.needsUpdate = true;
			this.leaves.instanceMatrix.needsUpdate = true;
		}
	}
	/** The pine hits the ground: a thump, dust, and logs lying where the trunk fell. */
	landed(t) {
		const dx = Math.sin(t.dir), dz = Math.cos(t.dir);
		if (Math.hypot(t.x - this.pos.x, t.z - this.pos.z) < 18) {
			this.fort.sfx.thud();
			this.vfx.dust(V(t.x + dx * 2.5 * t.size, t.z + dz * 2.5 * t.size, .3), 12, 1.6);
		}
		const n = 3 + Math.round(t.size);
		for (let i = 0; i < n; i++) {
			const d = .8 + i * .95 * t.size;
			const m = itemMesh("log");
			const pos = V(t.x + dx * d + rand(-.2, .2), t.z + dz * d + rand(-.2, .2), .16);
			m.position.copy(pos);
			m.rotation.y = t.dir + Math.PI / 2 + rand(-.3, .3);
			this.scene.add(m);
			this.loose.push({
				m,
				pos,
				claimed: false
			});
		}
	}
	hop(m, st, k, dur = .25, h = .9) {
		const from = new THREE.Vector3();
		m.getWorldPosition(from);
		this.scene.attach(m);
		const e = st.reserve(k, m);
		const idx = st.items.length - 1;
		this.flyers.push({
			m,
			from,
			to: () => st.slotWorld(Math.min(idx, st.items.length - 1), new THREE.Vector3()),
			t: 0,
			dur,
			h,
			done: () => st.land(e)
		});
	}
	/** a log flies onto the log pile at the timber works */
	toPile(m) {
		const from = new THREE.Vector3();
		m.getWorldPosition(from);
		this.scene.attach(m);
		this.logPile++;
		this.flyers.push({
			m,
			from,
			to: () => LOG_DROP.clone().setY(.4),
			t: 0,
			dur: .3,
			h: .9,
			done: () => m.removeFromParent()
		});
	}
	/** where a carried log should go: the nearest saw with room (an index), or the timber works' log pile (-1) */
	logGoal(from) {
		let best = -1, bd = 1e9;
		for (const sw of this.saws) {
			if (this.yard ? sw.in.count >= 3 : sw.in.room <= 0) continue;
			const d = from.distanceTo(sw.inPos);
			if (d < bd) {
				bd = d;
				best = sw.i;
			}
		}
		if (this.yard) return best >= 0 && bd < from.distanceTo(LOG_DROP) ? best : -1;
		return best >= 0 ? best : 0;
	}
	interact(dt) {
		this.xferT += dt;
		if (this.xferT < .06) return;
		this.xferT = 0;
		const p = this.pos, c = this.carry;
		if (c.room > 0 && (c.top === null || c.top === "log")) {
			const i = this.loose.findIndex((l) => near(p, l.pos, 1.7));
			if (i >= 0) {
				const l = this.loose.splice(i, 1)[0];
				this.hop(l.m, c, "log");
				this.stats.logs++;
				this.fort.sfx.pick(c.count);
			}
		}
		const atIn = this.saws.find((sw) => near(p, sw.inPos) && sw.in.room > 0);
		if (atIn) {
			const e = c.pop((k) => k === "log");
			if (e) {
				this.hop(e.m, atIn.in, "log");
				this.stats.sawn++;
				this.fort.sfx.drop(c.count);
			}
		}
		if (this.yard && near(p, LOG_DROP, 1.3)) {
			const e = c.pop((k) => k === "log");
			if (e) {
				this.toPile(e.m);
				this.stats.sawn++;
				this.fort.sfx.drop(c.count);
			}
		}
		const atOut = [...this.saws, this.endPile].find((sw) => near(p, sw.outPos));
		if (atOut && c.room > 0 && (c.top === null || c.top === "plank")) {
			const e = atOut.out.count - atOut.resv > 0 ? atOut.out.pop() : null;
			if (e) {
				this.hop(e.m, c, "plank", .2, .7);
				this.fort.sfx.pick(c.count);
			}
		}
		if (this.yard && near(p, STORE_OUT) && c.room > 0 && (c.top === null || c.top === "plank") && this.store.planks - this.resv.plank > 0) {
			this.store.planks--;
			const m = itemMesh("plank");
			m.position.set(STORE_OUT.x, 1.2, STORE_OUT.z + 2);
			this.scene.add(m);
			this.hop(m, c, "plank", .25, .8);
			this.fort.sfx.pick(c.count);
		}
		const atStall = this.stalls.find((st) => near(p, st.padPos) && st.stock.room > 0);
		if (atStall) {
			const e = c.pop((k) => k === "plank");
			if (e) {
				this.hop(e.m, atStall.stock, "plank", .25, .8);
				this.stats.stocked++;
				this.fort.sfx.drop(c.count);
			}
		}
		for (const d of this.docks) {
			const t = d.truck;
			if (!t || t.state !== "load" || t.type.cargo === "good" || !near(p, d.padPos, 1.3) || t.bed.room <= t.reserved) continue;
			const want = t.type.cargo === "log" ? "log" : "plank";
			const e = c.pop((k) => k === want);
			if (e) {
				this.hop(e.m, t.bed, want, .3, 1);
				this.fort.sfx.drop(c.count);
			}
		}
		for (const it of this.items) {
			const bp = it.pad;
			if (!bp || !bp.group.visible || it.n >= it.max || !near(p, bp.pos, 1) || this.wallet < 1) continue;
			const chunk = Math.min(Math.floor(this.wallet), bp.left, Math.max(1, Math.ceil(bp.cost / 25)));
			this.wallet -= chunk;
			bp.paid += chunk;
			bp.draw();
			this.fort.sfx.pay();
			if (bp.left <= 0) this.buyItem(it);
		}
	}
	updateSaw(dt) {
		const first = this.saws[0];
		this.spareT += dt;
		if (this.spare > 0 && first.in.room > 0 && this.spareT > .45) {
			this.spareT = 0;
			this.spare--;
			const m = itemMesh("log");
			m.position.set(SPARE.x, 1, SPARE.z);
			this.scene.add(m);
			this.hop(m, first.in, "log", .4, .8);
		}
		const shown = Math.min(this.spareMeshes.length, this.spare);
		this.spareMeshes.forEach((m, i) => m.visible = i < shown);
		for (const sw of this.saws) this.runSaw(sw, dt);
	}
	/** a log rides through the blade and comes out as planks */
	runSaw(sw, dt) {
		const at = (d) => sw.axis === "x" ? V(sw.c.x + d, sw.c.z, 1.1) : V(sw.c.x, sw.c.z + d, 1.1);
		sw.blade.rotation.z -= dt * (sw.busy ? 30 : sw.in.count ? 14 : 3);
		if (sw.busy) {
			sw.t += dt;
			const u = Math.min(1, sw.t / (this.sawEvery * .8));
			const d = -2.6 + u * 4.4;
			sw.log.position.copy(at(d));
			sw.planks.position.copy(at(d));
			for (const r of sw.rollers) r.rotation.y -= dt * 12;
			if (Math.abs(d) < .5 && near(this.pos, sw.c, 16)) {
				this.fort.sfx.saw();
				if (Math.random() < dt * 40) this.vfx.sparks(at(rand(.1, .3)).setY(1.25), 3, 1.8, 0xe8cf9a);
			}
			if (u >= 1) {
				sw.log.visible = sw.planks.visible = false;
				sw.busy = false;
				for (let i = 0; i < this.perLog; i++) {
					if (sw.out.room <= 0) break;
					const m = itemMesh("plank");
					m.position.copy(at(1.9)).setY(1.1 + i * .07);
					this.scene.add(m);
					this.hop(m, sw.out, "plank", .3, .6);
				}
				sw.t = 0;
			}
			return;
		}
		sw.t += dt;
		if (sw.t >= this.sawEvery * .2 && sw.out.room >= this.perLog) {
			const e = sw.in.pop();
			if (e) {
				e.m.removeFromParent();
				sw.busy = true;
				sw.log.visible = sw.planks.visible = true;
				sw.log.position.copy(at(-2.6));
				sw.planks.position.copy(at(-2.6));
				sw.planks.children.forEach((p, i) => p.visible = i < this.perLog);
				sw.t = 0;
			}
		}
	}
	storeRoom() {
		return this.store.cap - this.store.planks - this.store.goods - this.store.logs;
	}
	updateWorks(dt) {
		if (!this.yard || !this.logBelt || !this.plankBelt) return;
		const lb = this.logBelt, pb = this.plankBelt;
		if (this.logPile - this.keep - this.resv.log > 0 && lb.canInsert(0)) {
			this.logPile--;
			const m = itemMesh("log");
			this.scene.add(m);
			const short = this.logNeed() - (this.store.logs - this.resv.log) - lb.items.filter((x) => x.k === "truck").length;
			lb.insert(m, short > 0 && (this.keepFlip = !this.keepFlip) ? "truck" : "log", 0);
		}
		const shown = Math.min(this.pileMeshes.length, this.logPile);
		this.pileMeshes.forEach((m, i) => m.visible = i < shown);
		lb.update(dt, (it) => {
			if (this.store.logs < this.rackLogs.length && this.storeRoom() > 0) {
				const slot = this.rackLogs[this.store.logs];
				this.store.logs++;
				const from = it.m.position.clone();
				this.flyers.push({
					m: it.m,
					from,
					to: () => slot.position.clone(),
					t: 0,
					dur: .35,
					h: .6,
					done: () => it.m.removeFromParent()
				});
			} else {
				it.m.removeFromParent();
				this.logPile++;
			}
			return true;
		});
		this.rackLogs.forEach((m, i) => m.visible = i < this.store.logs);
		const loud = (x) => Math.hypot(x - this.pos.x, MILL_Z - this.pos.z) < 12;
		for (const m of this.mills) {
			m.blade.rotation.z -= dt * (m.busy ? 30 : 8);
			m.idle = m.busy || m.pending ? 0 : m.idle + dt;
			if (m.busy) {
				m.t += dt;
				const u = Math.min(1, m.t / (this.sawEvery * .8));
				const z = 20.4 + u * 5.6;
				m.log.position.set(m.x, 1.1, z);
				m.planks.position.set(m.x, 1.1, z);
				for (const r of m.rollers) r.rotation.y -= dt * 12;
				if (Math.abs(z - MILL_Z) < .5 && loud(m.x)) {
					this.fort.sfx.saw();
					if (Math.random() < dt * 30) this.vfx.sparks(V(m.x + rand(-.15, .15), MILL_Z + rand(.1, .3), 1.25), 3, 1.8, 0xe8cf9a);
				}
				if (u >= 1) {
					m.busy = false;
					m.log.visible = m.planks.visible = false;
					m.pending = this.perLog;
				}
			} else if (m.pending > 0) {
				if (pb.canInsert(m.outS)) {
					const pl = itemMesh("plank");
					this.scene.add(pl);
					pb.insert(pl, "plank", m.outS);
					m.pending--;
				}
			} else {
				const it = lb.items.find((x) => x.k === "log" && Math.abs(x.s - m.pickS) < .56);
				if (it) {
					lb.remove(it);
					it.m.removeFromParent();
					m.busy = true;
					m.t = 0;
					m.log.visible = m.planks.visible = true;
					m.planks.children.forEach((p, i) => p.visible = i < this.perLog);
				}
			}
		}
		const intoStore = (it) => {
			if (this.storeRoom() <= 0) return false;
			if (it.k === "plank") this.store.planks++;
			else this.store.goods++;
			it.m.removeFromParent();
			return true;
		};
		pb.update(dt, intoStore);
		this.goodsBelt?.update(dt, intoStore);
		this.updateFactory(dt);
		const per = Math.max(1, Math.ceil(this.store.cap / this.bundles.length));
		const nb = Math.min(this.bundles.length, Math.ceil(this.store.planks / per));
		this.bundles.forEach((b, i) => b.visible = i < nb);
		const nc = Math.min(this.crates.length, Math.ceil(this.store.goods / Math.max(1, Math.ceil(this.store.cap / 60))));
		this.crates.forEach((c, i) => c.visible = i < nc);
		this.storeTag?.draw(`PLANKS ${this.store.planks} · LOGS ${this.store.logs} · CRATES ${this.store.goods}`, (this.store.cap - this.storeRoom()) / this.store.cap, this.storeRoom() <= 0 ? "#ff8a6a" : "#ffffff");
	}
	/** how much a crate of furniture is worth */
	goodValue() {
		return 30 + 10 * this.factory.level;
	}
	updateFactory(dt) {
		const F = this.factory, belt = this.goodsBelt;
		if (!F.on || !F.intake || !belt) return;
		const every = 9 / (1 + .35 * F.level);
		for (const w of this.workers) {
			if (w.job !== "staff" || w.riding || w.arriving) continue;
			w.rig.work = 0;
			if (w.phase === "wait" && F.intake.count >= 5) {
				for (let i = 0; i < 5; i++) F.intake.pop()?.m.removeFromParent();
				w.phase = "make";
				w.hitT = 0;
			} else if (w.phase === "make") {
				w.rig.work = 1;
				w.hitT += dt;
				if (w.hitT >= every) w.phase = "ready";
			} else if (w.phase === "ready" && belt.canInsert(0)) {
				const c = itemMesh("crate");
				this.scene.add(c);
				belt.insert(c, "good", 0);
				w.phase = "wait";
			}
		}
	}
	/** the i-th place in a stall's queue: a straight line out from the counter towards the road */
	queueSpot(st, i) {
		return V(st.pos.x, 7.1 + i * .85);
	}
	updateStall(dt) {
		const depth = this.queueMax / 4;
		const waiting = /* @__PURE__ */ new Map();
		for (const c of this.customers) if (!c.leaving) waiting.set(c.stall, (waiting.get(c.stall) ?? 0) + 1);
		this.spawnT -= dt;
		if (this.spawnT <= 0) {
			this.spawnT = rand(2.4, 4.2) * lerp(2, .5, this.sat) * (this.queueMax > 12 ? .7 : this.queueMax > 8 ? .85 : 1) / (1 + .5 * (this.stalls.length - 1));
			let st = null, best = 1e9;
			for (const s of this.stalls) {
				const n = waiting.get(s) ?? 0;
				const score = n - Math.min(s.stock.count, 10) / 5;
				if (n < depth && score < best) {
					best = score;
					st = s;
				}
			}
			if (st) {
				const rig = buildWorker(HELPER);
				rig.carryMoves = true;
				this.dressTraveller(rig);
				const pos = V(ARRIVE_X, WALK_Z);
				rig.root.position.copy(pos);
				this.scene.add(rig.root);
				const max = this.tut < 4 ? 150 : rand(70, 105);
				this.customers.push({
					stall: st,
					queued: false,
					rig,
					pos,
					yaw: -Math.PI / 2,
					st: {
						walk: 0,
						amt: 0
					},
					want: 3 + Math.floor(Math.random() * 6),
					got: 0,
					leaving: false,
					takeT: 0,
					carry: new Stack(rig.carry, 10, (i, o) => o.set(0, .12 + i * .075, 0)),
					patience: max,
					max,
					tag: new Tag(this.scene),
					angry: false
				});
			}
		}
		const serveGap = .1;
		const qi = /* @__PURE__ */ new Map();
		for (const c of [...this.customers]) {
			const st = c.stall;
			let to;
			if (c.leaving) to = c.pos.z < 9.8 ? V(st.pos.x + 1.45, WALK_Z) : V(LEAVE_X, WALK_Z);
			else {
				const q = qi.get(st) ?? 0;
				qi.set(st, q + 1);
				to = this.queueSpot(st, q);
				if (!c.queued && Math.abs(c.pos.x - to.x) > .5) to = V(to.x, WALK_Z);
				if (!c.queued && near(c.pos, this.queueSpot(st, q), .6)) c.queued = true;
				if (c.queued) c.patience -= dt;
				if (q === 0 && near(c.pos, to, .4)) {
					c.yaw = dampAngle(c.yaw, Math.PI, 8, dt);
					c.takeT += dt;
					const stock = st.stock;
					if (c.takeT > serveGap && c.got < c.want && stock.count > 0 && (stock.count >= c.want - c.got || c.got > 0)) {
						c.takeT = 0;
						const e = stock.pop();
						if (e) {
							this.hop(e.m, c.carry, "plank", .25, .6);
							c.got++;
						}
					}
					if (c.got >= c.want) {
						c.leaving = true;
						this.pay(c);
					}
				}
				if (!c.leaving && c.patience <= 0) this.storm(c);
			}
			const d = to.clone().sub(c.pos).setY(0);
			const len = d.length();
			let sp = 0;
			if (len > .08) {
				sp = Math.min(c.angry || len > 8 ? 3.4 : 2.2, len * 2.5);
				d.multiplyScalar(Math.min(1, sp * dt / len));
				c.pos.add(d);
				c.yaw = dampAngle(c.yaw, Math.atan2(d.x, d.z), 10, dt);
			}
			const seen = this.inView(c.pos);
			c.rig.root.visible = seen;
			if (seen) animateRig(c.rig, c.st, sp, 2.2, c.carry.count > 0, dt);
			c.rig.root.position.copy(c.pos);
			c.rig.root.rotation.y = c.yaw;
			c.tag.sprite.position.set(c.pos.x, 2.5, c.pos.z);
			c.tag.sprite.visible = seen && (!c.leaving || c.angry);
			if (c.angry) c.tag.draw("ANGRY", null, "#ff6a5a");
			else if (!c.leaving) {
				const n = c.want - c.got;
				c.tag.draw(`${n} PLANK${n > 1 ? "S" : ""}`, c.patience / c.max);
			}
			if (c.leaving && c.pos.x > 53) {
				this.scene.remove(c.rig.root);
				c.tag.dispose();
				this.customers.splice(this.customers.indexOf(c), 1);
			}
		}
	}
	/** Travellers look different from your crew: a wide hat and a pack on the back. */
	dressTraveller(rig) {
		const felt = mat([
			4864554,
			3028032,
			5916210,
			3820090
		][Math.floor(Math.random() * 4)], .95);
		const canvasMat = mat([
			9075290,
			6969928,
			5925466
		][Math.floor(Math.random() * 3)], .95);
		rig.root.updateMatrixWorld(true);
		const head = rig.bone?.("Head"), spine = rig.bone?.("Spine2");
		const rootK = rig.root.getWorldScale(new THREE.Vector3());
		const fix = (bone, g) => {
			const s = bone.getWorldScale(new THREE.Vector3());
			g.scale.setScalar(rootK.x / s.x);
			bone.add(g);
		};
		if (head) {
			const hat = new THREE.Group();
			const brim = new THREE.Mesh(new THREE.CylinderGeometry(.2, .21, .02, 18), felt);
			const crown = new THREE.Mesh(new THREE.CylinderGeometry(.1, .12, .13, 14), felt);
			crown.position.y = .07;
			hat.add(brim, crown);
			hat.position.y = .17 / Math.max(1e-6, head.getWorldScale(new THREE.Vector3()).y) * rootK.y;
			fix(head, hat);
		}
		if (spine) {
			const pack = new THREE.Group();
			const bag = new THREE.Mesh(rbox(.32, .4, .18, .05), canvasMat);
			const roll = new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, .36, 10), felt);
			roll.rotation.z = Math.PI / 2;
			roll.position.y = .24;
			pack.add(bag, roll);
			pack.position.z = -.17 / Math.max(1e-6, spine.getWorldScale(new THREE.Vector3()).z) * rootK.z;
			fix(spine, pack);
		}
		rig.root.traverse((o) => o.castShadow = true);
	}
	/** A traveller gives up waiting: they storm off, word gets round, and the camp pays for it. */
	storm(c) {
		c.leaving = c.angry = true;
		this.sat = clamp(this.sat - .07 / (1 + .3 * (this.stalls.length - 1)), 0, 1);
		this.lose(Math.ceil(c.want * this.price * .6), c.pos);
	}
	/** Money lost: shown in red where it happened. */
	lose(n, at) {
		this.wallet = Math.max(0, this.wallet - n);
		this.float(`-${n}`, "#ff5a4a", at);
		this.fort.sfx.ouch();
		if (this.sat < .35 && this.time - this.warnT > 35) {
			this.warnT = this.time;
			this.fort.hud.showBanner("CUSTOMERS UNHAPPY", "Serve them faster or they leave without paying", 2.6);
		}
	}
	float(text, color, at) {
		if (!this.inView(at, 30)) return;
		const t = new Tag(this.scene, 1.3);
		t.draw(text, null, color, false);
		t.sprite.position.set(at.x, 2.9, at.z);
		this.floats.push({
			tag: t,
			t: 0
		});
	}
	updateFloats(dt) {
		for (let i = this.floats.length - 1; i >= 0; i--) {
			const f = this.floats[i];
			f.t += dt;
			f.tag.sprite.position.y += dt * .9;
			f.tag.sprite.material.opacity = 1 - Math.max(0, (f.t - .9) / .6);
			if (f.t > 1.5) {
				f.tag.dispose();
				this.floats.splice(i, 1);
			}
		}
	}
	/** The traveller pays. Quick service and a happy camp earn tips. */
	pay(c) {
		const quick = c.patience / c.max > .5;
		const tip = this.sat > .8 ? c.want : 0;
		const total = c.want * this.price + tip;
		this.stats.sold += c.want;
		this.sat = clamp(this.sat + (quick ? .035 : .015), 0, 1);
		this.payCoins(total, c.pos);
		if (tip) this.float(`+${total} TIP`, "#ffd25a", c.pos);
		this.save();
	}
	/** Coins fly to you when you are close by; from far away they go straight to the wallet. */
	payCoins(total, from) {
		if (!near(this.pos, from, 22)) {
			this.wallet += total;
			this.float(`+${total}`, "#ffd25a", from);
			return;
		}
		const n = Math.min(6, total);
		for (let i = 0; i < n; i++) {
			const m = itemMesh("coin");
			m.position.copy(from).setY(1.4);
			this.scene.add(m);
			const share = i === n - 1 ? total - Math.floor(total / n) * (n - 1) : Math.floor(total / n);
			this.flyers.push({
				m,
				from: m.position.clone(),
				to: () => this.pos.clone().setY(1.3),
				t: -i * .07,
				dur: .55,
				h: 1.6,
				done: () => {
					m.removeFromParent();
					this.wallet += share;
					this.fort.sfx.coin();
				}
			});
		}
	}
	/** which kinds of truck can come to this dock yet */
	truckType(d) {
		const ok = (T) => {
			switch (T.name) {
				case "PICKUP": return true;
				case "FLATBED": return this.lvl("grove2") > 0;
				case "LORRY": return this.lvl("forklift") > 0;
				case "TIMBER SEMI": return !d.road && this.lvl("dock") >= 1;
				case "LOG TRUCK": return !d.road && this.yard;
				case "BOX VAN": return !d.road && this.factory.on;
				default: return !d.road && this.factory.on && this.factory.level >= 2;
			}
		};
		const pick = (c) => TRUCKS.filter((T) => T.cargo === c && ok(T));
		const goods = pick("good"), logs = pick("log"), timber = pick("plank");
		const r = Math.random();
		const pool = logs.length && r < .25 ? logs : goods.length && r < .6 ? goods : timber;
		return pool[Math.floor(Math.random() * pool.length)];
	}
	/** logs the waiting log trucks still need that no forklift has booked */
	logNeed() {
		let n = 0;
		for (const t of this.trucks) if (t.state === "load" && t.type.cargo === "log") n += Math.max(0, t.want - t.bed.count - t.reserved);
		return n;
	}
	spawnTruck(d) {
		const T = this.truckType(d);
		const want = Math.round(T.want * (1 + .08 * (this.saws.length - 1 + this.mills.length)));
		const b = buildTruck(T);
		const crate = T.cargo === "good";
		const cols = Math.max(1, Math.floor(b.bedL / (crate ? .8 : T.cargo === "log" ? 1 : 1.1)));
		const bed = new Stack(b.bedG, want, (i, o) => {
			if (T.cargo === "log") {
				const per = cols * 5, r = i % per;
				return o.set(-b.bedL / 2 + .55 + Math.floor(r / 5) * 1, .2 + Math.floor(i / per) * .3, (r % 5 - 2) * .33);
			}
			if (crate) {
				const per = cols * 2, r = i % per;
				return o.set(-b.bedL / 2 + .45 + Math.floor(r / 2) * .8, .28 + Math.floor(i / per) * .52, (r % 2 - .5) * .9);
			}
			const per = cols * 3, r = i % per;
			return o.set(-b.bedL / 2 + .6 + Math.floor(r / 3) * 1.1, .03 + Math.floor(i / per) * .07, (r % 3 - 1) * .6);
		});
		let pos, head, path;
		if (d.road) {
			pos = V(66, LANE_Z);
			head = 0;
			path = [{
				p: V(18 - b.bedX, LANE_Z),
				rev: true
			}];
		} else {
			pos = V(70, 13.4);
			head = Math.PI;
			const park = V(40.7 + T.len / 2, d.z);
			path = [
				{
					p: V(51, 13.4),
					rev: false
				},
				{
					p: V(51, d.z - 3.5),
					rev: false
				},
				{
					p: V(Math.max(56, park.x + T.len / 2 + 2), d.z),
					rev: false
				},
				{
					p: park,
					rev: true
				}
			];
		}
		b.g.position.copy(pos);
		b.g.rotation.y = head;
		this.scene.add(b.g);
		const max = T.pat * lerp(.85, 1.15, this.sat);
		const t = {
			g: b.g,
			type: T,
			want,
			len: T.len,
			bedX: b.bedX,
			bed,
			dock: d,
			state: "in",
			path,
			pos,
			head,
			patience: max,
			max,
			tag: new Tag(this.scene, 2.2),
			wheels: b.wheels,
			reserved: 0
		};
		d.truck = t;
		this.trucks.push(t);
	}
	updateTrucks(dt) {
		this.keep = Math.min(this.keep, this.logNeed());
		for (const d of this.docks) {
			d.pad.visible = d.on;
			if (!d.on || d.truck) continue;
			d.timer -= dt;
			if (d.timer <= 0) this.spawnTruck(d);
		}
		for (const t of [...this.trucks]) {
			const tgt = t.path[0];
			if (tgt) {
				const dx = tgt.p.x - t.pos.x, dz = tgt.p.z - t.pos.z, len = Math.hypot(dx, dz);
				if (len < .08) t.path.shift();
				else {
					let sp = tgt.rev ? 3.2 : 7;
					if (t.path.length === 1 && t.state !== "out") sp = Math.min(sp, len * 1.6 + .4);
					const step = Math.min(len, sp * dt);
					t.pos.x += dx / len * step;
					t.pos.z += dz / len * step;
					const want = Math.atan2(-dz, dx) + (tgt.rev ? Math.PI : 0);
					t.head = dampAngle(t.head, want, 4, dt);
					for (const w of t.wheels) w.rotation.z -= (tgt.rev ? -step : step) / .42;
				}
			} else if (t.state === "in") {
				t.state = "load";
				if (near(this.pos, t.pos, 20)) this.fort.sfx.horn();
			} else if (t.state === "out") {
				this.scene.remove(t.g);
				t.tag.dispose();
				this.trucks.splice(this.trucks.indexOf(t), 1);
				continue;
			}
			if (t.state === "load") t.head = dampAngle(t.head, 0, 4, dt);
			t.g.position.copy(t.pos);
			t.g.rotation.y = t.head;
			if (t.state !== "out") {
				t.patience -= dt * (t.state === "load" ? 1 : .4);
				if (t.state === "load" && t.bed.count >= t.want && !t.bed.items.some((e) => e.fly)) this.truckDone(t, true);
				else if (t.patience <= 0) this.truckDone(t, false);
			}
			const seen = this.inView(t.pos, 40);
			const off = t.len / 2 - .85;
			t.tag.sprite.position.set(t.pos.x + Math.cos(t.head) * off, 3.3, t.pos.z - Math.sin(t.head) * off);
			t.tag.sprite.visible = seen && (t.state !== "out" || t.path.length > 1);
			if (t.state === "out") t.tag.draw(t.bed.count >= t.want ? "THANKS!" : "ANGRY", null, t.bed.count >= t.want ? "#8fe07a" : "#ff6a5a");
			else t.tag.draw(`${t.type.name} ${t.bed.count}/${t.want}`, t.patience / t.max);
		}
	}
	/** A truck leaves: full ones pay well; ones that gave up pay for what they got, and the camp pays a penalty. */
	truckDone(t, full) {
		t.state = "out";
		const d = t.dock;
		d.truck = null;
		d.timer = (d.road ? rand(8, 16) : rand(3, 8)) * lerp(1.6, .6, this.sat);
		t.path = d.road ? [{
			p: V(72, LANE_Z),
			rev: false
		}] : [
			{
				p: V(55, d.z),
				rev: false
			},
			{
				p: V(55, 10.2),
				rev: false
			},
			{
				p: V(74, 10.2),
				rev: false
			}
		];
		const per = t.type.cargo === "good" ? this.goodValue() + 5 : t.type.cargo === "log" ? this.price : this.price + 1;
		const at = t.pos.clone();
		if (full) {
			const tip = this.sat > .8 ? Math.ceil(t.want * per / 10) : 0;
			this.payCoins(t.want * per + tip, at);
			this.stats.sold += t.want;
			this.sat = clamp(this.sat + .04, 0, 1);
			if (near(this.pos, at, 20)) this.fort.sfx.horn();
		} else {
			const got = t.bed.count;
			if (got) this.payCoins(got * per, at);
			this.stats.sold += got;
			this.sat = clamp(this.sat - .1, 0, 1);
			this.lose(Math.ceil((t.want - got) * per * .4), at);
		}
		this.save();
	}
	/** Find the most useful delivery for an idle forklift, and book the planks or crates for it. */
	planJob() {
		const avail = (c) => c === "plank" ? this.store.planks - this.resv.plank : c === "good" ? this.store.goods - this.resv.good : this.store.logs - this.resv.log;
		const book = (j) => {
			if (j.src === "store") this.resv[j.cargo] += j.n;
			else if (j.src === "pile") {
				this.keep -= j.n;
				this.resv.log += j.n;
			} else j.pile.resv += j.n;
			if (j.dst.kind === "truck") j.dst.truck.reserved += j.n;
			if (j.dst.kind === "factory") this.factory.incoming += j.n;
			return j;
		};
		const cap = (c) => c === "plank" ? 16 : c === "log" ? 9 : 4;
		const bestSaw = (min) => this.endPile.out.count - this.endPile.resv >= min ? this.endPile : null;
		const free = (sw) => sw.out.count - sw.resv;
		for (const d of this.docks) {
			const t = d.truck;
			if (!t || t.state !== "load") continue;
			const need = t.want - t.bed.count - t.reserved, c = t.type.cargo;
			if (need <= 0) continue;
			if (c === "log") {
				if (avail("log") > 0) return book({
					src: "store",
					pile: this.endPile,
					srcNode: d.road ? 7 : 7 + (d.i - 1),
					cargo: c,
					n: Math.min(cap(c), need, avail(c)),
					taken: 0,
					dst: {
						kind: "truck",
						truck: t
					}
				});
				continue;
			}
			if (this.yard && avail(c) > 0) {
				const node = d.road ? 7 : 7 + (d.i - 1);
				return book({
					src: "store",
					pile: this.endPile,
					srcNode: node,
					cargo: c,
					n: Math.min(cap(c), need, avail(c)),
					taken: 0,
					dst: {
						kind: "truck",
						truck: t
					}
				});
			}
			const sw = c === "plank" && d.road ? bestSaw(Math.min(4, need)) : null;
			if (sw) return book({
				src: "saw",
				pile: sw,
				srcNode: sw.node,
				cargo: c,
				n: Math.min(16, need, free(sw)),
				taken: 0,
				dst: {
					kind: "truck",
					truck: t
				}
			});
		}
		const F = this.factory;
		if (F.on && F.intake && avail("plank") >= 5) {
			const need = 32 - F.intake.count - F.incoming;
			if (need >= 8) return book({
				src: "store",
				pile: this.endPile,
				srcNode: 9,
				cargo: "plank",
				n: Math.min(16, need, avail("plank")),
				taken: 0,
				dst: { kind: "factory" }
			});
		}
		const full = this.yard && this.storeRoom() > 16 ? bestSaw(8) : null;
		if (full) return book({
			src: "saw",
			pile: full,
			srcNode: full.node,
			cargo: "plank",
			n: Math.min(16, free(full)),
			taken: 0,
			dst: { kind: "store" }
		});
		return null;
	}
	/** Give back what a job booked but could not pick up. */
	unbook(j, left) {
		if (j.src === "store") this.resv[j.cargo] = Math.max(0, this.resv[j.cargo] - left);
		else if (j.src === "pile") {
			this.resv.log = Math.max(0, this.resv.log - left);
			this.keep += left;
		} else j.pile.resv = Math.max(0, j.pile.resv - left);
		if (j.dst.kind === "truck") j.dst.truck.reserved = Math.max(0, j.dst.truck.reserved - left);
		if (j.dst.kind === "factory") this.factory.incoming = Math.max(0, this.factory.incoming - left);
	}
	dstNode(j) {
		const d = j.dst;
		if (d.kind === "pile") return 0;
		if (d.kind === "factory") return 16;
		if (d.kind === "store") return 6;
		return d.truck.dock.node;
	}
	routeTo(l, node) {
		l.path = [];
		let at = l.node;
		let guard = 0;
		while (at !== node && guard++ < 30) {
			at = NEXT[at][node];
			if (at < 0) break;
			l.path.push(at);
		}
	}
	/** drive along the stops; true once at the last one and facing its way */
	drive(l, dt) {
		const id = l.path[0];
		if (id === void 0) {
			const face = NODES[l.node].face;
			if (!face) return true;
			const want = Math.atan2(face.x - l.pos.x, face.z - l.pos.z);
			l.yaw = dampAngle(l.yaw, want, 6, dt);
			return Math.abs(Math.atan2(Math.sin(want - l.yaw), Math.cos(want - l.yaw))) < .25;
		}
		const to = NODES[id].p;
		const dx = to.x - l.pos.x, dz = to.z - l.pos.z, len = Math.hypot(dx, dz);
		if (len < .2) {
			l.node = id;
			l.path.shift();
			return false;
		}
		const want = Math.atan2(dx, dz);
		l.yaw = dampAngle(l.yaw, want, 6, dt);
		const sp = (Math.abs(Math.atan2(Math.sin(want - l.yaw), Math.cos(want - l.yaw))) > 1 ? 1 : 4.6) * Math.min(1, len / 1.5 + .4);
		const step = Math.min(len, sp * dt);
		l.pos.x += dx / len * step;
		l.pos.z += dz / len * step;
		for (const w of l.wheels) w.rotation.x += step / .3;
		return false;
	}
	updateLifts(dt) {
		for (const l of this.lifts) {
			l.t += dt;
			const parked = this.drive(l, dt);
			const j = l.job;
			if (!j) {
				if (l.t > .4) {
					l.t = 0;
					l.job = this.planJob();
					const home = this.yard ? PARK : 0;
					if (l.job) {
						l.phase = "toSrc";
						this.routeTo(l, l.job.srcNode);
					} else if (l.node !== home && !l.path.length) this.routeTo(l, home);
				}
			} else if (parked && l.t > .08) {
				l.t = 0;
				if (l.phase === "toSrc") l.phase = "loading";
				if (l.phase === "loading") this.loadLift(l, j);
				else if (l.phase === "toDst") l.phase = "unloading";
				if (l.phase === "unloading" && l.job) this.unload(l, l.job);
			}
			const up = l.load.count && l.phase !== "loading" && l.phase !== "unloading";
			l.carriage.position.y = damp(l.carriage.position.y, up ? .5 : .14, 6, dt);
			l.g.position.copy(l.pos);
			l.g.rotation.y = l.yaw;
		}
	}
	/** take one plank or crate onto the forks; once full (or nothing is left) set off */
	loadLift(l, j) {
		let got = false;
		if (j.taken < j.n) {
			if (j.src === "saw") {
				const e = j.pile.out.pop();
				if (e) {
					this.hop(e.m, l.load, "plank", .2, .5);
					got = true;
				}
			} else if (j.src === "pile") {
				if (this.logPile > 0) {
					this.logPile--;
					const m = itemMesh("log");
					m.position.set(LOG_DROP.x + 2.4, .6, LOG_DROP.z);
					this.scene.add(m);
					this.hop(m, l.load, "log", .3, .6);
					got = true;
				}
			} else if ((j.cargo === "plank" ? this.store.planks : j.cargo === "log" ? this.store.logs : this.store.goods) > 0) {
				if (j.cargo === "plank") this.store.planks--;
				else if (j.cargo === "log") this.store.logs--;
				else this.store.goods--;
				const k = j.cargo === "plank" ? "plank" : j.cargo === "log" ? "log" : "crate";
				const m = itemMesh(k);
				m.position.copy(l.pos).setY(1.6);
				this.scene.add(m);
				this.hop(m, l.load, k, .2, .4);
				got = true;
			}
			if (got) {
				j.taken++;
				if (j.src === "store") this.resv[j.cargo] = Math.max(0, this.resv[j.cargo] - 1);
				else if (j.src === "pile") this.resv.log = Math.max(0, this.resv.log - 1);
				else j.pile.resv = Math.max(0, j.pile.resv - 1);
			}
		}
		if (got) return;
		if (j.taken < j.n) {
			this.unbook(j, j.n - j.taken);
			j.n = j.taken;
		}
		if (!l.load.count) {
			l.job = null;
			l.phase = "idle";
		} else {
			l.phase = "toDst";
			this.routeTo(l, this.dstNode(j));
		}
	}
	unload(l, j) {
		const d = j.dst;
		let target = null;
		if (d.kind === "pile") target = this.endPile.out.room > 0 ? this.endPile.out : null;
		else if (d.kind === "factory") target = this.factory.intake && this.factory.intake.room > 0 ? this.factory.intake : null;
		else if (d.kind === "truck") {
			const t = d.truck;
			if (t.state === "load" && t.bed.count < t.want) target = t.bed;
			else {
				t.reserved = 0;
				j.dst = this.yard ? { kind: "store" } : { kind: "pile" };
				this.routeTo(l, this.dstNode(j));
				l.phase = "toDst";
				return;
			}
		}
		const e = l.load.pop();
		if (!e) {
			l.job = null;
			l.phase = "idle";
			return;
		}
		if (d.kind === "store" && e.k === "log") {
			if (this.storeRoom() > 0) this.store.logs++;
			else this.logPile++;
			e.m.removeFromParent();
		} else if (d.kind === "store") {
			if (this.storeRoom() > 0) {
				if (e.k === "crate") this.store.goods++;
				else this.store.planks++;
				e.m.removeFromParent();
			} else l.load.addNow(e.k, e.m);
		} else if (target) {
			this.hop(e.m, target, e.k, .3, .9);
			if (d.kind === "truck") d.truck.reserved = Math.max(0, d.truck.reserved - 1);
			if (d.kind === "factory") this.factory.incoming = Math.max(0, this.factory.incoming - 1);
		} else l.load.addNow(e.k, e.m);
		if (!l.load.count) {
			l.job = null;
			l.phase = "idle";
		}
	}
	updateBus(dt) {
		if (!this.bus) {
			const waiting = this.workers.filter((w) => w.riding);
			if (!waiting.length) return;
			const b = buildBus();
			const pos = V(72, 13.4);
			b.g.position.copy(pos);
			b.g.rotation.y = Math.PI;
			this.scene.add(b.g);
			this.bus = {
				g: b.g,
				pos,
				head: Math.PI,
				wheels: b.wheels,
				path: [BUS_STOP.clone()],
				state: "in",
				riders: waiting.slice(0, 10),
				t: 0
			};
		}
		const bus = this.bus;
		const to = bus.path[0];
		if (to) {
			const dx = to.x - bus.pos.x, dz = to.z - bus.pos.z, len = Math.hypot(dx, dz);
			if (len < .1) bus.path.shift();
			else {
				const sp = Math.min(8, len * 1.5 + .5);
				const step = Math.min(len, sp * dt);
				bus.pos.x += dx / len * step;
				bus.pos.z += dz / len * step;
				bus.head = dampAngle(bus.head, Math.atan2(-dz, dx), 4, dt);
				for (const w of bus.wheels) w.rotation.z -= step / .45;
			}
		} else if (bus.state === "in") {
			bus.state = "drop";
			bus.t = 0;
			if (near(this.pos, bus.pos, 25)) this.fort.sfx.horn();
		} else if (bus.state === "drop") {
			bus.t += dt;
			if (bus.t > .35) {
				bus.t = 0;
				const w = bus.riders.shift();
				if (w) {
					w.riding = false;
					w.arriving = true;
					w.pos.set(bus.pos.x - 1.5, 0, bus.pos.z + 1);
					w.rig.root.visible = true;
					this.vfx.sparks(w.pos.clone().setY(1.2), 6, 2, 8049515);
				} else {
					bus.state = "out";
					bus.path = [
						V(32, 13.4),
						V(30, 11.5),
						V(33, 10.2),
						V(76, 10.2)
					];
				}
			}
		} else {
			this.scene.remove(bus.g);
			this.bus = null;
			return;
		}
		bus.g.position.copy(bus.pos);
		bus.g.rotation.y = bus.head;
	}
	walk(w, to, speed, dt) {
		const dx = to.x - w.pos.x, dz = to.z - w.pos.z, len = Math.hypot(dx, dz);
		if (len < .12) return 0;
		const step = Math.min(len, speed * dt);
		let ux = dx / len, uz = dz / len;
		if (w.detour && w.detour > 0) {
			w.detour -= dt;
			const a = ((w.id ?? 0) % 2 ? 1 : -1) * 1.1, c = Math.cos(a), sn = Math.sin(a);
			[ux, uz] = [ux * c - uz * sn, ux * sn + uz * c];
		}
		const x0 = w.pos.x, z0 = w.pos.z;
		w.pos.x += ux * step;
		w.pos.z += uz * step;
		this.collide(w.pos);
		const moved = Math.hypot(w.pos.x - x0, w.pos.z - z0);
		if (w.detour !== void 0 && moved < step * .35 && step > .001) w.detour = .7;
		w.yaw = dampAngle(w.yaw, moved > 1e-4 ? Math.atan2(w.pos.x - x0, w.pos.z - z0) : Math.atan2(ux, uz), 10, dt);
		return speed;
	}
	/** is a point close enough to the camera's view to be worth drawing and animating? */
	inView(p, r = 34) {
		return Math.abs(p.x - this.camTarget.x) < r && Math.abs(p.z - this.camTarget.z) < r;
	}
	/** drop carried logs at the saw or the log pile, one at a time */
	dropLogs(w, dt, only) {
		const goal = only ?? this.logGoal(w.pos);
		const sw = goal >= 0 ? this.saws[goal] : null;
		let spot;
		if (!sw) spot = V(LOG_DROP.x + .6 + (w.id % 4 - 1.5) * .66, LOG_DROP.z - 1.3 - Math.floor(w.id / 4) % 3 * .66);
		else if (sw.axis === "x") spot = V(sw.inPos.x - .9 + (w.id % 4 - 1.5) * .66, sw.inPos.z - 1.25 - Math.floor(w.id / 4) % 3 * .66);
		else spot = V(sw.inPos.x - 1.25 - Math.floor(w.id / 4) % 2 * .6, sw.inPos.z - .3 + w.id % 4 * .55);
		const sp = this.walk(w, spot, 3.3, dt);
		if (!sp) {
			const pad = sw ? sw.inPos : LOG_DROP;
			w.yaw = dampAngle(w.yaw, Math.atan2(pad.x - w.pos.x, pad.z - w.pos.z), 10, dt);
			w.hitT += dt;
			if (w.hitT > .12) {
				w.hitT = 0;
				if (!sw) {
					const e = w.carry.pop();
					if (e) this.toPile(e.m);
				} else if (sw.in.room > 0) {
					const e = w.carry.pop();
					if (e) this.hop(e.m, sw.in, "log");
				} else if (sw.i === 0 && this.spare < this.spareMeshes.length) {
					const e = w.carry.pop();
					if (e) this.toSpare(e.m);
				} else w.status = "SAW FULL";
			}
		}
		return sp;
	}
	/** a log flies onto the spare pile beside the starter saw */
	toSpare(m) {
		const from = new THREE.Vector3();
		m.getWorldPosition(from);
		this.scene.attach(m);
		this.spare++;
		this.flyers.push({
			m,
			from,
			to: () => SPARE.clone().setY(.5),
			t: 0,
			dur: .35,
			h: 1,
			done: () => m.removeFromParent()
		});
	}
	/** the nearest felled log no one else is fetching */
	nearestLoose(from, within = 1e9) {
		let best = null, bd = within;
		for (const l of this.loose) {
			if (l.claimed) continue;
			const d = Math.abs(l.pos.x - from.x) + Math.abs(l.pos.z - from.z);
			if (d < bd) {
				bd = d;
				best = l;
			}
		}
		return best;
	}
	updateWorkers(dt) {
		this.freeHands = 0;
		for (const w of this.workers) if ((w.job === "hauler" || w.job === "sawyer") && w.idleT > .5) this.freeHands++;
		for (const w of this.workers) {
			if (w.riding) continue;
			let sp = 0;
			w.status = "";
			if (w.job !== "staff") w.rig.work = 0;
			if (w.arriving) {
				sp = this.walk(w, w.home, 3.4, dt);
				if (!sp) w.arriving = false;
			} else if (w.job === "sawyer") sp = this.updateSawyer(w, dt);
			else if (w.job === "jack") sp = this.updateJack(w, dt);
			else if (w.job === "hauler") sp = this.updateHauler(w, dt);
			else {
				sp = this.walk(w, w.home, 2.5, dt);
				if (!sp) w.yaw = dampAngle(w.yaw, w.face, 8, dt);
				if (w.job === "staff" && w.phase === "wait") w.status = "NO PLANKS";
			}
			const seen = this.inView(w.pos);
			w.rig.root.visible = seen;
			if (seen) animateRig(w.rig, w.st, sp, 3.4, w.carry.count > 0, dt);
			w.rig.root.position.copy(w.pos);
			w.rig.root.rotation.y = w.yaw;
			w.idleT = w.status ? w.idleT + dt : 0;
			if (w.idleT > 1.2 && seen) {
				w.tag ??= new Tag(this.scene, 1.5);
				w.tag.draw(w.status, null, "#ffd25a");
				w.tag.sprite.position.set(w.pos.x, 2.55, w.pos.z);
				w.tag.sprite.visible = true;
			} else if (w.tag) w.tag.sprite.visible = false;
		}
		this.spread();
	}
	/** nudge workers who stand too close apart, so they never stand inside each other */
	spread() {
		const ws = this.workers.filter((w) => !w.riding);
		for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
			const a = ws[i].pos, b = ws[j].pos;
			const dx = b.x - a.x, dz = b.z - a.z;
			if (Math.abs(dx) > .6 || Math.abs(dz) > .6) continue;
			const d = Math.hypot(dx, dz);
			if (d >= .6) continue;
			const push = (.6 - d) / 2, nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
			a.x -= nx * push;
			a.z -= nz * push;
			b.x += nx * push;
			b.z += nz * push;
			ws[i].rig.root.position.copy(a);
			ws[j].rig.root.position.copy(b);
		}
	}
	/** take a felled log lying nearby into a worker's arms */
	grab(w, within, dt) {
		let l = w.loot;
		if (l && (!this.loose.includes(l) || w.carry.room <= 0)) {
			l.claimed = false;
			l = w.loot = null;
		}
		if (!l && w.carry.room > 0) {
			l = this.nearestLoose(w.pos, within);
			if (l) {
				l.claimed = true;
				w.loot = l;
			}
		}
		if (!l) return -1;
		const sp = this.walk(w, l.pos, 3.4, dt);
		if (near(w.pos, l.pos, 1.2)) {
			this.loose.splice(this.loose.indexOf(l), 1);
			this.hop(l.m, w.carry, "log");
			w.loot = null;
		}
		return sp;
	}
	/** let go of a felled log this worker meant to fetch */
	letGo(w) {
		if (w.loot) w.loot.claimed = false;
		w.loot = null;
	}
	/** can the saws take more logs right now (the starter saw's stack, its spare pile, or the timber works' log pile)? */
	roomForLogs() {
		return this.yard || this.saws.some((sw) => sw.in.room > 0) || this.spare < this.spareMeshes.length;
	}
	updateJack(w, dt) {
		let sp = 0;
		if (w.phase === "go") {
			if (!w.tree && this.loose.length >= 60) {
				sp = this.walk(w, w.home, 3, dt);
				if (!sp) {
					w.status = "NEED HAULERS";
					w.yaw = dampAngle(w.yaw, w.face, 8, dt);
				}
				return sp;
			}
			if (!w.tree || w.tree.state !== "stand") {
				if (w.tree) w.tree.claimed = false;
				w.tree = this.nearestTree(w.pos, true)?.tree ?? null;
				if (w.tree) w.tree.claimed = true;
			}
			if (w.tree) {
				const t = w.tree, a = Math.atan2(w.pos.x - t.x, w.pos.z - t.z);
				sp = this.walk(w, V(t.x + Math.sin(a) * 1.1, t.z + Math.cos(a) * 1.1), 3.3, dt);
				if (!sp) w.phase = "chop";
			} else {
				sp = this.walk(w, w.home, 3, dt);
				if (!sp) {
					w.status = "NO TREES";
					w.yaw = dampAngle(w.yaw, w.face, 8, dt);
				}
			}
		} else if (w.phase === "chop") {
			const t = w.tree;
			if (!t) w.phase = "go";
			else if (t.state === "stand") {
				w.rig.work = this.crewSaws ? 2 : 1.1;
				w.yaw = dampAngle(w.yaw, Math.atan2(t.x - w.pos.x, t.z - w.pos.z), 10, dt);
				w.hitT += dt;
				if (w.hitT > (this.crewSaws ? .38 : .9)) {
					w.hitT = 0;
					this.hit(t, 1, w.pos, this.crewSaws, false);
				}
			} else if (t.state === "stump") {
				t.claimed = false;
				w.tree = null;
				w.phase = "go";
			}
		} else if (w.phase === "collect") {
			sp = this.grab(w, 10, dt);
			if (sp < 0) {
				sp = 0;
				this.letGo(w);
				w.phase = w.carry.count ? "deliver" : "go";
			}
		} else {
			sp = this.dropLogs(w, dt);
			if (!w.carry.count) w.phase = "go";
		}
		return sp;
	}
	/** the saw a hauler works for (an index), or -1 for the timber works' log pile that feeds the sawmills */
	haulerSaw(w) {
		const pile = this.yard ? Math.max(1, Math.min(this.saws.length, 1 + this.mills.length)) : 0;
		const k = w.slot % (this.saws.length + pile);
		return k < this.saws.length ? k : -1;
	}
	updateHauler(w, dt) {
		let sp = 0;
		const mine = this.haulerSaw(w);
		if (w.phase === "collect") {
			sp = w.carry.count || this.roomForLogs() ? this.grab(w, 1e9, dt) : -1;
			if (sp < 0) {
				this.letGo(w);
				if (w.carry.count) w.phase = "deliver";
				sp = w.carry.count ? 0 : this.walk(w, w.home, 3, dt);
				if (!sp && !w.carry.count) w.status = this.roomForLogs() ? "NO LOGS" : "SAW FULL";
			}
		} else {
			sp = this.dropLogs(w, dt, mine);
			if (!w.carry.count) w.phase = "collect";
		}
		return sp;
	}
	/** A sawyer minds their sawmill; when it has had no logs for a while they fetch felled logs for it. */
	updateSawyer(w, dt) {
		let sp = 0;
		const m = this.mills[w.slot];
		if (w.phase === "post") {
			sp = this.walk(w, w.home, 2.5, dt);
			if (!sp) w.yaw = dampAngle(w.yaw, w.face, 8, dt);
			w.rig.work = m && m.idle < 3 ? .8 : 0;
			if (m && m.idle >= 3 && this.logPile - this.keep - this.resv.log <= 0 && !this.logBelt?.items.length) {
				w.hitT += dt;
				if (!sp) w.status = "NO LOGS";
				if (w.hitT > 4 && this.nearestLoose(w.pos)) {
					w.hitT = 0;
					w.phase = "collect";
				}
			} else w.hitT = 0;
		} else if (w.phase === "collect") {
			sp = this.grab(w, 1e9, dt);
			if (sp < 0 || w.carry.count >= 4) {
				sp = Math.max(0, sp);
				this.letGo(w);
				w.phase = w.carry.count ? "deliver" : "post";
			}
		} else {
			sp = this.dropLogs(w, dt);
			if (!w.carry.count) w.phase = "post";
		}
		return sp;
	}
	updateFlyers(dt) {
		for (let i = this.flyers.length - 1; i >= 0; i--) {
			const f = this.flyers[i];
			f.t += dt;
			if (f.t < 0) continue;
			const u = Math.min(1, f.t / f.dur);
			f.m.position.lerpVectors(f.from, f.to(), u);
			f.m.position.y += Math.sin(u * Math.PI) * f.h;
			if (u >= 1) {
				this.flyers.splice(i, 1);
				f.done();
			}
		}
	}
	updateCamera(dt) {
		const want = this.running ? this.pos : V(Math.sin(this.time * .15) * 4 - 2, -1);
		this.camTarget.x = damp(this.camTarget.x, want.x, 5, dt);
		this.camTarget.z = damp(this.camTarget.z, want.z - 1.5, 5, dt);
		this.camera.position.copy(this.camTarget).add(this.camOffset());
		this.camera.lookAt(this.camTarget);
		this.light.position.set(this.camTarget.x - 9, 22, this.camTarget.z + 8);
		this.light.target.position.set(this.camTarget.x, 0, this.camTarget.z);
	}
	/** the next thing to aim for: a tutorial step, or the cheapest price tile on show */
	goal() {
		if (this.tut < 4) {
			const at = [
				this.nearestTree(this.pos)?.pos ?? null,
				this.saws[0].inPos,
				this.stalls[0].pos,
				this.stalls[0].stock.count < 4 ? this.saws[0].inPos : null
			][this.tut];
			return {
				text: TUTORIAL[this.tut],
				at,
				prog: this.tut === 3 ? Math.min(1, this.stats.sold / 12) : null,
				num: this.tut + 1
			};
		}
		let best = null, name = "", text = "";
		for (const it of this.items) {
			const p = it.pad;
			if (p?.group.visible && (!best || p.left < best.left)) {
				best = p;
				name = this.padTitle(it);
				text = it.text;
			}
		}
		const bought = this.items.reduce((a, it) => a + it.n, 0);
		if (!best) return {
			text: "The timber works are complete. Keep the saws singing!",
			at: null,
			prog: null,
			num: 5 + bought
		};
		return {
			text: `${name}: ${text}`,
			at: best.pos,
			prog: best.paid / best.cost,
			num: 5 + bought
		};
	}
	updateHud(dt) {
		const h = this.fort.hud;
		h.tick(dt);
		h.setCoins(this.wallet);
		const g = this.goal();
		h.setQuest(g.num, g.text, g.prog);
		if (this.moodEl && this.moodFill && this.moodN) {
			const pct = Math.round(this.sat * 100);
			this.moodFill.style.width = `${pct}%`;
			this.moodFill.style.background = `hsl(${this.sat * 115}, 70%, 50%)`;
			this.moodN.textContent = `${pct}%`;
			this.moodEl.classList.toggle("low", this.sat < .35);
		}
		if (this.worksEl && this.frame % 10 === 0) {
			const rows = [
				["WORKERS", `${this.workers.length}/${MAX_WORKERS}`],
				["FORKLIFTS", `${this.lifts.length}/20`],
				["SAWS", `${this.saws.length + this.mills.length}/14`],
				["STALLS", `${this.stalls.length}/${MAX_STALLS}`]
			];
			if (this.yard) rows.push(["WAREHOUSE", `${this.store.cap - this.storeRoom()}/${this.store.cap}`], ["LOG PILE", `${this.logPile}`]);
			const html = rows.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("");
			if (html !== this.worksKey) {
				this.worksKey = html;
				this.worksEl.innerHTML = html;
			}
		}
		const at = g.at;
		const mk = this.marker;
		mk.arrow.visible = mk.ring.visible = !!at;
		if (at) {
			mk.arrow.position.set(at.x, 1.4 + Math.abs(Math.sin(this.time * 3.5)) * .45 + (this.tut === 0 ? 4.5 : 0), at.z);
			mk.arrow.rotation.y = this.time * 1.5;
			mk.ring.position.set(at.x, .09, at.z);
			mk.ring.visible = Math.hypot(at.x - this.pos.x, at.z - this.pos.z) > 1.4;
			const p = at.clone().setY(1).project(this.camera);
			if (p.z > 1 || Math.abs(p.x) > .92 || Math.abs(p.y) > .88) {
				let x = p.x, y = p.y;
				if (p.z > 1) {
					x = -x;
					y = -y;
				}
				const k = Math.max(Math.abs(x) / .85, Math.abs(y) / .78);
				x /= k;
				y /= k;
				h.setEdge((x + 1) / 2 * innerWidth, (1 - y) / 2 * innerHeight, Math.atan2(-y, x), true);
			} else h.setEdge(0, 0, 0, false);
		} else h.setEdge(0, 0, 0, false);
	}
	save() {
		try {
			const lv = {};
			for (const it of this.items) if (it.n) lv[it.id] = it.n;
			localStorage.setItem(SAVE, JSON.stringify({
				v: 2,
				t: Date.now(),
				lv,
				tut: this.tut,
				wallet: Math.floor(this.wallet),
				sold: this.stats.sold,
				sat: Math.round(this.sat * 100) / 100,
				store: [
					this.store.planks,
					this.store.goods,
					this.store.logs
				],
				logs: this.logPile,
				spare: this.spare
			}));
		} catch {}
	}
	load() {
		let s = null;
		try {
			s = JSON.parse(localStorage.getItem(SAVE) ?? "null");
		} catch {
			s = null;
		}
		if (!s) return;
		let lv = s.lv ?? {};
		let tut = s.tut ?? 0;
		if (!s.lv && s.done) {
			const done = new Set(s.done);
			lv = {};
			for (const id of done) if (/^jack\d?$/.test(id)) lv.jack = (lv.jack ?? 0) + 1;
			else if (![
				"chop",
				"saw",
				"sell",
				"cash",
				"end"
			].includes(id)) lv[id] = 1;
			tut = done.has("cash") ? 4 : done.has("sell") ? 3 : done.has("saw") ? 2 : done.has("chop") ? 1 : 0;
		}
		this.tut = Math.min(4, tut);
		for (const it of this.items) {
			const n = Math.min(it.max, lv[it.id] ?? 0);
			for (let i = 0; i < n; i++) this.buyItem(it, true);
		}
		this.wallet = s.wallet ?? 0;
		this.stats.sold = s.sold ?? 0;
		this.sat = s.sat ?? .7;
		if (this.yard && s.store) {
			this.store.planks = Math.min(this.store.cap, s.store[0] ?? 0);
			this.store.goods = Math.min(this.store.cap - this.store.planks, s.store[1] ?? 0);
			this.store.logs = Math.min(60, this.storeRoom(), s.store[2] ?? 0);
		}
		if (this.yard) this.logPile = s.logs ?? 0;
		this.spare = Math.min(this.spareMeshes.length, s.spare ?? 0);
	}
	static get hasSave() {
		try {
			return !!localStorage.getItem(SAVE);
		} catch {
			return false;
		}
	}
	static reset() {
		try {
			localStorage.removeItem(SAVE);
		} catch {}
	}
};
// src/main.ts
var canvas = document.getElementById("view");
var playBtn = document.getElementById("play");
playBtn.disabled = true;
await loadKit();
playBtn.disabled = false;
var game = new Game(canvas);
dressScene(game.scene);
for (const ev of [
	"gesturestart",
	"gesturechange",
	"dblclick",
	"contextmenu"
]) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
document.fonts?.ready.then(() => game.redrawPads());
var $ = (id) => document.getElementById(id);
var home = document.getElementById("home");
var play = document.getElementById("play");
var playLabel = document.getElementById("play-label");
var restart = document.getElementById("restart");
var GAMES = {
	fort: {
		kicker: "Survival defence",
		title: ["STACK", "FORT"],
		tag: "The dead are at the fence. Quarry stone, arm the walls and hold the line, wave after wave."
	},
	forest: {
		kicker: "Woodland trade",
		title: ["TIMBER", "CAMP"],
		tag: "Fell the old pines, run them through the saw and sell planks to the travellers on the road."
	}
};
var forest = null;
var chosen = localStorage.getItem("sf.pick") === "forest" ? "forest" : "fort";
var choose = (g) => {
	chosen = g;
	try {
		localStorage.setItem("sf.pick", g);
	} catch {}
	if (g === "forest" && !forest) {
		forest = new Forest(game);
		dressScene(forest.scene);
	}
	const info = GAMES[g];
	$("g-kicker").textContent = info.kicker;
	const spans = $("g-title").querySelectorAll("span");
	spans[0].textContent = info.title[0];
	spans[1].textContent = info.title[1];
	$("g-tag").textContent = info.tag;
	const saved = g === "fort" ? game.hasSave : Forest.hasSave;
	playLabel.textContent = saved ? "Continue" : "Play";
	restart.classList.toggle("hidden", !saved);
	for (const b of document.querySelectorAll("#pick button")) b.setAttribute("aria-selected", String(b.dataset.g === g));
};
for (const b of document.querySelectorAll("#pick button")) b.addEventListener("click", () => choose(b.dataset.g));
play.addEventListener("click", () => {
	home.classList.add("gone");
	document.body.classList.add("playing");
	document.body.classList.toggle("forest", chosen === "forest");
	if (chosen === "forest") forest.start();
	else game.start();
	if (matchMedia("(pointer: coarse)").matches) document.documentElement.requestFullscreen?.().catch(() => void 0);
});
restart.addEventListener("click", () => {
	if (chosen === "forest") Forest.reset();
	else Game.reset();
	location.reload();
});
document.getElementById("games").addEventListener("click", (e) => {
	e.stopPropagation();
	if (chosen === "forest") forest?.save();
	else game.save();
	cloud.flush();
	location.reload();
});
var cloud = game.cloud;
choose(chosen);
var acct = $("account");
var form = $("acct-form");
var open = $("acct-open");
var who = $("acct-who");
var msg = $("acct-msg");
var email = $("acct-email");
var pass = $("acct-pass");
var drawAccount = () => {
	acct.classList.toggle("hidden", !cloud.enabled);
	who.classList.toggle("hidden", !cloud.signedIn);
	open.classList.toggle("hidden", cloud.signedIn || !form.classList.contains("hidden"));
	if (cloud.signedIn) form.classList.add("hidden");
	who.querySelector("b").textContent = cloud.email ?? "";
};
var say = (t, bad = false) => {
	msg.textContent = t;
	msg.classList.toggle("bad", bad);
};
/** After signing in: bring down a newer cloud fort, or put this browser's fort online. */
async function sync(fromLoad) {
	const remote = await cloud.load().catch(() => null);
	const local = Game.readLocal();
	const localT = Number(local?.t ?? 0);
	if (remote && remote.updated > localT + 2e3 && JSON.stringify(remote.data) !== JSON.stringify(local)) {
		if (!home.classList.contains("gone")) {
			if (fromLoad && sessionStorage.getItem("sf.synced")) return;
			sessionStorage.setItem("sf.synced", "1");
			Game.writeLocal({
				...remote.data,
				t: remote.updated
			});
			location.reload();
		}
	} else if (local && (!remote || localT > remote.updated)) await cloud.uploadNow(local);
}
open.addEventListener("click", (e) => {
	e.stopPropagation();
	form.classList.remove("hidden");
	open.classList.add("hidden");
	email.focus();
});
form.addEventListener("keydown", (e) => e.stopPropagation());
form.addEventListener("keyup", (e) => e.stopPropagation());
async function go(kind) {
	const em = email.value.trim(), pw = pass.value;
	if (!/^\S+@\S+\.\S+$/.test(em)) return say("Enter your email address.", true);
	if (pw.length < 6) return say("Use a password of at least 6 characters.", true);
	say(kind === "in" ? "Signing in..." : "Creating your account...");
	try {
		const r = kind === "in" ? await cloud.signIn(em, pw) : await cloud.signUp(em, pw);
		if (r === "confirm") {
			say("Almost there: open the link we emailed you, then sign in here.");
			return;
		}
		if (r) return say(r, true);
		pass.value = "";
		say("");
		drawAccount();
		await sync(false);
	} catch {
		say("No connection. Check your internet and try again.", true);
	}
}
form.addEventListener("submit", (e) => {
	e.preventDefault();
	go("in");
});
$("acct-up").addEventListener("click", () => void go("up"));
$("acct-out").addEventListener("click", () => {
	cloud.flush();
	cloud.signOut();
	drawAccount();
});
drawAccount();
if (cloud.signedIn) sync(true).then(drawAccount);
addEventListener("pagehide", () => cloud.flush());
document.addEventListener("visibilitychange", () => {
	if (document.visibilityState === "hidden") cloud.flush();
});
var sound = document.getElementById("sound");
var drawSound = () => sound.classList.toggle("off", !game.sfx.on);
drawSound();
sound.addEventListener("click", (e) => {
	e.stopPropagation();
	game.sfx.toggle();
	drawSound();
});
var last = performance.now();
function frame(now) {
	const dt = Math.min(.05, (now - last) / 1e3);
	last = now;
	if (chosen === "forest" && forest) {
		forest.update(dt);
		forest.render();
	} else {
		game.update(dt);
		game.render();
	}
	requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
