import { DEAD_MS, schemas, type Ack, type EventName, type Parsed, type ServerFrame, type SessionData } from '@wsc/shared';
import { secureRng } from '@wsc/engine';
import { HeuristicBrain, type AiBrain } from './ai/brain';
import { OpenAiCompatible, type AiHealth, type LlmProvider, type ProviderConfig } from './ai/provider';
import { Talker } from './ai/talker';
import { Bucket, KeyedLimit } from './limits';
import { Room, type Connection } from './room';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // tanpa I, L, O, 0, 1
const MAX_ROOMS = 500;
const MAX_FRAME = 8_192;
const fail = (error: string, message: string): Ack<never> => ({ ok: false, error, message });

export interface HubOptions {
  brain?: AiBrain; llm?: ProviderConfig | LlmProvider | null; talkPace?: number;
  log?: (event: string, data: Record<string, unknown>) => void;
}
export interface Wire { ip: string; send(text: string): void; close(): void }
export interface Peer { message(text: unknown): void; closed(): void }

/** WebSocket tidak dilindungi CORS, jadi origin diperiksa sendiri. Tanpa origin = bukan browser. */
export function originAllowed(origin: string | null | undefined, host: string | null | undefined, extra: string[] = []) {
  if (!origin) return true;
  try { return new URL(origin).host === host || extra.includes(origin); } catch { return false; }
}

/** Semua room dalam satu proses. Tidak tahu apakah ia berjalan di Node atau Cloudflare. */
export class Hub {
  readonly rooms = new Map<string, Room>();
  private peers = new Set<{ seen: number; drop(): void }>();
  private entry = new KeyedLimit(20, 0.33); // buat/gabung/resume per IP
  private brain: AiBrain;
  private talker: Talker;
  private log: NonNullable<HubOptions['log']>;

  constructor(private opts: HubOptions = {}) {
    this.log = opts.log ?? (() => {});
    this.brain = opts.brain ?? new HeuristicBrain();
    this.talker = new Talker(opts.llm ? ('complete' in opts.llm ? opts.llm : new OpenAiCompatible(opts.llm, this.log)) : null);
  }
  get aiHealth(): AiHealth {
    return !this.opts.llm ? 'tanpa_key' : ({ on: 'aktif', limited: 'kuota_habis', off: 'key_ditolak' } as const)[this.talker.status()];
  }
  get busy() { return this.rooms.size > 0 || this.peers.size > 0; }

  /** Panggil tiap ~15 detik: memutus koneksi mati dan menghapus room kosong. */
  sweep(now = Date.now()) {
    for (const p of this.peers) if (now - p.seen > DEAD_MS) p.drop();
    for (const [code, room] of this.rooms) if (room.sweep(now)) { room.dispose(); this.rooms.delete(code); }
    this.entry.sweep(now);
  }
  dispose() {
    for (const p of this.peers) p.drop();
    for (const room of this.rooms.values()) room.dispose();
    this.rooms.clear();
  }

  private newCode() {
    for (;;) {
      const code = Array.from({ length: 6 }, () => ALPHABET[secureRng(ALPHABET.length)]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }

  connect(wire: Wire): Peer {
    let session: { room: Room; playerId: string } | null = null;
    let open = true;
    const general = new Bucket(30, 10);
    const chat = new Bucket(5, 0.7);
    const send = (frame: ServerFrame) => { if (open) try { wire.send(JSON.stringify(frame)); } catch { /* koneksi sudah tertutup */ } };
    const conn: Connection = { emit: (e, d) => send({ e, d }), close: () => { session = null; } };
    const closed = () => {
      if (!open) return;
      open = false;
      this.peers.delete(peer);
      session?.room.disconnect(session.playerId, conn);
      session = null;
    };
    const peer = { seen: Date.now(), drop: () => { closed(); try { wire.close(); } catch { /* sudah tertutup */ } } };
    this.peers.add(peer);

    const handlers = new Map<string, (raw: unknown) => Ack>();
    const on = <E extends EventName>(event: E, handler: (data: Parsed<E>) => Ack) => {
      handlers.set(event, (raw) => {
        const parsed = schemas[event].safeParse(raw ?? {});
        return parsed.success ? handler(parsed.data as Parsed<E>) : fail('bad_request', 'Data tidak valid.');
      });
    };
    /** Identitas selalu dari sesi koneksi, tidak pernah dari payload. */
    const member = <E extends EventName>(event: E, handler: (room: Room, me: string, data: Parsed<E>) => Ack) =>
      on(event, (data) => (session ? handler(session.room, session.playerId, data) : fail('no_session', 'Kamu belum masuk room.')));
    const attach = (room: Room, result: Ack<SessionData>) => {
      if (result.ok) session = { room, playerId: result.data!.playerId };
      return result;
    };
    const gate = (): Ack<never> | null => {
      if (session) return fail('already_in_room', 'Kamu sudah ada di room.');
      return this.entry.take(wire.ip) ? null : fail('rate_limited', 'Terlalu banyak percobaan. Tunggu sebentar.');
    };

    on('room:create', ({ name }) => {
      const denied = gate();
      if (denied) return denied;
      if (this.rooms.size >= MAX_ROOMS) return fail('server_full', 'Server sedang penuh.');
      const room = new Room(this.newCode(), this.brain, this.log, this.talker, this.opts.talkPace);
      this.rooms.set(room.code, room);
      return attach(room, room.join(name, conn));
    });
    on('room:join', ({ code, name }) => {
      const denied = gate();
      if (denied) return denied;
      const room = this.rooms.get(code);
      return room ? attach(room, room.join(name, conn)) : fail('not_found', 'Room tidak ditemukan.');
    });
    on('room:resume', ({ code, token }) => {
      const denied = gate();
      if (denied) return denied;
      const room = this.rooms.get(code);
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

    const message = (text: unknown) => {
      if (!open) return;
      peer.seen = Date.now();
      if (text === 'ping') { try { wire.send('pong'); } catch { /* koneksi sudah tertutup */ } return; }
      if (typeof text !== 'string' || text.length > MAX_FRAME) return peer.drop();
      let frame: { i?: unknown; e?: unknown; d?: unknown } | null;
      try { frame = JSON.parse(text); } catch { return peer.drop(); }
      if (!frame || typeof frame.i !== 'number' || typeof frame.e !== 'string') return peer.drop();
      const handler = handlers.get(frame.e);
      let r: Ack;
      if (!general.take()) r = fail('rate_limited', 'Terlalu cepat. Coba sebentar lagi.');
      else if (!handler) r = fail('bad_request', 'Data tidak valid.');
      else try { r = handler(frame.d); } catch (e) {
        this.log('handler_error', { event: frame.e, error: String((e as Error).stack ?? e) });
        r = fail('internal', 'Terjadi kesalahan di server.');
      }
      send({ i: frame.i, r });
    };
    return { message, closed };
  }
}
