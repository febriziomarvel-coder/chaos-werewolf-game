import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { Server, type Socket } from 'socket.io';
import { schemas, type Ack, type EventName, type Parsed, type SessionData } from '@wsc/shared';
import { secureRng } from '@wsc/engine';
import { HeuristicBrain, type AiBrain } from './ai/brain';
import { OpenAiCompatible, type LlmProvider, type ProviderConfig } from './ai/provider';
import { Talker } from './ai/talker';
import { Bucket, KeyedLimit } from './limits';
import { Room, type Connection } from './room';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // tanpa I, L, O, 0, 1
const MAX_ROOMS = 500;
const fail = (error: string, message: string): Ack<never> => ({ ok: false, error, message });

export interface AppOptions {
  brain?: AiBrain; llm?: ProviderConfig | LlmProvider | null; talkPace?: number;
  clientIpHeader?: string; allowedOrigins?: string[]; logger?: boolean;
}

export async function buildApp(opts: AppOptions = {}) {
  const app = Fastify({ logger: opts.logger ?? true });
  const rooms = new Map<string, Room>();
  const brain = opts.brain ?? new HeuristicBrain();
  const log = (event: string, data: Record<string, unknown>) => app.log.info({ event, ...data });
  const talker = new Talker(opts.llm ? ('complete' in opts.llm ? opts.llm : new OpenAiCompatible(opts.llm, log)) : null);
  const entry = new KeyedLimit(20, 0.33); // buat/gabung/resume per IP

  app.get('/health', async () => ({ ok: true, rooms: rooms.size }));
  const dist = fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist });
    app.setNotFoundHandler((req, reply) =>
      req.method === 'GET' && req.url.startsWith('/r/') ? reply.sendFile('index.html') : reply.code(404).send({ error: 'not_found' }));
  }

  const io = new Server(app.server, {
    maxHttpBufferSize: 8_192, pingInterval: 10_000, pingTimeout: 10_000,
    allowRequest: (req, cb) => {
      // CORS tidak melindungi WebSocket, jadi origin diperiksa sendiri.
      const origin = req.headers.origin;
      let same = !origin;
      try { same ||= new URL(origin!).host === req.headers.host; } catch { /* origin rusak = ditolak */ }
      cb(null, same || !!opts.allowedOrigins?.includes(origin!));
    },
  });

  const newCode = () => {
    for (;;) {
      const code = Array.from({ length: 6 }, () => ALPHABET[secureRng(ALPHABET.length)]).join('');
      if (!rooms.has(code)) return code;
    }
  };
  const ipOf = (socket: Socket) => {
    const value = opts.clientIpHeader && socket.handshake.headers[opts.clientIpHeader.toLowerCase()];
    // Bila isinya daftar, hanya entri terakhir yang ditulis proxy tepercaya; sisanya bisa dipalsukan pengirim.
    return (typeof value === 'string' && value.split(',').at(-1)!.trim()) || socket.handshake.address;
  };

  io.on('connection', (socket) => {
    let session: { room: Room; playerId: string } | null = null;
    const general = new Bucket(30, 10);
    const chat = new Bucket(5, 0.7);
    const conn: Connection = {
      emit: (event, payload) => { socket.emit(event, payload); },
      close: () => { session = null; },
    };
    const on = <E extends EventName>(event: E, handler: (data: Parsed<E>) => Ack) => {
      (socket as Socket<Record<string, (...args: unknown[]) => void>>).on(event as string, (raw: unknown, ack?: unknown) => {
        const reply = (r: Ack) => { if (typeof ack === 'function') ack(r); };
        if (!general.take()) return reply(fail('rate_limited', 'Terlalu cepat. Coba sebentar lagi.'));
        const parsed = schemas[event].safeParse(raw ?? {});
        if (!parsed.success) return reply(fail('bad_request', 'Data tidak valid.'));
        try { reply(handler(parsed.data as Parsed<E>)); } catch (e) {
          app.log.error({ err: e, event }, 'handler gagal');
          reply(fail('internal', 'Terjadi kesalahan di server.'));
        }
      });
    };
    /** Identitas selalu dari sesi socket, tidak pernah dari payload. */
    const member = <E extends EventName>(event: E, handler: (room: Room, me: string, data: Parsed<E>) => Ack) =>
      on(event, (data) => (session ? handler(session.room, session.playerId, data) : fail('no_session', 'Kamu belum masuk room.')));
    const attach = (room: Room, result: Ack<SessionData>) => {
      if (result.ok) session = { room, playerId: result.data!.playerId };
      return result;
    };
    const gate = (): Ack<never> | null => {
      if (session) return fail('already_in_room', 'Kamu sudah ada di room.');
      return entry.take(ipOf(socket)) ? null : fail('rate_limited', 'Terlalu banyak percobaan. Tunggu sebentar.');
    };

    on('room:create', ({ name }) => {
      const denied = gate();
      if (denied) return denied;
      if (rooms.size >= MAX_ROOMS) return fail('server_full', 'Server sedang penuh.');
      const room = new Room(newCode(), brain, log, talker, opts.talkPace);
      rooms.set(room.code, room);
      return attach(room, room.join(name, conn));
    });
    on('room:join', ({ code, name }) => {
      const denied = gate();
      if (denied) return denied;
      const room = rooms.get(code);
      return room ? attach(room, room.join(name, conn)) : fail('not_found', 'Room tidak ditemukan.');
    });
    on('room:resume', ({ code, token }) => {
      const denied = gate();
      if (denied) return denied;
      const room = rooms.get(code);
      return room ? attach(room, room.resume(token, conn)) : fail('bad_session', 'Room sudah tidak ada.');
    });
    member('room:leave', (room, me) => room.leave(me));
    member('room:ready', (room, me, d) => room.ready(me, d.ready));
    member('room:settings', (room, me, d) => room.configure(me, d));
    member('room:set_ai', (room, me, d) => room.setAi(me, d.count));
    member('room:kick', (room, me, d) => room.kick(me, d.playerId));
    member('game:start', (room, me) => room.start(me));
    member('game:choose', (room, me, d) => room.choose(me, d));
    member('game:ready_vote', (room, me, d) => room.readyToVote(me, d.phaseId));
    member('game:mayor_reveal', (room, me) => room.revealMayor(me));
    member('game:rematch', (room, me) => room.rematch(me));
    member('chat:send', (room, me, d) =>
      chat.take() ? room.say(me, d.channel, d.text) : fail('rate_limited', 'Pelan-pelan, pesanmu terlalu cepat.'));
    member('player:report', (room, me, d) => room.report(me, d.playerId, d.reason));
    socket.on('disconnect', () => { if (session) session.room.disconnect(session.playerId, conn); });
  });

  const sweeper = setInterval(() => {
    for (const [code, room] of rooms) if (room.sweep()) { room.dispose(); rooms.delete(code); }
    entry.sweep();
  }, 15_000);
  app.addHook('preClose', async () => {
    clearInterval(sweeper);
    for (const room of rooms.values()) room.dispose();
    await io.close();
  });
  return { app, rooms };
}
