/** Pictures and models: where they are, and keeping them on the device between visits. */
import * as THREE from 'three';

/** a short stamp of each file's contents, filled in by the build: a changed file gets a new address */
declare const __FILES__: Record<string, string>;
const STAMPS: Record<string, string> = typeof __FILES__ === 'undefined' ? {} : __FILES__;

/** the address of a file in public/, e.g. file('models/dog.glb') */
export const file = (path: string) => `${import.meta.env.BASE_URL}${path}${STAMPS[path] ? `?v=${STAMPS[path]}` : ''}`;

/** the device's own store of files; null when there is none (a private window, no room, or while developing) */
const box: Promise<Cache | null> = 'caches' in globalThis && Object.keys(STAMPS).length ? caches.open('stack-fort-files').catch(() => null) : Promise.resolve(null);

/** A file, from the device when it was fetched on an earlier visit. */
export async function bytes(path: string, quiet = false): Promise<Blob> {
  const url = new URL(file(path), location.href).href, b = await box;
  const kept = await b?.match(url).catch(() => undefined);
  if (kept) return kept.blob();
  const r = await fetch(url, quiet ? ({ priority: 'low' } as RequestInit) : undefined);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  if (b) void b.put(url, r.clone()).catch(() => undefined);
  return r.blob();
}

/** A picture to put on something; it fills in when it arrives. */
export function picture(path: string) {
  const t = new THREE.Texture();
  void (async () => {
    for (let i = 0; i < 3; i++) {
      try {
        const url = URL.createObjectURL(await bytes(path)), img = new Image();
        img.src = url;
        await img.decode();
        URL.revokeObjectURL(url);
        t.image = img;
        t.needsUpdate = true;
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 800 * (i + 1)));
      }
    }
    console.warn(`${path} not loaded`);
  })();
  return t;
}

let begun = false;
/** Fetch what the other games need, one file at a time, while this one is being played. */
export async function fetchRest() {
  const b = await box;
  if (begun || !b) return;
  begun = true;
  try {
    const now = new Set(Object.keys(STAMPS).map((p) => new URL(file(p), location.href).href));
    for (const k of await b.keys()) if (!now.has(k.url)) await b.delete(k);
    // somebody saving data only keeps what they have already used
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    for (const p of Object.keys(STAMPS)) await bytes(p, true);
  } catch {
    /* no connection, or no room: they will be fetched when they are needed */
  }
}
