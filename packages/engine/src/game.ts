import { expand, ROLES, validateComposition, type Choice, type ChoiceInput, type Phase, type Winner } from '@wsc/shared';
import { find, isWolf, living, openSlots } from './actions';
import { announce, audit, kill, note, promoteApprentice, resolveNight } from './night';
import { secureRng, shuffle } from './rng';
import { MAX_STRIKES, QUIET_ROUNDS_DRAW, TIMING, type CreateInput, type EngineResult, type GameState, type GPlayer } from './state';

const fail = (error: string, message: string): EngineResult => ({ ok: false, error, message });
const OK: EngineResult = { ok: true };

export function createGame(input: CreateInput): GameState {
  const errors = validateComposition(input.composition, input.seats.length);
  if (errors.length) throw new Error(errors.join(' '));
  const rng = input.rng ?? secureRng;
  // Komposisi dulu, lalu role diacak ke kursi. Nama, urutan, dan status AI tidak pernah dipakai.
  const roles = shuffle(expand(input.composition), rng);
  const s: GameState = {
    id: input.id, settings: input.settings, rng,
    phase: 'ROLE_REVEAL', phaseId: 1, round: 0,
    startedAt: input.now, deadline: input.now + TIMING.reveal, countdownEndsAt: null,
    players: input.seats.map((seat, i) => ({
      ...seat, assignedRole: roles[i]!, role: roles[i]!, alive: true, cause: null,
      connected: true, disconnectedAt: null, reconnectedAt: null, graceUsed: 0, strikes: 0, removed: false,
      healUsed: false, poisonUsed: false, bulletUsed: false, vests: 2, lastProtect: null, lastSilence: null,
      mayorRevealed: false, silenced: false, readyToVote: false, lynched: false, privateLog: [],
    })),
    choices: {}, pendingHunter: null, afterHunter: 'DISCUSSION', cubRageRound: null,
    quietRounds: 0, deathsThisRound: 0, lastVote: null, publicLog: [], audit: [], result: null,
  };
  audit(s, 'assigned', { roles: Object.fromEntries(s.players.map((p) => [p.id, p.role])) });
  return s;
}

/** Kapan tick berikutnya perlu dijalankan; null bila permainan selesai. */
export const nextDue = (s: GameState): number | null =>
  s.phase === 'GAME_END' ? null : Math.min(s.deadline, s.countdownEndsAt ?? Infinity);

// ---------- Kelengkapan & countdown ----------
function isComplete(s: GameState): boolean {
  if (!s.players.some((p) => !p.isAI && !p.removed && p.connected)) return false; // semua manusia terputus: pakai waktu penuh
  if (s.phase === 'DISCUSSION') return living(s).every((p) => p.isAI || !p.connected || p.readyToVote);
  if (s.phase !== 'NIGHT' && s.phase !== 'VOTE' && s.phase !== 'HUNTER') return false;
  return s.players.every((p) => !p.connected || openSlots(s, p).every((slot) => s.choices[p.id]?.[slot.id]));
}
function refreshCountdown(s: GameState, now: number, choiceChanged: boolean) {
  if (!isComplete(s)) s.countdownEndsAt = null;
  else if (choiceChanged || s.countdownEndsAt === null) s.countdownEndsAt = now + TIMING.countdown;
}

// ---------- Perintah pemain ----------
export function choose(s: GameState, playerId: string, input: ChoiceInput, now: number): EngineResult {
  const me = find(s, playerId);
  if (!me || me.removed) return fail('not_in_match', 'Kamu tidak ada di pertandingan ini.');
  if (input.phaseId !== s.phaseId) return fail('stale_phase', 'Fase sudah berganti.');
  if (now >= (nextDue(s) ?? 0)) return fail('phase_locked', 'Pilihan sudah dikunci.');
  const slot = openSlots(s, me).find((x) => x.id === input.slot);
  if (!slot) return fail('not_allowed', 'Kamu tidak bisa melakukan aksi itu sekarang.');
  let choice: Choice;
  if (input.targets.length === 0) choice = { option: 'skip', targets: [] };
  else {
    const option = input.option ? slot.options.find((o) => o.id === input.option) : slot.options[0];
    if (!option) return fail('bad_option', 'Kemampuan itu tidak tersedia.');
    const unique = new Set(input.targets);
    if (unique.size !== input.targets.length || unique.size < option.count.min || unique.size > option.count.max)
      return fail('bad_count', 'Jumlah target tidak sesuai.');
    if (input.targets.some((t) => !option.targets.includes(t))) return fail('bad_target', 'Target tidak valid.');
    choice = { option: option.id, targets: [...input.targets] };
  }
  const mine = (s.choices[me.id] ??= {});
  const before = mine[slot.id];
  mine[slot.id] = choice;
  // Kiriman identik tidak mengulang countdown, supaya tidak bisa dipakai mengulur.
  refreshCountdown(s, now, JSON.stringify(before) !== JSON.stringify(choice));
  return OK;
}

export function readyToVote(s: GameState, playerId: string, phaseId: number, now: number): EngineResult {
  const me = find(s, playerId);
  if (!me?.alive || s.phase !== 'DISCUSSION' || phaseId !== s.phaseId || now >= nextDue(s)!) return fail('not_allowed', 'Belum bisa sekarang.');
  me.readyToVote = true;
  refreshCountdown(s, now, false);
  return OK;
}

export const canRevealMayor = (s: GameState, p: GPlayer) =>
  p.alive && p.role === 'mayor' && !p.mayorRevealed && (s.phase === 'DISCUSSION' || s.phase === 'VOTE');
export function revealMayor(s: GameState, playerId: string, now: number): EngineResult {
  const me = find(s, playerId);
  if (!me || !canRevealMayor(s, me) || now >= nextDue(s)!) return fail('not_allowed', 'Tidak bisa dilakukan sekarang.');
  me.mayorRevealed = true;
  announce(s, `${me.name} membuka jati diri sebagai Mayor. Suaranya kini bernilai dua.`);
  return OK;
}

export function setConnected(s: GameState, playerId: string, connected: boolean, now: number) {
  const p = find(s, playerId);
  if (!p || p.isAI || p.removed || p.connected === connected) return;
  p.connected = connected;
  if (connected) {
    p.graceUsed += now - (p.disconnectedAt ?? now);
    p.disconnectedAt = null;
    p.reconnectedAt = now;
  } else p.disconnectedAt = now;
  refreshCountdown(s, now, false);
}

/** Keluar permanen: AFK atau pergi sendiri. Role tidak diumumkan. */
export function removePlayer(s: GameState, playerId: string, reason: 'afk' | 'left', now: number) {
  const p = find(s, playerId);
  if (!p || p.isAI || p.removed || s.phase === 'GAME_END') return;
  const why = reason === 'afk' ? 'dikeluarkan karena dua kali AFK' : 'meninggalkan permainan';
  audit(s, 'removed', { player: p.id, reason, replaced: p.alive && s.settings.replaceKickedWithAi });
  if (p.alive && s.settings.replaceKickedWithAi) {
    announce(s, `${p.name} ${why}. AI mengambil alih kursinya.`);
    p.isAI = true; p.connected = true; p.disconnectedAt = null; p.strikes = 0;
    p.name = `${p.name.slice(0, 15)} (AI)`;
  } else {
    announce(s, `${p.name} ${why}.`);
    kill(s, p, 'removed');
    p.removed = true;
    delete s.choices[p.id];
    if (s.pendingHunter === p.id && s.phase !== 'HUNTER') s.pendingHunter = null;
    // Target yang hilang tidak boleh membuat pilihan orang lain menggantung.
    for (const mine of Object.values(s.choices))
      for (const [slot, c] of Object.entries(mine)) if (c?.targets.includes(p.id)) delete mine[slot as keyof typeof mine];
    promoteApprentice(s);
  }
  refreshCountdown(s, now, false);
}

// ---------- Mesin fase ----------
function enter(s: GameState, phase: Phase, now: number, duration: number) {
  s.phase = phase;
  s.phaseId++;
  s.startedAt = now;
  s.deadline = now + duration;
  s.countdownEndsAt = null;
  s.choices = {};
  for (const p of s.players) p.readyToVote = false;
  refreshCountdown(s, now, false);
}
function startNight(s: GameState, now: number) {
  if (s.round > 0 && !(s.round === 1 && s.settings.peacefulFirstNight)) s.quietRounds = s.deathsThisRound ? 0 : s.quietRounds + 1;
  if (s.quietRounds >= QUIET_ROUNDS_DRAW) return finish(s, 'draw', now);
  s.deathsThisRound = 0;
  s.round++;
  for (const p of s.players) p.silenced = false;
  enter(s, 'NIGHT', now, TIMING.action);
}
const startDiscussion = (s: GameState, now: number) => enter(s, 'DISCUSSION', now, s.settings.discussionMs);

export function findWinner(s: GameState): Winner | null {
  const alive = living(s);
  const wolves = alive.filter(isWolf).length;
  const sk = alive.some((p) => p.role === 'serial_killer');
  if (!alive.length) return 'draw';
  if (sk) return alive.length <= 2 ? 'serial_killer' : null;
  if (!wolves) return 'village';
  return wolves >= alive.length - wolves ? 'werewolf' : null;
}
function finish(s: GameState, winner: Winner, now: number) {
  const wins = (p: GPlayer) => {
    if (p.removed) return false;
    if (p.role === 'jester') return p.lynched;
    if (p.role === 'survivor') return p.alive;
    if (p.role === 'serial_killer') return winner === 'serial_killer';
    return ROLES[p.role].faction === winner;
  };
  s.result = { winner, winnerIds: s.players.filter(wins).map((p) => p.id) };
  enter(s, 'GAME_END', now, 0);
  const text = { village: 'Village menang.', werewolf: 'Werewolf menang.', serial_killer: 'Serial Killer menang.', draw: 'Permainan berakhir seri.' };
  announce(s, text[winner]);
  audit(s, 'finished', { winner, winnerIds: s.result.winnerIds });
}
/** Lanjut setelah pengumuman: tembakan Hunter → cek menang → fase berikut. */
function proceed(s: GameState, next: 'DISCUSSION' | 'NIGHT', now: number) {
  if (s.pendingHunter) { s.afterHunter = next; return enter(s, 'HUNTER', now, TIMING.action); }
  const winner = findWinner(s);
  if (winner) return finish(s, winner, now);
  return next === 'NIGHT' ? startNight(s, now) : startDiscussion(s, now);
}
const roleSuffix = (s: GameState, p: GPlayer) => (s.settings.revealRoleOnDeath ? ` Ia adalah ${ROLES[p.role].name}.` : '');

function applyAfk(s: GameState, now: number, due: number) {
  const humans = s.players.filter((p) => !p.isAI && !p.removed);
  const disrupted = now - due > TIMING.serverLate || (humans.length > 1 && humans.every((p) => !p.connected));
  const missed = humans.filter((p) => openSlots(s, p).length > 0 && !Object.keys(s.choices[p.id] ?? {}).length);
  const kicked: GPlayer[] = [];
  for (const p of missed) {
    const grace = p.graceUsed + (p.connected ? 0 : now - p.disconnectedAt!);
    const wasAway = !p.connected || (p.reconnectedAt !== null && now - p.reconnectedAt < TIMING.returnWindow);
    if (disrupted || (wasAway && grace <= TIMING.grace)) { audit(s, 'afk_excused', { player: p.id, disrupted }); continue; }
    p.strikes++;
    audit(s, 'afk_strike', { player: p.id, strikes: p.strikes });
    if (p.strikes >= MAX_STRIKES) kicked.push(p);
    else note(s, p, 'PERINGATAN AFK 1/2: kamu tidak memilih sampai waktu habis. Sekali lagi dan kamu dikeluarkan.');
  }
  return kicked;
}

function resolveVote(s: GameState) {
  s.lastVote = living(s).map((p) => ({
    voterId: p.id, targetId: s.choices[p.id]?.vote?.targets[0] ?? null, weight: p.mayorRevealed ? 2 : 1,
  }));
  const tally = new Map<string | null, number>();
  for (const v of s.lastVote) tally.set(v.targetId, (tally.get(v.targetId) ?? 0) + v.weight);
  const abstain = tally.get(null) ?? 0;
  tally.delete(null);
  const top = Math.max(0, ...tally.values());
  const leaders = [...tally].filter(([, n]) => n === top);
  audit(s, 'vote', { votes: s.lastVote });
  return leaders.length === 1 && top > abstain
    ? { target: find(s, leaders[0]![0]!)!, reason: '' }
    : { target: null, reason: top === 0 || top <= abstain ? 'Abstain terlalu banyak.' : 'Suara seri.' };
}

function voteSummary(s: GameState) {
  const name = (id: string) => find(s, id)!.name;
  const groups = Map.groupBy(s.lastVote!, (v) => v.targetId);
  return `Suara: ${[...groups].map(([t, vs]) => `${t ? name(t) : 'abstain'} ← ${vs.map((v) => name(v.voterId)).join(', ')}`).join('; ')}.`;
}

/** Memajukan state bila waktunya tiba. Maksimal satu transisi per panggilan. */
export function tick(s: GameState, now: number): boolean {
  const due = nextDue(s);
  if (due === null || now < due) return false;
  switch (s.phase) {
    case 'ROLE_REVEAL': startNight(s, now); break;
    case 'NIGHT': {
      const kicked = applyAfk(s, now, due);
      const dead = resolveNight(s);
      enter(s, 'MORNING', now, TIMING.morning);
      if (!dead.length) announce(s, 'Pagi datang. Tidak ada korban semalam.');
      for (const p of dead) announce(s, `${p.name} ditemukan tewas.${roleSuffix(s, p)}`);
      for (const p of s.players) if (p.silenced) announce(s, `${p.name} dibungkam dan tidak bisa bicara hari ini.`);
      for (const p of kicked) removePlayer(s, p.id, 'afk', now);
      promoteApprentice(s);
      break;
    }
    case 'MORNING': proceed(s, 'DISCUSSION', now); break;
    case 'DISCUSSION': enter(s, 'VOTE', now, TIMING.action); break;
    case 'VOTE': {
      const kicked = applyAfk(s, now, due);
      const { target, reason } = resolveVote(s);
      enter(s, 'RESOLUTION', now, TIMING.resolution);
      announce(s, voteSummary(s));
      if (target) {
        target.lynched = true;
        kill(s, target, 'lynch');
        announce(s, `${target.name} digantung oleh warga.${roleSuffix(s, target)}`);
      } else announce(s, `${reason} Tidak ada yang digantung.`);
      for (const p of kicked) removePlayer(s, p.id, 'afk', now);
      promoteApprentice(s);
      break;
    }
    case 'RESOLUTION': proceed(s, 'NIGHT', now); break;
    case 'HUNTER': {
      const hunter = find(s, s.pendingHunter!)!;
      const kicked = applyAfk(s, now, due);
      const target = find(s, s.choices[hunter.id]?.hunter_shot?.targets[0] ?? '');
      s.pendingHunter = null;
      if (target) {
        kill(s, target, 'hunter');
        announce(s, `${hunter.name} melepaskan tembakan terakhir. ${target.name} tewas.${roleSuffix(s, target)}`);
      } else announce(s, `${hunter.name} tidak menembak siapa pun.`);
      for (const p of kicked) removePlayer(s, p.id, 'afk', now);
      promoteApprentice(s);
      proceed(s, s.afterHunter, now);
      break;
    }
    case 'GAME_END': return false;
  }
  return true;
}
