/** Ilustrasi statis ringan: siluet desa, berubah warna siang/malam. */
export function Village({ night, className = '' }: { night: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 480 120" preserveAspectRatio="xMidYMax slice" aria-hidden className={className}>
      <rect width="480" height="120" fill={night ? '#111827' : '#39435a'} />
      <circle cx="318" cy="36" r="17" fill={night ? '#d8cba6' : '#c5a767'} />
      <path d="M0 84 70 58l60 20 74-34 82 38 70-26 124 40v40H0z" fill={night ? '#182136' : '#2c3549'} />
      <path d="M0 120V98h34V84l16-14 16 14v14h28V80l20-18 20 18v18h40V70h6V50l10-16 10 16v20h6v28h44V86l18-15 18 15v12h36V78l21-18 21 18v20h34V88l15-12 15 12v10h62v22z" fill="#0d1016" />
      <g fill="#c5a767" opacity={night ? 1 : 0.35}>
        <path d="M46 86h7v8h-7zM110 84h7v9h-7zM186 56h5v8h-5zM260 88h7v7h-7zM336 82h7v9h-7z" />
      </g>
    </svg>
  );
}
