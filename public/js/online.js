// Two browsers, connected directly to each other. PeerJS's free public service only introduces them.
// Where a network blocks that, as some mobile ones do, the site passes the messages on instead (relay.js).
import { Relay, newId } from './relay.js';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PREFIX = 'pinch-chess-v1-';
const BEAT = 3000, SILENT = 10000, SLOW_BEAT = 10000, SLOW_SILENT = 35000, DIRECT = 4000; // ms
const SERVERS = { config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const cleanCode = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
export function newCode() { return Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => ALPHABET[n % ALPHABET.length]).join(''); }

let library;
const loadPeer = () => (library ??= new Promise((resolve, reject) => {
  const s = document.createElement('script'); s.src = new URL('../vendor/peerjs/peerjs.min.js', import.meta.url).href;
  s.onload = () => resolve(globalThis.peerjs?.Peer ?? globalThis.Peer); s.onerror = () => { library = null; reject(new Error('Online play could not load.')); };
  document.head.append(s);
}));

// Emits: open, lost, message(data), error(text)
export class Online {
  constructor(on, token) { this.on = on; this.token = token; this.closed = false; this.conn = null; }

  async host(code = newCode(), resuming = false) {
    this.role = 'host'; this.code = code;
    const Peer = await loadPeer();
    for (let tries = 0; ; tries++) {
      try { await this.#open(new Peer(PREFIX + code, SERVERS)); break; } catch (e) {
        if (this.closed) return code;
        // After a reload the old name can linger for a moment.
        if (e.type !== 'unavailable-id' || tries >= (resuming ? 10 : 0)) throw text(e);
        await new Promise((r) => setTimeout(r, 2500));
      }
    }
    this.peer.on('connection', (c) => {
      if (this.live && c.metadata?.token !== this.guest) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 400); }); return; }
      this.guest = c.metadata?.token; this.#use(c); const id = c.metadata?.relay;
      if (id) setTimeout(() => { if (this.conn === c && !c.open && !this.closed) { this.#use(new Relay(code, id, 'host')); c.close(); } }, DIRECT + 1000);
    });
    return code;
  }

  // While the other side is not there, it keeps trying for two minutes and calls waiting(error): phones pause a game that is not on screen.
  async join(code, waiting) {
    this.role = 'guest'; this.code = code;
    const Peer = await loadPeer();
    await this.#open(new Peer(SERVERS)).catch((e) => { throw text(e); });
    for (const until = Date.now() + 120000; !this.closed;) {
      try { await this.#dial(); return; } catch (e) { if (this.closed) return; if (!waiting || Date.now() > until) throw e; waiting(e); await sleep(3000); }
    }
  }

  #open(peer) {
    this.peer?.destroy(); this.peer = peer;
    return new Promise((resolve, reject) => {
      peer.on('open', resolve); peer.on('error', (e) => { reject(e); this.dialError?.(e); });
      peer.on('disconnected', () => { if (!this.closed && !peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch { /* destroyed meanwhile */ } }, 2000); });
    });
  }

  #dial() {
    return new Promise((resolve, reject) => {
      const id = newId(), direct = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json', metadata: { token: this.token, relay: id } }); let c = direct;
      const end = (e) => { clearTimeout(change); clearTimeout(late); this.dialError = null; if (e) { c.close(); reject(e); } else resolve(); };
      const change = setTimeout(() => { if (this.closed) return; this.dialError = null; c = new Relay(this.code, id, 'guest'); c.on('open', () => end()); this.#use(c); direct.close(); }, DIRECT);
      const late = setTimeout(() => end(new Error('No answer. Check the code, and that your friend still has the game open.')), 20000);
      this.dialError = (e) => end(text(e)); direct.on('open', () => { if (c === direct) end(); });
      this.#use(direct);
    });
  }

  #use(c) {
    const old = this.conn; this.conn = c; if (old?.slow) old.close();
    c.on('open', () => { if (this.conn !== c) return; this.live = true; this.heard = Date.now(); this.#beat(); this.on.open?.(); });
    c.on('data', (d) => {
      if (this.conn !== c || !d || typeof d !== 'object') return;
      this.heard = Date.now(); if (d.t !== 'beat') this.on.message?.(d);
    });
    c.on('close', () => { if (this.conn === c) this.#dropped(); });
  }

  #beat() {
    clearInterval(this.timer);
    this.timer = setInterval(() => { if (Date.now() - this.heard > (this.conn.slow ? SLOW_SILENT : SILENT)) this.#dropped(); else this.send({ t: 'beat' }); }, this.conn.slow ? SLOW_BEAT : BEAT);
  }

  async #dropped() {
    if (!this.live || this.closed) return;
    this.live = false; clearInterval(this.timer); try { this.conn?.close(); } catch { /* already gone */ }
    this.on.lost?.();
    while (this.role === 'guest' && !this.live && !this.closed) {
      await new Promise((r) => setTimeout(r, 2500));
      if (!this.closed && !this.live) await this.#dial().catch(() => {});
    }
  }

  send(d) { if (this.conn?.open) this.conn.send(d); }
  close() { this.closed = true; this.live = false; clearInterval(this.timer); if (this.conn?.slow) this.conn.close(); this.peer?.destroy(); }
}

function text(e) {
  if (e.type === 'peer-unavailable') return new Error('No game has that code right now. Check it with your friend.');
  if (e.type === 'unavailable-id') return new Error('That code is in use. Try again.');
  if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) return new Error('The connection service could not be reached. Check your internet and try again.');
  return e instanceof Error ? e : new Error('The connection failed.');
}
