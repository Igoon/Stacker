# Stacker — Panduan Instalasi & Penggunaan

Stacker versi PWA (Progressive Web App). Berjalan penuh di browser, data
keuangan tersimpan **lokal di perangkat kamu** (SQLite + OPFS). Tanpa server,
tanpa akun, tanpa kirim data ke luar. Bisa dipasang seperti aplikasi biasa.

---

## 1. Syarat

- Buka lewat **HTTPS** atau **localhost**. `http://` biasa tidak jalan (OPFS
  butuh secure context).
- **Satu tab saja**. Tab kedua akan gagal buka database. Tutup tab lama dulu.
- **iOS/iPadOS 16.4+** (Safari). OPFS `FileSystemSyncAccessHandle` baru ada di
  versi itu; iOS lebih lama akan gagal buka database.
- Android: Chrome/Edge/Firefox versi 2023 ke atas.

---

## 2. Cara Install

### Android — Chrome (paling umum)

1. Buka URL aplikasi di Chrome.
2. Tunggu sebentar, muncul banner **"Tambahkan Stacker ke layar utama"**
   atau ikon **⊕ Install** di menu.
3. Kalau tidak muncul: ketuk menu **⋮ (tiga titik)** → **Tambahkan ke layar utama**
   (atau **Install app**).
4. Ketuk **Tambah / Install**. Ikon muncul di home screen.

### Android — Samsung Internet / Firefox

1. Buka URL.
2. Samsung Internet: menu **≡** → **Tambahkan ke layar utama**.
3. Firefox: menu **⋮** → **Install**.

### iPhone / iPad — Safari

1. Buka URL di **Safari** (wajib Safari; Chrome iOS tidak bisa install PWA).
2. Ketuk tombol **Bagikan (kotak + panah atas)**.
3. Gulir, pilih **Tambahkan ke Layar Utama (Add to Home Screen)**.
4. Ketuk **Tambah**. Ikon muncul di home screen.

Catatan iOS:
- **Pasang ke Home Screen**, jangan cuma dibiarkan di tab Safari. Data situs
  yang tak pernah dikunjungi 7 hari bisa dibersihkan Safari; app terpasang
  jauh lebih aman.
- **Share target tidak tersedia** di iOS (Safari belum mendukung Web Share
  Target). Salin teks notifikasi lalu tempel ke kolom chat.
- Unduhan **CSV/JSON** membuka lembar **Bagikan** → pilih **Simpan ke Files**.

### Desktop — Chrome / Edge

1. Buka URL.
2. Klik ikon **Install (⊞ dengan panah bawah)** di pojok kanan address bar.
3. Konfirmasi **Install**. Aplikasi terbuka di jendela sendiri.

### Aplikasi asli, bukan demo

Situs ini **aplikasi penuh**, bukan halaman demo. Semua perhitungan dan
penyimpanan dilakukan di perangkatmu — tidak ada server yang menyimpan data.
Transaksi yang kamu entri **nyata** dan langsung tersimpan.

### Tab browser vs aplikasi terinstall

Data disimpan **per origin** (untuk situs ini: `https://igoon.github.io`), bukan
per "instalasi". Jadi install PWA tidak menyalin/mengosongkan data. Perilakunya
beda per platform:

- **Android (Chrome) & Desktop (Chrome/Edge):** tab dan aplikasi terinstall
  memakai storage yang **sama**. Data yang kamu entri sebelum install tetap ada
  setelah dipasang, dan sebaliknya.
- **iPhone/iPad (Safari):** aplikasi Home Screen bisa punya storage **terpisah**
  dari tab Safari. Data di tab Safari belum tentu muncul di ikon terinstall.
  Sebaiknya **install dulu, baru masukkan data**, atau pindahkan lewat
| Auto-backup tidak jalan otomatis | Buka **Info â†’ Backup & penyimpanan** â†’ **Pilih folder auto-backup** sekali (izin folder bisa dicabut browser). Tombol **Backup ke folder sekarang** memaksa tulis. |
- Data terikat pada **browser + profil + perangkat** yang sama. Ganti
  browser/HP, pakai mode privat, atau hapus data situs = data kosong. Tidak ada
  sinkronisasi antar-perangkat; pakai Backup untuk pindah.
- Uninstall OS tidak selalu menghapus seluruh storage. Untuk bersih total,
  pakai **ℹ → Reset data → Hapus semua data** (lihat bagian 3).

> Pakai URL yang benar (case-sensitive, dengan akhiran `/`):
> `https://igoon.github.io/Stacker/`.

---

## 3. Cara Uninstall

Uninstall OS **tidak selalu** membersihkan semua jejak: cache Service Worker,
database OPFS, izin folder auto-backup (IndexedDB), dan kunci di localStorage
bisa tertinggal. Karena itu lakukan **Hapus semua data** dulu dari dalam app,
baru hapus ikonnya.

### Hapus semua data (disarankan)

1. **Info → Backup & penyimpanan** → **Backup JSON** dulu kalau data masih mau disimpan (wajib bila berencana
   pindah perangkat).
2. Buka **ℹ → Reset data**, lalu tombol **Hapus semua data (uninstall bersih)**.
3. Konfirmasi. Bila PIN aktif, masukkan PIN lewat keypad.
4. App menghapus transaksi + pengaturan, mengosongkan OPFS/IndexedDB/localStorage,
   membersihkan cache, lalu memuat ulang dalam keadaan bersih.

Setelah itu barulah hapus aplikasinya:

### Android

1. Tekan lama ikon aplikasi di home screen.
2. Pilih **Hapus / Uninstall** (atau seret ke **Hapus**).

### iPhone / iPad

1. Tekan lama ikon aplikasi.
2. Ketuk **Hapus Aplikasi (Remove App)** → **Hapus dari Layar Utama**.

### Desktop

1. Di jendela aplikasi, klik menu **⋮** (atau **⋯** di Edge).
2. Pilih **Uninstall Stacker** / **Hapus**.

> **Penting:** Tindakan ini permanen. Pastikan sudah **Backup JSON** (Info → Backup & penyimpanan) kalau data
> mau dipindah/disimpan.

---

## 4. Penggunaan Dasar

> **Catatan:** Stacker **tanpa login/logout**. Buka langsung pakai, tutup
> saja kalau selesai — data tersimpan otomatis di perangkat. PIN kunci layar
> **opsional** (lihat bagian 8).

### Alur pertama kali (dari nol)

1. Buka app (atau `https://igoon.github.io/Stacker/`).
2. Set saldo awal akun (opsional; akun default sudah ada: Cash, BSI, Jago,
   GoPay, OVO, DANA, ShopeePay, Flip):
   ```
   saldo awal bsi 5.000.000
   ```
3. Catat transaksi (kategori auto ditebak dari kata kunci; default kategori
   sudah siap — tidak perlu buat kategori dulu):
   ```
   makan siang 50rb
   gaji 5jt
   parkir 5rb sama kopi 18rb
   ```
4. Buat kategori custom kalau default kurang:
   ```
   kategori tambah keluar Jimpitan | jimpitan, infak
   ```
5. Transfer antar akun:
   ```
   transfer 100rb bsi ke gopay
   ```
6. Anggaran (peringatan otomatis 80% / tembus):
   ```
   anggaran Makanan 2jt
   ```
7. Cek laporan / grafik / export:
   ```
   laporan banding
   laporan arus kas 6
   grafik komposisi
   csv
   ```
8. Backup rutin: **Info → Backup & penyimpanan** → **Backup JSON** (file JSON).
9. Atur tampilan (opsional): **ℹ → Tema &amp; tampilan** → wallpaper preset atau foto sendiri.
10. Keluar: tidak ada logout. Tutup app/tab. Data aman di perangkat (OPFS).

### Contoh transaksi

Ketik di kolom chat, kirim. Contoh:

```
makan siang 50rb
gaji 5jt
parkir 5rb sama kopi 18rb      → 2 transaksi sekaligus
gopay makan 50rb                → akun di depan
kemarin makan 50rb              → tanggal relatif
3 september jajan 20rb          → tanggal
```

- Nominal: `50rb`, `1,5jt`, `50000`, `45.001.889`.
- Angka dalam kata: `makan lima ribu`.
- Arah otomatis ditebak: kata `terima/masuk/dapat/gaji/bunga` = **masuk**,
  lainnya = **keluar**.

Ketik `help` untuk daftar perintah lengkap.

### Bagikan dari app lain

Kalau Stacker sudah ter-install, menu **Bagikan** di app lain (SMS, WhatsApp,
notifikasi bank) memunculkan **Stacker**. Teks yang dibagikan otomatis masuk ke
kolom chat dan langsung dicatat — praktis untuk menyalin nominal dari notifikasi.

Parser lokal toleran salah ketik ringan (1 huruf, mis. `gojex` → `gojek`), jadi
sebagian besar pesan selesai tanpa AI.

---

## 5. Daftar Perintah

### Akun
```
akun                          → lihat akun + saldo
akun tambah seabank bank saldo 1jt
akun ubah seabank jadi bankjago → ganti nama akun
akun hapus seabank             → tx ikut pindah ke Cash
saldo awal bsi 45.001.889      → set saldo awal
sesuaikan bsi 100jt            → paksa saldo ke nilai nyata
ubah 1 akun bsi                → pindah transaksi #1 ke akun bsi
```

### Saldo
```
saldo                         → total + semua akun
saldo bsi                     → satu akun
```

### Transfer
```
transfer 100rb bsi ke gopay    → 2 baris (keluar bsi + masuk gopay)
transfer 100rb bsi ke gopay biaya 2,5rb  → + 1 baris biaya admin
```
Tanggal transfer ikut kebaca (`transfer ... kemarin`). Biaya admin dicatat
sebagai pengeluaran terpisah (kategori Lainnya) dari akun asal.


### Kategori
```
kategori                      → daftar kategori + kata kunci
kategori tambah Sosial | sosial, jimpitan, donasi   (default keduanya)
kategori tambah Sosial sosial jimpitan   (tanpa |, kata pertama = nama)
kategori tambah masuk Bunga | bunga, dividen
kategori tambah keluar Sedekah | sedekah, donasi
kategori sisi Sedekah keduanya
kategori kelompok Kos kebutuhan       → petakan 50/30/20 (kebutuhan / keinginan / masa-depan / auto)
kategori tambahkata Sedekah | infak
kategori hapuskata Sedekah | zakat
kategori ubah Sedekah | sedekah, donasi, zakat
kategori ubah Hiburan jadi HiburanX  → ganti nama (riwayat + anggaran ikut)
kategori hapus Sedekah         → hapus kategori (transaksi lama tetap, anggaran ikut hapus)
hapus kategori Sedekah         → sama dengan di atas
```
- Bentuk lain yang diterima: `tambah kategori ...`, `buat kategori ...`,
  `kategori baru ...`; pemisah boleh `|`, `:`, atau `=`.
- Tipe opsional: `masuk` / `keluar` / `keduanya`. Kalau tak ditulis, default
  **keduanya** (kata kunci berlaku untuk pemasukan & pengeluaran).
- Nama kategori **multi-kata** harus memakai pemisah, mis.
  `kategori tambah Rumah Tangga | rumah`.
- Kata kunci yang **bentrok** (sudah dipakai kategori lain, sama dengan perintah,
  atau alias) otomatis dilewati dan dilaporkan — sisanya tetap ditambahkan.
  `kategori ubah` juga menolak kalau **semua** kata kunci baru bentrok (agar
  daftar kata kunci tidak jadi kosong).
- Rename kategori ke kata perintah (mis. `saldo`) atau ke kata kunci/ nama
  kategori lain akan **ditolak**.

### Anggaran
```
anggaran                      → lihat semua anggaran
anggaran Makanan 2jt          → set anggaran bulanan
anggaran Makanan 500rb mingguan → set cap mingguan (Senin–Minggu)
anggaran rollover Makanan     → sisa periode lalu menambah/mengurangi limit
anggaran no-rollover Makanan  → matikan rollover
anggaran hapus Makanan        → hapus anggaran
```
Peringatan otomatis muncul saat pemakaian 80% dan saat tembus.

- **Rollover**: carry = batas − pemakaian periode sebelumnya (bulan kalender
  sebelumnya untuk anggaran bulanan, 7 hari sebelumnya untuk mingguan; bisa negatif).
  Limit efektif = `max(0, batas + carry)`, jadi kelebihan bulan lalu
  mengurangi jatah bulan ini.
- Periode anggaran per kategori: `bulanan` atau `mingguan`. Satu kategori
  hanya punya satu anggaran (tidak bisa bulanan + mingguan sekaligus).

### Laporan, grafik, export
```
laporan | laporan september | laporan gopay september
laporan tahunan [tahun]       → ringkasan setahun, banding antartahun, & cetak/PDF SPT
laporan banding [bulan]       → banding vs periode sebelumnya + top perubahan
laporan arus kas 6            → masuk/keluar/net 6 bulan terakhir
laporan arus kas gopay 6      → arus kas satu akun
laporan top 10 [bulan]        → 10 pengeluaran terbesar
laporan akun bsi [bulan]      → statement satu akun
grafik | grafik september | grafik gopay
grafik komposisi [bulan]      → donut pengeluaran per kategori (SVG)
grafik tren 6                 → bar masuk/keluar 6 bulan (SVG)
grafik tren gopay 6           → tren satu akun
csv | csv september | csv gopay
```
Grafik SVG dibuat lokal dari angka di perangkat — tanpa library, tanpa
mengirim data ke pihak ketiga. Transfer antar akun tidak dihitung sebagai
pengeluaran/pemasukan di laporan.

### Cari & lihat
```
cari kopi
cari jimpitan bsi
cari kopi september 50         → 50 = jumlah hasil
lihat 12                       → detail transaksi #12
```

### Utang & piutang
```
utang 100rb ke budi            → saya berutang ke budi
utang ke budi 100rb            → urutan nominal/nama bebas
piutang 50rb dari andi         → andi berutang ke saya
utang | piutang                → daftar + total sisa
bayar utang budi 50rb          → cicil / lunas otomatis
bayar piutang andi 50rb
utang hapus 3                  → hapus catatan utang #3
piutang hapus 4                → hapus catatan piutang #4
patungan makan 100rb @bsi dengan budi, andi  → bagi sama rata (otomatis buat piutang)
patungan makan 100rb @bsi budi 35rb, andi 25rb → split bebas (sisa = porsi saya)
```
Ledger utang/piutang **terpisah** dari saldo akun: mencatat utang tidak
mengubah saldo. Pembayaran mengalokasikan ke catatan tertua lebih dulu.

### Kelola transaksi
```
riwayat | riwayat 30           → transaksi terakhir
ubah 3 jadi 60rb               → ubah nominal
ubah 3 tanggal kemarin         → ubah tanggal
ubah 3 catatan makan siang     → ubah catatan
ubah 3 kategori Makanan        → ubah kategori
hapus 3                        → hapus #3
hapus 24 25                    → hapus beberapa (boleh #24)
ubah 24 25 kategori Makanan    → edit massal (kategori / akun / tag / hapustag, 1× undo)
kategori gabung A ke B         → gabung kategori & pindahkan transaksi
akun gabung A ke B             → gabung akun, saldo awal, & bersihkan transfer internal
duplikat                       → tinjau grup transaksi berpotensi duplikat
undo                           → batalkan aksi terakhir (maks 20 langkah)
alias                          → daftar alias
alias tf transfer              → buat/ubah alias (tf = transfer)
alias jk laporan top 10        → target boleh lebih dari satu kata
alias hapus tf                 → hapus alias
alias reset                    → hapus semua alias
berulang listrik 350rb tiap 5  → catat otomatis tiap bulan
berulang nonaktif 1            → jeda sementara
berulang aktif 1               → aktifkan lagi (jatuh tempo dikejar)
berulang ubah 1 400rb tiap 10  → ubah nominal/tanggal
berulang                       → daftar transaksi berulang
berulang hapus 1               → hentikan yang #1
reset transaksi                → hapus semua transaksi (saldo balik ke saldo awal)
```
> Reset lain (kategori / akun / semua) ada di menu **ℹ → Reset data**.
> `reset transaksi` juga bisa dibatalkan dengan `undo`.

> Perintah `redo` / `ulangi` mengulang aksi yang baru dibatalkan (maks 20).
> Tombol **Undo** dan **Redo** juga tersedia di toolbar.

### AI & lain
```
ai                            → statistik pemakaian AI
ai reset                      → reset hitungan harian AI
pin                           → status kunci (atur/ubah/hapus lewat ℹ)
backup                        → unduh backup JSON
backup kunci <kata sandi>     → backup terenkripsi (min 8 karakter)
versi                         → versi aplikasi
cls | clear | bersihkan       → bersihkan layar chat (bukan hapus data)
help                          → daftar perintah
```
> Di HP, ketuk tombol **↺ (Riwayat)** di samping kolom input untuk melihat dan
> memakai perintah sebelumnya; saat mengetik juga muncul **saran chip**. Di
> keyboard/desktop, **panah ↑/↓** memanggil perintah sebelumnya.

---

## 6. AI (Opsional, default mati)

Parser lokal sudah menangani mayoritas. AI hanya dipakai saat pesan ambigu.

1. Ketuk **ℹ → AI (opsional)**.
2. Pilih provider:
   - **Gemini** (default) — gratis pakai free tier. Isi API key.
   - **OpenAI-compatible** — Ollama / LM Studio **lokal**. Isi base URL +
     model + key (Ollama lokal tanpa key).
3. Ketuk **Simpan**.

Contoh base URL Ollama lokal: `http://localhost:11434/v1`, model `llama3.2`.

> CSP app hanya mengizinkan koneksi ke Gemini dan `localhost`/`127.0.0.1`.
> Base URL remote (Groq, OpenRouter, dsb.) akan diblokir browser. Pakai
> Ollama/LM Studio lokal supaya data tidak keluar perangkat.

> AI key tersimpan di perangkat kamu (tabel settings), tidak dibundel.
> Pakai Ollama lokal = data keuangan tidak keluar dari perangkat.

---

## 7. Tema & Tampilan

Tema mengubah warna seluruh UI (header, bubble, tombol, modal, tabel, chart).
Wallpaper mengikuti tema; gambar sendiri hanya mengganti latar chat.

Ketuk **ℹ → Tema & tampilan**.

- **Preset** — pilih salah satu kotak warna (Default, Teal, Hutan, Laut, Plum,
  Pasir, Malam, Rose). Langsung diterapkan.
- **Gambar sendiri** — pilih foto dari galeri. Gambar dikecilkan otomatis
  (maks 1280 px, JPEG) dan **disimpan di perangkat saja**, tidak dikirim ke
  mana pun.
- **Kegelapan lapisan** — geser slider supaya teks tetap kebaca di atas foto.
- **Kembalikan wallpaper tema** — balik ke tampilan default.
- **Samarkan saldo di header** — centang untuk menyembunyikan total saldo
  (tampil `Saldo: ••••`). **Default aktif** demi privasi; **ketuk pil saldo**
  untuk melihat sementara, dan otomatis tersamar lagi begitu app ditinggalkan.
  Berlaku juga di **ℹ → Ringkasan**.
- **Bunyi "ting" saat pengingat** — centang untuk bunyi singkat ketika pengingat
  (anggaran/berulang/backup) muncul. Dibuat lokal via Web Audio (tanpa file/aset);
  browser baru mengizinkan bunyi setelah satu interaksi pertama.
- **Getar saat mencatat/undo** — centang untuk haptic ringan (bila perangkat
  mendukung `navigator.vibrate`).

Tema dan wallpaper bersifat kosmetik: disimpan di penyimpanan browser (localStorage),
tidak ikut file backup, dan tidak mempengaruhi data transaksi.

---

## 8. PIN, Backup & Restore

### Kunci PIN (opsional)

```
pin                     → status kunci
```

- Atur/ubah/hapus PIN lewat **ℹ → Keamanan & PIN**. Tidak ada PIN yang diketik
  di chat.
- Keypad visual (1–9, 0, ⌫, ✓) dipakai untuk set/ubah/unlock. Tidak ada input
  password yang memunculkan keyboard OS.
- **Kunci otomatis** bisa diatur di **ℹ → Keamanan**: 30 dtk / 1 mnt / 2 mnt
  (default) / 5 mnt / 15 mnt / Nonaktif. Berlaku saat app dibiarkan tanpa
  aktivitas atau ditinggalkan. PIN tetap diminta saat app dibuka ulang.
- **Kunci sekarang**: tekan tombol gembok di header, pilih **Kunci sekarang**
  di menu ℹ, atau tekan **Shift+L** (saat PIN aktif) untuk langsung mengunci.
- **Buka cepat dengan sidik jari / Face ID** (opsional): aktifkan di
  **ℹ → Keamanan & PIN → Buka dengan sidik jari**. Saat layar kunci muncul,
  sidik jari ditawarkan lebih dulu; gagal/batal jatuh ke keypad PIN. Ini hanya
  gerbang tampilan (bukan enkripsi) — PIN tetap cadangan utama.
- **iPhone/iPad mode terpasang**: sidik jari nonaktif otomatis karena WebAuthn
  di iOS standalone dapat membuka konteks Safari yang penyimpanannya berbeda
  (data tampak kosong). Gunakan PIN di perangkat iOS.
- Salah PIN 5× → tunggu 30 detik sebelum bisa coba lagi.
- PIN **hanya mengunci tampilan**, bukan mengenkripsi database. Hash PIN
  (PBKDF2-SHA256, 120.000 iterasi + salt) disimpan lokal dan **tidak ikut
  file backup**.
- Lupa PIN? Data tetap ada di perangkat tapi tak bisa dibuka dari app ini.
  Pulihkan dengan **Info → Backup & penyimpanan → Restore dari file JSON** di perangkat lain (atau setelah
  instal ulang PWA).

### Backup & restore

- **Backup JSON (lengkap)** - unduh seluruh data jadi file JSON (Info → Backup & penyimpanan).
- **🔐** — backup terenkripsi; masukkan kata sandi (min. 8 karakter).
- **Restore dari file JSON** - unggah file JSON untuk kembalikan/pindah data. App menampilkan
  ringkasan isi file lalu minta konfirmasi; data sebelum restore bisa
  dikembalikan dengan `undo`.
- **Undo / Redo** - tombol pintas undo/redo (sama dengan mengetik `undo` / `redo`).
- `backup kunci <sandi>` di chat — backup **terenkripsi** (AES-GCM 256 +
  PBKDF2, minimal 8 karakter). Simpan kata sandinya; tanpa itu file tak bisa
  dibuka. Saat restore, app meminta kata sandi otomatis.

Catatan:
- **Hapus semua data** (ℹ → Reset data) menghapus seluruh data lokal + cache +
  PIN + izin folder auto-backup. Lakukan ini sebelum uninstall OS (lihat bagian 3).
- File backup **tidak memuat API key AI** (aman dibagikan). Key AI yang
  tersimpan di perangkat tetap dipakai setelah restore.
- `reset transaksi` otomatis mengunduh file `backup-pre-reset-*.json` sebelum
  menghapus. Simpan file itu - bisa di-restore lewat **Info → Backup & penyimpanan → Restore dari file JSON**.
- Hapus akun tidak menghapus transaksi: transaksinya dipindah ke akun **Cash**
  supaya total saldo tetap sama dengan jumlah saldo akun.
- Transaksi berulang (`berulang ...`) ikut tersimpan di file backup.

### Reset data

Aksi reset dilakukan lewat menu (bukan chat), supaya aman & gampang ditemukan:
**ℹ → Reset data**.

- **Periksa integritas data** — memeriksa masalah (transfer yatim, anggaran
  tanpa kategori, transaksi/berulang merujuk akun hilang) dan melaporkannya.
  Tidak mengubah apa pun.
- **Reset transaksi** — hapus semua transaksi; saldo balik ke saldo awal.
- **Reset kategori** — hapus semua kategori + anggaran (transaksi lama tetap).
- **Reset akun** — hapus semua akun + transaksinya; akun default dibuat ulang.
- **Reset semua** (pabrik) — transaksi+akun+kategori+anggaran+utang+berulang+
  pengaturan kembali ke kondisi awal.

Sebelum reset, app otomatis mengunduh `backup-pre-reset-*.json`. `Reset
transaksi/kategori/akun` bisa dibatalkan dengan `undo`; `Reset semua` tidak.
`Reset semua` minta konfirmasi kuat: masukkan **PIN** bila aktif, atau ketik
`RESET`. Perintah chat `reset transaksi` tetap tersedia sebagai pintasan.

### Penyimpanan permanen & auto-backup

Modal **ℹ** kini ringkas dengan grup: **Keuangan** (Ringkasan, Kategori, Akun,
Anggaran), **Pengaturan** (Keamanan & PIN, Backup & penyimpanan, Tema & tampilan, AI,
Reset data), dan **Lainnya** (Tentang). Detail penyimpanan ada di
**ℹ → Backup & penyimpanan**; info teknis build ada di **ℹ → Tentang**.

- **Penyimpanan permanen** — app meminta `navigator.storage.persist()` saat
  dibuka supaya browser tidak membersihkan data saat storage menipis. Status
  "ya/belum" tampil di **ℹ → Backup & penyimpanan**; kalau "belum", tetap backup rutin.
- **Pemakaian storage** — perkiraan ruang terpakai vs kuota.
- **Auto-backup folder** (Chrome/Edge/Android) — pilih folder sekali; app
  menulis `stacker-auto-YYYY-MM-DD.json` otomatis saat dibuka (sekali per hari)
  dan saat tombol **Backup ke folder sekarang**. Tidak ada data yang dikirim
  ke internet. File ditulis plaintext JSON — kalau perlu terenkripsi, pakai
  `backup kunci <sandi>` manual. Retensi file backup diatur di
  **ℹ → Backup & penyimpanan** (10–100 file terbaru).
- **Izin folder** - browser bisa meminta izin ulang setelah app ditutup; folder
  tetap tersimpan. Gunakan **Izinkan folder tersimpan** (bukan memilih folder
  baru). Untuk mengganti folder: **Matikan auto-backup** lalu pilih lagi.
- **Pengingat** — saat dibuka, chat menampilkan notice untuk: belum pernah
  backup / backup ≥ 14 hari, **anggaran hampir (≥80%) atau tembus**, dan
  **transaksi berulang** yang baru dicatat.
- **Bar "Versi baru tersedia"** — saat service worker memperbarui cache, app
  menampilkan tombol **Muat ulang** (tidak auto-reload supaya ketikan tak hilang).
- **Info teknis** — **ℹ → Tentang** menampilkan commit SHA build, hash
  bundle SHA-256, host AI yang boleh dihubungi, status "data lokal",
  **"Dipakai sejak … (N hari)"**, mode (terinstall/browser), plus nama app,
  pembuat (Igoon / I Go On), lisensi Apache-2.0, dan tautan kode sumber.

### Kategori, Akun, Anggaran & Ringkasan (lewat menu)

- **ℹ → Kategori** — daftar kategori (nama, sisi, kata kunci). Tambah/ubah lewat
  form (nama + sisi + kata kunci), hapus dengan tombol. Validasi bentrok otomatis
  (sama seperti perintah chat).
- **ℹ → Akun** — daftar akun (nama, tipe, saldo). Form tambah (nama boleh
  **multi-kata** + tipe + saldo awal). Aksi per baris: **Ubah nama**,
  **Sesuaikan** (paksa saldo ke nilai nyata), **Hapus**.
- **ℹ → Anggaran** — daftar anggaran dengan **bar progres** (hijau <80%, kuning
  ≥80%, merah tembus), sisa/tembus, serta form set/ubah (kategori, batas,
  periode bulanan/mingguan, rollover) dan hapus.
- **ℹ → Ringkasan** — dashboard bulan berjalan: saldo total, masuk/keluar/net
  bulan ini, top pengeluaran, donut komposisi, dan saldo per akun.

Saat belum ada transaksi, muncul **chip contoh** di atas kolom chat ("makan
siang 50rb", "gaji 5jt", …) — ketuk untuk mengisi kolom.

### Integrasi OS (bila didukung)

- **App Shortcuts** — tekan lama ikon PWA → **Catat cepat / Ringkasan / Cari**.
- **Badge ikon** — angka muncul saat ada anggaran tembus atau transaksi berulang
  jatuh tempo (hilang saat tak ada alert).
- **Pasang aplikasi** — bila browser menawarkan, muncul baris di
  **ℹ → Pengaturan**.
- Semua bersifat lokal; bila API tak didukung, fitur otomatis tidak muncul
  (tidak menggangu). Getar tidak tersedia di iOS Safari.

### Verifikasi keamanan (30 detik)

1. DevTools → **Network** → muat ulang: semua request harus same-origin
   (kecuali Gemini kalau AI dinyalakan).
2. Matikan internet → app tetap jalan dan data tetap ada.
3. DevTools → **Application → Storage**: hanya OPFS/IndexedDB/localStorage
   origin ini.
4. Bandingkan **Hash bundle SHA-256** di **ℹ** dengan release notes.

Batas jujur: PIN hanya mengunci tampilan (bukan enkripsi database), dan
service worker bisa memperbarui kode saat rilis baru. Detail model ancaman di
[`SECURITY.md`](SECURITY.md).

### Transaksi berulang

```
berulang                       → daftar
berulang listrik 350rb tiap 5  → otomatis tiap tgl 5
berulang bsi sewa 1,5jt tiap 1 → dengan akun
berulang hapus 2               → hentikan
```

Dicatat otomatis saat app dibuka (dan saat cek saldo). Idempotent — tak akan
dobel di bulan yang sama, dan bulan yang terlewat akan diisi saat app dibuka
lagi. Tanggal dibatasi 1–28 supaya aman di bulan pendek.

Lakukan backup rutin, terutama di iOS (storage bisa kena *eviction*).

---

## 9. Troubleshooting

| Masalah | Solusi |
|---|---|
| Tab kedua error buka database | `opfs-sahpool` = satu tab. Tutup tab lain. |
| iOS < 16.4 gagal buka database | OPFS belum didukung. Update iOS ke 16.4+ atau pakai Android/desktop. |
| Menu "Bagikan ke Stacker" tak ada | Share target hanya Android/ChromeOS/desktop Chrome. Di iOS salin-tempel teks. |
| Tidak bisa install (banner tak muncul) | Pastikan HTTPS/localhost. Chrome butuh icon 192 & 512 (sudah ada). |
| iOS tak muncul "Add to Home Screen" | Pakai Safari, bukan Chrome. |
| Data hilang setelah lama | Restore dari file backup. |
| Muncul bar "Versi baru tersedia" | Ketuk **Muat ulang** untuk memakai versi terbaru (data tidak hilang). |
| Tombol auto-backup folder tak ada | File System Access API hanya Chrome/Edge/Android. Di iOS/Safari pakai **Backup JSON** (Info â†’ Backup & penyimpanan). |
| Auto-backup tidak jalan otomatis | Buka **Info â†’ Backup & penyimpanan** â†’ **Pilih folder auto-backup** sekali (izin folder bisa dicabut browser). Tombol **Backup ke folder sekarang** memaksa tulis. |
| AI tidak aktif | Provider Gemini butuh key. Provider OpenAI butuh base URL. |
| AI OpenAI remote (Groq/OpenRouter) gagal | CSP hanya mengizinkan Gemini + `localhost`/`127.0.0.1`. Pakai Ollama/LM Studio lokal. |

---

## 10. Build & Host Sendiri

```sh
cd mobile
npm install
npm run icons      # regenerate ikon PNG (opsional, sudah dicommit)
npm run build      # hasil di dist/
```

Host folder `dist/` di host statis (Netlify, Vercel, GitHub Pages, dsb.).
Manifest + service worker sudah disertakan. Tidak perlu header COOP/COEP
(karena memakai VFS `opfs-sahpool`).
