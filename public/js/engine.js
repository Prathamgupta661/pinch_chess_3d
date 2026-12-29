// Thin wrapper around Stockfish's text protocol (UCI). One search runs at a time.
const ENGINE_URL = new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url);

export class Engine {
  constructor(makeWorker = () => new Worker(ENGINE_URL)) {
    this.makeWorker = makeWorker; this.worker = null;
    this.queue = [];
    this.current = null;
    this.options = {};
    this.readyWaiters = [];
    this.failed = null;
    this.answer = new Promise((resolve, reject) => { this.readyWaiters.push({ resolve, reject }); });
    this.answer.catch(() => {});
  }

  // The engine is loaded the first time it is needed.
  get ready() { this.start(); return this.answer; }
  start() {
    if (this.worker) return; this.worker = this.makeWorker();
    this.worker.onmessage = (e) => String(e.data).split('\n').forEach((l) => this.#line(l));
    this.worker.onerror = (e) => this.#fail(new Error(e.message || 'The chess engine could not start'));
    this.worker.postMessage('uci');
    this.worker.postMessage('isready');
  }

  // Search a position. moves are UCI strings from startFen, so repetitions are seen.
  search({ startFen, moves = [], turn, multipv = 1, depth, movetime, options = {}, searchmoves }) {
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(this.failed); this.start();
      this.queue.push({ startFen, moves, turn, multipv, depth, movetime, options, searchmoves, resolve, reject, lines: [] });
      this.#next();
    });
  }

  // Drop searches that have not started. The one in progress finishes; its caller decides if it still matters.
  clearQueue() {
    const dropped = this.queue.splice(0);
    dropped.forEach((j) => j.resolve(null));
  }

  terminate() { this.clearQueue(); this.worker?.terminate(); }

  #set(name, value) {
    if (this.options[name] === value) return;
    this.options[name] = value;
    this.worker.postMessage(`setoption name ${name} value ${value}`);
  }

  #next() {
    if (this.current || !this.queue.length) return;
    const job = (this.current = this.queue.shift());
    this.#set('MultiPV', job.multipv);
    for (const [k, v] of Object.entries(job.options)) this.#set(k, v);
    const moves = job.moves.length ? ` moves ${job.moves.join(' ')}` : '';
    this.worker.postMessage(`position fen ${job.startFen}${moves}`);
    let go = 'go';
    if (job.depth) go += ` depth ${job.depth}`;
    if (job.movetime) go += ` movetime ${job.movetime}`;
    if (job.searchmoves) go += ` searchmoves ${job.searchmoves.join(' ')}`;
    this.worker.postMessage(go);
  }

  #line(line) {
    if (line === 'readyok') { this.readyWaiters.splice(0).forEach((w) => w.resolve()); return; }
    const job = this.current;
    if (!job) return;
    if (line.startsWith('info ')) {
      const parsed = parseInfo(line, job.turn);
      if (parsed) job.lines[parsed.multipv - 1] = parsed;
    } else if (line.startsWith('bestmove')) {
      this.current = null;
      const best = line.split(' ')[1];
      job.resolve({ best: best === '(none)' ? null : best, lines: job.lines.filter(Boolean) });
      this.#next();
    }
  }

  #fail(err) {
    this.failed = err;
    this.readyWaiters.splice(0).forEach((w) => w.reject(err));
    if (this.current) { this.current.reject(err); this.current = null; }
    this.queue.splice(0).forEach((j) => j.reject(err));
  }
}

// Scores come from the side to move; we store them from White's side.
export function parseInfo(line, turn) {
  if (/\b(lowerbound|upperbound)\b/.test(line)) return null;
  const score = line.match(/ score (cp|mate) (-?\d+)/);
  const pv = line.match(/ pv (.+)$/);
  if (!score || !pv) return null;
  const sign = turn === 'b' ? -1 : 1;
  const n = Number(score[2]);
  return {
    depth: Number(line.match(/ depth (\d+)/)?.[1] ?? 0),
    multipv: Number(line.match(/ multipv (\d+)/)?.[1] ?? 1),
    cp: score[1] === 'cp' ? n * sign : null,
    mate: score[1] === 'mate' ? n * sign : null,
    pv: pv[1].trim().split(' '),
  };
}

// Twelve levels. The low ones pick among several candidate moves, with a chance of a careless
// one; from level 6 up Stockfish limits itself to a rating. The low levels were placed by
// playing them against Stockfish's own rating scale (tests/levels.mjs), so treat them as rough.
export const LEVELS = [
  { elo: 200, careless: 0.5, spread: 400, depth: 1, multipv: 14 },
  { elo: 400, careless: 0.34, spread: 260, depth: 2, multipv: 12 },
  { elo: 700, careless: 0.2, spread: 170, depth: 3, multipv: 10 },
  { elo: 1000, careless: 0.12, spread: 115, depth: 4, multipv: 8 },
  { elo: 1300, careless: 0.065, spread: 85, depth: 5, multipv: 7 },
  { elo: 1600, limit: 1600, movetime: 300 },
  { elo: 1850, limit: 1850, movetime: 400 },
  { elo: 2100, limit: 2100, movetime: 500 },
  { elo: 2350, limit: 2350, movetime: 600 },
  { elo: 2600, limit: 2600, movetime: 800 },
  { elo: 2900, limit: 2900, movetime: 1000 },
  { elo: 3200, movetime: 1500, full: true },
];

export async function computerMove(engine, { level, startFen, moves, turn, legal }, rand = Math.random) {
  const L = LEVELS[level - 1];
  if (legal.length === 1) return legal[0];
  if (L.limit || L.full) {
    const r = await engine.search({
      startFen, moves, turn, movetime: L.movetime,
      options: L.full ? { UCI_LimitStrength: 'false' } : { UCI_LimitStrength: 'true', UCI_Elo: L.limit },
    });
    return r && r.best;
  }
  if (rand() < L.careless) return legal[Math.floor(rand() * legal.length)];
  const r = await engine.search({
    startFen, moves, turn, depth: L.depth, multipv: L.multipv, options: { UCI_LimitStrength: 'false' },
  });
  if (!r) return null;
  return pickHuman(r.lines, turn, L.spread, rand) ?? r.best;
}

export function pickHuman(lines, turn, spread, rand = Math.random) {
  if (!lines.length) return null;
  const sign = turn === 'b' ? -1 : 1;
  const value = (l) => l.mate !== null ? Math.sign(l.mate) * sign * (3000 - Math.abs(l.mate) * 10) : l.cp * sign;
  const top = Math.max(...lines.map(value));
  const weights = lines.map((l) => Math.exp(-(top - value(l)) / spread));
  let x = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lines.length; i++) { x -= weights[i]; if (x <= 0) return lines[i].pv[0]; }
  return lines[0].pv[0];
}
