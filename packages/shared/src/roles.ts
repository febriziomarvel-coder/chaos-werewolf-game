export type Faction = 'village' | 'werewolf' | 'neutral';

export const ROLE_IDS = [
  'villager', 'seer', 'apprentice_seer', 'doctor', 'bodyguard', 'witch', 'hunter', 'sheriff', 'mayor', 'detective', 'tracker',
  'werewolf', 'alpha_werewolf', 'wolf_shaman', 'wolf_cub', 'silencer',
  'jester', 'serial_killer', 'survivor', 'cursed',
] as const;
export type RoleId = (typeof ROLE_IDS)[number];

export const SLOT_IDS = [
  'wolf_kill', 'hex', 'silence', 'see', 'compare', 'track', 'protect', 'guard', 'witch', 'shoot', 'sk_kill', 'vest',
  'hunter_shot', 'vote',
] as const;
export type SlotId = (typeof SLOT_IDS)[number];

export interface RoleDef {
  id: RoleId;
  name: string;
  /** Faksi awal. Cursed mulai sebagai village dan bisa berubah. */
  faction: Faction;
  /** Kelompok slot dalam tabel komposisi. */
  group: 'village' | 'werewolf' | 'special';
  /** Maksimum per match. */
  max: number;
  description: string;
  win: string;
  /** Aksi malam yang dimiliki. Ketersediaan per malam ditentukan engine. */
  nightSlots: SlotId[];
}

const VILLAGE_WIN = 'Semua serigala dan Serial Killer tersingkir.';
const WOLF_WIN = 'Jumlah serigala menyamai atau melebihi sisa pemain lain, dan tidak ada Serial Killer.';

const def = (
  id: RoleId, name: string, group: RoleDef['group'], max: number, nightSlots: SlotId[], description: string, win?: string,
): RoleDef => ({
  id, name, group, max, nightSlots, description,
  faction: id === 'cursed' ? 'village' : group === 'special' ? 'neutral' : group,
  win: win ?? (group === 'werewolf' ? WOLF_WIN : VILLAGE_WIN),
});

const MANY = 20;
export const ROLES: Record<RoleId, RoleDef> = {
  villager: def('villager', 'Villager', 'village', MANY, [], 'Warga biasa. Senjatamu adalah logika, suara, dan hak pilih.'),
  seer: def('seer', 'Seer', 'village', 1, ['see'], 'Tiap malam, lihat apakah seorang pemain serigala atau bukan.'),
  apprentice_seer: def('apprentice_seer', 'Apprentice Seer', 'village', 1, [], 'Jika Seer mati, kamu menggantikannya.'),
  doctor: def('doctor', 'Doctor', 'village', 1, ['protect'], 'Tiap malam, lindungi satu pemain. Tidak boleh orang yang sama dua malam beruntun.'),
  bodyguard: def('bodyguard', 'Bodyguard', 'village', 1, ['guard'], 'Tiap malam, jaga satu pemain. Jika ia diserang, kamu yang mati menggantikannya.'),
  witch: def('witch', 'Witch', 'village', 1, ['witch'], 'Punya satu ramuan penyelamat dan satu racun. Satu ramuan per malam, masing-masing sekali pakai.'),
  hunter: def('hunter', 'Hunter', 'village', 1, [], 'Saat kamu mati, kamu boleh menembak satu pemain.'),
  sheriff: def('sheriff', 'Sheriff', 'village', 1, ['shoot'], 'Punya satu peluru mulai malam kedua. Jika yang tewas warga Village, kamu ikut mati.'),
  mayor: def('mayor', 'Mayor', 'village', 1, [], 'Di siang hari kamu bisa membuka jati diri. Setelah itu suaramu bernilai dua.'),
  detective: def('detective', 'Detective', 'village', 1, ['compare'], 'Tiap malam, bandingkan dua pemain: sefaksi atau tidak.'),
  tracker: def('tracker', 'Tracker', 'village', 1, ['track'], 'Tiap malam, lacak satu pemain dan lihat siapa yang ia kunjungi.'),
  werewolf: def('werewolf', 'Werewolf', 'werewolf', MANY, ['wolf_kill'], 'Bersama kawanan, pilih satu mangsa tiap malam.'),
  alpha_werewolf: def('alpha_werewolf', 'Alpha Werewolf', 'werewolf', 1, ['wolf_kill'], 'Tampak bukan serigala di mata Seer. Pilihanmu memutus suara kawanan yang seri.'),
  wolf_shaman: def('wolf_shaman', 'Wolf Shaman', 'werewolf', 1, ['wolf_kill', 'hex'], 'Tiap malam, kutuk satu pemain agar tampak seperti serigala di mata Seer.'),
  wolf_cub: def('wolf_cub', 'Wolf Cub', 'werewolf', 1, ['wolf_kill'], 'Jika kamu mati, kawanan boleh memangsa dua pemain pada malam berikutnya.'),
  silencer: def('silencer', 'Silencer', 'werewolf', 1, ['wolf_kill', 'silence'], 'Tiap malam, bungkam satu pemain agar tidak bisa bicara esok siang.'),
  jester: def('jester', 'Jester', 'special', 1, [], 'Buat warga cukup curiga untuk menggantungmu.', 'Kamu digantung lewat voting siang.'),
  serial_killer: def('serial_killer', 'Serial Killer', 'special', 1, ['sk_kill'], 'Bunuh satu pemain tiap malam. Kamu kebal gigitan serigala.', 'Kamu hidup dan pemain tersisa paling banyak dua.'),
  survivor: def('survivor', 'Survivor', 'special', 1, ['vest'], 'Punya dua rompi yang melindungimu semalam.', 'Kamu masih hidup saat permainan berakhir, siapa pun pemenangnya.'),
  cursed: def('cursed', 'Cursed', 'special', 1, [], 'Warga yang menyimpan darah serigala. Jika digigit, kamu menjadi Werewolf.'),
};
