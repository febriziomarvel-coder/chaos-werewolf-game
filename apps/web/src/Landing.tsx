import { useState } from 'react';
import { enter, initialCode, useStore } from './store';
import { Village } from './art';
import { Donate } from './Donate';
import { SoundButton } from './Sound';

export function Landing() {
  const online = useStore((s) => s.online);
  const [name, setName] = useState('');
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const validName = name.trim().length >= 2;
  const go = async (event: 'room:create' | 'room:join') => {
    setBusy(true);
    await enter(event, event === 'room:join' ? { name, code } : { name });
    setBusy(false);
  };
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="relative shrink-0">
        <Village sky="night" className="h-[38dvh] max-h-80 min-h-44 w-full" />
        <SoundButton className="absolute top-3 right-3" />
      </div>
      <form className="flex flex-1 flex-col gap-4 bg-linear-to-b from-[#090c13] to-slate to-40% px-6 pt-1 pb-8" onSubmit={(e) => { e.preventDefault(); void go(code.length === 6 ? 'room:join' : 'room:create'); }}>
        <h1 className="font-display text-6xl leading-[0.8] text-gold">Werewolf<span className="mt-2 block text-3xl leading-none text-bone">Social Chaos</span></h1>
        <p className="text-sm text-ash">Kumpulkan warga, isi kursi kosong dengan AI, dan temukan serigalanya sebelum desa habis.</p>
        <label className="mt-2 text-sm">Nama tampilan
          <input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoComplete="nickname" placeholder="2–20 karakter" />
        </label>
        <label className="text-sm">Kode room
          <input className="field mt-1 uppercase tracking-[0.3em]" value={code} maxLength={6} autoComplete="off" autoCapitalize="characters" placeholder="ABC234"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
        </label>
        <div className="mt-auto grid grid-cols-2 gap-3">
          <button type="button" className={code.length === 6 ? 'btn-line' : 'btn-gold'} disabled={!validName || busy || !online} onClick={() => void go('room:create')}>Buat room</button>
          <button type="button" className={code.length === 6 ? 'btn-gold' : 'btn-line'} disabled={!validName || code.length !== 6 || busy || !online} onClick={() => void go('room:join')}>Gabung</button>
        </div>
        <Donate />
        <p className="text-center text-xs text-ash">Ikon role: <a className="underline" href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a>, CC BY 3.0</p>
      </form>
    </main>
  );
}
