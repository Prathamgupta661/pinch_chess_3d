// Turns a camera view of one hand into a pointer. Video never leaves the device.
//   pinch (thumb and index)  pick up, carry, let go to drop
//   closing the whole hand    the same as a pinch when over a piece; beside the board, a moving fist turns it
//   two fingers in a V, held take back a move
import { openEye } from './hand-eye.js';

const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const SWEEP = 2.5, BACK_MS = 1300, LOST_MS = 700, LOST_CARRYING_MS = 1500;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// Steady when the hand is still, quick when it moves (the "one euro" filter).
class Smooth {
  constructor(min = 1.3, beta = 5) { this.min = min; this.beta = beta; this.reset(); }
  reset() { this.x = null; this.dx = 0; }
  next(x, dt) {
    if (this.x === null) { this.x = x; return x; }
    const a = (cut) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1); };
    this.dx += a(1) * ((x - this.x) / dt - this.dx);
    this.x += a(this.min + this.beta * Math.abs(this.dx)) * (x - this.x);
    return this.x;
  }
}

// Pure gesture logic: landmarks in, pointer events out. No camera needed, so it can be tested.
// area() says which part of the window a comfortable sweep of the hand should cover, in pixels,
// and how big the window is: { left, top, width, height, W, H }. Points given to the handlers are in the same pixels.
export class GestureReader {
  constructor(on, area = () => ({ left: 0, top: 0, width: 1, height: 1, W: 1, H: 1 })) { this.on = on; this.area = area; this.sx = new Smooth(); this.sy = new Smooth(); this.reset(); }
  reset() {
    this.sx.reset(); this.sy.reset(); this.trail = []; this.mode = 'none'; this.want = null; this.wantFrom = 0;
    this.t = null; this.seen = null; this.holdFrom = null; this.held = false; this.grip = null; this.size = null; this.box = null; this.wide = 0.9; this.splayed = null; this.note = null; this.view = null;
  }

  // lm: 21 points, x and y from 0 to 1. aspect: picture width / height. t in ms.
  feed(lm, aspect, t) {
    const dt = this.t === null ? 1 / 30 : clamp((t - this.t) / 1000, 0.004, 0.2); this.t = t;
    if (!lm) {
      if (this.seen !== null && t - this.seen > (this.mode === 'pinch' ? LOST_CARRYING_MS : LOST_MS)) {
        if (this.mode === 'pinch') this.on.cancel?.();
        this.reset(); this.on.lost?.();
      }
      return;
    }
    this.seen = t;
    const d = (a, b) => Math.hypot((lm[a].x - lm[b].x) * aspect, lm[a].y - lm[b].y);
    const size = Math.max(d(0, 9), d(5, 17) * 1.25, 1e-4), pinch = d(4, 8) / size;
    // How far each fingertip is from the wrist, compared with its knuckle: about 1.9 straight, under 0.75 in a fist.
    const reach = (tip, knuckle) => d(tip, 0) / Math.max(1e-4, d(knuckle, 0)), index = reach(8, 5), rest = [reach(12, 9), reach(16, 13), reach(20, 17)], splay = (rest[0] + rest[1] + rest[2]) / 3;

    // People open their fingers by different amounts, so a pinch is judged against this person's own open hand.
    this.wide = clamp(pinch > this.wide ? this.wide + (pinch - this.wide) * Math.min(1, dt * 4) : this.wide + (pinch - this.wide) * (pinch > 0.5 ? dt * 0.4 : 0), 0.65, 1.3);
    const shut = clamp(0.36 * this.wide, 0.27, 0.38), open = clamp(0.56 * this.wide, shut + 0.13, 0.62);

    // Many people pinch with their other fingers curled, and that can look just like a fist. So closing the hand over
    // something that can be picked up always picks it up. Elsewhere, a fist counts when a spread hand has just closed.
    if (splay > 1.3) this.splayed = t;
    const balled = index < (this.mode === 'pinch' || this.mode === 'fist' ? 1.05 : 0.95) && splay < (this.mode === 'fist' ? 1.1 : 0.98);
    const grab = this.mode !== 'fist' && (balled || pinch < shut) && (this.mode === 'pinch' || Boolean(this.on.grabs?.(this.trail.at(-1) ?? { x: 0, y: 0 })));
    const fist = !grab && balled && (this.mode === 'fist' || (this.splayed !== null && t - this.splayed < 900));
    const earlier = this.trail.find((q) => t - q.t < 260)?.splay ?? splay, balling = !grab && index < 1.1 && splay < earlier - 0.3;
    const two = index > 1.5 && rest[0] > 1.5 && rest[1] < 1.1 && rest[2] < 1.15 && d(8, 12) / size > 0.5 && pinch > open;

    const want = this.mode === 'pinch' ? (pinch > open && !balled ? 'open' : 'pinch') : grab ? 'pinch' : fist ? 'fist' : pinch < shut && !balling ? 'pinch' : two ? 'two' : 'open';
    if (want !== this.want) { this.want = want; this.wantFrom = t; }
    // A blurred picture during a fast carry can look like an opened hand, so a quick hand has to mean it for longer.
    const speed = Math.hypot(this.sx.dx, this.sy.dx), need = want === 'fist' ? 260 : want === 'two' ? 200 : want === 'pinch' ? 28 : this.mode === 'pinch' ? (speed > 0.9 ? 190 : 60) : 60;
    const next = this.mode === 'none' ? (want === 'pinch' ? 'open' : want) : t - this.wantFrom >= need ? want : this.mode;

    const p = this.#point(lm, size, aspect, dt); Object.assign(p, { t, pinch, splay });
    this.trail.push(p); while (this.trail.length > 2 && t - this.trail[0].t > 480) this.trail.shift();

    const was = this.mode; this.mode = next;
    if (next === 'pinch' && was !== 'pinch') this.on.down?.(this.#before(true));
    else if (next !== 'pinch' && was === 'pinch') this.on.up?.(this.#before(false));
    else if (next === 'pinch') this.on.drag?.(p);

    if (next === 'fist') {
      const g = this.grip ?? p.hand, k = 0.45, now = { x: g.x + (p.hand.x - g.x) * k, y: g.y + (p.hand.y - g.y) * k };
      if (this.grip) this.on.turn?.((now.x - g.x) / 0.5, (now.y - g.y) / 0.5); this.grip = now;
    } else this.grip = null;

    let progress = 0;
    if (next === 'two') {
      this.holdFrom ??= t; progress = clamp((t - this.holdFrom) / BACK_MS);
      if (progress === 1 && !this.held) { this.held = true; this.on.back?.(); }
      if (this.held) progress = 0;
    } else { this.holdFrom = null; this.held = false; }

    const cut = [0, 9, 13, 17].some((i) => lm[i].x < 0 || lm[i].x > 1 || lm[i].y < 0 || lm[i].y > 1);
    this.note = this.size > 0.42 ? 'Move back a little' : this.size < 0.075 ? 'Come a little closer' : cut ? 'Keep your whole hand in the picture' : null;
    this.view = { size, pinch, shut, open, index, splay, cut };
    this.on.move?.({ ...p, mode: next, speed, closeness: clamp((open + 0.25 - pinch) / (open + 0.25 - shut)), progress });
  }

  // The pointer follows the knuckles, which hardly move when the fingers close, not the fingertips.
  #point(lm, size, aspect, dt) {
    const v = this.area(), mean = (k) => (lm[5][k] + lm[9][k] + lm[13][k] + lm[17][k]) / 4, hand = { x: 1 - mean('x'), y: mean('y') };
    const old = this.box; this.size ??= size; if (this.mode !== 'pinch') this.size += (size - this.size) * Math.min(1, dt / 1.2);
    // A sweep of about two and a half hand lengths covers the area, whatever the distance to the camera, and the whole hand stays in the picture.
    const top = Math.min(0.36, this.size * 1.05), bottom = Math.max(0.64, 1 - this.size * 1.05), h = clamp(this.size * SWEEP, 0.28, bottom - top), w = Math.min((h * v.width) / v.height / aspect, 0.86);
    let cx = 0.5, cy = clamp(0.55, top + h / 2, bottom - h / 2);
    if (old) { cx = hand.x - ((hand.x - old.cx) / old.w) * w; cy = hand.y - ((hand.y - old.cy) / old.h) * h; } // resize around the hand, so the pointer stays put
    let x = v.left + ((hand.x - cx) / w + 0.5) * v.width, y = v.top + ((hand.y - cy) / h + 0.5) * v.height;
    // Past the edge of the window the area slides along with the hand, like a mouse lifted and put down again.
    const over = [x - clamp(x, 0, v.W), y - clamp(y, 0, v.H)]; cx += (over[0] / v.width) * w; cy += (over[1] / v.height) * h; x -= over[0]; y -= over[1];
    this.box = { cx, cy, w, h };
    return { x: this.sx.next(x / v.height, dt) * v.height, y: this.sy.next(y / v.height, dt) * v.height, hand };
  }

  // Closing or opening the fingers still nudges the hand, so act on where it was when the fingers started to move.
  #before(closing) {
    const all = this.trail.map((q) => q.pinch), low = Math.min(...all), high = Math.max(...all), edge = low + (high - low) * (closing ? 0.8 : 0.2);
    for (let i = this.trail.length - 1; i > 0; i--) if (closing ? all[i] >= edge : all[i] <= edge) return this.trail[i];
    return this.trail[0];
  }
}

export class HandControl {
  // background: look for the hand in a worker, which keeps a phone smooth. A computer does it on the page, which has less delay.
  // gentle: leave the graphics chip alone, for phones where it has failed.
  constructor({ video, overlay, on, status, area, log, background = false, gentle = false }) {
    this.careful = gentle; this.background = background; this.video = video; this.overlay = overlay; this.status = status; this.reader = new GestureReader(on, area); this.on = on; this.log = log; this.running = false;
  }

  async start() {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser only allows the camera on localhost or an https address.');
    this.running = true; this.status('Asking for the camera');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user' }, audio: false });
      this.video.srcObject = this.stream; await this.video.play();
      this.model ??= await loadModel(this.status, this.background, this.careful);
      if (!this.running) { this.#release(); return; }
      this.status('Show one hand to the camera'); this.reader.reset(); this.lastVideoTime = -1; this.fps = 30; this.lastAt = null;
      const c = this.stream.getVideoTracks()[0]?.getSettings?.() ?? {}; this.log?.start({ camera: [c.width, c.height, Math.round(c.frameRate)] }); this.#loop();
    } catch (e) { this.stop(); throw friendly(e); }
  }

  stop() { if (this.running) this.log?.stop(); this.running = false; clearTimeout(this.timer); this.#release(); this.reader.reset(); this.on.lost?.(); }
  #release() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.video.srcObject = null; }

  #loop() {
    if (!this.running) return;
    const v = this.video;
    if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = v.currentTime;
      const now = performance.now();
      if (this.model.look) { this.model.look(v, now).then((r) => { if (!this.running) return; this.#saw(r.hand, now, r.ms); this.timer = setTimeout(() => this.#loop(), 4); }, () => this.#onPage()); return; }
      const hand = this.model.detectForVideo(v, now).landmarks[0]; this.#saw(hand, now, performance.now() - now);
    }
    this.timer = setTimeout(() => this.#loop(), 12);
  }
  #saw(hand, now, ms) {
    if (this.lastAt) this.fps += (1000 / Math.max(5, now - this.lastAt) - this.fps) * 0.05; this.lastAt = now;
    this.reader.feed(hand ?? null, this.video.videoWidth / this.video.videoHeight, now); this.#draw(hand);
    this.log?.frame(this.reader, Boolean(hand), ms, now);
  }
  // The worker gave up part way through: carry on without it.
  #onPage() { this.background = false; return this.#again(); }
  gentle(on) { if (this.careful === on) return; this.careful = on; if (this.model) this.#again(); }
  // Starts the hand tracking afresh, during play if need be.
  async #again() {
    clearTimeout(this.timer); try { this.model?.close(); } catch { /* it has already failed */ } this.model = null; if (!this.running) return;
    try { const m = await loadModel(this.status, this.background, this.careful); if (!this.running || this.model) { m.close(); return; } this.model = m; this.#loop(); } catch (e) { this.stop(); this.status(e.message); }
  }

  #draw(lm) {
    const c = this.overlay, w = (c.width = this.video.videoWidth || 640), h = (c.height = this.video.videoHeight || 480), g = c.getContext('2d');
    const b = this.reader.box; if (b) { g.strokeStyle = 'rgba(243,234,216,.55)'; g.setLineDash([10, 8]); g.lineWidth = 2; g.strokeRect((1 - b.cx - b.w / 2) * w, (b.cy - b.h / 2) * h, b.w * w, b.h * h); }
    if (!lm) return;
    g.setLineDash([]); g.lineWidth = 5; g.lineCap = 'round'; g.strokeStyle = '#35c2b0';
    for (const [a, b] of LINKS) { g.beginPath(); g.moveTo(lm[a].x * w, lm[a].y * h); g.lineTo(lm[b].x * w, lm[b].y * h); g.stroke(); }
    g.fillStyle = '#f3d9a4'; for (const i of [4, 8]) { g.beginPath(); g.arc(lm[i].x * w, lm[i].y * h, 9, 0, 7); g.fill(); }
    const m = (k) => (lm[5][k] + lm[9][k] + lm[13][k] + lm[17][k]) / 4; g.fillStyle = '#fff'; g.beginPath(); g.arc(m('x') * w, m('y') * h, 11, 0, 7); g.fill(); // what the pointer follows
  }
}

function friendly(e) {
  if (e.name === 'NotAllowedError') return new Error('The camera is blocked. Allow it from the icon in the address bar, then try again.');
  if (e.name === 'NotFoundError') return new Error('No camera was found on this device.');
  if (e.name === 'NotReadableError') return new Error('Another app is using the camera. Close it, then try again.');
  return e;
}

// The hand model is Google's, about 8 MB. It is fetched once and kept in the browser.
async function modelBytes(status) {
  const box = await globalThis.caches?.open('pinch-chess-hand-model').catch(() => null);
  let res = await box?.match(MODEL);
  if (!res) {
    status('Getting the hand model');
    res = await fetch(MODEL).catch(() => null);
    if (!res?.ok) throw new Error('The hand model could not be downloaded. Hand control needs the internet the first time.');
    const total = Number(res.headers.get('content-length')) || 0, parts = []; let got = 0;
    for (const reader = res.body.getReader(); ;) {
      const { done, value } = await reader.read(); if (done) break;
      parts.push(value); got += value.length; status(total ? `Getting the hand model, ${Math.round((got / total) * 100)}%` : `Getting the hand model, ${(got / 1e6).toFixed(1)} MB`);
    }
    const blob = new Blob(parts); await box?.put(MODEL, new Response(blob)).catch(() => {});
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Uint8Array(await res.arrayBuffer());
}

export async function loadModel(status = () => {}, background = false, gentle = false) {
  const bytes = await modelBytes(status); status('Starting hand tracking');
  if (background) try { return await inWorker(bytes.slice(), gentle); } catch { /* some browsers cannot, so use the page */ }
  return openEye(bytes, gentle);
}

function inWorker(bytes, gentle) {
  const w = new Worker(new URL('hand-worker.js', import.meta.url)); let wait;
  const result = new Promise((resolve, reject) => {
    const tooLong = setTimeout(() => { w.terminate(); reject(new Error('The worker did not start')); }, 25000);
    w.onerror = () => { clearTimeout(tooLong); w.terminate(); reject(new Error('The worker failed')); wait?.reject(new Error('The worker failed')); };
    w.onmessage = ({ data: d }) => {
      if (d.ready) { clearTimeout(tooLong); resolve({ look, close: () => w.terminate() }); } else if (d.seen) { d.failed ? wait?.reject(new Error(d.failed)) : wait?.resolve(d); wait = null; } else { clearTimeout(tooLong); w.terminate(); reject(new Error(d.failed)); }
    };
  });
  const look = async (video, at) => { const picture = await createImageBitmap(video); return new Promise((resolve, reject) => { wait = { resolve, reject }; w.postMessage({ picture, at }, [picture]); }); };
  w.postMessage({ bytes, gentle }, [bytes.buffer]); return result;
}
