// One game of chess: rules, clocks, result, and the ratings gathered along the way.
import { Chess } from '../vendor/chess/chess.js';
import { openingAt } from './book.js';
import { VALUE } from './ratings.js';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const other = (c) => (c === 'w' ? 'b' : 'w');
export const uciOf = (m) => m.from + m.to + (m.promotion ?? '');
export const SIDE = { w: 'White', b: 'Black' };

export class Game {
  // mode: computer | local | online | review
  constructor({ mode, you = null, level = 1, time = null, startFen = START, moves = [], result = null, clock = null, names = {} }) {
    Object.assign(this, { mode, you, level, time, startFen, names, result });
    this.chess = new Chess(startFen); this.moves = []; this.evals = []; this.ratings = [];
    this.clock = time ? { w: clock?.w ?? time.base * 1000, b: clock?.b ?? time.base * 1000, since: null } : null;
    for (const u of moves) if (!this.#apply(u)) break;
    if (!this.result) this.#checkEnd();
  }

  get turn() { return this.chess.turn(); }
  get ucis() { return this.moves.map(uciOf); }
  get over() { return Boolean(this.result); }
  fenAt(ply) { return ply === 0 ? this.startFen : this.moves[ply - 1].after; }
  canMove(color) { return !this.over && this.turn === color && (this.mode === 'local' || color === this.you); }
  // Asked for many times a second while a hand or finger moves, so work it out once per position.
  get legal() { return (this.known ??= this.chess.moves({ verbose: true })); }
  legalFrom(sq) { return this.legal.filter((m) => m.from === sq); }

  #apply(u) {
    this.known = null;
    try { this.moves.push(this.chess.move(typeof u === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u) ? { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] } : u)); } catch { return null; }
    const i = this.moves.length - 1, m = this.moves[i];
    m.opening = this.startFen === START && (i === 0 || this.moves[i - 1].opening) ? openingAt(m.after) : null;
    return m;
  }

  play(u, clock) {
    if (this.over) return null;
    const mover = this.turn, now = Date.now(), m = this.#apply(u);
    if (!m) return null;
    if (this.clock) {
      if (clock) { this.clock.w = clock.w; this.clock.b = clock.b; } else {
        // The clock starts once each side has moved.
        if (this.clock.since) this.clock[mover] -= now - this.clock.since;
        if (this.clock.since || this.moves.length > 1) this.clock[mover] += this.time.add * 1000;
      }
      this.clock.since = this.moves.length > 1 ? now : null;
    }
    this.#checkEnd();
    return m;
  }

  undo() {
    if (!this.moves.length) return false;
    this.known = null; this.chess.undo(); this.moves.pop(); this.result = null; this.evals.length = Math.min(this.evals.length, this.moves.length + 1); this.ratings.length = Math.min(this.ratings.length, this.moves.length);
    if (this.clock) this.clock.since = this.moves.length > 1 ? Date.now() : null;
    return true;
  }

  finish(winner, reason) { if (this.over) return; if (this.clock?.since) this.clock[this.turn] = this.left(this.turn); this.result = { winner, reason }; if (this.clock) this.clock.since = null; }
  left(color) { if (!this.clock) return null; const c = this.clock; return Math.max(0, c[color] - (c.since && this.turn === color && !this.over ? Date.now() - c.since : 0)); }

  flagged() {
    if (!this.clock?.since || this.over || this.left(this.turn) > 0) return false;
    const other_ = other(this.turn);
    const bare = this.chess.board().flat().filter((p) => p && p.color === other_).length === 1;
    this.finish(bare ? null : other_, bare ? 'time ran out, but a lone king cannot win' : 'time ran out');
    return true;
  }

  #checkEnd() {
    const c = this.chess;
    if (c.isCheckmate()) this.finish(other(c.turn()), 'by checkmate');
    else if (c.isStalemate()) this.finish(null, 'by stalemate');
    else if (c.isInsufficientMaterial()) this.finish(null, 'neither side has enough to checkmate');
    else if (c.isThreefoldRepetition()) this.finish(null, 'the position came up three times');
    else if (c.isDrawByFiftyMoves()) this.finish(null, 'fifty moves without a capture or pawn move');
  }

  // What stands where after a given number of moves, and what has been taken.
  view(ply) {
    const c = ply === this.moves.length ? this.chess : new Chess(this.fenAt(ply)), squares = {};
    c.board().flat().forEach((p) => { if (p) squares[p.square] = { type: p.type, color: p.color }; });
    const taken = this.moves.slice(0, ply).filter((m) => m.captured).map((m) => ({ type: m.captured, color: other(m.color) }));
    const last = this.moves[ply - 1];
    let check = null;
    if (c.inCheck()) check = Object.keys(squares).find((s) => squares[s].type === 'k' && squares[s].color === c.turn());
    const sum = (color) => Object.values(squares).reduce((n, p) => n + (p.color === color ? VALUE[p.type] : 0), 0);
    return { squares, taken, last: last && { from: last.from, to: last.to }, check, lead: sum('w') - sum('b') };
  }

  opening(ply = this.moves.length) { for (let i = ply - 1; i >= 0; i--) if (this.moves[i].opening) return this.moves[i].opening; return null; }

  pgn() {
    const c = new Chess(this.startFen);
    const score = !this.result ? '*' : this.result.winner === 'w' ? '1-0' : this.result.winner === 'b' ? '0-1' : '1/2-1/2';
    const d = new Date(), date = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('.');
    for (const [k, v] of Object.entries({ Event: 'Pinch Chess', Date: date, White: this.names.w ?? 'White', Black: this.names.b ?? 'Black', Result: score })) c.setHeader(k, v);
    this.moves.forEach((m) => c.move(uciOf(m)));
    return c.pgn();
  }

  save() {
    const { mode, you, level, time, startFen, names, result } = this;
    return { mode, you, level, time, startFen, names, result, moves: this.ucis, clock: this.clock && { w: this.left('w'), b: this.left('b') } };
  }
}

export function gameFromPgn(text) {
  const c = new Chess();
  c.loadPgn(text.trim());
  const h = c.getHeaders?.() ?? c.header(), moves = c.history({ verbose: true });
  if (!moves.length) throw new Error('No moves');
  const r = h.Result, result = r === '1-0' ? { winner: 'w', reason: 'in the pasted game' } : r === '0-1' ? { winner: 'b', reason: 'in the pasted game' } : { winner: null, reason: r === '1/2-1/2' ? 'in the pasted game' : 'unfinished' };
  const known = (v) => (v && !/^\?+$/.test(v) ? v.slice(0, 30) : undefined);
  return new Game({ mode: 'review', startFen: moves[0].before, moves: moves.map(uciOf), result, names: { w: known(h.White), b: known(h.Black) } });
}
