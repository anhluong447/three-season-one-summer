'use strict';

/*
 * Minimal static server for browser verification of the built shell.
 * Serves a directory (default foundation/dist) on 127.0.0.1 with no directory
 * listing, no path traversal and explicit MIME types. The legacy artifact is
 * served byte-for-byte so same-origin iframe access cannot be masked by a
 * rewriting dev server.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

function safePath(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const resolved = path.resolve(root, decoded.replace(/^\/+/, ''));
  const relative = path.relative(root, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return resolved;
}

async function startStaticServer(rootDir) {
  const root = path.resolve(rootDir);
  const stat = fs.statSync(root);
  if (!stat.isDirectory()) throw new Error(`not a directory: ${root}`);

  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const entry = { method: req.method, path: url.pathname, status: 0, bytes: 0 };
    requests.push(entry);

    let file = safePath(root, url.pathname === '/' ? '/index.html' : url.pathname);
    if (file === null) {
      entry.status = 400;
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('bad path');
      return;
    }
    let fileStat;
    try {
      fileStat = fs.statSync(file);
    } catch {
      fileStat = null;
    }
    if (fileStat && fileStat.isDirectory()) {
      file = path.join(file, 'index.html');
      try {
        fileStat = fs.statSync(file);
      } catch {
        fileStat = null;
      }
    }
    if (!fileStat || !fileStat.isFile()) {
      entry.status = 404;
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }

    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    entry.status = 200;
    entry.bytes = fileStat.size;
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': fileStat.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('static server has no port');
  return {
    root,
    origin: `http://127.0.0.1:${address.port}`,
    requests,
    close() {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

module.exports = { startStaticServer, safePath, MIME };
