// Pictures of the pieces, one sheet for each chess set, made in advance by tools/bake-looks.js.
// First two rows: seen from the front, for the top view and the promotion choice. Below: seen from the player's seat, for painter.js.
export const FACE = 192, CELL = { w: 128, h: 208, unit: 128, x: 64, y: 160 }, TILT = 0.68, ACROSS = 9; // unit: pixels per square; x, y: where the foot stands
export const KINDS = [...'wb'].flatMap((c) => [...'prnbqk'].map((k) => c + k));
export const SEATS = [...KINDS, 'wn2', 'bn2']; // knights look different from the other side of the board
export const SHEET = { w: 1152, h: 2 * FACE + 2 * CELL.h };
export const faceAt = (key) => { const i = KINDS.indexOf(key); return [(i % 6) * FACE, Math.floor(i / 6) * FACE, FACE, FACE]; };
export const seatAt = (key) => { const i = SEATS.indexOf(key); return [(i % ACROSS) * CELL.w, 2 * FACE + Math.floor(i / ACROSS) * CELL.h, CELL.w, CELL.h]; };

export async function loadLook(name) {
  const im = new Image(); im.src = new URL(`../data/look-${name}.webp`, import.meta.url).href;
  try { await im.decode(); } catch { throw new Error('The chess pieces could not be loaded. Check your internet and reload the page.'); }
  return im;
}
