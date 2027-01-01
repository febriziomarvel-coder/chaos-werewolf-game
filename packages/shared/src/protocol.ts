import { z } from 'zod';
import { MAX_PLAYERS, MIN_PLAYERS, type Composition } from './composition';
import { ROLE_IDS, SLOT_IDS, type Faction, type RoleId, type SlotId } from './roles';

// ---------- Room ----------
export interface RoomSettings {
  slots: number;
  discussionSec: number;
  /** null = pakai preset sesuai jumlah slot. */
  composition: Composition | null;
  peacefulFirstNight: boolean;
  revealRoleOnDeath: boolean;
  replaceKickedWithAi: boolean;
  /** Seberapa sering AI mengobrol; memengaruhi pemakaian kuota. */
  aiChat: 'off' | 'hemat' | 'ramai';
  /** Kualitas penalaran, bukan akses informasi. */
  aiLevel: 'santai' | 'jago';
}
export const DEFAULT_SETTINGS: RoomSettings = {
  slots: 8, discussionSec: 120, composition: null, peacefulFirstNight: true, revealRoleOnDeath: true, replaceKickedWithAi: true,
  aiChat: 'hemat', aiLevel: 'jago',
};

export interface SeatView {
  id: string; name: string; isAI: boolean; persona: string | null; ready: boolean;
  isHost: boolean; status: 'connected' | 'reconnecting' | 'ai';
}
export interface RoomView {
  code: string; youId: string; hostId: string; seats: SeatView[]; settings: RoomSettings;
  composition: Composition; compositionErrors: string[]; inGame: boolean;
  /** off = server tanpa API key; limited = kuota sedang habis. */
  aiTalk: 'on' | 'limited' | 'off';
}

// ---------- Game ----------
export type Phase =
  | 'ROLE_REVEAL' | 'NIGHT' | 'MORNING' | 'HUNTER' | 'DISCUSSION' | 'VOTE' | 'RESOLUTION' | 'GAME_END';
export type Winner = 'village' | 'werewolf' | 'serial_killer' | 'draw';

export interface ChoiceOption { id: string; label: string; targets: string[]; count: { min: number; max: number } }
export interface Choice { option: string; targets: string[] } // targets kosong = lewati / abstain
export interface SlotView { id: SlotId; label: string; options: ChoiceOption[]; current: Choice | null }
export interface LogEntry { round: number; phase: Phase; text: string }

export interface PlayerPublic {
  id: string; name: string; isAI: boolean; alive: boolean; connected: boolean; removed: boolean;
  /** Hanya terisi bila penerima berhak tahu. */
  role: RoleId | null;
  mayor: boolean; silenced: boolean;
  /** Hanya terisi saat VOTE; null pada fase lain supaya role aktif tidak bocor. */
  hasVoted: boolean | null;
}
export interface PlayerView {
  matchId: string; phase: Phase; phaseId: number; round: number;
  startedAt: number; deadline: number; countdownEndsAt: number | null;
  you: {
    id: string; role: RoleId; faction: Faction; alive: boolean; strikes: number;
    silenced: boolean; readyToVote: boolean; canRevealMayor: boolean;
  };
  players: PlayerPublic[];
  slots: SlotView[];
  /** Pilihan mangsa sesama serigala; hanya untuk serigala hidup saat NIGHT. */
  packPicks: { playerId: string; targets: string[] }[] | null;
  publicLog: LogEntry[];
  privateLog: LogEntry[];
  lastVote: { voterId: string; targetId: string | null; weight: number }[] | null;
  readyCount: { ready: number; total: number } | null;
  result: { winner: Winner; winnerIds: string[] } | null;
}

// ---------- Chat ----------
export const CHANNELS = ['public', 'wolf', 'dead'] as const;
export type Channel = (typeof CHANNELS)[number];
export interface ChatMessage { id: number; channel: Channel; fromId: string; fromName: string; isAI: boolean; text: string; at: number }

// ---------- Event schema ----------
const name = z.string().trim().min(2).max(20).regex(/^[\p{L}\p{N}\p{M} ._-]+$/u);
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/);
const pid = z.string().min(1).max(24);

export const schemas = {
  'room:create': z.object({ name }).strict(),
  'room:join': z.object({ code, name }).strict(),
  'room:resume': z.object({ code, token: z.string().length(43) }).strict(),
  'room:leave': z.object({}).strict(),
  'room:ready': z.object({ ready: z.boolean() }).strict(),
  'room:settings': z.object({
    slots: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS),
    discussionSec: z.number().int().min(30).max(300),
    composition: z.partialRecord(z.enum(ROLE_IDS), z.number().int().min(0).max(MAX_PLAYERS)).nullable(),
    peacefulFirstNight: z.boolean(),
    revealRoleOnDeath: z.boolean(),
    replaceKickedWithAi: z.boolean(),
    aiChat: z.enum(['off', 'hemat', 'ramai']),
    aiLevel: z.enum(['santai', 'jago']),
  }).partial().strict(),
  'room:set_ai': z.object({ count: z.number().int().min(0).max(MAX_PLAYERS - 1) }).strict(),
  'room:kick': z.object({ playerId: pid }).strict(),
  'game:start': z.object({}).strict(),
  'game:choose': z.object({
    phaseId: z.number().int(), slot: z.enum(SLOT_IDS), option: z.string().max(16).optional(), targets: z.array(pid).max(2),
  }).strict(),
  'game:ready_vote': z.object({ phaseId: z.number().int() }).strict(),
  'game:mayor_reveal': z.object({}).strict(),
  'game:rematch': z.object({}).strict(),
  'chat:send': z.object({ channel: z.enum(CHANNELS), text: z.string().trim().min(1).max(300) }).strict(),
  'player:report': z.object({ playerId: pid, reason: z.string().trim().min(3).max(300) }).strict(),
} as const;

export type EventName = keyof typeof schemas;
export type Payload<E extends EventName> = z.input<(typeof schemas)[E]>;
export type Parsed<E extends EventName> = z.output<(typeof schemas)[E]>;
export type ChoiceInput = Parsed<'game:choose'>;
export type Ack<T = unknown> = { ok: true; data?: T } | { ok: false; error: string; message: string };
export interface SyncPayload { room: RoomView; game: PlayerView | null; serverNow: number }
export interface SessionData { code: string; token: string; playerId: string }

// ---------- Kabel WebSocket (/ws) ----------
/** Client → server. Teks "ping" dijawab "pong" untuk mendeteksi koneksi mati. */
export interface ClientFrame { i: number; e: EventName; d: unknown }
/** Server → client: balasan untuk `i`, atau event. */
export type ServerFrame = { i: number; r: Ack } | { e: string; d: unknown };
export const PING_MS = 10_000;
/** Tanpa kabar selama ini, koneksi dianggap putus. */
export const DEAD_MS = 25_000;
