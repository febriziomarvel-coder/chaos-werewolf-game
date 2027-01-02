import { createRoot } from 'react-dom/client';
import './index.css';
import { Game } from './Game';
import { Landing } from './Landing';
import { Lobby } from './Lobby';
import { startAudio } from './audio';
import { SoundSheet } from './Sound';
import { useStore } from './store';

function App() {
  const screen = useStore((s) => (s.restoring && !s.room ? 'restore' : !s.room ? 'landing' : s.game ? 'game' : 'lobby'));
  const online = useStore((s) => s.online);
  const toast = useStore((s) => s.toast);
  return (
    <div className="relative mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden bg-slate shadow-2xl sm:border-x sm:border-rim">
      {!online && <p role="status" className="bg-crimson px-3 py-1.5 text-center text-sm">Menyambungkan ke server…</p>}
      {screen === 'restore' && <p className="m-auto text-ash">Kembali ke room…</p>}
      {screen === 'landing' && <Landing />}
      {screen === 'lobby' && <Lobby />}
      {screen === 'game' && <Game />}
      <SoundSheet />
      {toast && <p role="alert" className="sheet absolute inset-x-4 top-12 z-40 rounded-lg shadow-xl border border-gold bg-coal px-4 py-3 text-center text-sm">{toast}</p>}
    </div>
  );
}
startAudio();
createRoot(document.getElementById('root')!).render(<App />);
