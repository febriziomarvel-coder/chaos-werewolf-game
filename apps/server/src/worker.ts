import { configFromEnv } from './ai/provider';
import { Hub, originAllowed } from './hub';

// Tipe minimum runtime Cloudflare, supaya tidak bentrok dengan tipe Node dan DOM.
type CfSocket = WebSocket & { accept(): void };
declare const WebSocketPair: new () => { 0: CfSocket; 1: CfSocket };
interface DurableState { storage: { setAlarm(at: number): Promise<void> } }
interface Env {
  HUB: { idFromName(name: string): unknown; get(id: unknown, opts?: { locationHint: string }): { fetch(req: Request): Promise<Response> } };
  ASSETS: { fetch(req: Request): Promise<Response> };
  AI_API_KEY?: string; AI_BASE_URL?: string; AI_MODELS?: string; AI_DAILY_CALLS?: string;
}
const SWEEP_MS = 15_000;

/**
 * Satu objek menampung semua room, sama seperti satu proses Node.
 * Alarm membersihkan room dan menjaga objek tetap hidup selama masih ada room, termasuk saat semua pemain terputus sebentar.
 */
export class GameHub {
  private hub: Hub;
  private armed = false;
  constructor(private state: DurableState, env: Env) {
    this.hub = new Hub({
      llm: configFromEnv(env as unknown as Record<string, string | undefined>),
      log: (event, data) => console.log(JSON.stringify({ event, ...data })),
    });
  }
  async fetch(req: Request): Promise<Response> {
    if (new URL(req.url).pathname === '/health') return Response.json({ ok: true, rooms: this.hub.rooms.size, ai: this.hub.aiHealth });
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    const peer = this.hub.connect({
      ip: req.headers.get('cf-connecting-ip') ?? '?', send: (t) => server.send(t), close: () => server.close(1000),
    });
    server.addEventListener('message', (e) => peer.message(e.data));
    server.addEventListener('close', () => { peer.closed(); try { server.close(); } catch { /* sudah tertutup */ } });
    server.addEventListener('error', () => peer.closed());
    await this.arm();
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
  async alarm() {
    this.armed = false;
    this.hub.sweep();
    if (this.hub.busy) await this.arm();
  }
  private async arm() {
    if (this.armed) return;
    this.armed = true;
    await this.state.storage.setAlarm(Date.now() + SWEEP_MS);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname !== '/ws' && url.pathname !== '/health') return env.ASSETS.fetch(req);
    if (url.pathname === '/ws') {
      if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Butuh WebSocket', { status: 426 });
      if (!originAllowed(req.headers.get('origin'), url.host)) return new Response('Origin ditolak', { status: 403 });
    }
    return env.HUB.get(env.HUB.idFromName('utama'), { locationHint: 'apac' }).fetch(req);
  },
};
