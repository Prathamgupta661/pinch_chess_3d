// Carves the chess pieces and writes them as two compact files: a detailed set, and a light one for phones.
// Also bundles Three.js. Run "npm install" and "npm run build" in this folder after changing the shapes.
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { MeshoptSimplifier as simplifier } from 'meshoptimizer/simplifier';
import { makePieces } from './carve-pieces.mjs';

const OUT = new URL('../public/', import.meta.url), RANGE = 2; // positions run from -2 to 2
const SETS = { full: { error: 0.0012, normals: 0.09 }, lite: { error: 0.0028, normals: 0.07 } };
await simplifier.ready;
const pieces = makePieces();

for (const [name, { error, normals }] of Object.entries(SETS)) {
  const head = [], pos = [], nor = [], idx = [], report = [];
  for (const type of 'prnbqk') {
    const g = pieces[type], P = g.attributes.position.array, N = g.attributes.normal.array, all = new Uint32Array(g.index.array);
    const [kept] = simplifier.simplifyWithAttributes(all, P, 3, N, 3, [normals, normals, normals], null, 0, error, ['Prune']);
    const at = new Map(), order = []; const small = Array.from(kept, (i) => { if (!at.has(i)) { at.set(i, order.length); order.push(i); } return at.get(i); });
    if (order.length > 65535) throw new Error(`${type} has too many corners`);
    for (const i of order) for (let k = 0; k < 3; k++) { pos.push(Math.round((P[i * 3 + k] / RANGE) * 32767)); nor.push(Math.round(Math.max(-1, Math.min(1, N[i * 3 + k])) * 32767)); }
    idx.push(...small); head.push(order.length, small.length); report.push(`${type} ${all.length / 3}>${small.length / 3}`);
  }
  const bytes = Buffer.concat([new Uint32Array(head), new Int16Array(pos), new Int16Array(nor), new Uint16Array(idx)].map((a) => Buffer.from(a.buffer)));
  const packed = gzipSync(bytes, { level: 9 }); writeFileSync(new URL(`data/pieces-${name}.bin`, OUT), packed);
  console.log(name, `${Math.round(packed.length / 1024)} KB`, report.join('  '));
}

const made = await build({ entryPoints: [new URL('three-entry.mjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')], bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'inline', write: false });
writeFileSync(new URL('vendor/three/three.min.js', OUT), made.outputFiles[0].contents);
console.log('three.min.js', `${Math.round(made.outputFiles[0].contents.length / 1024)} KB`);
