import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Donate } from '../Donate';
import '../index.css';
import { GAMES } from './list';

function Share({ title, url }: { title: string; url: string }) {
  const [note, setNote] = useState('');
  const share = async () => {
    const link = new URL(url, location.href).href;
    try {
      if (navigator.share) return await navigator.share({ title, url: link });
      await navigator.clipboard.writeText(link);
      setNote('Link tersalin');
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // pemain menutup menu bagikan
      setNote('Gagal menyalin');
    }
    setTimeout(() => setNote(''), 2000);
  };
  return <button className="btn-line shrink-0" onClick={() => void share()} aria-label={`Bagikan ${title}`}><span aria-live="polite">{note || 'Bagikan'}</span></button>;
}

const Page = () => (
  <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 pt-10 pb-8">
    <header className="text-center">
      <h1 className="font-display text-5xl text-gold">Mainbarengyuk</h1>
      <p className="mt-2 text-ash">Game gratis, langsung main di browser.</p>
    </header>
    <ul className="flex flex-col gap-5">
      {GAMES.map((g) => (
        <li key={g.title} className="overflow-hidden rounded-2xl border border-rim bg-slate">
          <div className="relative overflow-hidden" aria-hidden>{g.cover}</div>
          <div className="flex flex-col gap-3 p-4">
            <h2 className="font-display text-3xl">{g.title}</h2>
            <p>{g.blurb}</p>
            <p className="text-sm text-moss">{g.tags.join(' · ')}</p>
            <div className="flex gap-3">
              <a href={g.url} className="btn-gold flex flex-1 items-center justify-center" aria-label={`Main ${g.title}`}>Main sekarang</a>
              <Share title={g.title} url={g.url} />
            </div>
          </div>
        </li>
      ))}
    </ul>
    <Donate />
    <p className="mt-auto text-center text-xs text-ash">Ikon: <a className="underline" href="https://game-icons.net">game-icons.net</a>, CC BY 3.0</p>
  </main>
);

createRoot(document.getElementById('root')!).render(<Page />);
