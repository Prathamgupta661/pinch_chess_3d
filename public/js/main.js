// Ties the board, the rules, the engine, the hand and the friend together.
import { Chess } from '../vendor/chess/chess.js';
import { Stage, SETS } from './scene.js';
import { loadPieces, loadLight } from './pieces.js';
import { lite, touch } from './device.js';
import { Game, gameFromPgn, START, SIDE, other, uciOf } from './game.js';
import { Engine, LEVELS, computerMove } from './engine.js';
import { Analyst } from './analyst.js';
import { loadBook } from './book.js';
import { RATINGS, RATING_ORDER, KEY_RATINGS, accuracy, winChance, scoreText } from './ratings.js';
import { HandControl } from './hands.js';
import { HandLog } from './handlog.js';
import { Online, cleanCode } from './online.js';
import { sound, play as playSound } from './sound.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const store = (box, key, value) => { try { if (value === undefined) return JSON.parse(box.getItem(key)); value === null ? box.removeItem(key) : box.setItem(key, JSON.stringify(value)); } catch { /* storage may be blocked */ } return null; };

const TIMES = { none: { label: 'No limit' }, t3: { label: '3 + 2', base: 180, add: 2 }, t5: { label: '5 min', base: 300, add: 0 }, t10: { label: '10', base: 600, add: 0 }, t15: { label: '15 + 10', base: 900, add: 10 } };
const ABOUT = ['Still learning how the pieces move', 'Often leaves pieces hanging', 'Takes what it can see', 'Simple plans, misses tactics', 'A steady casual player', 'Punishes loose pieces',
  'A solid club player', 'A strong club player', 'Gives very little away', 'Master strength', 'Grandmaster strength', 'Stockfish with no limits'];

const set = { mode: 'computer', level: 3, color: 'w', time: 'none', autoLevel: true, simple: false, rate: true, bar: true, sound: true, look: 'classic', nick: '', handStyle: 'pinch', ...store(localStorage, 'pinch-chess-settings') };
if (!TIMES[set.time]) set.time = 'none';
set.level = Math.min(12, Math.max(1, Math.round(set.level) || 3));
const saveSettings = () => store(localStorage, 'pinch-chess-settings', set);
// What the game needs right away comes first; the rest waits for a quiet moment.
const quiet = (fn) => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2500 }) : setTimeout(fn, 400));
const S = { game: null, ply: 0, shown: -1, sel: null, targets: [], side: 'w', reviewing: false, drag: null, hint: null, net: null, wasLost: false, draw: null, rematch: {}, epoch: 0 };

const stage = await (async () => {
  try { const [geo, light] = await Promise.all([loadPieces(lite), lite && !set.simple ? loadLight() : null]); return new Stage($('canvas'), { geo, light, set: set.look, lite, simple: set.simple, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches }); } catch (e) {
    $('loading').textContent = e.message; throw e;
  }
})();
stage.onView = () => { if (S.game) marks(); };
const judge = new Engine(), rival = new Engine(), analyst = new Analyst(judge, lite ? { depth: 12, time: 1000 } : {});

// ---- Showing the board -----------------------------------------------------
const live = () => S.game && S.ply === S.game.moves.length;
const ratingsOn = () => S.reviewing || set.rate;
const helpAllowed = () => S.game && (S.game.mode !== 'online' || S.game.over);

function show(ply, { instant = false, hint = null } = {}) {
  const g = S.game; if (!g) return;
  S.ply = Math.max(0, Math.min(g.moves.length, ply)); S.hint = hint;
  const v = g.view(S.ply);
  stage.sync(v.squares, v.taken, S.ply === S.shown + 1 ? v.last : null, { instant }); S.shown = S.ply;
  select(null); marks(v); panel();
}

function marks(v = S.game.view(S.ply)) {
  const r = ratingsOn() ? S.game.ratings[S.ply - 1] : null, kind = r && RATINGS[r.rating];
  stage.mark({ from: v.last?.from, to: v.last?.to, check: v.check, color: kind?.color ?? '#f2c14e' });
  stage.showBadge(S.hint ? null : v.last?.to, kind);
  stage.hint(S.hint?.slice(0, 2), S.hint?.slice(2, 4));
}

function select(sq) {
  S.sel = sq; S.targets = sq ? S.game.legalFrom(sq).map((m) => ({ to: m.to, capture: Boolean(m.captured) })) : [];
  stage.select(sq, S.targets); if (!sq) stage.hover(null);
}
const isTarget = (sq) => S.targets.some((t) => t.to === sq);

// ---- Making moves ----------------------------------------------------------
const mover = () => { const g = S.game; return g && live() && !S.asking && $('setup').hidden && g.canMove(g.turn) ? g.turn : null; };

async function tryMove(from, to) {
  const options = S.game.legalFrom(from).filter((m) => m.to === to);
  if (!options.length) { stage.letGo(); return; }
  let promotion;
  if (options[0].promotion) { promotion = await askPromotion(options[0].color, to); if (!promotion) { stage.letGo(); select(null); return; } }
  commit(from + to + (promotion ?? ''), 'me');
}

function commit(u, by, clock) {
  const g = S.game, m = g.play(u, clock); S.active = Date.now();
  if (!m) { stage.letGo(); return false; }
  stage.handOver(); S.draw = null;
  if (by === 'me' && g.mode === 'online') S.net?.send({ t: 'move', ply: g.moves.length, u: uciOf(m), clock: g.clock && { w: g.left('w'), b: g.left('b') } });
  playSound(g.chess.inCheck() ? 'check' : m.san.startsWith('O-O') ? 'castle' : m.captured ? 'capture' : 'move');
  show(g.moves.length); analyse(); save();
  if (g.over) ended(); else if (g.mode === 'computer' && g.turn !== g.you) computerTurn();
  return true;
}

async function computerTurn() {
  const g = S.game, ply = g.moves.length, epoch = S.epoch, still = () => S.game === g && S.epoch === epoch && g.moves.length === ply && !g.over;
  S.thinking = true; panel();
  const legal = g.legal.map(uciOf);
  const rated = (async () => { for (let i = 0; i < (lite ? 16 : 26) && set.rate && ply && !g.ratings[ply - 1]; i++) await wait(100); if (set.rate) await wait(KEY_RATINGS.has(g.ratings[ply - 1]?.rating) ? 1200 : 600); })();
  try {
    const [u] = await Promise.all([computerMove(rival, { level: g.level, startFen: g.startFen, moves: g.ucis, turn: g.turn, legal }), wait(600), rated]);
    if (!still()) return;
    S.thinking = false; commit(u ?? legal[0], 'computer');
  } catch (e) { S.thinking = false; toast(e.message); panel(); }
}

function askPromotion(color, sq) {
  return new Promise((resolve) => {
    S.asking = true; const box = $('promote');
    const done = (v) => { S.asking = false; box.hidden = true; removeEventListener('keydown', key); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') done(null); };
    box.replaceChildren(...[['q', 'Queen'], ['r', 'Rook'], ['b', 'Bishop'], ['n', 'Knight']].map(([t, name]) => el('button', { onclick: () => done(t) }, (() => { const i = el('img', { alt: '' }); stage.face(color + t).then((src) => { i.src = src; }); return i; })(), name)));
    box.hidden = false; addEventListener('keydown', key); box.firstChild.focus({ preventScroll: true });
  });
}

function analyse(depth) {
  const g = S.game; if (!g || (!set.rate && !set.bar && !S.reviewing)) return Promise.resolve(false);
  const mine = () => S.game === g;
  return analyst.follow(g, {
    depth: depth ?? g.depth,
    onStep: (ply) => { if (mine() && (ply === S.ply || S.reviewing)) { bar(); if (S.reviewing) review(); } },
    onRated: (i) => { if (!mine()) return; if (i === S.ply - 1) marks(); if (i >= S.ply - 2) coach(); movesList(); if (S.reviewing) review(); if (g.over) endScore(); },
  }).catch((e) => toast(e.message));
}

function takeBack() {
  const g = S.game; if (!g || !canTakeBack()) return;
  S.epoch++; S.thinking = false; const wasOver = g.over;
  g.undo(); if (g.mode === 'computer' && g.turn !== g.you && g.moves.length) g.undo();
  if (wasOver) { $('end').hidden = true; S.reviewing = false; }
  show(g.moves.length); analyse(); save();
  if (g.mode === 'computer' && g.turn !== g.you) computerTurn();
}
const canTakeBack = () => { const g = S.game; return g && ['computer', 'local'].includes(g.mode) && live() && g.moves.length > (g.mode === 'computer' && g.you === 'b' ? 1 : 0); };

// ---- Starting and ending ---------------------------------------------------
function begin(game, { review: reviewing = false, side } = {}) {
  analyst.stop(); judge.clearQueue(); S.epoch++; S.thinking = false; S.game = game; S.reviewing = reviewing; S.draw = null; S.rematch = {}; S.zero = null;
  if (game.clock && game.moves.length > 1 && !game.over) game.clock.since ??= Date.now();
  game.depth = analyst.depth; S.side = side ?? game.you ?? 'w'; S.shown = -1;
  for (const id of ['setup', 'wait', 'joining', 'end']) $(id).hidden = true; $('play').hidden = false; $('panel').scrollTop = 0;
  stage.look(S.side, stage.view); show(game.moves.length, { instant: game.moves.length > 0 });
  analyse(); save(); if (game.mode === 'computer') judge.ready.then(() => rival.start(), () => {});
  if (!game.over && game.mode === 'computer' && game.turn !== game.you) computerTurn();
}

function startNew({ level = set.level, color = set.color, startFen = START, you } = {}) {
  const time = TIMES[set.time].base ? TIMES[set.time] : null, mine = you ?? (color === 'r' ? 'wb'[Math.floor(Math.random() * 2)] : color);
  leaveOnline();
  if (set.mode === 'local' && !you) begin(new Game({ mode: 'local', time, startFen }));
  else begin(new Game({ mode: 'computer', you: mine, level, time, startFen, names: { [mine]: 'You', [other(mine)]: `Computer, level ${level}` } }));
}

function ended() {
  const g = S.game, { winner } = g.result; S.epoch++; S.thinking = false; save();
  const won = g.you && winner === g.you; playSound(won || (!g.you && winner) ? 'win' : 'end');
  let next = null;
  if (g.mode === 'computer' && won && g.level < 12) { next = g.level + 1; if (set.autoLevel && g.level >= set.level) { set.level = next; saveSettings(); setupForm(); } }
  setTimeout(() => {
    if (S.game !== g || !g.over || S.reviewing) return;
    $('end-title').textContent = !winner ? 'Draw' : g.you ? (won ? 'You won' : 'You lost') : `${SIDE[winner]} won`;
    $('end-why').textContent = sentence(g.result.reason) + (next && set.autoLevel ? `. Next up is level ${next}.` : '.');
    const again = g.mode === 'online' ? el('button', { className: 'primary', id: 'rematch', onclick: askRematch }, 'Rematch')
      : el('button', { className: 'primary', onclick: () => startNew({ level: next && set.autoLevel ? next : g.level, color: g.you ? other(g.you) : 'w' }) }, next && set.autoLevel ? `Play level ${next}` : 'Play again');
    $('end-actions').replaceChildren(el('button', { onclick: openReview }, 'See the review'), again);
    endScore(); rematchLabel(); $('end').hidden = false;
  }, 1100);
  panel(); analyse();
}
const sentence = (s) => s[0].toUpperCase() + s.slice(1);

function endScore() {
  const g = S.game, whole = g.moves.length && g.moves.every((_, i) => g.ratings[i]);
  if (!whole) { $('end-score').replaceChildren(el('span', {}, 'Working out the accuracy')); return; }
  $('end-score').replaceChildren(...['w', 'b'].map((c) => { const a = accuracy(g.ratings, c); return el('div', {}, el('b', {}, a === null ? '-' : a.toFixed(0)), el('span', {}, `${whose(c)} accuracy`)); }));
}

function openReview() { $('end').hidden = true; S.reviewing = true; $('panel').scrollTop = 0; show(S.ply); analyse(); }

function resign() { const g = S.game; if (g.over) return; const side = g.you ?? g.turn; g.finish(other(side), 'by resignation'); if (g.mode === 'online') S.net?.send({ t: 'resign' }); ended(); }

function offerDraw() {
  const g = S.game;
  if (g.mode === 'local') { g.finish(null, 'both sides agreed'); ended(); return; }
  if (g.mode === 'online') {
    if (S.draw === 'theirs') { S.net.send({ t: 'draw-yes' }); g.finish(null, 'both sides agreed'); ended(); } else { S.draw = 'mine'; S.net.send({ t: 'draw' }); toast('Draw offered'); panel(); }
    return;
  }
  const e = g.evals[g.moves.length], forComputer = e ? (g.you === 'w' ? 1 - winChance(e) : winChance(e)) : 1;
  if (g.moves.length >= 20 && forComputer <= 0.54) { g.finish(null, 'the computer accepted your offer'); ended(); } else toast(g.moves.length < 20 ? 'The computer wants to play on for now' : 'The computer thinks it is better, and plays on');
}

// ---- Panel -----------------------------------------------------------------
const nameOf = (c) => { const g = S.game; return g.names[c] || (g.mode === 'computer' ? (c === g.you ? 'You' : 'Computer') : SIDE[c]); };

const whose = (c) => { const g = S.game; return g.mode === 'computer' ? (c === g.you ? 'Your' : "Computer's") : g.mode === 'online' && c === g.you ? 'Your' : `${nameOf(c)}'s`; };

function panel() { players(); coach(); movesList(); actions(); bar(); if (S.reviewing) review(); $('review').hidden = $('counts').hidden = !S.reviewing; $('play').classList.toggle('reviewing', S.reviewing);
  $('back-live').hidden = !S.game || live() || S.reviewing || !$('setup').hidden; $('type').hidden = S.game.over; $('type').querySelector('button').disabled = !mover(); }

function players() {
  const g = S.game, v = g.view(S.ply);
  for (const [id, c] of [['p-top', other(S.side)], ['p-bottom', S.side]]) {
    const lead = c === 'w' ? v.lead : -v.lead, on = !g.over && g.turn === c;
    const doing = on && S.thinking ? 'Thinking' : on && g.mode === 'online' && c !== g.you && S.wasLost ? 'Lost connection, trying again' : g.mode === 'local' || nameOf(c) !== SIDE[c] ? SIDE[c] : '';
    $(id).className = `player${on ? ' on' : ''}`;
    $(id).replaceChildren(el('span', { className: `chip ${c}` }), el('div', { className: 'who' }, el('b', {}, nameOf(c)), el('small', {}, [doing === nameOf(c) ? '' : doing, lead > 0 ? `+${lead}` : ''].filter(Boolean).join('  '))),
      g.clock ? el('span', { className: 'clock', id: `clock-${c}` }) : '');
  }
  clocks();
}

function clocks() {
  const g = S.game; if (!g?.clock) return;
  for (const c of ['w', 'b']) {
    const box = $(`clock-${c}`), ms = g.left(c); if (!box) continue;
    const s = Math.ceil(ms / 1000), text = ms < 10000 ? (ms / 1000).toFixed(1) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (box.textContent !== text) box.textContent = text; box.classList.toggle('low', ms < 20000);
  }
}

const disc = (r, small) => { const d = el('span', { className: `disc${small ? ' s' : ''}`, title: r.label }, r.glyph); d.style.setProperty('--c', r.color); return d; };

function coach() {
  const g = S.game, box = $('coach'); box.hidden = !ratingsOn();
  $('opening').textContent = (() => { const o = g.opening(S.ply); return o ? `${o.name} (${o.eco})` : ''; })();
  if (box.hidden) return;
  if (!S.ply) { box.replaceChildren(el('div', { className: 'say' }, el('span', { className: 'disc think', style: 'animation:none' }, '\u2605'), el('b', {}, 'Your move ratings appear here'), el('p', {}, 'Play a move to see how good it was and what was best.'))); return; }
  const pair = !S.reviewing && g.you && g.moves[S.ply - 1].color !== g.you && S.ply > 1;
  box.replaceChildren(...(pair ? [S.ply - 2, S.ply - 1] : [S.ply - 1]).map((i) => {
    const m = g.moves[i], r = g.ratings[i];
    if (!r) return el('div', { className: 'say' }, el('span', { className: 'disc think' }, '\u2026'), el('b', {}, `Rating ${m.san}`));
    const k = RATINGS[r.rating], better = !r.isBest && r.bestSan && !['book', 'forced', 'brilliant'].includes(r.rating);
    return el('div', { className: `say${pair && i === S.ply - 1 ? ' old' : ''}` }, disc(k), el('b', {}, `${m.san} ${k.says}`), el('p', {}, r.why),
      better ? el('p', { className: 'better' }, `Best was ${r.bestSan}. `, helpAllowed() ? el('button', { className: 'link', onclick: () => show(i, { hint: r.best }) }, 'Show it') : '') : null);
  }));
  if (S.hint && !S.reviewing) box.prepend(el('div', { className: 'say' }, el('span', { className: 'disc', style: '--c:#1d8f82' }, '\u2192'), el('b', {}, `Try ${sanAt(S.ply, S.hint)}`)));
}
const sanAt = (ply, u) => { try { return new Chess(S.game.fenAt(ply)).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; } catch { return u; } };

function movesList() {
  const g = S.game, box = $('moves'), stick = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  if (!g.moves.length) { box.replaceChildren(el('p', { className: 'none' }, 'No moves yet')); return; }
  const rows = [], start = Number(g.startFen.split(' ')[5]) || 1, shift = g.moves[0].color === 'b' ? 1 : 0;
  for (let i = -shift; i < g.moves.length; i += 2) {
    const cell = (k) => { const m = g.moves[k]; if (!m) return el('span'); const r = ratingsOn() && g.ratings[k];
      return el('button', { className: k === S.ply - 1 ? 'now' : '', onclick: () => show(k + 1) }, r ? disc(RATINGS[r.rating], true) : null, m.san); };
    rows.push(el('div', { className: 't' }, el('i', {}, String(start + (i + shift) / 2)), cell(i), cell(i + 1)));
  }
  const top = box.scrollTop, left = box.scrollLeft; box.replaceChildren(...rows); box.scrollLeft = left;
  const now = box.querySelector('.now');
  if (getComputedStyle(box).display === 'flex') { // one line on a phone
    const a = now ? now.offsetLeft - box.offsetLeft : 0, b = now ? a + now.offsetWidth : 0;
    if (S.movesPly !== S.ply || a < left || b > left + box.clientWidth) box.scrollLeft = b ? (a + b - box.clientWidth) / 2 : 0; S.movesPly = S.ply; return;
  }
  box.scrollTop = top; if (now && (stick || S.movesPly !== S.ply)) { const a = now.offsetTop - box.offsetTop; if (a < box.scrollTop + 4 || a > box.scrollTop + box.clientHeight - 40) box.scrollTop = a - box.clientHeight / 2; }
  S.movesPly = S.ply;
}

function actions() {
  const g = S.game, b = (text, fn, props = {}) => el('button', { onclick: fn, ...props }, text), out = [];
  if (!g.over) {
    if (g.mode !== 'online') { out.push(b('Take back', takeBack, { disabled: !canTakeBack() }), b('Hint', hint, { disabled: !mover() })); }
    out.push(b(S.draw === 'theirs' ? 'Accept draw' : 'Draw', offerDraw, { disabled: S.draw === 'mine' || (g.mode !== 'local' && !live()), className: S.draw === 'theirs' ? 'primary' : '' }));
    out.push(b('Resign', (e) => { const t = e.currentTarget; if (t.dataset.sure) resign(); else { t.dataset.sure = 1; t.textContent = 'Sure?'; setTimeout(() => { delete t.dataset.sure; t.textContent = 'Resign'; }, 3000); } }));
    if (g.mode !== 'online') out.push(b('New game', openSetup));
  } else {
    if (!S.reviewing) out.push(b('Review', openReview, { className: 'primary' }));
    else { out.push(b(g.depth > 14 ? 'Checked deeper' : 'Check deeper', async (e) => { const t = e.currentTarget; g.depth = 18; t.disabled = true; t.textContent = 'Checking deeper'; if (await analyse(18)) panel(); }, { disabled: g.depth > 14 }));
      if (!new Chess(g.fenAt(S.ply)).isGameOver()) out.push(b('Play from here', () => { const fen = g.fenAt(S.ply); startNew({ startFen: fen, you: fen.split(' ')[1] }); })); }
    out.push(b('Copy PGN', async () => { try { await navigator.clipboard.writeText(g.pgn()); toast('PGN copied'); } catch { toast('The browser did not allow copying'); } }), b('New game', openSetup));
  }
  $('actions').replaceChildren(...out);
}

async function hint() {
  const g = S.game, ply = g.moves.length; if (!mover()) return;
  const r = g.evals[ply]?.best ? g.evals[ply] : await judge.search({ startFen: g.startFen, moves: g.ucis, turn: g.turn, depth: 13, multipv: 2, movetime: 1500 });
  if (r?.best && S.game === g && live() && g.moves.length === ply) { S.hint = r.best; marks(); coach(); }
}

function bar() {
  const g = S.game, box = $('bar'); box.hidden = !g || !set.bar || !$('setup').hidden; if (box.hidden) return;
  let e = g.evals[S.ply]; for (let i = S.ply; !e && i >= 0; i--) e = g.evals[i];
  const w = e ? winChance(e) : 0.5, up = w >= 0.5; box.classList.toggle('flip', S.side === 'b');
  box.style.setProperty('--w', `${(w * 100).toFixed(1)}%`); box.classList.toggle('up', up);
  const t = $('bar-text'), text = scoreText(e).replace(/^[+-]/, ''); t.textContent = text;
  box.setAttribute('aria-label', `Evaluation ${scoreText(e) || 'not ready'}`);
}

// ---- Review ----------------------------------------------------------------
function review() {
  const g = S.game;
  $('acc').replaceChildren(...['w', 'b'].map((c) => { const a = accuracy(g.ratings, c); return el('div', {}, el('b', {}, a === null ? '-' : a.toFixed(1)), el('span', {}, `${whose(c)} accuracy`)); }));
  const n = (c, k) => g.ratings.filter((r) => r && r.color === c && r.rating === k).length;
  $('counts').replaceChildren(el('tr', {}, el('th', {}, 'White'), el('th'), el('th', {}, 'Black')), ...RATING_ORDER.filter((k) => k !== 'forced').map((k) => el('tr', {},
    el('td', { className: n('w', k) ? '' : 'zero' }, String(n('w', k))), el('td', {}, el('span', {}, disc(RATINGS[k], true), RATINGS[k].label)), el('td', { className: n('b', k) ? '' : 'zero' }, String(n('b', k))))));
  chart();
}

function chart() {
  const g = S.game, box = $('chart-box'), W = box.clientWidth, H = box.clientHeight, n = g.moves.length; if (!W || !n) return;
  const x = (i) => (i / n) * W, y = (w) => 6 + (1 - w) * (H - 12), pts = [];
  for (let i = 0; i <= n; i++) if (g.evals[i]) pts.push([x(i), y(winChance(g.evals[i]))]);
  const line = pts.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L'), last = pts.at(-1);
  const marksAt = g.ratings.map((r, i) => (r && KEY_RATINGS.has(r.rating) && r.rating !== 'inaccuracy' && g.evals[i + 1] ? `<circle cx="${x(i + 1).toFixed(1)}" cy="${y(winChance(g.evals[i + 1])).toFixed(1)}" r="4.500" fill="${RATINGS[r.rating].color}" stroke="#1a1412" stroke-width="2"/>` : '')).join('');
  box.innerHTML = `<svg role="img" aria-label="Winning chances over the game. The move list below has the same information.">${pts.length > 1 ? `<path d="M${pts[0][0]} ${H}L${line}L${last[0]} ${H}Z" fill="#f3e6c9"/>` : ''}
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#8b8071" stroke-opacity=".55"/><line x1="${x(S.ply)}" x2="${x(S.ply)}" y1="0" y2="${H}" stroke="#35c2b0" stroke-width="2"/>${marksAt}<line id="cross" y1="0" y2="${H}" stroke="#8b8071" visibility="hidden"/></svg><div id="tip" hidden></div>`;
}
{
  const box = $('chart-box'), at = (e) => { const b = box.getBoundingClientRect(); return Math.max(0, Math.min(S.game.moves.length, Math.round(((e.clientX - b.left) / b.width) * S.game.moves.length))); };
  box.addEventListener('pointermove', (e) => {
    const i = at(e), g = S.game, tip = $('tip'), cross = $('cross'), s = g.evals[i]; if (!tip || !s) return;
    const px = (i / g.moves.length) * box.clientWidth, m = g.moves[i - 1], r = g.ratings[i - 1];
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.textContent = `${m ? `${m.san}${r ? `, ${RATINGS[r.rating].label.toLowerCase()}` : ''}` : 'Start'}: White ${Math.round(winChance(s) * 100)}%`;
    tip.style.left = `${Math.max(tip.offsetWidth / 2, Math.min(box.clientWidth - tip.offsetWidth / 2, px))}px`;
  });
  box.addEventListener('pointerleave', () => { if ($('tip')) { $('tip').hidden = true; $('cross').setAttribute('visibility', 'hidden'); } });
  box.addEventListener('click', (e) => show(at(e)));
}

// ---- Setup -----------------------------------------------------------------
function openSetup() {
  select(null); for (const id of ['play', 'wait', 'joining', 'end', 'back-live', 'bar']) $(id).hidden = true; $('setup').hidden = false; $('panel').scrollTop = 0;
  $('resume').hidden = !S.game || S.game.over; note(''); setupForm();
}
function note(text) { $('setup-note').textContent = text; $('setup-note').hidden = !text; }
function setupForm() {
  document.querySelectorAll('[data-for]').forEach((e) => { e.hidden = !e.dataset.for.split(' ').includes(set.mode); });
  const check = (name, v) => document.querySelectorAll(`input[name=${name}]`).forEach((i) => { i.checked = i.value === String(v); });
  check('mode', set.mode); check('color', set.color); check('time', set.time); check('look', set.look);
  const L = LEVELS[set.level - 1]; $('level').value = set.level; $('level').style.setProperty('--at', `${((set.level - 1) / 11) * 100}%`); $('level-num').textContent = set.level;
  $('level-elo').textContent = L.full ? 'No limits' : `Roughly ${L.elo} rating`; $('level-about').textContent = ABOUT[set.level - 1];
  $('level-down').disabled = set.level === 1; $('level-up').disabled = set.level === 12;
  $('auto-level').checked = set.autoLevel; $('o-rate').checked = set.rate; $('o-bar').checked = set.bar; $('o-sound').checked = set.sound; $('o-3d').checked = !set.simple; $('nick').value = set.nick; sound.on = set.sound;
  $('start').textContent = set.mode === 'online' ? 'Create a game' : 'Start game';
}
const change = (patch) => { Object.assign(set, patch); saveSettings(); setupForm(); };
$('times').replaceChildren(...Object.entries(TIMES).map(([v, t]) => el('label', {}, el('input', { type: 'radio', name: 'time', value: v }), el('span', {}, t.label))));
$('sets').replaceChildren(...Object.entries(SETS).map(([v, s]) => { const sw = el('span', { className: 'swatch' }, ...[s.light, s.dark].map((c) => el('i', { style: `background:${c}` }))); return el('label', {}, el('input', { type: 'radio', name: 'look', value: v }), s.label, sw); }));
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'mode') { note(''); change({ mode: t.value }); } else if (t.name === 'color') change({ color: t.value }); else if (t.name === 'time') change({ time: t.value });
  else if (t.name === 'look') { change({ look: t.value }); stage.useSet(t.value); }
  else if (t.id === 'auto-level') change({ autoLevel: t.checked }); else if (t.id === 'o-sound') change({ sound: t.checked });
  else if (t.id === 'o-3d') { change({ simple: !t.checked }); hand.gentle(set.simple); if (!stage.simple(set.simple)) location.reload(); }
  else if (t.id === 'o-rate' || t.id === 'o-bar') { change({ rate: $('o-rate').checked, bar: $('o-bar').checked }); if (S.game && $('setup').hidden) { marks(); panel(); analyse(); } }
  else if (t.id === 'nick') change({ nick: t.value.trim() });
});
$('level').addEventListener('input', (e) => change({ level: Number(e.target.value) }));
$('level-down').onclick = () => change({ level: Math.max(1, set.level - 1) }); $('level-up').onclick = () => change({ level: Math.min(12, set.level + 1) });
$('start').onclick = () => (set.mode === 'online' ? hostOnline() : startNew());
$('resume').onclick = () => { $('setup').hidden = true; $('play').hidden = false; show(S.game.moves.length); };
$('pgn-go').onclick = () => { try { const g = gameFromPgn($('pgn').value); leaveOnline(); begin(g, { review: true }); show(0, { instant: true }); } catch { note('That does not read as a PGN. Paste the whole move list, starting with 1.'); $('setup-note').scrollIntoView({ block: 'nearest' }); } };

// ---- Online ----------------------------------------------------------------
const token = store(sessionStorage, 'pinch-chess-token') ?? (() => { const t = Math.random().toString(36).slice(2); store(sessionStorage, 'pinch-chess-token', t); return t; })();
const myName = () => set.nick || 'Player';

function connect() {
  S.net?.close(); S.wasLost = false;
  return (S.net = new Online({
    open: () => { S.wasLost = false; S.net.send({ t: 'hello', name: myName(), moves: S.game?.mode === 'online' && S.net.role === 'guest' ? S.game.ucis : [] }); if (S.game?.mode === 'online') panel(); },
    lost: () => { S.wasLost = true; if (S.game?.mode === 'online') { toast('Your friend lost the connection'); panel(); } },
    message: receive,
  }, token));
}

async function hostOnline() {
  note(''); $('start').disabled = true; const net = connect();
  try {
    const code = await net.host(); if (S.net !== net) return;
    S.hosting = { color: set.color === 'r' ? 'wb'[Math.floor(Math.random() * 2)] : set.color, time: TIMES[set.time].base ? TIMES[set.time] : null }; S.game = null;
    $('setup').hidden = true; $('wait').hidden = false; $('wait-code').textContent = code;
    const local = ['localhost', '127.0.0.1'].includes(location.hostname);
    $('wait-where').textContent = local ? 'This game is running on your computer, so the link only opens here. Your friend needs their own copy of Pinch Chess, or an address where you have put it online.' : 'They can also open the link, which joins straight away.';
    $('wait-copy').hidden = local; $('wait-copy').textContent = touch && navigator.share ? 'Send the link' : 'Copy the link'; $('wait-copy').onclick = async () => { const link = `${location.origin}${location.pathname}?game=${code}`; 
      if (touch && navigator.share) { try { await navigator.share({ title: 'Pinch Chess', text: 'Play chess with me', url: link }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch { toast(link); } };
  } catch (e) { net.close(); note(e.message); } finally { $('start').disabled = false; }
}
async function joinOnline(raw, byLink) {
  const code = cleanCode(raw); if (code.length !== 6) { note('A game code has 6 letters and numbers.'); return; }
  note(''); const b = $('join').querySelector('button'); b.disabled = true; b.textContent = 'Joining'; const net = connect(); if (S.game?.mode !== 'online') S.game = null;
  if (byLink) { $('setup').hidden = true; $('joining').hidden = false; $('joining-status').textContent = 'Connecting. This takes a few seconds.'; }
  const free = () => { if (S.net === net) { b.disabled = false; b.textContent = 'Join'; } };
  const waiting = (e) => { if (S.net !== net) return; note(`${e.message} Still trying.`); free(); $('joining-status').textContent = "Their game is not open right now. Ask your friend to go back to it, and you'll join automatically."; };
  try { await net.join(code, waiting); if (S.net === net && net.live) note(''); } catch (e) { net.close(); if (S.net === net) { if (byLink) openSetup(); note(e.message); $('setup-note').scrollIntoView({ block: 'center' }); } } finally { free(); }
}
$('joining-stop').onclick = () => { leaveOnline(); openSetup(); };
$('join').onsubmit = (e) => { e.preventDefault(); joinOnline($('code').value); };
$('wait-cancel').onclick = () => { leaveOnline(); openSetup(); };
function leaveOnline() { S.net?.close(); S.net = null; S.hosting = null; store(sessionStorage, 'pinch-chess-online', null); }

function sendSync(fresh = false) { const g = S.game; S.net.send({ t: 'sync', fresh, ...g.save(), you: other(g.you) }); }
function hostGame(color, guest) { return new Game({ mode: 'online', you: color, time: S.hosting.time, names: { [color]: myName(), [other(color)]: guest } }); }

function receive(d) {
  const g = S.game, host = S.net?.role === 'host', on = g?.mode === 'online', name = String(d.name ?? '').slice(0, 20) || 'Player';
  if (d.t === 'full') { S.net.close(); note('Someone else has already joined that game.'); openSetupKeepNote(); return; }
  if (d.t === 'hello' && host) {
    if (!on) { begin(hostGame(S.hosting.color, name)); toast(`${name} joined`); } else {
      g.names[other(g.you)] = name;
      const theirs = Array.isArray(d.moves) ? d.moves : [], mine = g.ucis;
      if (theirs.length > mine.length && mine.every((u, i) => u === theirs[i])) theirs.slice(mine.length).forEach((u) => commit(String(u), 'them'));
      panel(); toast(`${name} is back`);
    }
    sendSync(); return;
  }
  if (d.t === 'sync' && !host) {
    const next = new Game({ mode: 'online', you: d.you === 'b' ? 'b' : 'w', time: d.time, startFen: START, moves: (d.moves ?? []).map(String), result: d.result, clock: d.clock, names: { w: String(d.names?.w ?? '').slice(0, 20), b: String(d.names?.b ?? '').slice(0, 20) } });
    const again = on && !d.fresh; begin(next); if (!again) toast('Game on'); return;
  }
  if (!on) return;
  if (d.t === 'move') {
    if (d.ply === g.moves.length + 1 && g.turn !== g.you && !g.over) { const c = d.clock && Number.isFinite(d.clock.w) && Number.isFinite(d.clock.b) ? d.clock : undefined; if (commit(String(d.u), 'them', c)) return; }
    if (d.ply > g.moves.length + 1 || d.ply === g.moves.length + 1) host ? sendSync() : S.net.send({ t: 'hello', name: myName(), moves: g.ucis });
  } else if (d.t === 'resign' && !g.over) { g.finish(g.you, 'your friend resigned'); ended(); } else if (d.t === 'flag' && !g.over) { g.finish(g.you, 'time ran out'); ended(); } else if (d.t === 'draw' && !g.over) { S.draw = 'theirs'; toast('Your friend offers a draw'); panel(); } else if (d.t === 'draw-yes' && !g.over && S.draw === 'mine') { g.finish(null, 'both sides agreed'); ended(); } else if (d.t === 'rematch' && g.over) { S.rematch.theirs = true; toast('Your friend wants a rematch'); rematchLabel(); maybeRematch(); }
}
function openSetupKeepNote() { const t = $('setup-note').textContent; openSetup(); note(t); }
function askRematch() { S.rematch.mine = true; S.net?.send({ t: 'rematch' }); rematchLabel(); maybeRematch(); }
function rematchLabel() { const b = $('rematch'); if (b) { b.textContent = S.rematch.mine ? 'Waiting for your friend' : S.rematch.theirs ? 'Accept the rematch' : 'Rematch'; b.disabled = Boolean(S.rematch.mine); } }
function maybeRematch() { if (S.net?.role !== 'host' || !S.rematch.mine || !S.rematch.theirs) return; const g = S.game; S.hosting ??= { time: g.time }; begin(hostGame(other(g.you), g.names[other(g.you)])); sendSync(true); }

// ---- Saving ----------------------------------------------------------------
function save() {
  const g = S.game; if (!g || g.mode === 'review') return;
  if (g.mode === 'online') store(sessionStorage, 'pinch-chess-online', { role: S.net?.role, code: S.net?.code, game: g.save() });
  else store(localStorage, 'pinch-chess-game', g.over ? null : g.save());
}

// ---- Mouse and touch -------------------------------------------------------
const canvas = $('canvas'), view = $('stage');
function press(x, y, square) {
  const who = mover(), a = stage.aim(x, y); if (!who) return false;
  const colorAt = (sq) => sq && S.game.chess.get(sq)?.color;
  const target = square ? null : targetAt(a);
  if (target) { S.drag = { target, x, y }; return true; }
  // A tall piece can stand in front of the one you mean, so prefer a piece that can move.
  const own = [...a.pieces, a.square].filter((sq) => colorAt(sq) === who), from = square ?? own.find((sq) => S.game.legalFrom(sq).length) ?? own[0];
  if (!from) return false;
  S.drag = { from, x, y, was: S.sel === from, moved: false }; if (S.hint) { S.hint = null; marks(); coach(); }
  select(from); playSound('lift'); return true;
}
const targetAt = (a) => a.pieces.find(isTarget) ?? (isTarget(a.square) ? a.square : null);
// reach: how far, in squares, a drop may miss a legal square and still land on it. A mouse has none.
function carry(x, y, hand, reach = hand ? 1.5 : 0) {
  const d = S.drag; if (!d?.from) return;
  if (!d.moved && !hand && Math.hypot(x - d.x, y - d.y) < 7) return;
  d.moved = true; view.classList.add('lifting');
  const a = stage.aim(x, y); if (!a.point) return;
  d.to = a.square;
  if (reach) { // Go to the closest legal square and stay with it, so a shaky hand still lands. The piece's own square puts it back.
    let best = reach, to = null; for (const sq of [d.from, ...S.targets.map((t) => t.to)]) { const dist = Math.hypot('abcdefgh'.indexOf(sq[0]) - 3.5 - a.point.x, 4.5 - Number(sq[1]) - a.point.z) - (sq === d.near ? 0.22 : 0); if (dist < best) { best = dist; to = sq; } }
    d.near = to; d.to = to ?? a.square;
  }
  stage.hold(d.from, a.point); stage.hover(isTarget(d.to) ? d.to : null, reach && !hand);
}
function release(x, y) {
  const d = S.drag; S.drag = null; view.classList.remove('lifting'); stage.hover(null); if (!d) return;
  if (d.target) { const a = stage.aim(x, y); if (targetAt(a) === d.target) tryMove(S.sel, d.target); return; }
  if (d.moved) { if (isTarget(d.to)) tryMove(d.from, d.to); else stage.letGo(); } else if (d.was) select(null);
}
view.addEventListener('pointerdown', (e) => {
  $('options').contains(e.target) || $('t-options').contains(e.target) || toggleOptions(false);
  if (e.target !== canvas || e.button) return;
  S.active = Date.now(); const finger = e.pointerType === 'touch';
  if (finger && !e.isPrimary) { S.tap = null; if (S.drag) { S.drag = null; stage.letGo(); stage.hover(null); view.classList.remove('lifting'); } return; } // a second finger turns the board
  S.tap = { x: e.clientX, y: e.clientY };
  if (press(e.clientX, e.clientY)) { stage.controls.enabled = finger && touch; canvas.setPointerCapture(e.pointerId); S.tap = null; }
}, { capture: true });
canvas.addEventListener('pointermove', (e) => {
  if (S.drag) { if (e.isPrimary) carry(e.clientX, e.clientY, false, e.pointerType === 'touch' ? 0.8 : 0); return; }
  if (e.pointerType !== 'mouse' || e.buttons) return;
  const who = mover(), a = who && stage.aim(e.clientX, e.clientY), at = a && (a.piece ?? a.square);
  view.classList.toggle('can-lift', Boolean(at && (S.game.chess.get(at)?.color === who || targetAt(a))));
});
const letGo = (e) => { if (!e.isPrimary) return; if (S.drag) release(e.clientX, e.clientY); else if (S.tap && Math.hypot(e.clientX - S.tap.x, e.clientY - S.tap.y) < 6 && S.sel) select(null); S.tap = null; stage.controls.enabled = true; };
canvas.addEventListener('pointerup', letGo);
canvas.addEventListener('pointercancel', () => { S.drag = null; stage.hover(null); view.classList.remove('lifting'); stage.letGo(); stage.controls.enabled = true; });

// One finger moves pieces, two turn the board and zoom, so a missed piece does not swing the view.
if (touch) stage.controls.touches = { ONE: null, TWO: 3 }; // 3: Three.js's TOUCH.DOLLY_ROTATE

// ---- Keyboard --------------------------------------------------------------
addEventListener('keydown', (e) => {
  if (!S.game || /INPUT|TEXTAREA/.test(e.target.tagName) || $('play').hidden) return;
  const go = { ArrowLeft: S.ply - 1, ArrowRight: S.ply + 1, Home: 0, End: S.game.moves.length }[e.key];
  if (go !== undefined) { e.preventDefault(); show(go); } else if (e.key === 'Escape') { select(null); toggleOptions(false); } else if (e.key === 'f') flip();
});
$('type').onsubmit = (e) => {
  e.preventDefault(); const raw = $('typed').value.trim().replace(/\s+/g, ''); if (!raw || !mover()) return;
  const m = readMove(raw); if (!m) { toast(`${raw} is not a legal move here`); $('typed').select(); return; }
  $('typed').value = ''; if (m.promotion && !/[qrbn]$/i.test(raw)) tryMove(m.from, m.to); else commit(uciOf(m), 'me');
};
function readMove(raw) {
  const fen = S.game.chess.fen(), coords = raw.toLowerCase().match(/^([a-h][1-8])-?([a-h][1-8])=?([qrbn])?$/);
  const tries = coords ? [{ from: coords[1], to: coords[2], promotion: coords[3] ?? 'q' }, { from: coords[1], to: coords[2] }] : [raw, raw[0].toUpperCase() + raw.slice(1), raw.replace(/0/g, 'O').toUpperCase()];
  if (!coords) tries.push(`${raw.toLowerCase()}=Q`);
  for (const t of tries) try { return new Chess(fen).move(t, { strict: false }); } catch { /* try the next reading */ }
  return null;
}

// ---- Hand control ----------------------------------------------------------
const pointer = $('pointer');
let grabbed = null, aimed = null;
function controlAt(x, y) {
  const hit = document.elementFromPoint(x, y); if (!hit) return null;
  const direct = hit.closest('button,label,summary,input,textarea'); if (direct) return direct;
  if (hit === canvas) return null;
  let best = null, near = 44;
  for (const b of (hit.closest('.card,#panel,#tools') ?? document.body).querySelectorAll('button,label,summary,input')) { const r = b.getBoundingClientRect(); if (!r.width || b.disabled) continue; const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)); if (d < near) { near = d; best = b; } }
  return best;
}
const squareSize = () => { const a = stage.screenOf('d4'), b = stage.screenOf('e4'); return Math.hypot(a.x - b.x, a.y - b.y); };
// The piece you most likely mean: the closest one that can move, staying with the current one until another is clearly closer.
function nearestPiece(x, y, keep = stage.hoverSq) {
  const who = mover(); if (!who) return null;
  const size = squareSize(); let best = null, near = size * 1.3;
  for (const sq of new Set(S.game.legal.map((m) => m.from))) { const d = Math.min(...[0.1, 0.55].map((h) => { const p = stage.screenOf(sq, h); return Math.hypot(p.x - x, p.y - y); })) - (sq === keep ? size * 0.22 : 0); if (d < near) { near = d; best = sq; } }
  return best && { sq: best, far: near / size };
}
// With a piece already chosen, a pinch on one of its squares plays it there.
function nearestTarget(x, y) {
  let best = null, near = 0.6; const size = S.sel ? squareSize() : 1;
  for (const t of S.targets) { const p = stage.screenOf(t.to), d = Math.hypot(p.x - x, p.y - y) / size; if (d < near) { near = d; best = t.to; } }
  return best && { sq: best, far: near };
}
const slideTo = (input, x) => { const r = input.getBoundingClientRect(), k = Math.min(1, Math.max(0, (x - r.left) / r.width)); input.value = Number(input.min) + k * (input.max - input.min); input.dispatchEvent(new Event('input', { bubbles: true })); };
const aimAt = (e) => { if (aimed === e) return; aimed?.classList.remove('aimed'); aimed = e; e?.classList.add('aimed'); };
const overBoard = (x, y) => document.elementFromPoint(x, y) === canvas;

// During a game a comfortable sweep of the hand covers the board, and a longer one reaches everything else.
function handArea() {
  const all = { left: 0, top: 0, width: innerWidth, height: innerHeight, W: innerWidth, H: innerHeight }; if ($('play').hidden || S.reviewing) return all;
  const c = ['a1', 'h1', 'a8', 'h8'].map((sq) => stage.screenOf(sq)), xs = c.map((p) => p.x), ys = c.map((p) => p.y), m = squareSize() * 0.9, left = Math.min(...xs) - m, top = Math.min(...ys) - m;
  return { ...all, left, top, width: Math.max(...xs) + m - left, height: Math.max(...ys) + m - top };
}
const handLog = new HandLog(() => ({ style: set.handStyle, view: stage.view, board: Math.round(squareSize() * 8) }));

// "Hold still" play: resting on something for a moment does what a pinch would.
const still = { key: null, from: 0, done: null };
function holdStill(p, key, ms) {
  if (key !== still.key) { still.key = key; still.from = p.t; if (key !== still.done) still.done = null; }
  if (!key || key === still.done) return 0;
  if (p.speed > 0.7) still.from = Math.max(still.from, p.t - ms * 0.3);
  const k = Math.min(1, (p.t - still.from) / ms); if (k === 1) still.done = key; return k;
}
function handPick(x, y, how) {
  const t = nearestTarget(x, y), piece = nearestPiece(x, y);
  if (t && (!piece || t.far < piece.far)) { handLog.add('pick', { how, square: t.sq }); S.drag = { target: t.sq, x, y }; return true; }
  if (piece && press(x, y, piece.sq)) { handLog.add('pick', { how, piece: piece.sq, far: +piece.far.toFixed(2), x: Math.round(x), y: Math.round(y) }); return true; }
  if (mover()) handLog.add('nothing there', { how, x: Math.round(x), y: Math.round(y) }); return false;
}
function handDrop(x, y, how) {
  const d = S.drag, n = S.game?.moves.length; if (!d) return;
  if (d.target) { S.drag = null; tryMove(S.sel, d.target); } else { carry(x, y, true); release(x, y); }
  const moved = S.game?.moves.length > n; handLog.add('drop', { how, from: d.from ?? 'chosen', to: d.target ?? d.to, played: moved, x: Math.round(x), y: Math.round(y) });
  if (moved) $('cam').classList.add('learned');
}
const press1 = (c) => { if (/text|TEXTAREA/.test(c.type + c.tagName)) c.focus(); else c.click(); };

const hand = new HandControl({
  video: $('video'), overlay: $('cam-draw'), status: (t) => { $('cam-status').textContent = t; }, area: handArea, log: handLog, gentle: set.simple, background: lite,
  on: {
    move(p) {
      S.active = Date.now(); const { x, y } = p, holding = S.drag?.from, resting = set.handStyle === 'hold' && p.mode === 'open'; let arc = p.progress;
      pointer.hidden = false; pointer.style.transform = `translate(${x}px,${y}px)`; pointer.className = p.mode;
      if (p.mode === 'open') {
        const c = holding ? null : controlAt(x, y); aimAt(c);
        if (holding) carry(x, y, true); else { const t = !c && overBoard(x, y) && nearestTarget(x, y), n = !c && overBoard(x, y) && nearestPiece(x, y); stage.hover(t && (!n || t.far < n.far) ? t.sq : n ? n.sq : null); }
        if (resting) {
          const key = holding ? S.drag.near && `drop ${S.drag.near}` : c ? c : stage.hoverSq && `pick ${stage.hoverSq}`;
          arc = holdStill(p, key || null, holding ? 950 : c ? 1000 : 700);
          if (arc === 1) { arc = 0; if (holding) { const at = S.drag.near; handDrop(x, y, 'hold'); still.done = still.key = `pick ${at}`; } else if (c) { if (c.type === 'range') slideTo(c, x); else press1(c); } else if (handPick(x, y, 'hold')) { if (S.drag.target) handDrop(x, y, 'hold'); else still.done = still.key = `drop ${S.drag.from}`; } }
        }
      }
      pointer.style.setProperty('--close', p.closeness.toFixed(2)); pointer.style.setProperty('--arc', (arc * 100).toFixed(0));
      const name = S.drag?.from && { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }[S.game.chess.get(S.drag.from)?.type];
      const says = hand.reader.note ?? (name ? `Holding the ${name}` : { pinch: 'Pinching', fist: 'Turning the board', two: canTakeBack() ? 'Hold to take back' : 'Two fingers up', open: hand.running && hand.fps < 13 ? 'The camera is slow. More light helps' : 'Ready' }[p.mode]);
      if ($('cam-status').textContent !== says) $('cam-status').textContent = says;
    },
    grabs: (p) => Boolean(S.drag?.from || (overBoard(p.x, p.y) && (nearestPiece(p.x, p.y) || nearestTarget(p.x, p.y)))),
    down(p) {
      const { x, y } = p; if (S.drag?.from) return; // already carrying by holding still: opening the pinch will drop it
      grabbed = controlAt(x, y);
      if (grabbed) { if (grabbed.type === 'range') slideTo(grabbed, x); return; }
      if (overBoard(x, y)) handPick(x, y, 'pinch');
    },
    drag(p) { const { x, y } = p; if (grabbed) { if (grabbed.type === 'range') slideTo(grabbed, x); } else carry(x, y, true); },
    up(p) {
      const { x, y } = p, g = grabbed; grabbed = null;
      if (g) { if (g.type !== 'range') { handLog.add('button', { text: g.textContent?.trim().slice(0, 20) }); press1(g); } return; }
      handDrop(x, y, 'pinch'); still.done = still.key = stage.hoverSq && `pick ${stage.hoverSq}`;
    },
    cancel() { handLog.add('lost while carrying', { from: S.drag?.from }); grabbed = null; S.drag = null; stage.letGo(); stage.hover(null); view.classList.remove('lifting'); },
    turn(dx, dy) { if (stage.view === 'top') $('t-view').click(); stage.orbit(dx * 5, dy * 2.6); },
    back() { handLog.add('take back', { done: canTakeBack() }); if (canTakeBack()) { takeBack(); toast('Move taken back'); } },
    lost() { if (S.drag?.from && set.handStyle === 'hold') { S.drag = null; stage.letGo(); view.classList.remove('lifting'); } pointer.hidden = true; aimAt(null); stage.hover(null); still.key = still.done = null; if (hand.running) $('cam-status').textContent = 'Show one hand to the camera'; },
  },
});
function handStyle(v) {
  set.handStyle = v === 'hold' ? 'hold' : 'pinch'; saveSettings(); still.key = still.done = null; $('cam').classList.remove('learned');
  for (const b of $('cam-style').children) b.setAttribute('aria-pressed', b.dataset.style === set.handStyle);
  $('cam-help').replaceChildren(...(set.handStyle === 'hold' ? [['Rest', ' on a piece until the ring fills'], ['Rest', ' on a square to put it down']] : [['Pinch or grab', ' to pick up, open to drop']]).concat([['Fist beside the board', ' turns it'], ['V sign,', ' held, takes back']]).map(([b, t]) => el('li', {}, el('b', { textContent: b }), t)));
}
$('cam-style').onclick = (e) => { const v = e.target.closest('button')?.dataset.style; if (v) { handStyle(v); handLog.add('style', { style: v }); } };
handStyle(set.handStyle);
$('cam-more').onclick = () => $('cam').classList.toggle('learned');
$('t-hand').onclick = async () => {
  const on = !hand.running, b = $('t-hand'); b.setAttribute('aria-pressed', on);
  document.body.classList.toggle('handing', on); stage.busy = on; S.active = Date.now();
  if (!on) { hand.stop(); $('cam').hidden = true; return; }
  $('cam').hidden = false;
  try { await hand.start(); } catch (e) { $('cam').hidden = true; document.body.classList.remove('handing'); b.setAttribute('aria-pressed', false); toast(e.message, 7000); }
};

// ---- Other controls --------------------------------------------------------
function flip() { S.side = other(S.side); stage.look(S.side, stage.view); if (S.game && !$('play').hidden) panel(); }
function toggleOptions(on = $('options').hidden) { $('options').hidden = !on; $('t-options').setAttribute('aria-expanded', on); }
$('t-flip').onclick = flip; $('t-options').onclick = () => toggleOptions();
$('t-view').onclick = () => { const top = stage.view !== 'top'; stage.look(S.side, top ? 'top' : 'angle'); if (S.game) marks(); nameTool($('t-view'), top ? '3D view' : 'Top view'); };
function nameTool(b, text) { b.querySelector('span').textContent = text; b.title = text; b.setAttribute('aria-label', text); }
document.querySelectorAll('.tool').forEach((b) => nameTool(b, b.textContent.trim()));
$('back-live').onclick = () => show(S.game.moves.length); $('end-close').onclick = () => { $('end').hidden = true; };
$('nav').onclick = (e) => { const go = e.target.dataset.go; if (go) show({ first: 0, prev: S.ply - 1, next: S.ply + 1, last: S.game.moves.length }[go]); };
let toastTimer; function toast(text, ms = 2800) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms); }
new ResizeObserver(() => { if (S.reviewing) chart(); }).observe($('chart-box'));

setInterval(() => {
  const g = S.game; if (!g?.clock || g.over) return; clocks();
  if (g.mode === 'online' && g.turn !== g.you) { if (g.left(g.turn) > 0) S.zero = null; else { S.zero ??= Date.now(); if (Date.now() - S.zero > 5000 && g.flagged()) ended(); } return; }
  if (g.flagged()) { if (g.mode === 'online') S.net?.send({ t: 'flag' }); ended(); }
}, 100);
addEventListener('pagehide', save);

// A phone would dim and lock in the middle of a think, or while you play by hand without touching it.
let awake = null;
setInterval(async () => {
  const playing = S.game && !S.game.over && !$('play').hidden, want = Boolean(document.visibilityState === 'visible' && (hand.running || playing) && Date.now() - (S.active ?? 0) < 6 * 60e3);
  if (want === Boolean(awake) || !navigator.wakeLock) return;
  if (!want) { awake.release().catch(() => {}); awake = null; return; }
  try { const l = (awake = await navigator.wakeLock.request('screen')); l.addEventListener('release', () => { if (awake === l) awake = null; }); } catch { awake = null; }
}, 3000);

// ---- Begin -----------------------------------------------------------------
stage.sync(new Game({ mode: 'local' }).view(0).squares, [], null, { instant: true });
// If the phone's 3D graphics fail, the board is painted instead, and the phone remembers that.
stage.onLost = () => hand.gentle(true);
stage.onSettled = () => { change({ simple: true }); toast("Your device's 3D graphics stopped, so the board now uses simpler graphics. You can change this in Options.", 9000); };
if (stage.refused) hand.gentle(true);
const warm = stage.warmUp().then(() => { $('loading').hidden = true; }, (e) => { $('loading').textContent = e.message; throw e; });
setupForm(); document.fonts?.load('600 20px "Instrument Sans"').then(() => stage.label());
warm.then(() => quiet(() => { judge.ready.catch(() => toast('The chess engine could not start, so ratings and the computer are off.', 8000)); }));
await loadBook().catch(() => {});
{
  const invited = cleanCode(new URLSearchParams(location.search).get('game') ?? ''), was = store(sessionStorage, 'pinch-chess-online'), kept = store(localStorage, 'pinch-chess-game');
  if (invited || was) history.replaceState(null, '', location.pathname);
  if (was?.role && was.game) {
    const net = connect(); begin(new Game(was.game)); S.wasLost = true; panel();
    (was.role === 'host' ? (S.hosting = { time: was.game.time }, net.host(was.code, true)) : net.join(was.code, () => {})).catch((e) => toast(e.message, 6000));
  } else if (invited) { change({ mode: 'online' }); $('code').value = invited; joinOnline(invited, true); } else if (kept?.moves?.length) { try { begin(new Game(kept)); } catch { store(localStorage, 'pinch-chess-game', null); } }
}
window.pinchChess = { S, set, stage, hand, show, commit, toast, judge, rival };
