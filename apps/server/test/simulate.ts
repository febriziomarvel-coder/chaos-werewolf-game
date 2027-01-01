// Simulasi bot-lawan-bot: mencari crash dan komposisi yang sangat timpang. Bukan pengganti playtest manusia.
// "bisu": bot tidak berbagi info. "terbuka": non-serigala memakai semua hasil "adalah SERIGALA" milik siapa pun saat voting.
import { PRESETS, ROLES, validateComposition } from '@wsc/shared';
import { buildPlayerView, choose, createGame, nextDue, secureRng, tick } from '@wsc/engine';
import { HeuristicBrain } from '../src/ai/brain';

const GAMES = Number(process.argv[2] ?? 1000);
// Argumen kedua "minus1": ganti satu Werewolf dengan Villager untuk membandingkan baseline yang lebih ringan.
const lighter = process.argv[3] === 'minus1';
const brain = new HeuristicBrain();
console.log('pemain | tenang | info | village | werewolf | SK | seri | ronde rata-rata');
for (const n of Object.keys(PRESETS).map(Number)) {
  const base = PRESETS[n]!;
  const comp = lighter ? { ...base, werewolf: base.werewolf! - 1, villager: (base.villager ?? 0) + 1 } : base;
  const errors = validateComposition(comp, n);
  if (errors.length) throw new Error(`${n}: ${errors}`);
  for (const calm of [true]) for (const open of [false, true]) {
    const wins: Record<string, number> = { village: 0, werewolf: 0, serial_killer: 0, draw: 0 };
    let rounds = 0;
    for (let g = 0; g < GAMES; g++) {
      const s = createGame({
        id: `${n}-${g}`, now: 0, rng: secureRng, composition: comp,
        settings: { discussionMs: 1000, peacefulFirstNight: calm, revealRoleOnDeath: true, replaceKickedWithAi: true },
        seats: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Bot${String(i).padStart(2, '0')}`, isAI: true })),
      });
      for (let step = 0; s.phase !== 'GAME_END'; step++) {
        if (step > 400) throw new Error('Match tidak selesai');
        const exposed = open && s.phase === 'VOTE'
          ? s.players.find((t) => t.alive && s.players.some((p) => p.privateLog.some((l) => l.text.startsWith(`${t.name} adalah SERIGALA`))))
          : undefined;
        for (const p of s.players) for (const c of brain.decideSync(buildPlayerView(s, p.id))) {
          if (exposed && ROLES[p.role].faction !== 'werewolf' && p.id !== exposed.id) { c.targets = [exposed.id]; c.option = 'use'; }
          const r = choose(s, p.id, c, s.startedAt);
          if (!r.ok) throw new Error(`Bot ditolak: ${r.error} ${JSON.stringify(c)}`);
        }
        tick(s, nextDue(s)!);
      }
      wins[s.result!.winner]!++;
      rounds += s.round;
    }
    const pct = (k: string) => `${((wins[k]! / GAMES) * 100).toFixed(0)}%`;
    console.log([n, calm ? 'ya' : 'tidak', open ? 'terbuka' : 'bisu', pct('village'), pct('werewolf'), pct('serial_killer'), pct('draw'), (rounds / GAMES).toFixed(1)].join(' | '));
  }
}
