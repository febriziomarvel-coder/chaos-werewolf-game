import type { Channel, ChatMessage, PlayerView, RoomSettings } from '@wsc/shared';
import { secureRng, shuffle } from '@wsc/engine';
import { isClaim, type Talker } from './talker';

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
  hemat: { openers: 2, replies: 2, perAi: 2, perMatch: 16 },
  ramai: { openers: 4, replies: 6, perAi: 3, perMatch: 60 },
};
const WOLF_REPLIES = 2;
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
    if (phase !== 'DISCUSSION' || !mood) return;
    const speakers = shuffle(this.aiIds().filter((id) => this.host.canSay(id, 'public')), secureRng).slice(0, mood.openers);
    const gap = Math.min(20_000, (durationMs - 10_000) / (speakers.length + 1));
    speakers.forEach((id, i) => this.later(id, 'public', null, 3_000 + i * gap + secureRng(3_000)));
  }

  onMessage(msg: ChatMessage, phase: PlayerView['phase']) {
    const mood = this.mood();
    if (!mood) return;
    const wolf = msg.channel === 'wolf';
    if (wolf ? msg.isAI || phase !== 'NIGHT' : msg.channel !== 'public' || (phase !== 'DISCUSSION' && phase !== 'VOTE')) return;
    if (this.replies >= (wolf ? WOLF_REPLIES : mood.replies)) return;
    const free = this.aiIds().filter((id) => id !== msg.fromId && !this.busy.has(id) && (this.spoken.get(id) ?? 0) < mood.perAi && this.host.canSay(id, msg.channel));
    const called = free.filter((id) => mentions(msg.text, this.nameOf(id)));
    // AI boleh saling menanggapi hanya bila namanya disebut, dan hanya di mode ramai.
    if (msg.isAI && (this.host.settings().aiChat !== 'ramai' || !called.length)) return;
    const rested = free.filter((id) => Date.now() - (this.lastSpoke.get(id) ?? 0) > COOLDOWN * this.pace);
    const pool = called.length ? called : wolf || isClaim(msg.text) || msg.text.includes('?') ? rested : [];
    if (!pool.length) return;
    this.replies++;
    this.later(pool[secureRng(pool.length)]!, msg.channel, msg, 1_500 + secureRng(2_500));
  }

  stop() {
    this.abort.abort();
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.busy.clear();
  }
  private nameOf(id: string) { return this.host.view(id).players.find((p) => p.id === id)!.name; }

  private later(id: string, channel: Channel, replyTo: ChatMessage | null, ms: number) {
    if (replyTo) this.busy.add(id);
    const { signal } = this.abort;
    this.timers.push(setTimeout(() => void this.speak(id, channel, replyTo, signal), ms * this.pace));
  }
  private async speak(id: string, channel: Channel, replyTo: ChatMessage | null, signal: AbortSignal) {
    const mood = this.mood();
    try {
      if (signal.aborted || !mood || this.calls >= mood.perMatch || (this.spoken.get(id) ?? 0) >= mood.perAi || !this.host.canSay(id, channel)) return;
      this.calls++;
      this.spoken.set(id, (this.spoken.get(id) ?? 0) + 1);
      const said = await this.talker.speak({
        view: this.host.view(id), chat: this.host.chatFor(id), persona: this.host.persona(id), channel, level: this.host.settings().aiLevel, replyTo,
      }, signal);
      // Fase bisa berganti atau AI bisa mati selagi model berpikir.
      if (!said || signal.aborted || !this.host.canSay(id, channel)) return;
      if (channel === 'public') {
        if (said.suspectId) this.suspicion.set(id, said.suspectId); else this.suspicion.delete(id);
      }
      this.lastSpoke.set(id, Date.now());
      this.busy.delete(id);
      this.host.say(id, channel, said.text);
    } finally { if (!signal.aborted) this.busy.delete(id); }
  }
}
const mentions = (text: string, name: string) => {
  const base = name.replace(/ (\(AI\)|AI)$/, '');
  return new RegExp(`(?<![\\p{L}\\p{N}])${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text);
};
