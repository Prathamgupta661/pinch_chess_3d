// Works through a game position by position and rates each move as soon as both sides of it are known.
import { Chess } from '../vendor/chess/chess.js';
import { finalScore, rateMove } from './ratings.js';

export class Analyst {
  constructor(engine, { depth = 14, time = 1800 } = {}) { this.engine = engine; this.depth = depth; this.time = time; this.cache = new Map(); this.pending = new Map(); this.run = 0; }

  async #score(game, ply, depth) {
    const fen = game.fenAt(ply), moves = game.ucis.slice(0, ply), key = `${game.startFen}|${moves.join(' ')}`;
    const known = this.cache.get(key);
    if (known && known.depth >= depth) return known;
    const done = finalScore(new Chess(fen));
    if (done) { done.depth = 99; this.cache.set(key, done); return done; }
    const id = `${key}@${depth}`;
    if (!this.pending.has(id)) {
      this.pending.set(id, this.engine.search({ startFen: game.startFen, moves, turn: fen.split(' ')[1], depth, movetime: depth > 15 ? 4000 : this.time, multipv: 2 }).then((r) => {
        this.pending.delete(id);
        if (!r?.lines.length) return null;
        const s = { cp: r.lines[0].cp, mate: r.lines[0].mate, best: r.best, lines: r.lines, depth };
        this.cache.set(key, s); return s;
      }));
    }
    return this.pending.get(id);
  }

  // onStep(ply) fires for each new score, onRated(index) for each new rating.
  async follow(game, { depth = this.depth, onStep, onRated } = {}) {
    const run = ++this.run;
    for (let ply = 0; ply <= game.moves.length; ply++) {
      const drawnByCount = ply === game.moves.length && game.result?.winner === null && /three|fifty/.test(game.result.reason);
      const s = drawnByCount ? { cp: 0, mate: null, over: '\u00bd', best: null, lines: [], depth: 99 } : await this.#score(game, ply, depth);
      if (run !== this.run) return false;
      if (!s) continue;
      const fresh = game.evals[ply] !== s; game.evals[ply] = s;
      if (fresh) onStep?.(ply);
      if (ply && game.evals[ply - 1] && (fresh || !game.ratings[ply - 1] || game.ratings[ply - 1].from !== game.evals[ply - 1])) {
        const move = game.moves[ply - 1];
        game.ratings[ply - 1] = { color: move.color, from: game.evals[ply - 1], ...rateMove({
          move, before: game.evals[ply - 1], after: s, previous: game.ratings[ply - 2]?.rating, previousMove: game.moves[ply - 2], opening: move.opening,
        }) };
        onRated?.(ply - 1);
      }
    }
    return true;
  }
  stop() { this.run++; }
}
