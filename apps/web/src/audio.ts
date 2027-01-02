import { create } from 'zustand';
import type { Phase } from '@wsc/shared';
import { Score, type Mood, type Sfx } from './score';
import { useStore } from './store';

const KEY = 'wsc:suara';
interface Sound { music: number; sfx: number; muted: boolean; open: boolean }
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Sound>; } catch { return {}; } })();
const level = (v: unknown, otherwise: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : otherwise);
export const useSound = create<Sound>(() => ({ music: level(saved.music, 0.6), sfx: level(saved.sfx, 0.7), muted: saved.muted === true, open: false }));

const MOOD: Record<Phase, Mood> = {
  ROLE_REVEAL: 'night', NIGHT: 'night', MORNING: 'day', DISCUSSION: 'day',
  HUNTER: 'tense', VOTE: 'tense', RESOLUTION: 'tense', GAME_END: 'hall',
};
const ENTER: Partial<Record<Phase, Sfx>> = { ROLE_REVEAL: 'bell', NIGHT: 'howl', MORNING: 'dawn', HUNTER: 'drum', DISCUSSION: 'bell', VOTE: 'drum' };

let ctx: AudioContext | null = null;
let score: Score | null = null;
const mood = (): Mood => { const phase = useStore.getState().game?.phase; return phase ? MOOD[phase] : 'hall'; };

function apply() {
  if (!ctx || !score) return;
  const { music, sfx, muted } = useSound.getState();
  // Dikuadratkan supaya geseran terasa rata di telinga.
  score.music.gain.setTargetAtTime(muted ? 0 : music ** 2 * 3.6, ctx.currentTime, 0.08);
  score.sfxBus.gain.setTargetAtTime(muted ? 0 : sfx ** 2 * 1.8, ctx.currentTime, 0.03);
  if (muted || !music) score.halt(); else score.play(mood());
}
/** Browser baru mengizinkan suara setelah sentuhan pertama; iOS juga bisa menghentikannya lagi (telepon, pindah aplikasi). */
function wake() {
  if (document.hidden || useSound.getState().muted) return;
  if (!ctx) {
    try { ctx = new AudioContext(); score = new Score(ctx); } catch { return; }
    score.music.gain.value = 0; score.sfxBus.gain.value = 0;
    setInterval(() => { if (ctx!.state === 'running') score!.schedule(ctx!.currentTime + 1.2); }, 250);
    apply();
  }
  if (ctx.state !== 'running') void ctx.resume().catch(() => {});
}
export function play(name: Sfx) {
  const { muted, sfx } = useSound.getState();
  if (!muted && sfx && ctx?.state === 'running' && !document.hidden) score?.sfx(name);
}

export function startAudio() {
  for (const type of ['pointerup', 'touchend', 'keydown']) window.addEventListener(type, wake, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) void ctx?.suspend(); else if (ctx) wake(); });
  useSound.subscribe((s, old) => {
    if (s.music === old.music && s.sfx === old.sfx && s.muted === old.muted) return;
    try { localStorage.setItem(KEY, JSON.stringify({ music: s.music, sfx: s.sfx, muted: s.muted })); } catch { /* mode privat */ }
    wake(); apply();
  });
  useStore.subscribe((s, old) => {
    const phase = s.game?.phase;
    if (phase !== old.game?.phase) {
      apply();
      // Tanpa bunyi saat kembali ke match yang sudah berjalan.
      const resumed = !old.room;
      if (phase === 'GAME_END' && !resumed) play(s.game!.result?.winnerIds.includes(s.game!.you.id) ? 'win' : 'lose');
      else if (phase && !resumed && ENTER[phase]) play(ENTER[phase]);
    }
    if (s.game && old.game && s.game.players.filter((p) => p.alive).length < old.game.players.filter((p) => p.alive).length) play('toll');
    // Hanya chat umum yang berbunyi: bunyi chat kawanan bisa membocorkan role ke orang di sebelahmu.
    const last = s.chat.at(-1);
    if (last && s.chat !== old.chat && old.chat.length && last.id !== old.chat.at(-1)?.id && last.channel === 'public' && last.fromId !== s.room?.youId && !s.muted.includes(last.fromId)) play('pop');
  });
}
