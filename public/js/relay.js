// Stands in for a direct connection when two networks block one: the same messages, passed on by the site itself (lib/relay.mjs).
const PLACE = new URL('../api/relay', import.meta.url).href, KEEP = 12;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');

// Looks like a PeerJS connection. Emits: open, data, close
export class Relay {
  slow = true; open = false; closed = false;
  #fns = {}; #out = []; #n = 0; #v = 0; #beat = 0; #got = 0; #stop = new AbortController();
  constructor(code, id, side) { this.where = (s) => `${PLACE}?code=${code}&id=${id}&side=${s}`; this.side = side; this.#put(); this.#listen(); }
  on(what, fn) { (this.#fns[what] ??= []).push(fn); }
  #emit(what, d) { this.#fns[what]?.forEach((fn) => fn(d)); }

  send(d) {
    if (d.t === 'beat') this.#beat = Date.now(); else { this.#out.push([++this.#n, d]); if (this.#out.length > KEEP) this.#out.shift(); }
    this.#put();
  }
  #post(more) { return fetch(this.where(this.side), { method: 'POST', body: JSON.stringify({ v: ++this.#v, beat: this.#beat, msgs: this.#out, ...more }), ...(more ? { keepalive: true } : { signal: this.#stop.signal }) }); }
  // One at a time, and always the latest box, so nothing arrives out of order.
  async #put() {
    this.again = true; if (this.busy) return; this.busy = true;
    while (this.again && !this.closed) { this.again = false; if (!await this.#post().then((r) => r.ok, () => false)) { this.again = true; await sleep(1000); } }
    this.busy = false;
  }
  async #listen() {
    let v = 0, beat = 0;
    while (!this.closed) {
      const r = await fetch(`${this.where(this.side === 'host' ? 'guest' : 'host')}&v=${v}`, { signal: this.#stop.signal, cache: 'no-store' }).catch(() => null), box = r?.ok ? await r.json().catch(() => null) : null;
      if (this.closed) return;
      if (r && [404, 405, 501].includes(r.status)) { this.missing = true; this.close(); return; }
      if (!box) { await sleep(1000); continue; }
      if (!box.v) continue;
      v = box.v; if (!this.open) { this.open = true; this.#emit('open'); }
      for (const [n, d] of box.msgs) if (n > this.#got) { this.#got = n; this.#emit('data', d); }
      if (box.beat !== beat) { beat = box.beat; this.#emit('data', { t: 'beat' }); }
      if (box.over) { this.close(); return; }
    }
  }
  close() {
    if (this.closed) return; const was = this.open; this.closed = true; this.open = false; this.#stop.abort();
    if (was) this.#post({ over: true }).catch(() => {}); this.#emit('close');
  }
}
