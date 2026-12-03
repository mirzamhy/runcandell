# duelcandle: PRD v2

Tanggal: 2026-12-02. Status: draf untuk disetujui.
Dokumen ini menjelaskan **apa** yang dibangun dan **kapan dianggap selesai**. Rincian teknis per fase (F0–F9) tetap di [PLAN.md](PLAN.md). Rancangan tampilan di [ui/UI-PLAN.md](ui/UI-PLAN.md), pengujian di [ui/QA-PLAN.md](ui/QA-PLAN.md).

## 1. Ringkasan

duelcandle adalah tempat latihan trading gratis dengan data historis asli: chart, bar replay, paper trading, dan duel antar pemain di potongan chart yang sama. Backtest dan review MT5 adalah alat pribadi pemilik dan tidak ikut dirilis (keputusan 2026-12-02).

Fitur intinya sudah jalan. Masalahnya di tampilan: halaman chart terasa seperti kumpulan fitur yang ditempel satu per satu, bukan satu terminal. Versi 2 merapikan tampilan dan alur kerja tanpa mengubah aturan engine.

## 2. Pengguna

| Pengguna | Butuh | Halaman utama |
|---|---|---|
| Pemula yang belajar emas | Latihan tanpa uang, tahu risikonya sebelum masuk | Replay |
| Pemain duel | Ronde cepat, hasil adil, tahu kelemahannya, bisa pamer kemenangan | Duel, dashboard |

## 3. Yang berubah dari PRD lama

| Topik | PLAN.md lama | Kondisi sekarang / keputusan v2 |
|---|---|---|
| Data | XAUUSD, 1 tahun | 5 pair. XAUUSD sejak 2006-11, EURUSD sejak 2016-11, BTCUSD sejak 2017-01, USDJPY dan US100 sejak ±2021 |
| Mutu data lama | Belum dibahas | XAUUSD 2006–2007 cuma 44–57% menit terisi. Spread sebelum 2010-11 adalah isian, bukan catatan broker. UI wajib memberi tahu (FR-04) |
| Drawing | 4 alat | 75 alat bergaya TradingView |
| MT5 | Sumber data saja | Review riwayat trade MT5/MQ5 ada di kode, tapi cuma untuk menguji EA pemilik. Tidak masuk produksi (FR-25) |
| Login | Magic link | Email + password, Google, tamu. Magic link ditunda |
| Duel run | 1–2 jam | Selalu 1440 menit (1 hari) |
| Backtest | Fitur publik | Tidak masuk produksi (FR-25). Teks rentang data di landing mengikuti manifest (FR-05) |

## 4. Masalah UI yang harus selesai

Angka diambil dari halaman chart tanggal 2026-12-02.

| # | Temuan | Bukti |
|---|---|---|
| P1 | Topbar mencampur navigasi, pair, timeframe, mode, tanggal, zona, setelan, dan akun tanpa pengelompokan | 59 kontrol terlihat di 1440 px, tombol topbar tanpa ikon dan tanpa hierarki |
| P2 | Posisi dan order berbentuk kartu di kolom sempit, sulit dibandingkan | Panel kanan replay, sisa ruang di bawahnya kosong |
| P3 | Tiap mode punya tata letak sendiri | Backtest di bawah dan memakan ±42% tinggi layar, MT5 di kanan, replay di kanan + bar bawah |
| P4 | Harga dan konteks pasar hanya satu baris teks kecil di atas chart | Legend OHLC |
| P5 | Ukuran tidak konsisten | 15 ukuran font tetap (10 sampai 26 px, termasuk 10.5/11.5/12.5/13.5) dan sedikitnya 20 nilai radius di CSS |
| P6 | Target sentuh di HP terlalu kecil dan topbar boros | 58 dari 58 kontrol di bawah 44 px, topbar 146 px dari 844 px |
| P7 | Batas panel nyaris tidak kelihatan | Kontras `--border` ke `--panel` 1,27:1 |
| P8 | Arti warna bentrok | BUY biru, tapi candle naik hijau. Merah dipakai untuk rugi, SELL, dan tombol utama |
| P9 | Favorites bar menutupi panel volume, panduan replay menutupi candle | Screenshot 1440 px dan 390 px |
| P10 | Bahasa campur | MT5 review memakai teks Indonesia dan Inggris sekaligus, padahal UI ditetapkan Inggris |
| P11 | Dashboard tidak menjawab "latihan apa berikutnya?" | Hero besar + 4 ubin navigasi yang mengulang sidebar. Topeng 3D tampil di belakang ubin saat dicek |

Catatan P11: dashboard dicek tanpa login (tampilan dipaksa lewat `data-view`), jadi posisi topeng perlu dicek ulang dengan akun asli.

## 5. Tujuan dan ukuran sukses

| Tujuan | Ukuran | Target |
|---|---|---|
| Chart tetap jadi fokus | Luas chart dibanding viewport, 1440×900 | View ≥ 76%, replay dock terbuka ≥ 45%, dock tertutup ≥ 56% |
| Order lebih cepat dan sadar risiko | Langkah dari panel siap sampai posisi terbuka dengan SL | ≤ 3 aksi, risiko dalam $ dan % tampil sebelum klik |
| Tampilan konsisten | Ukuran font dan radius yang dipakai | 8 ukuran, 4 radius + lingkaran, 0 hex di luar `theme.css` (kecuali palet chart dan shader) |
| Bisa dipakai semua orang | Kontras WCAG AA | Teks ≥ 4,5:1, batas input dan ikon ≥ 3:1 |
| Enak di HP | Target sentuh kontrol utama | ≥ 44×44 px di 390 px, topbar ≤ 96 px |
| Tidak lebih lambat | Step replay M1 dengan 7 indikator | ≤ 10% lebih lambat dari baseline Fase 1 |

## 6. Ruang lingkup

**Masuk v2:** sistem desain, shell aplikasi, workspace chart untuk mode View dan Replay, tiket order, dock bawah, dashboard, lobi, ronde dan hasil duel, kartu share, insights, dialog, HP, aksesibilitas.

**Tidak masuk v2:**
- Order book, funding, open interest, jumlah user online. Data ini tidak kita punya, dan angka palsu dilarang.
- Candle realtime (tetap F9 di PLAN.md). Strip harga disiapkan supaya bisa menampilkannya nanti.
- Perubahan aturan fill, skor R, timer, atau normalisasi duel. Server cuma bertambah untuk jalur R dan catatan (FR-13, FR-21).
- Backtest dan review MT5. Kodenya tetap ada untuk dipakai lokal, tampilannya tidak dirombak.
- Tema terang. Alasannya: terminal dipakai lama, candle dan zona warna dirancang untuk latar gelap, dan setelan latar chart sudah ada.
- Intro topeng (mata, WELCOME): dihapus 2026-12-03 atas permintaan user. Landing masuk lingkup lewat FR-19.

## 7. Kebutuhan fungsional

Status 2026-12-02: FR-12, FR-13, FR-14, FR-19, FR-23, FR-24, dan FR-26 sudah dibuat di app, disusul workspace chart dan ronde duel (FR-01 sampai FR-09, FR-15, FR-17, FR-18, FR-20, FR-21, FR-25). Yang sudah dan belum diuji ada di QA-PLAN 5.7b, 10, 11, dan 12.

Prioritas: **W** wajib rilis, **S** sebaiknya, **N** nanti.

| ID | Kebutuhan | Prio | Kriteria terima |
|---|---|---|---|
| FR-01 | Mode kerja eksklusif: View dan Replay | W | Satu mode aktif, terlihat jelas, pindah mode tidak menghapus gambar atau sesi replay |
| FR-02 | Strip instrumen: pair, harga Bid, perubahan hari, High/Low hari, spread, sesi pasar | W | Semua angka dihitung dari candle yang **sudah terlihat**. Saat replay tidak membocorkan masa depan |
| FR-03 | Label keadaan data | W | `Historical` di View, `Replay` + jam replay, `Duel`. Kata "Live" tidak dipakai sebelum F9 selesai |
| FR-04 | Peringatan mutu data | W | XAUUSD sebelum 2008 memberi label "Sparse data", sebelum 2010-11 "Estimated spread" |
| FR-05 | Teks rentang data diambil dari manifest | S | Landing dan status bar tidak lagi menulis angka tahun secara manual |
| FR-06 | Tiket order: Market/Limit/Stop, lot, SL, TP, ringkasan | W | Menampilkan risiko $, risiko %, R:R, margin. Tombol SELL/BUY menampilkan harga |
| FR-07 | Ukuran posisi lewat % risiko | W | Isi SL dan risiko %, lot dihitung. Pembulatan selalu **ke bawah** ke `lotStep`, supaya risiko tidak melebihi input |
| FR-08 | Dock bawah: Positions, Orders, History, Performance | W | Tabel sejajar, angka rata kanan, tinggi bisa digeser dan ditutup, pilihan diingat |
| FR-09 | Baris posisi bisa dipakai penuh | W | Edit SL/TP, tutup, pindah chart ke entry, buka jurnal. Semua bisa lewat keyboard |
| FR-10 | Dihapus 2026-12-02: rombakan Backtest | – | Lihat FR-25 |
| FR-11 | Dihapus 2026-12-02: rombakan MT5 review | – | Lihat FR-25 |
| FR-12 | Dashboard menjawab "latihan apa berikutnya" | W | Isi: total R, buat duel, lanjutkan sesi, kelemahan dari insights, leaderboard. Di 1440×900 semuanya terlihat tanpa scroll. Di layar ≤ 1000 px lanjutkan sesi paling atas |
| FR-13 | Total R sebagai candle yang mengikuti harga asli | S | Satu candle = 1, 2, 4, 8, atau 24 jam trade, dipilih sesuai lebar layar. Isinya R berjalan (floating), jadi sumbu dan badannya datang dari harga. Candle terakhir tutup di Total R. Butuh kolom `path` (OHLC R per jam) di `duel_decisions`, diisi saat `decide`. Ronde Skip dan order tak terisi tidak punya candle |
| FR-14 | Lobi dan hasil duel memakai komponen yang sama | W | Buat duel ≤ 3 pilihan + 1 tombol. Riwayat berbentuk tabel di desktop |
| FR-15 | Kerahasiaan duel | W | Pair, tanggal, harga asli, dan label mutu data tidak muncul sebelum waktunya di strip, title, URL, atau DOM |
| FR-16 | Keadaan kosong, memuat, dan gagal | W | Tiap tabel dan kartu punya ketiganya, dengan sebab dan aksi berikutnya |
| FR-17 | Panduan replay tidak menutupi candle | S | Panel kecil di dock, bisa dibuka lagi dari tombol `?` |
| FR-18 | Daftar shortcut | S | `?` membuka daftar yang cocok dengan shortcut asli |
| FR-19 | Landing baru: tiga ronde lawan topeng dan contoh duel lewat scroll | S | Pengunjung bisa memilih Sell/Skip/Buy tanpa akun, melawan topeng beraturan tetap, dan melihat skor R. Contoh duel memakai candle asli dan ditulis sebagai contoh. Tidak ada rating, logo, atau angka yang tidak bisa dibuktikan |
| FR-20 | Panel keputusan ronde duel | W | Sell/Buy, lalu Market/Limit/Stop, harga order, SL, target, tombol 1R sampai 3R, Lock in, Skip. Semua garis bisa digeser. Limit/Stop yang tidak tersentuh 24 jam = 0R, sama dengan engine sekarang |
| FR-21 | Catatan "Why?" per ronde | N | Opsional, maks 140 karakter, muncul lagi di review sendiri. Lawan tidak melihatnya. Butuh satu kolom |
| FR-22 | Rating Elo (ditunda) | – | Ditunda 2026-12-02. Aturan di bagian 7a. Tampil di dashboard, history, hasil duel, leaderboard, dan kartu share |
| FR-23 | Kartu share hasil duel | S | PNG 1200×630 dibuat di browser. Isi: menang/kalah, lawan, R kedua pemain, tabel skor per ronde untuk kedua pemain. 8 background + foto sendiri. Nama lawan dan skor ronde bisa dimatikan. Save, Copy image, Share on X |
| FR-24 | Review ronde di halaman hasil, kalender latihan di dashboard | S | Review memakai endpoint yang sudah ada. Kalender dihitung dari tanggal duel |
| FR-25 | Backtest dan MT5 tidak ikut produksi | W | Tombol, panel, dan kodenya tidak ada di hasil build produksi. Di dev tetap bisa dibuka dengan tombol lama. Data backtest yang sudah tersimpan tidak dihapus |
| FR-26 | Satu garis aktif untuk mengubah order di layar sentuh | W | Berlaku di ronde duel dan replay. Cuma garis yang dipilih yang bisa digeser, lewat pegangan 44 px. Tap di chart tidak pernah mengubah harga. Menggeser SL atau target tidak mengubah harga order, menggeser order membawa SL dan target. Ada tombol −/+, harga ketik, dan Undo. Detail di UI-PLAN 5.4a |

### 7a. Aturan rating Elo (ditunda)

Tidak dikerjakan di Fase 1 sampai 4. Semua tampilan rating sudah dilepas dari mockup dan rencana UI.

- Mulai 1200. `delta = K × (S − 1 / (1 + 10^((lawan − kamu) / 400)))`, S = 1 menang, 0,5 seri, 0 kalah. Menang ditentukan total R, selisih R tidak berpengaruh.
- K = 40 untuk 10 duel berperingkat pertama, sesudahnya 20. Selama itu tampil "N duels to settle".
- Yang dihitung hanya duel lawan orang yang dua-duanya selesai. Solo tidak. Tamu tidak, sampai punya email atau Google.
- Paling banyak 3 duel per hari melawan orang yang sama. Sisanya tetap bisa dimainkan tanpa mengubah rating.
- Dihitung server sekali, dalam transaksi yang sama dengan perubahan status ke `done`. Simpan `users.rating`, `users.rated_count`, `duel_players.rating_delta`.
- Yang keluar di tengah duel: ronde tersisa jadi skip. Duel yang tidak selesai dalam 7 hari dianggap kalah bagi yang belum selesai. **Usulan, perlu persetujuan**, karena sekarang duel seperti itu menggantung selamanya.
- Batasnya: lawan datang dari kode undangan, jadi dua teman masih bisa sengaja mengalah. Batas 3 duel per hari cuma memperlambat. Rating baru benar-benar adil setelah ada pencarian lawan acak.

## 8. Kebutuhan non-fungsional

- **Performa:** bundle CSS gzip naik ≤ 20%. JS chart naik ≤ 10 KB gzip. Tidak ada framework UI baru.
- **Aksesibilitas:** WCAG 2.2 AA untuk kontras, fokus, dan keyboard. Untung/rugi selalu punya tanda `+`/`−`, bukan warna saja.
- **Browser:** Chrome, Edge, Brave, Firefox versi terbaru. Safari iOS 17 ke atas. Chrome Android.
- **Kompatibilitas:** key localStorage `rc.v1.*` tetap dibaca. Sesi replay, gambar, dan strategi lama tetap terbuka.
- **Warna chart milik user:** `rc.v1.look` yang sudah disimpan tidak ditimpa. Palet baru hanya jadi bawaan.

## 9. Rilis

| Fase | Isi | Syarat lanjut |
|---|---|---|
| 1. Fondasi | Token, font, komponen dasar, baseline QA | Tidak ada perubahan tata letak, semua tes lama lolos |
| 2. Workspace chart | Shell, strip, mode, tiket, dock. Backtest dan MT5 dikeluarkan dari build produksi | QA P0 chart, replay, dan duel lolos |
| 3. Landing, dashboard, duel | Landing, dashboard, lobi, ronde, hasil, kartu share, insights, dialog akun | QA P0 akun dan duel lolos |
| 4. HP dan perapian | Layout HP, aksesibilitas, hapus CSS lama | Semua P0 dan P1 lolos |

Tiap fase punya commit sendiri dan bisa dirilis sendiri.

## 10. Risiko

| Risiko | Dampak | Penanganan |
|---|---|---|
| Strip membocorkan candle masa depan | Replay dan duel jadi tidak adil | Strip hanya menerima bar dari sumber `visible()`. Ada tes otomatis |
| Tap di chart mengubah harga limit (`chartClick` di `duel.ts`, bug yang dilaporkan user) | Order salah saat waktu mepet | FR-26, kasus OL di QA-PLAN |
| Memindahkan DOM merusak drag garis order | Salah SL/TP | ID dan urutan listener dipertahankan. Kasus QA khusus |
| `mq5review.ts` sedang diubah di tempat lain | Konflik | File itu tidak disentuh. Yang berubah hanya cara `main.ts` memuatnya |
| Rating dimanipulasi teman sendiri | Leaderboard tidak dipercaya | Batas harian per lawan, solo dan tamu tidak dihitung |
| Nama lawan ikut tersebar lewat kartu share | Privasi | Nickname memang sudah publik di leaderboard, dan bisa dimatikan sebelum menyimpan |
| Chart mengecil karena panel bertambah | Tujuan utama gagal | Batas luas chart jadi syarat lulus QA |
| Terlalu mirip produk referensi | Identitas hilang | Ambil prinsip kerapian saja. Topeng, palet merah-ungu, skor R, dan mode duel tetap jadi ciri |

## 11. Keputusan

| Keputusan | Pilihan | Dasar |
|---|---|---|
| Arah visual | Chart netral, dashboard dan duel memakai kartu ungu | Dipilih user 2026-12-02 |
| Cakupan | Semua halaman, 4 fase | Dipilih user 2026-12-02 |
| Ungu + hitam | Dipertahankan meski termasuk pola yang biasa ditolak antislop R-01 | Diminta user lewat referensi, sudah jadi palet arena. Glow: 0 di chart, 1 di dashboard dan hasil duel, 3 di landing |
| Warna BUY | Dari biru ke hijau | Usulan. Sama dengan candle naik, menghapus bentrok P8. Disetujui user 2026-12-02 |
| Font aplikasi | Dari Space Grotesk ke Archivo | Usulan. Lihat alasan di UI-PLAN. Disetujui user 2026-12-02 |
| Backtest dan MT5 | Tidak ikut produksi | Diminta user 2026-12-02. MT5 dibuat untuk menguji EA sendiri |
| Kartu share dengan background pilihan | Masuk v2 | Ide user 2026-12-02. Gambar dibuat sendiri, bebas lisensi |
| Rating Elo | Ditunda, tidak masuk 4 fase ini | Dipilih user 2026-12-02. Aturan di 7a disimpan sebagai bahan bahasan nanti |
| Mekanik garis order di HP | Satu garis aktif (FR-26) | Masalah dari user 2026-12-02, dipasang di mockup setelah disetujui. Menunggu dicoba di HP |
