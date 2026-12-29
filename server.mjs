// A small static file server. By default only this computer can reach it.
//   node server.mjs           http://localhost:5178
//   node server.mjs --lan     other devices on your Wi-Fi can open it too
//   node server.mjs --open    opens the browser when ready
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { relay } from './lib/relay.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const LOGS = path.join(path.dirname(ROOT), 'logs');
const lan = process.argv.includes('--lan');
let port = Number(process.env.PORT) || 5178;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/hand-log') { await keepHandLog(req, res); return; }
    if (req.url.startsWith('/api/relay?')) { await passOn(req, res); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    let name = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (name.endsWith('/')) name += 'index.html';
    const file = path.join(ROOT, path.normalize(name));
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    const tag = `"${info.size}-${Math.floor(info.mtimeMs)}"`;
    const head = { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: tag };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head).end(); return; }
    res.writeHead(200, { ...head, 'Content-Length': info.size });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); }
});

// The game's own page, on this computer, can add lines about hand play (numbers and events, no pictures) to logs/hand.jsonl.
async function keepHandLog(req, res) {
  const here = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress), own = /^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host ?? '') && req.headers.origin === `http://${req.headers.host}`;
  if (!here || !own) { res.writeHead(403).end(); return; }
  const parts = []; let size = 0; for await (const part of req) { size += part.length; if (size > 256 * 1024) { res.writeHead(413, { Connection: 'close' }).end(); return; } parts.push(part); }
  const lines = Buffer.concat(parts).toString('utf8').split('\n').filter((l) => { try { return l && typeof JSON.parse(l).what === 'string'; } catch { return false; } });
  const file = path.join(LOGS, 'hand.jsonl'); await mkdir(LOGS, { recursive: true });
  if ((await stat(file).catch(() => null))?.size > 4e6) await rename(file, path.join(LOGS, 'hand-older.jsonl')); // never more than about 8 MB
  if (lines.length) await appendFile(file, lines.join('\n') + '\n'); res.writeHead(204).end();
}

// The same relay for online play as on the web. Here one copy of the server sees everything, so it needs no other store.
const store = { get: async () => null, set: async () => {} };
async function passOn(req, res) {
  const gone = new AbortController(), parts = []; res.on('close', () => gone.abort()); let size = 0;
  for await (const part of req) { size += part.length; if (size > 128 * 1024) { res.writeHead(413, { Connection: 'close' }).end(); return; } parts.push(part); }
  const out = await relay(new Request(`http://localhost${req.url}`, { method: req.method, signal: gone.signal, ...(req.method === 'POST' && { body: Buffer.concat(parts) }) }), store);
  res.writeHead(out.status, Object.fromEntries(out.headers)).end(await out.text());
}

const listen = () => server.listen(port, lan ? '0.0.0.0' : '127.0.0.1');
let tries = 0;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && !process.env.PORT && tries++ < 10) { port++; listen(); return; }
  console.error(e.message); process.exit(1);
});
server.on('listening', () => {
  const url = `http://localhost:${port}`;
  console.log(`\nPinch Chess is running at ${url}`);
  if (lan) {
    for (const list of Object.values(networkInterfaces())) for (const n of list ?? []) {
      if (n.family === 'IPv4' && !n.internal) console.log(`On the same Wi-Fi, open http://${n.address}:${port}`);
    }
    console.log('Hand control needs the camera, which browsers only allow on the computer running this window.');
  }
  console.log('Keep this window open while you play. Press Ctrl+C to stop.\n');
  if (process.argv.includes('--open')) {
    const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  }
});
listen();
