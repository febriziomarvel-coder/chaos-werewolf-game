import { randomInt } from 'node:crypto';

/** Mengembalikan bilangan bulat seragam 0..n-1. */
export type Rng = (n: number) => number;
/** randomInt memakai CSPRNG dan rejection sampling, jadi tanpa modulo bias. */
export const secureRng: Rng = (n) => randomInt(n);

/** Fisher–Yates; tidak mengubah array asal. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
export const pick = <T>(items: readonly T[], rng: Rng): T => items[rng(items.length)]!;
