import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ROLES, type Ack, type ChatMessage, type EventName, type Payload, type SessionData, type SyncPayload } from '@wsc/shared';
import { buildApp } from '../src/app';
import type { Room } from '../src/room';

let server: Awaited<ReturnType<typeof buildApp>>;
let url: string;
const clients: Client[] = [];

class Client {
  ws: WebSocket; last!: SyncPayload; raw: string[] = []; chat: ChatMessage[] = []; ended: string | null = null; session!: SessionData;
  private waiting = new Map<number, (r: Ack<any>) => void>();
  private opened: Promise<unknown>;
  private n = 0;
  constructor(ip = '1.1.1.1') {
    this.ws = new WebSocket(url, { headers: { 'cf-connecting-ip': ip } });
    this.opened = new Promise((r) => this.ws.once('open', r));
    this.ws.on('message', (data) => {
      const text = data.toString();
      if (text === 'pong') return;
      const f = JSON.parse(text);
      if ('r' in f) return this.waiting.get(f.i)?.(f.r);
      this.raw.push(text);
      if (f.e === 'sync') this.last = f.d;
      if (f.e === 'chat:message') this.chat.push(f.d);
      if (f.e === 'chat:history') this.chat = f.d;
      if (f.e === 'session:ended') this.ended = f.d.reason;
    });
    clients.push(this);
  }
  async send<E extends EventName>(e: E, d: Payload<E>): Promise<Ack<any>> {
    await this.opened;
    const i = ++this.n;
    return new Promise((r) => { this.waiting.set(i, r); this.ws.send(JSON.stringify({ i, e, d })); });
  }
  async enter(name: string, code?: string) {
    const r = code ? await this.send('room:join', { code, name }) : await this.send('room:create', { name });
    if (!r.ok) throw new Error(r.message);
    this.session = r.data;
    return this;
  }
}
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error('timeout menunggu kondisi');
};
/** Memajukan fase dengan memundurkan waktu match, tanpa menunggu 60 detik sungguhan. */
const skip = (room: Room) => {
  const g = room.game!;
  g.deadline = Date.now(); g.countdownEndsAt = null;
  (room as unknown as { onTimer(): void }).onTimer();
};
const lobby = async (humans = 2, slots = 8) => {
  const host = await new Client().enter('Host');
  const code = host.session.code;
  const guests = [];
  for (let i = 1; i < humans; i++) guests.push(await new Client().enter(`Tamu${i}`, code));
  await host.send('room:settings', { slots });
  await host.send('room:set_ai', { count: slots - humans });
  for (const g of guests) await g.send('room:ready', { ready: true });
  return { host, guests, all: [host, ...guests], room: server.hub.rooms.get(code)!, code };
};

beforeEach(async () => {
  server = await buildApp({ logger: false, clientIpHeader: 'cf-connecting-ip' });
  await server.app.listen({ port: 0, host: '127.0.0.1' });
  url = `ws://127.0.0.1:${(server.app.server.address() as AddressInfo).port}/ws`;
});
afterEach(async () => { clients.splice(0).forEach((c) => c.ws.terminate()); await server.app.close(); });

it('dua client masuk room yang sama dan melihat daftar yang sama', async () => {
  const { host, guests, code } = await lobby();
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  await until(() => guests[0]!.last.room.seats.length === 8);
  expect(guests[0]!.last.room.seats).toEqual(host.last.room.seats);
  expect(await new Client().send('room:join', { code, name: 'host' })).toMatchObject({ ok: false, error: 'name_taken' });
  expect(await new Client().send('room:join', { code: 'ZZZZZZ', name: 'Budi' })).toMatchObject({ error: 'not_found' });
});

it('hanya host yang boleh mengatur dan memulai; semua harus siap', async () => {
  const { host, guests } = await lobby();
  expect(await guests[0]!.send('game:start', {})).toMatchObject({ error: 'not_host' });
  expect(await guests[0]!.send('room:settings', { slots: 10 })).toMatchObject({ error: 'not_host' });
  await guests[0]!.send('room:ready', { ready: false });
  expect(await host.send('game:start', {})).toMatchObject({ error: 'not_ready' });
  await host.send('room:settings', { composition: { villager: 8 } });
  expect(await host.send('game:start', {})).toMatchObject({ error: 'bad_composition' });
});

it('payload asing ditolak dan identitas tidak bisa dipalsukan', async () => {
  const { host } = await lobby();
  await host.send('game:start', {});
  const evil = { phaseId: 1, slot: 'vote', targets: [], playerId: 'lain' } as never;
  expect(await host.send('game:choose', evil)).toMatchObject({ error: 'bad_request' });
  expect(await new Client().send('chat:send', { channel: 'public', text: 'hai' })).toMatchObject({ error: 'no_session' });
});

it('batas percobaan masuk dihitung per IP asli pemain', async () => {
  const tryJoin = (ip: string) => new Client(ip).send('room:join', { code: 'ZZZZZZ', name: 'Budi' });
  for (let i = 0; i < 20; i++) expect(await tryJoin('9.9.9.9')).toMatchObject({ error: 'not_found' });
  expect(await tryJoin('9.9.9.9')).toMatchObject({ error: 'rate_limited' });
  expect(await tryJoin('8.8.8.8')).toMatchObject({ error: 'not_found' });
});

it('origin asing ditolak', async () => {
  const s = new WebSocket(url, { origin: 'https://jahat.example' });
  const outcome = await new Promise((r) => { s.on('open', () => r('masuk')); s.on('error', () => r('ditolak')); });
  expect(outcome).toBe('ditolak');
});

it('role tidak bocor ke client lain pada data mentah yang dikirim', async () => {
  const { all, room, host } = await lobby(4);
  await host.send('game:start', {});
  const g = room.game!;
  for (let i = 0; i < 3; i++) skip(room);
  await until(() => all.every((c) => c.last.game?.phaseId === g.phaseId));
  for (const c of all) {
    const me = g.players.find((p) => p.id === c.session.playerId)!;
    for (const p of c.last.game!.players) {
      const real = g.players.find((x) => x.id === p.id)!;
      const pack = ROLES[me.role].faction === 'werewolf' && ROLES[real.role].faction === 'werewolf';
      if (p.id !== me.id && real.alive && !pack) expect(p.role).toBeNull();
    }
    expect(c.raw.join()).not.toMatch(/assignedRole|tokenHash|"audit"/);
  }
});

it('reconnect dengan token memulihkan kursi dan role; token salah ditolak', async () => {
  const { host, guests, room, code } = await lobby();
  await host.send('game:start', {});
  const guest = guests[0]!;
  await until(() => !!guest.last.game);
  const role = guest.last.game!.you.role;
  guest.ws.close();
  await until(() => host.last.room.seats.some((s) => s.status === 'reconnecting'));
  const back = new Client();
  expect(await back.send('room:resume', { code, token: 'x'.repeat(43) })).toMatchObject({ error: 'bad_session' });
  expect(await back.send('room:resume', { code, token: guest.session.token })).toMatchObject({ ok: true });
  await until(() => !!back.last?.game);
  expect(back.last.game!.you).toMatchObject({ id: guest.session.playerId, role });
  expect(room.game!.players.find((p) => p.id === guest.session.playerId)!.connected).toBe(true);
});

it('dua AFK strike: keluar, token mati, AI mengambil alih', async () => {
  const { host, guests, room, code } = await lobby();
  await host.send('game:start', {});
  const guest = guests[0]!;
  const id = guest.session.playerId;
  for (let i = 0; i < 30 && !guest.ended; i++) {
    const g = room.game!;
    const me = g.players.find((p) => p.id === id)!;
    me.alive = true; // pertahankan agar skenario selalu mencapai dua voting
    for (const p of g.players) if (p.id === host.session.playerId) { p.strikes = 0; p.alive = true; }
    if (g.phase === 'GAME_END') throw new Error('match selesai terlalu cepat');
    skip(room);
    await new Promise((r) => setTimeout(r, 5));
  }
  expect(guest.ended).toBe('afk');
  expect(room.game!.players.find((p) => p.id === id)!.isAI).toBe(true);
  expect(await new Client().send('room:resume', { code, token: guest.session.token })).toMatchObject({ error: 'bad_session' });
});

it('chat serigala hanya sampai ke serigala hidup; publik tertutup saat malam', async () => {
  const { host, all, room } = await lobby(4);
  await host.send('game:start', {});
  const set = (i: number, role: 'werewolf' | 'villager') => { room.game!.players.find((p) => p.id === all[i]!.session.playerId)!.role = role; };
  set(0, 'werewolf'); set(1, 'werewolf'); set(2, 'villager'); set(3, 'villager');
  skip(room);
  expect(await host.send('chat:send', { channel: 'wolf', text: 'makan siapa?' })).toMatchObject({ ok: true });
  expect(await all[2]!.send('chat:send', { channel: 'wolf', text: 'ikut dong' })).toMatchObject({ error: 'chat_closed' });
  expect(await all[2]!.send('chat:send', { channel: 'dead', text: 'halo' })).toMatchObject({ error: 'chat_closed' });
  expect(await host.send('chat:send', { channel: 'public', text: 'halo' })).toMatchObject({ error: 'chat_closed' });
  await until(() => all[1]!.chat.length === 1);
  expect(all[2]!.raw.join() + all[3]!.raw.join()).not.toContain('makan siapa');
});

it('host keluar: host berpindah; spam chat dibatasi', async () => {
  const { host, guests } = await lobby();
  const results = [];
  for (let i = 0; i < 8; i++) results.push(await guests[0]!.send('chat:send', { channel: 'public', text: `spam ${i}` }));
  expect(results.filter((r) => !r.ok).length).toBeGreaterThan(0);
  await host.send('room:leave', {});
  await until(() => guests[0]!.last.room.hostId === guests[0]!.session.playerId);
});

it('match penuh manusia + AI berjalan sampai selesai lalu bisa main lagi', async () => {
  const { host, room } = await lobby(1);
  await host.send('game:start', {});
  const id = host.session.playerId;
  for (let i = 0; i < 200 && room.game!.phase !== 'GAME_END'; i++) {
    const v = host.last.game;
    if (v && v.phaseId === room.game!.phaseId) for (const s of v.slots) await host.send('game:choose', { phaseId: v.phaseId, slot: s.id, targets: [] });
    room.game!.players.find((p) => p.id === id)!.strikes = 0;
    for (const p of room.game!.players.filter((x) => x.isAI)) await (room as any).askAi(room.game, p.id);
    skip(room);
    await new Promise((r) => setTimeout(r, 2));
  }
  expect(room.game!.phase).toBe('GAME_END');
  await until(() => host.last.game?.phase === 'GAME_END');
  expect(host.last.game!.players.every((p) => p.role !== null)).toBe(true);
  expect(await host.send('game:rematch', {})).toMatchObject({ ok: true });
  await until(() => host.last.game === null && host.last.room.seats.length === 8);
});

it('bingkai rusak atau terlalu besar memutus koneksi; koneksi diam dianggap putus', async () => {
  for (const junk of ['bukan json', '{"e":1}', 'x'.repeat(9000)]) {
    const c = new Client();
    await new Promise((r) => c.ws.once('open', r));
    const gone = new Promise((r) => c.ws.once('close', r));
    c.ws.send(junk);
    await gone;
  }
  const { host, guests } = await lobby();
  await host.send('game:start', {});
  const ping = new Promise((r) => host.ws.on('message', (d) => { if (d.toString() === 'pong') r(1); }));
  host.ws.send('ping');
  await ping;
  server.hub.sweep(Date.now() + 26_000);
  await until(() => guests[0]!.ws.readyState === WebSocket.CLOSED);
  expect([...server.hub.rooms.values()][0]!.game!.players.filter((p) => !p.isAI).every((p) => !p.connected)).toBe(true);
});
