// Rates each move by how much winning chance it gave away, in the style of the big chess sites.
import { Chess } from '../vendor/chess/chess.js';

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export const RATINGS = {
  brilliant: { label: 'Brilliant', says: 'is brilliant', glyph: '!!', color: '#12a594' },
  great: { label: 'Great', says: 'is a great move', glyph: '!', color: '#4a7fd0' },
  best: { label: 'Best', says: 'is the best move', glyph: '\u2605', color: '#5f9e2f' },
  excellent: { label: 'Excellent', says: 'is excellent', glyph: '\u2713\u2713', color: '#7cb342' },
  good: { label: 'Good', says: 'is good', glyph: '\u2713', color: '#8aa67a' },
  book: { label: 'Book', says: 'is a book move', glyph: '\u2261', color: '#a8845c' },
  forced: { label: 'Forced', says: 'was the only legal move', glyph: '\u2192', color: '#8b9a9c' },
  inaccuracy: { label: 'Inaccuracy', says: 'is an inaccuracy', glyph: '?!', color: '#e6b422' },
  mistake: { label: 'Mistake', says: 'is a mistake', glyph: '?', color: '#e8833a' },
  miss: { label: 'Miss', says: 'is a miss', glyph: '\u2715', color: '#e0605a' },
  blunder: { label: 'Blunder', says: 'is a blunder', glyph: '??', color: '#d1332e' },
};
export const RATING_ORDER = Object.keys(RATINGS);
export const KEY_RATINGS = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder']);

// White's winning chance, 0 to 1, from an engine score.
export function winChance(s) {
  if (s.mate !== null && s.mate !== undefined) return s.mate > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-0.00368208 * s.cp));
}

export const forSide = (white, color) => (color === 'w' ? white : 1 - white);

export function scoreText(s) {
  if (!s) return '';
  if (s.over) return s.over;
  if (s.mate !== null && s.mate !== undefined) return `${s.mate < 0 ? '-' : ''}M${Math.abs(s.mate)}`;
  const v = s.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 0 : 1);
}

// A finished position has a known score, so the engine is not asked.
export function finalScore(chess) {
  if (chess.isCheckmate()) {
    const whiteWon = chess.turn() === 'b';
    return { cp: null, mate: whiteWon ? 0.1 : -0.1, over: whiteWon ? '1-0' : '0-1', best: null, lines: [] };
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { cp: 0, mate: null, over: '\u00bd', best: null, lines: [] };
  return null;
}

// What the side to move wins, in pawns, by capturing on a square and trading it out.
export function exchangeGain(chess, square, depth = 0) {
  if (depth > 10) return 0;
  const takes = chess.moves({ verbose: true })
    .filter((m) => m.to === square && m.captured && (!m.promotion || m.promotion === 'q'))
    .sort((a, b) => (VALUE[a.piece] || 100) - (VALUE[b.piece] || 100));
  if (!takes.length) return 0;
  const m = takes[0];
  chess.move(m);
  const gain = VALUE[m.captured] - exchangeGain(chess, square, depth + 1);
  chess.undo();
  return Math.max(0, gain);
}

// Everything the side to move can win by a straight capture, most valuable first.
export function winningCaptures(chess) {
  const seen = new Set(), out = [];
  for (const m of chess.moves({ verbose: true })) {
    if (!m.captured || seen.has(m.to)) continue;
    seen.add(m.to);
    const gain = exchangeGain(chess, m.to);
    if (gain > 0) out.push({ gain, square: m.to, piece: m.captured });
  }
  return out.sort((a, b) => b.gain - a.gain);
}

const uci = (m) => m.from + m.to + (m.promotion ?? '');

export function sanOf(fen, u) {
  if (!u) return '';
  try { return new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; } catch { return u; }
}

/*
 * move     chess.js verbose move, with .before and .after positions
 * before   engine result for move.before (two best lines)
 * after    engine result for move.after
 * previous rating of the move before this one, and book: opening name or null
 */
export function rateMove({ move, before, after, previous, previousMove, opening }) {
  const me = move.color;
  const [first, second] = before.lines;
  const wBest = forSide(winChance(before.lines[0] ?? before), me);
  let wAfter = forSide(winChance(after), me);
  const chess = new Chess(move.before);
  const legal = chess.moves({ verbose: true });
  const isBest = uci(move) === before.best || after.over === (me === 'w' ? '1-0' : '0-1');
  if (isBest) wAfter = Math.max(wAfter, wBest);
  const loss = Math.max(0, wBest - wAfter);
  const result = { loss, wBefore: wBest, wAfter, isBest, best: before.best, bestSan: sanOf(move.before, before.best) };

  const next = new Chess(move.after);
  const loose = next.isGameOver() ? [] : winningCaptures(next);
  const hanging = loose[0] ?? { gain: 0 };
  const taken = move.captured ? VALUE[move.captured] : 0;
  const offered = hanging.piece && hanging.piece !== 'p' ? hanging.gain - taken : 0;
  // A sacrifice gives up a whole piece and does not get it straight back.
  const sacrifice = loose.filter((c) => VALUE[c.piece] - taken >= 2 && c.gain - taken >= 1)
    .sort((a, b) => VALUE[b.piece] - VALUE[a.piece])[0];
  const recapture = Boolean(move.captured && previousMove?.captured && previousMove.to === move.to);
  const wSecond = second ? forSide(winChance(second), me) : wBest;
  const wOtherwise = isBest ? wSecond : wBest;

  const rating = (() => {
    if (legal.length === 1) return 'forced';
    if (opening && loss < 0.1) return 'book';
    if (loss <= 0.02 && sacrifice && wAfter >= 0.5 && wOtherwise < 0.97) return 'brilliant';
    if (isBest) {
      const freePiece = move.captured && exchangeGain(chess, move.to) >= VALUE[move.captured];
      if (first && wBest - wSecond >= 0.12 && !recapture && !freePiece && !next.isGameOver()) return 'great';
      return 'best';
    }
    if (loss <= 0.02) return 'excellent';
    if (loss <= 0.05) return 'good';
    const opponentSlipped = ['mistake', 'blunder', 'miss'].includes(previous);
    if (loss > 0.1 && opponentSlipped && wAfter >= 0.4) return 'miss';
    if (loss <= 0.1) return 'inaccuracy';
    if (loss <= 0.2) return 'mistake';
    return 'blunder';
  })();
  result.rating = rating;
  result.why = explain({ move, rating, before, after, hanging, sacrifice, recapture, taken, offered, opening, result, me, next });
  return result;
}

function explain({ move, rating, before, after, hanging, sacrifice, recapture, taken, offered, opening, result, me, next }) {
  const mine = me === 'w' ? 1 : -1;
  if (next.isCheckmate()) return 'Checkmate.';
  if (rating === 'book') return `${opening.name}.`;
  if (rating === 'forced') return 'There was nothing else to play.';
  if (rating === 'brilliant') return `It offers the ${NAME[sacrifice.piece]} on ${sacrifice.square}, and taking it does not help the other side.`;
  if (rating === 'great') return 'Every other move was clearly worse.';
  const mateFor = after.mate !== null && after.mate !== undefined ? after.mate * mine : null;
  const hadMate = before.lines[0]?.mate != null && before.lines[0].mate * mine > 0 ? before.lines[0].mate * mine : null;
  if (['best', 'excellent', 'good'].includes(rating)) {
    if (mateFor > 0) return `Mate in ${mateFor} is on the board.`;
    if (move.san.startsWith('O-O')) return 'The king is safer and the rook joins in.';
    if (move.promotion) return `The pawn becomes a ${NAME[move.promotion]}.`;
    if (recapture) return `It takes back on ${move.to}.`;
    if (taken - hanging.gain >= 3) return `It wins a ${NAME[move.captured]}.`;
    if (move.captured === 'p' && hanging.gain < 1) return 'It picks up a pawn.';
    if (taken > hanging.gain) return 'It comes out ahead in the trade.';
    if (move.captured) return 'A fair trade.';
    const threat = threatens(move);
    if (threat) return `It attacks the ${NAME[threat.piece]} on ${threat.square}.`;
    if (next.inCheck()) return 'It gives check without losing anything.';
    if (rating === 'best') return 'Nothing else was stronger.';
    return rating === 'excellent' ? 'Almost as strong as the top choice.' : 'It keeps the balance, with a little left on the table.';
  }
  if (mateFor !== null && mateFor < 0) return `It lets the other side force mate in ${-mateFor}.`;
  if (hadMate) return `There was a forced mate in ${hadMate}.`;
  if (offered >= 2) return `It leaves the ${NAME[hanging.piece]} on ${hanging.square} to be taken.`;
  if (before.best) {
    const c = new Chess(move.before);
    const gain = c.get(before.best.slice(2, 4)) ? exchangeGain(c, before.best.slice(2, 4)) : 0;
    if (gain >= 2) return `It passes up winning the ${NAME[c.get(before.best.slice(2, 4)).type]} on ${before.best.slice(2, 4)}.`;
  }
  if (hanging.gain - taken >= 1) return `It drops a pawn on ${hanging.square}.`;
  const drop = Math.round(result.loss * 100);
  if (result.wAfter < 0.35 && result.wBefore >= 0.5) return `It hands over the advantage: winning chances fall ${drop} points.`;
  return `Winning chances fall ${drop} points.`;
}

// Does the piece that just moved now attack something worth more, or something loose?
function threatens(move) {
  const c = new Chess(move.after);
  const fen = c.fen().split(' ');
  if (c.inCheck()) return null;
  fen[1] = move.color; fen[3] = '-';
  let mine;
  try { mine = new Chess(fen.join(' ')); } catch { return null; }
  let best = null;
  for (const m of mine.moves({ verbose: true })) {
    if (m.from !== move.to || !m.captured || m.captured === 'p') continue;
    const gain = exchangeGain(mine, m.to);
    if (gain >= 2 && (!best || gain > best.gain)) best = { gain, piece: m.captured, square: m.to };
  }
  return best;
}

// Accuracy per side, 0 to 100: a mix of the weighted and harmonic means of each move's accuracy.
export function accuracy(rated, color) {
  const all = rated.filter(Boolean);
  const mine = all.filter((r) => r.color === color);
  if (!mine.length) return null;
  const one = (r) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * r.loss * 100) - 3.1669 + 1));
  const white = all.map((r) => forSide(r.wAfter, r.color) * 100);
  const size = Math.max(2, Math.min(8, Math.round(all.length / 10)));
  const weight = (r) => {
    const i = all.indexOf(r);
    const win = white.slice(Math.max(0, i - size + 1), i + 1);
    const mean = win.reduce((a, b) => a + b, 0) / win.length;
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / win.length);
    return Math.max(0.5, Math.min(12, sd));
  };
  const ws = mine.map(weight), as = mine.map(one);
  const weighted = as.reduce((s, a, i) => s + a * ws[i], 0) / ws.reduce((a, b) => a + b, 0);
  const harmonic = as.length / as.reduce((s, a) => s + 1 / Math.max(a, 1), 0);
  return (weighted + harmonic) / 2;
}
