import { ROLES, type ChoiceOption, type SlotId } from '@wsc/shared';
import type { GameState, GPlayer } from './state';

export const isWolf = (p: GPlayer) => ROLES[p.role].faction === 'werewolf';
export const living = (s: GameState) => s.players.filter((p) => p.alive);
export const find = (s: GameState, id: string) => s.players.find((p) => p.id === id);

type SlotDef = {
  label: string;
  /** Aksi yang membunuh/melindungi dimatikan pada malam pertama tenang. */
  lethal?: boolean;
  options: (s: GameState, me: GPlayer) => ChoiceOption[];
};
const ids = (ps: GPlayer[]) => ps.map((p) => p.id);
const one = (label: string, targets: GPlayer[], id = 'use', n = 1): ChoiceOption => ({
  id, label, targets: ids(targets), count: { min: n, max: n },
});
const others = (s: GameState, me: GPlayer) => living(s).filter((p) => p.id !== me.id);
const prey = (s: GameState) => living(s).filter((p) => !isWolf(p));

/** Satu entri per aksi. Menambah role = tambah ROLES di shared, entri di sini, dan resolusinya di night.ts. */
export const SLOTS: Record<SlotId, SlotDef> = {
  wolf_kill: {
    label: 'Mangsa kawanan', lethal: true,
    options: (s) => {
      const max = s.cubRageRound === s.round ? 2 : 1;
      return [{ id: 'use', label: max === 2 ? 'Terkam (hingga 2)' : 'Terkam', targets: ids(prey(s)), count: { min: 1, max } }];
    },
  },
  hex: { label: 'Kutukan', options: (s) => [one('Kutuk', prey(s))] },
  silence: { label: 'Pembungkaman', options: (s, me) => [one('Bungkam', prey(s).filter((p) => p.id !== me.lastSilence))] },
  see: { label: 'Penglihatan', options: (s, me) => [one('Lihat', others(s, me))] },
  compare: { label: 'Penyelidikan', options: (s, me) => [one('Bandingkan dua pemain', others(s, me), 'use', 2)] },
  track: { label: 'Pelacakan', options: (s, me) => [one('Lacak', others(s, me))] },
  protect: { label: 'Perlindungan', lethal: true, options: (s, me) => [one('Lindungi', living(s).filter((p) => p.id !== me.lastProtect))] },
  guard: { label: 'Penjagaan', lethal: true, options: (s, me) => [one('Jaga', others(s, me))] },
  witch: {
    label: 'Ramuan', lethal: true,
    options: (s, me) => [
      ...(me.healUsed ? [] : [one('Ramuan penyelamat', living(s), 'heal')]),
      ...(me.poisonUsed ? [] : [one('Racun', others(s, me), 'poison')]),
    ],
  },
  shoot: { label: 'Peluru', lethal: true, options: (s, me) => (me.bulletUsed || s.round < 2 ? [] : [one('Tembak', others(s, me))]) },
  sk_kill: { label: 'Pembunuhan', lethal: true, options: (s, me) => [one('Bunuh', others(s, me))] },
  vest: { label: 'Rompi', lethal: true, options: (_s, me) => (me.vests > 0 ? [one('Pakai rompi', [me])] : []) },
  hunter_shot: { label: 'Tembakan terakhir', options: (s, me) => [one('Tembak', others(s, me))] },
  vote: { label: 'Voting', options: (s, me) => [one('Gantung', others(s, me))] },
};

export interface OpenSlot { id: SlotId; label: string; options: ChoiceOption[] }

/** Satu-satunya penentu siapa boleh melakukan apa pada fase sekarang. */
export function openSlots(s: GameState, p: GPlayer): OpenSlot[] {
  let slotIds: SlotId[] = [];
  if (s.phase === 'NIGHT' && p.alive) slotIds = ROLES[p.role].nightSlots;
  else if (s.phase === 'VOTE' && p.alive) slotIds = ['vote'];
  else if (s.phase === 'HUNTER' && s.pendingHunter === p.id) slotIds = ['hunter_shot'];
  const calm = s.phase === 'NIGHT' && s.round === 1 && s.settings.peacefulFirstNight;
  return slotIds
    .filter((id) => !(calm && SLOTS[id].lethal))
    .map((id) => ({
      id, label: SLOTS[id].label,
      options: SLOTS[id].options(s, p).filter((o) => o.targets.length >= o.count.min),
    }))
    .filter((slot) => slot.options.length > 0);
}
