import { play, useSound } from './audio';

const set = useSound.setState;
export function SoundButton({ className = '' }: { className?: string }) {
  const off = useSound((s) => s.muted || (!s.music && !s.sfx));
  return (
    <button type="button" aria-label="Pengaturan suara" onClick={() => set({ open: true })} className={`grid size-11 shrink-0 place-items-center rounded-full bg-coal/60 text-gold ${className}`}>
      <svg viewBox="0 0 24 24" aria-hidden className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9.500v5h3.500L12 19V5L7.500 9.500z" fill="currentColor" />{off ? <path d="m16 9.500 5 5m0-5-5 5" /> : <path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" />}
      </svg>
    </button>
  );
}

export function SoundSheet() {
  const { open, music, sfx, muted } = useSound();
  if (!open) return null;
  const close = () => set({ open: false });
  const slider = (label: string, value: number, change: (v: number) => void, done?: () => void) => (
    <label className="flex min-h-11 items-center gap-4"><span className="w-14">{label}</span>
      <input type="range" min="0" max="100" step="5" className="h-11 min-w-0 flex-1 accent-gold" value={Math.round(value * 100)} disabled={muted}
        onChange={(e) => change(Number(e.target.value) / 100)} onPointerUp={done} />
      <span className="w-10 text-right tabular-nums text-ash">{Math.round(value * 100)}%</span></label>
  );
  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/50" onClick={close}>
      <div role="dialog" aria-label="Suara" className="sheet w-full rounded-t-2xl border-t border-gold bg-coal p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="mb-2 font-display text-2xl text-gold">Suara</h2>
        {slider('Musik', music, (v) => set({ music: v }))}
        {slider('Efek', sfx, (v) => set({ sfx: v }), () => play('tap'))}
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button className="btn-line" aria-pressed={muted} onClick={() => set({ muted: !muted })}>{muted ? 'Nyalakan suara' : 'Matikan semua'}</button>
          <button className="btn-gold" autoFocus onClick={close}>Selesai</button>
        </div>
      </div>
    </div>
  );
}
