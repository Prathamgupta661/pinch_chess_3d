// Runs the same Stockfish file under Node, behind the small part of the Worker interface the game uses.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { Engine } from '../public/js/engine.js';
import { loadBook } from '../public/js/book.js';

const file = fileURLToPath(new URL('../public/vendor/stockfish/stockfish-19-lite-single.js', import.meta.url));

export function nodeEngine() {
  return new Engine(() => {
    const p = spawn(process.execPath, [file], { stdio: ['pipe', 'pipe', 'ignore'] });
    const w = { postMessage: (m) => p.stdin.write(m + '\n'), terminate: () => p.kill() };
    let rest = '';
    p.stdout.on('data', (d) => {
      const lines = (rest + d).split(/\r?\n/);
      rest = lines.pop();
      lines.forEach((l) => w.onmessage?.({ data: l }));
    });
    return w;
  });
}
export const useBook = () => loadBook(async () => JSON.parse(readFileSync(new URL('../public/data/openings.json', import.meta.url))));
