import { test } from 'node:test'; import assert from 'node:assert/strict'; import { relay } from '../lib/relay.mjs';
const id = 'ab'.repeat(16), at = (side, more = '') => `http://x/api/relay?code=ABC234&id=${id}&side=${side}${more}`;
const shared = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } }; };
const post = (side, box, s) => relay(new Request(at(side), { method: 'POST', body: JSON.stringify(box) }), s);

test('the relay hands over a box, then waits for the next version', async () => {
  const s = shared(); assert.equal((await post('host', { v: 1, msgs: [[1, { t: 'hello' }]] }, s)).status, 204);
  assert.deepEqual((await (await relay(new Request(at('guest', '&v=0')), s, 50)).json()), { v: 0 }, 'the sides are kept apart');
  assert.deepEqual((await (await relay(new Request(at('host', '&v=0')), s)).json()).msgs, [[1, { t: 'hello' }]]);
  const from = Date.now(), next = relay(new Request(at('host', '&v=1')), s); setTimeout(() => post('host', { v: 2, msgs: [[2, { t: 'move' }]] }, s), 80);
  assert.equal((await (await next).json()).v, 2); assert.ok(Date.now() - from < 400, 'arrives at once');
});
test('the relay finds a newer box left by another copy of the server, and keeps the newest', async () => {
  const s = shared(); await post('guest', { v: 5, msgs: [] }, s); await s.set(`pinch-relay-ABC234-${id}-guest`, { v: 6, beat: 0, over: false, msgs: [[1, 'x']] });
  assert.equal((await (await relay(new Request(at('guest', '&v=5')), s)).json()).v, 6);
});
test('the relay turns away anything that is not a game', async () => {
  const s = shared(); assert.equal((await relay(new Request('http://x/api/relay?code=../../a&id=1&side=host'), s)).status, 400);
  assert.equal((await post('host', { v: 0, msgs: [] }, s)).status, 400); assert.equal((await post('host', { v: 1, msgs: ['x'.repeat(70000)] }, s)).status, 413);
  assert.equal((await relay(new Request(at('host'), { method: 'DELETE' }), s)).status, 405);
});
