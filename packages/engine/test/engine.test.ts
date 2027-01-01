import { describe, expect, it } from 'vitest';
import { expand, PRESETS, ROLES, validateComposition, type RoleId } from '@wsc/shared';
import { buildPlayerView, choose, createGame, nextDue, readyToVote, removePlayer, setConnected, shuffle, tick } from '../src';
import { Driver, rig, seeded, SETTINGS } from './helpers';

const V: RoleId = 'villager';
const start = (roles: RoleId[], settings = {}) => new Driver(rig(roles, settings)).until('NIGHT');

describe('pembagian role', () => {
  it('semua preset valid dan validator menolak komposisi buruk', () => {
    for (let n = 6; n <= 16; n++) expect(validateComposition(PRESETS[n]!, n)).toEqual([]);
    const bad = (c: object, n: number) => expect(validateComposition(c, n).length).toBeGreaterThan(0);
    bad({ werewolf: 3, villager: 3 }, 6);
    bad({ villager: 6 }, 6);
    bad({ werewolf: 1, seer: 2, villager: 3 }, 6);
    bad({ werewolf: 1, apprentice_seer: 1, villager: 4 }, 6);
    bad({ werewolf: 1, villager: 4 }, 6);
    bad({ cupid: 1, werewolf: 1, villager: 4 }, 6);
  });

  it('distribusi merata: tiap kursi mendapat tiap role dengan peluang setara (chi-square)', () => {
    const roles = ['a', 'b', 'c', 'd', 'e', 'f'];
    const N = 60_000;
    const counts = roles.map(() => roles.map(() => 0));
    const rng = seeded(42);
    for (let k = 0; k < N; k++) shuffle(roles, rng).forEach((r, seat) => counts[seat]![roles.indexOf(r)]!++);
    const exp = N / 6;
    const chi = counts.flat().reduce((t, c) => t + (c - exp) ** 2 / exp, 0);
    expect(chi).toBeLessThan(52.6); // df=25, p=0.001
  });

  it('createGame membagi tepat sesuai komposisi dan tidak dipengaruhi nama atau status AI', () => {
    const make = (ai: boolean, name: string) => createGame({
      id: 'x', now: 0, rng: seeded(5), settings: SETTINGS, composition: PRESETS[10]!,
      seats: Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: name + i, isAI: ai })),
    }).players.map((p) => p.role);
    expect(make(true, 'bot')).toEqual(make(false, 'orang'));
    expect(make(true, 'a').sort()).toEqual(expand(PRESETS[10]!).sort());
  });
});

describe('timer', () => {
  it('fase terkunci tepat 60 detik bila ada yang belum memilih', () => {
    const d = start(['werewolf', 'seer', V, V, V, V]);
    const t0 = d.now;
    d.pick(0, 'wolf_kill', [2]);
    expect(nextDue(d.s)).toBe(t0 + 60_000);
    expect(tick(d.s, t0 + 59_999)).toBe(false);
    expect(tick(d.s, t0 + 60_000)).toBe(true);
    expect(d.s.phase).toBe('MORNING');
  });

  it('5 detik setelah lengkap; perubahan mengulang, kiriman identik tidak', () => {
    const d = start(['werewolf', 'seer', V, V, V, V]);
    const t0 = d.now;
    d.pick(0, 'wolf_kill', [2]);
    d.now = t0 + 10_000; d.pick(1, 'see', [0]);
    expect(nextDue(d.s)).toBe(t0 + 15_000);
    d.now = t0 + 13_000; d.pick(1, 'see', [0]);
    expect(nextDue(d.s)).toBe(t0 + 15_000);
    d.pick(1, 'see', [3]);
    expect(nextDue(d.s)).toBe(t0 + 18_000);
  });

  it('countdown tidak pernah melewati batas 60 detik', () => {
    const d = start(['werewolf', 'seer', V, V, V, V]);
    const t0 = d.now;
    d.pick(0, 'wolf_kill', [2]);
    d.now = t0 + 58_000; d.pick(1, 'see', [0]);
    expect(nextDue(d.s)).toBe(t0 + 60_000);
  });

  it('race: pilihan setelah waktu lock atau dari fase lama ditolak walau tick belum jalan', () => {
    const d = start(['werewolf', V, V, V, V, V]);
    const old = d.s.phaseId;
    d.pick(0, 'wolf_kill', [1]);
    d.now = nextDue(d.s)!;
    expect(d.pick(0, 'wolf_kill', [2])).toMatchObject({ error: 'phase_locked' });
    tick(d.s, d.now);
    expect(choose(d.s, 'p0', { phaseId: old, slot: 'wolf_kill', targets: ['p2'] }, d.now)).toMatchObject({ error: 'stale_phase' });
    expect(d.p(1).alive).toBe(false);
    expect(d.p(2).alive).toBe(true);
  });

  it('pemain terputus tidak menahan countdown', () => {
    const d = start(['werewolf', 'seer', V, V, V, V]);
    d.pick(0, 'wolf_kill', [2]);
    expect(d.s.countdownEndsAt).toBeNull();
    setConnected(d.s, 'p1', false, d.now);
    expect(d.s.countdownEndsAt).toBe(d.now + 5_000);
    setConnected(d.s, 'p1', true, d.now + 1_000);
    expect(d.s.countdownEndsAt).toBeNull();
  });

  it('diskusi berakhir 5 detik setelah semua yang hidup siap', () => {
    const d = start(['werewolf', V, V, V, V, V]).until('DISCUSSION');
    for (const p of d.s.players) readyToVote(d.s, p.id, d.s.phaseId, d.now);
    expect(nextDue(d.s)).toBe(d.now + 5_000);
    expect(d.advance()).toBe('VOTE');
  });
});

describe('aksi malam', () => {
  it('menolak target tidak sah dan aksi milik role lain', () => {
    const d = start(['werewolf', 'werewolf', 'seer', V, V, V]);
    expect(d.pick(0, 'wolf_kill', [1]).ok).toBe(false);
    expect(d.pick(3, 'wolf_kill', [4]).ok).toBe(false);
    expect(d.pick(3, 'vote', [4]).ok).toBe(false);
    expect(d.pick(2, 'see', [2]).ok).toBe(false);
    expect(d.pick(2, 'see', [3, 4]).ok).toBe(false);
  });

  it('kawanan: mayoritas menang, seri diputus Alpha', () => {
    const d = start(['werewolf', 'alpha_werewolf', V, V, V, V, V]);
    d.pick(0, 'wolf_kill', [2]); d.pick(1, 'wolf_kill', [3]); d.advance();
    expect([d.p(2).alive, d.p(3).alive]).toEqual([true, false]);
  });

  it('kawanan: anggota yang tidak memilih diabaikan; semua lewati = tanpa korban', () => {
    const d = start(['werewolf', 'werewolf', V, V, V, V, V]);
    d.pick(0, 'wolf_kill', [2]); d.advance();
    expect(d.p(2).alive).toBe(false);
    const e = start(['werewolf', V, V, V, V, V]);
    e.pick(0, 'wolf_kill', []); e.advance();
    expect(e.s.players.every((p) => p.alive)).toBe(true);
  });

  it('Seer: serigala terlihat, Alpha tersembunyi, kutukan Shaman menipu', () => {
    for (const [target, hex, want] of [[1, false, 'SERIGALA'], [2, false, 'BUKAN'], [4, false, 'BUKAN'], [4, true, 'adalah SERIGALA']] as const) {
      const d = start(['seer', 'wolf_shaman', 'alpha_werewolf', V, V, V, V, V]);
      d.pick(0, 'see', [target]);
      if (hex) d.pick(1, 'hex', [target]);
      d.advance();
      expect(d.note(0)).toContain(want);
    }
  });

  it('Seer yang tewas malam itu tidak menerima hasil', () => {
    const d = start(['seer', 'werewolf', V, V, V, V]);
    d.pick(0, 'see', [1]); d.pick(1, 'wolf_kill', [0]); d.advance();
    expect(d.note(0)).not.toContain('SERIGALA');
  });

  it('Doctor menyelamatkan dan tidak boleh target sama beruntun', () => {
    const d = start(['doctor', 'werewolf', V, V, V, V]);
    d.pick(0, 'protect', [2]); d.pick(1, 'wolf_kill', [2]); d.advance();
    expect(d.p(2).alive).toBe(true);
    for (const p of d.s.players) p.isAI = true; // hindari strike saat melompati voting
    d.s.players[3]!.isAI = false;
    d.until('NIGHT');
    expect(d.pick(0, 'protect', [2]).ok).toBe(false);
    expect(d.pick(0, 'protect', [3]).ok).toBe(true);
  });

  it('Bodyguard mati menggantikan target, kecuali diselamatkan Doctor', () => {
    const d = start(['bodyguard', 'werewolf', 'doctor', V, V, V]);
    d.pick(0, 'guard', [3]); d.pick(1, 'wolf_kill', [3]); d.advance();
    expect([d.p(0).alive, d.p(3).alive]).toEqual([false, true]);
    const e = start(['bodyguard', 'werewolf', 'doctor', V, V, V]);
    e.pick(0, 'guard', [3]); e.pick(1, 'wolf_kill', [3]); e.pick(2, 'protect', [0]); e.advance();
    expect(e.s.players.every((p) => p.alive)).toBe(true);
  });

  it('racun Witch menembus Doctor; ramuan penyelamat sekali pakai', () => {
    const d = start(['witch', 'werewolf', 'doctor', V, V, V]);
    d.pick(0, 'witch', [3], 'poison'); d.pick(2, 'protect', [3]); d.advance();
    expect(d.p(3).alive).toBe(false);
    const e = start(['witch', 'werewolf', V, V, V, V]);
    e.pick(0, 'witch', [3], 'heal'); e.pick(1, 'wolf_kill', [3]); e.advance();
    expect([e.p(3).alive, e.p(0).healUsed]).toEqual([true, true]);
  });

  it('Sheriff: tidak bisa malam pertama; menembak Village ikut mati', () => {
    const d = start(['sheriff', 'werewolf', V, V, V, V]);
    expect(d.pick(0, 'shoot', [2]).ok).toBe(false);
    d.s.round = 2;
    d.pick(0, 'shoot', [2]); d.advance();
    expect([d.p(0).alive, d.p(2).alive]).toEqual([false, false]);
  });

  it('Serial Killer kebal gigitan; Survivor selamat dengan rompi', () => {
    const d = start(['serial_killer', 'werewolf', 'survivor', V, V, V]);
    d.pick(0, 'sk_kill', [2]); d.pick(1, 'wolf_kill', [0]); d.pick(2, 'vest', [2]); d.advance();
    expect(d.s.players.every((p) => p.alive)).toBe(true);
    expect(d.p(2).vests).toBe(1);
  });

  it('Cursed melihat dirinya Villager, lalu berubah saat digigit', () => {
    const d = start(['cursed', 'werewolf', V, V, V, V]);
    expect(buildPlayerView(d.s, 'p0').you.role).toBe('villager');
    expect(JSON.stringify(buildPlayerView(d.s, 'p0'))).not.toContain('cursed');
    d.pick(1, 'wolf_kill', [0]); d.advance();
    expect(d.p(0)).toMatchObject({ alive: true, role: 'werewolf' });
    expect(buildPlayerView(d.s, 'p0').players[1]!.role).toBe('werewolf');
  });

  it('Detective dan Tracker mendapat hasil benar', () => {
    const d = start(['detective', 'tracker', 'werewolf', V, V, 'jester', V]);
    d.pick(0, 'compare', [3, 4]); d.pick(1, 'track', [2]); d.pick(2, 'wolf_kill', [6]); d.advance();
    expect(d.note(0)).toContain('SEFAKSI');
    expect(d.note(1)).toContain('P2 mengunjungi P6');
  });

  it('Silencer membungkam untuk satu siang', () => {
    const d = start(['silencer', V, V, V, V, V]);
    d.pick(0, 'silence', [1]); d.advance();
    expect(d.p(1).silenced).toBe(true);
    for (const p of d.s.players.slice(1)) p.isAI = true;
    d.until('NIGHT');
    expect(d.p(1).silenced).toBe(false);
    expect(d.pick(0, 'silence', [1]).ok).toBe(false);
  });

  it('Apprentice naik menjadi Seer; Wolf Cub mati memberi dua mangsa', () => {
    const d = start(['seer', 'apprentice_seer', 'werewolf', V, V, V, V]);
    d.pick(2, 'wolf_kill', [0]); d.advance();
    expect(d.p(1).role).toBe('seer');
    const e = start(['wolf_cub', 'werewolf', V, V, V, V, V, V]);
    for (const p of e.s.players.slice(1)) p.isAI = true;
    e.until('VOTE');
    for (let i = 1; i < 6; i++) e.pick(i, 'vote', [0]);
    e.until('NIGHT');
    expect(e.pick(1, 'wolf_kill', [2, 3]).ok).toBe(true);
    e.advance();
    expect([e.p(2).alive, e.p(3).alive]).toEqual([false, false]);
  });

  it('malam pertama tenang mematikan aksi mematikan, investigasi tetap jalan', () => {
    const d = start(['werewolf', 'seer', 'doctor', V, V, V], { peacefulFirstNight: true });
    expect(d.pick(0, 'wolf_kill', [3]).ok).toBe(false);
    expect(d.pick(2, 'protect', [3]).ok).toBe(false);
    expect(d.pick(1, 'see', [0]).ok).toBe(true);
  });
});

describe('voting dan kemenangan', () => {
  const vote = (roles: RoleId[], votes: number[][], mayor?: number) => {
    const d = start(roles).until('VOTE');
    if (mayor !== undefined) d.p(mayor).mayorRevealed = true;
    votes.forEach((t, i) => d.pick(i, 'vote', t));
    d.advance();
    return d;
  };
  it('suara terbanyak digantung; seri dan abstain dominan tidak', () => {
    expect(vote(['werewolf', V, V, V, V], [[1], [0], [0], [0], []]).p(0).alive).toBe(false);
    expect(vote(['werewolf', V, V, V, V], [[1], [0], [1], [0], []]).s.players.every((p) => p.alive)).toBe(true);
    expect(vote(['werewolf', V, V, V, V], [[], [0], [0], [], []]).p(0).alive).toBe(true);
  });
  it('Mayor bernilai dua setelah membuka diri', () => {
    expect(vote(['werewolf', 'mayor', V, V, V], [[2], [0], [0], [2], []], 1).p(0).alive).toBe(false);
  });
  it('isi suara tertutup sampai lock', () => {
    const d = start(['werewolf', V, V, V, V]).until('VOTE');
    d.pick(1, 'vote', [0]);
    const v = buildPlayerView(d.s, 'p2');
    expect(v.lastVote).toBeNull();
    expect(v.players[1]!.hasVoted).toBe(true);
  });
  it('Village menang saat serigala habis; Werewolf menang saat paritas', () => {
    const d = vote(['werewolf', V, V, V, V], [[1], [0], [0], [0], [0]]);
    d.advance();
    expect(d.s.result).toMatchObject({ winner: 'village', winnerIds: ['p1', 'p2', 'p3', 'p4'] });
    const e = start(['werewolf', V, V]);
    e.pick(0, 'wolf_kill', [1]); e.advance(); e.advance();
    expect(e.s.result).toMatchObject({ winner: 'werewolf', winnerIds: ['p0'] });
  });
  it('Jester menang saat digantung dan match berlanjut', () => {
    const d = vote(['jester', 'werewolf', V, V, V, V], [[], [0], [0], [0], [0], [0]]);
    expect(d.advance()).toBe('NIGHT');
    d.p(1).alive = false;
    d.until('GAME_END');
    expect(d.s.result!.winnerIds).toContain('p0');
  });
  it('Hunter menembak setelah mati, sebelum cek kemenangan', () => {
    const d = start(['hunter', 'werewolf', V]);
    d.pick(1, 'wolf_kill', [0]); d.advance();
    expect(d.advance()).toBe('HUNTER');
    expect(d.pick(0, 'hunter_shot', [1]).ok).toBe(true);
    d.advance();
    expect(d.s.result!.winner).toBe('village');
  });
  it('Serial Killer menang di dua terakhir; empat ronde sepi = seri', () => {
    const d = start(['serial_killer', 'werewolf', V]);
    d.pick(0, 'sk_kill', [2]); d.advance(); d.advance();
    expect(d.s.result!.winner).toBe('serial_killer');
    const e = start(['werewolf', V, V, V, V, V]);
    for (const p of e.s.players) p.isAI = true;
    e.until('GAME_END', 40);
    expect(e.s).toMatchObject({ round: 4, result: { winner: 'draw' } });
  });
});

describe('AFK dan disconnect', () => {
  it('strike 1 peringatan privat, strike 2 dikeluarkan tanpa membuka role', () => {
    const d = start(['werewolf', 'seer', V, V, V, V, V, V]);
    d.pick(0, 'wolf_kill', []); d.advance();
    expect(d.p(1).strikes).toBe(1);
    expect(d.note(1)).toContain('1/2');
    expect(JSON.stringify(buildPlayerView(d.s, 'p2').publicLog)).not.toContain('AFK');
    d.until('VOTE');
    for (const i of [0, 2, 3, 4, 5, 6, 7]) d.pick(i, 'vote', []);
    d.advance();
    expect(d.p(1)).toMatchObject({ removed: true, alive: false });
    expect(buildPlayerView(d.s, 'p2').players[1]!.role).toBeNull();
  });
  it('lewati bukan AFK; role pasif tidak dihukum', () => {
    const d = start(['werewolf', 'seer', V, V, V, V]);
    d.pick(0, 'wolf_kill', []); d.pick(1, 'see', []); d.advance();
    expect(d.s.players.every((p) => p.strikes === 0)).toBe(true);
  });
  it('AI pengganti mewarisi kursi hidup beserta catatan privat', () => {
    const d = start(['werewolf', 'seer', V, V, V, V], { replaceKickedWithAi: true });
    d.pick(1, 'see', [0]); d.advance();
    removePlayer(d.s, 'p1', 'left', d.now);
    expect(d.p(1)).toMatchObject({ isAI: true, alive: true, removed: false, role: 'seer' });
    expect(buildPlayerView(d.s, 'p1').privateLog.some((l) => l.text.includes('SERIGALA'))).toBe(true);
  });
  it('terputus dimaafkan selama grace, lalu strike setelah habis', () => {
    const d = start(['werewolf', 'seer', V, V, V, V]);
    setConnected(d.s, 'p1', false, d.now);
    d.pick(0, 'wolf_kill', []); d.advance();
    expect(d.p(1).strikes).toBe(0);
    d.until('VOTE'); // diskusi 120 dtk menghabiskan grace
    for (const i of [0, 2, 3, 4, 5]) d.pick(i, 'vote', []);
    d.advance();
    expect(d.p(1).strikes).toBe(1);
  });
  it('gangguan server tidak dihitung', () => {
    const d = start(['werewolf', 'seer', V, V, V, V]);
    tick(d.s, nextDue(d.s)! + 10_000);
    expect(d.s.players.every((p) => p.strikes === 0)).toBe(true);
  });
  it('reconnect memulihkan role dan pilihan', () => {
    const d = start(['werewolf', 'seer', V, V, V, V]);
    d.pick(1, 'see', [3]);
    setConnected(d.s, 'p1', false, d.now); setConnected(d.s, 'p1', true, d.now + 3000);
    const v = buildPlayerView(d.s, 'p1');
    expect(v.you.role).toBe('seer');
    expect(v.slots[0]!.current!.targets).toEqual(['p3']);
  });
});

describe('privasi PlayerView', () => {
  it('selama match, role orang lain hanya terlihat bila berhak — semua role, semua fase', () => {
    const roles = Object.keys(ROLES) as RoleId[];
    for (let seed = 0; seed < 40; seed++) {
      const d = new Driver(rig(roles, { revealRoleOnDeath: seed % 2 === 0 }));
      d.s.rng = seeded(seed);
      for (const p of d.s.players.slice(1)) p.isAI = true;
      const rng = seeded(seed + 999);
      for (let step = 0; step < 60 && d.s.phase !== 'GAME_END'; step++) {
        for (const me of d.s.players) {
          const v = buildPlayerView(d.s, me.id);
          for (const other of v.players) {
            if (other.id === me.id || other.role === null) continue;
            const real = d.s.players.find((p) => p.id === other.id)!;
            const pack = ROLES[me.role].faction === 'werewolf' && ROLES[real.role].faction === 'werewolf';
            expect(pack || real.mayorRevealed || (!real.alive && d.s.settings.revealRoleOnDeath)).toBe(true);
          }
          expect(v.packPicks === null || (ROLES[me.role].faction === 'werewolf' && me.alive)).toBe(true);
          expect(Object.keys(v)).not.toContain('audit');
          for (const slot of v.slots) {
            const o = slot.options[rng(slot.options.length)]!;
            const targets = shuffle(o.targets, rng).slice(0, o.count.max);
            expect(choose(d.s, me.id, { phaseId: d.s.phaseId, slot: slot.id, option: o.id, targets }, d.s.startedAt).ok).toBe(true);
          }
        }
        d.advance();
      }
    }
  });
});
