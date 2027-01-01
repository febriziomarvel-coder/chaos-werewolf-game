import type { ChoiceInput, PlayerView, SlotView } from '@wsc/shared';
import { secureRng, type Rng } from '@wsc/engine';

/** AI hanya menerima PlayerView, sama dengan browser manusia di kursi itu. */
export interface AiBrain {
  /** suspectId: pemain yang dituduh kursi ini di chat, supaya suaranya sejalan dengan ucapannya. */
  decide(view: PlayerView, suspectId?: string): Promise<ChoiceInput[]>;
}

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
};

/** Memilih aksi sah tanpa model bahasa. Nanti menjadi fallback ketika LLM gagal atau timeout. */
export class HeuristicBrain implements AiBrain {
  constructor(private rng: Rng = secureRng) {}

  async decide(view: PlayerView, suspectId?: string) { return this.decideSync(view, suspectId); }

  decideSync(view: PlayerView, suspectId?: string): ChoiceInput[] {
    return view.slots.map((slot) => {
      const { option, targets } = this.forSlot(view, slot, suspectId);
      return { phaseId: view.phaseId, slot: slot.id, option, targets };
    });
  }

  private chance(percent: number) { return this.rng(100) < percent; }

  private forSlot(view: PlayerView, slot: SlotView, suspectId?: string): { option?: string; targets: string[] } {
    const skip = { targets: [] };
    const option = slot.options[this.rng(slot.options.length)]!;
    if (slot.id === 'witch' && this.chance(70)) return skip;
    if ((slot.id === 'shoot' || slot.id === 'vest') && this.chance(60)) return skip;
    if (slot.id === 'hunter_shot' && this.chance(20)) return skip;

    const roleOf = new Map(view.players.map((p) => [p.id, p.role]));
    const wolfIds = new Set(view.players.filter((p) => p.name && this.seenAsWolf(view, p.name)).map((p) => p.id));
    const score = (id: string) => {
      const noise = this.rng(1000) / 1000;
      if (['vote', 'shoot', 'hunter_shot'].includes(slot.id)) {
        if (wolfIds.has(id)) return 10;
        if (roleOf.get(id) === 'mayor') return -5;
        if (view.you.faction === 'werewolf' && roleOf.get(id)) return -10; // kawanan sendiri
        if (id === suspectId) return 9;
        // Kecurigaan bersama per ronde supaya suara tidak tersebar acak total.
        return hash(`${view.matchId}:${view.round}:${id}`) + noise * 0.6;
      }
      if (slot.id === 'wolf_kill') {
        const popular = view.packPicks?.some((p) => p.targets.includes(id)) ? 2 : 0;
        return popular + (roleOf.get(id) === 'mayor' ? 1 : 0) + noise;
      }
      return noise;
    };
    const ranked = option.targets.map((id) => ({ id, s: score(id) })).sort((a, b) => b.s - a.s);
    if (slot.id === 'vote' && ranked[0]!.s < 9 && this.chance(15)) return skip;
    return { option: option.id, targets: ranked.slice(0, option.count.max).map((r) => r.id) };
  }

  private seenAsWolf(view: PlayerView, name: string) {
    return view.privateLog.some((l) => l.text.startsWith(`${name} adalah SERIGALA`));
  }
}
