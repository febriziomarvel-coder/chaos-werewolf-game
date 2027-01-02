import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { WebSocketServer } from 'ws';
import { Hub, originAllowed, type HubOptions } from './hub';

export interface AppOptions extends Omit<HubOptions, 'log'> { clientIpHeader?: string; allowedOrigins?: string[]; logger?: boolean }

/** Pembungkus Node.js: dipakai saat pengembangan, tes, dan VPS. Versi Cloudflare ada di worker.ts. */
export async function buildApp(opts: AppOptions = {}) {
  const app = Fastify({ logger: opts.logger ?? true });
  const hub = new Hub({ ...opts, log: (event, data) => app.log.info({ event, ...data }) });

  app.get('/health', async () => ({ ok: true, rooms: hub.rooms.size, ai: hub.aiHealth }));
  const dist = fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist });
    app.setNotFoundHandler((req, reply) =>
      req.method === 'GET' && req.url.startsWith('/r/') ? reply.sendFile('index.html') : reply.code(404).send({ error: 'not_found' }));
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
  app.server.on('upgrade', (req, socket, head) => {
    const path = req.url?.split('?')[0];
    if (path !== '/ws' || !originAllowed(req.headers.origin, req.headers.host, opts.allowedOrigins)) {
      socket.end(`HTTP/1.1 ${path === '/ws' ? '403 Forbidden' : '404 Not Found'}\r\nConnection: close\r\n\r\n`);
      return;
    }
    const value = opts.clientIpHeader && req.headers[opts.clientIpHeader.toLowerCase()];
    // Bila isinya daftar, hanya entri terakhir yang ditulis proxy tepercaya; sisanya bisa dipalsukan pengirim.
    const ip = (typeof value === 'string' && value.split(',').at(-1)!.trim()) || req.socket.remoteAddress || '?';
    wss.handleUpgrade(req, socket, head, (ws) => {
      const peer = hub.connect({ ip, send: (t) => ws.send(t), close: () => ws.terminate() });
      ws.on('message', (data, binary) => peer.message(binary ? null : data.toString()));
      ws.on('close', peer.closed);
      ws.on('error', peer.closed);
    });
  });

  const sweeper = setInterval(() => hub.sweep(), 15_000);
  app.addHook('preClose', async () => { clearInterval(sweeper); hub.dispose(); wss.close(); });
  return { app, hub };
}
