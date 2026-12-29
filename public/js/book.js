// Opening names, looked up by position so move order does not matter.
let data = null;

export async function loadBook(load = async () => (await fetch(new URL('../data/openings.json', import.meta.url))).json()) {
  data ??= await load();
  return data;
}

export function openingAt(fen) {
  if (!data) return null;
  const i = data.positions[fen.split(' ').slice(0, 3).join(' ')];
  if (i === undefined) return null;
  const [eco, name] = data.names[i].split('|');
  return { eco, name };
}
