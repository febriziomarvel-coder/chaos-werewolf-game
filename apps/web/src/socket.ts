import { DEAD_MS, PING_MS, type Ack, type ServerFrame } from '@wsc/shared';

const TIMEOUT = 8_000;
type Listener = (data: any) => void;

/** WebSocket dengan balasan per permintaan, deteksi koneksi mati, dan sambung ulang otomatis. */
export class GameSocket {
  private ws: WebSocket | null = null;
  private listeners = new Map<string, Listener[]>();
  private waiting = new Map<number, (r: Ack<any> | null) => void>();
  private nextId = 1;
  private tries = 0;
  private seen = 0;
  private retry = 0;

  constructor(private url: string) {
    setInterval(() => this.beat(), PING_MS);
    // HP yang baru dibuka kuncinya: langsung periksa, jangan menunggu jadwal.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(); });
    window.addEventListener('online', () => this.wake());
    setTimeout(() => this.open());
  }
  on(event: string, fn: Listener) { this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]); }
  private emit(event: string, data?: unknown) { this.listeners.get(event)?.forEach((fn) => fn(data)); }

  /** Melempar error bila server tidak menjawab. */
  call<T>(event: string, data: unknown): Promise<Ack<T>> {
    return new Promise((resolve, reject) => {
      if (this.ws?.readyState !== WebSocket.OPEN) return reject(new Error('offline'));
      const i = this.nextId++;
      const timer = setTimeout(() => done(null), TIMEOUT);
      const done = (r: Ack<T> | null) => {
        clearTimeout(timer);
        this.waiting.delete(i);
        if (r) resolve(r); else reject(new Error('timeout'));
      };
      this.waiting.set(i, done);
      this.ws.send(JSON.stringify({ i, e: event, d: data }));
    });
  }

  private open() {
    clearTimeout(this.retry);
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => { this.tries = 0; this.seen = Date.now(); this.emit('connect'); };
    ws.onmessage = ({ data }) => {
      if (ws !== this.ws) return;
      this.seen = Date.now();
      if (data === 'pong') return;
      const frame: ServerFrame = JSON.parse(data);
      if ('r' in frame) this.waiting.get(frame.i)?.(frame.r); else this.emit(frame.e, frame.d);
    };
    ws.onclose = () => { if (ws === this.ws) this.lost(); };
  }
  private lost() {
    const old = this.ws;
    this.ws = null;
    if (old) { old.onclose = null; old.close(); }
    for (const done of [...this.waiting.values()]) done(null);
    this.emit('disconnect');
    clearTimeout(this.retry);
    this.retry = window.setTimeout(() => this.open(), Math.min(8_000, 500 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6));
  }
  private beat() {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    if (Date.now() - this.seen > DEAD_MS) this.lost(); else this.ws.send('ping');
  }
  private wake() {
    if (!this.ws) this.open(); else this.beat();
  }
}
