// A diary of hand play, so that trouble can be looked into afterwards: numbers and events only, never pictures.
// The small server that comes with the game keeps it in logs/hand.jsonl on this computer. On any other host nothing is sent.
const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);

export class HandLog {
  constructor(extra = () => ({})) { this.extra = extra; this.lines = []; this.off = !/^(localhost|127\.0\.0\.1)$/.test(globalThis.location?.hostname ?? ''); addEventListener('pagehide', () => this.flush(true)); }
  add(what, data = {}) { if (this.off) return; this.lines.push({ at: new Date().toISOString(), what, ...data }); if (this.lines.length > 400) this.lines.splice(0, 100); }
  start(data) { this.sec = null; this.add('start', { ...data, window: [innerWidth, innerHeight], ...this.extra() }); this.timer ??= setInterval(() => this.flush(), 3000); }
  stop() { this.#second(); this.add('stop'); this.flush(); clearInterval(this.timer); this.timer = null; }

  // One line a second sums up what the camera saw.
  frame(reader, seen, ms, now) {
    const s = (this.sec ??= { from: now, frames: 0, seen: 0, ms: 0, pinch: [9, 0], modes: {} }), v = reader.view;
    s.frames++; s.ms += ms;
    if (seen && v) { s.seen++; s.pinch = [Math.min(s.pinch[0], v.pinch), Math.max(s.pinch[1], v.pinch)]; s.last = v; s.modes[reader.mode] = (s.modes[reader.mode] ?? 0) + 1; s.note = reader.note ?? s.note; s.at = reader.trail.at(-1); }
    if (now - s.from >= 1000) this.#second(now);
  }
  #second() {
    const s = this.sec; this.sec = null; if (!s?.frames) return;
    this.add('second', { fps: s.frames, seen: s.seen, ms: round(s.ms / s.frames), ...(s.last && { size: round(s.last.size), pinch: s.pinch.map(round), shut: round(s.last.shut), open: round(s.last.open), index: round(s.last.index), rest: round(s.last.splay), modes: s.modes, x: Math.round(s.at.x), y: Math.round(s.at.y), note: s.note }) });
  }

  async flush(leaving) {
    if (!this.lines.length || this.off) return; const body = this.lines.map((l) => JSON.stringify(l)).join('\n') + '\n'; this.lines = [];
    try { const r = await fetch('hand-log', { method: 'POST', body, keepalive: Boolean(leaving) && body.length < 60000 }); if (!r.ok) this.off = true; } catch { this.off = true; }
  }
}
