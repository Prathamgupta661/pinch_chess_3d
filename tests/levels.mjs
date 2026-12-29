// Plays computer levels against each other, to check that a higher level really is stronger.
// Run: node tests/levels.mjs            neighbouring levels
//      PAIRS=5-e1500,6-e1700 node ...   a level against Stockfish limited to that rating
import { Chess } from '../public/vendor/chess/chess.js';
import { nodeEngine } from './node-engine.mjs';
import { computerMove, LEVELS } from '../public/js/engine.js';

const GAMES = Number(process.env.GAMES ?? 14);
const MOVETIME = Number(process.env.MOVETIME ?? 0);
if (MOVETIME) LEVELS.forEach((l) => { if (l.movetime) l.movetime = Math.min(l.movetime, MOVETIME); });
const levelOf = (s) => {
  if (!s.startsWith('e')) return Number(s);
  LEVELS.push({ elo: Number(s.slice(1)), limit: Number(s.slice(1)), movetime: MOVETIME || 60 });
  return LEVELS.length;
};

async function match([a, b]) {
  const low = levelOf(a), high = levelOf(b), engine = nodeEngine(), judge = nodeEngine();
  let score = 0;
  for (let g = 0; g < GAMES; g++) {
    const c = new Chess(), start = c.fen(), highIs = g % 2 ? 'b' : 'w', moves = [];
    while (!c.isGameOver() && moves.length < 160) {
      const legal = c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''));
      const u = moves.length < 2 ? legal[Math.floor(Math.random() * legal.length)]
        : await computerMove(engine, { level: c.turn() === highIs ? high : low, startFen: start, moves, turn: c.turn(), legal });
      c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); moves.push(u);
    }
    let white = 0.5;
    if (c.isCheckmate()) white = c.turn() === 'b' ? 1 : 0;
    else if (!c.isGameOver()) {
      const s = (await judge.search({ startFen: c.fen(), turn: c.turn(), depth: 10 })).lines[0];
      const v = s.mate !== null ? s.mate * 1000 : s.cp; white = v > 200 ? 1 : v < -200 ? 0 : 0.5;
    }
    score += highIs === 'w' ? white : 1 - white;
  }
  engine.terminate(); judge.terminate();
  return `${b} scored ${score}/${GAMES} against ${a}`;
}
const pairs = process.env.PAIRS?.split(',') ?? LEVELS.slice(1).map((_, i) => `${i + 1}-${i + 2}`);
await Promise.all(pairs.map(async (p) => console.log(await match(p.split('-')))));
