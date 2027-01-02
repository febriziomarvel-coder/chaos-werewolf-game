import type { Channel, ChatMessage, PlayerView, RoomSettings } from '@wsc/shared';
import { secureRng, shuffle } from '@wsc/engine';
import type { Talker } from './talker';

export interface ConversationHost {
  settings(): RoomSettings;
  view(id: string): PlayerView;
  /** Chat yang memang diterima kursi itu. */
  chatFor(id: string): ChatMessage[];
  persona(id: string): string;
  canSay(id: string, channel: Channel): boolean;
  say(id: string, channel: Channel, text: string): void;
}
interface Mood { openers: number; replies: number; perAi: number; perMatch: number }
export const MOOD: Record<'hemat' | 'ramai', Mood> = {
  hemat: { openers: 2, replies: 8, perAi: 2, perMatch: 40 },
  ramai: { openers: 4, replies: 15, perAi: 3, perMatch: 90 },
};
/** Pesan yang sedang ditanggapi; `msg` bisa diganti pesan yang lebih baru sebelum AI mulai berpikir. */
interface Reply { msg: ChatMessage; retried?: boolean }
const WOLF_REPLIES = 4;
const COOLDOWN = 10_000;

/** Menentukan siapa bicara dan kapan. Hanya dipicu event (fase dibuka, pesan masuk), dengan batas per fase dan per match. */
export class Conversation {
  /** Kecurigaan yang diucapkan tiap AI, dipakai lagi saat voting supaya ucapannya konsisten. */
  readonly suspicion = new Map<string, string>();
  private phaseId = -1;
  private abort = new AbortController();
  private timers: NodeJS.Timeout[] = [];
  private replies = 0;
  private spoken = new Map<string, number>();
  private lastSpoke = new Map<string, number>();
  private busy = new Set<string>();
  /** Penjawab yang sudah ditunjuk untuk obrolan umum tetapi belum mulai berpikir. */
  private open: Reply | null = null;
  /** Pesan manusia terakhir di chat umum yang belum dijawab. */
  private owed: ChatMessage | null = null;
  calls = 0;

  constructor(private talker: Talker, private host: ConversationHost, private aiIds: () => string[], private pace = 1) {}

  private mood(): Mood | null {
    const mode = this.host.settings().aiChat;
    return mode === 'off' || this.talker.status() !== 'on' ? null : MOOD[mode];
  }

  onPhase(phase: PlayerView['phase'], phaseId: number, durationMs: number) {
    if (phaseId === this.phaseId) return;
    this.stop();
    this.phaseId = phaseId;
    this.abort = new AbortController();
    this.replies = 0;
    this.spoken.clear();
    const mood = this.mood();
    const owed = this.owed;
    if (phase === 'NIGHT') this.owed = null;
    if (!mood || (phase !== 'DISCUSSION' && phase !== 'VOTE')) return;
    // Pesan pemain yang belum sempat dijawab karena fase berganti tetap ditanggapi.
    if (owed) this.onMessage(owed, phase);
    if (phase !== 'DISCUSSION') return;
    const speakers = shuffle(this.aiIds().filter((id) => !this.busy.has(id) && this.host.canSay(id, 'public')), secureRng).slice(0, mood.openers);
    const gap = Math.min(20_000, (durationMs - 10_000) / (speakers.length + 1));
    speakers.forEach((id, i) => this.later(id, 'public', null, 3_000 + i * gap + secureRng(3_000)));
  }

  /** Pesan manusia selalu dicarikan penjawab. Pesan beruntun digabung: cukup satu AI yang menanggapi, tetapi ia membaca semuanya. */
  onMessage(msg: ChatMessage, phase: PlayerView['phase']) {
    const mood = this.mood();
    if (!mood) return;
    const wolf = msg.channel === 'wolf';
    if (wolf ? msg.isAI || phase !== 'NIGHT' : msg.channel !== 'public') return;
    if (!wolf && !msg.isAI) this.owed = msg;
    if (!wolf && phase !== 'DISCUSSION' && phase !== 'VOTE') return;
    if (this.replies >= (wolf ? WOLF_REPLIES : mood.replies)) return;
    const free = this.free(msg);
    const called = free.filter((id) => mentions(msg.text, this.nameOf(id)));
    if (msg.isAI) {
      // AI boleh saling menanggapi hanya bila namanya disebut, dan hanya di mode ramai.
      const fresh = called.filter((id) => (this.spoken.get(id) ?? 0) < mood.perAi);
      if (this.host.settings().aiChat === 'ramai' && fresh.length) this.answer(fresh, { msg });
      return;
    }
    if (called.length) return this.answer(called, { msg });
    if (this.open?.msg.channel === msg.channel) { this.open.msg = msg; return; }
    if (!free.length) return;
    this.open = { msg };
    this.answer(this.preferred(free), this.open);
  }
  private free(msg: ChatMessage) { return this.aiIds().filter((id) => id !== msg.fromId && !this.busy.has(id) && this.host.canSay(id, msg.channel)); }
  /** Yang paling jarang dan paling lama tidak bicara didahulukan, supaya tidak itu-itu saja yang menjawab. */
  private preferred(ids: string[]) {
    const rested = ids.filter((id) => Date.now() - (this.lastSpoke.get(id) ?? 0) > COOLDOWN * this.pace);
    const pool = rested.length ? rested : ids;
    const least = Math.min(...pool.map((id) => this.spoken.get(id) ?? 0));
    return pool.filter((id) => (this.spoken.get(id) ?? 0) === least);
  }
  private answer(pool: string[], reply: Reply) {
    this.replies++;
    this.later(pool[secureRng(pool.length)]!, reply.msg.channel, reply, 1_000 + secureRng(1_500));
  }

  stop() {
    this.abort.abort();
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.busy.clear();
    this.open = null;
  }
  private nameOf(id: string) { return this.host.view(id).players.find((p) => p.id === id)!.name; }

  private later(id: string, channel: Channel, reply: Reply | null, ms: number) {
    if (reply) this.busy.add(id);
    const { signal } = this.abort;
    this.timers.push(setTimeout(() => void this.speak(id, channel, reply, signal), ms * this.pace));
  }
  private async speak(id: string, channel: Channel, reply: Reply | null, signal: AbortSignal) {
    const mood = this.mood();
    if (signal.aborted) return;
    if (reply && reply === this.open) this.open = null; // pesan setelah ini butuh penjawab baru
    const human = !!reply && !reply.msg.isAI;
    try {
      if (!mood || this.calls >= mood.perMatch || (!human && (this.spoken.get(id) ?? 0) >= mood.perAi) || !this.host.canSay(id, channel)) return;
      this.calls++;
      this.spoken.set(id, (this.spoken.get(id) ?? 0) + 1);
      const said = await this.talker.speak({
        view: this.host.view(id), chat: this.host.chatFor(id), persona: this.host.persona(id), channel, level: this.host.settings().aiLevel, replyTo: reply?.msg ?? null,
      }, signal);
      // Fase bisa berganti atau AI bisa mati selagi model berpikir.
      if (signal.aborted) return;
      if (!said || !this.host.canSay(id, channel)) {
        // Jawaban gagal atau tersaring: satu AI lain mencoba, supaya pemain tidak didiamkan.
        const others = human && !reply.retried ? this.free(reply.msg).filter((x) => x !== id) : [];
        if (others.length) { reply!.retried = true; const pool = this.preferred(others); this.later(pool[secureRng(pool.length)]!, channel, reply, 0); }
        return;
      }
      if (channel === 'public') {
        if (said.suspectId) this.suspicion.set(id, said.suspectId); else this.suspicion.delete(id);
        if (human && this.owed && this.owed.id <= reply.msg.id) this.owed = null;
      }
      this.lastSpoke.set(id, Date.now());
      this.busy.delete(id);
      this.host.say(id, channel, said.text);
    } finally { if (!signal.aborted) this.busy.delete(id); }
  }
}
const mentions = (text: string, name: string) => {
  const base = name.replace(/ (\(AI\)|AI)$/, '');
  return new RegExp(`(?<![\\p{L}\\p{N}])${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${base.at(-1)}*(?![\\p{L}\\p{N}])`, 'iu').test(text);
};
