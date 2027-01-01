# Arsitektur MVP

## 1. Gambaran

```mermaid
flowchart LR
  subgraph Browser
    UI[React + Zustand]
  end
  subgraph Server Node
    IO[Gateway Socket.IO<br/>zod, rate limit, otorisasi]
    RM[RoomManager / Room<br/>kursi, token, chat, timer]
    EN[packages/engine<br/>state machine murni]
    VW[buildPlayerView<br/>satu-satunya proyeksi keluar]
    AI[AiBrain<br/>heuristik / LLM]
  end
  DB[(PostgreSQL)]
  LLM[Provider model]
  UI <--> IO --> RM --> EN
  EN --> VW --> IO
  VW --> AI --> RM
  AI -.milestone 3.-> LLM
  RM -.milestone 5.-> DB
```

| Keputusan | Alasan |
|---|---|
| Engine murni (tanpa I/O, jam dan RNG disuntikkan) | Timer 60/5 dtk dan keacakan bisa dites deterministik tanpa menunggu |
| `PlayerView` satu-satunya keluaran | Privasi role cukup dijaga dan dites di satu fungsi, untuk manusia dan AI sekaligus |
| Kirim snapshot per pemain, bukan delta | Reconnect = kirim ulang snapshot. Ukurannya kecil pada 16 pemain |
| Timer dikirim sebagai `endsAt` + `serverNow` | Tanpa event per detik; client menghitung offset, tidak percaya jam HP |
| Match aktif di memori satu proses | Paling sederhana untuk MVP. **Batasan: restart server memutus match berjalan** |
| Socket.IO, Fastify, React/Vite/Tailwind | Sesuai rekomendasi brief; Socket.IO memberi ack, heartbeat, dan reconnect |

Skala lebih dari satu proses nanti: sticky routing per room code + Redis untuk snapshot state.

## 2. Struktur folder

```
packages/shared   role, komposisi, validator, skema event (dipakai client & server)
packages/engine   state machine, aksi, resolusi malam, voting, AFK, PlayerView
apps/server       Fastify + Socket.IO, room, chat, AI
apps/web          React + Vite + Tailwind
db/               migrasi PostgreSQL
docs/             GDD, arsitektur, milestone
```

## 3. Sesi dan room
- Kode 6 karakter dari alfabet 31 huruf/angka tanpa yang mirip (CSPRNG) ≈ 887 juta kemungkinan, ditambah pembatasan percobaan join per IP.
- Saat masuk, server memberi token acak 256-bit. Server hanya menyimpan hash SHA-256. Token = bukti kepemilikan kursi untuk reconnect.
- Satu kursi satu socket; koneksi baru menggantikan yang lama.
- Lobby: kursi terputus dilepas setelah 60 dtk. Room tanpa manusia terhubung dihapus setelah 10 menit.
- Host terputus/keluar: host dipindah ke manusia lain yang terhubung.

## 4. Event Socket.IO

Semua event client memakai ack `{ok:true, data?} | {ok:false, error, message}`, divalidasi zod, dan identitas diambil dari sesi socket — **tidak pernah dari payload**.

| Client → Server | Payload | Otorisasi |
|---|---|---|
| `room:create` | `{name}` | siapa saja, rate limit IP |
| `room:join` | `{code, name}` | room di lobby dan belum penuh, rate limit IP |
| `room:resume` | `{code, token}` | token cocok dan tidak dikeluarkan |
| `room:leave` | – | anggota |
| `room:ready` | `{ready}` | anggota, lobby |
| `room:settings` | `Partial<RoomSettings>` | host, lobby |
| `room:set_ai` | `{count}` | host, lobby |
| `room:kick` | `{playerId}` | host, lobby |
| `game:start` | – | host, lobby, komposisi valid, semua siap |
| `game:choose` | `{phaseId, slot, option?, targets[]}` | pemilik slot, fase cocok, belum lock |
| `game:ready_vote` | `{phaseId}` | manusia hidup, DISCUSSION |
| `game:mayor_reveal` | – | Mayor hidup, DISCUSSION/VOTE |
| `game:rematch` | – | host, GAME_END |
| `chat:send` | `{channel, text ≤ 300}` | sesuai kanal dan fase, rate limit |
| `player:report` | `{playerId, reason}` | anggota, dicatat di log |

| Server → Client | Isi | Penerima |
|---|---|---|
| `sync` | `{room, game: PlayerView \| null, serverNow}` | per pemain, isi berbeda-beda |
| `chat:message` / `chat:history` | pesan | audiens yang ditetapkan **saat pesan dikirim** |
| `session:ended` | `{reason}` | pemain yang dikeluarkan/digantikan |

Kunci audiens chat saat pengiriman penting: Cursed yang berubah jadi serigala tidak boleh membaca chat kawanan sebelumnya.

## 5. Race condition
- Node memproses event satu per satu; semua mutasi engine sinkron sehingga tidak ada lock parsial.
- `phaseId` bertambah tiap fase: pilihan telat dari fase lama ditolak.
- Pilihan yang tiba setelah waktu lock tetapi sebelum callback timer berjalan tetap ditolak berdasarkan jam, bukan urutan callback.

## 6. Lapisan AI
```ts
interface AiBrain {
  decide(view: PlayerView): Promise<ChoiceInput[]>;   // sudah ada
  speak?(view: PlayerView, chat: ChatMessage[], persona): Promise<string | null>; // milestone 3
}
```
- **Sekarang:** `HeuristicBrain`, memilih aksi sah. Ia tetap dipakai sebagai fallback LLM.
- **Milestone 3:** `LlmBrain` lewat adapter provider (`complete({system, messages, schema})`), key hanya dari env server.
- Pemicu bicara: fase diskusi dibuka, disebut namanya, dituduh, ada klaim role. Cooldown per AI, maksimum bicara per fase, dan anggaran panggilan per match.
- Timeout 8 dtk, 1 retry, lalu heuristik/diam. Keluaran aksi divalidasi engine seperti pilihan manusia.
- **Prompt injection:** chat pemain masuk sebagai data berlabel, bukan instruksi. Karena prompt hanya memuat `PlayerView`, yang bisa bocor paling jauh adalah rahasia kursi AI itu sendiri; role AI tidak diberi sebagai teks yang harus dikutip dan keluaran disaring untuk pola pengakuan yang dipicu perintah.
- Memori match: log publik + log privat + chat terlihat, diringkas per ronde bila panjang.

## 7. Database
Skema lengkap di `db/001_init.sql`. Mulai dipakai di milestone 5; game berjalan tanpa DB. Assignment role disimpan di `match_players` setelah match selesai, hanya dapat dibaca server. IP dan isi chat tidak disimpan, kecuali cuplikan pada laporan.

## 8. Keamanan
| Ancaman | Mitigasi |
|---|---|
| Mengintip role lewat DevTools | `PlayerView` tidak memuat rahasia; dites otomatis untuk seluruh pemain di setiap fase |
| Menebak kode room | Ruang kode besar + limit join per IP |
| Spam event/chat | Token bucket per socket, payload maks 8 KB |
| Arwah membocorkan info | Kanal arwah terpisah; arwah tidak melihat role tersembunyi maupun chat serigala |
| XSS | React meng-escape teks; tanpa `dangerouslySetInnerHTML` |
| Kolusi via aplikasi lain | Tidak bisa dicegah secara teknis; batasan yang diterima |

## 9. Deployment
Satu proses Node menyajikan web dan WebSocket, jadi satu service cukup (Render, Railway, Fly.io, atau VPS). Platform fungsi serverless tidak cocok untuk server ini karena butuh proses dan koneksi yang hidup terus. Paket gratis umumnya menidurkan service saat idle atau berbatas kredit: match di memori hilang ketika itu terjadi. Cek syarat paket terbaru sebelum memilih; untuk bermain serius gunakan instance yang selalu menyala, tepat **satu** instance.
