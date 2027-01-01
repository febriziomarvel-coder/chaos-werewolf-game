import { ROLES, type RoleId } from './roles';

export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 16;
export type Composition = Partial<Record<RoleId, number>>;

const BASE6: Composition = { werewolf: 2, seer: 1, doctor: 1, hunter: 1, villager: 1 };
/** 10–16 pemain memakai satu serigala lebih sedikit dari contoh brief; alasannya di GDD §8. */
export const PRESETS: Record<number, Composition> = {
  6: BASE6,
  7: { ...BASE6, villager: 2 },
  8: { werewolf: 2, seer: 1, doctor: 1, hunter: 1, mayor: 1, villager: 2 },
  9: { werewolf: 2, seer: 1, doctor: 1, hunter: 1, mayor: 1, villager: 2, jester: 1 },
  10: { werewolf: 1, wolf_cub: 1, seer: 1, doctor: 1, witch: 1, hunter: 1, villager: 3, jester: 1 },
  11: { werewolf: 2, seer: 1, doctor: 1, witch: 1, hunter: 1, detective: 1, villager: 3, survivor: 1 },
  12: { werewolf: 1, alpha_werewolf: 1, seer: 1, doctor: 1, witch: 1, hunter: 1, bodyguard: 1, tracker: 1, villager: 3, jester: 1 },
  13: { werewolf: 1, silencer: 1, seer: 1, apprentice_seer: 1, doctor: 1, witch: 1, hunter: 1, sheriff: 1, tracker: 1, villager: 3, cursed: 1 },
  14: { werewolf: 2, wolf_cub: 1, seer: 1, apprentice_seer: 1, doctor: 1, witch: 1, hunter: 1, bodyguard: 1, detective: 1, sheriff: 1, villager: 2, jester: 1 },
  15: { werewolf: 2, wolf_shaman: 1, seer: 1, apprentice_seer: 1, doctor: 1, witch: 1, hunter: 1, mayor: 1, bodyguard: 1, tracker: 1, villager: 3, survivor: 1 },
  16: { werewolf: 1, alpha_werewolf: 1, silencer: 1, seer: 1, apprentice_seer: 1, doctor: 1, witch: 1, hunter: 1, mayor: 1, sheriff: 1, detective: 1, bodyguard: 1, villager: 3, jester: 1 },
};

export const expand = (c: Composition): RoleId[] =>
  (Object.entries(c) as [RoleId, number][]).flatMap(([id, n]) => Array<RoleId>(n).fill(id));

export const maxWolves = (players: number) => Math.floor(players * 0.35);
export const maxSpecials = (players: number) => (players >= 12 ? 2 : 1);

/** Mengembalikan daftar kesalahan; kosong berarti valid. */
export function validateComposition(c: Composition, players: number): string[] {
  const errors: string[] = [];
  const entries = Object.entries(c) as [RoleId, number][];
  for (const [id, n] of entries) {
    const role = ROLES[id];
    if (!role) { errors.push(`Role "${id}" tidak dikenal atau belum tersedia.`); continue; }
    if (!Number.isInteger(n) || n < 0) errors.push(`Jumlah ${role.name} tidak valid.`);
    else if (n > role.max) errors.push(`${role.name} maksimal ${role.max}.`);
  }
  if (errors.length) return errors;

  if (players < MIN_PLAYERS || players > MAX_PLAYERS) errors.push(`Jumlah pemain harus ${MIN_PLAYERS}–${MAX_PLAYERS}.`);
  const total = entries.reduce((s, [, n]) => s + n, 0);
  if (total !== players) errors.push(`Jumlah role (${total}) harus sama dengan jumlah pemain (${players}).`);
  const count = (g: string) => entries.reduce((s, [id, n]) => s + (ROLES[id].group === g ? n : 0), 0);
  const wolves = count('werewolf');
  if (wolves < 1) errors.push('Minimal satu serigala.');
  if (wolves > maxWolves(players)) errors.push(`Serigala maksimal ${maxWolves(players)} untuk ${players} pemain.`);
  if (count('special') > maxSpecials(players)) errors.push(`Role spesial maksimal ${maxSpecials(players)} untuk ${players} pemain.`);
  if (c.apprentice_seer && !c.seer) errors.push('Apprentice Seer membutuhkan Seer.');
  return errors;
}
