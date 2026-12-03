# Rencana QA: duelcandle v2

Dasar: [PRD.md](../PRD.md) dan [UI-PLAN.md](UI-PLAN.md). Status: **belum ada kasus aplikasi yang dijalankan**, karena UI baru belum dibuat. Yang sudah diuji cuma mockup, hasilnya di bagian 9.

## 1. Aturan main

- **P0**: rilis fase batal kalau gagal. **P1**: wajib beres sebelum Fase 4 selesai. **P2**: boleh ditunda dengan catatan.
- Kolom **Cara**: `U` tes unit, `E` Playwright, `M` manual.
- Setiap kasus dicatat `PASS`, `FAIL`, atau `SKIP + alasan`, dengan tanggal, commit, dan bukti (screenshot atau output).
- Engine, skor R, dan aturan server tidak boleh berubah. Tambahan server hanya `path` dan catatan. Tes lama yang gagal = regresi, bukan tes yang harus diubah.

## 2. Lingkungan

| Hal | Isi |
|---|---|
| Server tes | Port terpisah (web 5210, API 5211) dan DB sementara. Jangan memakai `data/server/runcandell.db`, jangan mematikan server 5200/5201 yang sedang dipakai |
| Yang perlu disiapkan di Fase 1 | Port dan lokasi DB bisa diatur lewat env. Cek dulu mana yang sudah didukung |
| Akun | Dibuat otomatis oleh tes di DB sementara: `qa_a`, `qa_b` |
| Data | `data/build` yang ada, hanya dibaca |
| MT5 | Tidak dibutuhkan. Jangan menjalankan script MT5 selama QA |

| Layar | Ukuran | Cakupan |
|---|---|---|
| Desktop | 1440×900 | Semua kasus |
| Desktop besar | 1920×1080 | P0 |
| Laptop kecil | 1280×720 | P0 |
| Tablet | 1024×768, 768×1024 | Tata letak |
| HP | 390×844, 360×740, 844×390 (mendatar) | P0 + bagian HP |

Browser: Chromium dan Firefox otomatis. WebKit otomatis, lalu Safari iOS asli secara manual kalau ada perangkatnya.

## 3. Baseline sebelum diubah (Fase 1, langkah 1)

Diukur 2026-12-02 di Chromium:

| Ukuran | 1440×900 | 390×844 |
|---|---|---|
| Luas chart, mode View | 1396×834 (90%) | 350×673 (72%) |
| Tinggi topbar | 41 px | 146 px |
| Kontrol terlihat | 59 | 58 |
| Di bawah 24 px / 32 px tinggi | 7 / 42 | |
| Di bawah 44 px | | 58 |
| Overflow horizontal | Tidak | Tidak |

Bundle gzip (KB): chart.js 124,88, instruments 59,20, arena3d 132,68, duel.js 11,13, chart.css 11,08, duel.css 4,11, main.css 4,11, shell.css 1,73. Tes web dan 18 tes server lolos, build OK.

Screenshot halaman awal (belum login, lebar 1440 dan 500) ada di `docs/ui/baseline/`.

Masih harus diambil: waktu muat chart, waktu step replay M1 dengan 7 indikator, screenshot replay, ronde duel, dan dialog.

## 4. Tes otomatis

```powershell
npm --prefix server test
```
```powershell
npm --prefix web test
```
```powershell
npm --prefix web run build
```

Tambahan yang dibuat selama pengerjaan:

| File | Isi |
|---|---|
| `web/src/engine/strip.test.mts` | Kasus ST |
| `web/src/engine/sizing.test.mts` | Kasus SZ |
| `web/src/orderlines.test.mts` | Aturan batas dan undo, kasus OL |
| `web/e2e/*.spec.ts` | Kasus `E`, termasuk axe di tiap halaman dan mode |
| `web/e2e/visual.spec.ts` | Screenshot halaman dengan data tetap: waktu, pair, dan animasi dikunci. Toleransi 0,5% piksel |
| `web/e2e/budget.spec.ts` | Luas chart, target sentuh, overflow, bundle |

## 5. Kasus uji

### 5.1 Strip instrumen (FR-02 sampai FR-04)

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| ST-01 | P0 | U | Beri bar sampai kursor, lalu tambah bar masa depan ekstrem di sumber | High/Low/harga tidak berubah |
| ST-02 | P0 | E | Replay M15, hentikan di tengah hari, bandingkan High hari dengan M1 sampai kursor | Sama persis |
| ST-03 | P0 | U | Emas melewati 17:00 New York, musim dingin dan musim panas | Hari baru mulai 22:00 UTC / 21:00 UTC |
| ST-04 | P1 | U | BTCUSD melewati 00:00 UTC | Hari baru mulai 00:00 UTC |
| ST-05 | P1 | U | Bar pertama data, tidak ada close kemarin | Day change `–`, tanpa NaN |
| ST-06 | P1 | E | Pair USDJPY, EURUSD, US100, BTCUSD | Desimal sesuai `instruments.ts` |
| ST-07 | P1 | E | XAUUSD 2007-03 dan 2009-05 | 2007: Sparse data + Estimated spread. 2009: Estimated spread saja |
| ST-08 | P0 | E | Cari kata "Live" di semua mode | Tidak ada |

### 5.2 Ukuran posisi dan tiket (FR-06, FR-07)

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| SZ-01 | P0 | U | XAUUSD, equity 10.000, risiko 1%, jarak SL 10,00 | 0,10 lot, risiko $100,00 |
| SZ-02 | P0 | U | Sama, jarak SL 10,14 | 0,09 lot (dibulatkan ke bawah), risiko $91,26 |
| SZ-03 | P0 | U | USDJPY, risiko 1%, jarak SL 0,50, harga 150 | 0,30 lot (0,50 × 100.000 / 150 = $333,33 per lot) |
| SZ-04 | P0 | U | Hasil di bawah `lotStep` | `null` + alasan, bukan 0,01 paksa |
| SZ-05 | P1 | U | US100, `lotStep` 0,1 | Kelipatan 0,1 |
| SZ-06 | P0 | U | SL sama dengan entry, risiko 0, negatif, kosong, `abc` | Ditolak tanpa `Infinity` atau `NaN` |
| SZ-07 | P0 | E | SL di bawah harga, lalu di atas harga | Hanya BUY aktif, lalu hanya SELL aktif, dengan alasan |
| SZ-08 | P0 | E | Buka posisi di mode Risk %, biarkan kena SL tanpa gap | Rugi ≤ risiko yang ditampilkan + pembulatan 1 sen |
| SZ-09 | P1 | E | Mode Lot tanpa SL | Order boleh, tulisan `risk is not limited` muncul |
| SZ-10 | P0 | E | Lot melebihi free margin | Ditolak, pesan jelas, tidak ada posisi |
| SZ-11 | P1 | E | Klik dua kali cepat di BUY | Perilaku sama dengan versi lama, dicatat di baseline |
| SZ-12 | P1 | M | Ketik `0,10` dengan keyboard HP Indonesia | Dibaca 0,10 atau ditolak dengan pesan. Tidak menjadi 10 |
| SZ-13 | P1 | E | Geser slider, lalu ketik nilai di luar rentang slider | Input, lot, dan balok risk/reward selalu cocok. Nilai ketikan tidak dipaksa masuk rentang slider |

### 5.3 Workspace dan dock (FR-01, FR-08, FR-09)

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| WS-01 | P0 | E | Pindah View → Replay → View | Satu mode aktif, tidak ada panel ganda |
| WS-02 | P0 | E | Pindah mode saat replay punya posisi | Konfirmasi muncul. Stay tidak mengubah apa pun. Leave lalu kembali: posisi masih ada |
| WS-03 | P0 | E | Ukur luas chart 1440×900 | View ≥ 76%, replay dock buka ≥ 45%, tutup ≥ 56% |
| WS-04 | P1 | E | Geser tinggi dock, muat ulang | Tinggi sama, batas 120–420 px |
| WS-05 | P1 | E | `J` dan `K`, juga saat fokus di input atau mengetik teks gambar | Buka/tutup panel. Di input hurufnya tetap terketik |
| WS-06 | P0 | E | Ubah SL di sel: Enter, Esc, nilai di sisi salah | Simpan, batal, ditolak + pesan. Garis di chart ikut |
| WS-07 | P0 | E | Geser garis SL di chart | Sel dock dan tiket ikut berubah |
| WS-08 | P1 | E | 50 posisi + 200 riwayat, play 60× | Tidak ada tabel dibangun ulang tiap langkah, scroll tidak lompat |
| WS-09 | P1 | E | Go to entry dari dock | Chart pindah, entry terlihat |
| WS-10 | P1 | E | Semua tab saat kosong | Teks sebab + aksi berikutnya |
| WS-11 | P1 | E | localStorage penuh atau diblokir | Halaman tetap jalan dengan ukuran bawaan |
| WS-12 | P0 | E | Buka dengan localStorage versi lama (salinan `rc.v1.*`) | Gambar, look, sesi replay, strategi terbuka utuh |
| WS-13 | P1 | E | Entry, SL, dan TP berjarak kurang dari 22 px di layar | Label dan harga tidak menumpuk, garisnya tetap di harga asli |

### 5.4 Regresi chart, gambar, dan replay

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| RG-01 | P0 | E | Ganti 7 timeframe dan 5 pair | Candle tampil, console bersih |
| RG-02 | P0 | M | Coba satu alat dari tiap grup: gambar, geser, undo, redo, hapus, muat ulang | Posisi (waktu, harga) tetap |
| RG-03 | P1 | M | Pattern dan fib multi-titik | Semua titik tepat di kursor setelah tinggi chart berubah |
| RG-04 | P0 | E | Buka dock saat ada gambar dan garis order | Garis tetap di harga yang sama |
| RG-05 | P0 | E | Replay: pilih titik, start, step, play, 60×, restart, exit | Candle masa depan tidak pernah terlihat, termasuk di TF besar |
| RG-06 | P0 | E | Hide dates | Tidak ada tanggal di sumbu, strip, clock, legend, title, dock |
| RG-07 | P0 | M | HP: geser chart di atas garis limit | Order tidak ikut bergerak (bug lama) |
| RG-08 | P1 | E | 7 indikator, ubah parameter, sembunyikan, hapus | Panel dan chip di posisi benar |
| RG-09 | P1 | E | Klik kanan, setelan chart, log/persen, Cancel | Look kembali seperti semula |
| RG-10 | P0 | E | User dengan `rc.v1.look` kustom | Warna user tidak tertimpa |
| RG-11 | P1 | M | Favorites bar dan panduan replay | Tidak menutupi volume atau candle terakhir |

### 5.5 Backtest dan MT5 keluar dari produksi (FR-25)

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| BT-01 | P0 | E | `npm run build`, cari `BacktestUI` dan `Mq5ReviewUI` di `dist` | Tidak ada, begitu juga tombolnya |
| BT-02 | P1 | M | Buka dev | Backtest dan MT5 tetap jalan seperti sebelumnya, tes engine backtest lolos |
| BT-03 | P1 | E | Akun yang punya backtest tersimpan membuka produksi | Tidak ada error, data masih ada di DB |

### 5.6 Duel (FR-14, FR-15)

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| DU-01 | P0 | E | Saat analisa, cari pair, tanggal, dan harga asli di DOM, title, URL, aria-label, dan localStorage | Tidak ditemukan |
| DU-02 | P0 | E | Ronde dari data XAUUSD 2007 | Label mutu data tidak muncul |
| DU-03 | P0 | E | Cek respons jaringan sebelum decide | Tidak ada candle setelah cut |
| DU-04 | P0 | E | `qa_a` selesai, `qa_b` belum | Hasil `qa_a` belum terlihat oleh `qa_b` |
| DU-05 | P0 | E | Biarkan waktu habis, muat ulang di tengah ronde | Skip timeout, timer tidak mulai dari awal |
| DU-06 | P1 | E | Solo dan async, 1/3/5/7/10 ronde, semua mode waktu | Duel selesai, total R sama dengan API |
| DU-07 | P1 | E | History → hasil → review trade | Harga asli, entry/SL/TP/exit benar |
| DU-08 | P1 | M | Pembaca layar di 30 dan 10 detik | Diumumkan sekali, tidak tiap detik |
| DU-09 | P1 | E | Kode duel salah, sudah penuh, buatan sendiri | Pesan berbeda sesuai sebab |
| DU-10 | P1 | E | Link undangan saat belum login | Kembali ke duel itu setelah login |
| DU-11 | P0 | E | Buy/Sell × Market/Limit/Stop, 6 kombinasi, banding dengan `runDecision` | R sama persis |
| DU-12 | P0 | E | Limit dan Stop yang tidak tersentuh 24 jam | 0R, `Never filled`, tidak masuk hitungan win rate |
| DU-13 | P0 | E | Geser atau ketik harga order ke sisi yang salah | Garis berhenti di sisi benar, server tetap menolak kalau dipaksa lewat API |
| DU-14 | P1 | E | Ganti Sell/Buy dan jenis order bolak-balik | Jarak SL dan rasio R tetap, garis mencerminkan arah |
| DU-15 | P0 | E | 1280×720 dengan Limit | Lock in dan Skip terlihat tanpa scroll |
| DU-16 | P1 | E | Catatan `<img onerror>`, 140 karakter, emoji | Tampil sebagai teks, lawan tidak menerimanya di respons API |
| DU-17 | P0 | E | Pindah ronde dengan fokus di tombol Next round | Console bersih (bug yang ditemukan di mockup) |

### 5.6a Rating Elo (FR-22, ditunda: EL-01 sampai EL-07 tidak dijalankan dulu)

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| EL-01 | P0 | U | 1200 lawan 1200, K 40: menang, seri, kalah | +20, 0, −20 |
| EL-02 | P0 | U | 1270 lawan 1388, K 40, menang | +27 |
| EL-03 | P0 | U | Duel berperingkat ke-10 dan ke-11 | K 40, lalu K 20 |
| EL-04 | P0 | U | Dua permintaan terakhir datang bersamaan | Rating berubah sekali saja |
| EL-05 | P0 | U | Solo, tamu, duel ke-4 hari itu lawan orang yang sama | Rating tidak berubah, hasil tetap tercatat |
| EL-06 | P0 | E | `qa_a` selesai, `qa_b` belum | Rating keduanya belum berubah dan tidak bocor di leaderboard |
| EL-07 | P1 | E | Jumlahkan `rating_delta` + 1200 | Sama dengan rating di dashboard, leaderboard, dan kartu share |

### 5.6b Kartu share (FR-23)

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| SH-01 | P0 | E | Simpan kartu untuk menang, kalah, seri | PNG 1200×630, angka sama dengan halaman hasil |
| SH-02 | P0 | E | Matikan nama lawan | Nama tidak ada di gambar dan tidak ada di teks X |
| SH-03 | P0 | E | Pilih foto sendiri, lihat request jaringan | Tidak ada unggahan |
| SH-04 | P1 | E | Foto potret, foto 40 MP, SVG, file teks | Terpotong rapi, tidak macet, yang bukan gambar ditolak dengan pesan |
| SH-05 | P1 | M | Teks di 8 background dan di foto putih polos | Terbaca, kontras ≥ 4,5:1 |
| SH-06 | P1 | E | Nickname terpanjang, R dua digit, duel 10 ronde | Nama dipendekkan, angka tabel mengecil, tidak ada teks yang bertabrakan atau keluar kartu |
| SH-07 | P1 | M | Share on X di desktop, menu share di Android dan iOS | Gambar tersalin atau terlampir. Kalau clipboard diblokir, pesannya jelas |
| SH-08 | P1 | E | Font belum termuat saat dialog dibuka | Kartu menunggu font, tidak memakai font cadangan |

### 5.7 Dashboard dan akun (FR-12, FR-13, FR-16)

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| DB-01 | P0 | E | Akun baru | Kartu kosong yang menjelaskan langkah pertama, tanpa angka palsu |
| DB-02 | P0 | E | 3 duel selesai | Candle R berakhir di Total R yang sama dengan `/api/stats` |
| DB-03 | P1 | E | Satu API dibuat gagal 500, satu dibuat lambat 10 dtk | Kartu itu gagal + Retry, kartu lain jalan |
| DB-04 | P1 | E | Resume replay dari pair lain | Pair pindah, sesi terbuka |
| DB-05 | P0 | E | Daftar, login, salah password, logout, tamu, kode pemulihan | Semua jalan, pesan salah tidak membocorkan akun mana yang ada |
| DB-06 | P1 | M | Google login | Tombol tampil benar di kartu baru |
| DB-07 | P0 | E | Nickname `<b>x</b>` dan nickname terpanjang | Tampil sebagai teks, tidak merusak tata letak |
| DB-08 | P1 | E | Sesi habis saat di chart | Kerja lokal tidak hilang, diminta login |
| DB-09 | P0 | U | Gabung `path` per jam jadi candle 1, 2, 4, 8, 24 jam | Close akhir = Total R, high/low = R berjalan tertinggi/terendah, tidak ada candle yang menyeberang ronde |
| DB-10 | P1 | E | Buka candle R dengan 1 duel, 12 duel, dan 200 duel | Terbaca semua. Di atas 30 duel hanya 30 terakhir yang tampil, dengan keterangan |
| DB-11 | P1 | E | Pilih satu ronde di candle R, lalu kecilkan jendela ke 390 px | Tooltip hilang atau tetap di dalam kartu, halaman tidak melebar |
| DB-12 | P1 | E | Kalender latihan dengan zona waktu user berbeda | Duel jatuh di hari lokal user |

### 5.7a Landing (FR-19)

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| LP-01 | P0 | U | Sell, Skip, Buy di tiap potongan candle, banding dengan hitungan manual. Topeng mengikuti arah 20 candle terakhir. Tiga ronde dari tiga pair berbeda | R sama, SL menang kalau SL dan target kena satu bar (`engine/trial.test.mts`) |
| LP-02 | P0 | E | Sebelum memilih: baca teks, title, DOM, dan request jaringan | Nama pair dan tanggal potongan tidak tampil di layar |
| LP-03 | P0 | E | Create account, Sign in, tamu, kode pemulihan, Google | Semua alur lama jalan, fokus pindah ke isian pertama |
| LP-04 | P1 | E | Link lama `/#join`, `/#daftar`, `/?intro`, `rc.next` | Tujuannya tetap benar. `/?intro` langsung ke landing |
| LP-05 | P1 | E | 360, 390, 1024, 1440 px | Tidak melebar. Di HP chart dan Sell/Buy muat di layar pertama |
| LP-06 | P1 | E | Gambar gagal dimuat, reduced motion | Teks dan tombol tetap terbaca, hasil ronde langsung tampil |
| LP-08 | P1 | E | Scroll bagian Same slice, opposite orders | Hidden, lalu garis order, Hour n of 24 dengan R berjalan, lalu −1.00R dan +2.00R dan tanggal terbuka. Chart tetap menempel |
| LP-07 | P1 | E | Ukur gambar dan LCP di 4G | Render ≤ 200 KB, LCP ≤ 2,5 dtk |

### 5.7b Garis order (FR-26)

Jalankan di ronde duel dan replay. E = skrip dengan input sentuh asli (CDP atau Playwright), bukan event buatan.

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| OL-01 | P0 | E | Pilih Limit, tap 6 tempat di chart | Order, SL, target tidak berubah (bug yang dilaporkan user) |
| OL-02 | P0 | E | Geser pegangan SL, lalu pegangan target | Cuma garis itu yang berubah |
| OL-03 | P0 | E | Geser pegangan order | SL dan target ikut dengan jarak sama |
| OL-04 | P0 | E | Geser di atas garis yang tidak aktif | Chart ter-pan, harga tetap |
| OL-05 | P0 | E | Sentuh pegangan 9 px dari tengah lalu geser 30 px | Garis tidak melompat, jaraknya sama dengan geseran setelah 4 px pertama |
| OL-06 | P1 | E | Tap +, tahan − selama 1,3 detik, lepas di luar tombol | +0,10. Tahan berulang lalu berhenti saat jari dilepas |
| OL-07 | P0 | E | Undo setelah geser, tahan tombol, ketik harga | Kembali satu gerakan, ketiga harga benar |
| OL-08 | P1 | E | Ketik `1030,5`, kosong, huruf, harga di sisi salah | Koma diterima, yang tidak valid diabaikan, garis berhenti di sisi benar |
| OL-09 | P0 | E | Order terisi atau posisi tertutup saat garisnya dipegang | Bar hilang, posisi baru tidak ikut berubah |
| OL-10 | P0 | E | Duel: Lock in atau waktu habis saat jari masih memegang | Harga terakhir yang tampil = harga yang dikirim, setelah itu terkunci |
| OL-11 | P0 | E | Mouse: klik 6 kali di chart, geser SL tanpa memilih, `Ctrl+Z` | Klik tidak mengubah harga, geser dan undo benar |
| OL-12 | P0 | M | HP asli, 3 orang: pasang buy limit dengan SL dan 3R dalam 30 detik | Selesai tanpa salah geser. Catat jumlah Undo |
| OL-13 | P1 | M | Jari kedua menyentuh layar saat menggeser | Garis tetap mengikuti jari pertama |
| OL-14 | P1 | E | 360×640 dan 390×844 | Semua tombol bar ≥ 44 px, Lock in terlihat, chart ≥ 150 px |

**Hasil di aplikasi, Fase 1 (2026-12-02).** Input sentuh dan mouse asli lewat CDP di Chrome, server dan DB sementara. Duel 390×844 dan 360×640, replay XAUUSD dan EURUSD, mouse 1280×720 dan 1440×900. Dua putaran penuh terakhir: 107/107, 0 error JS. Mencakup OL-01 sampai OL-11, OL-13, OL-14. OL-09 diuji dengan membatalkan order saat garisnya dipegang, belum dengan order yang terisi. OL-10 diuji dengan tombol kirim, belum dengan waktu habis. OL-12 (HP asli) belum.

Bug yang ditemukan saat uji dan sudah diperbaiki: tap tombol di atas chart memilih garis di belakangnya, pegangan menutupi Limit / Stop, toolbar favorit tertutup bar edit, item menu 30 px di HP, SL awal duel bisa di luar chart.

Bundle chart.js 124,88 ke 131,45 KB gzip, chart.css 11,08 ke 12,32 KB. Angka ini termasuk perubahan `mq5review.ts`. Screenshot sesudah: `docs/ui/fase1/`.

### 5.8 HP

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| HP-01 | P0 | E | 360 dan 390 px, semua halaman dan mode | Tanpa overflow horizontal, topbar ≤ 96 px |
| HP-02 | P0 | E | Ukur kontrol utama | ≥ 44×44 px |
| HP-03 | P0 | M | Replay lengkap dengan satu jempol: start, BUY dengan SL, geser SL, tutup | Selesai tanpa zoom |
| HP-04 | P1 | M | Sheet Ticket dengan keyboard terbuka | Input dan tombol order terlihat |
| HP-05 | P1 | M | Mendatar 844×390 | Chart tetap terlihat, sheet bisa di-scroll |
| HP-06 | P1 | M | iPhone dengan home indicator | Tombol tidak tertutup |
| HP-07 | P0 | M | Tahan jari 500 ms, cubit, geser | Menu, zoom, dan pan tidak bentrok |

### 5.9 Aksesibilitas

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| AX-01 | P0 | E | axe di tiap halaman, mode, dan dialog | 0 pelanggaran serious/critical |
| AX-02 | P0 | M | Keyboard saja: replay, BUY dengan SL, ubah TP, tutup | Selesai, fokus selalu terlihat |
| AX-03 | P1 | E | Dialog dan sheet | Fokus terkurung, Esc menutup, fokus kembali |
| AX-04 | P1 | M | Simulasi buta warna merah-hijau | Arah tetap terbaca dari tanda `+`/`−` dan teks |
| AX-05 | P1 | M | Zoom browser 200% di 1280 px | Semua fungsi masih bisa dipakai |
| AX-06 | P1 | E | `prefers-reduced-motion` | Tanpa animasi panel |

### 5.10 Performa dan gaya

| ID | Prio | Cara | Langkah | Hasil yang benar |
|---|---|---|---|---|
| PF-01 | P0 | E | Step replay M1, 7 indikator, 100 langkah, median, banding baseline | Naik ≤ 10% |
| PF-02 | P1 | E | Bundle gzip | CSS naik ≤ 20%, JS chart naik ≤ 10 KB |
| PF-03 | P1 | M | Replay 60× selama 10 menit | Memori tidak naik terus |
| PF-04 | P1 | E | Digit 0–9 di 11, 12, 18 px | Lebar sama. Font gagal dimuat: tata letak tetap utuh |
| PF-05 | P1 | U | Pindai CSS | 8 ukuran font, 4 radius + lingkaran, 0 hex liar (Fase 4) |
| PF-06 | P1 | M | Banding dengan mockup dan daftar antislop | Glow: chart 0, dashboard 1, lobi 1, hasil duel 1, landing 3, tidak ada kontrol mati |

## 6. Uji dengan pengguna (Fase 2 dan 4)

Minta 3–5 orang yang belum pernah memakai duelcandle, tanpa diajari:

1. Mulai replay di tanggal acak.
2. Buka posisi dengan risiko 1% dan SL.
3. Pindahkan SL ke harga entry.
4. Cari tahu hasil trade tadi berapa R.

Catat waktu, salah klik, dan kalimat yang membingungkan. Target: 4 dari 5 orang menyelesaikan langkah 2 tanpa bantuan. Kalau tidak tercapai, tiket dirombak sebelum fase berikutnya.

## 7. Syarat lulus

| Fase | Kasus wajib |
|---|---|
| 1 | Tes lama, build, RG-01, RG-10, WS-12, baseline tersimpan |
| 2 | Semua P0 ST, SZ, WS, RG, BT, DU, AX-01, PF-01 |
| 3 | Semua P0 LP, DB, DU, EL, dan SH, ulang P0 Fase 2 secara otomatis |
| 4 | Semua P0 dan P1. P2 dan SKIP punya catatan |

## 8. Format laporan bug

```
ID      : BUG-012 (dari kasus WS-07)
Tingkat : P0 / P1 / P2
Tempat  : commit, browser, ukuran layar, pair, timeframe, mode
Langkah : 1. … 2. … 3. …
Hasil   : yang terjadi
Harusnya: yang benar
Bukti   : screenshot / console / respons API
```

## 9. QA mockup v5 (2026-12-02)

Diuji dengan Chrome headless dan skrip. Ini menguji rancangan, bukan aplikasi.

| Hal | Hasil |
|---|---|
| Duel 5 ronde: buy limit terisi, limit tak terisi, buy stop, skip, market | Lolos. Pair tidak muncul sebelum keputusan |
| Sell market, sell limit, sell stop, ketik harga di sisi salah, ganti arah | Lolos |
| Replay: market, limit, stop, 12 langkah, pindah View lalu kembali | Lolos, posisi tetap ada |
| Kartu share susunan baru: menang, kalah, seri, 3 sakelar, 12.25R, nama 20 huruf, 10 ronde | Lolos. Kontras diukur di 8 background dan foto putih: teks kecil minimal 9,3:1, angka besar minimal 4,1:1 |
| Kartu share (versi susunan lama): 7 background awal, foto sendiri, file salah, 3 sakelar | Lolos. Salin ke clipboard dan X belum diuji, butuh klik asli |
| Garis order, sentuh 390×844 dan 360×640, mouse 1280×720 dan 1440×900, input asli lewat CDP | 64 pemeriksaan lolos, 0 error JS. Mencakup OL-01 sampai OL-07, OL-11, OL-14, dan koma di OL-08 |
| Rating | Dilepas dari dashboard, leaderboard, history, aturan, hasil, kartu share, dan landing |
| Lebar 390, 820, 1100, 1440 di 5 halaman | Tanpa overflow horizontal |
| 1440×900 chart dan ronde duel | Tanpa scroll vertikal, porsi chart sesuai bagian 5.1 rencana UI |
| Semua kontrol punya nama, ID ganda | 0 masalah |

Ditemukan dan sudah diperbaiki: error saat pindah ronde dengan fokus di tombol Next, tooltip candle R melebarkan halaman saat jendela dikecilkan, tombol Skip terpotong di 1280×720, footer 2 px melewati layar, angka rating di hasil duel terlalu besar.

Belum diuji: Firefox, Safari, HP asli, pembaca layar, dan OL-09, OL-10, OL-12, OL-13.

## 10. QA aplikasi: landing, dashboard, lobi, hasil, kartu share (2026-12-02)

Diuji di app asli (Vite + API + database uji) dengan Chrome headless. Ini bukan seluruh daftar 5.6 sampai 5.7a. Yang tidak disebut di sini belum dijalankan.

| Hal | Hasil |
|---|---|
| Skrip fungsi, 39 pemeriksaan | 37 lolos, 0 error JS. 2 sisanya tinggi teks baris riwayat di HP (14 px). Area sentuh aslinya diukur terpisah: 67 sampai 77 px, jadi bukan bug |
| DU-09 (sebagian), DU-10 | Kode salah dapat pesan jelas. Link undangan kembali ke duel setelah daftar sebagai tamu. Kode penuh dan buatan sendiri belum |
| SH-01, SH-02, SH-04 (sebagian) | PNG tersimpan, dua sakelar mengubah kartu, file teks ditolak, foto potret dipakai. Teks X tidak memuat link. Kartu menang dan seri, foto 40 MP, dan SVG belum |
| DB-03 (sebagian), DB-11 (sebagian) | API diblokir: 6 kartu menawarkan Retry dan pulih. Tooltip R tetap di dalam kartu di 390 px. API lambat belum |
| LP-03 (sebagian), LP-04 (sebagian) | Form tamu jalan, link Sign in membuka form yang benar, `/#join` benar, intro sampai ke landing |
| Landing, dashboard, lobi, hasil di 390, 768, 1280 px | Tanpa scroll ke samping |
| Review ronde | Pindah ronde dan timeframe di halaman yang sama |
| `npm test` server, `tsc`, tes web, build | 19/19, bersih, lolos, lolos |

Belum diuji: HP asli, clipboard, jendela X dan menu share asli, Google sign-in di kartu baru, pembaca layar, LCP.

## 11. QA aplikasi: workspace chart dan ronde duel (2026-12-02)

Diuji di app asli dengan Chrome headless, database uji. Bukan seluruh daftar 5.1 sampai 5.8. Yang tidak disebut di sini belum dijalankan.

| Hal | Hasil |
|---|---|
| Garis order (OL-*), HP 390×844 dan 360×640, desktop | 105 pemeriksaan, 3 kali berturut-turut lolos semua, 0 error JS |
| Luas chart 1440×900 | View 84%, replay dock terbuka 53%, dock tertutup 62% (target 76/45/56) |
| Kerahasiaan sebelum Lock in (sebagian DU) | Nama pair dan tanggal asli tidak ada di teks, atribut, title, atau URL |
| J, K, `?`, geser dock, dialog akun, keluar replay | Lolos |
| Tabel dock 1024 px | Muat tanpa terpotong |
| Catatan "Why?" | Terkirim, hanya kembali ke pemiliknya (tes server) |
| Backtest dan MT5 | Panel masih jalan di dev. Build produksi: tidak ada chunk atau tombolnya. Sisa teks "Backtest saved" di `account.ts` tidak bisa dicapai |
| `tsc`, tes web, tes server, build | Bersih, lolos, 19/19, lolos |

Bug yang ketemu: skala harga tidak menyesuaikan lagi setelah garis digeser, jadi SL bisa keluar dari chart di HP pendek. Sudah diperbaiki.

Revisi HP, hari yang sama (user: terlalu padat, chart kecil). Tinggi chart ronde duel: 360×640 = 75% sebelum memilih arah, 67% setelahnya, 59% saat baris harga dibuka. 390×844 = 81%, 75%, 69%. Tes garis 105/105 dua kali. Bug yang ketemu: pemisah pane chart menutupi tombol di panel opsi, sudah diperbaiki.

Belum diuji: HP asli, pembaca layar, axe, uji dengan pengguna, duel async dua orang di layar baru.

## 12. QA aplikasi: HP dan perapian, Fase 4 (2026-12-03)

Diuji di app asli dengan Chrome headless, database uji, profil browser baru tiap run.

| Hal | Hasil |
|---|---|
| axe (WCAG 2.1 A/AA) di 1440×900, 390×844, 360×640, 844×390, 640×360 | 0 pelanggaran serius atau kritis |
| Scroll ke samping, lima ukuran yang sama | Tidak ada |
| Area sentuh minimal 44 px di layar sampai 640 px | Lolos, kecuali: logo lebar 40 px, kolom isian 42 px, link di dalam baris riwayat (barisnya sendiri 67 sampai 77 px), link atribusi chart 20 px, nama indikator 24 px. Layar 844 px tidak ikut pemeriksaan ini |
| Keyboard dan fokus, 1440 px | 10/10 |
| Garis order (OL-*) | 105/105, dua kali di kode akhir |
| Kerahasiaan, J/K/`?`, geser dock, akun | 8/8 |
| Landing, dashboard, duel | 37/39. Dua sisanya tinggi teks baris riwayat, sama seperti bagian 10 |
| Langkah replay M1 dengan 7 indikator | 57 sampai 60 ms, versi lama 60 sampai 64 ms. Diukur sebelum perbaikan chip |
| `tsc`, tes web, tes server, build | Bersih, lolos, lolos, lolos. Build juga lolos tanpa perubahan lokal `mq5review.ts` |

Bug yang ketemu dan sudah diperbaiki:
- HP mendatar: chart replay hilang.
- Chip indikator memakai gaya chip jurnal karena nama kelasnya sama. Gaya jurnal sekarang hanya berlaku di `.jr-tags`.
- Tombol chip indikator menutupi chart di HP dan tidak bisa dicapai keyboard. Sekarang nama indikator adalah tombol: ketuk untuk membuka, satu chip terbuka di satu waktu.

Run garis pertama dengan profil baru sempat 104/105 (OL-05: harga naik 4,69 saat digeser turun). Penyebabnya tidak ditemukan. Delapan run setelahnya 105/105.

Catatan tes: profil browser lama menyimpan indikator dan tinggi dock dari tes lain, jadi ketukan tes mengenai tombol indikator. Pakai profil baru.

Belum diuji: HP asli, pembaca layar, Firefox, Safari, uji dengan pengguna, duel async dua orang di layar baru, dialog jurnal.

## 13. QA aplikasi: landing baru (2026-12-04)

Diuji di app asli (Vite 5200, API mati, jadi landing yang tampil) dengan Chrome headless, profil baru tiap run.

| Hal | Hasil |
|---|---|
| Scroll ke samping di 1440, 1024, 390, 360 px | Tidak ada |
| Tiga ronde (Sell, Buy, Buy), total sama dengan jumlah per ronde, ada hasil akhir, Play again mengulang | Lolos di 1440, 390, 360 px |
| Duel lewat scroll, empat titik baca | Sama persis dengan mockup: Hour 2 = +0.70R/−0.70R, Hour 13 = −1.00R/+0.84R, akhir −1.00R/+2.00R |
| HP 390×844 dan 360×640 | Chart dan Sell/Buy muat di layar pertama |
| `engine/trial.test.mts` | 11/11 |
| `tsc`, tes web, build | Bersih, lolos, lolos. Tidak ada chunk three.js lagi |
| Error JS | Tidak ada. Dua 502 dari `/api/me` karena server API mati |

Belum diuji: HP asli, pembaca layar, Firefox, Safari, axe untuk landing baru, alur daftar dan masuk dengan API hidup.

