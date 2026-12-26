// node serve.mjs [port]   Serves the page and passes on live aircraft from adsb.lol, which web pages cannot read directly.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.dirname(fileURLToPath(import.meta.url)), port = +process.argv[2] || 8000, types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
let saved = { at: 0, body: '' }; // one request every 10 s at most, however many pages are open
http.createServer(async (q, s) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p === '/api/adsb') { try { if (Date.now() - saved.at > 9500) { const r = await fetch('https://api.adsb.lol/v2/lat/37.62/lon/-122.38/dist/80', { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(r.status); saved = { at: Date.now(), body: await r.text() }; } s.writeHead(200, { 'content-type': 'application/json' }).end(saved.body); } catch (e) { s.writeHead(502).end(String(e.message)); } return; }
  const f = path.join(root, p === '/' ? 'index.html' : p); if (!f.startsWith(root + path.sep)) return s.writeHead(403).end();
  fs.readFile(f, (e, b) => e ? s.writeHead(404).end() : s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }).end(b));
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
