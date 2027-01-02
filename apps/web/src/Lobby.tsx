import { useState } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS, ROLE_IDS, ROLES, type RoleId } from '@wsc/shared';
import { Chat } from './Chat';
import { Avatar, RoleIcon, Village } from './art';
import { SoundButton } from './Sound';
import { leave, send, toast, useStore } from './store';

function Stepper({ label, value, min, max, step = 1, suffix = '', onChange }: {
  label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span>{label}</span>
      <span className="flex items-center gap-1">
        <button className="size-11 rounded-md border border-rim text-lg" aria-label={`Kurangi ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>−</button>
        <b className="min-w-12 text-center tabular-nums">{value}{suffix}</b>
        <button className="size-11 rounded-md border border-rim text-lg" aria-label={`Tambah ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>+</button>
      </span>
    </div>
  );
}
const Toggle = ({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex min-h-11 items-center justify-between gap-3 text-sm">{label}
    <input type="checkbox" className="size-5 accent-gold" checked={value} onChange={(e) => onChange(e.target.checked)} />
  </label>
);

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-3 text-sm">{label}
      <select className="min-h-11 rounded-md border border-rim bg-coal px-2" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </label>
  );
}
const AI_TALK = {
  on: 'Chat selama permainan dikirim ke penyedia AI agar AI bisa membalas. Jangan tulis data pribadi.',
  limited: 'Kuota obrolan AI sedang habis. AI tetap bermain dan voting.',
  off: 'Obrolan AI belum diaktifkan di server. AI tetap bermain dan voting.',
};

export function Lobby() {
  const room = useStore((s) => s.room)!;
  const [tab, setTab] = useState<'pemain' | 'aturan' | 'chat'>('pemain');
  const me = room.seats.find((s) => s.id === room.youId)!;
  const host = me.isHost;
  const ai = room.seats.filter((s) => s.isAI).length;
  const humans = room.seats.length - ai;
  const { settings, composition } = room;
  const empty = settings.slots - room.seats.length;
  const waiting = room.seats.filter((s) => !s.isAI && !s.isHost && (!s.ready || s.status !== 'connected')).length;
  const setRole = (id: RoleId, n: number) => {
    const next = { ...composition, [id]: n };
    if (!n) delete next[id];
    void send('room:settings', { composition: next });
  };
  const share = async () => {
    const url = `${location.origin}/r/${room.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Werewolf: Social Chaos', url });
      else { await navigator.clipboard.writeText(url); toast('Link undangan disalin.'); }
    } catch (e) { if ((e as Error).name !== 'AbortError') toast(url); }
  };
  const blocker = empty > 0 ? `${empty} slot masih kosong` : room.compositionErrors[0] ?? (waiting ? `Menunggu ${waiting} pemain siap` : null);

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <header className="relative shrink-0 border-b border-rim">
        <Village sky="night" className="h-28 w-full" />
        <div className="absolute inset-0 flex items-end justify-between bg-linear-to-t from-coal/90 to-transparent px-4 pb-2.5">
        <div><p className="text-xs">Kode room</p><p className="text-3xl leading-none font-bold tracking-[0.14em] text-gold">{room.code}</p></div>
        <div className="flex gap-2"><button className="btn-line" onClick={() => void share()}>Undang</button><button className="btn-line" onClick={() => void leave()}>Keluar</button></div>
        </div>
        <SoundButton className="absolute top-2 right-3" />
      </header>
      <nav className="grid grid-cols-3 border-b border-rim text-sm" role="tablist">
        {([['pemain', `Pemain ${room.seats.length}/${settings.slots}`], ['aturan', 'Aturan'], ['chat', 'Chat']] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`min-h-11 ${tab === id ? 'border-b-2 border-gold text-gold' : 'text-ash'}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>
      {tab === 'chat' ? <Chat /> : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {tab === 'pemain' && <>
            {host && <Stepper label="Pemain AI" value={ai} min={0} max={settings.slots - humans} onChange={(count) => void send('room:set_ai', { count })} />}
            {ai > 0 && <p className="mt-1 text-xs text-ash">{settings.aiChat === 'off' && room.aiTalk === 'on' ? 'Obrolan AI dimatikan host.' : AI_TALK[room.aiTalk]}</p>}
            <ul className="mt-2 divide-y divide-rim">
              {room.seats.map((s) => (
                <li key={s.id} className="flex min-h-14 items-center gap-3">
                  <Avatar id={s.id} size={40} />
                  <span className="min-w-0 flex-1 truncate">{s.name}{s.id === me.id && <span className="text-ash"> (kamu)</span>}
                    <span className="block text-xs text-ash">{s.isAI ? `AI, ${s.persona}` : s.isHost ? 'Host' : 'Pemain'}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-sm">
                    {s.status === 'reconnecting' ? <span className="text-blood">Terputus</span> : s.isAI ? <span className="rounded border border-rim px-1.5 text-xs">AI</span>
                      : s.isHost ? null : s.ready ? <span className="text-moss">Siap</span> : <span className="text-ash">Belum siap</span>}
                    {host && s.id !== me.id && <button className="size-11 text-ash" aria-label={`Keluarkan ${s.name}`} onClick={() => void send('room:kick', { playerId: s.id })}>✕</button>}
                  </span>
                </li>
              ))}
            </ul>
          </>}
          {tab === 'aturan' && <fieldset disabled={!host} className="flex flex-col gap-2">
            {!host && <p className="text-sm text-ash">Hanya host yang bisa mengubah aturan.</p>}
            <Stepper label="Jumlah pemain" value={settings.slots} min={Math.max(MIN_PLAYERS, humans)} max={MAX_PLAYERS} onChange={(slots) => void send('room:settings', { slots })} />
            <Stepper label="Waktu diskusi" value={settings.discussionSec} min={30} max={300} step={30} suffix=" dtk" onChange={(discussionSec) => void send('room:settings', { discussionSec })} />
            <Toggle label="Malam pertama tenang (tanpa pembunuhan)" value={settings.peacefulFirstNight} onChange={(v) => void send('room:settings', { peacefulFirstNight: v })} />
            <Toggle label="Role dibuka saat pemain mati" value={settings.revealRoleOnDeath} onChange={(v) => void send('room:settings', { revealRoleOnDeath: v })} />
            <Toggle label="AI menggantikan pemain yang keluar" value={settings.replaceKickedWithAi} onChange={(v) => void send('room:settings', { replaceKickedWithAi: v })} />
            <Pick label="Obrolan AI" value={settings.aiChat} options={[['off', 'Mati'], ['hemat', 'Hemat kuota'], ['ramai', 'Ramai']]} onChange={(v) => void send('room:settings', { aiChat: v })} />
            <Pick label="Kemampuan AI" value={settings.aiLevel} options={[['santai', 'Santai'], ['jago', 'Jago']]} onChange={(v) => void send('room:settings', { aiLevel: v })} />
            <div className="mt-3 flex items-center justify-between"><h2 className="font-display text-2xl text-gold">Role</h2>
              {settings.composition && <button className="btn-line" onClick={() => void send('room:settings', { composition: null })}>Pakai preset</button>}</div>
            {room.compositionErrors.map((e) => <p key={e} className="text-sm text-blood">{e}</p>)}
            {(['werewolf', 'village', 'special'] as const).map((g) => (
              <section key={g}><h3 className="mt-2 text-sm text-ash">{{ werewolf: 'Werewolf', village: 'Village', special: 'Spesial' }[g]}</h3>
                {ROLE_IDS.filter((id) => ROLES[id].group === g).map((id) => (
                  <div key={id} className="border-b border-rim py-1.5">
                    <div className="flex items-center gap-2.5"><RoleIcon role={id} className={`size-7 ${g === 'werewolf' ? 'text-blood' : g === 'village' ? 'text-moss' : 'text-gold'}`} /><div className="flex-1">
                    <Stepper label={ROLES[id].name} value={composition[id] ?? 0} min={0} max={Math.min(ROLES[id].max, settings.slots)} onChange={(n) => setRole(id, n)} /></div></div>
                    <p className="pr-32 text-xs text-ash">{ROLES[id].description}</p>
                  </div>
                ))}
              </section>
            ))}
          </fieldset>}
        </div>
      )}
      {tab !== 'chat' && <footer className="border-t border-rim px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {host ? <>
          {blocker && <p className="mb-2 text-center text-sm text-ash">{blocker}</p>}
          {empty > 0
            ? <button className="btn-gold w-full" onClick={() => void send('room:set_ai', { count: ai + empty })}>Isi {empty} slot dengan AI</button>
            : <button className="btn-gold w-full" disabled={!!blocker} onClick={() => void send('game:start', {})}>Mulai permainan</button>}
        </> : <button className={`w-full ${me.ready ? 'btn-line' : 'btn-gold'}`} onClick={() => void send('room:ready', { ready: !me.ready })}>{me.ready ? 'Batal siap' : 'Saya siap'}</button>}
      </footer>}
    </main>
  );
}
