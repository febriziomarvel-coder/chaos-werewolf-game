import type { RoleId, SlotId } from '@wsc/shared';
import { choose, createGame, nextDue, tick, type GameSettings, type GameState, type Rng } from '../src';

export const SETTINGS: GameSettings = { discussionMs: 120_000, peacefulFirstNight: false, revealRoleOnDeath: true, replaceKickedWithAi: false };
export const seeded = (seed: number): Rng => (n) => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
};
/** Match dengan role yang sudah ditentukan: p0 = roles[0], dst. Melewati validator supaya interaksi bisa diisolasi. */
export function rig(roles: RoleId[], settings: Partial<GameSettings> = {}): GameState {
  const s = createGame({
    id: 't', now: 0, rng: seeded(7), settings: { ...SETTINGS, ...settings },
    seats: Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isAI: false })),
    composition: { werewolf: 2, villager: 4 },
  });
  const proto = s.players[0]!;
  s.players = roles.map((role, i) => ({ ...proto, id: `p${i}`, name: `P${i}`, role, assignedRole: role, privateLog: [] }));
  return s;
}
export class Driver {
  now = 0;
  constructor(public s: GameState) {}
  pick(i: number, slot: SlotId, targets: number[], option?: string) {
    return choose(this.s, `p${i}`, { phaseId: this.s.phaseId, slot, option, targets: targets.map((t) => `p${t}`) }, this.now);
  }
  advance() { this.now = nextDue(this.s)!; tick(this.s, this.now); return this.s.phase; }
  until(phase: string, max = 12) {
    for (let i = 0; i < max && this.s.phase !== phase; i++) this.advance();
    if (this.s.phase !== phase) throw new Error(`Tidak mencapai ${phase}, berhenti di ${this.s.phase}`);
    return this;
  }
  p(i: number) { return this.s.players[i]!; }
  note(i: number) { return this.p(i).privateLog.map((l) => l.text).join('\n'); }
}
