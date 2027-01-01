import { ROLES, type Choice, type SlotId } from '@wsc/shared';
import { find, isWolf, living } from './actions';
import { pick } from './rng';
import type { DeathCause, GameState, GPlayer } from './state';

export const note = (s: GameState, p: GPlayer, text: string) => { p.privateLog.push({ round: s.round, phase: s.phase, text }); };
export const announce = (s: GameState, text: string) => { s.publicLog.push({ round: s.round, phase: s.phase, text }); };
export const audit = (s: GameState, type: string, data: Record<string, unknown> = {}) => {
  s.audit.push({ round: s.round, phase: s.phase, type, ...data });
};

export function kill(s: GameState, p: GPlayer, cause: DeathCause) {
  if (!p.alive) return;
  p.alive = false;
  p.cause = cause;
  s.deathsThisRound++;
  audit(s, 'death', { player: p.id, role: p.role, cause });
  if (cause === 'removed') return;
  if (p.role === 'hunter') s.pendingHunter = p.id;
  if (p.role === 'wolf_cub') s.cubRageRound = s.round + 1;
}

export function promoteApprentice(s: GameState) {
  const heir = living(s).find((p) => p.role === 'apprentice_seer');
  if (!heir || living(s).some((p) => p.role === 'seer')) return;
  heir.role = 'seer';
  note(s, heir, 'Seer telah tiada. Kini kamu adalah Seer.');
  audit(s, 'promoted', { player: heir.id });
}

/** Suara terbanyak; seri diputus Alpha, lalu acak. Mengembalikan paling banyak `max` target. */
function packTargets(s: GameState, votes: { wolf: GPlayer; targets: string[] }[], max: number): string[] {
  const alphaPicks = votes.find((v) => v.wolf.role === 'alpha_werewolf')?.targets ?? [];
  const tally = new Map<string, number>();
  for (const v of votes) for (const t of v.targets) tally.set(t, (tally.get(t) ?? 0) + 1);
  const chosen: string[] = [];
  while (chosen.length < max && tally.size) {
    const top = Math.max(...tally.values());
    const tied = [...tally].filter(([, n]) => n === top).map(([id]) => id);
    const byAlpha = tied.filter((id) => alphaPicks.includes(id));
    const target = pick(byAlpha.length ? byAlpha : tied, s.rng);
    chosen.push(target);
    tally.delete(target);
  }
  return chosen;
}

export function resolveNight(s: GameState) {
  const start = new Map(s.players.map((p) => [p.id, { role: p.role, wolf: isWolf(p), faction: ROLES[p.role].faction }]));
  const actors = living(s);
  const choiceOf = (p: GPlayer, slot: SlotId): Choice | null => {
    const c = s.choices[p.id]?.[slot];
    return c && c.targets.length ? c : null;
  };
  const acting = (slot: SlotId) => actors.flatMap((p) => {
    const c = choiceOf(p, slot);
    return c ? [{ me: p, option: c.option, targets: c.targets.map((t) => find(s, t)!) }] : [];
  });
  const visits = new Map<string, Set<string>>();
  const visit = (from: GPlayer, to: GPlayer) => {
    if (!visits.has(from.id)) visits.set(from.id, new Set());
    visits.get(from.id)!.add(to.id);
  };
  const single = (slot: SlotId) => acting(slot).map(({ me, option, targets }) => {
    for (const t of targets) if (t.id !== me.id) visit(me, t);
    return { me, option, target: targets[0]! };
  });

  // 1. Keputusan kawanan
  const packVotes = acting('wolf_kill').map((a) => ({ wolf: a.me, targets: a.targets.map((t) => t.id) }));
  const bites = packTargets(s, packVotes, s.cubRageRound === s.round ? 2 : 1).map((id) => {
    const carrier = pick(packVotes.filter((v) => v.targets.includes(id)), s.rng).wolf;
    visit(carrier, find(s, id)!);
    return { target: find(s, id)!, carrier };
  });

  // 2. Efek status
  const hexed = new Set(single('hex').map((a) => a.target.id));

  // 3. Perlindungan
  const safe = new Set<string>();
  for (const a of single('protect')) { safe.add(a.target.id); a.me.lastProtect = a.target.id; }
  for (const p of actors) if (p.role === 'doctor' && !choiceOf(p, 'protect')) p.lastProtect = null;
  const poisoned: GPlayer[] = [];
  for (const a of single('witch')) {
    if (a.option === 'heal') { a.me.healUsed = true; safe.add(a.target.id); }
    else { a.me.poisonUsed = true; poisoned.push(a.target); }
  }
  for (const a of acting('vest')) { a.me.vests--; safe.add(a.me.id); }
  const guards = new Map(single('guard').map((a) => [a.target.id, a.me]));

  // 4. Serangan. Kematian dikumpulkan dulu agar semuanya serentak.
  const dead = new Map<string, DeathCause>();
  const attack = (target: GPlayer, cause: DeathCause): boolean => {
    if (dead.has(target.id)) return false;
    if (cause === 'wolf' && target.role === 'serial_killer') return false;
    if (safe.has(target.id)) return false;
    const guard = guards.get(target.id);
    if (guard) {
      guards.delete(target.id);
      if (!safe.has(guard.id) && !dead.has(guard.id)) dead.set(guard.id, 'guarding');
      return false;
    }
    if (cause === 'wolf' && target.role === 'cursed') {
      target.role = 'werewolf';
      note(s, target, 'Kamu digigit, tetapi tidak mati. Darah terkutukmu bangkit: kini kamu adalah Werewolf.');
      for (const w of living(s)) if (isWolf(w) && w.id !== target.id) note(s, w, `${target.name} terkutuk dan kini bergabung dengan kawanan.`);
      audit(s, 'converted', { player: target.id });
      return false;
    }
    dead.set(target.id, cause);
    return true;
  };
  for (const b of bites) { audit(s, 'bite', { target: b.target.id, carrier: b.carrier.id }); attack(b.target, 'wolf'); }
  for (const a of single('sk_kill')) attack(a.target, 'serial_killer');
  for (const a of single('shoot')) {
    a.me.bulletUsed = true;
    if (attack(a.target, 'sheriff') && start.get(a.target.id)!.faction === 'village') dead.set(a.me.id, 'guilt');
  }
  for (const t of poisoned) if (!dead.has(t.id)) dead.set(t.id, 'poison');
  for (const [id, cause] of dead) kill(s, find(s, id)!, cause);

  // 5. Investigasi dengan identitas awal malam, hanya untuk yang selamat
  for (const a of single('see')) {
    if (!a.me.alive) continue;
    const t = start.get(a.target.id)!;
    const looksWolf = hexed.has(a.target.id) || (t.wolf && t.role !== 'alpha_werewolf');
    note(s, a.me, `${a.target.name} ${looksWolf ? 'adalah SERIGALA' : 'BUKAN serigala'} menurut penglihatanmu.`);
  }
  for (const a of acting('compare')) {
    const [x, y] = a.targets as [GPlayer, GPlayer];
    visit(a.me, x); visit(a.me, y);
    if (!a.me.alive) continue;
    const fx = start.get(x.id)!.faction, fy = start.get(y.id)!.faction;
    note(s, a.me, `${x.name} dan ${y.name} ${fx === fy && fx !== 'neutral' ? 'SEFAKSI' : 'BEDA faksi'}.`);
  }
  const trackers = single('track');
  for (const a of trackers) {
    if (!a.me.alive) continue;
    const seen = [...(visits.get(a.target.id) ?? [])].map((id) => find(s, id)!.name);
    note(s, a.me, seen.length ? `${a.target.name} mengunjungi ${seen.join(' dan ')}.` : `${a.target.name} tidak keluar rumah.`);
  }

  // 6. Bungkam
  for (const p of actors) if (p.role === 'silencer') p.lastSilence = choiceOf(p, 'silence')?.targets[0] ?? null;
  for (const a of single('silence')) if (a.target.alive) a.target.silenced = true;
  return [...dead.keys()].map((id) => find(s, id)!);
}
