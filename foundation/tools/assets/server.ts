/* ============================================================================
 * server.ts — tiny read-only static server for local preview capture. Serves
 * the built dist plus optional read-only mounts (source variants) so no
 * quarantine file ever needs to be copied into web/public.
 * ========================================================================== */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { safeJoin } from './core.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export interface Mount {
  prefix: string;
  root: string;
}

export interface StaticServer {
  port: number;
  origin: string;
  close: () => Promise<void>;
}

export async function startStaticServer(options: { root: string; mounts?: Mount[] }): Promise<StaticServer> {
  const mounts = options.mounts ?? [];
  const server = http.createServer((request, response) => {
    const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
    let pathname: string;
    try {
      pathname = decodeURIComponent(requestUrl.pathname);
    } catch {
      response.writeHead(400).end('bad path');
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405).end('method not allowed');
      return;
    }
    let file: string | null = null;
    for (const mount of mounts) {
      if (pathname.startsWith(mount.prefix)) {
        try {
          file = safeJoin(mount.root, pathname.slice(mount.prefix.length));
        } catch {
          response.writeHead(403).end('forbidden');
          return;
        }
        break;
      }
    }
    if (file === null) {
      try {
        const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        file = safeJoin(options.root, relative);
      } catch {
        response.writeHead(403).end('forbidden');
        return;
      }
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
      if (stat.isDirectory()) {
        file = path.join(file, 'index.html');
        stat = fs.statSync(file);
      }
    } catch {
      response.writeHead(404).end('not found');
      return;
    }
    const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    response.writeHead(200, {
      'content-type': type,
      'content-length': stat.size,
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    fs.createReadStream(file).pipe(response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('static server did not bind a port');
  return {
    port: address.port,
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)));
      }),
  };
}
