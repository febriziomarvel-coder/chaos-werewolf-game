import { useEffect, useState } from 'react';
import { ROLES, type Phase, type PlayerPublic, type PlayerView } from '@wsc/shared';
import { Chat } from './Chat';
import { leave, send, toast, useStore } from './store';
import { Village } from './Village';

const PHASE: Record<Phase, string> = {
  ROLE_REVEAL: 'Takdir dibagikan', NIGHT: 'Malam', MORNING: 'Pagi', HUNTER: 'Tembakan terakhir',
  DISCUSSION: 'Diskusi', VOTE: 'Voting', RESOLUTION: 'Keputusan desa', GAME_END: 'Permainan selesai',
};
const WINNER = { village: 'Village menang', werewolf: 'Werewolf menang', serial_killer: 'Serial Killer menang', draw: 'Seri' };
const FACTION = { village: 'Village', werewolf: 'Werewolf', neutral: 'Neutral' };

/** Terpisah supaya detak jam hanya merender angka ini. */
function Timer() {
  const deadline = useStore((s) => s.game!.deadline);
  const countdown = useStore((s) => s.game!.countdownEndsAt);
  const offset = useStore((s) => s.offset);
  const [, redraw] = useState(0);
  useEffect(() => { const t = setInterval(() => redraw((n) => n + 1), 250); return () => clearInterval(t); }, []);
  const end = countdown === null ? deadline : Math.min(countdown, deadline);
  const left = Math.max(0, Math.ceil((end - (Date.now() + offset)) / 1000));
  return (
    <p role="timer" className={`text-right ${countdown !== null ? 'text-gold' : left <= 10 ? 'text-blood' : 'text-bone'}`}>
      <span className="font-display text-3xl leading-none tabular-nums">{left}</span>
      <span className="block text-xs">{countdown !== null ? 'mengunci' : 'detik'}</span>
    </p>
  );
}

function PlayerTile({ p, game, selectable, selected, packVotes, onPick, onInfo }: {
  p: PlayerPublic; game: PlayerView; selectable: boolean; selected: boolean; packVotes: number; onPick: () => void; onInfo: () => void;
}) {
  const you = p.id === game.you.id;
  const role = you ? game.you.role : p.role;
  const votes = game.phase === 'RESOLUTION' ? (game.lastVote ?? []).filter((v) => v.targetId === p.id).reduce((n, v) => n + v.weight, 0) : 0;
  const status = p.removed ? 'Keluar' : !p.alive ? (role ? '' : 'Mati') : !p.connected ? 'Terputus' : p.silenced ? 'Dibungkam' : p.hasVoted ? 'Memilih' : p.isAI ? 'AI' : '';
  return (
    <button onClick={selectable ? onPick : onInfo} aria-pressed={selectable ? selected : undefined}
      className={`relative flex ${game.players.length > 12 ? 'min-h-[58px]' : 'min-h-[68px]'} flex-col items-center justify-center rounded-md border px-1 py-1 text-center
        ${selected ? 'border-gold bg-gold/20' : selectable ? 'border-gold/60 bg-coal' : 'border-rim bg-coal/50'} ${p.alive ? '' : 'opacity-60'}`}>
      <span aria-hidden className={`font-display text-lg leading-none ${p.alive ? 'text-gold' : 'text-ash'}`}>{p.alive ? p.name[0]!.toUpperCase() : '†'}</span>
      <span className={`w-full truncate text-xs ${p.alive ? '' : 'line-through'}`}>{you ? 'Kamu' : p.name}</span>
      <span className={`w-full truncate text-[11px] leading-tight ${role && ROLES[role].faction === 'werewolf' ? 'text-blood' : 'text-ash'}`}>
        {[role && (!p.alive || !you || game.phase === 'GAME_END') ? ROLES[role].name : '', status].filter(Boolean).join(' · ') || '\u00a0'}
      </span>
      {(votes > 0 || packVotes > 0) && <b className="absolute -top-1 -right-1 min-w-5 rounded-full bg-crimson px-1 text-xs">{votes || packVotes}</b>}
    </button>
  );
}

function RoleCard({ game, onClose }: { game: PlayerView; onClose?: () => void }) {
  const r = ROLES[game.you.role];
  const mates = game.you.faction === 'werewolf' ? game.players.filter((p) => p.id !== game.you.id && p.role && ROLES[p.role].faction === 'werewolf') : [];
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-coal px-8 text-center" role="dialog" aria-label="Role kamu">
      <p className="text-sm text-ash">{FACTION[r.faction]}</p>
      <h2 className={`font-display text-4xl ${r.faction === 'werewolf' ? 'text-blood' : r.faction === 'village' ? 'text-moss' : 'text-gold'}`}>{r.name}</h2>
      <p>{r.description}</p>
      <p className="text-sm text-ash">Menang jika: {r.win}</p>
      {mates.length > 0 && <p className="text-sm">Kawananmu: {mates.map((m) => `${m.name} (${ROLES[m.role!].name})`).join(', ')}</p>}
      {onClose ? <button className="btn-line mt-4" onClick={onClose}>Tutup</button> : <p className="mt-4 text-sm text-ash">Jangan tunjukkan layarmu.</p>}
    </div>
  );
}

function PlayerSheet({ p, onClose }: { p: PlayerPublic; onClose: () => void }) {
  const muted = useStore((s) => s.muted.includes(p.id));
  const [reason, setReason] = useState('');
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-3 rounded-t-xl border-t border-gold bg-coal p-4" role="dialog" aria-label={p.name}>
      <div className="flex items-center justify-between"><h2 className="font-display text-xl">{p.name}{p.isAI && ' [AI]'}</h2><button className="btn-line" onClick={onClose}>Tutup</button></div>
      <button className="btn-line" onClick={() => useStore.setState((s) => ({ muted: muted ? s.muted.filter((x) => x !== p.id) : [...s.muted, p.id] }))}>{muted ? 'Tampilkan pesannya' : 'Blokir pesannya'}</button>
      <form className="flex gap-2" onSubmit={async (e) => {
        e.preventDefault();
        const r = await send('player:report', { playerId: p.id, reason });
        if (r.ok) { toast('Laporan terkirim.'); onClose(); }
      }}>
        <input className="field" aria-label="Alasan laporan" placeholder="Alasan laporan" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className="btn-line" disabled={reason.trim().length < 3}>Lapor</button>
      </form>
    </div>
  );
}

export function Game() {
  const game = useStore((s) => s.game)!;
  const isHost = useStore((s) => s.room!.hostId === s.room!.youId);
  const [tab, setTab] = useState<'chat' | 'catatan'>('chat');
  const [slotIdx, setSlotIdx] = useState(0);
  const [optIdx, setOptIdx] = useState(0);
  const [draft, setDraft] = useState<string[]>([]);
  const [showRole, setShowRole] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const { you, phase, phaseId } = game;
  useEffect(() => { setSlotIdx(0); setOptIdx(0); setDraft([]); }, [phaseId]);

  const slot = game.slots[slotIdx];
  const option = slot?.options[Math.min(optIdx, slot.options.length - 1)];
  const saved = slot?.current && option && slot.current.option === option.id ? slot.current.targets : [];
  const selected = draft.length ? draft : saved;
  const nameOf = (id: string) => (id === you.id ? 'diri sendiri' : game.players.find((p) => p.id === id)?.name ?? '?');

  const submit = async (targets: string[]) => {
    const r = await send('game:choose', { phaseId, slot: slot!.id, option: targets.length ? option!.id : undefined, targets });
    if (r.ok) setDraft([]);
  };
  const pick = (id: string) => {
    if (!option) return;
    const { min, max } = option.count;
    if (max === 1) return void submit([id]);
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id].slice(-max);
    setDraft(next);
    if (next.length >= min) void submit(next);
  };
  const shown = game.players.find((p) => p.id === info);
  const last = game.publicLog.at(-1);
  const notes = [...game.publicLog.map((l) => ({ ...l, mine: false })), ...game.privateLog.map((l) => ({ ...l, mine: true }))].sort((a, b) => a.round - b.round);

  return (
    <main className="relative flex min-h-0 flex-1 flex-col">
      <header className="relative shrink-0">
        <Village night={phase === 'NIGHT' || phase === 'ROLE_REVEAL'} className="h-20 w-full" />
        <div className="absolute inset-0 flex items-start justify-between bg-coal/35 px-4 pt-2">
          <div><h1 className="font-display text-2xl leading-tight">{PHASE[phase]}</h1><p className="text-xs">{game.round ? `Ronde ${game.round}` : 'Persiapan'}</p></div>
          {phase !== 'GAME_END' && <Timer />}
        </div>
      </header>

      {phase === 'GAME_END' && game.result && (
        <section className="border-b border-rim px-4 py-3 text-center">
          <h2 className="font-display text-2xl text-gold">{WINNER[game.result.winner]}</h2>
          <p className="text-sm">{game.result.winnerIds.includes(you.id) ? 'Kamu menang.' : 'Kamu kalah.'} <span className="text-ash">Pemenang: {game.result.winnerIds.map((id) => game.players.find((p) => p.id === id)!.name).join(', ') || 'tidak ada'}.</span></p>
        </section>
      )}

      <section aria-label="Pemain" className="grid shrink-0 grid-cols-4 gap-1.5 px-3 pt-3">
        {game.players.map((p) => (
          <PlayerTile key={p.id} p={p} game={game} selectable={!!option?.targets.includes(p.id)} selected={selected.includes(p.id)}
            packVotes={game.packPicks?.filter((x) => x.targets.includes(p.id)).length ?? 0}
            onPick={() => pick(p.id)} onInfo={() => p.id !== you.id && setInfo(p.id)} />
        ))}
      </section>

      {last && <p className="shrink-0 truncate px-4 pt-2 text-sm text-gold" title={last.text}>{last.text}</p>}
      <nav className="mt-1 flex shrink-0 border-b border-rim px-2 text-sm" role="tablist">
        {(['chat', 'catatan'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`min-h-10 px-3 capitalize ${tab === t ? 'border-b-2 border-gold text-gold' : 'text-ash'}`} onClick={() => setTab(t)}>{t}</button>)}
        <button className="ml-auto min-h-10 px-3 text-ash" onClick={() => setShowRole(true)}>Role saya</button>
      </nav>
      {tab === 'chat' ? <Chat /> : (
        <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 py-2 text-sm">
          {notes.map((l, i) => <li key={i} className={l.mine ? 'text-moss' : ''}><span className="text-ash">R{l.round}</span> {l.mine && <b>Rahasia: </b>}{l.text}</li>)}
          {game.lastVote && <li className="text-ash">Voting terakhir: {game.lastVote.map((v) => `${game.players.find((p) => p.id === v.voterId)!.name} → ${v.targetId ? game.players.find((p) => p.id === v.targetId)!.name : 'abstain'}${v.weight > 1 ? ' (×2)' : ''}`).join(', ')}</li>}
        </ul>
      )}

      <footer className="shrink-0 border-t border-rim bg-coal px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {slot && option ? <>
          {(game.slots.length > 1 || slot.options.length > 1) && <div className="mb-2 flex flex-wrap gap-2">
            {game.slots.length > 1 && game.slots.map((s, i) => <button key={s.id} aria-pressed={i === slotIdx} className={`min-h-10 rounded-md border px-3 text-sm ${i === slotIdx ? 'border-gold text-gold' : 'border-rim'}`} onClick={() => { setSlotIdx(i); setOptIdx(0); setDraft([]); }}>{s.label}{s.current && ' ✓'}</button>)}
            {slot.options.length > 1 && slot.options.map((o, i) => <button key={o.id} aria-pressed={o === option} className={`min-h-10 rounded-md border px-3 text-sm ${o === option ? 'border-gold text-gold' : 'border-rim'}`} onClick={() => { setOptIdx(i); setDraft([]); }}>{o.label}</button>)}
          </div>}
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm">{slot.current
              ? slot.current.targets.length ? <>{slot.options.find((o) => o.id === slot.current!.option)?.label}: <b className="text-gold">{slot.current.targets.map(nameOf).join(', ')}</b></> : <b>{slot.id === 'vote' ? 'Kamu abstain' : 'Dilewati'}</b>
              : <>{option.label}: ketuk {option.count.min > 1 ? `${option.count.min} pemain` : 'pemain'} di atas</>}</p>
            <button className="btn-line shrink-0" aria-pressed={slot.current?.targets.length === 0} onClick={() => void submit([])}>{slot.id === 'vote' ? 'Abstain' : 'Lewati'}</button>
          </div>
        </> : phase === 'DISCUSSION' && you.alive ? (
          <button className={`w-full ${you.readyToVote ? 'btn-line' : 'btn-gold'}`} disabled={you.readyToVote} onClick={() => void send('game:ready_vote', { phaseId })}>
            {you.readyToVote ? 'Menunggu yang lain' : 'Siap voting'} ({game.readyCount?.ready}/{game.readyCount?.total})
          </button>
        ) : phase === 'GAME_END' ? (
          <div className="grid grid-cols-2 gap-3"><button className="btn-line" onClick={() => void leave()}>Keluar</button>
            {isHost ? <button className="btn-gold" onClick={() => void send('game:rematch', {})}>Main lagi</button> : <p className="self-center text-center text-sm text-ash">Menunggu host</p>}</div>
        ) : <p className="py-2.5 text-center text-sm text-ash">{!you.alive ? 'Kamu sudah mati. Saksikan saja.' : phase === 'NIGHT' ? 'Kamu tidur. Tunggu sampai pagi.' : 'Sebentar…'}</p>}
        {you.canRevealMayor && <button className="btn-line mt-2 w-full" onClick={() => void send('game:mayor_reveal', {})}>Buka jati diri sebagai Mayor</button>}
      </footer>

      {phase === 'ROLE_REVEAL' && <RoleCard game={game} />}
      {showRole && phase !== 'ROLE_REVEAL' && <RoleCard game={game} onClose={() => setShowRole(false)} />}
      {shown && !option?.targets.includes(shown.id) && <PlayerSheet p={shown} onClose={() => setInfo(null)} />}
    </main>
  );
}
