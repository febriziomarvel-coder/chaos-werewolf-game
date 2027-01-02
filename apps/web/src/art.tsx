import { memo } from 'react';
import type { RoleId } from '@wsc/shared';
import { ROLE_ICON } from './roleIcons';

export type Sky = 'night' | 'day' | 'dusk';

// Pinus dibuat dari rumus supaya hutannya rapat tanpa path panjang.
const forest = (base: number, gap: number, size: number, seed: number) => {
  let d = '';
  for (let x = -10, i = seed; x < 490; i++) {
    const h = size * (0.65 + ((i * 7919) % 100) / 160);
    const w = h * 0.36;
    d += `M${x} ${base}l${w / 2} ${-h * 0.5}h${-w * 0.16}l${w * 0.3} ${-h * 0.5}l${w * 0.3} ${h * 0.5}h${-w * 0.16}l${w / 2} ${h * 0.5}z`;
    x += gap * (0.6 + ((i * 104729) % 100) / 120);
  }
  return d;
};
const FAR = forest(106, 13, 34, 3);
const NEAR = forest(142, 21, 44, 11);
// Deret rasio emas: tersebar rata tanpa menggumpal.
const STARS = Array.from({ length: 46 }, (_, i) => [((i * 0.618034) % 1) * 480, ((i * 0.754878 + 0.3) % 1) * 78, 0.4 + ((i * 31) % 10) / 14] as const);
const HOUSES = [[60, 34, 24], [112, 28, 20], [232, 38, 26], [286, 30, 21], [372, 36, 25], [420, 26, 18]] as const;

/** Desa yang berganti langit mengikuti fase. Semua gerak memakai transform/opacity agar ringan di HP. */
export const Village = memo(function Village({ sky, className = '' }: { sky: Sky; className?: string }) {
  const lit = sky === 'day' ? 0.25 : 1;
  const show = (on: boolean) => ({ opacity: on ? 1 : 0, transition: 'opacity 1.8s ease' });
  return (
    <svg viewBox="0 0 480 140" preserveAspectRatio="xMidYMax slice" aria-hidden className={`scene ${className}`}>
      <defs>
        {([['night', '#0a0f1f', '#1c2746', '#34406a'], ['day', '#4f86ad', '#a3c0c2', '#f2d79c'], ['dusk', '#1d1730', '#5a2735', '#b9603f']] as const).map(([id, a, b, c]) => (
          <linearGradient key={id} id={`sky-${id}`} x2="0" y2="1"><stop stopColor={a} /><stop offset=".55" stopColor={b} /><stop offset="1" stopColor={c} /></linearGradient>
        ))}
        <radialGradient id="glow"><stop stopColor="#f3e3b3" stopOpacity=".5" /><stop offset="1" stopColor="#f3e3b3" stopOpacity="0" /></radialGradient>
        <linearGradient id="mist" x2="0" y2="1"><stop stopColor="#c8d2e6" stopOpacity="0" /><stop offset=".6" stopColor="#c8d2e6" stopOpacity=".2" /><stop offset="1" stopColor="#c8d2e6" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="480" height="140" fill="url(#sky-night)" />
      <rect width="480" height="140" fill="url(#sky-dusk)" style={show(sky === 'dusk')} />
      <rect width="480" height="140" fill="url(#sky-day)" style={show(sky === 'day')} />
      <g style={show(sky !== 'day')}>
        {STARS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="#f0e9d2" className={i % 3 ? '' : 'twinkle'} style={{ animationDelay: `${i * -0.7}s` }} opacity=".8" />)}
      </g>
      <g style={{ transform: sky === 'day' ? 'translateY(-90px)' : 'none', transition: 'transform 2.2s ease' }}>
        <circle cx="240" cy="44" r="46" fill="url(#glow)" /><circle cx="240" cy="44" r="19" fill="#ece0bd" />
        <g fill="#cdbd92"><circle cx="234" cy="38" r="4" /><circle cx="247" cy="49" r="5.5" /><circle cx="233" cy="52" r="2.4" /></g>
      </g>
      <g style={{ transform: sky === 'day' ? 'none' : 'translateY(90px)', transition: 'transform 2.2s ease' }}>
        <circle cx="240" cy="46" r="52" fill="url(#glow)" /><circle cx="240" cy="46" r="15" fill="#f6dc9a" />
      </g>
      <path d="M0 92 58 62l46 22 62-38 70 40 58-30 66 32 54-26 66 30v60H0z" fill={sky === 'day' ? '#7394a0' : '#1f2946'} style={{ transition: 'fill 1.8s' }} />
      <path d={FAR + 'M0 104h480v40H0z'} fill={sky === 'day' ? '#4b7061' : '#141c31'} style={{ transition: 'fill 1.8s' }} />
      <rect x="-60" y="82" width="600" height="30" fill="url(#mist)" className="mist" />
      {/* Desa */}
      <path d="M0 122q120-14 240-6t240-2v30H0z" fill={sky === 'day' ? '#3b5444' : '#10151f'} style={{ transition: 'fill 1.8s' }} />
      <g fill={sky === 'day' ? '#3a2c28' : '#0d1119'} style={{ transition: 'fill 1.8s' }}>
        {HOUSES.map(([x, w, h]) => <path key={x} d={`M${x} 124v${-h * 0.55}l-4 1 ${w / 2 + 4} ${-h * 0.75} ${w / 2 + 4} ${h * 0.75}-4-1v${h * 0.55}z`} />)}
        <path d="M168 124V84l9-24 9 24v40zM175.800 60v-9h-3v-2.400h3v-4h2.400v4h3V51h-3v9zM186 124v-20h22v20z" />
      </g>
      <g fill="#f0b55a" opacity={lit} style={{ transition: 'opacity 1.8s' }}>
        {HOUSES.map(([x, w], i) => <g key={x} className={i % 2 ? 'flicker' : ''} style={{ animationDelay: `${i * -1.3}s` }}><rect x={x + w * 0.22} y="112" width="4.500" height="5.500" rx=".5" /><rect x={x + w * 0.6} y="112" width="4.500" height="5.500" rx=".5" /></g>)}
        <path d="M174.500 84a2.500 2.500 0 0 1 5 0v6h-5z" />
      </g>
      {[80, 250, 390].map((x, i) => <circle key={x} cx={x} cy="98" r="3" fill="#aab4c8" className="smoke" style={{ animationDelay: `${i * -1.9}s` }} />)}
      <path d={NEAR + 'M0 138h480v4H0z'} fill={sky === 'day' ? '#1c3029' : '#090c13'} style={{ transition: 'fill 1.8s' }} />
    </svg>
  );
});

// ---------- Wajah warga ----------
const SKIN = ['#f0c9a4', '#dba67c', '#c08a5e', '#9a6641', '#744a30'];
const HAIR = ['#2a2023', '#4b2f22', '#7c4a26', '#b5803e', '#8f8f96', '#5d2420'];
const CLOTH = ['#7b3a3f', '#3f6b4f', '#3d5580', '#8a6a34', '#5f4475', '#2f6b70', '#8a4f2c', '#56606f'];
const hash = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; };

/** Wajah selalu sama untuk id yang sama dan tidak pernah bergantung pada role. */
export const Avatar = memo(function Avatar({ id, size }: { id: string; size: number }) {
  let h = hash(id);
  const take = (n: number) => { const v = h % n; h = Math.imul(h ^ (h >>> 13), 1540483477) >>> 0; return v; };
  const skin = SKIN[take(5)]!, hair = HAIR[take(6)]!, cloth = CLOTH[take(8)]!, hat = CLOTH[take(8)]!, style = take(8), beard = take(4) === 0, brow = take(3), mouth = take(3);
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden className="shrink-0 rounded-full">
      <rect width="40" height="40" fill={cloth} /><rect width="40" height="40" fill="#0b0f1a" opacity=".62" />
      {style === 0 && <path d="M8 40V18a12 13 0 0 1 24 0v22z" fill={hair} />}
      {style === 1 && <path d="M7 40V19a13 15 0 0 1 26 0v21z" fill={hat} />}
      <path d="M4 42c0-9 7-12 16-12s16 3 16 12z" fill={cloth} />
      <path d="M16 25h8v6a4 3 0 0 1-8 0z" fill={skin} /><path d="M16 27.500q4 3.500 8 0v1.500q-4 3-8 0z" opacity=".2" />
      <ellipse cx="20" cy="19" rx="8" ry="9.500" fill={skin} />
      {beard && <path d="M12 20q1 10 8 10t8-10q-1.500 4-4 4-2-1.500-4-1.500t-4 1.500q-2.500 0-4-4z" fill={hair} />}
      {style === 1 ? <path d="M9 24C7 6 33 6 31 24c0-7-5-11-11-11S9 17 9 24z" fill={hat} />
        : style === 2 ? <><path d="M12 17q8-5 16 0v-4H12z" fill={hair} /><ellipse cx="20" cy="13.500" rx="15" ry="2.800" fill="#b99a58" /><path d="M13 13q0-8 7-8t7 8z" fill="#cdae6a" /><path d="M13 12.500h14v-2H13.200z" fill={hat} /></>
        : style === 3 ? <><path d="M11.500 18q1-4 8.500-4t8.500 4v-5h-17z" fill={hair} /><path d="M11 14q0-9 9-9t9 9q-9-3-18 0z" fill={hat} /></>
        : style === 4 ? <path d="M11 20c-2-14 20-15 18 0-1-5-3-7-5-7.500-4 2-9 1.500-11 2.500-1 1-1.600 3-2 5z" fill={hair} />
        : style === 5 ? <><circle cx="20" cy="6.500" r="4" fill={hair} /><path d="M11.300 19c0-13 17.400-13 17.400 0-2-5-5-6.500-8.700-6.500S13.300 14 11.300 19z" fill={hair} /></>
        : style === 6 ? <path d="M11 24c-3-5-1-15 9-15s12 10 9 15c0-5-1-8-3-10-4 1-8 0-10-1-3 2-5 6-5 11z" fill={hair} />
        : style === 7 ? <path d="M12 17q0-4 2-6 0 2 6 1.500T26 11q2 2 2 6 1.500-9-8-9t-8 9z" fill={hair} />
        : <path d="M11 20c0-14 18-14 18 0-1.500-4-4-7-9-7s-7.500 3-9 7z" fill={hair} />}
      <g fill="#1a1416"><circle cx="16.800" cy="19.500" r="1.200" /><circle cx="23.200" cy="19.500" r="1.200" /></g>
      <path d={['M15 16.800h3.400M21.600 16.800H25', 'M15 17.300l3.400-.8M21.600 16.500l3.400.8', 'M15 16.500l3.400.9M21.600 17.400l3.400-.9'][brow]} stroke={hair} strokeWidth="1" strokeLinecap="round" />
      <path d={['M18 24.800h4', 'M17.800 24.300q2.200 1.700 4.400 0', 'M18 25q2-1.200 4 0'][mouth]} stroke="#5b2a26" strokeWidth="1" strokeLinecap="round" fill="none" />
    </svg>
  );
});

export const Tomb = memo(({ size }: { size: number }) => (
  <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden className="tomb shrink-0">
    <path d="M9 36V17a11 12 0 0 1 22 0v19z" fill="#59637a" /><path d="M12 36V17a8 9 0 0 1 16 0v19z" fill="#6d7891" />
    <path d="M18.700 15h2.600v4H25v2.400h-3.700V29h-2.600v-7.600H15V19h3.700z" fill="#3a4357" />
    <path d="M3 38q3-5 7-3 3-3 6 0 4-3 8 0 4-3 6 0 5-2 7 3z" fill="#2f4a3b" />
  </svg>
));

export const RoleIcon = ({ role, className = '' }: { role: RoleId; className?: string }) => (
  <svg viewBox="0 0 512 512" aria-hidden className={`shrink-0 fill-current ${className}`}><path d={ROLE_ICON[role]} /></svg>
);
