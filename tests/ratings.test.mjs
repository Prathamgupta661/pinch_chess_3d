import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../public/vendor/chess/chess.js';
import { nodeEngine, useBook } from './node-engine.mjs';
import { openingAt } from '../public/js/book.js';
import { rateMove, finalScore, accuracy, exchangeGain, winChance } from '../public/js/ratings.js';

async function rateGame(pgn) {
  await useBook();
  const game = new Chess(); game.loadPgn(pgn);
  const history = game.history({ verbose: true }), fens = [history[0].before, ...history.map((m) => m.after)], scores = [];
  // Several engines share the positions, so a long game does not take long.
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, fens.length) }, async () => {
    const engine = nodeEngine();
    while (next < fens.length) {
      const i = next++, c = new Chess(fens[i]);
      scores[i] = finalScore(c);
      if (!scores[i]) { const r = await engine.search({ startFen: fens[i], turn: c.turn(), depth: 14, multipv: 2 }); scores[i] = { ...r, cp: r.lines[0].cp, mate: r.lines[0].mate }; }
    }
    engine.terminate();
  }));
  const out = []; let book = true;
  for (let i = 0; i < history.length; i++) {
    const move = history[i];
    const opening = book ? openingAt(move.after) : null;
    if (!opening) book = false;
    const before = scores[i], after = scores[i + 1];
    out.push({ san: move.san, color: move.color, ...rateMove({ move, before, after, previous: out.at(-1)?.rating, previousMove: history[i - 1], opening }) });
  }
  if (process.env.SHOW) console.log(out.map((r, i) => `${i % 2 ? '   ' : ((i >> 1) + 1 + '. ').padEnd(4)}${r.san.padEnd(8)}${r.rating.padEnd(11)}${(r.loss * 100).toFixed(1).padStart(5)}  ${r.bestSan.padEnd(7)}${r.why}`).join('\n'), '\naccuracy', accuracy(out, 'w'), accuracy(out, 'b'));
  return out;
}

test('exchange counting respects defenders', () => {
  assert.equal(exchangeGain(new Chess('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1'), 'd5'), 1);
  assert.equal(exchangeGain(new Chess('4k3/8/4p3/3p4/8/8/3R4/3RK3 w - - 0 1'), 'd5'), 0);
  assert.equal(exchangeGain(new Chess('3qk3/8/8/3n4/8/8/3R4/3RK3 w - - 0 1'), 'd5'), 3);
});

test('winning chance is symmetric and handles mate', () => {
  assert.equal(winChance({ cp: 0, mate: null }), 0.5);
  assert.ok(Math.abs(winChance({ cp: 150, mate: null }) + winChance({ cp: -150, mate: null }) - 1) < 1e-9);
  assert.equal(winChance({ cp: null, mate: -3 }), 0);
});

test('hanging the queen is a blunder and taking it is best', async () => {
  const r = await rateGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Qg5 4. Nxg5 *');
  assert.equal(r[0].rating, 'book'); assert.equal(r[4].rating, 'book');
  assert.equal(r[5].rating, 'blunder'); assert.match(r[5].why, /queen on g5/);
  assert.equal(r[6].rating, 'best');
});

test('walking into mate in one is a blunder, and mate is best', async () => {
  const r = await rateGame('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
  assert.equal(r[5].rating, 'blunder'); assert.match(r[5].why, /mate in 1/);
  assert.equal(r[6].rating, 'best'); assert.equal(r[6].why, 'Checkmate.');
});

test('the Opera Game queen sacrifice is brilliant', async () => {
  const r = await rateGame('1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0');
  const by = (san) => r.find((x) => x.san === san);
  assert.equal(by('Nxb5').rating, 'brilliant');
  assert.ok(['best', 'brilliant'].includes(by('Qb8+').rating));
  assert.ok(accuracy(r, 'w') > accuracy(r, 'b'));
});
