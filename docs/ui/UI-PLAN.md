# Rencana UI detail: duelcandle v2

Dasar: [PRD.md](../PRD.md). Mockup: [mockup.html](mockup.html), v5 (buka langsung di browser, ±1 MB). Pengujian: [QA-PLAN.md](QA-PLAN.md).

Yang jalan di mockup: landing, dashboard, chart (View dan Replay), lobi duel, ronde duel, hasil duel, kartu share, dan versi HP semuanya. Candle-nya asli. Akun, lawan, dan riwayat duel contoh: keputusannya simulasi di candle asli, dipilih supaya total R positif.

Yang disederhanakan: ronde duel mengabaikan spread, alat gambar cuma 4 (aplikasi tetap lengkap), form landing tidak mengirim apa pun.

> **Design Read.** Terminal latihan trading untuk pemula sampai penguji strategi. Gaya: grafit padat di chart, kartu ungu di dashboard dan duel, satu topeng merah sebagai ciri.
> Chart: ENERGY 1 / RHYTHM 1 / MOTION 1. Dashboard dan duel: ENERGY 2 / RHYTHM 2 / MOTION 1. Landing: ENERGY 3 / RHYTHM 2 / MOTION 2 (revisi dari referensi landing prop-firm).

## 1. Tiga pendekatan yang dipertimbangkan

| | A. Poles CSS saja | **B. Satu shell + komponen bersama (dipilih)** | C. Tulis ulang dengan React |
|---|---|---|---|
| Isi | Ganti warna, font, radius | Token baru, satu shell, panel kanan dan dock bersama untuk semua mode | Framework + library UI |
| Kelebihan | Cepat, risiko kecil | Menyelesaikan P1–P11, engine tidak disentuh | Komponen siap pakai |
| Kekurangan | P2, P3, P4 tetap ada | Markup `trade.ts`, `backtest/ui.ts`, `mq5review.ts` berubah | Tulis ulang ±17.000 baris, risiko besar di chart dan drag order |

B dipilih karena masalah terbesarnya ada di susunan, sedangkan logika chart dan engine sudah teruji.

## 2. Token

Semua di `web/src/shared/theme.css`. Alias nama lama (`--bg`, `--panel`, `--border`, `--text`, `--muted`, `--accent`) sudah dihapus di Fase 4.

### Warna

| Token | Nilai | Dipakai untuk | Kontras |
|---|---|---|---|
| `--s0` | `#08080b` | Kanvas di belakang panel | |
| `--s1` / `--s1b` | `#121218` / `#17171f` | Panel. Gradien `--s1b` ke `--s1` di 120 px teratas + highlight dalam 1 px putih 4,5% | |
| `--s2` | `#1b1b24` | Input, header tabel, hover baris | |
| `--s3` | `#252530` | Tombol sekunder, item aktif | |
| `--line` | `#272731` | Pembatas dekoratif antar panel | tidak wajib 3:1 |
| `--line-strong` | `#747484` | Batas input dan checkbox | ≥ 3,0:1 di `--s0`–`--s3` |
| `--t1` | `#f0f0f5` | Teks utama, angka | 13,3:1 di `--s3` |
| `--t2` | `#a9a9b7` | Label, teks sekunder | 6,5:1 di `--s3` |
| `--t3` | `#9090a0` | Satuan, keterangan | 4,8:1 di `--s3` |
| `--violet` | `#a78bfa` | Item aktif, fokus, link | 5,6:1 di `--s3` |
| `--violet-fill` | `#6d4aff` | Tombol utama (teks putih) | 5,2:1 |
| `--up` / `--down` | `#2fd4b0` / `#ff6b5e` | Candle, untung/rugi | 8,1:1 / 5,4:1 di `--s3` |
| `--buy` / `--sell` | `#0b7f63` / `#c93430` | Tombol order (teks putih) | 5,0:1 / 5,2:1 |
| `--warn` | `#f5b84b` | Data jarang, margin tipis | 11,3:1 di `--s0` |
| `--risk-bg` / `--reward-bg` | `#43201f` / `#113d34` | Balok risk/reward (teks `#ffaaa2` / `#7deed3`) | 7,9:1 / 8,6:1 |
| `--night` / `--night-2` | `#19132c` / `#0f0b1c` | Kartu di dashboard dan duel, garis tepi `#2b2244` | `--t3` 5,7:1 |
| `--cta-v` | gradien `#4022c4` → `#7a52fb` → `#4022c4` | Tombol utama | teks putih 4,7:1 ke atas |
| `--mask` | `#ff2a2a` | Topeng dan logo saja | |
| `--kpi` | gradien `#6b45e0` → `#4a2cad` → `#2a1870` | Satu kartu utama per layar | teks putih 5,9:1 ke atas |

Aturan pakai:
- **Ungu** = "ini yang aktif" atau "ini aksi utama". Tidak untuk hiasan.
- **Hijau/merah** = arah harga dan uang. Tombol utama non-order tidak memakai merah lagi. `--cta` merah-ungu dihapus, landing ikut tombol ungu.
- **Glow dan tepi bercahaya:** chart 0. Dashboard 1 (kartu Start a duel). Lobi 1 (kartu Create a duel). Hasil duel 1 (VICTORY). Landing 3: kartu tiga ronde, kartu Duel, panel daftar. Latar indigo dipakai di landing, dashboard, dan duel, tidak di chart.
- **Kedalaman** datang dari jarak antar panel 8 px di atas `--s0`, gradien tipis, dan highlight atas. Bukan dari bayangan.
- **Blur** hanya di backdrop dialog.
- Angka untung/rugi selalu punya `+` atau `−`.

### Huruf

| Token | Ukuran / tinggi baris | Dipakai untuk |
|---|---|---|
| `--fs-1` | 11 / 14 | Header tabel, satuan, label sumbu |
| `--fs-2` | 12 / 16 | Isi tabel, tombol toolbar, label |
| `--fs-3` | 13 / 18 | Teks panel, input |
| `--fs-4` | 14 / 20 | Harga di strip, teks dashboard |
| `--fs-5` | 18 / 24 | Judul kartu, harga tombol BUY/SELL di HP |
| `--fs-6` | 24 / 28 | Angka KPI |
| `--fs-7` | 32 / 36 | Judul halaman |
| `--fs-8` | 48 / 52 | Total R di dashboard, skor dan judul hasil duel |

- **Archivo** untuk semua UI aplikasi. Alasannya: digit tabular sama lebar (sudah diukur), lebar digit 0,568 em dibanding 0,620 em di Space Grotesk, dan bentuknya tegas di 12 px. Harga terakhir, harga tombol order, dan angka besar memakai Archivo melebar (`"wdth" 118`), supaya angka penting beda dari teks biasa tanpa font tambahan.
- **Unbounded** hanya untuk logo, landing, dan hasil duel (VICTORY/DEFEAT).
- `font-variant-numeric: tabular-nums` di `body`.
- Tanpa uppercase berjarak lebar. Label ditulis sentence case.
- HP: input minimal 16 px supaya iOS tidak auto-zoom.

### Ruang, radius, tinggi

- Jarak: 4, 8, 12, 16, 24, 32.
- Radius: 4 (tag, balok kecil), `--r1` 6 (item segmen), `--r2` 8 (tombol, input), `--r3` 12 (panel, kartu, dialog), `--r-full` (avatar). Panel workspace berjarak 8 px dari tepi layar dan dari panel lain.
- Tinggi kontrol: 28 toolbar desktop, 32 form desktop, 44 HP dan semua `pointer: coarse`.
- Bayangan hanya untuk yang benar-benar mengambang: menu, dialog, toast, style bar.
- Gerak: 120 ms untuk hover, 180 ms untuk buka/tutup panel. `prefers-reduced-motion` = 0.

## 3. Komponen dasar

File baru `web/src/shared/ui.css`, awalan `ui-`. Markup HTML biasa, tanpa framework.

| Komponen | Varian | Keadaan yang wajib |
|---|---|---|
| `ui-btn` | primary, secondary, ghost, buy, sell, danger, icon | hover, focus-visible, active, disabled, busy |
| `ui-field` | teks, angka + satuan, select | fokus, error + pesan, disabled |
| `ui-seg` | tab mode, tab timeframe, Lot/Risk % | `aria-pressed` atau `role=tab`, panah kiri/kanan |
| `ui-tabs` | dock, dialog | jumlah di label (`Positions 2`) |
| `ui-table` | 36 px | kosong, memuat, gagal, baris terpilih, sort |
| `ui-kv` | baris label + angka | nilai `–` kalau belum ada |
| `ui-stat` | biasa, utama (`--kpi`) | kosong |
| `ui-tag` | up, down, warn, netral | hanya untuk status nyata |
| `ui-card` | judul + aksi + isi | kosong, memuat, gagal |
| `ui-dialog`, `ui-menu`, `ui-toast` | | Esc menutup, fokus kembali ke pemicu |

Fokus: `outline: 2px solid var(--violet); outline-offset: 2px` di semua kontrol.

Ikon: lanjutkan SVG garis 20×20 yang sudah ada di repo, stroke 1,6. Tidak menambah library ikon. Karakter `⏮ ▶ ⏭ ✕ ⋯` di replay bar diganti SVG supaya sama di semua OS.

## 4. Shell aplikasi

Satu appbar untuk chart, dashboard, dan duel. Sidebar kiri dihapus karena isinya hanya 3 link aktif.

```
[topeng] duelcandle   Home  Chart  Duel  Leaderboard            [Sign in] atau [avatar nick]
```

- Tinggi 48 px. Link punya ikon. Aktif: latar `--s3`, teks `--t1`, ikon ungu.
- "Lessons" yang terkunci dihapus dari navigasi sampai fiturnya ada.
- Leaderboard menuju `/#board`. Tidak ada halaman baru.
- HP: logo, tombol menu, akun. Link ada di menu.

## 5. Workspace chart

### 5.1 Susunan (desktop ≥ 1200 px)

```
┌ appbar 48 ───────────────────────────────────────────────────────────────┐
├ strip 50: ikon XAUUSD ▾ │ 3,634.59 │ Day −0.12% │ bar low-high │ Spread │ Session │ View Replay │
├ toolbar 40 (di panel chart): M1 M5 M15 M30 H1 H4 D1 │ Indicators … Go to  Zone ⚙ │ replay ┤
├────┬───────────────────────────────────────────────────┬─────────────────┤
│ 42 │ legend OHLC                                       │ panel kanan 296 │
│    │                    chart                          │ isi ikut mode   │
│ a  │                                                   │                 │
│ a  ├ dock 146 (36 kalau ditutup, 120–420 kalau digeser)┤                 │
│ t  │ Positions 1 │ Orders 0 │ History 3 │ Performance  │                 │
├────┴───────────────────────────────────────────────────┴─────────────────┤
└ status 24: rentang data · candle dimuat · zona · atribusi TradingView ───┘
```

Porsi kanvas chart (tanpa toolbar dan kolom alat) di 1440×900. Semua diukur dari mockup v5 (2026-12-02), tanpa scrollbar. Target View turun dari 78% ke 76% karena jarak antar panel:

| Keadaan | Chart | Porsi layar | Target PRD |
|---|---|---|---|
| View | 1380 × 720 | 76,7% | ≥ 76% |
| Replay, dock terbuka | 1076 × 566 | 47,0% | ≥ 45% |
| Replay, dock tertutup | 1076 × 676 | 56,1% | ≥ 56% |
| Ronde duel | 1094 × 726 | 61,3% | tanpa target |

Ini lebih kecil dari sekarang di mode replay (sekitar 65%), sebagai ganti tabel posisi yang terbaca. Yang butuh chart besar tinggal tutup dock (`J`) atau panel kanan (`K`). Kedua tombol belum dipakai shortcut lain (dicek 2026-12-02).

### 5.2 Isi per mode

| Mode | Panel kanan | Dock | Tambahan |
|---|---|---|---|
| View | Tertutup | Tertutup | |
| Replay | Tiket + akun | Positions, Orders, History, Performance | Replay bar |
| Duel | Panel keputusan (bagian 7) | Tidak ada | Pair, tanggal, mode, Go to disembunyikan |

Pindah mode saat replay aktif: konfirmasi `Leave replay? Your session is kept.` dengan tombol **Leave replay** dan **Stay**.

### 5.3 Strip instrumen

| Sel | Sumber | Catatan |
|---|---|---|
| Pair + nama | `current.ts` | `select` asli, tetap `#symbol` |
| Harga | Close bar terakhir yang terlihat | 24 px melebar, warna ikut arah bar |
| Day change | Close dibanding close hari trading sebelumnya | `+12.40 (+0.35%)` |
| Day high / low | Bar hari trading sampai kursor | Bar 120 px dengan penanda posisi harga. Hari emas mulai 17:00 New York |
| Spread | Bar terakhir yang terlihat | Dalam harga |
| Session | Fungsi `sessionOf` dari `engine/insights.ts` | Asia, London, London + New York, New York, Late |
| State | FR-03 dan FR-04 | Tag `warn` kalau data jarang atau spread taksiran |

Hitungan ada di modul murni `web/src/engine/strip.ts`:
`stripStats(bars, prevDayClose, dayStart) → { last, change, changePct, high, low, spread }`. Input hanya bar yang sudah terlihat, jadi modul ini tidak bisa mengintip.

Legend OHLC tetap di chart, tapi Ask, Vol, dan Spread pindah supaya tidak dobel.

### 5.4 Tiket order

```
┌ Account ─────────────────────────┐
│ Balance    10,000.00             │
│ Equity     10,000.00             │
│ Free margin 9,640.00             │
├ [Market] [Limit] [Stop] ─────────┤
│ Order price   (Limit/Stop saja)  │
│ Size  [Lot | Risk %]             │
│ [ 1.0 ]%   → 0.20 lot            │
│ Stop loss     Take profit        │
├──────────────────────────────────┤
│ Risk       −$100.00 (1.00%)      │
│ Reward     +$200.00 (2.0R)       │
│ Margin      $722.00              │
├──────────────────────────────────┤
│ [ SELL 3,610.45 ][ BUY 3,610.60 ]│
└──────────────────────────────────┘
```

- Dua tombol dengan harga dipertahankan. Satu klik langsung jadi order, sesuai kebiasaan MT5. Sisi kiri SELL, kanan BUY.
- Mode Risk %: fungsi murni `lotsForRisk({ equity, riskPct, entry, sl, contract, quoteJpy, lotStep })` di `engine/sizing.ts`. Hasil dibulatkan ke bawah. Kalau hasilnya di bawah `lotStep`, tombol mati dengan pesan `Stop is too far for 1% risk. Minimum size is 0.01 lot.`
- SL menentukan sisi: SL di bawah harga = hanya BUY yang aktif, SL di atas harga = hanya SELL. Sisi yang mati menjelaskan alasannya di bawah tombol.
- Tanpa SL: mode Lot boleh, baris risiko menulis `No stop loss: risk is not limited`. Mode Risk % wajib SL.
- Risiko dihitung dari harga entry sisi itu (Ask untuk BUY, Bid untuk SELL), jadi spread ikut.
- Isi input ikut berubah saat garis preview digeser, seperti sekarang.
- Bar BUY/SELL di atas chart: disembunyikan di desktop selama panel kanan terbuka, tetap ada di HP.

- **Slider** di bawah ukuran: risk 0,25–3% atau lot 0,01–1. Input tetap bisa diketik di luar rentang slider.
- **Balok risk/reward:** dua balok sebanding dengan rasio R, berisi nominalnya. Rasio dibatasi 0,5–3 supaya teks muat.
- Baris `Risk after lot rounding` menulis risiko nyata setelah lot dibulatkan ke bawah.
- **Closed trades, R each:** batang R per trade yang sudah ditutup di sesi replay itu, di bawah tiket. Disembunyikan kalau tinggi layar ≤ 850 px. Tanpa trade: `No closed trades in this replay yet.`

Garis order di chart: zona untung/rugi diarsir dari candle entry ke kanan, label berisi nominal, dan label yang terlalu dekat digeser minimal 22 px supaya tidak menumpuk. Garis tipis di atas sumbu waktu menandai sesi, warnanya mengikuti `sessionOf`.

### 5.4a Mengubah garis order

Masalah sekarang: di duel, tap biasa di chart saat memilih Limit/Stop langsung memindahkan harga order (`chartClick` di `duel.ts`). Niat memegang SL tapi meleset sedikit = limit yang pindah, dan SL/TP ikut bergeser. Ini kesimpulan dari membaca kode, belum direproduksi di HP.

**Layar sentuh** (`pointer: coarse`, lebar ≤ 640 px, atau setelah sentuhan pertama):

```
│ chart                    Buy limit [↕] 997.56 │  ← pegangan 44 px, garis tebal
├───────────────────────────────────────────────┤
│ [Order 997.56]  [Stop −1R]   [Target +2R]     │  ← pilih garis aktif
│ [−]        997.56         [+] [Undo] [Done]   │  ← Done cuma di replay
└───────────────────────────────────────────────┘
```

- Satu garis aktif. Dua lainnya terkunci, lebih tipis, dan tidak punya pegangan.
- Garis mengikuti jarak geser jari, jadi tidak melompat ke posisi jari. Gerakan di bawah 4 px diabaikan.
- Selama digeser, harga dan R tampil di atas jari. Kalau tidak muat, pindah ke kiri jari.
- Tap di chart tidak mengubah harga. Tap di garis atau labelnya cuma memilih garis itu. Geser di luar pegangan = pan.
- Order membawa SL dan target dengan jarak sama. SL dan target bergerak sendiri.
- − dan + menggeser 0,10. Ditahan: berulang, lalu makin cepat (0,50, lalu 1,00). Di aplikasi langkahnya mengikuti pair.
- Undo per gerakan. Satu kali tahan tombol = satu undo. Riwayat dikosongkan saat ganti arah, jenis order, atau objek.
- Duel: Market mengunci tombol Order dan memilih Stop. Limit/Stop memilih Order. SL dan target sudah terpasang sejak awal (2 ATR dan 2R). Input harga SL dan target di panel disembunyikan di HP karena sudah ada di bar.
- Replay: bar muncul setelah garis posisi, order, atau tiket ditap. `Done` menutupnya. Entry posisi terkunci. SL atau target yang belum ada bertuliskan `Add`. SL/TP order pending cuma digambar saat order itu dipilih.
- Tiket Limit/Stop: pilihan Buy/Sell, lalu harga, SL, dan target 2R langsung tergambar. Di HP, `Adjust on the chart` menutup sheet.
- HP pendek (tinggi ≤ 740 px): strip dan tombol dipendekkan, label `Why?` diganti placeholder, legend cuma OHLC.

**Mouse:** semua garis bisa digeser langsung tanpa memilih dulu, juga relatif. Klik biasa tidak memindahkan apa pun. `Ctrl+Z` membatalkan gerakan terakhir. Bar tidak tampil.

### 5.5 Dock

| Tab | Kolom |
|---|---|
| Positions | Side, Lots, Entry, Current, SL, Stop to target, TP, R, P/L, aksi (Edit, Go to entry, Close) |
| Orders | Type, Side, Lots, Price, Distance, SL, TP, aksi (Edit, Cancel) |
| History | Closed, Side, Lots, Entry, Exit, Reason, P/L, R, Journal |
| Performance | Net, Win rate, Profit factor, Max drawdown, Avg R, Trades + kurva equity |

- Angka rata kanan, teks rata kiri, header menempel saat scroll, baris 36 px. Kolom Stop to target: titik putih = harga sekarang, garis = entry.
- SL/TP diedit di sel: klik atau Enter untuk mengedit, Enter menyimpan, Esc batal.
- P/L diperbarui lewat `textContent` sel saja. Tabel tidak dibangun ulang tiap langkah.
- Kosong: `No open positions. Set a stop loss, then press SELL or BUY.`
- Tinggi dan status buka/tutup disimpan di `rc.v2.dock`.

### 5.6 Replay bar

Masuk ke sisi kanan toolbar chart, tidak lagi baris sendiri. Di bawah 1200 px turun jadi baris kedua. Urutan: Restart, Play/Pause, Step, Speed, jam replay, Hide dates, Help, Save, Exit. Tombol Play satu-satunya yang berwarna ungu. Status save memakai teks: `Saved 14:02` atau `Not saved: sign in`.

### 5.7 Alat gambar

Fungsi dan ikon tetap. Yang berubah: latar `--s1`, item aktif `--s3` + ikon ungu, grup dipisah garis. Favorites bar bawaan pindah ke kanan atas area chart supaya tidak menutupi volume, dan tetap bisa digeser.

### 5.8 Backtest dan MT5 (dikeluarkan dari produksi)

Bedanya dengan replay: di **replay** user yang memutuskan, candle demi candle. Di **backtest** user menulis aturan, lalu komputer yang menjalankan ratusan trade sekaligus. MT5 review cuma untuk membaca hasil EA milik pemilik.

- `main.ts` memuat `backtest/ui` dan `mq5review` lewat `import()` di balik `import.meta.env.DEV`, supaya kodenya tidak masuk build.
- Tombol `#bt-btn` dan `#mq5-btn` dihapus dari `chart.html` di build, dibuat dari kode hanya saat dev.
- Halaman Saved dan jurnal: entri backtest lama disembunyikan di produksi, tidak dihapus dari DB.
- Tampilannya tidak dirombak. `mq5review.ts` tidak disentuh.

### 5.10 Lebar lain

| Lebar | Susunan |
|---|---|
| 1200 ke atas | Seperti di atas |
| 901–1199 | Panel kanan 272 px. Strip membuang Day high/low. Toolbar: Go to dan Zone masuk menu `⋯` |
| 641–900 | Panel kanan jadi drawer dari kanan. Dock tetap |
| ≤ 640 | Lihat 5.11 |

### 5.11 HP (390×844)

> Revisi 2026-12-02, mengganti mockup untuk ronde duel di HP: chart diutamakan. Bawah cuma satu bar (Sell, Buy, Skip, lalu ringkasan order + Lock in). Arah, jenis order, target R, "Why?", dan Skip ada di panel yang dibuka lewat tombol ringkasan. Bar garis jadi satu baris, baris harga −/+ dibuka dengan tombol ±. Legend cuma OHLC.

```
┌ 48  ‹  XAUUSD ▾   3,634.59  −0.12%   ⋯ ┐   appbar + strip jadi satu baris
├ 44  M15 ▾  Replay ▾  Indicators  Draw   ┤
│                                         │
│               chart                     │
│                                         │
├ 48  ⏮  ▶  ⏭  5×   16:44            ⋯   ┤   replay
├ 56  [ SELL ][ BUY ]  Ticket ▴           ┤
└─────────────────────────────────────────┘
```

- Topbar total 92 px (sekarang 146 px).
- `Draw` membuka palet alat sebagai bottom sheet. Kolom alat 40 px di kiri hilang, chart jadi selebar layar.
- `Ticket` membuka bottom sheet: tab Ticket, Positions, Orders, History.
- Bottom sheet: tinggi 60% layar, tarik ke bawah atau Esc untuk menutup, menghormati `env(safe-area-inset-bottom)`.
- Tabel posisi di HP memakai baris dua tingkat, bukan scroll horizontal.

## 6. Dashboard

Pertanyaan halaman: **latihan apa berikutnya?**

```
┌ Judul halaman ───────────────────────────────────── Duel code [Join duel] ┐
┌ Total R + Duels, Winning rounds, Rank (8/12) ───┐┌ Start a duel (4/12) ───┐
│ candle R, satu per duel                         ││ topeng, Rounds, Time   │
│                                                 ││ [Create duel]          │
└─────────────────────────────────────────────────┘└────────────────────────┘
┌ Continue (4/12) ───────┐┌ Where you win and lose ┐┌ Leaderboard ───────────┐
```

- Satu kartu `--kpi` (Start a duel) dengan topeng dan api dari `docs/ui/render/` (`mask.webp`, `flame.webp`). Kartu lain memakai panel biasa.
- Total R 48 px, tiga angka lain di baris yang sama. Tidak ada deret kartu KPI.
- **Candle R:** total R berjalan mengikuti harga asli, bukan satu kotak per duel. Versi lama ditolak user karena terlihat sintetis.
  - Data: tiap ronde punya `path` = OHLC R per jam trade. Digabung ke kelompok 1, 2, 4, 8, atau 24 jam, pilih yang terkecil dengan lebar candle ≥ 5,4 px. Kelompok tidak menyeberang ronde.
  - Gaya sama dengan chart utama: sudut tajam, sumbu 1 px, label harga terakhir di kanan, garis tipis di batas duel, tanggal duel di bawah.
  - Hover, sentuh, atau panah kiri/kanan memilih satu ronde: lawan, tanggal, pair, cara berakhir, R, total.
  - Paling banyak 30 duel terakhir.
- **Leaderboard:** total R 7 hari terakhir.
- **Recent duels** (4 baris, batang per ronde) dan **Practice** (12 minggu, hari kerja).
- **Where you win and lose:** rata-rata R per sesi dari `insights.ts`, garis nol di tengah, ditutup satu temuan. Link `All insights` ke halaman duel.
- Jurnal tetap dibuka dari menu akun, tidak punya kartu sendiri di dashboard.
- Sumber: `/api/duels`, `/api/replays`, `/api/stats`, `/api/insights/duels`. Semuanya sudah ada.
- Tidak ada topeng WebGL lagi. Landing, dashboard, dan hasil duel memakai render WebP (`docs/ui/render/`).
- Kosong untuk akun baru: kartu Continue diganti `No unfinished sessions. Start a solo duel to get your first score.` Kartu R dan Where you win and lose menjelaskan berapa duel yang dibutuhkan.
- Satu API gagal tidak menjatuhkan halaman. Kartu itu menampilkan `Could not load the leaderboard.` + **Retry**.

## 7. Duel

- **Lobi:** kartu Create a duel (Opponent, Market, Rounds, Time) + Join. Di bawahnya tab `Active`, `History`, `Insights`, `Rules`.
- **History:** tabel Date, Opponent, Rounds, You, Opponent, Result. HP: baris dua tingkat.
- **Ronde:** strip menampilkan `DUEL`, harga terakhir, ronde, dan timer. Timer berubah merah di 15 detik terakhir dan diumumkan lewat `aria-live` di 30 dan 10 detik.
- **Panel keputusan (320 px):** Sell/Buy, `Market | Limit | Stop`, harga order (Limit/Stop saja), SL, target, 1R / 1.5R / 2R / 3R, ringkasan, `Why?`, Lock in, Skip.
  - Ganti Sell/Buy mencerminkan semua garis. Ganti jenis order memindahkan entry ke 0,8 ATR dari harga dan membawa SL/target. Garis order berwarna `--warn` dan bisa digeser, tidak bisa melewati harga ke sisi yang salah.
  - Tombol menulis apa yang dikunci: `Lock in buy limit`. Selama belum terisi, R live menulis `Waiting`.
  - Tinggi layar ≤ 820 px: ringkasan dan teks pembuka disembunyikan supaya Lock in dan Skip tetap terlihat (dicek di 1280×720).
- **Hasil:** panggung merah/biru, VICTORY/DEFEAT, tombol Share result dan Play again. Di bawahnya lima ronde yang bisa dipilih, chart review dengan trade kedua pemain, dan tabel perbandingan.

### 7.1 Kartu share

```
┌ Share result                                   × ┐
│ ┌ kartu 1200×630 ──────────────────────────────┐ │
│ │ duelcandle                                   │ │
│ │ Won against Player A                         │ │
│ │ +1.50R                                       │ │
│ │            Total  R1     R2     R3     R4    │ │
│ │ You        +1.50  -1.00  +1.50  +2.00  skip  │ │
│ │ Player A   +1.00  +2.00  -1.00  skip   +1.00 │ │
│ │ 5 rounds, 3 minutes each                     │ │
│ └──────────────────────────────────────────────┘ │
│ Background: 8 gambar + Your photo                │
│ ○ Opponent name  ○ Round scores                  │
│ [Copy image]   [Share on X]   [Save image]       │
└──────────────────────────────────────────────────┘
```

- Susunan teks: satu kalimat hasil ("Won against Player A"), satu angka R besar, lalu tabel skor dua baris (kamu dan lawan) dengan kolom per ronde. Hasil yang lebih baik di tiap ronde putih, yang lain abu-abu. Tidak ada kotak per ronde. Format duel di baris paling bawah. Lebih dari 6 ronde: judul kolom memakai nomor ronde.
- Font angka kartu: Newsreader (serif), dipakai hanya di kartu. Teks lain Archivo, logo Unbounded.
- Background (8): Gold and black (bawaan) dan Candle city (Blender 5.2 Cycles, sumbernya `render/candles/`); Ridge, Aurora, Gold dunes, Nebula (shader, sumbernya `render/backgrounds.html`); Arena (topeng merah/biru); Your best round (candle asli dari ronde terbaik). Gambarnya baru dimuat saat dialog dibuka. Neon street, Glass sunrise, Candle mountain, dan Clay candles tidak dipakai, gambarnya disimpan di `render/candles/`.
- Your photo dibaca di browser saja, tidak diunggah. File yang bukan gambar ditolak dengan pesan.
- Lapisan gelap dari kiri supaya teks terbaca di semua background, termasuk foto user.
- X tidak menerima gambar dari link. Tombol Share on X menyalin gambar dulu, lalu membuka posting dengan teks siap pakai dan memberi tahu user untuk menempelkannya. Di HP, pakai menu share bawaan (`navigator.share` dengan file) kalau didukung.
- Kalah juga boleh dibagikan. Judulnya "Lost against ..." dan R berwarna merah kalau minus.
- Domain produksi belum ada, jadi kartu belum memuat URL.

## 7a. Landing

Versi 2026-12-04, disetujui user lewat `docs/ui/landing-mockup.html` (sumber di `docs/ui/src/landing/`). Yang tidak dipakai karena tidak ada faktanya: rating, logo partner, modal, harga paket.

| Bagian | Isi | Catatan |
|---|---|---|
| Header | Logo, Features, How a duel is scored, **Sign in**, **Create account** | HP: link tengah disembunyikan |
| Latar hero | Kota candle: render Blender dari candle emas asli (`public/art/hero.webp`, 65 KB) | Dibuat dengan scene `hero` di `docs/ui/render/candles` |
| Hero | "One chart. One decision. Beat the opponent." + kartu tiga ronde lawan topeng (teks UI menyebutnya "opponent") | Topeng (mask.webp, menghadap depan) = gambar kecil di papan skor sebagai lawan, bukan WebGL. Label berubah jadi "You bought / Opponent sold" setelah memilih. Tanpa intro (dihapus 2026-12-03) |
| Tiga ronde | 3 potongan M15 dari 3 pair berbeda, diacak dari pool 12 (`trial.json`), Sell/Skip/Buy, lanjutannya diputar, skor per ronde dan total | Topeng punya satu aturan: ikut arah 20 candle terakhir. SL 1,5 ATR, target 2R untuk keduanya, SL menang kalau kena satu bar (`engine/trial.ts`). US100 tidak ikut pool: tidak ada 99 candle M15 tanpa jeda |
| Pasar | 5 pair + tahun awal data | Tahun dari manifest (FR-05) |
| Same slice, opposite orders | Satu chart sticky, empat langkah. Scroll memutar 24 candle: Red sell kena stop −1R, Blue buy hampir kena stop lalu +2R | Data asli XAUUSD H1 10 Jul 2025, ditulis sebagai contoh. HP: langkah yang sudah lewat disembunyikan supaya tidak mengintip di sekitar kartu |
| Fitur | Duel, Chart and replay besar. Share the win, Journal, Leaderboard kecil | Render WebP, `loading="lazy"`, `alt=""` |
| Daftar | Form yang sekarang (Google, email, tamu, kode pemulihan), logika tidak berubah | Tombol Create account dan "Duel a friend" setelah ronde ketiga menggulir ke sini |

- Three.js dan `Arena3D` dihapus dari app (2026-12-04). Landing chunk ±17 KB gzip.
- `#land` memakai `overflow: clip`, bukan `hidden`: `hidden` mematikan chart sticky.
- `prefers-reduced-motion`: hasil ronde langsung tampil, topeng diam.
- `Coming soon` untuk Lessons dihapus dari landing.

## 8. Dialog, menu, pesan

- Semua memakai `ui-dialog`: judul, isi scroll, aksi di kanan bawah, aksi utama paling kanan.
- Dialog indikator, setelan chart, akun, jurnal, dan setelan gambar dicek satu per satu di QA.
- Toast maksimal 3, di atas dock, hilang setelah 5 detik. Pesan gagal menetap sampai ditutup.
- Nada teks: kata kerja yang jelas dan sama dari awal sampai akhir. `Close position` menghasilkan `Position closed`.

## 9. Perubahan file

| File | Perubahan |
|---|---|
| `web/src/shared/theme.css` | Token baru + alias lama |
| `web/src/shared/ui.css` (baru) | Komponen |
| `web/src/shared/appbar.ts` (baru) | Appbar untuk 3 halaman |
| `web/src/shared/shell.css` | Dihapus di Fase 3 setelah home dan duel pindah |
| `web/chart.html` | Appbar, strip, toolbar, panel kanan, dock. **ID lama dipertahankan** |
| `web/src/workspace.ts` (baru) | Mode aktif, buka/tutup/ukuran panel, simpan `rc.v2.*` |
| `web/src/engine/strip.ts`, `sizing.ts` (baru + tes) | Hitungan murni |
| `web/src/trade.ts` | Tiket dan dock, logika order tetap |
| `web/src/backtest/ui.ts`, `mq5review.ts` | Tidak diubah, tidak masuk build produksi (5.8) |
| `web/src/orderlines.ts` (baru) | Garis aktif, pegangan, dan bar edit (5.4a). Dipakai `trade.ts` dan `duel.ts` |
| `web/src/duelpage/share.ts` (baru) | Kartu share |
| `web/public/share/*.webp` (baru) | 6 gambar background. Arena dan Your best round digambar di browser |
| `server/src/db.ts`, `duel.ts` | Migrasi kolom `path`, `note` |
| `web/src/main.ts` | Urusan panel dipindah ke `workspace.ts`. Tidak ada refactor lain |
| `web/src/style.css` (3.993 baris) | Dipecah per area: `css/workspace.css`, `trade.css`, `backtest.css`, `drawings.css`, `dialogs.css` |
| `web/index.html`, `home/*`, `duel.html`, `duelpage/*` | Fase 3 |

Yang tidak disentuh: `engine/account.ts`, `engine/duel.ts`, `replay.ts`, `drawings.ts` (logika), aturan fill dan skor di server.

## 10. Urutan kerja

### Fase 1: Fondasi
1. Simpan baseline: screenshot, luas chart, waktu step replay, ukuran bundle.
2. Pasang Playwright + axe sebagai devDependency, tulis tes asap untuk View, Replay, dan duel.
3. Token + alias + Archivo. Tata letak tidak berubah.
4. `ui.css` dan halaman contoh `web/ui.html` (hanya dev, tidak masuk build).

### Fase 2: Workspace chart
Status 2026-12-02: selesai di app, hasil tes di QA-PLAN bagian 11. Beda dari tabel bagian 9: susunan ada di `workspace.css`, label dan zona garis order di `linelook.ts`, garis aktif di `lineeditor.ts`. `style.css` dipangkas, tidak dipecah. Di HP alat gambar dibuka lewat menu ⋯.
1. `workspace.ts` + appbar + toolbar + mode.
2. `strip.ts` + strip + label mutu data.
3. `sizing.ts` + tiket.
4. Dock + tabel.
5. Backtest dan MT5 keluar dari build produksi.
6. Garis aktif dan bar edit (5.4a), dipakai replay dan ronde duel.
7. Ronde duel: panel keputusan dan cek kerahasiaan.

### Fase 3: Dashboard dan duel
Status 2026-12-02: landing, dashboard, lobi, history, jalur R, hasil, review, dan kartu share sudah di app, dikerjakan sebelum Fase 2. Dialog jurnal belum diperiksa ulang. Hasil tes di QA-PLAN bagian 10.
0. Landing. 1. Dashboard. 2. Lobi dan history. 3. Jalur R di server. 4. Hasil, review, kartu share. 5. Dialog akun dan jurnal. 6. Teks landing dari manifest.

### Fase 4: HP dan perapian
Status 2026-12-03: kode dan uji headless selesai, hasil di QA-PLAN bagian 12. Uji HP asli, pembaca layar, dan browser lain belum.
1. Topbar HP + bottom sheet. 2. Audit keyboard dan axe. 3. Hapus alias, CSS mati, hex liar. 4. QA penuh.

## 11. Alasan tiap keputusan besar (antislop R-31)

| Keputusan | Alasan |
|---|---|
| Latar grafit di chart | Warna latar tidak ikut mewarnai persepsi hijau/merah candle |
| Tema gelap saja | Terminal trading dipakai lama, dan setelan latar chart sudah ada |
| Ungu tetap | Palet arena pilihan user. Sekarang dibatasi untuk aktif dan aksi utama |
| Dock tabel | Posisi dibandingkan antar baris, jadi kolom harus sejajar |
| Tanpa order book | Datanya tidak ada |
| Panel berjarak 8 px | Tiap area punya batas jelas tanpa garis tebal |
| Candle untuk total R | Bentuk yang sudah dibaca user tiap hari. Isinya R berjalan dari harga asli, jadi geraknya wajar dan giveback kelihatan |
| Background kartu share bergaya sinematik | Diminta user. Kartu dipakai di luar aplikasi, di timeline yang ramai |
| Satu garis aktif di layar sentuh | Jari menutupi beberapa garis sekaligus. Dengan satu garis aktif, jari yang meleset tidak mengubah harga lain |
| Backtest dan MT5 keluar | Alat pribadi pemilik, pemain duel tidak membutuhkannya |
| Ronde yang bisa dimainkan di hero | Produknya dibuktikan langsung, tidak lewat klaim atau rating |
| Candle dan topeng 3D | Objek dari produk sendiri, pengganti hiasan 3D generik di referensi |
| Topeng di kartu duel | Kartu itu mengajak main, dan bentuk topengnya milik produk ini |
| Topeng di momen hasil | Ciri produk muncul saat emosinya paling tinggi |
| Tanpa sidebar | Tiga link tidak butuh 236 px |
