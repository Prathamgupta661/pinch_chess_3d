// A jointed 3D hand seen by a webcam, for testing hand control with many kinds of people.
// Sizes are in centimetres. x is right in the camera's picture, y is up, z points at the camera.
const rad = (d) => (d * Math.PI) / 180, mix = (a, b, k) => a + (b - a) * k;
const FINGERS = [
  { at: [2.6, 8.6, 0], bones: [4.2, 2.5, 2.2], side: 7 }, { at: [0.5, 9, 0.2], bones: [4.7, 3, 2.3], side: 1 },
  { at: [-1.5, 8.5, 0.1], bones: [4.4, 2.8, 2.3], side: -5 }, { at: [-3.3, 7.6, -0.3], bones: [3.4, 2, 2], side: -14 },
];
function finger({ at, bones, side }, bends) {
  const out = [at]; let a = 0, p = at;
  bones.forEach((len, i) => { a += rad(bends[i]); const up = Math.cos(a) * len; p = [p[0] + Math.sin(rad(side)) * up, p[1] + Math.cos(rad(side)) * up, p[2] + Math.sin(a) * len]; out.push(p); });
  return out;
}
export const seeded = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const bell = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

// One person: how far they sit, how they hold their hand, how good the camera is.
export function person(seed) {
  const r = seeded(seed * 7919 + 3), pick = (a, b) => mix(a, b, r());
  return { seed, r, distance: pick(38, 72), pitch: pick(-5, 42), yaw: pick(-30, 30), roll: pick(-20, 20), curl: r() < 0.5 ? pick(0.6, 1) : pick(0, 0.45), touch: pick(0.9, 2.2), openGap: pick(0.55, 1), noise: pick(0.0015, 0.0045), tremor: pick(0.05, 0.22), fps: r() < 0.3 ? 15 : 30, nudge: pick(0.2, 1.1), curlWith: r() < 0.4 ? pick(0.3, 0.9) : 0 };
}

// close: 0 open to 1 pinched. shape: 'pinch' (also open), 'fist', 'two'. x, y: where the middle of the palm is, from the picture's centre.
export function landmarks(who, { x, y, close = 0, shape = 'pinch' }) {
  const c = Math.min(1, who.curl + who.curlWith * close), rest = shape === 'fist' ? [70, 95, 55] : [mix(12, 72, c), mix(18, 95, c), mix(10, 50, c)];
  const index = shape === 'fist' ? [66, 88, 45] : shape === 'two' ? [6, 8, 4] : [mix(12, 34, close), mix(18, 46, close), mix(8, 14, close)];
  const f = FINGERS.map((g, i) => finger(shape === 'two' && i < 2 ? { ...g, side: [15, -12][i] } : g, i === 0 ? index : i === 1 && shape === 'two' ? [4, 8, 4] : shape === 'two' ? [78, 100, 60] : rest.map((v, j) => v + i * 2 * (j ? 1 : 0))));
  const tip = f[0][3], mcp = [4.6, 5.0, 1.8], wide = [mix(5.4, 7.6, who.openGap), mix(9.6, 8.6, who.openGap), 2.6];
  const touch = [tip[0] + who.touch * 0.55, tip[1] - who.touch * 0.75, tip[2] - who.touch * 0.35];
  const end = shape === 'fist' ? [0.9, 7.6, 5.0] : shape === 'two' ? [0.2, 6.6, 4.4] : wide.map((v, i) => mix(v, touch[i], close));
  const dir = end.map((v, i) => v - mcp[i]), len = Math.hypot(...dir) || 1, bow = Math.sqrt(Math.max(0, 3.1 ** 2 - (len / 2) ** 2));
  const ip = mcp.map((v, i) => v + dir[i] * 0.53 + [bow * 0.7, bow * 0.1, bow * 0.3][i]);
  const pts = [[0, 0, 0], [2.4, 1.8, 0.8], mcp, ip, end, ...f.flat()];
  const [p, w, q] = [rad(who.pitch), rad(who.yaw), rad(who.roll)], F = 1.12, bad = pts.length;
  const seen = pts.map(([a, b, d]) => {
    b -= 6; const b1 = b * Math.cos(p) - d * Math.sin(p), d1 = b * Math.sin(p) + d * Math.cos(p); // lean towards the camera
    const a2 = a * Math.cos(w) + d1 * Math.sin(w), d2 = -a * Math.sin(w) + d1 * Math.cos(w);
    const a3 = a2 * Math.cos(q) - b1 * Math.sin(q), b3 = a2 * Math.sin(q) + b1 * Math.cos(q), z = who.distance - d2;
    return { x: 0.5 + ((a3 + x) / z) * F / (4 / 3), y: 0.5 - ((b3 + y) / z) * F };
  });
  const out = seen.filter((s) => s.x < 0 || s.x > 1 || s.y < 0 || s.y > 1).length;
  if (out > bad * 0.45) return null; // too much of the hand is outside the picture to be found
  const n = who.noise * (1 + out * 0.35);
  return seen.map((s) => ({ x: s.x + bell(who.r) * n * 0.75, y: s.y + bell(who.r) * n }));
}
