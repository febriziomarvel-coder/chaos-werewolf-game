# Werewolf: Social Chaos — Game Design Document (MVP)

Status: rancangan v1. Angka balancing adalah baseline playtest, bukan hasil akhir.

## 1. Ringkasan

Social deduction berbasis browser, portrait 9:16 dan mobile-first, 6–16 pemain (manusia + AI), Bahasa Indonesia.
Satu pertandingan: role dibagikan rahasia → malam (aksi) → pagi (korban) → diskusi → voting → ulang sampai ada pemenang.

**Pilar desain**
1. *Adil dan tertutup*: server memegang semua rahasia; client dan AI hanya menerima apa yang boleh mereka tahu.
2. *Tempo cepat*: fase pilihan paling lama 60 detik, selesai 5 detik setelah semua memilih.
3. *Ramai walau kurang orang*: slot kosong diisi AI yang ditandai jelas sebagai AI.

## 2. Audit brief: konflik dan keputusan

| # | Masalah di brief | Risiko | Keputusan |
|---|---|---|---|
| 1 | Witch lazimnya tahu korban serigala dulu, padahal malam berjalan dalam satu timer | Butuh sub-fase tambahan yang membocorkan bahwa Witch masih hidup | Semua aksi malam **serentak**. Witch memilih target ramuan tanpa tahu korban |
| 2 | "Semua fase maksimal 60 detik" vs diskusi | Diskusi 60 detik terlalu singkat untuk 16 orang | 60 detik berlaku untuk fase yang **butuh pilihan**. Diskusi tidak butuh pilihan: default 120 detik, bisa diatur host 30–300 detik, dan berakhir 5 detik setelah semua manusia hidup menekan "Siap voting" |
| 3 | Tidak memilih = AFK, tetapi tidak memakai kemampuan adalah strategi sah | Pemain terhukum karena menyimpan peluru/ramuan | Tombol **Lewati/Abstain** adalah pilihan valid dan tidak kena strike |
| 4 | Disconnect tidak boleh menahan fase, tetapi AFK dihukum | Dihukum karena sinyal; atau sengaja putus supaya kebal | Jatah grace **120 detik kumulatif per match**. Selama jatah ada: tanpa strike. Habis: strike berjalan normal |
| 5 | 6 pemain = 2 Werewolf + 4 Village | Sekali korban malam dan sekali salah gantung langsung kalah | Komposisi dipertahankan, ditambah **malam pertama tenang** (tanpa pembunuhan), default untuk semua ukuran |
| 6 | "Jangan pernah kirim daftar role lengkap ke client" vs layar hasil | Genre ini butuh pembukaan role di akhir | Tidak pernah dikirim **selama match**. Setelah `GAME_END` role dibuka, kecuali kursi yang dikeluarkan tanpa pengganti |
| 7 | Pemain dikeluarkan, role tidak boleh diumumkan | Peran penting hilang dan match timpang | Default: AI mengambil alih kursi beserta info privatnya. Jika dimatikan host: kursi gugur tanpa role dibuka |
| 8 | Pengumuman kick karena AFK malam | Mengungkap bahwa kursi itu punya aksi malam | **Risiko diterima**. Peringatan strike pertama bersifat privat, jadi kebocoran hanya terjadi pada strike kedua |
| 9 | Jumlah pilihan masuk saat malam | "4/5 sudah memilih" membocorkan jumlah role aktif | Progres hanya ditampilkan saat voting siang, tidak pernah saat malam |
| 10 | Mayor bersuara ganda | Hasil hitung suara membocorkan Mayor | Suara Mayor bernilai 2 **hanya setelah** ia membuka jati diri |
| 11 | 30 role, tetapi role tanpa aturan jelas dilarang aktif | Bug interaksi | 20 role aktif di MVP, 10 role ekspansi tidak bisa dipilih |
| 12 | Jumlah serigala 10–16 pemain di brief | Village sangat jarang menang di simulasi | Dikurangi satu, lihat §8 |
| 13 | Cursed ada di daftar Neutral | Tidak punya win condition sendiri | Bermain sebagai Village sampai digigit, tetapi memakai slot "spesial/neutral" di komposisi |

## 3. Alur permainan

```mermaid
stateDiagram-v2
    [*] --> LOBBY
    LOBBY --> ROLE_REVEAL: host mulai, komposisi valid
    ROLE_REVEAL --> NIGHT: 12 dtk
    NIGHT --> MORNING: lock lalu resolusi malam
    MORNING --> HUNTER: Hunter tewas
    MORNING --> DISCUSSION: belum ada pemenang
    MORNING --> GAME_END: ada pemenang
    HUNTER --> DISCUSSION: asalnya malam
    HUNTER --> NIGHT: asalnya voting
    HUNTER --> GAME_END: ada pemenang
    DISCUSSION --> VOTE: waktu habis / semua siap + 5 dtk
    VOTE --> RESOLUTION: lock lalu hitung suara
    RESOLUTION --> HUNTER: Hunter digantung
    RESOLUTION --> NIGHT: belum ada pemenang
    RESOLUTION --> GAME_END: ada pemenang
    GAME_END --> LOBBY: host main lagi
```

| Fase | Durasi | Pilihan | Chat |
|---|---|---|---|
| ROLE_REVEAL | 12 dtk | – | – |
| NIGHT | ≤ 60 dtk | role aktif | kawanan serigala, arwah |
| MORNING | 8 dtk | – | publik, arwah |
| HUNTER | ≤ 60 dtk | Hunter | publik, arwah |
| DISCUSSION | 120 dtk (30–300) | tombol siap (opsional) | publik, arwah |
| VOTE | ≤ 60 dtk | semua yang hidup | publik, arwah |
| RESOLUTION | 8 dtk | – | publik, arwah |
| GAME_END | – | – | publik, semua pemain |

### Aturan timer universal
- `deadline = waktu buka + 60 dtk`. Jam server satu-satunya acuan.
- Semua pemain eligible **yang terhubung** sudah lengkap memilih → `countdown = 5 dtk`.
- Pilihan berubah saat countdown → countdown diulang dari 5 dtk (atau dibatalkan bila pilihan jadi tidak lengkap). Mengirim pilihan yang **sama** tidak mengulang, supaya tidak bisa dipakai mengulur.
- Lock terjadi pada yang lebih dulu: countdown atau deadline. Pilihan setelah lock ditolak.

## 4. Role MVP (20)

Kolom "maks" = jumlah maksimum per match. Semua aksi malam boleh dilewati; tidak memilih sampai lock = tidak beraksi, dan kena aturan AFK (§7).

| Role | Faksi | Maks | Kemampuan | Target & batasan |
|---|---|---|---|---|
| Villager | Village | bebas | Pasif | – |
| Seer | Village | 1 | Memeriksa: "serigala" / "bukan serigala" | 1 pemain hidup lain |
| Apprentice Seer | Village | 1 | Menjadi Seer bila Seer mati | Wajib ada Seer |
| Doctor | Village | 1 | Menahan semua serangan kecuali racun | 1 pemain hidup, boleh diri sendiri, tidak sama dua malam beruntun |
| Bodyguard | Village | 1 | Menggantikan target mati pada satu serangan | 1 pemain hidup lain |
| Witch | Village | 1 | 1 ramuan penyelamat + 1 racun; satu ramuan per malam | Racun menembus perlindungan. Ramuan selalu habis ketika dipakai |
| Hunter | Village | 1 | Saat mati, menembak satu pemain | Fase HUNTER. Tidak berlaku bila dikeluarkan |
| Sheriff | Village | 1 | 1 peluru, mulai malam ke-2 | Jika yang tewas Village, Sheriff ikut tewas |
| Mayor | Village | 1 | Membuka jati diri siang hari → suara bernilai 2 | Sekali, DISCUSSION/VOTE |
| Detective | Village | 1 | Membandingkan dua pemain: sefaksi atau tidak | 2 pemain hidup lain berbeda. Tiap neutral dianggap faksi sendiri |
| Tracker | Village | 1 | Melihat siapa yang dikunjungi target malam itu | 1 pemain hidup lain |
| Werewolf | Werewolf | bebas | Serangan kolektif | Non-serigala hidup |
| Alpha Werewolf | Werewolf | 1 | Tampak "bukan serigala" bagi Seer; pemutus seri | Sama |
| Wolf Shaman | Werewolf | 1 | Ikut menyerang + mengutuk 1 pemain agar tampak serigala malam itu | Non-serigala hidup |
| Wolf Cub | Werewolf | 1 | Ikut menyerang; bila mati, kawanan boleh 2 mangsa malam berikutnya | – |
| Silencer | Werewolf | 1 | Ikut menyerang + membungkam 1 pemain (tak bisa chat siang, tetap bisa voting) | Non-serigala, tidak sama dua malam beruntun |
| Jester | Neutral | 1 | Menang bila digantung. Match berlanjut | – |
| Serial Killer | Neutral | 1 | Membunuh tiap malam, kebal gigitan serigala | 1 pemain hidup lain |
| Survivor | Neutral | 1 | 2 rompi pelindung diri | Diri sendiri |
| Cursed | Village → Werewolf | 1 | Digigit serigala → menjadi Werewolf, bukan mati | Pemiliknya **melihat dirinya sebagai Villager** sampai berubah |

**Ekspansi (nonaktif):** Little Girl, Priest, Trapper, Guardian Angel, Mimic, Cupid, Thief, Doppelganger, Cult Leader, Mad Scientist. Ditunda karena mengubah faksi/win condition (Cupid, Cult Leader, Doppelganger, Thief), membuka chat rahasia (Little Girl), atau tumpang tindih dengan role MVP.

### Win condition
Diperiksa setelah pagi, tembakan Hunter, dan hasil voting, berurutan:
1. Tidak ada yang hidup → **seri**.
2. Serial Killer hidup dan pemain hidup ≤ 2 → **Serial Killer menang**.
3. Serial Killer mati dan tidak ada serigala → **Village menang**.
4. Serial Killer mati dan jumlah serigala ≥ non-serigala → **Werewolf menang**.
5. Empat ronde beruntun tanpa kematian → **seri** (anti-macet).

Anggota faksi yang sudah mati ikut menang. Survivor ikut menang bila hidup di akhir; Jester bila sempat digantung. Pemain yang dikeluarkan tidak menang.

## 5. Resolusi malam

Semua aksi dibaca dari snapshot awal malam, lalu:

| Urutan | Langkah | Detail |
|---|---|---|
| 1 | Keputusan kawanan | Suara terbanyak. Seri → pilihan Alpha bila termasuk yang seri, selain itu acak (CSPRNG). Anggota yang tidak memilih diabaikan; tidak ada suara → tidak ada serangan. Satu serigala pendukung target menjadi pelaku (terlihat Tracker) |
| 2 | Efek status | Kutukan Shaman |
| 3 | Perlindungan | Doctor, ramuan penyelamat, rompi, Bodyguard |
| 4 | Serangan | Gigitan → Serial Killer → peluru Sheriff → racun |
| 5 | Investigasi | Seer, Detective, Tracker memakai identitas awal malam. Hasil hanya untuk penyelidik yang selamat |
| 6 | Bungkam | Berlaku bila target selamat |
| 7 | Akibat kematian | Apprentice naik, amarah Wolf Cub, antrean Hunter |

Per serangan: racun selalu mengenai → selain itu kebal (Serial Killer vs gigitan) → dilindungi → diganti Bodyguard (sekali per malam; Bodyguard sendiri bisa diselamatkan Doctor) → Cursed berubah bila digigit → mati.
Penyebab kematian tidak diumumkan; detailnya hanya ada di log server.

## 6. Voting siang
- Pilih satu pemain hidup lain, atau abstain. Isi suara **tertutup sampai lock**, lalu dibuka semua.
- Digantung bila suaranya tertinggi, **tunggal**, dan **lebih besar dari abstain**. Tidak memilih = abstain.
- Seri → tidak ada eliminasi, tanpa voting ulang.

## 7. AFK dan disconnect
- Strike hanya jika pemain eligible tidak mengirim pilihan apa pun sampai lock. Strike 1: peringatan privat. Strike 2: dikeluarkan dan tidak bisa masuk lagi ke match itu.
- Role yang punya dua aksi cukup mengisi salah satu agar tidak dihitung AFK.
- Terputus saat lock, atau baru kembali < 15 detik sebelum lock: dimaafkan selama grace 120 dtk belum habis.
- Gangguan server (timer server terlambat > 3 dtk, atau semua manusia terputus bersamaan): tanpa strike.
- Strike kembali nol pada match baru.

## 8. Komposisi 6–16 pemain

| Pemain | Serigala | Village | Spesial | Alasan / catatan playtest | Menang Village (bisu / terbuka) |
|---|---|---|---|---|---|
| 6 | 2: Werewolf ×2 | 4: Seer, Doctor, Hunter, Villager | – | Baseline brief. Satu salah gantung hampir fatal; kandidat pertama untuk diuji dengan 1 serigala | 15% / 35% |
| 7 | 2: Werewolf ×2 | 5: Seer, Doctor, Hunter, Villager ×2 | – | Satu Villager ekstra memberi ruang salah satu kali | 14% / 38% |
| 8 | 2: Werewolf ×2 | 6: Seer, Doctor, Hunter, Mayor, Villager ×2 | – | Mayor memberi Village alat koordinasi | 18% / 42% |
| 9 | 2: Werewolf ×2 | 6: Seer, Doctor, Hunter, Mayor, Villager ×2 | Jester | Jester membuat voting gegabah berisiko | 18% / 45% |
| 10 | 2: Werewolf, Wolf Cub | 7: Seer, Doctor, Witch, Hunter, Villager ×3 | Jester | Mulai −1 serigala. Cub memberi serigala peluang balas | 21% / 43% |
| 11 | 2: Werewolf ×2 | 8: Seer, Doctor, Witch, Hunter, Detective, Villager ×3 | Survivor | Detective menambah informasi, Survivor netral pasif | 26% / 47% |
| 12 | 2: Werewolf, Alpha Werewolf | 9: Seer, Doctor, Witch, Hunter, Bodyguard, Tracker, Villager ×3 | Jester | Alpha menyangkal Seer, jadi Tracker dan Bodyguard mengimbangi | 30% / 37% |
| 13 | 2: Werewolf, Silencer | 10: Seer, Apprentice Seer, Doctor, Witch, Hunter, Sheriff, Tracker, Villager ×3 | Cursed | Silencer menekan diskusi; Cursed bisa menambah serigala di tengah match | 27% / 44% |
| 14 | 3: Werewolf ×2, Wolf Cub | 10: Seer, Apprentice Seer, Doctor, Witch, Hunter, Bodyguard, Detective, Sheriff, Villager ×2 | Jester | 3 serigala; Apprentice menjaga aliran informasi | 13% / 35% |
| 15 | 3: Werewolf ×2, Wolf Shaman | 11: Seer, Apprentice Seer, Doctor, Witch, Hunter, Mayor, Bodyguard, Tracker, Villager ×3 | Survivor | Shaman mengacaukan Seer; Mayor dan Tracker mengimbangi | 12% / 40% |
| 16 | 3: Werewolf, Alpha Werewolf, Silencer | 12: Seer, Apprentice Seer, Doctor, Witch, Hunter, Mayor, Sheriff, Detective, Bodyguard, Villager ×3 | Jester | Alpha + Silencer, tiga role info. Paling berat bagi Village, prioritas playtest | 16% / 29% |

**Penyimpangan dari contoh di brief:** 10–16 pemain memakai satu serigala lebih sedikit. Dengan jumlah asli (3–4 serigala), Village hanya menang 2–10% bila bot tidak berbagi informasi dan 17–29% bila hasil Seer dibuka. Host tetap bisa menambah serigala lewat editor role.

**Cara membaca simulasi** (600 match per angka, `npm run simulate`, galat sekitar ±4 poin): *bisu* = bot tidak berbagi info, *terbuka* = semua hasil "serigala" dari Seer dipakai saat voting. Bot tidak berdiskusi, berbohong, atau membaca gelagat, jadi ini hanya alat pembanding antar-komposisi, **bukan prediksi** hasil pemain manusia.

Malam pertama tenang (tanpa pembunuhan, investigasi tetap jalan) aktif secara default dan bisa dimatikan host.

**Validator menolak** bila: jumlah role ≠ pemain; serigala < 1 atau > 35%; spesial melebihi 1 (≤ 11 pemain) atau 2 (≥ 12); role unik digandakan; Apprentice tanpa Seer; role ekspansi.

## 9. AI player
- Persona: humoris, kritis, pendiam-observatif, percaya diri, logis, diplomatis, kompetitif. Selalu berlabel **AI**.
- Masukan AI adalah `PlayerView`, objek yang **sama persis** dengan yang diterima browser manusia di kursi itu. Tidak ada jalur lain ke state rahasia.
- Tingkat kemampuan hanya mengubah kualitas penalaran (panjang memori, frekuensi bicara, peluang keliru), bukan akses informasi.
- Rincian teknis ada di dokumen arsitektur §6.

## 10. UX
Landing → buat/gabung → lobby → role reveal → game → hasil → main lagi. Layar game dari atas ke bawah: fase + timer, desa, grid pemain, log/chat, panel aksi di zona ibu jari. Desktop: kolom portrait di tengah.

Palet: charcoal `#14161c`, midnight `#1b2336`, antique gold `#b79a5b`, crimson `#8e2b32`, forest `#3f6b4f`, tulang `#e6dfcf`. Status tidak hanya dibedakan lewat warna. `prefers-reduced-motion` dihormati.
