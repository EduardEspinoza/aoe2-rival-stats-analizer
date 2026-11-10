/**
 * DEV-ONLY static server — NOT part of the deployed site.
 *
 * The app itself remains a zero-backend static SPA (GitHub Pages serves the
 * repo root as-is). This file exists purely so `npm start` can serve the
 * project locally. It has ZERO dependencies: no `npm install` is required.
 *
 * Usage:
 *   npm start                  → http://localhost:8899/
 *   npm start -- --port 3000   → http://localhost:3000/
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;

// Port: `npm start -- --port XXXX` wins, then $env:PORT, then 8899
let PORT = 8899;
const portIdx = process.argv.indexOf('--port');
if (portIdx !== -1 && process.argv[portIdx + 1]) {
  PORT = parseInt(process.argv[portIdx + 1], 10) || 8899;
} else if (process.env.PORT) {
  PORT = parseInt(process.env.PORT, 10) || 8899;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (e) {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  if (pathname === '/') pathname = '/index.html';

  // Never allow escaping the project folder
  const filePath = path.normalize(path.join(ROOT, pathname));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      console.warn(`[404] ${pathname}`);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`404 Not Found: ${pathname}`);
      return;
    }
    // no-store so changes to js/css/html are always picked up on refresh
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
});

server.listen(PORT, () => {
  const base = `http://localhost:${PORT}`;
  console.log('');
  console.log('  AoE2 Rival Stats Analyzer — dev server (zero dependencies)');
  console.log(`  Project root: ${ROOT}`);
  console.log('');
  console.log(`  Dashboard histórico : ${base}/?player_id=YOUR_ID`);
  console.log(`  Overlay (tarjetas)  : ${base}/overlay.html?player_id=YOUR_ID`);
  console.log(`  Banner permanente   : ${base}/banner.html?player_id=YOUR_ID`);
  console.log('');
  console.log('  Ctrl+C para detener');
});
