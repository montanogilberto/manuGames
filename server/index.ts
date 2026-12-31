import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { accountHandler } from './accounts.ts';
import { platform } from './platform.ts';
import { sessionHandler } from './sessions.ts';

const DIST = resolve(import.meta.dirname, '../dist');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };

const trustProxy = process.env.TRUST_PROXY === '1';
const social = platform({ trustProxy });
const sessions = sessionHandler({ trustProxy });
const accounts = accountHandler({ trustProxy });

const server = createServer(async (req, res) => {
  const refuse = (status: number) => { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(); };
  const path = (req.url ?? '/').split('?')[0]!;
  if (path === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"status":"ok"}'); return; }
  if (path === '/api/session') return sessions.handle(req, res);
  if (path.startsWith('/api/account/')) return accounts(req, res);
  if (path.startsWith('/api/')) return social.handle(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(405);
  try {
    const file = join(DIST, decodeURIComponent(path.endsWith('/') ? `${path}index.html` : path));
    if (!file.startsWith(DIST + sep)) return refuse(404);
    const info = await stat(file);
    if (!info.isFile()) return refuse(404);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch {
    refuse(404);
  }
});

server.on('upgrade', (req, socket, head) => { if (!social.upgrade(req, socket, head)) socket.destroy(); });

const port = Number(process.env.PORT) || 5195;
server.listen(port, () => console.log(`manuGames en http://localhost:${port}`));

// Azure stops the server this way when it restarts or publishes a new version.
process.once('SIGTERM', () => { void Promise.race([sessions.flush(), new Promise((done) => setTimeout(done, 4000))]).finally(() => process.exit(0)); });
