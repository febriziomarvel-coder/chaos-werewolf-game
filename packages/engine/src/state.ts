import type { Choice, Composition, LogEntry, Phase, RoleId, SlotId, Winner } from '@wsc/shared';
import type { Rng } from './rng';

export const TIMING = {
  reveal: 12_000, action: 60_000, morning: 8_000, resolution: 8_000, countdown: 5_000,
  grace: 120_000, returnWindow: 15_000, serverLate: 3_000,
};
export const MAX_STRIKES = 2;
export const QUIET_ROUNDS_DRAW = 4;

export interface GameSettings {
  discussionMs: number; peacefulFirstNight: boolean; revealRoleOnDeath: boolean; replaceKickedWithAi: boolean;
}
export type DeathCause = 'wolf' | 'serial_killer' | 'sheriff' | 'guilt' | 'poison' | 'guarding' | 'hunter' | 'lynch' | 'removed';

export interface GPlayer {
  id: string; name: string; isAI: boolean;
  assignedRole: RoleId; role: RoleId;
  alive: boolean; cause: DeathCause | null;
  connected: boolean; disconnectedAt: number | null; reconnectedAt: number | null; graceUsed: number;
  strikes: number; removed: boolean;
  healUsed: boolean; poisonUsed: boolean; bulletUsed: boolean; vests: number;
  lastProtect: string | null; lastSilence: string | null;
  mayorRevealed: boolean; silenced: boolean; readyToVote: boolean; lynched: boolean;
  privateLog: LogEntry[];
}
/** Hanya untuk server: audit/debug. Jangan pernah dikirim ke client. */
export type AuditEvent = { round: number; phase: Phase; type: string } & Record<string, unknown>;

export interface GameState {
  id: string; settings: GameSettings; rng: Rng;
  phase: Phase; phaseId: number; round: number;
  startedAt: number; deadline: number; countdownEndsAt: number | null;
  players: GPlayer[];
  choices: Record<string, Partial<Record<SlotId, Choice>>>;
  pendingHunter: string | null; afterHunter: 'DISCUSSION' | 'NIGHT';
  cubRageRound: number | null;
  quietRounds: number; deathsThisRound: number;
  lastVote: { voterId: string; targetId: string | null; weight: number }[] | null;
  publicLog: LogEntry[]; audit: AuditEvent[];
  result: { winner: Winner; winnerIds: string[] } | null;
}
export interface SeatInput { id: string; name: string; isAI: boolean }
export interface CreateInput {
  id: string; seats: SeatInput[]; composition: Composition; settings: GameSettings; now: number; rng?: Rng;
}
export type EngineResult = { ok: true } | { ok: false; error: string; message: string };
