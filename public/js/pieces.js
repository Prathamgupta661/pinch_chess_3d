// The chess set. The shapes are carved in advance by tools/build-assets.mjs, so loading them takes no work.
import { BufferAttribute, BufferGeometry, CubeTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBFormat, UnsignedInt5999Type } from 'three';

export const HEIGHT = { p: 0.86, r: 0.98, n: 1.18, b: 1.3, q: 1.55, k: 1.74 };

async function unpack(name) {
  const res = await fetch(new URL(`../data/${name}.bin`, import.meta.url)).catch(() => null);
  if (!res?.ok) throw new Error('The chess pieces could not be loaded. Check your internet and reload the page.');
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function loadPieces(lite) {
  const file = await unpack(lite ? 'pieces-lite' : 'pieces-full'), counts = new Uint32Array(file, 0, 12), corners = counts.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0);
  const pos = new Int16Array(file, 48, corners * 3), nor = new Int16Array(file, 48 + corners * 6, corners * 3), idx = new Uint16Array(file, 48 + corners * 12), out = {};
  let v = 0, f = 0;
  [...'prnbqk'].forEach((type, t) => {
    const n = counts[t * 2], m = counts[t * 2 + 1], p = new Float32Array(n * 3), q = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    for (let i = 0; i < n * 3; i++) { p[i] = (pos[v * 3 + i] / 32767) * 2; q[i] = nor[v * 3 + i] / 32767; }
    // Grain runs up the piece; the wrap keeps it continuous from any angle.
    for (let i = 0; i < n; i++) { uv[i * 2] = p[i * 3] * 0.9 + p[i * 3 + 2] * 0.55 + 0.5; uv[i * 2 + 1] = p[i * 3 + 1] * 0.5; }
    const g = (out[type] = new BufferGeometry());
    g.setAttribute('position', new BufferAttribute(p, 3)); g.setAttribute('normal', new BufferAttribute(q, 3)); g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setIndex(new BufferAttribute(idx.slice(f, f + m), 1)); v += n; f += m;
  });
  return out;
}

// Ready-made reflections of a softly lit room, from tools/bake-light.js. Working them out takes a phone about half a second.
export async function loadLight() {
  const all = new Uint32Array(await unpack('light')), sizes = [64, 32, 16, 8]; let at = 0;
  const cubes = sizes.map((n) => Array.from({ length: 6 }, () => all.subarray(at, (at += n * n))));
  // The file leaves out the two sharpest sizes, which only a mirror would show, so enlarge the next one. Three.js also counts one size past the last.
  const zoom = (from, n, to) => { const out = new Uint32Array(to * to); for (let y = 0; y < to; y++) for (let x = 0; x < to; x++) out[y * to + x] = from[Math.floor((y * n) / to) * n + Math.floor((x * n) / to)]; return out; };
  const image = (data, n) => new DataTexture(data, n, n, RGBFormat, UnsignedInt5999Type), level = (cube, n) => cube.map((d) => image(d, n));
  const t = new CubeTexture(level(cubes[0].map((d) => zoom(d, 64, 256)), 256), undefined, undefined, undefined, LinearFilter, LinearMipmapLinearFilter, RGBFormat, UnsignedInt5999Type);
  t.mipmaps = [level(cubes[0].map((d) => zoom(d, 64, 128)), 128), ...cubes.map((c, i) => level(c, sizes[i])), level(cubes[3].map((d) => zoom(d, 8, 4)), 4)].map((images) => ({ image: images }));
  t.isPMREMTexture = true; t.generateMipmaps = false; t.needsUpdate = true; return t;
}
