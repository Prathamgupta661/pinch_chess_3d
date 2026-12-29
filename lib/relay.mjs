// Passes messages between two players who cannot reach each other directly, as on some mobile networks.
// Each side owns one box holding its latest messages; the other side waits for a newer version of it.
// store: get(key) and set(key, box, { ttl }), shared by every copy of the server. Boxes vanish after an hour.
const HOUR = 3600, HOLD = 24000, MOST = 64 * 1024;
const near = new Map(), waiting = new Map(); // what passed through this very copy arrives at once
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function relay(request, store, hold = HOLD) {
  const q = new URL(request.url, 'http://x').searchParams, code = q.get('code') ?? '', id = q.get('id') ?? '', side = q.get('side') ?? '';
  if (!/^[A-Z0-9]{6}$/.test(code) || !/^[a-f0-9]{32}$/.test(id) || !/^(host|guest)$/.test(side)) return say({ error: 'Not a game' }, 400);
  const key = `pinch-relay-${code}-${id}-${side}`;

  if (request.method === 'POST') {
    const text = await request.text(); if (text.length > MOST) return say({ error: 'Too long' }, 413);
    let box; try { box = JSON.parse(text); } catch { return say({ error: 'Not JSON' }, 400); }
    if (!Number.isInteger(box?.v) || box.v < 1 || !Array.isArray(box.msgs)) return say({ error: 'Not a box' }, 400);
    box = { v: box.v, beat: Number(box.beat) || 0, over: Boolean(box.over), msgs: box.msgs };
    if (box.v > (near.get(key)?.v ?? 0)) { near.delete(key); near.set(key, box); if (near.size > 400) near.delete(near.keys().next().value); }
    waiting.get(key)?.forEach((wake) => wake());
    await store.set(key, box, { ttl: HOUR }); return say(null, 204);
  }
  if (request.method !== 'GET') return say({ error: 'Not possible' }, 405);

  const seen = Number(q.get('v')) || 0, from = Date.now();
  while (Date.now() - from < hold && !request.signal?.aborted) {
    const box = [near.get(key), await store.get(key)].reduce((a, b) => ((b?.v ?? 0) > (a?.v ?? 0) ? b : a), null);
    if (box && box.v > seen) return say(box);
    const all = waiting.get(key) ?? new Set(); waiting.set(key, all); let wake;
    await Promise.race([new Promise((r) => all.add(wake = r)), sleep(Date.now() - from < 6000 ? 500 : 1000)]);
    all.delete(wake); if (!all.size) waiting.delete(key);
  }
  return say({ v: 0 });
}
