/*
 * Serves the app locally with the same security headers as production (vercel.json),
 * so CSP problems show up before a deploy.
 *   node tests/serve.mjs [port]      → http://localhost:8765
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.argv[2]) || 8765;
const headers = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8')).headers[0].headers;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = normalize(join(root, path === '/' ? 'index.html' : path));
  headers.forEach(h => { if (h.key !== 'Strict-Transport-Security') res.setHeader(h.key, h.value); });
  if (!file.startsWith(root.endsWith(sep) ? root : root + sep) || /[\/](\.|node_modules|tests)/.test(file.slice(root.length))) {
    res.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, () => console.log(`Vertex on http://localhost:${port} (production headers)`));
