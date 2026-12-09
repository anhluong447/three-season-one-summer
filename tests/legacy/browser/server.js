'use strict';

// Exact-bytes static server for a single-file legacy artifact. No rewriting,
// no fallback files: the served body is the artifact file, byte for byte.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function startArtifactServer(artifactPath, route = '/legacy.html') {
  const resolved = path.resolve(artifactPath);
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) throw new Error('artifact is not a file: ' + resolved);
  const sha256 = await sha256File(resolved);
  const requests = [];

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const entry = {
      method: req.method,
      path: url.pathname + url.search,
      status: 0,
      bytes: 0,
      at: new Date().toISOString(),
    };
    requests.push(entry);

    if (url.pathname === '/' || url.pathname === route || url.pathname === '/index.html') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': stat.size,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'X-Legacy-Sha256': sha256,
      });
      entry.status = 200;
      entry.bytes = stat.size;
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(resolved);
      stream.on('error', (err) => {
        entry.error = err.message;
        res.destroy(err);
      });
      return stream.pipe(res);
    }

    if (url.pathname === '/favicon.ico') {
      entry.status = 204;
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      return res.end();
    }

    entry.status = 404;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('not found');
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const port = server.address().port;
  return {
    artifactPath: resolved,
    artifactBytes: stat.size,
    artifactMtime: stat.mtime.toISOString(),
    artifactSha256: sha256,
    route,
    origin: 'http://127.0.0.1:' + port,
    url: 'http://127.0.0.1:' + port + route,
    requests,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

module.exports = { startArtifactServer, sha256File };
