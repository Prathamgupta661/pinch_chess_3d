// Draws the board without the 3D chip, for phones whose graphics give up. It uses the same camera, places and marks as scene.js,
// real wood from the same textures, and ready-made pictures of the pieces (look.js).
import { Vector3 } from 'three';
import { HEIGHT } from './pieces.js';
import { CELL, FACE, TILT, faceAt, seatAt } from './look.js';

const plain = { willReadFrequently: true }; // drawn by the processor, so trouble with the graphics chip cannot reach it
const LEAN = [6.5 / 12, -5.5 / 12]; // how far a shadow falls to the right and away, for each unit of height

export class Painter {
  constructor(under) {
    this.canvas = document.createElement('canvas'); this.canvas.className = 'painted'; under.after(this.canvas); this.g = this.canvas.getContext('2d', plain);
    this.under = document.createElement('canvas'); this.u = this.under.getContext('2d', plain); // the empty board, kept while the view stands still
    this.blob = document.createElement('canvas'); this.blob.width = this.blob.height = 64; const b = this.blob.getContext('2d', plain), s = b.createRadialGradient(32, 32, 0, 32, 32, 32);
    s.addColorStop(0, 'rgba(24,6,0,.62)'); s.addColorStop(0.55, 'rgba(24,6,0,.4)'); s.addColorStop(1, 'rgba(24,6,0,0)'); b.fillStyle = s; b.fillRect(0, 0, 64, 64);
  }
  remove() { this.canvas.remove(); }
  size(w, h, ratio) { this.w = Math.round(w * ratio); this.h = Math.round(h * ratio); for (const c of [this.canvas, this.under]) { c.width = this.w; c.height = this.h; } this.seen = null; }

  draw(stage) {
    if (!this.w) return; const { g, w, h } = this, cam = stage.camera; stage.scene.updateMatrixWorld(); cam.updateMatrixWorld();
    const M = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).elements;
    const P = (x, y, z) => { const k = M[3] * x + M[7] * y + M[11] * z + M[15]; return [((M[0] * x + M[4] * y + M[8] * z + M[12]) / k + 1) * 0.5 * w, (1 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / k) * 0.5 * h, k]; };
    const unit = (k) => (cam.projectionMatrix.elements[5] * h) / 2 / k; // pixels per square, at depth k
    const seen = `${M.map((v) => v.toFixed(4)).join()} ${stage.art.made}`;
    if (seen !== this.seen) { this.seen = seen; this.#board(stage, P, unit); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, w, h); g.drawImage(this.under, 0, 0);
    for (const m of stage.marks.children) if (m.visible && m !== stage.arrow) this.#mark(m, P);

    const list = stage.actors.map((a) => { const p = a.mesh.position; return { a, p, foot: P(p.x, p.y, p.z), s: a.mesh.scale.x }; }).sort((q, r) => r.foot[2] - q.foot[2]);
    if (!stage.flat) for (const { a, p, s } of list) this.#shadow(p, HEIGHT[a.type] * s, s, a.slot.length > 2 ? p.y : 0, P);
    if (stage.sheet) for (const q of list) stage.flat ? this.#face(stage, q, unit) : this.#piece(stage, q, P, unit);
    if (stage.arrow.visible) this.#mark(stage.arrow, P);
    this.#badge(stage, P, unit); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
  }

  // One flat piece of a picture, laid on the board. Small enough pieces hide that this has no perspective of its own.
  #lay(g, img, [sx, sy, sw, sh], a, b, c, d) { // corners: a top left, b top right, c bottom left, d bottom right
    const ux = (b[0] + d[0] - a[0] - c[0]) / 2, uy = (b[1] + d[1] - a[1] - c[1]) / 2, vx = (c[0] + d[0] - a[0] - b[0]) / 2, vy = (c[1] + d[1] - a[1] - b[1]) / 2;
    const x = (a[0] + b[0] + c[0] + d[0]) / 4, y = (a[1] + b[1] + c[1] + d[1]) / 4, m = 1.2, ox = Math.max(0, sx - m), oy = Math.max(0, sy - m), ow = Math.min(img.width, sx + sw + m) - ox, oh = Math.min(img.height, sy + sh + m) - oy;
    g.setTransform(ux / sw, uy / sw, vx / sh, vy / sh, x, y); g.drawImage(img, ox, oy, ow, oh, ox - sx - sw / 2, oy - sy - sh / 2, ow, oh);
  }

  #board(stage, P, unit) {
    const g = this.u, { deep, full, top, frame, color } = stage.art, R = full / 2, poly = (...p) => { g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); };
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.w, this.h); g.imageSmoothingQuality = 'medium';
    const under = [[-R, -R], [R, -R], [R, R], [-R, R]].map(([x, z]) => P(x, -deep, z)), u = unit(P(0, 0, 0)[2]), off = P(0.45, -deep, -0.38), o = P(0, -deep, 0);
    g.save(); g.shadowColor = 'rgba(0,12,14,.6)'; g.shadowBlur = u * 0.5; g.shadowOffsetX = off[0] - o[0]; g.shadowOffsetY = off[1] - o[1]; g.fillStyle = color; poly(...under); g.fill(); g.restore();
    const eye = stage.camera.position; // the sides that face the viewer
    for (const [x, z, shade] of [[0, 1, 0.2], [0, -1, 0.3], [1, 0, 0.42], [-1, 0, 0.1]]) if (eye.x * x + eye.z * z > R) {
      const [a, b] = x ? [[x * R, -R], [x * R, R]] : [[-R, z * R], [R, z * R]]; poly(P(a[0], 0, a[1]), P(b[0], 0, b[1]), P(b[0], -deep, b[1]), P(a[0], -deep, a[1])); g.fillStyle = color; g.fill(); g.fillStyle = `rgba(0,0,0,${shade})`; g.fill();
    }
    const tile = (img, half, n) => { const k = img.width / n, e = (2 * half) / n; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = -half + i * e, z = -half + j * e; this.#lay(g, img, [i * k, j * k, k, k], P(x, 0, z), P(x + e, 0, z), P(x, 0, z + e), P(x + e, 0, z + e)); } };
    const edge = [[-R, -R], [R, -R], [R, R], [-R, R]].map(([x, z]) => P(x, 0, z)); g.save(); poly(...edge); g.clip(); tile(frame, R, 14); tile(top, 4, 8);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'color-dodge'; const l = g.createLinearGradient(edge[3][0], edge[3][1], edge[1][0], edge[1][1]); const wood = stage.set.wood; l.addColorStop(0, wood ? 'rgb(42,35,24)' : 'rgb(14,11,4)'); l.addColorStop(1, wood ? 'rgb(28,23,14)' : 'rgb(4,3,0)'); // as bright as the lamps make it in 3D
    g.fillStyle = l; g.fillRect(0, 0, this.w, this.h); g.restore();
  }

  // Any flat shape of the 3D scene: squares, dots, rings and the arrow.
  #mark(m, P) {
    const { g } = this, pos = m.geometry.attributes.position, idx = m.geometry.index, v = new Vector3(), at = []; if (!pos) return;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); at.push(P(v.x, v.y, v.z)); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = m.material.opacity; g.fillStyle = `#${m.material.color.getHexString()}`; g.beginPath();
    for (let i = 0; i < idx.count; i += 3) { const [a, b, c] = [at[idx.getX(i)], at[idx.getX(i + 1)], at[idx.getX(i + 2)]]; g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.closePath(); }
    g.fill();
  }

  #shadow(p, tall, s, ground, P) {
    const { g } = this, up = p.y - ground, long = tall * 0.42, x = p.x + LEAN[0] * (up + long), z = p.z + LEAN[1] * (up + long), n = Math.hypot(...LEAN), dx = LEAN[0] / n, dz = LEAN[1] / n, l = long * n + 0.44 * s, w = 0.42 * s;
    const o = P(x, ground, z), a = P(x + dx * l, ground, z + dz * l), b = P(x - dz * w, ground, z + dx * w); g.globalAlpha = Math.max(0.45, 1 - up * 0.7);
    g.setTransform((a[0] - o[0]) / 32, (a[1] - o[1]) / 32, (b[0] - o[0]) / 32, (b[1] - o[1]) / 32, o[0], o[1]); g.drawImage(this.blob, -32, -32);
  }

  #piece(stage, { a, p, foot, s }, P, unit) {
    const { g } = this, tall = HEIGHT[a.type] * s, head = P(p.x, p.y + tall, p.z), k = (unit(foot[2]) * s) / CELL.unit, ux = head[0] - foot[0], uy = foot[1] - head[1];
    const ky = Math.max(0.6 * k, Math.hypot(ux, uy) / (HEIGHT[a.type] * Math.sin(TILT) * CELL.unit)), turn = Math.atan2(ux, Math.max(1, uy)) * (uy > 1 ? 1 : 0), c = Math.cos(turn), n = Math.sin(turn);
    const across = stage.camera.position.z < 0; g.globalAlpha = 1;
    g.setTransform(c * k, n * k, -n * ky, c * ky, foot[0], foot[1]); g.drawImage(stage.sheet, ...seatAt(a.color + a.type + (across && a.type === 'n' ? '2' : '')), -CELL.x, -CELL.y, CELL.w, CELL.h);
  }
  #face(stage, { a, foot, s }, unit) { const k = (unit(foot[2]) * s) / FACE; this.g.globalAlpha = 1; this.g.setTransform(k, 0, 0, k, foot[0], foot[1]); this.g.drawImage(stage.sheet, ...faceAt(a.color + a.type), -FACE / 2, -FACE / 2, FACE, FACE); }

  #badge({ badge }, P, unit) {
    const img = badge.visible && badge.material.map?.image; if (!img) return; const p = badge.position, at = P(p.x, p.y, p.z), n = badge.scale.x * unit(at[2]);
    this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.globalAlpha = 1; this.g.drawImage(img, at[0] - badge.center.x * n, at[1] - (1 - badge.center.y) * n, n, n);
  }
}
