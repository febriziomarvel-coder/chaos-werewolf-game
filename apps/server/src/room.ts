import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  DEFAULT_SETTINGS, MAX_PLAYERS, PRESETS, validateComposition,
  type Ack, type Channel, type ChatMessage, type ChoiceInput, type Parsed, type RoomSettings, type RoomView, type SessionData, type SyncPayload,
} from '@wsc/shared';
import {
  buildPlayerView, choose, createGame, nextDue, readyToVote, removePlayer, revealMayor, secureRng, setConnected, tick,
  type EngineResult, type GameState,
} from '@wsc/engine';
import type { AiBrain } from './ai/brain';
import { Conversation } from './ai/conversation';
import { Talker } from './ai/talker';

export interface Connection { emit(event: string, payload: unknown): void; close(): void }
interface Seat {
  id: string; name: string; isAI: boolean; persona: string | null; ready: boolean;
  tokenHash: Buffer | null; conn: Connection | null; droppedAt: number | null;
}
type StoredMessage = ChatMessage & { audience: Set<string> };
type Log = (event: string, data: Record<string, unknown>) => void;

const AI_SEATS: [string, string][] = [
  ['Bara', 'humoris'], ['Sekar', 'kritis'], ['Wulan', 'pendiam-observatif'], ['Damar', 'percaya diri'], ['Laras', 'logis'],
  ['Jati', 'diplomatis'], ['Ranggi', 'kompetitif'], ['Melati', 'humoris'], ['Guntur', 'percaya diri'], ['Kirana', 'logis'],
  ['Banyu', 'pendiam-observatif'], ['Intan', 'kritis'], ['Surya', 'kompetitif'], ['Puspa', 'diplomatis'], ['Galih', 'logis'],
];
const LOBBY_GRACE = 60_000;
const ROOM_TTL = 600_000;
const CHAT_KEEP = 300;
const hash = (token: string) => createHash('sha256').update(token).digest();
const err = (error: string, message: string): Ack<never> => ({ ok: false, error, message });
const OK: Ack<never> = { ok: true };

export class Room {
  seats: Seat[] = [];
  hostId = '';
  settings: RoomSettings = { ...DEFAULT_SETTINGS };
  game: GameState | null = null;
  emptySince: number | null = null;
  private chat: StoredMessage[] = [];
  private chatId = 0;
  private timer: NodeJS.Timeout | null = null;
  private aiTimers: NodeJS.Timeout[] = [];
  private aiPhase = '';
  private talk: Conversation | null = null;

  constructor(readonly code: string, private brain: AiBrain, private log: Log = () => {}, private talker = new Talker(null), private talkPace = 1) {}

  // ---------- Kursi & sesi ----------
  join(name: string, conn: Connection): Ack<SessionData> {
    if (this.game) return err('in_game', 'Pertandingan sedang berjalan.');
    if (this.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) return err('name_taken', 'Nama itu sudah dipakai.');
    if (this.seats.length >= this.settings.slots) {
      const ai = this.seats.findLastIndex((s) => s.isAI); // manusia didahulukan dari AI
      if (ai < 0) return err('room_full', 'Room sudah penuh.');
      this.seats.splice(ai, 1);
    }
    const token = randomBytes(32).toString('base64url');
    const seat: Seat = {
      id: randomBytes(6).toString('hex'), name, isAI: false, persona: null, ready: false, tokenHash: hash(token), conn, droppedAt: null,
    };
    this.seats.push(seat);
    this.hostId ||= seat.id;
    this.emptySince = null;
    this.sync();
    return { ok: true, data: { code: this.code, token, playerId: seat.id } };
  }

  resume(token: string, conn: Connection): Ack<SessionData> {
    const h = hash(token);
    const seat = this.seats.find((s) => s.tokenHash && timingSafeEqual(s.tokenHash, h));
    if (!seat) return err('bad_session', 'Sesi tidak berlaku lagi.');
    if (seat.conn && seat.conn !== conn) { seat.conn.emit('session:ended', { reason: 'replaced' }); seat.conn.close(); }
    seat.conn = conn;
    seat.droppedAt = null;
    this.emptySince = null;
    if (this.game) setConnected(this.game, seat.id, true, Date.now());
    conn.emit('chat:history', this.chat.filter((m) => m.audience.has(seat.id)).map(strip));
    this.sync();
    return { ok: true, data: { code: this.code, token, playerId: seat.id } };
  }

  disconnect(playerId: string, conn: Connection) {
    const seat = this.seat(playerId);
    if (!seat || seat.conn !== conn) return; // koneksi lama yang sudah digantikan
    seat.conn = null;
    seat.droppedAt = Date.now();
    if (this.game) setConnected(this.game, playerId, false, Date.now());
    this.afterDeparture();
  }

  leave(playerId: string): Ack {
    if (this.game && this.game.phase !== 'GAME_END') removePlayer(this.game, playerId, 'left', Date.now());
    this.evict(playerId, 'left');
    this.afterDeparture();
    return OK;
  }

  private seat(id: string) { return this.seats.find((s) => s.id === id); }

  /** Mencabut token. Saat match, kursi tetap ada (AI pengganti atau gugur). */
  private evict(playerId: string, reason: 'left' | 'afk' | 'host') {
    const seat = this.seat(playerId);
    if (!seat || seat.isAI) return;
    const conn = seat.conn;
    seat.conn = null;
    seat.tokenHash = null;
    seat.droppedAt = null;
    conn?.emit('session:ended', { reason });
    conn?.close();
    const g = this.game?.players.find((p) => p.id === playerId);
    if (g) { seat.isAI = true; seat.name = g.name; seat.persona = 'logis'; }
    else this.seats = this.seats.filter((s) => s !== seat);
  }

  private afterDeparture() {
    const online = this.seats.filter((s) => s.conn);
    if (!this.seat(this.hostId)?.conn && online.length) this.hostId = online[0]!.id;
    if (!online.length) this.emptySince ??= Date.now();
    this.sync();
  }

  /** Dipanggil berkala. Mengembalikan true bila room boleh dihapus. */
  sweep(now = Date.now()): boolean {
    if (!this.game) {
      const before = this.seats.length;
      this.seats = this.seats.filter((s) => s.isAI || s.conn || now - (s.droppedAt ?? now) < LOBBY_GRACE);
      if (this.seats.length !== before) this.afterDeparture();
    }
    return this.emptySince !== null && now - this.emptySince > ROOM_TTL;
  }
  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.aiTimers.forEach(clearTimeout);
    this.talk?.stop();
  }

  // ---------- Lobby ----------
  private hostOnly(playerId: string, needLobby = true): Ack<never> | null {
    if (playerId !== this.hostId) return err('not_host', 'Hanya host yang bisa melakukan ini.');
    if (needLobby && this.game) return err('in_game', 'Pertandingan sedang berjalan.');
    return null;
  }
  ready(playerId: string, ready: boolean): Ack {
    if (this.game) return err('in_game', 'Pertandingan sedang berjalan.');
    this.seat(playerId)!.ready = ready;
    this.sync();
    return OK;
  }
  configure(playerId: string, patch: Parsed<'room:settings'>): Ack {
    const denied = this.hostOnly(playerId);
    if (denied) return denied;
    const humans = this.seats.filter((s) => !s.isAI).length;
    if (patch.slots !== undefined && patch.slots < humans) return err('too_small', `Sudah ada ${humans} pemain manusia.`);
    // Komposisi custom hanya berlaku untuk jumlah slot tempat ia dibuat.
    const resized = patch.slots !== undefined && patch.slots !== this.settings.slots;
    this.settings = { ...this.settings, ...patch, ...(resized && !patch.composition ? { composition: null } : {}) };
    while (this.seats.length > this.settings.slots) this.seats.splice(this.seats.findLastIndex((s) => s.isAI), 1);
    this.sync();
    return OK;
  }
  setAi(playerId: string, count: number): Ack {
    const denied = this.hostOnly(playerId);
    if (denied) return denied;
    const humans = this.seats.filter((s) => !s.isAI);
    if (humans.length + count > this.settings.slots) return err('room_full', 'Slot tidak cukup.');
    const ai = this.seats.filter((s) => s.isAI).slice(0, count);
    const used = new Set([...humans, ...ai].map((s) => s.name.toLowerCase()));
    for (const [base, persona] of AI_SEATS) {
      if (ai.length >= count) break;
      const name = used.has(base.toLowerCase()) ? `${base} AI` : base;
      if (used.has(name.toLowerCase())) continue;
      used.add(name.toLowerCase());
      ai.push({ id: randomBytes(6).toString('hex'), name, isAI: true, persona, ready: true, tokenHash: null, conn: null, droppedAt: null });
    }
    this.seats = [...humans, ...ai];
    this.sync();
    return OK;
  }
  kick(playerId: string, targetId: string): Ack {
    const denied = this.hostOnly(playerId);
    if (denied) return denied;
    if (targetId === playerId || !this.seat(targetId)) return err('bad_target', 'Pemain tidak valid.');
    if (this.seat(targetId)!.isAI) this.seats = this.seats.filter((s) => s.id !== targetId);
    else this.evict(targetId, 'host');
    this.sync();
    return OK;
  }
  private composition() { return this.settings.composition ?? PRESETS[this.settings.slots]!; }

  start(playerId: string): Ack {
    const denied = this.hostOnly(playerId);
    if (denied) return denied;
    if (this.seats.length !== this.settings.slots) return err('not_full', `Butuh ${this.settings.slots} pemain. Isi slot kosong dengan AI.`);
    const errors = validateComposition(this.composition(), this.seats.length);
    if (errors.length) return err('bad_composition', errors.join(' '));
    const waiting = this.seats.filter((s) => !s.isAI && s.id !== this.hostId && (!s.ready || !s.conn));
    if (waiting.length) return err('not_ready', `Belum siap: ${waiting.map((s) => s.name).join(', ')}.`);
    this.chat = [];
    for (const s of this.seats) s.conn?.emit('chat:history', []);
    this.game = createGame({
      id: randomUUID(), now: Date.now(), composition: this.composition(),
      seats: this.seats.map(({ id, name, isAI }) => ({ id, name, isAI })),
      settings: {
        discussionMs: this.settings.discussionSec * 1000, peacefulFirstNight: this.settings.peacefulFirstNight,
        revealRoleOnDeath: this.settings.revealRoleOnDeath, replaceKickedWithAi: this.settings.replaceKickedWithAi,
      },
    });
    this.talk = this.startTalk(this.game);
    this.log('match_started', { code: this.code, match: this.game.id, players: this.seats.length });
    this.sync();
    return OK;
  }
  rematch(playerId: string): Ack {
    const denied = this.hostOnly(playerId, false);
    if (denied) return denied;
    if (this.game?.phase !== 'GAME_END') return err('not_ended', 'Pertandingan belum selesai.');
    this.talk?.stop();
    this.talk = null;
    this.game = null;
    this.chat = [];
    const count = this.seats.filter((s) => s.isAI).length;
    this.seats = this.seats.filter((s) => !s.isAI && s.conn);
    for (const s of this.seats) { s.ready = false; s.conn?.emit('chat:history', []); }
    return this.setAi(playerId, Math.min(count, MAX_PLAYERS - this.seats.length, this.settings.slots - this.seats.length));
  }

  // ---------- Game ----------
  private act(fn: (g: GameState, now: number) => EngineResult): Ack {
    if (!this.game) return err('no_game', 'Pertandingan belum dimulai.');
    const r = fn(this.game, Date.now());
    if (r.ok) this.sync();
    return r;
  }
  choose(playerId: string, input: ChoiceInput) { return this.act((g, now) => choose(g, playerId, input, now)); }
  readyToVote(playerId: string, phaseId: number) { return this.act((g, now) => readyToVote(g, playerId, phaseId, now)); }
  revealMayor(playerId: string) { return this.act((g, now) => revealMayor(g, playerId, now)); }

  // ---------- Chat ----------
  say(playerId: string, channel: Channel, text: string): Ack {
    const seat = this.seat(playerId)!;
    const audience = this.audience(playerId, channel);
    if (!audience) return err('chat_closed', 'Kamu tidak bisa bicara di kanal ini sekarang.');
    const msg: StoredMessage = {
      id: ++this.chatId, channel, fromId: seat.id, fromName: seat.name, isAI: seat.isAI,
      text: text.replace(/[\p{Cc}\p{Cf}]+/gu, ' '), at: Date.now(), audience: new Set(audience),
    };
    this.chat.push(msg);
    if (this.chat.length > CHAT_KEEP) this.chat.shift();
    for (const s of this.seats) if (msg.audience.has(s.id)) s.conn?.emit('chat:message', strip(msg));
    if (this.game) this.talk?.onMessage(strip(msg), this.game.phase);
    return OK;
  }
  private startTalk(g: GameState) {
    return new Conversation(this.talker, {
      settings: () => this.settings,
      view: (id) => buildPlayerView(g, id),
      chatFor: (id) => this.chat.filter((m) => m.audience.has(id)).map(strip),
      persona: (id) => this.seat(id)?.persona ?? 'logis',
      canSay: (id, channel) => this.game === g && g.phase !== 'GAME_END' && this.audience(id, channel) !== null,
      say: (id, channel, text) => { this.say(id, channel, text); },
    }, () => g.players.filter((p) => p.isAI && p.alive && !p.removed).map((p) => p.id), this.talkPace);
  }
  /** Siapa yang menerima pesan; null bila pengirim tidak berhak. Dihitung saat kirim dan tidak berubah lagi. */
  private audience(playerId: string, channel: Channel): string[] | null {
    const g = this.game;
    const everyone = this.seats.map((s) => s.id);
    if (!g || g.phase === 'GAME_END') return channel === 'public' ? everyone : null;
    const view = buildPlayerView(g, playerId);
    if (channel === 'public') {
      const open = ['MORNING', 'HUNTER', 'DISCUSSION', 'VOTE', 'RESOLUTION'].includes(g.phase);
      return open && view.you.alive && !view.you.silenced ? everyone : null;
    }
    if (channel === 'wolf') {
      if (g.phase !== 'NIGHT' || !view.you.alive || view.you.faction !== 'werewolf') return null;
      return [playerId, ...view.players.filter((p) => p.id !== playerId && p.alive && p.role && buildPlayerView(g, p.id).you.faction === 'werewolf').map((p) => p.id)];
    }
    return view.you.alive ? null : g.players.filter((p) => !p.alive && !p.removed).map((p) => p.id);
  }
  report(playerId: string, targetId: string, reason: string): Ack {
    if (!this.seat(targetId) || targetId === playerId) return err('bad_target', 'Pemain tidak valid.');
    this.log('player_report', {
      code: this.code, match: this.game?.id ?? null, from: playerId, target: targetId, reason,
      excerpt: this.chat.filter((m) => m.channel === 'public' && m.fromId === targetId).slice(-10).map((m) => m.text),
    });
    return OK;
  }

  // ---------- Sinkronisasi ----------
  roomView(youId: string): RoomView {
    const composition = this.composition();
    return {
      code: this.code, youId, hostId: this.hostId, settings: this.settings, composition,
      compositionErrors: validateComposition(composition, this.settings.slots), inGame: !!this.game, aiTalk: this.talker.status(),
      seats: this.seats.map((s) => ({
        id: s.id, name: s.name, isAI: s.isAI, persona: s.persona, ready: s.ready, isHost: s.id === this.hostId,
        status: s.isAI ? 'ai' : s.conn ? 'connected' : 'reconnecting',
      })),
    };
  }
  private sync() {
    const now = Date.now();
    for (const s of this.seats) {
      if (!s.conn) continue;
      const payload: SyncPayload = { room: this.roomView(s.id), game: this.game && buildPlayerView(this.game, s.id), serverNow: now };
      s.conn.emit('sync', payload);
    }
    this.schedule();
    this.driveAi();
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const due = this.game && nextDue(this.game);
    if (due) this.timer = setTimeout(() => this.onTimer(), Math.max(0, due - Date.now()));
  }
  private onTimer() {
    const g = this.game;
    if (!g) return;
    const humans = g.players.filter((p) => !p.isAI).map((p) => p.id);
    const advanced = tick(g, Date.now());
    for (const id of humans) {
      const p = g.players.find((x) => x.id === id)!;
      if (p.isAI || p.removed) this.evict(id, 'afk');
    }
    if (g.phase === 'GAME_END' && advanced) this.log('match_ended', { code: this.code, match: g.id, rounds: g.round, winner: g.result?.winner, aiCalls: this.talk?.calls });
    if (advanced) this.afterDeparture(); else this.schedule();
  }

  /** Dipicu event: sekali per kursi AI per fase, ditambah kursi yang baru diambil alih. */
  private driveAi() {
    const g = this.game;
    if (!g) return;
    this.talk?.onPhase(g.phase, g.phaseId, g.deadline - g.startedAt);
    const key = `${g.id}:${g.phaseId}`;
    const fresh = key !== this.aiPhase;
    if (fresh) { this.aiTimers.forEach(clearTimeout); this.aiTimers = []; this.aiPhase = key; this.aiAsked.clear(); }
    for (const p of g.players) {
      if (!p.isAI || p.removed || this.aiAsked.has(p.id)) continue;
      const view = buildPlayerView(g, p.id);
      if (!view.slots.length || view.slots.every((s) => s.current)) continue;
      this.aiAsked.add(p.id);
      const room = g.deadline - Date.now() - 2_000;
      const delay = Math.max(0, Math.min(room, 2_000 + secureRng(8_000)));
      this.aiTimers.push(setTimeout(() => void this.askAi(g, p.id), delay));
    }
  }
  private aiAsked = new Set<string>();
  private async askAi(g: GameState, playerId: string) {
    try {
      const choices = await this.brain.decide(buildPlayerView(g, playerId), this.talk?.suspicion.get(playerId));
      if (this.game !== g) return;
      for (const c of choices) {
        const r = choose(g, playerId, c, Date.now());
        if (!r.ok && r.error !== 'stale_phase' && r.error !== 'phase_locked') this.log('ai_rejected', { code: this.code, error: r.error });
      }
      this.sync();
    } catch (e) { this.log('ai_error', { code: this.code, error: String(e) }); }
  }
}
const strip = ({ audience: _a, ...m }: StoredMessage): ChatMessage => m;
