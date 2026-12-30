// Everything you see on the 3D stage. It knows where pieces stand, not the rules.
import * as THREE from 'three';
import { OrbitControls, RoomEnvironment, RoundedBoxGeometry } from 'three';
import { HEIGHT } from './pieces.js';
import { FACE, KINDS, faceAt, loadLook } from './look.js';
import { Painter } from './painter.js';

export const SETS = {
  classic: { label: 'Boxwood and rosewood', light: '#cfa468', dark: '#6e3a25', frame: '#3c1e16', ink: '#e2c79b', wood: true,
    white: { color: '#f3d9a4', grain: '#b98d50', rough: 0.42, coat: 0.45 }, black: { color: '#54231a', grain: '#1d0a07', rough: 0.36, coat: 0.6 } },
  club: { label: 'Club vinyl', light: '#ece6cf', dark: '#47785a', frame: '#ece6cf', ink: '#2f5a41', wood: false,
    white: { color: '#efe4c6', grain: '#e3d5b0', rough: 0.5, coat: 0.25 }, black: { color: '#26221f', grain: '#191614', rough: 0.45, coat: 0.35 } },
  marble: { label: 'Stone', light: '#e7e3dc', dark: '#6f7f86', frame: '#2c3438', ink: '#cfd6d8', wood: false, veins: true,
    white: { color: '#f1ede4', grain: '#d6d0c4', rough: 0.24, coat: 0.7 }, black: { color: '#2b3236', grain: '#4c575c', rough: 0.22, coat: 0.8 } },
};

const FILES = 'abcdefgh';
const KEPT = { willReadFrequently: true }; // keeps a drawing in ordinary memory: a crash of the graphics chip wipes what it holds
const BOARD_H = 0.42, RIM = 0.55;
export const squareToWorld = (sq) => ({ x: FILES.indexOf(sq[0]) - 3.5, z: 4.5 - Number(sq[1]) });
const worldToSquare = (x, z) => {
  const f = Math.floor(x + 4), r = Math.floor(4 - z);
  return f < 0 || f > 7 || r < 0 || r > 7 ? null : FILES[f] + (r + 1);
};

function seeded(seed) { let s = seed; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5 | 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296); }

function paintWood(g, x, y, w, h, base, dark, rand, lines = 60, z = 1) { // z: line scale
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = base; g.fillRect(x, y, w, h);
  const shade = rand() * 0.16 - 0.08;
  g.fillStyle = shade > 0 ? `rgba(255,240,215,${shade})` : `rgba(20,5,0,${-shade})`; g.fillRect(x, y, w, h);
  const wave = rand() * 6, amp = w * (0.02 + rand() * 0.05), bow = (rand() - 0.5) * w * 0.4;
  for (let i = 0; i < lines; i++) {
    const at = x - w * 0.3 + (i / lines) * w * 1.6 + rand() * 5 * z;
    g.strokeStyle = dark; g.globalAlpha = 0.05 + rand() * 0.2; g.lineWidth = (0.6 + rand() * 2.6) * z;
    g.beginPath();
    for (let t = 0; t <= 8; t++) { const v = t / 8; const px = at + Math.sin(wave + v * 3.1) * amp + bow * v * (1 - v) * 4 * 0.3, py = y + v * h; t ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.stroke();
  }
  g.restore();
}

function paintStone(g, x, y, w, h, base, vein, rand) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = base; g.fillRect(x, y, w, h);
  for (let i = 0; i < 9; i++) {
    g.strokeStyle = vein; g.globalAlpha = 0.05 + rand() * 0.14; g.lineWidth = 1 + rand() * 5;
    let px = x + rand() * w, py = y - 10; g.beginPath(); g.moveTo(px, py);
    while (py < y + h + 10) { px += (rand() - 0.42) * w * 0.3; py += h * (0.08 + rand() * 0.14); g.lineTo(px, py); }
    g.stroke();
  }
  g.restore();
}

export class Stage {
  // geo: the piece shapes. light: ready-made reflections, or none to work them out here. lite: a lighter picture for phones.
  // simple: paint the board from pictures (painter.js) instead of using the 3D chip. It also happens by itself when that chip gives up.
  constructor(canvas, { geo, light, set = 'classic', reducedMotion = false, lite = false, simple = false } = {}) {
    this.canvas = canvas; this.geo = geo; this.light = light; this.lite = lite;
    this.sharp = 2; this.pace = []; this.cold = true; this.losses = 0; this.art = { made: 0 };
    this.slow = reducedMotion ? 0.001 : 1;
    this.scene = new THREE.Scene(); if (!simple) this.#chip(); if (!this.renderer) this.#paint();
    this.scene.environmentIntensity = 0.5; this.#reflections();

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.5, 120);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enablePan: false, enableDamping: true, dampingFactor: 0.12, minDistance: 6, maxDistance: 60, minPolarAngle: 0, maxPolarAngle: 1.42 });
    this.controls.target.set(0, -0.1, 0);
    this.controls.addEventListener('change', () => { this.dirty = true; });

    const key = new THREE.DirectionalLight('#fff0dc', 3.1);
    key.position.set(-6.5, 12, 5.5); key.castShadow = true;
    key.shadow.mapSize.setScalar(lite ? 1024 : 2048); key.shadow.radius = 5; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 2, far: 30 });
    const rim = new THREE.DirectionalLight('#9fd6da', 1.1); rim.position.set(7, 6, -9);
    this.scene.add(key, rim);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.42 }));
    floor.position.y = -BOARD_H - 0.02; floor.receiveShadow = true; this.scene.add(floor);

    this.proxy = Object.fromEntries(Object.entries(HEIGHT).map(([k, h]) => [k, new THREE.LatheGeometry([[0, 0], [0.36, 0], [0.35, 0.16], [0.2, 0.42], [k === 'n' ? 0.3 : 0.18, h * 0.62], [k === 'p' ? 0.2 : 0.25, h * 0.84], [0.12, h], [0, h]].map(([x, y]) => new THREE.Vector2(x, y)), 12)]));
    this.board = new THREE.Group(); this.scene.add(this.board);
    this.pieces = new THREE.Group(); this.scene.add(this.pieces);
    this.marks = new THREE.Group(); this.scene.add(this.marks);
    this.actors = []; this.tweens = new Set(); this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.side = 'w'; this.view = 'angle'; this.badges = new Map();
    this.flatMats = Object.fromEntries([...'wb'].flatMap((c) => [...'prnbqk'].map((k) => [c + k, new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false })])));
    this.#marksSetup();
    this.useSet(set);
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.last = performance.now();
    const turn = (t) => { requestAnimationFrame(turn); this.#frame(t); }; requestAnimationFrame(turn);
  }

  // ---- 3D chip or painted -------------------------------------------------
  #chip() {
    try { this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true }); } catch { this.refused = true; return; }
    const r = this.renderer; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false; // see draw()
    this.canvas.addEventListener('webglcontextlost', () => this.#lost()); this.canvas.addEventListener('webglcontextrestored', () => this.#regained());
  }
  // A phone takes the 3D chip away when it runs short, or crashes it. Browsers give it back once, but a second crash soon after shuts the page
  // out for good. So the painted board steps in at once, and stays if 3D does not come back or fails again.
  #lost() {
    this.losses++; this.#paint(); this.onLost?.(); clearTimeout(this.giveUp);
    const wait = () => { this.giveUp = setTimeout(() => { if (this.painter && this.renderer && !this.stay) this.#settle(); }, 6000); };
    if (this.losses > 1) this.#settle(); else if (document.visibilityState === 'visible') wait(); else document.addEventListener('visibilitychange', wait, { once: true });
  }
  #regained() { this.#reflections(); if (this.stay) return; clearTimeout(this.giveUp); this.#unpaint(); }
  #settle() { this.stay = true; this.onSettled?.(); }
  #paint() { if (this.painter) return; this.painter = new Painter(this.canvas); this.canvas.style.opacity = 0; this.fits = null; if (this.camera) this.resize(); this.moved = this.dirty = true; } // the 3D canvas stays underneath to feel the fingers
  #unpaint() { this.painter?.remove(); this.painter = null; this.canvas.style.opacity = ''; this.fits = null; this.resize(); this.moved = this.dirty = true; }
  // From the options. Says whether it could be done without loading the page again.
  simple(on) { if (on) { this.stay = true; this.#paint(); return true; } if (!this.renderer || this.renderer.getContext().isContextLost()) return false; this.stay = false; this.losses = 0; this.#unpaint(); return true; }

  // ---- Look -------------------------------------------------------------
  #reflections() { if (!this.renderer) return; if (this.light) { this.scene.environment = this.light; return; } const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); }
  useSet(name) {
    const S = (this.set = SETS[name] ?? SETS.classic);
    this.board.children.forEach((m) => { m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); }); this.board.clear();
    Object.values(this.mats ?? {}).forEach((m) => { m.map.dispose(); m.dispose(); });
    const N = this.lite ? 1024 : 2048, U = N / 8, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d', KEPT), rand = seeded(11);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const light = (x + y) % 2 === 0, base = light ? S.light : S.dark;
      if (S.wood) paintWood(g, x * U, y * U, U, U, base, light ? '#7d4f22' : '#220c05', rand, 60, N / 2048);
      else if (S.veins) paintStone(g, x * U, y * U, U, U, base, light ? '#8d8a84' : '#dfe6e8', rand);
      else { g.fillStyle = base; g.fillRect(x * U, y * U, U, U); }
    }
    this.art = { ...this.art, top: c, color: S.frame, full: 8 + RIM * 2, deep: BOARD_H };
    const top = new THREE.Mesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2),
      this.#surface({ map: this.#texture(c), roughness: S.wood ? 0.48 : S.veins ? 0.28 : 0.72, clearcoat: S.wood ? 0.35 : S.veins ? 0.6 : 0, clearcoatRoughness: 0.3 }));
    top.receiveShadow = true;

    const full = 8 + RIM * 2;
    const trim = (this.trim = new THREE.Mesh(new THREE.PlaneGeometry(full - 0.06, full - 0.06).rotateX(-Math.PI / 2), this.#surface({ roughness: 0.45, clearcoat: S.wood || S.veins ? 0.4 : 0, clearcoatRoughness: 0.35 })));
    trim.position.y = -0.004; trim.receiveShadow = true; this.label();
    const slab = new THREE.Mesh(new RoundedBoxGeometry(full, BOARD_H, full, 5, 0.05), this.#surface({ color: S.frame, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.35 }));
    slab.position.y = -BOARD_H / 2 - 0.006; slab.castShadow = slab.receiveShadow = true;
    this.board.add(slab, trim, top);

    const mat = (p, seed) => {
      const P = this.lite ? 256 : 512, w = document.createElement('canvas'); w.width = w.height = P;
      const q = w.getContext('2d', KEPT), rr = seeded(seed);
      if (S.veins) paintStone(q, 0, 0, P, P, '#ffffff', '#7b7b7b', rr); else paintWood(q, 0, 0, P, P, '#ffffff', S.wood ? '#5a3a1a' : '#bbbbbb', rr, this.lite ? 60 : 90, P / 512);
      return this.#surface({ color: p.color, map: this.#texture(w, true), roughness: p.rough, clearcoat: p.coat, clearcoatRoughness: 0.28 });
    };
    this.mats = { w: mat(S.white, 21), b: mat(S.black, 34) };
    this.actors.forEach((a) => { a.mesh.material = this.mats[a.color]; });
    this.pictures = this.#pictures(name in SETS ? name : 'classic'); this.pictures.catch(() => {}); this.moved = this.dirty = true;
  }

  // Lacquer needs a second layer of light, which is costly, so the light picture uses a slightly glossier plain surface.
  #surface({ clearcoat, clearcoatRoughness, ...m }) {
    return this.lite ? new THREE.MeshStandardMaterial({ ...m, roughness: m.roughness * (1 - clearcoat * 0.3) }) : new THREE.MeshPhysicalMaterial({ ...m, clearcoat, clearcoatRoughness });
  }
  #texture(canvas, repeat) {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(this.lite ? 4 : 12, this.renderer?.capabilities.getMaxAnisotropy() ?? 1);
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  // The frame, with its letters and numbers. Painted again once the font has arrived.
  label() {
    const S = this.set, M = this.lite ? 1024 : 2048, rim = RIM, k = M / (8 + rim * 2), f = document.createElement('canvas'); f.width = f.height = M;
    const h = f.getContext('2d', KEPT), z = M / 2048;
    if (S.wood) paintWood(h, 0, 0, M, M, S.frame, '#160603', seeded(5), 240, z); else if (S.veins) paintStone(h, 0, 0, M, M, S.frame, '#8b989d', seeded(5)); else { h.fillStyle = S.frame; h.fillRect(0, 0, M, M); }
    h.strokeStyle = S.ink; h.lineWidth = 5 * z; h.globalAlpha = 0.7; h.strokeRect((rim - 0.07) * k, (rim - 0.07) * k, 8.14 * k, 8.14 * k); h.globalAlpha = 1;
    h.fillStyle = S.ink; h.font = `600 ${0.26 * k}px "Instrument Sans", system-ui, sans-serif`; h.textAlign = 'center'; h.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      const a = (rim + i + 0.5) * k, e = (rim * 0.46) * k, o = M - e;
      h.fillText(FILES[i], a, o); h.fillText(String(8 - i), e, a);
      for (const [t, x, y] of [[FILES[i], a, e], [String(8 - i), o, a]]) { h.save(); h.translate(x, y); h.rotate(Math.PI); h.fillText(t, 0, 0); h.restore(); }
    }
    this.art = { ...this.art, frame: f, made: this.art.made + 1 };
    this.trim.material.map?.dispose(); this.trim.material.map = this.#texture(f); this.trim.material.needsUpdate = true; this.dirty = true;
  }

  #marksSetup() {
    const flat = (geo, color, opacity, y) => {
      const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }));
      m.position.y = y; m.visible = false; m.renderOrder = 1; this.marks.add(m); return m;
    };
    const tile = () => new THREE.PlaneGeometry(1, 1);
    this.m = {
      from: flat(tile(), '#f2c14e', 0.42, 0.004), to: flat(tile(), '#f2c14e', 0.52, 0.004), selected: flat(tile(), '#35c2b0', 0.55, 0.006),
      check: flat(new THREE.CircleGeometry(0.5, 40), '#e5312b', 0.72, 0.008), hover: flat(new THREE.RingGeometry(0.4, 0.46, 48), '#ffffff', 0.9, 0.012),
      dots: Array.from({ length: 28 }, () => flat(new THREE.CircleGeometry(0.15, 28), '#0c4a45', 0.72, 0.01)),
      rings: Array.from({ length: 16 }, () => flat(new THREE.RingGeometry(0.4, 0.485, 44), '#e0503c', 0.85, 0.01)),
    };
    const s = new THREE.Shape(); this.arrowShape = s;
    this.arrow = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#35c2b0', transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, toneMapped: false }));
    this.arrow.visible = false; this.arrow.renderOrder = 6; this.marks.add(this.arrow);
    const blank = document.createElement('canvas'); blank.width = blank.height = 4; // a picture from the start, so the first rating needs no new graphics program
    this.badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.#texture(blank), transparent: true, depthTest: false, toneMapped: false }));
    this.badge.visible = false; this.badge.renderOrder = 10; this.badge.center.set(-0.05, 0.45); this.scene.add(this.badge);
  }

  #put(mesh, sq) { mesh.visible = Boolean(sq); if (sq) { const p = squareToWorld(sq); mesh.position.x = p.x; mesh.position.z = p.z; } this.dirty = true; }

  mark({ from, to, color = '#f2c14e', check }) {
    this.#put(this.m.from, from); this.#put(this.m.to, to); this.#put(this.m.check, check);
    this.m.from.material.color.set(color); this.m.to.material.color.set(color);
  }
  select(sq, targets = []) {
    this.#put(this.m.selected, sq);
    const quiet = targets.filter((t) => !t.capture), takes = targets.filter((t) => t.capture);
    this.m.dots.forEach((d, i) => this.#put(d, quiet[i]?.to)); this.m.rings.forEach((d, i) => this.#put(d, takes[i]?.to));
  }
  hover(sq, big = false) { if (this.hoverSq !== sq) { this.m.hover.scale.setScalar(big ? 2 : 1); // big: shows around a finger
    this.hoverSq = sq; this.#put(this.m.hover, sq); } }

  hint(from, to) {
    this.arrow.visible = Boolean(from && to); this.dirty = true;
    if (!this.arrow.visible) return;
    const a = squareToWorld(from), b = squareToWorld(to), len = Math.hypot(b.x - a.x, b.z - a.z) - 0.12, w = 0.085, s = new THREE.Shape();
    s.moveTo(0.18, -w); s.lineTo(len - 0.38, -w); s.lineTo(len - 0.38, -0.23); s.lineTo(len, 0); s.lineTo(len - 0.38, 0.23); s.lineTo(len - 0.38, w); s.lineTo(0.18, w); s.closePath();
    this.arrow.geometry.dispose(); this.arrow.geometry = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
    this.arrow.position.set(a.x, 0.02, a.z); this.arrow.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
  }

  // The rating disc that pops up over the piece that just moved.
  showBadge(sq, rating) {
    this.badge.visible = Boolean(sq && rating); this.dirty = true;
    if (!this.badge.visible) { this.badgeAt = null; return; }
    const key = `${sq}${rating.label}${this.flat}`;
    if (!this.badges.has(rating.label)) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d', KEPT);
      g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 8; g.shadowOffsetY = 3; g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 62, 52, 0, 7); g.fill();
      g.shadowColor = 'transparent'; g.fillStyle = rating.color; g.beginPath(); g.arc(64, 62, 46, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.font = `700 ${rating.glyph.length > 1 ? 50 : 60}px "Instrument Sans", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(rating.glyph, 64, 66);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; this.badges.set(rating.label, t);
    }
    this.badge.material.map = this.badges.get(rating.label);
    const p = squareToWorld(sq), actor = this.actors.find((a) => a.slot === sq), size = this.flat ? 0.4 : 0.62;
    this.flat ? this.badge.center.set(-0.12, -0.12) : this.badge.center.set(-0.05, 0.45);
    this.badge.position.set(p.x, (actor && !this.flat ? HEIGHT[actor.type] : 0.35) + 0.05, p.z);
    if (this.badgeAt !== key) { this.badgeAt = key; this.badge.scale.setScalar(0.01); this.#tween({ time: 320, step: (t) => this.badge.scale.setScalar(size * (1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2) || 0.01) }); }
  }

  // ---- Pieces -----------------------------------------------------------
  #slot(slot) {
    if (slot.length === 2) { const p = squareToWorld(slot); return { x: p.x, y: 0, z: p.z, s: 1 }; }
    // Taken pieces stand beside the board, next to the player who took them.
    const color = slot[1], i = Number(slot.slice(2)), col = Math.floor(i / 8), row = i % 8, dir = color === 'b' ? 1 : -1;
    return { x: dir * (4.98 + col * 0.56), y: -BOARD_H, z: dir * (3.9 - row * 0.62), s: 0.66 };
  }

  #spawn(t) {
    const mesh = new THREE.Mesh(this.geo[t.type], this.mats[t.color]);
    mesh.castShadow = mesh.receiveShadow = true;
    const hit = new THREE.Mesh(this.proxy[t.type], Stage.ghost); hit.layers.set(1); mesh.add(hit);
    if (t.color === 'b') mesh.rotation.y = Math.PI;
    if (t.type === 'n') mesh.rotation.y = this.#facing(t);
    const card = new THREE.Mesh(Stage.card, this.flatMats[t.color + t.type]); card.position.y = 0.05; card.renderOrder = 3; mesh.add(card);
    const a = { mesh, hit, card, type: t.type, color: t.color, slot: t.slot };
    const p = this.#slot(t.slot); mesh.position.set(p.x, p.y, p.z); mesh.scale.setScalar(p.s);
    this.pieces.add(mesh); this.actors.push(a); this.#dress(a);
    return a;
  }
  // The knight is modelled facing +x; turn it to look across the board, slightly aside.
  #facing(t) { return t.color === 'w' ? Math.PI / 2 - 0.95 : -Math.PI / 2 - 0.95; }

  #retype(a, type) {
    a.type = type; a.mesh.geometry = this.geo[type]; a.hit.geometry = this.proxy[type];
    a.mesh.rotation.y = type === 'n' ? this.#facing(a) : a.color === 'b' ? Math.PI : 0; this.#dress(a);
  }

  // squares: { e4: {type,color}, ... }  taken: [{type,color}]  last: { from, to }
  sync(squares, taken, last, { instant = false } = {}) {
    const want = Object.entries(squares).map(([slot, p]) => ({ slot, ...p }));
    const n = { w: 0, b: 0 };
    taken.forEach((p) => want.push({ slot: `t${p.color}${n[p.color]++}`, ...p }));
    const free = new Set(this.actors), pairs = [];
    const claim = (t, a) => { free.delete(a); pairs.push([t, a]); t.done = true; };
    const same = (t, a) => a.type === t.type && a.color === t.color;
    if (last) {
      const mover = this.actors.find((a) => a.slot === last.from), t = want.find((w) => w.slot === last.to);
      if (mover && t && mover.color === t.color && !squares[last.from]) claim(t, mover);
    }
    for (const t of want) if (!t.done) { const a = [...free].find((x) => x.slot === t.slot && same(t, x)); if (a) claim(t, a); }
    for (const pass of [same, (t, a) => a.color === t.color]) for (const t of want) {
      if (t.done) continue;
      const p = this.#slot(t.slot);
      const a = [...free].filter((x) => pass(t, x)).sort((q, r) => Math.hypot(q.mesh.position.x - p.x, q.mesh.position.z - p.z) - Math.hypot(r.mesh.position.x - p.x, r.mesh.position.z - p.z))[0];
      if (a) claim(t, a);
    }
    free.forEach((a) => { this.pieces.remove(a.mesh); this.actors.splice(this.actors.indexOf(a), 1); });
    for (const t of want) if (!t.done) this.#spawn(t);
    for (const [t, a] of pairs) {
      const wasTray = a.slot.length > 2, moved = a.slot !== t.slot || a.held;
      a.slot = t.slot; a.held = false;
      if (moved || instant) this.#travel(a, t, { instant, taken: t.slot.length > 2 && !wasTray });
      else if (a.type !== t.type) this.#retype(a, t.type);
    }
    this.moved = this.dirty = true;
  }

  #travel(a, t, { instant, taken }) {
    const to = this.#slot(t.slot), from = a.mesh.position.clone(), s0 = a.mesh.scale.x;
    a.tween?.cancel();
    const end = () => { a.mesh.position.set(to.x, to.y, to.z); a.mesh.scale.setScalar(to.s); if (a.type !== t.type) this.#retype(a, t.type); };
    if (instant) { end(); return; }
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    const lift = taken ? 1.5 : from.y > 0.3 ? 0 : a.type === 'n' ? 1.35 : dist > 0.01 ? 0.14 : 0;
    a.tween = this.#tween({ moves: true,
      time: taken ? 520 : 240 + Math.min(260, dist * 45), delay: taken ? 170 : 0, done: end,
      step: (k) => {
        const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
        a.mesh.position.set(mix(from.x, to.x, e), mix(from.y, to.y, e) + Math.sin(Math.PI * e) * lift, mix(from.z, to.z, e));
        a.mesh.scale.setScalar(mix(s0, to.s, e));
      },
    });
  }

  #tween({ time, delay = 0, step, done, moves = false }) {
    const t = { moves, left: time * this.slow, time: time * this.slow, delay: delay * this.slow, step, done, cancel: () => this.tweens.delete(t) };
    this.tweens.add(t); return t;
  }

  // Carry a piece while it is held by the mouse or a pinch.
  hold(sq, point) {
    const a = this.actors.find((x) => x.slot === sq); if (!a) return;
    a.tween?.cancel(); a.held = true;
    a.goal = { x: Math.max(-5.4, Math.min(5.4, point.x)), z: Math.max(-5.4, Math.min(5.4, point.z)) };
    this.held = a; this.dirty = true;
  }
  letGo() {
    const a = this.held; this.held = null; if (!a) return;
    a.held = false; a.goal = null; this.#travel(a, { slot: a.slot, type: a.type }, {});
  }
  // After a legal drop the next sync carries the piece the last few centimetres.
  handOver() { if (this.held) { this.held.goal = null; this.held = null; } }

  // ---- Aim --------------------------------------------------------------
  // x, y in page pixels. Returns the square under the board surface and the piece in front of it.
  aim(clientX, clientY, height = 0) {
    const b = this.canvas.getBoundingClientRect();
    const p = new THREE.Vector2(((clientX - b.left) / b.width) * 2 - 1, -((clientY - b.top) / b.height) * 2 + 1);
    this.ray.setFromCamera(p, this.camera); this.ray.layers.set(1);
    const hits = this.ray.intersectObjects(this.actors.filter((a) => a.slot.length === 2 && a !== this.held).map((a) => a.hit), false);
    this.plane.constant = -height;
    const w = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    const pieces = [...new Set(hits.map((h) => this.actors.find((a) => a.hit === h.object)?.slot).filter(Boolean))];
    return {
      square: w ? worldToSquare(w.x, w.z) : null, point: w ? { x: w.x, z: w.z } : null,
      piece: pieces[0] ?? null, pieces, // every piece under the pointer, nearest first
    };
  }
  screenOf(sq, height = 0) {
    const p = squareToWorld(sq), b = this.canvas.getBoundingClientRect(), v = new THREE.Vector3(p.x, height, p.z).project(this.camera);
    return { x: b.left + ((v.x + 1) / 2) * b.width, y: b.top + ((1 - v.y) / 2) * b.height };
  }

  // ---- Camera -----------------------------------------------------------
  look(side = this.side, view = this.view, { instant = false } = {}) {
    this.side = side; this.view = view;
    const polar = view === 'top' ? 0.0001 : 0.68, az = side === 'w' ? 0 : Math.PI;
    const now = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    const top = view === 'top', h = this.canvas.clientHeight || 1, w = this.canvas.clientWidth || 1, below = w > innerWidth * 0.95 ? 38 : 14;
    // Leave room for the buttons above the board where they would cover it. On a phone held sideways they stand beside it.
    const beside = h < 480 && w > h * 1.05, tight = !beside && (top || w < 900);
    if (tight) this.camera.setViewOffset(w, h, 0, -(66 - below) / 2, w, h); else this.camera.clearViewOffset();
    this.controls.enableRotate = !top; if (!top || this.flat) this.#flatten(top);
    const radius = this.#fit(polar, az, tight ? 1 - 132 / h : 0.93, tight ? 2 * below / h - 1 : -0.955);
    let from = now.theta, turn = az - from; turn = Math.atan2(Math.sin(turn), Math.cos(turn)) || 0;
    const put = (k) => {
      const s = new THREE.Spherical(mix(now.radius, radius, k), mix(now.phi, polar, k), from + turn * k).makeSafe();
      this.camera.position.setFromSpherical(s).add(this.controls.target); this.camera.lookAt(this.controls.target); this.dirty = true;
    };
    this.camTween?.cancel();
    if (instant) put(1); else this.camTween = this.#tween({ time: 750, step: (k) => put(k * k * (3 - 2 * k)), done: () => { put(1); if (top) { this.#flatten(true); this.onView?.(); } } });
    if (instant && top) this.#flatten(true);
  }
  // Turn the view by hand (closed fist).
  orbit(dx, dy) {
    if (this.view === 'top') return;
    const s = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    s.theta -= dx; s.phi = Math.min(1.42, Math.max(0.02, s.phi - dy));
    this.camera.position.setFromSpherical(s).add(this.controls.target); this.camera.lookAt(this.controls.target); this.dirty = true;
  }

  // Ready-made pictures of the pieces, for the top view, the promotion choice and the painted board.
  async #pictures(name) {
    const sheet = await loadLook(name); if (SETS[name] !== this.set) return; this.sheet = sheet;
    this.faces = Object.fromEntries(KINDS.map((key) => {
      const c = document.createElement('canvas'); c.width = c.height = FACE; c.getContext('2d', KEPT).drawImage(sheet, ...faceAt(key), 0, 0, FACE, FACE);
      const mat = this.flatMats[key]; mat.map?.dispose(); mat.map = this.#texture(c); mat.needsUpdate = true; return [key, c];
    }));
    this.moved = this.dirty = true;
  }
  async face(key) { await this.pictures.catch(() => {}); return this.faces?.[key].toDataURL() ?? ''; }

  // Seen from straight above, turned pieces all look like discs, so the top view shows their pictures.
  #flatten(on) { this.flat = on; this.actors.forEach((a) => this.#dress(a)); this.moved = this.dirty = true; }
  #dress(a) {
    a.card.material = this.flatMats[a.color + a.type]; a.card.visible = Boolean(this.flat); a.card.rotation.y = -a.mesh.rotation.y + (this.side === 'b' ? Math.PI : 0);
    this.flat ? a.mesh.layers.disable(0) : a.mesh.layers.enable(0);
  }

  // Nearest distance at which the board, its pieces and the trays all fit the frame.
  #fit(polar, az, high, low) {
    const cam = this.camera.clone(), t = this.controls.target, wide = this.camera.aspect > 1.05, pts = [];
    const box = (X, Z, low, high) => { for (const x of [-X, X]) for (const z of [-Z, Z]) for (const y of [low, high]) pts.push(new THREE.Vector3(x, y, z)); };
    box(4.55, 4.55, -BOARD_H, 0); if (polar > 0.1) box(3.8, 3.8, 0, 1.6); if (wide) box(5.8, 4.1, -BOARD_H, 0.4);
    let lo = 6, hi = 60;
    for (let i = 0; i < 26; i++) {
      const d = (lo + hi) / 2;
      cam.position.setFromSphericalCoords(d, Math.max(polar, 0.0001), az).add(t); cam.lookAt(t); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      const ok = pts.every((p) => { const v = p.clone().project(cam); return Math.abs(v.x) < 0.965 && v.y < high && v.y > low; });
      ok ? (hi = d) : (lo = d);
    }
    return hi;
  }

  resize() {
    const el = this.canvas.parentElement, w = el.clientWidth, h = el.clientHeight, ratio = Math.min(devicePixelRatio, this.sharp), key = [w, h, ratio].join(); if (!w || !h || key === this.fits) return;
    this.fits = key; this.ratio = ratio; if (this.painter) this.painter.size(w, h, ratio); else { this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false); }
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.look(this.side, this.view, { instant: true });
  }
  // Changes how fine the picture is, without touching the view.
  #sharpness() {
    const el = this.canvas.parentElement, w = el.clientWidth, h = el.clientHeight, ratio = (this.ratio = Math.min(devicePixelRatio, this.sharp)); this.fits = [w, h, ratio].join();
    if (this.painter) this.painter.size(w, h, ratio); else { this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false); }
  }

  #frame(t) {
    const dt = Math.min(64, t - this.last); this.last = t;
    for (const tw of [...this.tweens]) {
      this.dirty = true; this.moved ||= tw.moves;
      if (tw.delay > 0) { tw.delay -= dt; continue; }
      tw.left -= dt;
      if (tw.left <= 0) { this.tweens.delete(tw); tw.step(1); tw.done?.(); } else tw.step(1 - tw.left / tw.time);
    }
    const a = this.held;
    if (a?.goal) {
      const k = 1 - Math.exp(-dt / 38), p = a.mesh.position;
      p.x = mix(p.x, a.goal.x, k); p.z = mix(p.z, a.goal.z, k); p.y = mix(p.y, 0.55, k); this.moved = this.dirty = true;
    }
    if (!this.camTween || !this.tweens.has(this.camTween)) this.controls.update();
    if (this.lite || this.painter) this.#keepPace(dt);
    if (this.dirty && !this.cold) this.draw();
  }

  // Lets the graphics chip get ready in the background, so the page answers while it does. Nothing is drawn before that.
  async #prepare(scene, camera) { await Promise.race([this.renderer.compileAsync(scene, camera), new Promise((r) => setTimeout(r, 5000))]).catch(() => {}); }
  async warmUp() {
    if (!this.painter) await Promise.race([this.#prepare(this.scene, this.camera), new Promise((r) => this.canvas.addEventListener('webglcontextlost', r, { once: true }))]);
    if (this.painter) await this.pictures; this.cold = false; this.moved = true; this.draw();
  }

  // Shadows only change when a piece does, so turning the board or showing a mark leaves them alone.
  draw() { this.dirty = false; if (this.painter) { this.moved = false; this.painter.draw(this); return; } this.renderer.shadowMap.needsUpdate = Boolean(this.moved); this.moved = false; this.renderer.render(this.scene, this.camera); }

  // When a phone cannot keep up while something moves, draw fewer pixels.
  #keepPace(dt) {
    if (!this.dirty || !this.wasDirty) { this.wasDirty = this.dirty; return; }
    this.pace.push(dt); if (this.pace.length < (dt > 45 ? 8 : 24)) return;
    const usual = this.pace.sort((a, b) => a - b)[this.pace.length >> 1]; this.pace = [];
    if (usual < 24 || this.busy || this.ratio <= 1) return;
    this.sharp = this.ratio > 1.5 ? 1.5 : this.ratio > 1.25 ? 1.25 : 1; this.#sharpness(); this.dirty = true;
  }
}
Stage.ghost = new THREE.MeshBasicMaterial();
Stage.card = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const mix = (a, b, t) => a + (b - a) * t;
