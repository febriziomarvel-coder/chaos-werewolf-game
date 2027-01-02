# Arsitektur MVP

## 1. Gambaran

```mermaid
flowchart LR
  subgraph Browser
    UI[React + Zustand]
  end
  subgraph Server
    IO[Hub WebSocket<br/>zod, rate limit, otorisasi]
    RM[RoomManager / Room<br/>kursi, token, chat, timer]
    EN[packages/engine<br/>state machine murni]
    VW[buildPlayerView<br/>satu-satunya proyeksi keluar]
    AI[AI<br/>heuristik + obrolan]
  end
  DB[(PostgreSQL)]
  LLM[Provider model]
  UI <--> IO --> RM --> EN
  EN --> VW --> IO
  VW --> AI --> RM
  AI --> LLM
  RM -.milestone 5.-> DB
```

| Keputusan | Alasan |
|---|---|
| Engine murni (tanpa I/O, jam dan RNG disuntikkan) | Timer 60/5 dtk dan keacakan bisa dites deterministik tanpa menunggu |
| `PlayerView` satu-satunya keluaran | Privasi role cukup dijaga dan dites di satu fungsi, untuk manusia dan AI sekaligus |
| Kirim snapshot per pemain, bukan delta | Reconnect = kirim ulang snapshot. Ukurannya kecil pada 16 pemain |
| Timer dikirim sebagai `endsAt` + `serverNow` | Tanpa event per detik; client menghitung offset, tidak percaya jam HP |
| Match aktif di memori satu proses | Paling sederhana untuk MVP. **Batasan: restart server memutus match berjalan** |
| WebSocket standar, bukan Socket.IO | Socket.IO tidak berjalan di Cloudflare Workers. `hub.ts` dipakai bersama oleh Node (`app.ts`) dan Cloudflare (`worker.ts`); balasan, ping, dan sambung ulang ada di `apps/web/src/socket.ts` |
| Satu Durable Object untuk semua room | Sama dengan satu proses Node, dan pemakaian durasinya tetap kecil di paket gratis |

Skala lebih dari satu proses nanti: sticky routing per room code + Redis untuk snapshot state.

## 2. Struktur folder

```
packages/shared   role, komposisi, validator, skema event (dipakai client & server)
packages/engine   state machine, aksi, resolusi malam, voting, AFK, PlayerView
apps/server       hub WebSocket, room, chat, AI; pembungkus Node dan Cloudflare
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

## 4. Event WebSocket (`/ws`)

Client mengirim `{i, e, d}`; server membalas `{i, r}` atau mendorong event `{e, d}`. Teks `ping` dijawab `pong`; diam lebih dari 25 dtk dianggap putus.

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
- Server memproses event satu per satu; semua mutasi engine sinkron sehingga tidak ada lock parsial.
- `phaseId` bertambah tiap fase: pilihan telat dari fase lama ditolak.
- Pilihan yang tiba setelah waktu lock tetapi sebelum callback timer berjalan tetap ditolak berdasarkan jam, bukan urutan callback.

## 6. Lapisan AI
| Berkas (`apps/server/src/ai`) | Tugas |
|---|---|
| `brain.ts` | Memilih aksi dan voting tanpa model bahasa. Tetap jalan saat kuota habis |
| `conversation.ts` | Siapa bicara dan kapan: pemicu, jeda, batas |
| `talker.ts` | Menyusun prompt dari `PlayerView` + chat yang diterima kursi itu, lalu menyaring jawaban |
| `provider.ts` | Memanggil API bergaya OpenAI. Default Groq; ganti lewat `AI_BASE_URL`, `AI_MODELS`, `AI_API_KEY` |

- **Pemicu:** diskusi dibuka, nama AI disebut, ada klaim role, atau ada pertanyaan. Di malam hari, AI serigala membalas bisikan manusia sekawanan.
- **Batas mode hemat / ramai:** pembuka 2 / 4 dan balasan 8 / 15 per fase, 40 / 90 panggilan per match. Semua pesan manusia di chat umum ditanggapi; pesan beruntun digabung, dan pesan yang terpotong pergantian fase dijawab di fase berikutnya. Ditambah `AI_DAILY_CALLS` untuk seluruh server.
- **Kegagalan:** timeout 8 dtk untuk seluruh percobaan, termasuk pindah ke model cadangan. Kena 429 → model diistirahatkan sesuai `retry-after`. Gagal semua → AI diam, match tetap jalan. Jawaban yang datang setelah fase berganti dibuang.
- **Voting selaras ucapan:** jawaban model memuat `curiga`; kursi itu memakainya saat voting, tanpa panggilan tambahan.
- **Memori:** log publik (termasuk rincian suara), log privat kursi, 12/30 chat terakhir, klaim role lama, dan ucapan sendiri.
- **Prompt injection:** chat masuk sebagai data JSON. Prompt hanya memuat rahasia kursi itu sendiri, dan pengakuan serigala di chat publik disaring. Saringan berbasis pola, jadi kalimat yang berputar-putar masih mungkin lolos.
- **Privasi:** nama tampilan dan chat dikirim ke penyedia AI; lobby memberi tahu pemain.
- **Keterbatasan:** hanya AI yang sempat bicara yang voting berdasarkan penalaran model. AI lain memakai heuristik.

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

## 8a. Gambar dan suara
- `art.tsx`: desa, wajah, dan ikon sebagai SVG. Wajah dihitung dari id pemain saja, tidak pernah dari role.
- `score.ts`: musik dan efek disintesis dengan Web Audio, tanpa berkas suara. `audio.ts` menghubungkannya ke fase permainan dan pengaturan volume.
- Suara tidak boleh membocorkan informasi: bunyi yang keluar hanya bergantung pada fase, kematian, dan chat umum. Ketukan malam dan chat kawanan sengaja senyap.
- Browser baru mengizinkan suara setelah sentuhan pertama, dan suara berhenti saat tab disembunyikan.

## 9. Deployment
Target utama **Cloudflare Workers** paket gratis: berkas web sebagai static assets, seluruh room di satu Durable Object (`GameHub`), diatur oleh `wrangler.jsonc`. Alarm 15 detik membersihkan room dan menjaga objek tetap hidup selama masih ada room.

Batasan:
- State ada di memori. Deploy baru atau restart dari Cloudflare memutus match yang berjalan.
- Paket gratis punya batas harian. Bila terlampaui, game berhenti sampai kuota direset, bukan ditagih.
- Alternatif: VPS dengan `npm run build && npm start`, tepat satu instance.
