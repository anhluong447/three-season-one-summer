/* ============================================================================
 * serve-legacy.ts — read-only static server for the immutable legacy reference.
 *
 * The Vite build serves the new shell and the composed legacy artifact
 * (foundation/web/public/legacy/artifact.html). This server exists for the
 * other route the plan asks for: the repository's own legacy HTML artifacts,
 * served untouched from the repository root, with no writes and no directory
 * listing.
 *
 * Usage: node tools/legacy/serve-legacy.ts [--port 5180] [--host 127.0.0.1]
 * ========================================================================== */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const FOUNDATION_DIR = path.resolve(import.meta.dirname, '..', '..');
const REPO_ROOT = path.resolve(FOUNDATION_DIR, '..');

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

function argument(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value !== undefined && !value.startsWith('--') ? value : fallback;
}

const port = Number.parseInt(argument('port', '5180'), 10);
const host = argument('host', '127.0.0.1');

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://${host}:${port}`);
  const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const target = path.resolve(REPO_ROOT, `.${relative}`);

  if (!target.startsWith(REPO_ROOT + path.sep)) {
    response.writeHead(403).end('forbidden');
    return;
  }
  if (relative.split('/').some((segment) => segment === 'node_modules' || segment === '.git')) {
    response.writeHead(403).end('forbidden');
    return;
  }

  fs.stat(target, (error, stats) => {
    if (error || !stats.isFile()) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
      return;
    }
    response.writeHead(200, {
      'content-type': MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
      'content-length': stats.size,
      'cache-control': 'no-store',
    });
    fs.createReadStream(target).pipe(response);
  });
});

server.listen(port, host, () => {
  process.stdout.write(`legacy reference (read-only): http://${host}:${port}/index.html\n`);
});
