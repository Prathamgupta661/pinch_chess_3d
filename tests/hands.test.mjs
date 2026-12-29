import test from 'node:test';
import assert from 'node:assert/strict';
import { GestureReader } from '../public/js/hands.js';
import { landmarks, person, bell } from './hand-model.mjs';

const PEOPLE = Array.from({ length: 40 }, (_, i) => i + 1);
// One person in front of the camera, in a window 1000 by 1000 where the whole window is within reach.
function sit(seed, { over = false, tweak = {} } = {}) {
  const who = { ...person(seed), ...tweak }, log = [], last = {};
  const on = Object.fromEntries(['down', 'up', 'drag', 'cancel', 'turn', 'back', 'lost', 'move'].map((k) => [k, (...a) => { last[k] = a; if (!['move', 'drag', 'turn'].includes(k)) log.push(k); }]));
  on.grabs = () => over;
  const r = new GestureReader(on, () => ({ left: 0, top: 0, width: 1000, height: 1000, W: 1000, H: 1000 })); let t = 0, close = 0, x = 0, y = -3;
  const feed = (o) => { r.feed(o && landmarks(who, { x, y, close, ...o }), 4 / 3, t); t += 1000 / who.fps; };
  return { who, log, last, r, where: () => [x, y],
    show(ms, o = {}) { for (const end = t + ms; t < end;) feed(o); },
    fingers(to, ms = 150, push = 0) { const from = close, n = Math.max(2, Math.round((ms / 1000) * who.fps)); for (let i = 1; i <= n; i++) { close = from + (to - from) * (i / n); y -= push / n; feed({}); } },
    glide(dx, dy, ms) { const n = Math.round((ms / 1000) * who.fps); for (let i = 0; i < n; i++) { x += dx / n; y += dy / n; feed({}); } },
    gone(ms) { for (const end = t + ms; t < end;) feed(null); } };
}
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test('every kind of hand can pick up, carry and put down, each once', () => {
  for (const s of PEOPLE) { const h = sit(s, { over: true }); h.show(500); h.fingers(1); h.show(150); h.glide(3, 4, 600); h.show(200); h.fingers(0); h.show(250); assert.deepEqual(h.log, ['down', 'up'], `person ${s}`); }
});
test('pinching does not move the pointer off its target, and letting go drops where the hand was', () => {
  for (const s of PEOPLE) {
    const h = sit(s, { over: true, tweak: { noise: 0.0015 } }); h.show(700); const aim = { ...h.last.move[0] }; h.fingers(1, 170, 0.8); h.show(200); assert.ok(apart(h.last.down[0], aim) < 45, `person ${s} picked ${apart(h.last.down[0], aim).toFixed(0)} away`);
    h.glide(-4, 3, 700); h.show(500); const there = { ...h.last.drag[0] }; h.fingers(0, 170, -0.8); h.show(250); assert.ok(apart(h.last.up[0], there) < 45, `person ${s} dropped ${apart(h.last.up[0], there).toFixed(0)} away`);
  }
});
test('pinching with the other fingers curled never turns the board', () => {
  for (const s of PEOPLE) for (const over of [true, false]) { const h = sit(s, { over, tweak: { curl: 0.9, curlWith: 0 } }); h.show(500); for (let i = 0; i < 3; i++) { h.fingers(1); h.show(300); h.fingers(0); h.show(300); } assert.equal(h.last.turn, undefined, `person ${s}`); }
});
test('closing the whole hand over a piece picks it up; beside the board it turns the board', () => {
  for (const s of PEOPLE) {
    const a = sit(s, { over: true }); a.show(400); a.show(400, { shape: 'fist' }); assert.deepEqual(a.log, ['down'], `person ${s}`);
    const b = sit(s, { tweak: { curl: 0, curlWith: 0 } }); b.show(400); b.show(500, { shape: 'fist' }); b.show(300, { shape: 'fist', x: 3 }); assert.ok(b.last.turn, `person ${s}`); assert.ok(!b.log.includes('down'), `person ${s}`);
  }
});
test('an open hand that rests or wanders does nothing', () => {
  for (const s of PEOPLE) { const h = sit(s, { over: true }); h.show(1500); h.glide(5, 5, 500); h.glide(-9, -3, 400); h.show(1500); assert.deepEqual(h.log, [], `person ${s}`); }
});
test('a V sign, held, takes back exactly once', () => { for (const s of PEOPLE) { const h = sit(s); h.show(300); h.show(900, { shape: 'two' }); assert.deepEqual(h.log, []); h.show(3500, { shape: 'two' }); assert.deepEqual(h.log, ['back'], `person ${s}`); } });
test('missed pictures do not drop the piece, but a hand that leaves puts it back', () => {
  const h = sit(1, { over: true }); h.show(300); h.fingers(1); h.show(200); h.gone(900); h.show(200); assert.deepEqual(h.log, ['down']); h.gone(1800); assert.deepEqual(h.log, ['down', 'cancel', 'lost']);
});
test('smeared pictures during a fast carry do not drop the piece', () => {
  for (const s of PEOPLE) { const h = sit(s, { over: true, tweak: { fps: 30 } }); h.show(400); h.fingers(1); h.show(150); h.glide(6, 0, 170); const c = h.who.touch; h.who.touch = 7; h.glide(3, 0, 100); h.who.touch = c; h.glide(4, 0, 130); h.show(200); assert.deepEqual(h.log, ['down'], `person ${s}`); }
});
test('every edge of the window can be reached while the palm stays inside the picture', () => {
  for (const s of PEOPLE) {
    const h = sit(s), high = h.who.distance / 1.12, wide = (high * 4) / 3; h.show(300);
    for (const [dx, dy, there] of [[-1, 0, (p) => p.x > 960 || p.x < 40], [0, -1, (p) => p.y > 960], [1, 0, (p) => p.x > 960 || p.x < 40], [0, 1, (p) => p.y < 40]]) {
      const from = h.last.move[0]; let ok = false; for (let i = 0; i < 90 && !ok; i++) { h.glide(dx * 0.6, dy * 0.6, 70); const p = h.last.move[0]; ok = there(p) && (!dx || Math.abs(p.x - from.x) > 300); const [x, y] = h.where(); assert.ok(Math.abs(x) < wide * 0.42 && Math.abs(y) < high * 0.42, `person ${s} left the picture going ${dx},${dy}`); }
      assert.ok(ok, `person ${s} could not reach ${dx},${dy}`);
    }
  }
});
