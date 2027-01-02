import { useEffect, useRef, useState } from 'react';
import { ROLES, type Phase, type PlayerPublic, type PlayerView } from '@wsc/shared';
import { Chat } from './Chat';
import { leave, send, toast, useStore } from './store';
import { Avatar, RoleIcon, Tomb, Village, type Sky } from './art';
import { play } from './audio';
import { Donate } from './Donate';
import { SoundButton } from './Sound';

const PHASE: Record<Phase, string> = {
  ROLE_REVEAL: 'Takdir dibagikan', NIGHT: 'Malam', MORNING: 'Pagi', HUNTER: 'Tembakan terakhir',
  DISCUSSION: 'Diskusi', VOTE: 'Voting', RESOLUTION: 'Keputusan desa', GAME_END: 'Permainan selesai',
};
const SKY: Record<Phase, Sky> = {
  ROLE_REVEAL: 'night', NIGHT: 'night', MORNING: 'day', DISCUSSION: 'day', HUNTER: 'dusk', VOTE: 'dusk', RESOLUTION: 'dusk', GAME_END: 'day',
};
const OPENING: Partial<Record<Phase, [string, string]>> = {
  NIGHT: ['Malam tiba', 'Desa terlelap. Serigala terjaga.'], MORNING: ['Fajar menyingsing', 'Siapa yang masih bernapas?'],
  HUNTER: ['Peluru terakhir', 'Sang pemburu membidik.'], DISCUSSION: ['Balai desa dibuka', 'Bicara, tuduh, bela diri.'], VOTE: ['Saatnya memilih', 'Satu nama akan digantung.'],
};
const WINNER = { village: 'Village menang', werewolf: 'Werewolf menang', serial_killer: 'Serial Killer menang', draw: 'Seri' };
const CARD = { village: 'bg-linear-to-b from-[#24392f] to-coal', werewolf: 'bg-linear-to-b from-[#4a1c24] to-coal', neutral: 'bg-linear-to-b from-[#40351f] to-coal' };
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
  const hurry = left > 0 && left <= 5;
  useEffect(() => { if (hurry) play('tick'); }, [left, hurry]);
  return (
    <p role="timer" className={`min-w-11 text-center ${countdown !== null ? 'text-gold' : left <= 10 ? 'text-blood' : 'text-bone'}`}>
      <span className={`block text-3xl leading-none font-bold lining-nums tabular-nums ${hurry ? 'urgent' : ''}`}>{left}</span>
      <span className="block text-xs">{countdown !== null ? 'mengunci' : 'detik'}</span>
    </p>
  );
}

/** Judul singkat saat fase berganti. Tidak menghalangi sentuhan. */
function Opening({ phase, phaseId }: { phase: Phase; phaseId: string | number }) {
  const first = useRef(phaseId);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (first.current === phaseId) return;
    first.current = '';
    setOn(true);
    const t = setTimeout(() => setOn(false), 1900);
    return () => clearTimeout(t);
  }, [phaseId]);
  const text = OPENING[phase];
  return on && text ? (
    <div key={phaseId} aria-hidden className="banner pointer-events-none absolute inset-x-0 top-0 z-10 flex h-3/5 flex-col items-center justify-center bg-linear-to-b from-coal/95 via-coal/85 to-transparent text-center">
      <p className="font-display text-5xl text-gold">{text[0]}</p><p className="mt-1 text-lg">{text[1]}</p>
    </div>
  ) : null;
}

const tint = (faction: string) => (faction === 'werewolf' ? 'text-blood' : faction === 'village' ? 'text-moss' : 'text-gold');

function PlayerTile({ p, game, selectable, selected, packVotes, onPick, onInfo }: {
  p: PlayerPublic; game: PlayerView; selectable: boolean; selected: boolean; packVotes: number; onPick: () => void; onInfo: () => void;
}) {
  const you = p.id === game.you.id;
  const role = you ? game.you.role : p.role;
  const votes = game.phase === 'RESOLUTION' ? (game.lastVote ?? []).filter((v) => v.targetId === p.id).reduce((n, v) => n + v.weight, 0) : 0;
  const status = p.removed ? 'Keluar' : !p.alive ? (role ? '' : 'Mati') : !p.connected ? 'Terputus' : p.silenced ? 'Dibungkam' : p.hasVoted ? 'Memilih' : p.isAI ? 'AI' : '';
  const crowded = game.players.length > 12;
  return (
    <button onClick={selectable ? onPick : onInfo} aria-pressed={selectable ? selected : undefined}
      className={`relative flex ${crowded ? 'min-h-[54px] !py-0.5' : 'min-h-[76px]'} flex-col items-center justify-center rounded-lg border px-1 py-1 text-center
        ${selected ? 'border-gold bg-gold/25 shadow-[0_0_14px_#c5a76766]' : selectable ? 'border-gold/60 bg-coal' : 'border-rim bg-coal/50'} ${p.alive ? '' : 'opacity-70'}`}>
      <span className={`relative rounded-full ${you ? 'ring-2 ring-gold' : ''} ${p.alive && !p.connected && !p.isAI ? 'opacity-40' : ''}`}>{p.alive ? <Avatar id={p.id} size={crowded ? 24 : 38} /> : <Tomb size={crowded ? 24 : 38} />}</span>
      <span className={`w-full truncate text-xs leading-tight ${p.alive ? '' : 'line-through'}`}>{you ? 'Kamu' : p.name}</span>
      <span className={`w-full truncate text-[11px] leading-tight ${role && ROLES[role].faction === 'werewolf' ? 'text-blood' : 'text-ash'}`}>
        {[role && (!p.alive || !you || game.phase === 'GAME_END') ? ROLES[role].name : '', status].filter(Boolean).join(' · ') || '\u00a0'}
      </span>
      {(votes > 0 || packVotes > 0) && <b className="badge absolute -top-1 -right-1 min-w-5 rounded-full bg-crimson px-1 text-xs">{votes || packVotes}</b>}
    </button>
  );
}

function RoleCard({ game, onClose }: { game: PlayerView; onClose?: () => void }) {
  const r = ROLES[game.you.role];
  const mates = game.you.faction === 'werewolf' ? game.players.filter((p) => p.id !== game.you.id && p.role && ROLES[p.role].faction === 'werewolf') : [];
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-5 overflow-y-auto bg-coal/95 px-8 py-6 text-center [perspective:1200px]" role="dialog" aria-label="Role kamu">
      <div className="card relative w-full max-w-72">
        <div aria-hidden className="card-back absolute inset-0 grid place-items-center rounded-2xl border-2 border-gold/70 text-gold/60"><RoleIcon role="werewolf" className="size-24" /></div>
        <div className={`flex flex-col items-center gap-2.5 rounded-2xl border-2 border-gold/70 px-5 py-7 ${CARD[r.faction]}`}>
          <p className="text-sm text-bone/80">{FACTION[r.faction]}</p>
          <RoleIcon role={r.id} className={`size-28 ${tint(r.faction)}`} />
          <h2 className={`font-display text-4xl leading-none ${tint(r.faction)}`}>{r.name}</h2>
          <p>{r.description}</p>
          <p className="text-sm text-bone/80">Menang jika: {r.win}</p>
          {mates.length > 0 && <p className="text-sm">Kawananmu: {mates.map((m) => `${m.name} (${ROLES[m.role!].name})`).join(', ')}</p>}
        </div>
      </div>
      {onClose ? <button className="btn-line" onClick={onClose}>Tutup</button> : <p className="text-sm text-ash">Jangan tunjukkan layarmu.</p>}
    </div>
  );
}

function PlayerSheet({ p, onClose }: { p: PlayerPublic; onClose: () => void }) {
  const muted = useStore((s) => s.muted.includes(p.id));
  const [reason, setReason] = useState('');
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-3 rounded-t-xl border-t border-gold bg-coal p-4 sheet" role="dialog" aria-label={p.name}>
      <div className="flex items-center justify-between"><h2 className="flex items-center gap-3 text-xl font-bold"><Avatar id={p.id} size={48} />{p.name}{p.isAI && ' [AI]'}</h2><button className="btn-line" onClick={onClose}>Tutup</button></div>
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
    // Malam hari sengaja senyap: bunyi ketukan bisa membocorkan role ke orang di sebelahmu.
    if (phase !== 'NIGHT') play('tap');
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

  const won = !!game.result?.winnerIds.includes(you.id);

  return (
    <main data-sky={SKY[phase]} className="mood relative flex min-h-0 flex-1 flex-col">
      <header className="relative shrink-0">
        <Village sky={SKY[phase]} className={`${game.players.length > 12 ? 'h-16' : 'h-24'} w-full`} />
        <div className="absolute inset-0 flex items-start gap-2 bg-linear-to-r from-coal/75 via-transparent to-coal/75 px-4 pt-2 [text-shadow:0_1px_4px_#000]">
          <div className="mr-auto"><h1 className="font-display text-3xl leading-none">{PHASE[phase]}</h1><p className="text-xs">{game.round ? `Ronde ${game.round}` : 'Persiapan'}</p></div>
          <SoundButton />
          {phase !== 'GAME_END' && <Timer />}
        </div>
      </header>

      {phase === 'GAME_END' && game.result && (
        <section className={`relative shrink-0 overflow-hidden border-b border-rim px-4 py-3 text-center ${won ? 'bg-gold/10' : 'bg-crimson/20'}`}>
          {won && Array.from({ length: 14 }, (_, i) => <i key={i} aria-hidden className="ember absolute -bottom-2 size-1 rounded-full bg-gold" style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * -0.9) % 4}s` }} />)}
          {game.result.winner !== 'draw' && <RoleIcon role={game.result.winner === 'village' ? 'villager' : game.result.winner} className={`mx-auto size-14 ${tint(game.result.winner)}`} />}
          <h2 className="font-display text-4xl leading-none text-gold">{WINNER[game.result.winner]}</h2>
          <p className="text-sm">{won ? 'Kamu menang.' : 'Kamu kalah.'} <span className="text-ash">Pemenang: {game.result.winnerIds.map((id) => game.players.find((p) => p.id === id)!.name).join(', ') || 'tidak ada'}.</span></p>
        </section>
      )}

      <section aria-label="Pemain" className="grid shrink-0 grid-cols-4 gap-1.5 px-3 pt-2">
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
          <><Donate className="mb-2" /><div className="grid grid-cols-2 gap-3"><button className="btn-line" onClick={() => void leave()}>Keluar</button>
            {isHost ? <button className="btn-gold" onClick={() => void send('game:rematch', {})}>Main lagi</button> : <p className="self-center text-center text-sm text-ash">Menunggu host</p>}</div></>
        ) : <p className="py-2.5 text-center text-sm text-ash">{!you.alive ? 'Kamu sudah mati. Saksikan saja.' : phase === 'NIGHT' ? 'Kamu tidur. Tunggu sampai pagi.' : 'Sebentar…'}</p>}
        {you.canRevealMayor && <button className="btn-line mt-2 w-full" onClick={() => void send('game:mayor_reveal', {})}>Buka jati diri sebagai Mayor</button>}
      </footer>

      <Opening phase={phase} phaseId={phaseId} />
      {phase === 'ROLE_REVEAL' && <RoleCard game={game} />}
      {showRole && phase !== 'ROLE_REVEAL' && <RoleCard game={game} onClose={() => setShowRole(false)} />}
      {shown && !option?.targets.includes(shown.id) && <PlayerSheet p={shown} onClose={() => setInfo(null)} />}
    </main>
  );
}
