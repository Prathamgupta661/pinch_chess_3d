// Plays chosen moves in the real game with a simulated hand, and counts what goes wrong. Runs in the page.
import { landmarks, person, bell } from './hand-model.mjs';
export { person };
const A = 4 / 3;

export function play(app, moves, who, { limit = 14000, style = 'pinch', startAt = 1000, hard = false } = {}) {
  const { S, stage, hand, commit } = app, reader = hand.reader, el = document.getElementById('pointer'), r = who.r;
  let t = startAt, X = 0, Y = -3, close = 0, gain = 25, at = null, trail = [], turned = 0, shake = [0, 0];
  const on = reader.on, turn = on.turn, back = on.back; let backs = 0;
  on.turn = (a, b) => { turned += Math.abs(a) + Math.abs(b); turn?.(a, b); stage.camera.updateMatrixWorld(); }; on.back = () => { backs++; };
  const read = () => { const m = /translate\(([-\d.e]+)px,\s*([-\d.e]+)px/.exec(el.style.transform); at = m && !el.hidden ? { x: +m[1], y: +m[2] } : null; };
  let lost = 0, frames = 0;
  const frame = (vx = 0, vy = 0) => { // one camera picture
    const dt = 1 / who.fps * (0.85 + r() * 0.3); t += dt * 1000; X += vx * dt; Y += vy * dt;
    shake = shake.map((v) => v * 0.8 + bell(r) * who.tremor * 0.6);
    X = Math.max(-26, Math.min(26, X)); Y = Math.max(-22, Math.min(22, Y));
    let lm = landmarks(who, { x: -(X + shake[0]), y: Y + shake[1], close }); frames++;
    if (lm && hard) { // a poor camera: missed pictures, and fingertips that smear while the hand moves
      if (r() < 0.06) lm = null; else { const blur = who.noise * (1.5 + Math.hypot(vx, vy) / 7); for (const i of [3, 4, 7, 8, 11, 12, 15, 16, 19, 20]) { lm[i].x += bell(r) * blur; lm[i].y += bell(r) * blur; } for (const q of lm) { q.x += bell(r) * who.noise * 0.6; q.y += bell(r) * who.noise * 0.6; } }
    } if (!lm) lost++;
    const was = at; reader.feed(lm, A, t); read();
    if (was && at && Math.hypot(vx, vy) * dt > 0.3) { const g = Math.hypot(at.x - was.x, at.y - was.y) / (Math.hypot(vx, vy) * dt); if (g > 2 && g < 200) gain += (g - gain) * 0.05; }
    trail.push(at); if (trail.length > 1 + Math.round(who.fps * 0.13)) trail.shift();
  };
  const goTo = (goal, ok, until) => { // steer by eye, reacting about 130 ms late
    let calm = 0; while (t < until) {
      const g = goal(), p = trail[0]; if (!p) { frame(-X * 1.5, -Y * 1.5); continue; }
      const ex = g.x - p.x, ey = g.y - p.y, e = Math.hypot(ex, ey), v = Math.min(38, (e / gain) * 4.2), dir = [ex / (e || 1), -ey / (e || 1)];
      const k = e < g.r ? 0.25 : 1; frame(dir[0] * v * k, dir[1] * v * k); calm = ok(e, g) ? calm + 1 / who.fps : 0; if (calm > 0.18) return true;
    } return false;
  };
  const fingers = (to) => { const a = close, n = Math.max(2, Math.round(who.fps * 0.14)), k = who.nudge * (to ? 1 : -0.8); for (let i = 1; i <= n; i++) { close = a + (to - a) * (i / n); frame((bell(r) * 0.5) * k * 7, -k / 0.14 * 0.6); } };
  const rest = (ms) => { for (const e = t + ms; t < e;) frame(); };
  const sizeAt = (sq) => { const f = sq.charCodeAt(0), s2 = String.fromCharCode(f === 104 ? f - 1 : f + 1) + sq[1], a = stage.screenOf(sq), b = stage.screenOf(s2); return Math.hypot(a.x - b.x, a.y - b.y); };
  const spot = (sq, h) => () => ({ ...stage.screenOf(sq, h), r: sizeAt(sq) * 0.22 });
  const out = [];
  rest(500);
  for (const u of moves) {
    const from = u.slice(0, 2), to = u.slice(2, 4), n = S.game.moves.length, t0 = t, until = t + limit, res = { u, first: true, wrongPiece: 0, dropped: 0, lostFrames: 0 }; const l0 = lost, turned0 = turned;
    while (t < until && S.game.moves.length === n) {
      if (close) fingers(0);
      if (S.game.moves.length > n) break;
      goTo(spot(from, 0.3), (e, g) => e < g.r * 1.5, until); if (t >= until) break;
      if (style === 'hold') { const w = t + 2500; while (!S.drag?.from && t < Math.min(w, until)) goTo(spot(from, 0.3), () => Boolean(S.drag?.from), t + 120); } else { fingers(1); rest(120); }
      if (S.drag?.from !== from) { res.first = false; res.wrongPiece++; if (style === 'hold' && S.drag?.from) { const bad = S.drag.from; const w = t + 2500; while (S.drag?.from === bad && t < Math.min(w, until)) goTo(spot(bad, 0), () => !S.drag, t + 120); } continue; }
      goTo(spot(to, 0), (e, g) => e < g.r * 1.5 || !S.drag, until);
      if (!S.drag) { res.first = false; res.dropped++; continue; }
      if (style === 'hold') { const w = t + 2500; while (S.game.moves.length === n && S.drag && t < Math.min(w, until)) goTo(spot(to, 0), () => S.game.moves.length > n, t + 120); } else { fingers(0); rest(160); }
      if (S.game.moves.length === n) { res.first = false; res.dropped++; }
    }
    const last = S.game.moves[n], got = last && last.from + last.to; res.ms = Math.round(t - t0); res.lostFrames = lost - l0; res.turned = +(turned - turned0).toFixed(2);
    res.end = !last ? 'gave up' : got === u.slice(0, 4) ? 'ok' : 'wrong move'; if (res.end !== 'ok') res.first = false;
    if (res.end !== 'ok') { close = 0; rest(400); if (S.drag) on.cancel?.(); while (S.game.moves.length > n) S.game.undo(); app.show(n, { instant: true }); commit(u, 'me'); }
    out.push(res); close && fingers(0); rest(250);
  }
  on.turn = turn; on.back = back; reader.reset(); on.lost?.();
  return { who, out, lost: lost / frames, backs, turned };
}

export function score(runs) {
  const all = runs.flatMap((r) => r.out), n = all.length, pc = (f) => Math.round((all.filter(f).length / n) * 100), ms = all.filter((m) => m.end === 'ok').map((m) => m.ms).sort((a, b) => a - b);
  return { moves: n, firstTry: pc((m) => m.first), done: pc((m) => m.end === 'ok'), gaveUp: pc((m) => m.end === 'gave up'), wrongMove: pc((m) => m.end === 'wrong move'), wrongPieceOrMissed: +(all.reduce((a, m) => a + m.wrongPiece, 0) / n).toFixed(2), droppedEarly: +(all.reduce((a, m) => a + m.dropped, 0) / n).toFixed(2), medianSec: +(ms[ms.length >> 1] / 1000).toFixed(1), slow10Sec: +(ms[Math.floor(ms.length * 0.9)] / 1000).toFixed(1), boardTurnedByAccident: pc((m) => m.turned > 0.05), takeBacksByAccident: runs.reduce((a, r) => a + r.backs, 0), handLostPct: Math.round(100 * runs.reduce((a, r) => a + r.lost, 0) / runs.length) };
}
