import type { ReactNode } from 'react';
import { RoleIcon, Village } from '../art';

export interface Game { title: string; blurb: string; tags: string[]; url: string; cover: ReactNode }

/** Tambah game baru dengan menambah satu entri di sini. Yang paling atas tampil pertama. */
export const GAMES: Game[] = [
  {
    title: 'Werewolf: Social Chaos',
    blurb: 'Salah satu dari temanmu adalah serigala. Tuduh, bohong, dan bela diri sebelum desa habis.',
    tags: ['6–16 pemain', 'Mabar online', 'Bisa bareng AI'],
    url: '/',
    cover: (
      <>
        <Village sky="night" className="h-44 w-full" />
        <span className="absolute inset-x-0 bottom-0 grid place-items-center text-blood"><RoleIcon role="werewolf" className="size-24" /></span>
      </>
    ),
  },
];
