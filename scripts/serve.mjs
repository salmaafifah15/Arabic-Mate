// Server pengembangan lokal: berkas statis + /api/login dan /api/logins (penyimpanan di memori).
// Untuk mencoba Ruang guru: ADMIN_KEY=rahasia123 npm run dev
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHandlers } from '../server/handlers.js';

const root = process.cwd();
const port = Number(process.env.PORT) || 3000;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon',
};
const api = createHandlers();
const routes = { '/api/login': api.login, '/api/logins': api.logins };

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 100_000) return null; chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const handler = routes[url.pathname];
    if (handler) {
      if (req.method === 'POST') req.body = await readJson(req);
      await handler(req, res);
      return;
    }
    const p = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!p.startsWith(root + path.sep) && p !== root) throw Error();
    const file = p === root || req.url === '/' ? path.join(root, 'index.html') : p;
    const body = await readFile(file);
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('Tidak ditemukan');
  }
});

if (import.meta.url === new URL(process.argv[1], 'file://').href || process.argv[1]?.endsWith('serve.mjs')) {
  server.listen(port, () => {
    console.log(`http://localhost:${port}`);
    if (!process.env.ADMIN_KEY) console.log('Catatan: set ADMIN_KEY (min. 6 karakter) agar daftar login bisa dibuka di Ruang guru.');
  });
}
