import { ROLES, type PlayerView, type RoleId } from '@wsc/shared';
import { find, isWolf, living, openSlots } from './actions';
import { canRevealMayor } from './game';
import type { GameState, GPlayer } from './state';

/** Cursed tidak tahu identitasnya sampai digigit. */
const selfRole = (p: GPlayer, known: boolean): RoleId => (p.role === 'cursed' && !known ? 'villager' : p.role);

/**
 * SATU-SATUNYA jalan informasi keluar dari engine, untuk browser maupun AI.
 * Field baru di sini wajib lolos test privasi.
 */
export function buildPlayerView(s: GameState, playerId: string): PlayerView {
  const me = find(s, playerId);
  if (!me) throw new Error('Pemain tidak ada di match');
  const ended = s.phase === 'GAME_END';
  const selfKnown = ended || (!me.alive && s.settings.revealRoleOnDeath);
  // Serigala mati tetap mengenal kawanannya, tetapi tidak menerima anggota baru atau pilihan malam.
  const packMate = (p: GPlayer) => isWolf(me) && isWolf(p) && (me.alive || p.role === p.assignedRole);
  const visibleRole = (p: GPlayer): RoleId | null => {
    if (p.id === me.id) return selfRole(p, selfKnown);
    if (p.removed) return null;
    if (ended) return p.role;
    if (!p.alive && s.settings.revealRoleOnDeath) return p.role;
    if (p.mayorRevealed) return 'mayor';
    return packMate(p) ? p.role : null;
  };
  const humans = living(s).filter((p) => !p.isAI && p.connected);
  const role = selfRole(me, selfKnown);
  return {
    matchId: s.id, phase: s.phase, phaseId: s.phaseId, round: s.round,
    startedAt: s.startedAt, deadline: s.deadline, countdownEndsAt: s.countdownEndsAt,
    you: {
      id: me.id, role, faction: ROLES[role].faction, alive: me.alive, strikes: me.strikes,
      silenced: me.silenced, readyToVote: me.readyToVote, canRevealMayor: canRevealMayor(s, me),
    },
    players: s.players.map((p) => ({
      id: p.id, name: p.name, isAI: p.isAI, alive: p.alive, connected: p.connected, removed: p.removed,
      role: visibleRole(p), mayor: p.mayorRevealed, silenced: p.silenced && s.phase !== 'NIGHT',
      hasVoted: s.phase === 'VOTE' ? !!s.choices[p.id]?.vote : null,
    })),
    slots: openSlots(s, me).map((slot) => ({ ...slot, current: s.choices[me.id]?.[slot.id] ?? null })),
    packPicks: s.phase === 'NIGHT' && me.alive && isWolf(me)
      ? living(s).filter((p) => isWolf(p) && s.choices[p.id]?.wolf_kill).map((p) => ({ playerId: p.id, targets: s.choices[p.id]!.wolf_kill!.targets }))
      : null,
    publicLog: s.publicLog, privateLog: me.privateLog, lastVote: s.phase === 'VOTE' ? null : s.lastVote,
    readyCount: s.phase === 'DISCUSSION' ? { ready: humans.filter((p) => p.readyToVote).length, total: humans.length } : null,
    result: s.result,
  };
}
