import { createRoot } from 'react-dom/client';
import { Donate } from '../Donate';
import '../index.css';
import { GAMES } from './list';

createRoot(document.getElementById('root')!).render(
  <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-5 py-10">
    <header className="text-center">
      <h1 className="font-display text-5xl text-gold">Mainbarengyuk</h1>
      <p className="mt-2 text-ash">Pilih game, langsung main.</p>
    </header>
    <ul className="flex flex-col gap-4">
      {GAMES.map((g) => <li key={g.url}><a href={g.url} className="btn-gold flex min-h-16 items-center justify-center text-center text-lg">{g.title}</a></li>)}
    </ul>
    <Donate />
  </main>,
);
