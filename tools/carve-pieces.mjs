// The chess set. Turned pieces are lathed from a profile; the knight is carved from a
// distance field, so it has a rounded neck, a mane and a jaw instead of a flat cut-out.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const SEG = 56;
export const HEIGHT = { p: 0.86, r: 0.98, n: 1.18, b: 1.3, q: 1.55, k: 1.74 };

// Smooth profile through [radius, height] points; a point marked 1 stays a hard edge.
function lathe(points) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length > 2) {
      const c = new THREE.CatmullRomCurve3(run.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
      c.getPoints(run.length * 5).forEach((p) => out.push(new THREE.Vector2(Math.max(0, p.x), p.y)));
    } else run.forEach(([x, y]) => out.push(new THREE.Vector2(x, y)));
  };
  for (const p of points) { run.push(p); if (p[2]) { flush(); run = [p]; } }
  if (run.length > 1) flush();
  const pts = out.filter((p, i) => !i || p.distanceTo(out[i - 1]) > 1e-4);
  return creased(new THREE.LatheGeometry(pts, SEG));
}

// Lathe normals smear across hard edges, so rebuild them where the angle is sharp.
function creased(geo, angle = 0.7) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position, n = pos.count, key = (i) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  const faces = new Map(), fn = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    const v = b.clone().sub(a).cross(c.clone().sub(a)); fn.push(v);
    for (let k = 0; k < 3; k++) { const id = key(i + k); (faces.get(id) ?? faces.set(id, []).get(id)).push(i / 3); }
  }
  const normals = new Float32Array(n * 3), cos = Math.cos(angle), unit = fn.map((v) => v.clone().normalize());
  for (let i = 0; i < n; i++) {
    const f = Math.floor(i / 3), sum = new THREE.Vector3();
    for (const o of faces.get(key(i))) if (unit[o].dot(unit[f]) > cos) sum.add(fn[o]);
    if (sum.lengthSq() < 1e-16) sum.copy(unit[f]);
    sum.normalize().toArray(normals, i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return g;
}

const base = (r, top) => [
  [0, 0, 1], [r, 0, 1], [r, 0.05, 1], [r * 0.985, 0.1], [r * 0.9, 0.14, 1], [r * 0.86, 0.15, 1],
  [r * 0.82, 0.19], [r * 0.72, 0.225, 1], ...top,
];
const ball = (r, y, sx = 1, sy = 1) => new THREE.SphereGeometry(r, 28, 20).scale(sx, sy, sx).translate(0, y, 0);

function finish(parts) {
  const clean = parts.map((g) => {
    const f = g.index ? g.toNonIndexed() : g;
    const pos = f.attributes.position, uv = new Float32Array(pos.count * 2);
    // Grain runs up the piece; the wrap keeps it continuous from any angle.
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) * 0.9 + pos.getZ(i) * 0.55 + 0.5; uv[i * 2 + 1] = pos.getY(i) * 0.5;
    }
    f.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    for (const name of Object.keys(f.attributes)) if (!['position', 'normal', 'uv'].includes(name)) f.deleteAttribute(name);
    return f;
  });
  return mergeVertices(mergeGeometries(clean), 1e-5);
}

function pawn() {
  return finish([
    lathe(base(0.29, [[0.17, 0.27], [0.115, 0.38], [0.09, 0.5], [0.1, 0.545, 1], [0.175, 0.56], [0.185, 0.58], [0.165, 0.602, 1], [0.1, 0.615, 1], [0.08, 0.64, 1], [0, 0.64]])),
    ball(0.16, 0.72),
  ]);
}

function rook() {
  const body = lathe(base(0.335, [[0.22, 0.28], [0.175, 0.42], [0.165, 0.6], [0.175, 0.655, 1], [0.235, 0.675], [0.24, 0.7], [0.225, 0.72, 1],
    [0.235, 0.74, 1], [0.255, 0.86, 1], [0.165, 0.86, 1], [0.165, 0.8, 1], [0, 0.8]]));
  const merlons = [];
  const n = 6, gap = 0.3;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2 + gap / 2, a1 = ((i + 1) / n) * Math.PI * 2 - gap / 2;
    const s = new THREE.Shape();
    s.absarc(0, 0, 0.247, a0, a1, false); s.absarc(0, 0, 0.173, a1, a0, true); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 8 });
    merlons.push(g.rotateX(-Math.PI / 2).translate(0, 0.86, 0));
  }
  return finish([body, ...merlons]);
}

function bishop() {
  const body = lathe(base(0.32, [[0.19, 0.28], [0.13, 0.42], [0.095, 0.62], [0.09, 0.75], [0.1, 0.785, 1], [0.185, 0.8], [0.195, 0.82], [0.175, 0.842, 1],
    [0.12, 0.855, 1], [0.115, 0.875], [0.125, 0.89, 1], [0.095, 0.905, 1], [0, 0.905]]));
  // The mitre, with its slanted cut taken out of a distance field.
  const head = carve({ x: [-0.22, 0.22], y: [0.86, 1.27], z: [-0.22, 0.22] }, 0.0095, (x, y, z) => {
    const h = (y - 0.88) / 0.36, r = Math.hypot(x, z);
    const prof = h < 0 ? 0.1 : 0.168 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(Math.min(1, h * 0.93 + 0.07), 0.62))), 0.72);
    let d = (r - prof) * 0.75;
    d = Math.max(d, 0.875 - y, y - 1.245);
    const u = (x - 0.055) * 0.72 + (y - 1.1) * -0.69, along = (x - 0.055) * 0.69 + (y - 1.1) * 0.72;
    const cut = Math.max(Math.abs(u) - 0.017, -along - 0.055);
    return smax(d, -cut, 0.012);
  });
  return finish([body, head, ball(0.045, 1.262)]);
}

function queen() {
  const body = lathe(base(0.35, [[0.215, 0.29], [0.145, 0.46], [0.105, 0.72], [0.1, 0.92], [0.11, 0.965, 1], [0.2, 0.98], [0.212, 1.002], [0.19, 1.026, 1],
    [0.13, 1.04, 1], [0.125, 1.062], [0.14, 1.08, 1], [0.12, 1.1, 1], [0.135, 1.2], [0.185, 1.33], [0.228, 1.392, 1], [0.2, 1.4, 1], [0.15, 1.375, 1], [0.1, 1.42], [0, 1.44]]));
  const beads = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2;
    return new THREE.SphereGeometry(0.036, 14, 10).translate(Math.cos(a) * 0.204, 1.405, Math.sin(a) * 0.204);
  });
  return finish([body, ...beads, ball(0.062, 1.485)]);
}

function king() {
  const body = lathe(base(0.36, [[0.225, 0.29], [0.155, 0.46], [0.115, 0.74], [0.11, 0.98], [0.12, 1.02, 1], [0.21, 1.036], [0.223, 1.06], [0.2, 1.084, 1],
    [0.14, 1.098, 1], [0.135, 1.12], [0.15, 1.14, 1], [0.13, 1.16, 1], [0.145, 1.26], [0.2, 1.4, 1], [0.212, 1.425, 1], [0.19, 1.45, 1], [0.12, 1.5], [0.05, 1.525, 1], [0, 1.53]]));
  const s = new THREE.Shape(), w = 0.026, W = 0.05, a = 0.095, t = 0.21, m = 0.115;
  // A cross with flared arms.
  s.moveTo(-W, 0); s.quadraticCurveTo(-w, 0.05, -w, m - w); s.quadraticCurveTo(-0.05, m - w, -a, m - W); s.lineTo(-a, m + W);
  s.quadraticCurveTo(-0.05, m + w, -w, m + w); s.quadraticCurveTo(-w, t - 0.04, -W, t); s.lineTo(W, t);
  s.quadraticCurveTo(w, t - 0.04, w, m + w); s.quadraticCurveTo(0.05, m + w, a, m + W); s.lineTo(a, m - W);
  s.quadraticCurveTo(0.05, m - w, w, m - w); s.quadraticCurveTo(w, 0.05, W, 0); s.closePath();
  const cross = new THREE.ExtrudeGeometry(s, { depth: 0.036, bevelEnabled: true, bevelSize: 0.009, bevelThickness: 0.01, bevelSegments: 3, curveSegments: 8 }).translate(0, 1.52, -0.018);
  return finish([body, cross]);
}

const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
const smin = (a, b, k) => -smax(-a, -b, k);
const mix = (a, b, t) => a + (b - a) * t;
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function polygonDistance(poly) {
  return (px, py) => {
    let d = Infinity, s = 1;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[j], ex = bx - ax, ey = by - ay, wx = px - ax, wy = py - ay;
      const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey))), dx = wx - ex * t, dy = wy - ey * t;
      d = Math.min(d, dx * dx + dy * dy);
      const c1 = py >= ay, c2 = py < by, c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}

function knight() {
  const body = lathe(base(0.335, [[0.25, 0.25], [0.235, 0.275, 1], [0.255, 0.285], [0.262, 0.305], [0.245, 0.325, 1], [0, 0.325]]));
  // Side view, facing +x: chest, throat, jaw, muzzle, brow, ears, then down the mane.
  const curve = new THREE.CatmullRomCurve3([
    [0.215, 0.3], [0.2, 0.4], [0.135, 0.52], [0.085, 0.63], [0.075, 0.7], [0.12, 0.72], [0.185, 0.69], [0.245, 0.64], [0.3, 0.625], [0.34, 0.66], [0.345, 0.715],
    [0.31, 0.79], [0.245, 0.88], [0.185, 0.97], [0.13, 1.045], [0.075, 1.09], [0.0, 1.095], [-0.085, 1.06], [-0.165, 0.98], [-0.22, 0.86], [-0.245, 0.71], [-0.24, 0.55], [-0.225, 0.42], [-0.23, 0.3],
  ].map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal');
  const outline = polygonDistance(curve.getPoints(120).slice(0, -1).map((p) => [p.x, p.y]));
  const segment = (x, y, ax, ay, bx, by) => {
    const ex = bx - ax, ey = by - ay, t = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
    return Math.hypot(x - ax - ex * t, y - ay - ey * t);
  };
  const head = carve({ x: [-0.3, 0.4], y: [0.28, 1.24], z: [-0.24, 0.24] }, 0.0125, (x, y, zz) => {
    const z = Math.abs(zz), d2 = outline(x, y);
    // Broad at the base, narrower at the crest, slim at the muzzle.
    let half = mix(0.2, 0.125, step(0.3, 0.85, y));
    half = mix(half, 0.078, step(0.12, 0.34, x) * step(0.55, 0.66, y));
    half -= 0.05 * step(-0.12, -0.24, x) * step(0.4, 0.6, y);
    const r = 0.105, qx = d2 + r, qz = z - half + Math.min(r, half);
    let d = Math.min(Math.max(qx, qz), 0) + Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) - r;
    // Cheek
    d = smin(d, Math.hypot(x - 0.09, y - 0.8, (z - 0.055) * 1.25) - 0.098, 0.07);
    // Mane: locks swept back along the crest
    const crest = step(0.03, -0.13, x) * step(0.4, 0.5, y) * step(1.08, 1.0, y);
    d += crest * 0.011 * Math.sin((y * 0.85 - x * 0.55) * 62);
    const parting = Math.abs(segment(x, y, -0.02, 1.02, -0.115, 0.5) - 0.004);
    d = smax(d, -(Math.max(parting - 0.008, 0.075 - z)), 0.014);
    // Mouth, nostril, eye socket and eye
    d = smax(d, -(segment(x, y, 0.345, 0.682, 0.225, 0.72) - 0.0085), 0.012);
    d = smax(d, -(Math.hypot(x - 0.305, y - 0.742, z - 0.075) - 0.02), 0.012);
    d = smax(d, -(Math.hypot((x - 0.165) * 0.8, y - 0.905, z - 0.128) - 0.042), 0.025);
    d = Math.min(d, Math.hypot(x - 0.163, y - 0.902, z - 0.09) - 0.027);
    // Ears
    const ey = y - 1.03, lean = 0.055 + ey * -0.1, er = 0.05 * (1 - step(0.02, 0.16, ey) * 0.96);
    const ear = Math.max((Math.hypot((x - lean) * 0.85, z - 0.062 - ey * 0.12) - er) * 0.8, ey - 0.15, -ey - 0.04);
    d = smin(d, ear, 0.03);
    return Math.max(d, 0.3 - y);
  });
  return finish([body, head]);
}

// Turns a distance field into a smooth mesh (surface nets).
function carve(box, cell, field) {
  const nx = Math.ceil((box.x[1] - box.x[0]) / cell) + 1, ny = Math.ceil((box.y[1] - box.y[0]) / cell) + 1, nz = Math.ceil((box.z[1] - box.z[0]) / cell) + 1;
  const P = (i, j, k) => [box.x[0] + i * cell, box.y[0] + j * cell, box.z[0] + k * cell], at = (i, j, k) => i + nx * (j + ny * k);
  const v = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[at(i, j, k)] = field(...P(i, j, k));
  const id = new Int32Array(v.length).fill(-1), pos = [], corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = corners.map(([a, b, d]) => v[at(i + a, j + b, k + d)]);
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      if ((c[a] < 0) === (c[b] < 0)) continue;
      const t = c[a] / (c[a] - c[b]), A = corners[a], B = corners[b];
      sx += mix(A[0], B[0], t); sy += mix(A[1], B[1], t); sz += mix(A[2], B[2], t); n++;
    }
    if (n) { id[at(i, j, k)] = pos.length / 3; pos.push(...P(i + sx / n, j + sy / n, k + sz / n)); }
  }
  const idx = [];
  const quad = (a, b, c, d, flip) => { if (Math.min(a, b, c, d) < 0) return; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = v[at(i, j, k)] < 0;
    if (s !== v[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== v[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
    if (s !== v[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  // Normals from the field itself, which keeps the carving crisp.
  const nor = new Float32Array(pos.length), e = cell * 0.6;
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
    const g = new THREE.Vector3(field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)).normalize();
    nor[i] = g.x; nor[i + 1] = g.y; nor[i + 2] = g.z;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export function makePieces() {
  return { p: pawn(), r: rook(), n: knight(), b: bishop(), q: queen(), k: king() };
}
