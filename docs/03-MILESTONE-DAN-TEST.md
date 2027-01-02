# Milestone, test plan, dan cara menjalankan

## Milestone

| # | Isi | Acceptance criteria | Status |
|---|---|---|---|
| 1 | Room, lobby, link, token, reconnect | Dua client masuk room sama lewat kode/link; reload kembali ke kursi sama; hanya host mengatur | **Selesai**, dites otomatis |
| 2 | Engine, 20 role, timer, voting, AFK, UI portrait, AI heuristik | Satu match penuh berjalan sampai ada pemenang; role tidak bocor; 60/5 dtk; 2 strike keluar | **Selesai**, dites otomatis |
| 3 | AI berbicara lewat LLM: persona, memori, adapter, batas biaya | AI menjawab saat disebut; timeout jatuh ke heuristik; prompt hanya memuat `PlayerView` | **Selesai**, dites otomatis dan dengan satu match utuh memakai Groq |
| 4 | Visual: ilustrasi, avatar, suara, pengaturan | Lolos uji HP kelas menengah dan jaringan lambat; bisa dimatikan | Jadi; diuji di browser ukuran HP, belum di HP sungguhan dan jaringan lambat |
| 5 | PostgreSQL: akun, riwayat match, laporan; deploy | Riwayat tersimpan; RLS teruji; instance publik berjalan | Skema siap, belum tersambung |
| 6 | Role ekspansi dan 20 pemain | Setiap role punya tes interaksi | Belum |

## Test plan

| Area | Otomatis | Manual yang masih perlu |
|---|---|---|
| Fairness | Chi-square 60.000 shuffle; komposisi tepat; nama/status AI tidak berpengaruh | – |
| Timer 60/5 | Lock tepat 60 dtk; countdown 5 dtk; ulang saat berubah; batas 60 dtk tetap menang | Dua HP dengan jam berbeda menampilkan sisa waktu sama |
| AFK | Strike 1 privat, strike 2 keluar, token mati, lewati ≠ AFK, gangguan server | Kunci layar HP saat fase malam |
| Reconnect | Token benar/salah, role dan pilihan pulih, grace habis | Pindah Wi-Fi ke seluler di tengah voting |
| Privasi | Semua role × semua fase × semua pemain; data mentah socket; chat serigala | Periksa frame WebSocket di DevTools |
| Race | Pilihan di detik lock, fase basi | 16 perangkat memilih di detik terakhir |
| Voting | Mayoritas, seri, abstain, Mayor | – |
| AI | Aksi selalu sah; batas panggilan, 429, timeout, key salah; prompt tanpa role terlarang; pengakuan disaring | `npm run ai:coba`, lalu satu match penuh |

Mode cepat untuk uji manual di satu komputer: buka `/?profil=a` dan `/?profil=b`; tiap profil punya sesi sendiri.

## Menjalankan lokal

Butuh Node.js 22 ke atas.

```bash
npm install
npm run dev          # web http://localhost:5173, server :3001
npm test             # semua tes
npm run typecheck
npm run simulate     # simulasi balancing; argumen: jumlah match, lalu "minus1" untuk varian satu serigala lebih sedikit
```
Main dari HP di Wi-Fi yang sama: buka `http://<IP komputer>:5173`.

## Mengaktifkan obrolan AI

1. Buat API key gratis di console.groq.com.
2. Salin `.env.example` menjadi `.env`, isi `AI_API_KEY`. Jangan commit `.env` atau mengirim key lewat chat.
3. `npm run ai:coba` untuk melihat contoh jawaban, lalu `npm run dev`.

Di hosting, isi `AI_API_KEY` lewat pengaturan environment/secrets platform.

## Deploy ke Cloudflare

1. Di dash.cloudflare.com buka **Workers & Pages** → **Create** → **Import a repository**, pilih repo ini, lalu **Deploy**. Semua kolom biarkan bawaan.
2. Obrolan AI: **Settings** → **Variables and Secrets** → tambah `AI_API_KEY` bertipe **Secret**, lalu **Deploy**.

Setiap push ke `main` memasang ulang otomatis, dan itu memutus match yang sedang berjalan.

Mencoba versi Cloudflare di komputer: `npx wrangler dev`.

## Deploy ke VPS
Build: `npm ci --include=dev && npm run build`. Start: `npm start`. Di belakang proxy, set `CLIENT_IP_HEADER`. Health check: `/health`.
