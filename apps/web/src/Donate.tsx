/** Halaman donasi, misalnya https://saweria.co/nama. Kosong = tombol tidak ditampilkan. */
const DONATE_URL: string = 'https://saweria.co/Mainbarengyuk';

export const Donate = ({ className = '' }: { className?: string }) => (DONATE_URL ? (
  <a href={DONATE_URL} target="_blank" rel="noopener noreferrer" className={`btn-line flex items-center justify-center gap-2 border-gold/60 text-gold ${className}`}>
    <svg viewBox="0 0 24 24" aria-hidden className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h2a2.500 2.500 0 0 1 0 5h-2M8 3v2.500M12 3v2.500" /></svg>
    Traktir pembuat game
  </a>
) : null);
