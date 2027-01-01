import { io } from 'socket.io-client';
import { create } from 'zustand';
import type { Ack, ChatMessage, EventName, Payload, PlayerView, RoomView, SessionData, SyncPayload } from '@wsc/shared';

interface Store {
  online: boolean; restoring: boolean;
  room: RoomView | null; game: PlayerView | null; chat: ChatMessage[];
  /** Selisih jam server dikurangi jam perangkat. */
  offset: number;
  toast: string | null; muted: string[];
}
export const useStore = create<Store>(() => ({
  online: false, restoring: false, room: null, game: null, chat: [], offset: 0, toast: null, muted: [],
}));
const set = useStore.setState;

// ?profil=b memberi sesi terpisah, untuk menguji beberapa pemain di satu browser.
const profile = new URLSearchParams(location.search).get('profil') ?? '';
const KEY = `wsc:sesi:${profile}`;
const readSession = (): SessionData | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
const inviteCode = () => location.pathname.match(/^\/r\/([A-Za-z0-9]{6})$/)?.[1]?.toUpperCase() ?? '';
export const initialCode = inviteCode();

export const socket = io({ transports: ['websocket', 'polling'] });

let toastTimer = 0;
export function toast(text: string) {
  clearTimeout(toastTimer);
  set({ toast: text });
  toastTimer = window.setTimeout(() => set({ toast: null }), 4000);
}
export async function send<E extends EventName>(event: E, data: Payload<E>): Promise<Ack<SessionData>> {
  try {
    const r: Ack<SessionData> = await socket.timeout(8000).emitWithAck(event, data);
    if (!r.ok && r.error !== 'stale_phase') toast(r.message);
    return r;
  } catch {
    toast('Server tidak merespons. Periksa koneksimu.');
    return { ok: false, error: 'timeout', message: '' };
  }
}
export async function enter(event: 'room:create' | 'room:join', data: { name: string; code?: string }) {
  const r = await send(event, data as Payload<typeof event>);
  if (r.ok && r.data) {
    localStorage.setItem(KEY, JSON.stringify(r.data));
    history.replaceState(null, '', `/r/${r.data.code}${location.search}`);
  }
}
function clearSession() {
  localStorage.removeItem(KEY);
  history.replaceState(null, '', `/${location.search}`);
  set({ room: null, game: null, chat: [], restoring: false });
}
export async function leave() { await send('room:leave', {}); clearSession(); }

socket.on('connect', async () => {
  const s = readSession();
  // Link undangan ke room lain diutamakan dari sesi lama.
  const resumable = s && (!initialCode || initialCode === s.code || useStore.getState().room);
  set({ online: true, restoring: !!resumable });
  if (!resumable) return;
  try {
    const r: Ack = await socket.timeout(8000).emitWithAck('room:resume', { code: s.code, token: s.token });
    if (!r.ok && r.error === 'bad_session') clearSession();
    else if (!r.ok) toast(r.message);
    else history.replaceState(null, '', `/r/${s.code}${location.search}`);
  } catch { toast('Gagal menyambung kembali.'); }
  set({ restoring: false });
});
socket.on('disconnect', () => set({ online: false }));
socket.on('sync', (p: SyncPayload) => set({ room: p.room, game: p.game, offset: p.serverNow - Date.now() }));
socket.on('chat:history', (chat: ChatMessage[]) => set({ chat }));
socket.on('chat:message', (m: ChatMessage) => set((s) => ({ chat: [...s.chat.slice(-299), m] })));
socket.on('session:ended', ({ reason }: { reason: string }) => {
  if (reason === 'left') return;
  if (reason === 'replaced') { set({ room: null, game: null, chat: [] }); toast('Sesi ini dibuka di tab lain.'); return; }
  clearSession();
  toast(reason === 'afk' ? 'Kamu dikeluarkan karena dua kali AFK.' : 'Host mengeluarkanmu dari room.');
});
