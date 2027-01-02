import { useEffect, useRef, useState } from 'react';
import type { Channel } from '@wsc/shared';
import { Avatar } from './art';
import { send, useStore } from './store';

const TALK = ['MORNING', 'HUNTER', 'DISCUSSION', 'VOTE', 'RESOLUTION', 'GAME_END'];
const LABEL: Record<Channel, string> = { public: '', wolf: 'Kawanan', dead: 'Arwah' };

export function Chat() {
  const chat = useStore((s) => s.chat);
  const muted = useStore((s) => s.muted);
  const me = useStore((s) => s.room!.youId);
  // Nilai primitif agar perubahan timer/pilihan tidak merender ulang chat.
  const phase = useStore((s) => s.game?.phase ?? null);
  const alive = useStore((s) => s.game?.you.alive ?? true);
  const silenced = useStore((s) => s.game?.you.silenced ?? false);
  const wolf = useStore((s) => s.game?.you.faction === 'werewolf');
  const aiQuiet = useStore((s) => !!s.game && s.room!.settings.aiChat !== 'off' && s.room!.aiTalk === 'limited');
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => { if (pinned.current) box.current?.scrollTo({ top: box.current.scrollHeight }); }, [chat]);

  const channel: Channel | null = !phase || phase === 'GAME_END' ? 'public' : !alive ? 'dead'
    : phase === 'NIGHT' ? (wolf ? 'wolf' : null) : silenced ? null : TALK.includes(phase) ? 'public' : null;
  const hint = channel === 'wolf' ? 'Bisik ke kawanan…' : channel === 'dead' ? 'Bicara sesama arwah…'
    : channel ? 'Tulis pesan…' : silenced ? 'Kamu dibungkam hari ini' : 'Desa sedang tidur';
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Chat">
      <div ref={box} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-2 text-sm" aria-live="polite"
        onScroll={(e) => { const b = e.currentTarget; pinned.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }}>
        {!chat.length && <p className="pt-4 text-center text-ash">{phase ? 'Belum ada percakapan.' : 'Belum ada percakapan. AI baru ikut mengobrol setelah permainan dimulai.'}</p>}
        {chat.filter((m) => !muted.includes(m.fromId)).map((m) => (
          <div key={m.id} className={`msg flex items-start gap-2 rounded-lg px-2 py-1 ${m.fromId === me ? 'bg-gold/10' : m.channel === 'wolf' ? 'bg-crimson/25' : 'bg-coal/35'}`}>
          <Avatar id={m.fromId} size={24} />
          <p className="min-w-0 flex-1 break-words">
            {m.channel !== 'public' && <span className={`mr-1 rounded px-1 text-xs ${m.channel === 'wolf' ? 'bg-crimson' : 'bg-rim'}`}>{LABEL[m.channel]}</span>}
            <b className={m.fromId === me ? 'text-gold' : 'text-bone'}>{m.fromName}{m.isAI && ' [AI]'}</b> {m.text}
          </p></div>
        ))}
      </div>
      {aiQuiet && <p className="px-3 pb-1 text-center text-xs text-ash">Kuota obrolan AI sedang habis, jadi AI belum bisa membalas.</p>}
      <form className="flex gap-2 border-t border-rim px-3 py-2" onSubmit={async (e) => {
        e.preventDefault();
        if (!channel || !text.trim()) return;
        const r = await send('chat:send', { channel, text });
        if (r.ok) { setText(''); pinned.current = true; }
      }}>
        <input className="field" aria-label="Pesan" value={text} maxLength={300} disabled={!channel} placeholder={hint} autoComplete="off" onChange={(e) => setText(e.target.value)} />
        <button className="btn-line" disabled={!channel || !text.trim()}>Kirim</button>
      </form>
    </section>
  );
}
