# Changelog

Semua perubahan penting Stacker (mobile). Format berbasis [SemVer](https://semver.org/);
versi MAJOR relatif terhadap jalur desktop.

## [2.53.3]
- **Umpan balik satu aksi**: transaksi biasa & transfer menampilkan toast singkat (`Transaksi tercatat` / `Transfer tercatat`) di samping kartu chat + haptic; koreksi berjejak disederhanakan menjadi satu bubble `Koreksi tercatat di bulan berjalan.` + kartu transaksi `Koreksi` + toast `Koreksi tercatat` (detail audit tetap di `tutup riwayat`).
- **Tes & dokumen**: smoke 116 (assert toast koreksi); e2e 101 (toast transaksi & koreksi); Guide Book, presentasi, dan versi dokumen v2.53.3.

## [2.53.2]
- **Perintah rekonsiliasi**: `rekonsiliasi <akun> <nominal>` sebagai alias `sesuaikan`/`betulkan`, masuk daftar perintah resmi sehingga tidak lagi berisiko tercatat sebagai transaksi biasa.
- **Bantuan terbaru**: `help` memuat seksi **Rekonsiliasi saldo** serta perintah tutup buku (`tutup`, `tutup ... konfirmasi`, `koreksi #ID`, `buka ... konfirmasi`, `tutup riwayat`, tahunan arsip/roll-forward). Guide Book & presentasi v2.53.2.
- **Tes**: smoke 116 (assert `rekonsiliasi`), e2e 101 (seksi bantuan & dokumen v2.53.2).

## [2.53.1]
- **Tutup buku: validasi & label**: bulan berjalan/masa depan ditolak; pratinjau membedakan arus periode, saldo historis per akhir bulan, dan saldo dompet saat ini; pengingat bulan lalu belum ditutup muncul sekali per bulan; `tutup riwayat` + tabel `period_audit`.
- **Koreksi berjejak & buka aman**: `koreksi #12 jadi 200rb` / `koreksi #12 hapus` membuat entri kategori Koreksi di bulan berjalan + audit tanpa mengubah tx terkunci; `buka YYYY-MM` kini pratinjau dan `buka YYYY-MM konfirmasi` membuka + audit; audit ikut backup/restore/reset.
- **Skor & Data Matang**: bulan selesai harus ≥5 tx pengeluaran hidup di ≥3 hari berbeda; Data Matang butuh ≥15 tx + bulan valid; rata-rata dana darurat mengabaikan bulan tipis.
- **Perbaikan UI & tes**: panel backup langsung ter-update setelah ekspor; nominal kartu transaksi dirender ulang dari jumlah terbaru setelah edit. Smoke 116, e2e 101; dokumen v2.53.1.

## [2.53.0]
- **Tutup buku bulanan (soft close)**: tabel `period_locks`; `tutup 2026-11` / `tutup bulan lalu` menampilkan pratinjau rekonsiliasi + validasi duplikat, berulang, rollover anggaran, integritas, saldo, dan skor; `tutup 2026-11 konfirmasi` mengunci. Catat/ubah/hapus transaksi bertanggal periode terkunci ditolak; `buka 2026-11` untuk revisi; undo dikosongkan saat kunci.
- **Tutup buku tahunan & arsip**: tabel `annual_snapshots`; `tutup 2026` = mode arsip (12 bulan terkunci, snapshot, backup JSON otomatis, transaksi tetap), `tutup 2026 arsip` = roll-forward (backup + snapshot, saldo akhir dipindah ke dasar berikutnya, transaksi tahun dibersihkan; laporan tahunan memakai snapshot). Backup/restore & reset mencakup tabel baru; UI mengunduh backup otomatis.
- **Tes & dokumen**: smoke 116 (kunci, proteksi, buka, arsip, roll-forward, fallback tahunan, reset ditolak); e2e 98 (tutup bulanan/tahunan + dokumen v2.53.0); Guide Book, presentasi, dan bantuan diperbarui.

## [2.52.44]
- **Presentasi: kontra-pemasukan dijelaskan (public/presentasi.html)**: slide Kategori menyebut `pengembalian honor 1jt`/`tunjangan dikembalikan 1jt` mengurangi Gaji neto & saldo tanpa menjadi pengeluaran/anggaran/heatmap; salinan desktop disinkronkan.
- **Guide Book: catatan zakat eksplisit**: rekap zakat hanya menghitung transaksi Zakat/Sedekah, tidak menghitung dasar pemasukan; kalkulator memakai nominal manual sehingga kontra honor tidak mengubah rekap.
- **Tes & dokumen**: e2e 96 (uji dokumen kontra & catatan zakat v2.52.44); temuan review v2.52.43 ditutup.

## [2.52.43]
- **Pengembalian Honor = kontra-pemasukan (db.ts, parser.ts, analytics.ts)**: kategori default baru; `pengembalian honor`/`koreksi honor`/`tunjangan dikembalikan` dikenali keluar khusus; mengurangi Gaji neto, bukan pengeluaran, anggaran, skor, atau heatmap; saldo tetap terpotong.
- **Grafik & laporan**: `ringkasRange` & `dailySeries` memisahkan kontra; `grafik`, Ringkasan, laporan bulanan/tahunan, alokasi, arus kas, langganan, tag konsisten; Gaji negatif ditandai pengurang tanpa NaN; migrasi DB lama idempoten.
- **Tes & dokumen**: smoke 113, e2e 95; Guide Book & presentasi v2.52.43.

## [2.52.42]
- **Tunjangan dikenali sebagai Gaji (db.ts, parser.ts)**: keyword `tunjangan` masuk Gaji + arah pemasukan; frasa `tunjangan transport/makan/...` ikut Gaji; `tunjangan hari raya` ke THR & Bonus.
- **Migrasi DB lama**: menambah keyword tunjangan ke kategori Gaji & THR & Bonus yang ada tanpa duplikasi; Guide Book & tes diperbarui.
- **Tes**: smoke 112 (parsing tunjangan, frasa, THR, migrasi); e2e 94 (input tunjangan -> Gaji pemasukan); dokumen v2.52.42.

## [2.52.41]
- **Guide Book: heatmap tahunan (public/guidebook.html, public/guide/heatmap-tahunan.webp)**: screenshot contoh `grafik heatmap` di bab 10, entri referensi perintah, dan FAQ kalender bulanan vs heatmap tahunan.
- **Dokumen & tes**: Gambar 10.2 lazy-loaded dengan alt/caption; e2e jumlah gambar panduan 4 & termuat; versi dokumen 2.52.41.

## [2.52.40]
- **Heatmap tahunan di chat (`grafik heatmap [tahun]`)**: SVG ala GitHub, 5 level coral, ringkasan total/hari aktif/tertinggi + Top 3 hari.
- **Data tahunan (analytics.ts, chart.ts)**: `heatmapYear()` berbagi agregasi harian dengan kalender Ringkasan; transfer & Masa Depan dikecualikan.
- **Tes**: smoke 366 sel kabisat + tahun kosong + format invalid; e2e perintah heatmap tahunan; help & Guide Book diperbarui. Dokumen v2.52.40.

## [2.52.39]
- **Rolling number saldo header (src/main.ts)**: angka saldo bergulir 320 ms saat transaksi/undo/redo mengubah total atau saat sensor saldo dibuka; animasi diganti mulus bila ada perubahan cepat.
- **Privasi & aksesibilitas**: tersamar langsung tanpa angka di DOM; aria-hidden selama animasi; prefers-reduced-motion langsung final.
- **Tes**: e2e rolling selesai, sensor tidak membocorkan angka, reduced-motion final; Guide Book diperbarui. Dokumen v2.52.39.

## [2.52.38]
- **Kalender heatmap di Ringkasan**: grid bulanan pengeluaran hidup, 5 level coral, ketuk tanggal untuk detail, hari ini outline, empty state.
- **Data harian worker (analytics.ts)**: `dashboardData` menyertakan `dailySpending` (keluar tanpa transfer & Masa Depan, total, jumlah transaksi, kategori teratas) bulan terpilih.
- **Tes**: smoke dailySpending + e2e kalender (level, detail, total, empty state, navigasi bulan); Guide Book diperbarui. Dokumen v2.52.38.

## [2.52.37]
- **Bab Setup awal dua jalur (public/guidebook.html)**: format Jalur utama (Menu) vs Jalur cepat (Chat) untuk akun/saldo awal, kategori, dan backup; PIN/tema ditandai khusus menu.
- **Komponen dual-path**: kartu jalur utama/jalur cepat, tombol salin, catatan hasil/validasi/audit/undo bersama, responsif mobile; sub-bab jadi 4.4 PIN & 4.5 Backup.
- **Tes**: e2e struktur dual-path (3 dual, 7 kartu, 4 utama) + mobile tanpa overflow; dokumen v2.52.37. Tanpa perubahan data.

## [2.52.36]
- **Hero Guide Book (public/guidebook.html, style)**: mockup HP berisi screenshot layar utama + pratinjau parse di samping judul/CTA (desktop) dan di bawah CTA (mobile); loading eager + fetchpriority high.
- **Responsif & aksesibilitas**: max-height 340px di mobile, alt deskriptif, bingkai mengikuti tema, tanpa overflow; dokumen diselaraskan v2.52.36.
- **Tes**: e2e gambar hero termuat + layout mobile tanpa overflow; gambar/logo/diagram tetap. Tanpa perubahan data.

## [2.52.35]
- **Visual Guide Book**: logo resmi Stacker, diagram alur lokal-first, 3 screenshot UI terkini WebP (parse preview, Ringkasan/Kesehatan, Zakat).
- **Aksesibilitas & ukuran**: alt text, figcaption, bingkai mengikuti tema, diagram responsif; gambar 41–47 KB, logo SVG 4,6 KB.
- **Tes**: e2e logo & 3 gambar termuat + diagram 4 node; dokumen v2.52.35. Tanpa perubahan data.

## [2.52.34]
- **Buku Panduan Stacker (public/guidebook.html)**: panduan web mandiri 14 bab — setup, transaksi pertama, explorer, referensi, FAQ; TOC mobile/desktop, checklist progres, salin, tema, cetak/PDF.
- **Akses dari aplikasi & presentasi (index.html, style.css, presentasi.html)**: menu Info > Buku panduan (tab baru) + tautan di cover presentasi; dokumen v2.52.34.
- **Tes**: e2e halaman panduan (14 bab, TOC, checklist, salin, mobile) + tautan menu. Tanpa perubahan data.

## [2.52.33]
- **Presentasi diperbarui (public/presentasi.html, Presentasi-Stacker)**: v2.52.33; panduan 23 slide + deck ringkas 12 slide (Desktop/Stacker-Presentasi.html ikut disinkronkan).
- **Konten baru**: slide Kesehatan finansial, Zakat/Sedekah/THR & rekap 12 bulan, pengalaman/aksesibilitas; quick actions, preview, tema, motion.
- **Tanpa perubahan kode aplikasi.**

## [2.52.32]
- **Skor arus kas pakai pemasukan rutin (analytics.ts)**: THR/bonus di luar skor & disebut di detail; jika belum ada pemasukan rutin, pakai total dengan catatan.
- **Laporan tahunan rutin vs THR/Bonus (analytics.ts, bot.ts, main.ts)**: field windfall & masukRutin; kartu tahunan Pemasukan Rutin + THR/Bonus; perintah ikut menampilkan.
- **Tes**: smoke & e2e skor arus kas tidak berubah oleh THR + kartu laporan tahunan. Tanpa perubahan data.

## [2.52.31]
- **Proyeksi net rutin (analytics.ts, main.ts)**: THR/bonus tidak lagi masuk proyeksi bulanan; kartu jadi "Proyeksi net rutin"; total Masuk tetap aktual.
- **Alokasi 50/30/20 pakai pemasukan rutin (analytics.ts, bot.ts, main.ts)**: target & persentase dari pemasukan rutin; THR/bonus terpisah di luar alokasi; fallback ke total bila rutin nol.
- **Tes**: smoke & e2e alokasi/proyeksi dengan THR/bonus; regresi alokasi tanpa windfall tetap. Tanpa perubahan data.

## [2.52.30]
- **Rekap zakat kosong konsisten (src/bot.ts)**: `zakat rekap <tahun>` selalu mencetak 12 baris Jan–Des `Rp0` termasuk saat belum ada transaksi; catatan "Belum ada transaksi" tetap menyertai.
- **Tes**: smoke & e2e tahun kosong 12 baris Jan–Des `Rp0`; regresi rekap berdata tetap. Tanpa perubahan data.

## [2.52.29]
- **Rekap zakat 12 bulan (main.ts, bot.ts, style.css)**: panel & perintah menampilkan Jan–Des; bulan kosong jadi baris `Rp0`, bukan dihilangkan.
- **Regresi grafik 47% (smoke.ts)**: bar Tagihan 47% diuji 4 penuh + 1 setengah = 4,5 sel; catatan penguji 5 sel tidak sesuai kode.
- **Tes**: e2e 12 baris & baris nol; smoke bar 47%. Tanpa perubahan data.

## [2.52.28]
- **Rekap tahunan (analytics.ts, bot.ts, worker.ts)**: `zakat` / `zakat 2026` / `zakat rekap 2026`; hanya transaksi keluar Zakat/Sedekah, rincian per bulan.
- **Kalkulator 2,5% (bot.ts, main.ts)**: `zakat hitung 10jt` = Rp250.000; input nominal di panel; estimasi tanpa nisab/haul & tidak mencatat transaksi.
- **Panel Zakat & rekap (index.html, main.ts, style.css)**: menu Info > Zakat & rekap; navigasi tahun, kartu ringkasan, rincian bulan, kalkulator.
- **Tes**: smoke rekap 2024 (hanya keluar) + kalkulator; e2e panel, navigasi tahun, kalkulator. Tanpa perubahan data.

## [2.52.27]
- **Kategori Zakat, Sedekah, THR & Bonus (src/db.ts)**: default baru + migrasi satu kali untuk DB lama; keyword thr/bonus dipindah dari Gaji agar tak ambigu.
- **Zakat tidak mendistorsi (analytics.ts)**: zakat/sedekah/infak masuk kelompok Masa Depan, tidak dihitung pengeluaran hidup; tanpa anggaran otomatis.
- **THR/Bonus dipisah dari rutin (analytics.ts, main.ts)**: rata-rata net rutin 3 bln mengecualikan THR/bonus; kartu THR/Bonus terpisah di Ringkasan.
- **Tes**: smoke migrasi + parsing zakat/sedekah/THR + regresi alokasi/arus kas; e2e kategori & kartu THR/Bonus. Tanpa perubahan skema.

## [2.52.26]
- **Grafik batang kategori (src/chart.ts)**: panjang bar kini dihitung dari total pengeluaran/pemasukan (bukan kategori terbesar), 10 sel dengan setengah blok (resolusi 5%); bar dan persentase sejajar.
- **Tes**: smoke memastikan 50/30/20% menghasilkan bar 5/3/2 sel dari 10. Tanpa perubahan data.

## [2.52.25]
- **Kontras teks sekunder & badge (themes.ts, chart.ts, style.css)**: token muted diperkuat, label grafik diperjelas; diuji min 4,5:1 di permukaan utama.
- **Warna semantik konsisten (main.ts, style.css)**: hijau = Masuk/Net positif/sehat, coral = Keluar/Net negatif/lewat batas, amber = Data Awal/Belum diatur.
- **Overlay wallpaper kustom (index.html, main.ts)**: slider 35–75% (default 45%), nilai lama di-clamp, disimpan lokal; aktif hanya untuk gambar sendiri.
- **Gerakan proporsional (style.css)**: panel/panic 150–220 ms, prefers-reduced-motion mematikan animasi, animasi baris berulang diringankan.
- **Tes**: kontras token, slider overlay, warna semantik, dan reduced-motion. Tanpa perubahan data.

## [2.52.24]
- **Gerbang Data Matang jujur (analytics.ts)**: wajib 1 bulan pengeluaran selesai; 15 transaksi bulan berjalan tetap Data Awal + checklist.
- **Tanpa skor 100 dari data kosong**: utang tanpa catatan tidak dinilai 100; komponen kosong dikecualikan; Data Awal menarik skor 50% ke netral.
- **Cakupan cadangan satu sumber (analytics.ts)**: memakai emergencyFund().coverage; jika modul darurat belum bisa hitung, kartu bilang butuh data bulan selesai.
- **Bobot efektif transparan (main.ts, bot.ts)**: tiap pilar menampilkan bobot efektif (total 100%) + total bobot aktif; perintah skor ikut.
- **Tes**: regresi gerbang bulan selesai, skor tidak 100, dan keselarasan cakupan cadangan. Tanpa perubahan data.

## [2.52.23]
- **Skor adil saat data kosong (analytics.ts, main.ts)**: belum cukup data = Menunggu Data tanpa angka + checklist; Data Awal (estimasi) lalu Data Matang.
- **Empat pilar berbobot**: Arus kas 35%, Anggaran 25%, Utang & piutang 20%, Cadangan & target 20%; bobot komponen kosong dialihkan proporsional.
- **Kartu Ringkasan baru (main.ts, style.css)**: badge kesiapan, donut skor/tier, ringkasan otomatis, pilar bisa diketuk, satu langkah berikutnya.
- **Label skor baru**: Sangat Sehat (80+), Sehat (60-79), Perlu Perhatian (40-59), Waspada (<40), Menunggu Data.
- **Tes**: smoke & e2e kesiapan data, redistribusi bobot, dan pilar interaktif. Tanpa perubahan data.

## [2.52.22]
- **Quick actions satu baris (index.html, src/style.css)**: pil Kunci jadi ikon gembok; semua tombol utama muat sebaris di layar 360px.
- **Kembali dari Cari/Ringkasan (src/main.ts)**: dari quick actions "Kembali" langsung menutup panel ke chat; dari menu Info tetap kembali ke panel Info.
- **Toast di atas baris sekunder**: pemicu `cls` ("Layar dibersihkan.") diuji tetap di atas baris Cari/Target/Berulang yang terbuka.
- **Tes**: e2e baris utama satu baris (Kunci + Undo), asal buka Cari/Ringkasan, dan posisi toast.
- **Tanpa perubahan data.**

## [2.52.21]
- **Quick actions disederhanakan (index.html, src/main.ts)**: baris utama Dashboard/Saldo/Transfer + tombol "⋯ Lainnya".
- **Baris sekunder**: Cari/Target/Berulang dibuka-tutup lewat Lainnya dan menutup otomatis setelah dipilih.
- **Toast & scroll**: posisi toast memperhitungkan baris sekunder; toggle menyesuaikan scroll bila di dasar.
- **Tes**: e2e layout tombol Lainnya dan alur Cari.
- **Tanpa perubahan data.**

## [2.52.20]
- **Preview parse lokal (src/bot.ts, src/worker.ts, src/main.ts)**: bar pratinjau di atas input menampilkan nominal, arah, kategori, dan akun tanpa AI.
- **Peringatan pratinjau**: multi-transaksi, transfer/patungan/split, dan confidence rendah ditandai kuning sebelum Enter.
- **Tes**: e2e preview tunggal, multi, dan perintah berisiko.
- **Tanpa perubahan data.**

## [2.52.19]
- **Strip status proteksi (index.html, src/main.ts, src/style.css)**: chip status PIN, auto-backup, backup terakhir, dan penyimpanan permanen di Info.
- **Kalibrasi pengingat backup (src/worker.ts)**: belum pernah backup diingatkan setelah 5 transaksi; diulang hanya jika +5 transaksi atau 7 hari; tunda 72 jam.
- **Tes**: e2e ambang pengingat backup dan strip status.
- **Tanpa perubahan data.**

## [2.52.18]
- **Toast edit dihapus (src/main.ts)**: simpan edit transaksi hanya menampilkan bubble jejak `Transaksi #id diubah: ...` (tanpa toast ganda).
- **Tes**: e2e memastikan toast tersembunyi setelah simpan edit.
- **Tanpa perubahan data.**

## [2.52.17]
- **Sheet tertutup setelah aksi Dana Darurat (src/main.ts)**: tombol Aktifkan/Isi/Target dari Ringkasan menutup sheet Info/Ringkasan sehingga bubble chat langsung terlihat; toast duplikat dihapus.
- **Edit transaksi berjejak (src/main.ts)**: simpan edit menambah bubble bot "Transaksi #id diubah: ..." berisi ringkasan perubahan.
- **Undo/redo memperbarui kartu (src/bot.ts, src/main.ts)**: transaksi yang nilainya berubah dikembalikan sebagai `updatedTxs` dan kartu di chat di-render ulang.
- **Tes**: e2e sheet tertutup, bubble edit, dan kartu terbarui setelah undo.
- **Tanpa perubahan data.**

## [2.52.16]
- **Dana darurat: goal lama aman (src/bot.ts)**: `darurat aktif` tidak menimpa target goal yang sudah ada; target hanya dihitung ulang lewat `darurat target N`.
- **Validasi & nol (src/bot.ts, src/main.ts, src/bot/analytics.ts)**: target 0/di luar 1-24 ditolak; Rp0 tidak diklaim tercapai; skor buffer memakai dana darurat saat aktif.
- **Jejak audit tombol (src/main.ts)**: tombol Aktifkan/Isi/Target di Ringkasan menambah bubble perintah+balasan ke chat.
- **Tunda backup presisi (src/main.ts, src/worker.ts)**: disimpan sebagai timestamp; tunda lama berbasis tanggal kedaluwarsa saat hari itu mulai.
- **Tes**: e2e goal lama tidak tertimpa, validasi target, jejak tombol, tunda kedaluwarsa.
- **Tanpa perubahan data.**

## [2.52.15]
- **Dana darurat tracker (src/bot/analytics.ts, src/main.ts)**: kartu Ringkasan menghitung cakupan bulan dari rata-rata pengeluaran hidup 3 bulan selesai; tombol Aktifkan/Isi/Target.
- **Perintah `darurat` (src/bot.ts, src/bot/help.ts)**: status, aktif, dan target bulan; memakai goal "Dana Darurat" yang ada atau membuat baru.
- **Tes**: e2e aktif/isi/dashboard dana darurat.
- **Tanpa perubahan data.**

## [2.52.14]
- **Error folder manusiawi (src/main.ts)**: gagal memilih folder kini memakai kalimat jelas + fallback Backup JSON manual; detail teknis hanya di console.
- **Status backup jujur (src/db.ts, src/worker.ts)**: metadata lokal tak ditimpa restore, `exported_at` diadopsi bila lebih baru, dan hitungan transaksi baru memakai timestamp presisi.
- **Penyimpanan permanen (index.html, src/main.ts)**: tombol "Minta penyimpanan permanen" + status aktif/nonaktif dan penjelasan.
- **Tes**: smoke metadata backup/stamp; e2e tombol penyimpanan.
- **Tanpa perubahan data.**

## [2.52.13]
- **Ringkasan redo tersimpan (src/bot.ts)**: bubble redo menyertakan "Dipulihkan: ..." sehingga detail transaksi tetap terbaca setelah reload.
- **Redo berulang menampilkan bubble (src/bot.ts, src/main.ts)**: redo aturan berulang memunculkan bubble "Berulang #id ..." yang tersimpan; undo berikutnya menghapusnya.
- **Tes**: e2e redo + reload dan redo berulang + undo.
- **Tanpa perubahan data.**

## [2.52.12]
- **Redo menampilkan kartu (src/bot.ts, src/main.ts)**: transaksi yang dipulihkan redo ikut dirender sebagai bubble + kartu konfirmasi.
- **Undo berulang sinkron (src/bot.ts, src/main.ts)**: undo mengembalikan id aturan berulang yang terhapus; UI menghapus bubble "Berulang #id ..." dari layar dan riwayat.
- **Tes**: e2e redo menampilkan kartu dan undo berulang membersihkan bubble lintas reload.
- **Tanpa perubahan data.**

## [2.52.11]
- **Undo selektif (src/bot.ts, src/main.ts)**: undo mengembalikan id transaksi yang benar-benar hilang; UI hanya menghapus bubble itu, tidak semua kartu.
- **Sinkron riwayat (src/main.ts)**: bubble punya `msgId`; entri riwayat ikut dihapus saat bubble transaksi dihapus, jadi tidak muncul lagi setelah reload.
- **Tes**: e2e kopi tetap ada saat transfer di-undo dan bubble transfer hilang permanen setelah reload.
- **Tanpa perubahan data.**

## [2.52.10]
- **Notis tidak lagi menumpuk (src/main.ts)**: notis otomatis tidak disimpan ke riwayat chat, salinan lama dibersihkan saat load, dan notis ganda dalam satu sesi dilewati.
- **Tes**: e2e salinan notis lama dibuang dan notis jatuh tempo tetap satu setelah dua reload.
- **Tanpa perubahan data.**

## [2.52.9]
- **Auto-scroll deterministik (src/main.ts, src/style.css)**: bubble baru jump instan ke dasar dan `overflow-anchor` dimatikan, jadi bar Undo tidak lagi menyisakan kartu terpotong.
- **Layout anti-overlap (src/style.css)**: header, baris pintasan, dan footer tidak menyusut; area chat di-clip sendiri agar tidak menimpa nav.
- **Tes**: e2e memastikan dasar bubble tidak melewati tepi atas baris pintasan.
- **Tanpa perubahan data.**

## [2.52.8]
- **Auto-scroll lebih andal (src/main.ts)**: chat kembali ke dasar setelah layout berubah (bar Undo muncul) atau viewport berubah (keyboard), selama user memang sedang di dasar.
- **Tes**: e2e kartu tinggi + bar Undo muncul dan reload di pesan terakhir.
- **Tanpa perubahan data.**

## [2.52.7]
- **Toast tidak menumpuk bubble (src/main.ts)**: saat toast tampil, dasar chat diberi ruang setinggi toast dan scroll ke bawah bila perlu; ruang dilepas saat toast hilang.
- **Reload selalu di pesan terakhir (src/main.ts)**: pemulihan riwayat memakai scroll instan + koreksi ulang setelah layout, menimpa pemulihan posisi scroll bawaan browser.
- **Tes**: e2e toast vs bubble terakhir dan reload 8 pesan membuka di dasar.
- **Tanpa perubahan data.**

## [2.52.6]
- **Tunda backup tahan reload (src/main.ts)**: "Nanti" menyimpan tunda 3 hari di localStorage secara sinkron, jadi pengingat tetap diam walau setting DB belum tersimpan atau terhapus undo.
- **UI bawah (src/style.css, src/main.ts)**: bar Undo tidak lagi menutupi chat; baris pintasan membungkus sehingga Target/Berulang terlihat; toast diposisikan di atas nav.
- **Wording (src/bot.ts)**: "(bisa undo 1× lagi)" diganti "Sisa 1 langkah undo." (redo serupa).
- **version.json (scripts/gen-sw-preache.mjs)**: catatan dipotong di batas kalimat/kata (limit 200), tidak putus di tengah kalimat.
- **Tes**: e2e tunda lokal lintas undo+reload, serta layout nav/undo/toast.
- **Tanpa perubahan data.**

## [2.52.5]
- **Navigasi network-first (public/sw.js)**: saat online app shell diambil dari jaringan lalu cache diperbarui, sehingga versi terbaru langsung tampil tanpa sempat merender versi lama. Offline tetap memakai cache; aset tetap stale-while-revalidate.
- **Tanpa perubahan data.**

## [2.52.4]
- **Undo/restore diperbaiki (src/db.ts)**: snapshot import kini menghapus `transactions` & `recurring` sebelum `accounts`. Sebelumnya undo gagal `SQLITE_CONSTRAINT_FOREIGNKEY` bila ada transaksi berulang yang terikat akun (regresi 2.52.3).
- **Riwayat chat bertahan setelah reload (src/main.ts)**: bubble teks & grafik disimpan lokal (maks 60 entri), dipulihkan setelah app siap/PIN dibuka. Kartu transaksi & tombol file tidak disimpan. `cls` dan hapus semua data ikut membersihkan riwayat.
- **Ringkasan awal tanpa hitungan basi (src/main.ts)**: kartu ringkasan tidak lagi menampilkan jumlah transaksi statis yang tak ikut berubah sampai reload.
- **version.json (scripts/gen-sw-preache.mjs)**: catatan rilis dipotong di batas kata, tidak lagi terputus di tengah kata.
- **Tes**: smoke + e2e undo dengan transaksi berulang berakun, persist chat, dan `cls`.
- **Tanpa perubahan data.**

## [2.52.3]
- **Saldo akun konsisten (src/db.ts, src/bot.ts)**: transaksi berulang selalu terikat ke dompet (default Cash bila akun tidak disebut), dan baris lama tanpa akun otomatis diikat ke Cash saat app dibuka atau setelah restore backup. Rincian **Saldo akun** kini selalu sama dengan total saldo.
- **UI (src/style.css, src/main.ts)**: tombol **Ubah nama** tidak lagi terlipat dua baris; pilihan akun pada form berulang diberi label **"(Default: Cash)"**.
- **Bantuan (src/bot/help.ts, src/main.ts)**: `help` dipecah per seksi jadi beberapa bubble agar tidak rapat.
- **Pengingat backup (src/main.ts, src/worker.ts)**: tombol **Nanti** menunda pengingat 3 hari (tersimpan lokal, tidak ikut backup), jadi tidak muncul lagi tiap reload.

## [2.52.2]
- **Gembok dipindah ke baris pintasan (index.html, src/main.ts, src/style.css)**: tombol **Kunci** kini berada di awal baris cepat (sebelum Dashboard) saat PIN aktif, ditandai warna aksen. Header kembali ringkas (hanya saldo & menu). Menu **Kunci sekarang** dan **Shift+L** tetap ada.
- **E2E**: selector gembok disesuaikan ke #quickLock. 
- **Tanpa perubahan data.**

## [2.52.1]
- **Perbaikan visibilitas gembok (src/main.ts)**: tombol gembok kini langsung muncul/hilang mengikuti status PIN setiap kali data disegarkan, tanpa harus membuka menu Keamanan lebih dulu. Baris **Kunci sekarang** di menu juga ikut.
- **E2E**: memastikan gembok tersembunyi sebelum PIN aktif dan tampil tepat setelah PIN diaktifkan.
- **Tanpa perubahan data.**

## [2.52.0]
- **Menghapus buka dengan sidik jari/Face ID (src/biometric.ts dihapus, index.html, src/main.ts, src/style.css)**: WebAuthn tidak andal untuk PWA berpenyimpanan lokal — di Android/iOS, dialog sidik jari dapat membuka konteks browser lain dengan penyimpanan terpisah sehingga data tampak kosong. Fitur dihentikan total.
- **Kunci manual dipertahankan**: tombol gembok di header, baris **Kunci sekarang** di menu, pintasan **Shift+L**, dan kunci otomatis. PIN tetap menjadi satu-satunya kunci.
- **Pembersihan**: kredensial biometrik lama (stacker-bio-cred, stacker-bio-on) dihapus otomatis saat app dibuka.
- **Tanpa perubahan data.**

## [2.51.3]
- **Perbaikan regresi biometrik**: kembalikan `residentKey` ke `preferred` (kredensial discoverable). Setelan `discouraged` membuat kredensial non-resident yang pada sebagian perangkat dirutekan ke konteks browser lain sehingga data tampak kosong.
- **iOS mode terpasang (standalone)**: biometrik otomatis dinonaktifkan dan pesan jelas ditampilkan, karena WebAuthn di iOS standalone dapat membuka konteks Safari (penyimpanan berbeda). PIN tetap jalur utama.
- **Tanpa perubahan data.**

## [2.51.2]
- **Gembok header diperkecil (src/style.css)**: ukuran visual 36px (ikon 17px) dengan area sentuh tetap 44px agar tidak mendominasi baris header.
- **Menu Kunci sekarang (index.html, src/main.ts)**: baris `Kunci sekarang` di menu ☰ (muncul hanya saat PIN aktif) sebagai jalur yang mudah ditemukan; ikon monokrom konsisten dengan chevron.
- **Tanpa perubahan data.**

## [2.51.1]
- **Kredensial biometrik tidak "discoverable" (`src/biometric.ts`)**: `residentKey: "discouraged"` + `requireResidentKey: false` agar OS tidak menawarkan kredensial Stacker di konteks/browser lain (yang memiliki penyimpanan berbeda). Verifikasi tetap via `allowCredentials` di origin sendiri.
- **Peringatan konteks (`index.html`, `src/style.css`)**: di Keamanan dijelaskan agar mendaftar dari aplikasi yang sama dengan data; bila sistem membuka browser lain, datanya berbeda.
- **Tanpa perubahan skema**.

## [2.51.0]
- **Kunci cepat manual (`index.html`, `src/main.ts`, `src/style.css`)**: tombol gembok di header (hanya saat PIN aktif) dan pintasan **Shift+L** langsung mengunci tanpa menunggu kunci otomatis. Tidak memicu sidik jari otomatis—layar tetap terkunci sampai pengguna memilih buka.
- **Buka cepat dengan sidik jari/Face ID (`src/biometric.ts`, `index.html`, `src/main.ts`, `src/style.css`)**: WebAuthn platform authenticator sebagai jalur cepat membuka layar kunci. Aktifkan di **Keamanan & PIN** (hanya jika perangkat mendukung). PIN tetap wajib sebagai cadangan; gagal/batal jatuh ke keypad.
- **Keamanan tetap jujur**: biometrik hanya gerbang UI (data tetap plaintext di OPFS), dijelaskan di catatan; credential id disimpan lokal dan tidak ikut backup.
- **E2E**: tes kunci manual (tombol & Shift+L) dan baris biometrik tersembunyi tanpa authenticator.

## [2.50.2]
- **Target sentuh mobile 44px (`src/style.css`)**: pil saldo, tombol menu, chip cepat, tombol Undo/Redo, kolom input, tombol aksi bubble, dan tombol modal dinaikkan ke tinggi minimal 44px sesuai panduan aksesibilitas sentuh.
- **Tombol edit/hapus kartu transaksi**: tetap ringkas 34px secara visual, tetapi area sentuhnya diperluas efektif ke 44px lewat lapisan `::before` (klik di tepi tetap kena).
- **Tanpa perubahan data/fungsi** — hanya penyempurnaan ukuran & kenyamanan sentuh.

## [2.50.1]
- **Ikon mata di Ringkasan (`src/main.ts`, `src/style.css`)**: kartu **Saldo total** dan **Net worth** kini menampilkan ikon mata sejajar label, bisa diketuk/Enter untuk lihat-samar (satu status dengan header). Kartu yang bisa diketuk diberi fokus & `aria-label`.
- **Header saldo dirapikan**: saat tersamar, baris kedua menjadi `•••• bulan ini`; ikon mata dicoret tampil penuh (tidak lagi pudar).

## [2.50.0]
- **Header saldo lebih jelas (`index.html`, `src/main.ts`, `src/style.css`)**: ikon mata (buka/tutup) menggantikan teks samaran, `aria-pressed` untuk pembaca layar, dan baris kedua kini menampilkan **perubahan bersih bulan ini** (mis. "↑ 5jt bulan ini") dengan arah panah naik/turun.
- **Pengingat backup bisa langsung ditindak (`src/main.ts`, `src/style.css`)**: bubble pengingat backup kini punya tombol **Backup sekarang** dan **Nanti**; "Backup sekarang" langsung mengunduh JSON, menandai backup, lalu menyegarkan status. Tombol hilang setelah dipakai.
- **Test diperbarui**: E2E pengingat backup memeriksa keberadaan kedua tombol.

## [2.49.2]
- **Menghapus tren skor 6 bulan**: blok "Tren skor 6 bulan" di Ringkasan dan perintah `skor tren`/`skor riwayat` dihilangkan. Skor kesehatan tetap tersedia per bulan lewat `skor [bulan]` dan judul Ringkasan.
- **Tanpa perubahan skema data**.

## [2.49.1]
- **Menarik kembali fitur proyeksi arus kas**: perintah `proyeksi`/`ramalan` dan blok proyeksi di Ringkasan dihapus. Kode sama dengan 2.48.1; nomor versi dinaikkan agar pengguna yang sempat memakai 2.49.0 tetap menerima pembaruan (auto-update hanya untuk versi lebih baru).
- **Tanpa perubahan skema data**: backup dari 2.49.0 tetap dapat dipulihkan; tidak ada migrasi.

## [2.48.1]
- **Skor kesehatan per periode (`src/bot/analytics.ts`, `src/bot.ts`, `src/main.ts`)**: `computeHealth(period)` mengikuti bulan yang dipilih; judul Ringkasan menampilkan periode (mis. "September 2026") dan perintah `skor [bulan]` menerima argumen (mis. `skor september`, `skor 2026-01`).
- **Tanpa pemasukan tidak lagi default 50**: faktor rasio tabungan diberi bobot 0 dan skor dihitung ulang dari bobot tersisa, sehingga skor tidak melonjak turun di awal bulan.
- **Tren skor 6 bulan (`src/bot/analytics.ts`, `src/main.ts`, `src/bot.ts`)**: blok "Tren skor 6 bulan" di Ringkasan (label, skor, bar) dan perintah `skor tren` / `skor riwayat`.
- **Akurasi bulan lampau (`src/db.ts`, `src/bot/analytics.ts`)**: dana darurat memakai saldo akhir bulan terpilih (`saldoAsOf`), konsistensi memakai hari aktif bulan itu (`activeDaysBetween`); UI memberi catatan "kondisi saat ini" vs "sampai akhir bulan terpilih".
- **Anggaran bulanan historis**: `budgetOverview`/`budgetCarry` menerima periode opsional agar kepatuhan anggaran bulan lampau memakai jendela bulan tersebut (anggaran mingguan tetap untuk bulan berjalan).

## [2.48.0]
- **Laporan Tahunan & Perbandingan Antartahun (`src/bot/analytics.ts`, `src/bot.ts`, `src/worker.ts`)**: perintah `laporan tahunan [tahun]` dan modal **Laporan Tahunan (Siap SPT)** di **Ringkasan** menampilkan total pemasukan, pengeluaran, selisih, kelompok Masa Depan, Net Worth, perbandingan persentase vs tahun sebelumnya, rekap 12 bulan, dan rincian per kategori.
- **Cetak / Simpan PDF Siap SPT (`index.html`, `src/style.css`, `src/main.ts`)**: tombol **Cetak / Simpan PDF** berbasis `@media print` & `window.print()` menghasilkan dokumen bersih siap arsip/SPT di Android, iOS, maupun desktop tanpa menambah library eksternal.
- **Sinkronisasi `GUIDE.md` & `help`**: melengkapi panduan dengan perintah edit massal (`ubah 24 25 ...`), gabung kategori/akun, `duplikat`, `patungan` (sama rata & split bebas), dan `laporan tahunan`.

## [2.47.0]
- **Patungan / Split Bill (`src/bot.ts`, `src/commands.ts`, `src/bot/help.ts`, `index.html`, `src/main.ts`)**: mendukung dua model pembagian sekaligus—**sama rata** (`patungan makan 100rb @bsi dengan budi, andi`) dan **split bebas** (`patungan makan 100rb @bsi budi 35rb, andi 25rb`, sisa otomatis jadi porsi sendiri)—serta modal **Patungan (Split Bill)** di menu **Utang/Piutang**. Seluruh transaksi pengeluaran + piutang teman dicatat atomik dalam 1 langkah `undo`.
- **Pengingat jatuh tempo saat aplikasi dibuka (`src/worker.ts`)**: menampilkan notifikasi ringkas sekali per sesi untuk tagihan berulang yang jatuh tempo dalam **1–3 hari ke depan** dan target tabungan dengan tempo **≤ 30 hari** (100% andal di PWA & iOS tanpa push server).

## [2.46.1]
- **Penyederhanaan struktur menu ☰ (`index.html`, `src/main.ts`, `e2e/app.spec.ts`)**: menu dikelompokkan lebih ringkas menjadi **Keuangan** (Akun, Kategori), **Perencanaan** (Anggaran, Target, Berulang), **Kewajiban** (Utang/Piutang, Langganan), **Pengaturan** (Keamanan & PIN, Backup & Penyimpanan, Tema & Tampilan, AI), dan **Informasi** (Tentang).
- **Reset data dipindah ke dalam Backup & Penyimpanan**: mendorong pengguna melihat opsi backup sebelum mereset data; tombol **Kembali** di Reset data kini kembali ke Backup & Penyimpanan.
- **Halaman Tentang disatukan**: tombol **Periksa pembaruan** dan **Pasang aplikasi** kini berada di dalam modal **Tentang** bersama info versi, build, dan lisensi.

## [2.46.0]
- **Edit massal transaksi & 1 langkah undo (`src/db.ts`, `src/bot.ts`, `src/worker.ts`, `index.html`, `src/main.ts`, `src/style.css`)**: mode pilih banyak (checkbox + **Pilih semua**) di modal **Cari transaksi** dengan bar aksi massal (**Kategori**, **Akun**, **#Tag**, **Hapus**) lengkap dengan pratinjau konfirmasi, plus perintah chat multi-ID (`ubah 24 25 kategori Makanan`, `ubah 24 25 akun bsi`, `ubah 24 25 tag #liburan`, `ubah 24 25 hapustag #liburan`). Seluruh operasi berjalan atomik dalam 1 transaksi DB dan dapat dibatalkan dengan 1 langkah `undo`.
- **Gabung kategori & akun**: perintah `kategori gabung <sumber> ke <tujuan>` dan `akun gabung <sumber> ke <tujuan>` serta tombol **Gabung** di menu **Kategori** dan **Akun**. Penggabungan akun otomatis menjumlahkan `saldo_awal`, membersihkan transfer internal antar keduanya, memindahkan transaksi/berulang, dan menghapus akun sumber secara atomik.
- **Tinjau duplikat**: deteksi grup transaksi identik (`tanggal`, `nominal`, `akun`, `catatan`) lewat tombol **Tinjau duplikat** di modal **Cari** dan perintah `duplikat` tanpa menghapus otomatis.

## [2.45.1]
- **Istilah "Kebutuhan • Keinginan • Masa Depan" (`index.html`, `src/main.ts`, `src/bot.ts`, `src/bot/help.ts`, `README.md`, `GUIDE.md`)**: memperjelas label kelompok 20% menjadi **Masa Depan** (mencakup tabungan, investasi, dana darurat, dan pelunasan utang) di UI, Dashboard, dan perintah `alokasi`. Perintah `kategori kelompok` kini menerima `masa-depan`, `masa depan`, `masadepan`, `future`, maupun `tabungan`/`savings` sambil menjaga kompatibilitas penuh dengan data & backup lama.

## [2.45.0]
- **Verifikasi file backup tanpa menimpa data (`src/db.ts`, `src/worker.ts`, `index.html`, `src/main.ts`)**: tombol baru **Verifikasi file backup** di **☰ → Backup & penyimpanan** memeriksa struktur JSON maupun `.enc.json` terenkripsi serta menampilkan jumlah transaksi, akun, kategori, anggaran, target, dan rentang tanggal tanpa mengubah database aktif.
- **Pengingat backup bertingkat (7 & 30 hari) + jumlah transaksi baru**: menampilkan pengingat lembut setelah 7 hari, peringatan tegas setelah 30 hari, serta jumlah transaksi baru sejak `last_backup_at` baik di notifikasi maupun di panel Backup & penyimpanan.
- **Pemicu pintar & panduan iOS**: menawarkan backup JSON otomatis setelah impor CSV berhasil, serta memperjelas panduan iPhone/iPad (pasang ke Home Screen + bagikan backup ke Files/iCloud Drive via Share Sheet).

## [2.44.0]
- **Pemetaan kelompok 50/30/20 per kategori (`src/db.ts`, `src/bot/analytics.ts`, `src/bot.ts`, `index.html`, `src/main.ts`)**: kolom baru `kelompok` (`kebutuhan` / `keinginan` / `tabungan` / otomatis) di tabel `categories` dengan migrasi skema aman, pilihan **Kelompok (50/30/20)** di form **☰ → Kategori**, dan perintah chat `kategori kelompok <nama> <kebutuhan|keinginan|tabungan|auto>`.
- **Tabungan tercatat vs sisa belum dialokasikan**: Alokasi 50/30/20 kini menghitung `Tabungan` dari kategori berkelompok `tabungan` yang benar-benar dicatat, dan menampilkan `Belum dialokasikan` secara terpisah.
- **Kompatibel penuh dengan backup/restore & skor kesehatan**: `kelompok` ikut disimpan di backup JSON (backup lama otomatis jatuh ke mode otomatis), serta kategori `tabungan` kustom otomatis dikecualikan dari pengeluaran hidup di **Skor Kesehatan Finansial**.

## [2.43.4]
- **Peringatan tanggal tidak valid & masa depan (`src/dates.ts`, `src/parser.ts`, `src/bot.ts`, `src/smoke.ts`)**: `extractDate()` kini mendeteksi tanggal kalender yang tidak valid (mis. `2026-02-30`, `30 februari`, `tgl 32`) maupun tanggal di masa depan dan menampilkan peringatan eksplisit di balasan bot, sekaligus membersihkan token tanggal tak valid agar angkanya tidak salah terbaca sebagai nominal.

## [2.43.3]
- **Penguatan Import CSV (`src/csv.ts`, `src/bot.ts`, `src/db.ts`, `src/main.ts`)**: validasi tanggal kalender ketat (tidak lagi mengganti tanggal tak valid menjadi hari ini), lewati baris `Transfer` agar tak terpecah jadi transaksi biasa, eksekusi atomik dalam satu transaksi DB (`withTransaction`), dan deteksi duplikat otomatis.
- **Keamanan PIN, Kripto & Backup (`src/pin.ts`, `src/crypto.ts`, `src/db.ts`)**: *rate-limit* percobaan PIN salah langsung di sisi worker (5× salah → jeda 30 detik), peningkatan iterasi PBKDF2 (`BACKUP_ITER = 600.000`, `PIN_ITER = 310.000`, tetap kompatibel dengan data lama), kecualikan `ai_base_url`/`ai_model` dari file backup, serta validasi struktur tabel & transaksi sebelum `importAll()`.
- **Efisiensi AI & Konsistensi Regex Bot (`src/ai.ts`, `src/bot.ts`)**: kuota harian AI hanya bertambah setelah panggilan API berhasil, batas ukuran cache AI (`CACHE_MAX = 200`), dan batas kata `(?![a-zA-Z])` pada 7 pola satuan `k` di perintah `transfer biaya`, `anggaran`, `utang`/`piutang`, `bayar`, dan `target`.

## [2.43.2]
- **Akurasi analitik & skor kesehatan (`src/bot/analytics.ts`)**: proyeksi bulan kini hanya aktif untuk bulan berjalan mulai hari ke-3 (mencegah lonjakan 30× di tanggal 1), kategori `Tabungan`/`Investasi` dikecualikan dari pengeluaran saat menghitung rasio tabungan, dana darurat & `avg3Net` memakai rata-rata bulan selesai, skor konsistensi adil bagi pengguna baru (`first_use_at`), ringkasan hari ini memakai `searchTx` tanpa menghitung ganda transfer, dan `budgetOverview()`/`budgetWarn()` tidak lagi menghitung `carry` dua kali.
- **Validasi & efisiensi worker (`src/worker.ts`, `src/main.ts`)**: `state()` lebih ringan (single `budgetOverview()`, `runRecurringWithUndo()` hanya bila jatuh tempo, `budgetNoticeShown` diset sekali), validasi URL/model/key pada `setai`, batas `limit` pencarian (1–500), validasi format tanggal ISO di `markbackup` & `setfirstuse`, serta peringatan UI bila filter nominal tak terbaca atau ekspor CSV terpotong di 10.000 baris.
- **Sinkronisasi versi, privasi & aksesibilitas (`src/version.ts`, `index.html`)**: `APP_VERSION` kini langsung membaca `package.json`, klarifikasi pengiriman teks saat AI aktif di dialog **Tentang**, atribut `role="dialog" aria-modal="true"` di semua modal, serta `autocomplete="new-password"` pada kolom sandi.

## [2.43.1]
- **Perbaikan akurasi parser (`src/parser.ts`)**: batas kata untuk satuan `k`/`rb`/`jt` (`5 kopi` dan `10 kg` tidak lagi terbaca ribuan), buang tanda baca penutup angka (`50.000.`), kenali pemisah ribuan sebelum dikali satuan (`1.500rb` → `1.500.000`), abaikan nomor HP/rekening diawali `0`, dan batas atas nominal aman (maks 1 triliun) beserta uji unit baru.
- **Penguatan keamanan & ketahanan worker (`src/worker.ts`)**: status kunci `unlocked` di sisi worker saat PIN aktif, cegah `pinset` menimpa PIN yang sudah ada, status `wiped` setelah hapus total, balasan eksplisit untuk pesan tak dikenal, serta *fallback* `onmessage` dan pesan ramah saat boot gagal (mis. dua tab terbuka).
- **Perbaikan Service Worker (`public/sw.js`)**: tangani galat `cache.put()` secara aman dan kembalikan `Response.error()` bila cache kosong dan jaringan mati.

## [2.43.0]
- **Tema 3D Glass (`Glass Light` & `Glass Dark`)**: menggantikan tema *Langit* dengan sepasang tema *glassmorphism* modern lengkap dengan *specular border*, bayangan lembut, dan `backdrop-filter` selektif pada elemen statis/melayang (scroll chat tetap ringan 60fps).
- **Tema Otomatis kini berganti antara `Glass Light` & `Glass Dark`**: otomatis memakai *Glass Light* saat siang (06:00–18:00) dan *Glass Dark* saat malam, serta migrasi otomatis dari pengaturan `sky` lama ke `glass-light`.

## [2.42.0]
- **Autocomplete `#tag` saat mengetik**: ketik `#` di kolom chat untuk memunculkan saran tag yang pernah dipakai (seperti `@akun`) sehingga input di HP lebih cepat dan bebas typo.
- **Filter & Export CSV per `#tag` di modal Cari**: dropdown **Tag (#)** baru di modal **Cari transaksi** memungkinkan filter, edit/hapus cepat, dan export CSV khusus satu tag.
- **Sinkronisasi penuh E2E Playwright (`e2e/app.spec.ts`)**: seluruh tes disesuaikan dengan modal kustom `#confirmModal` dan `#promptModal` serta dilengkapi uji otomatis untuk autocomplete dan filter `#tag`.

## [2.41.1]
- **Perombakan mekanisme update PWA berbasis *build hash***: `version.json` kini menyertakan *build hash* unik per build dan `sw.js` melaporkan build aktif (`GET_CACHE`), sehingga perbaikan di nomor versi yang sama tetap terdeteksi otomatis.
- **Tombol *Periksa pembaruan* lebih andal**: bila server sudah punya versi/build baru tetapi Service Worker tertahan cache, sistem menyegarkan cache *app shell* secara aman (database transaksi di OPFS tetap 100% utuh) lalu memuat ulang.
- **Info build & contoh `#tag` di `help`**: menampilkan *build hash* ringkas di **☰ → Tentang** serta menambahkan contoh `#tag` di bagian atas `help` (`Catat transaksi`).

## [2.41.0]
- **Dukungan `#tag` lintas kategori**: tambahkan `#tag` pada catatan transaksi (mis. `makan 50rb #liburan`, `tiket 200rb #liburan`), lalu ketik `tag` untuk melihat daftar tag atau `tag #liburan` untuk rekap total dan rincian per kategori.
- **Import transaksi dari CSV**: tombol baru di **☰ → Backup & penyimpanan → Import transaksi dari CSV** mendukung file CSV ekspor Stacker maupun spreadsheet (pemisah koma/titik koma, otomatis melewati baris ringkasan `selisih`, dan bisa dibatalkan lewat `undo`).
- **Uji otomatis tambahan (`src/smoke.ts`)**: pengujian lengkap untuk `#tag` lintas kategori dan `importCsvWithUndo`.

## [2.40.0]
- **Modularisasi kode inti**: memecah `src/main.ts` dan `src/bot.ts` menjadi modul terfokus (`src/ui/icons.ts`, `src/ui/format.ts`, `src/ui/sound.ts`, `src/ui/dialogs.ts`, `src/bot/help.ts`, `src/bot/analytics.ts`) tanpa mengubah perilaku publik agar lebih bersih, ringan dirawat, dan aman dikembangkan.

## [2.39.0]
- **Modal konfirmasi kustom (`#confirmModal`)**: menggantikan seluruh `window.confirm()` bawaan browser (hapus transaksi/kategori/akun/anggaran/berulang/utang/target, reset data, dan restore) agar 100% konsisten dengan tema aktif.
- **Chip filter tanggal cepat di Cari**: tombol satu ketukan **Hari ini**, **Minggu ini**, dan **Bulan ini** langsung mengisi rentang tanggal dan menjalankan pencarian.
- **Pintasan `Enter` di modal Ubah transaksi**: tekan `Enter` pada kolom nominal, tanggal, atau catatan untuk langsung menyimpan perubahan.
- **Tambahan uji otomatis (`src/smoke.ts`)**: mencakup deteksi duplikat transaksi, parameter bulan di `dashboardData`, serta sinkronisasi `@akun` pada `bayar utang` dan `target isi`.

## [2.38.2]
- **Pembaruan teks `help` & petunjuk menu**: menambahkan keterangan autocomplete `@akun`, opsi `[@akun]` pada `bayar utang/piutang` dan `target isi`, serta menyelaraskan ikon petunjuk menu dari `ℹ →` menjadi `☰ →` di seluruh pesan bot dan notifikasi UI.

## [2.38.1]
- **Kartu transaksi 2 baris yang lebih ringkas & informatif**: menampilkan **catatan** sebagai judul utama (atau kategori jika tanpa catatan) serta **kategori, akun, tanggal ringkas** (*Hari ini*, *Kemarin*, atau *22 Nov*), dan `#id` dalam satu baris bawah bersama tombol ikon kompak **Ubah (`✎`)** dan **Hapus (`✕`)**.

## [2.37.0]
- **Cari transaksi interaktif**: tombol **Ubah** dan **Hapus** langsung pada setiap hasil pencarian.
- **Modal input kustom**: menggantikan seluruh `window.prompt()` bawaan browser (ubah nama akun, sesuaikan saldo, ubah berulang, bayar utang, isi target) agar konsisten dengan tema aktif.
- **Sinkron saldo akun untuk Utang & Target**: opsi centang *Sekalian potong/tambah saldo akun* saat membayar utang/piutang atau mengisi target (juga mendukung `@akun` lewat chat).
- **3 transaksi terakhir saat app dibuka**: langsung menampilkan 3 transaksi terbaru di layar awal agar mudah dicek/diubah.
- **Bar akses cepat lebih efektif**: mengganti tombol duplikat dengan `📊 Dashboard`, `🔍 Cari`, `Saldo`, `Transfer`, `Target`, dan `Berulang`.
- **Edit transaksi cepat**: tombol **Ubah** langsung di kartu transaksi pada chat untuk mengedit nominal, tanggal, kategori, akun, dan catatan tanpa mengetik perintah.
- **Navigasi bulan di Dashboard**: tombol `<` dan `>` di Ringkasan untuk melihat grafik, alokasi, dan pengeluaran bulan-bulan sebelumnya.
- **Export CSV langsung dari UI**: tombol **Export CSV** di modal **Cari transaksi** (sesuai filter aktif) dan di **Backup & penyimpanan** (semua transaksi).
- **Autocomplete `@akun`**: ketik `@` di kolom chat untuk memunculkan saran nama akun secara otomatis.
- **Peringatan transaksi duplikat**: deteksi transaksi identik dalam 2 menit terakhir dengan pengingat cepat untuk `undo` jika tidak sengaja dobel.
- **Header 1 baris + Undo/Redo melayang**: header lebih ringkas dengan tombol menu `☰` sejajar pil saldo; tombol **Undo/Redo** kini muncul otomatis sebagai pil melayang hanya saat ada riwayat aksi yang bisa dibatalkan/diulangi.
- **Optimasi UI & perbaikan bug**: akses cepat **Dashboard** & **Cari** di bar bawah, form filter Cari 2 kolom yang lebih ringkas, pembeda warna kartu pemasukan/pengeluaran, *backdrop click* penutup modal, animasi halus, serta perbaikan bug slider wallpaper, format Rupiah negatif, sinkronisasi header dari modal, tema terang, dan notifikasi transaksi berulang saat boot.

## [2.35.0]
- **Tema "Otomatis"**: opsi tema baru — otomatis memakai tema terang (**Langit**)
  pada siang hari dan **Default** (gelap) pada malam hari. Dicek ulang tiap menit
  dan saat app kembali dibuka.
- **Hapus opsi "Samarkan nominal transaksi di chat"** dari **Tema & tampilan**;
  nominal transaksi kini selalu ditampilkan di chat.

## [2.34.0]
- **Panic blur otomatis saat menganggur**: selain saat app ditinggal, layar ikut
  disamarkan bila tak ada aktivitas (mengatasi OS yang menangkap snapshot sebelum
  event). Durasi diatur di **Tema & tampilan** (30 dtk / 1 / 2 / 5 mnt, atau
  nonaktif). Ketuk layar untuk kembali normal.

## [2.33.0]
- **Skor kesehatan finansial (0–100)**: kartu gauge di Ringkasan + perintah
  `skor`. Menilai rasio tabungan (30%), kepatuhan anggaran (20%), beban utang
  (20%), dana darurat (15%), dan konsistensi mencatat (15%), plus satu saran
  perbaikan. Rule-based, lokal, tanpa AI.
- **Panic blur**: layar otomatis **disamarkan (blur)** saat app ditinggal/pindah
  dan normal lagi saat dibuka. Toggle di **Tema & tampilan** (default aktif).

## [2.32.0]
- **Ikon kategori bisa dicustom**: di **Info › Kategori** ada pilihan **Ikon**
  (makanan, transportasi, belanja, tagihan, kesehatan, hiburan, gaji, tabungan,
  investasi, transfer, atau "otomatis dari nama"). Ikon tampil di daftar
  kategori dan kartu transaksi; ikut backup/restore. Perintah chat:
  `kategori ikon <nama> <ikon|auto>`.

## [2.31.1]
- **Update lebih mulus**: saat auto-update muncul toast **"Memperbarui ke vX…"**
  sebelum reload (tak lagi reload senyap). Perbandingan versi kini **semver**
  (hanya update bila benar-benar lebih baru), waktu tunggu auto lebih singkat,
  dan panel **Tentang** menampilkan **versi server + status**
  ("terbaru"/"update tersedia").

## [2.31.0]
- **Ikon kategori SVG** di kartu transaksi (makanan, transportasi, belanja,
  tagihan, kesehatan, hiburan, gaji, tabungan, investasi, transfer; fallback
  ikon tag). Ikut warna tema — lebih cepat dikenali daripada awalan huruf.
- **Update otomatis saat dibuka**: jika server punya versi lebih baru, app
  memeriksa & menerapkan Service Worker baru otomatis (sekali per versi), tak
  lagi bergantung pada banner. Tombol **Info › Periksa pembaruan** tetap ada.

## [2.30.1]
- **Kartu transaksi dirapikan**: hilangkan **duplikasi akun** (akun tak lagi
  diulang di judul "Tercatat"), tambah **ikon awalan kategori**, dan susun baris
  ala bank (ikon · kategori · nominal; lalu akun · #id). Rapi di tema gelap &
  terang.

## [2.30.0]
- **Kartu transaksi di chat**: tiap transaksi kini tampil sebagai **kartu** rapi
  (nominal, badge kategori, akun · #id, tombol hapus) — lebih mudah dibaca.
- **Chip perintah cepat** di atas kolom input: Ringkasan, Alokasi, Target,
  Berulang, sekali ketuk.

## [2.29.0]
- **Tema terang "Langit"** (biru seperti mockup): palet terang dengan aksen biru,
  di samping tema gelap. Default tetap **gelap** (privasi). Sekaligus merapikan
  warna teks bubble user, toolbar, chips, dan tombol riwayat agar terbaca di tema
  terang (lolos kontras WCAG AA).

## [2.28.0]
- **Panduan 50/30/20**: perintah `alokasi` + bagian **Alokasi 50/30/20** di
  Ringkasan. Dari pemasukan bulan ini: kebutuhan (≤50%), keinginan (≤30%),
  tabungan/sisa (≥20%), dengan bar progres. Klasifikasi kategori mengikuti nama
  umum (Makanan/Transportasi/Tagihan/Kesehatan→kebutuhan; Belanja/Hiburan→
  keinginan; lainnya→keinginan; Tabungan/Investasi/Donasi→tabungan). Transfer
  dikecualikan.

## [2.27.0]
- **Target & sinking fund**: menu **Info › Target** + perintah `target`. Buat
  target tabungan (mis. `target Liburan 5jt tempo 2027-06-01`), lihat progres
  (bar %), **saran sisihkan/bulan** dari tempo, isi/ambil berkala
  (`target isi|ambil <nama> <nominal>`), dan hapus. Cocok untuk dana darurat
  maupun sinking fund (pengeluaran terjadwal). Ikut backup/restore.

## [2.26.1]
- **Periksa pembaruan (manual)**: menu baru **Info › Periksa pembaruan** untuk
  memaksa cek Service Worker lalu mengaktifkan + memuat ulang versi terbaru.
  Membantu PWA yang terinstall di HP ketika banner update tidak muncul. SW yang
  "menunggu" juga ditawarkan tiap app kembali ke depan (foreground).

## [2.26.0]
- **Samarkan nominal di chat**: opsi baru di **Info › Tema & tampilan** untuk
  menyamarkan semua nominal rupiah di bubble chat (jadi `Rp••••`) — praktis saat
  menunjukkan layar. Angka non-uang (id, tanggal, jumlah transaksi) tetap
  tampil. Default mati (opt-in).

## [2.25.0]
- **Ringkasan++ (dashboard)**: tambah **Net worth** (saldo akun + piutang −
  utang), kartu **Utang** & **Piutang**, **Proyeksi net bulan ini** (run-rate),
  **Rata-rata net 3 bulan**, dan **grafik Tren 6 bulan** (masuk vs keluar) —
  melengkapi donut komposisi yang sudah ada.

## [2.24.0]
- **Deteksi langganan otomatis**: Stacker mengenali **pengeluaran yang muncul
  tiap bulan dengan nominal sama** (mis. langganan/langganan digital) dari
  riwayat, lalu menawarkannya di **Info › Langganan** untuk dijadikan `berulang`
  cukup satu klik. Berbasis riwayat lokal — tidak ada data yang keluar.

## [2.23.0]
- **Auto-kategorisasi on-device**: bila kategori tak dikenali, Stacker menebak
  dari **riwayat transaksimu sendiri** (kata yang sama pernah masuk kategori X)
  — **tanpa AI**, jadi hemat kuota. Kategori hasil tebakan diberi catatan
  "(ditebak dari riwayat)"; koreksi lewat `ubah #id kategori ...` otomatis
  memperkuat tebakan berikutnya.

## [2.22.2]
- **Update lebih cepat**: registrasi service worker memakai
  `updateViaCache: "none"` + cek update tepat saat app dibuka, sehingga `sw.js`
  tak lagi tertahan cache HTTP GitHub Pages (~10 menit). Banner "Versi baru"
  lebih cepat muncul — terutama pada PWA yang terinstall di HP.

## [2.22.1]
- **UI menu Info**: dirapikan — "Cari" dinaikkan ke atas, baris menu lebih
  rapat, dan daftar menu punya scroll sendiri sehingga judul + tombol "Tutup"
  selalu terlihat (sebelumnya seluruh modal ikut bergeser).

## [2.22.0]
- **Menu Cari (UI)**: filter transaksi lewat **Info › Cari** — kata kunci
  (catatan/kategori/akun), akun, kategori, rentang tanggal, dan nominal
  min/maks. Hasil menampilkan jumlah + daftar (id, tanggal, tipe, nominal,
  akun, catatan).

## [2.21.0]
- **Menu Utang/Piutang (UI)**: kelola lewat **Info › Utang/Piutang** — daftar
  (sisa per item + total utang/piutang), tambah, bayar sebagian/lunas, dan hapus.
  Sama seperti chat (bisa di-undo); ledger tetap terpisah dari saldo akun.

## [2.20.0]
- **Menu Berulang (UI)**: tambah/kelola transaksi berulang lewat menu
  (**Info › Berulang**) tanpa harus ketik perintah — daftar, aktif/nonaktif,
  ubah nominal & tanggal, hapus. Membuat tetap lewat jalur chat yang sama,
  jadi tetap bisa di-undo.

## [2.19.0]
- **Header saldo 2 baris**: pil saldo kanan atas kini menampilkan **Saldo** plus
  baris ringkas **masuk · keluar bulan berjalan** (mis. `Saldo Rp10jt` lalu
  `+2jt · −500rb`). Angka dipendekkan (`10.000.000` → `Rp10jt`) agar muat.
  Tetap satu ketukan untuk lihat/samarkan (privasi bawaan). Transfer
  dikecualikan dari hitungan, sama seperti laporan.

## [2.18.3]
- **Fix**: tanggal di **awal** pesan (mis. `2026-11-11 transfer 10rb bsi ke
  gopay` atau `kemarin transfer 10rb bsi ke gopay`) tidak lagi menghalangi
  deteksi perintah. Sebelumnya pesan seperti itu tercatat sebagai satu
  pengeluaran biasa, bukan transfer dua sisi.

## [2.18.2]
- **Auto-backup folder**: bila izin folder perlu diperbarui, tombol memakai
  handle folder tersimpan (**Izinkan folder tersimpan**) sehingga tidak membuka
  pemilih folder lagi; label tombol menyesuaikan (pilih/izinkan/ganti) dan ada
  indikator **Perlu izin** di menu penyimpanan. Teks bantuan backup/restore
  diperjelas.
- **Wallpaper kustom** tidak lagi hilang saat mengganti tema.
- **Undo/Redo**: snapshot dibatasi berdasarkan ukuran memori dan label aksi
  (tooltip tombol); perintah baca tidak lagi membuat snapshot; timestamp backup
  lokal tidak ikut ter-undo; kegagalan restore tidak menghilangkan langkah.

## [2.18.1]
- **UI**: tombol Backup/Restore JSON dipindah dari toolbar ke menu
  **Info → Backup & penyimpanan** (toolbar kini hanya Undo, Redo, Info).

## [2.18.0]
- **Redo**: pasangan `undo` (maks 20 langkah), perintah `redo`/`ulangi`, tombol
  toolbar, shortcut Ctrl+Y / Ctrl+Shift+Z. Aksi baru mengosongkan redo.
- **Riwayat perintah**: unik (case-insensitive), spasinya dinormalisasi, batas 30,
  perintah undo/redo tidak dicatat, plus tombol **Hapus riwayat**.
- **Tema warna**: 8 tema penuh (Default, Teal, Hutan, Laut, Plum, Pasir, Malam,
  Rose) memengaruhi header, bubble, tombol, modal, menu, keypad, chart, dan PWA
  `theme-color`; wallpaper ikut tema, gambar sendiri tetap didukung.
- **Fix**: `cls` tidak lagi diisi ulang oleh notifikasi/refresh yang telat.

## [2.17.5]
- **Fix atribut `hidden`**: elemen ber-`display` sendiri (mis. `.menu-row`,
  label modal) kini benar-benar tersembunyi. Efeknya: menu **"Pasang aplikasi"**
  tidak tampil bila sudah terpasang/tak didukung, dan baris **"Kunci otomatis"**
  hanya muncul saat PIN aktif.

## [2.17.4]
- **Fix info update tak tampil**: `version.json` kini **selalu diambil dari
  jaringan** (tidak lagi dikembalikan sebagai shell oleh SW). Cache-first hanya
  untuk navigasi dokumen. Versi baru + catatan rilis tampil normal lagi.

## [2.17.3]
- **Fix banner update palsu (race)**: banner menunggu sampai versi app yang
  berjalan diketahui (`appVersion`) sebelum memutuskan. Mencegah notifikasi
  "versi baru" muncul saat app sudah di versi itu (mis. SW dari versi sama masih
  menunggu setelah app pindah versi).

## [2.17.2]
- **Update hanya saat dikonfirmasi**: service worker tidak lagi `skipWaiting`;
  versi baru menunggu sampai tombol **Muat ulang**. Navigasi diubah ke
  **cache-first** supaya app tidak berganti versi diam-diam saat dibuka ulang.
  Banner menampilkan "Versi baru X — kamu di vY".

## [2.17.1]
- **Banner update tidak muncul palsu**: dibandingkan dulu dengan versi yang
  sedang berjalan; bila sudah sama → tidak ditampilkan. Teks kini jelas:
  "Versi baru X — kamu di vY".
- **Sapaan "Halo…" hanya untuk pengguna baru** (belum ada transaksi). Pengguna
  yang sudah punya data melihat hint "N transaksi tersimpan…".

## [2.17.0]
- **App Shortcuts** (manifest): tekan-lama ikon PWA → **Catat cepat / Ringkasan /
  Cari** (`?action=`), berlaku Android & desktop.
- **Badging API**: ikon menampilkan badge angka bila anggaran tembus / transaksi
  berulang jatuh tempo (fallback diam bila tak didukung).
- **Install prompt**: baris "Pasang aplikasi" di ℹ → Pengaturan saat browser
  menawarkan; toast "App terpasang" setelah dipasang.
- **"Dipakai sejak" disimpan di DB** (`settings.first_use_at`): tahan update,
  **tidak ikut backup**, dan **tidak tertimpa restore**; nilai localStorage lama
  dimigrasikan otomatis.

## [2.16.1]
- **Tombol Riwayat (↺)** di samping kolom input (ramah layar sentuh): membuka
  daftar perintah sebelumnya, ketuk untuk memakai. Panah ↑/↓ tetap tersedia
  untuk keyboard/desktop.

## [2.16.0]
- **`cls` / `clear` / `bersihkan`** — membersihkan layar chat (bukan hapus data).
- **Riwayat perintah**: panah ↑/↓ di kolom input untuk memanggil perintah
  sebelumnya, plus **saran chip** dari riwayat saat mengetik.
- **Tentang**: menampilkan **"Dipakai sejak … (N hari)"** + indikator mode
  (terinstall/browser).
- **Getar** (haptic) saat mencatat/undo, toggle di ℹ → Tampilan.
- **Tombol Undo** nonaktif saat tidak ada aksi.
- **Ringkasan**: kartu **"Hari ini"** (jumlah transaksi, keluar/masuk).

## [2.15.0]
- **Update transparan**: banner update menampilkan **versi baru** + ringkasan
  catatan rilis (dibaca dari `version.json` hasil build) sebelum tombol
  "Muat ulang".
- **Feedback menu langsung**: aksi di menu (kategori/akun/anggaran, periksa data,
  pengaturan tampilan/PIN) kini memberi **toast** di atas modal, sehingga tidak
  terasa "tidak ada respon". **Periksa integritas data** menampilkan hasil
  **inline** di modal Reset data.

## [2.14.1]
- Suara pengingat diperbaiki menjadi **bel "tiiing"** (fundamental + partial
  inharmonik, decay panjang, transien pukulan) — tidak lagi sekadar dua nada pendek.
- Tombol **Hapus semua data** dipindah dari **ℹ → Keamanan & PIN** ke
  **ℹ → Reset data** (lebih logis); dokumentasi diselaraskan.

## [2.14.0]
- **Robustness**: index DB (tanggal/kategori/akun/transfer) untuk data besar;
  **Periksa integritas data** (ℹ → Reset data) mendeteksi transfer yatim,
  anggaran tanpa kategori, dan transaksi/berulang merujuk akun hilang.
- **Parser**: turunkan confidence saat **ambigu** (dua kata kunci asli sama
  panjang dari kategori berbeda) → fallback AI.
- **A11y**: `aria-live` pada chat, pil saldo jadi tombol (keyboard + `aria-label`),
  modal `role="dialog"` + tutup dengan `Esc`.
- **UI**: area scroll (daftar) kini panel inset dengan bayangan tepi + scrollbar
  jelas; modal daftar hanya men-scroll daftar, form/footer tetap diam.
- **Bunyi pengingat**: "ting" (Web Audio, tanpa aset) saat pengingat muncul;
  toggle di ℹ → Tampilan. Default aktif (butuh interaksi pertama untuk unlock audio).

## [2.13.0]
- **Akun UI** (ℹ → Akun): daftar akun + form tambah (nama multi-kata, tipe, saldo
  awal); aksi per baris Ubah nama / Sesuaikan / Hapus.
- **Menu ℹ berkelompok**: Keuangan (Ringkasan, Kategori, Akun, Anggaran),
  Pengaturan (Keamanan & PIN, Backup & penyimpanan, Tampilan, AI, Reset data),
  Lainnya (Tentang).
- **Onboarding**: chip contoh perintah saat belum ada transaksi.
- **Pengingat in-app** saat buka: anggaran hampir (≥80%) / tembus & transaksi berulang.
- Parser: `akun tambah` mendukung nama multi-kata.
- Docs: `CHANGELOG.md`, `ROADMAP.md`.

## [2.12.0]
- **Privasi saldo**: total saldo tersamar default (`Saldo: ••••`); ketuk pil saldo
  untuk lihat sementara, auto-samar saat app ditinggalkan. Toggle di ℹ → Tampilan;
  ℹ → Ringkasan ikut tersamar.

## [2.11.1]
- Fix parser: kategori tak lagi salah saat nama akun memuat kata kunci
  (mis. `shopeepay` ⊃ `shopee`). Batas kanan + suffix whitelist untuk kata ≥4 huruf,
  dan abaikan nama akun/@mention saat mencocokkan kategori.

## [2.11.0]
- **Opsi auto-lock PIN** (30 dtk–15 mnt / nonaktif), sadar-visibility.
- **Manajemen Kategori & Anggaran** via menu (bar progres), **Ringkasan** (dashboard
  bulan berjalan: kartu, top, donut, saldo akun).

## [2.10.1]
- Fix tampilan chart terpotong di layar kecil (bubble `.pre` pre-wrap; chart SVG
  lebih lebar; chart teks dipersempit).

## [2.10.0]
- **Kategori**: sintaks toleran (`tambah/buat kategori`, pemisah `| : =`, tanpa
  pemisah = kata pertama nama, default `keduanya`); validasi bentrok kata kunci;
  rename & ubah aman; sinonim `hapus kategori`.
- **Reset data lewat menu** (transaksi/kategori/akun/semua) + auto-backup.

## [2.9.1]
- Dokumentasi: aplikasi asli (bukan demo), storage tab vs terinstall, URL benar.

## [2.9.0]
- **PIN keypad visual** (atur/ubah/hapus lewat ℹ), **Hapus semua data** (wipe OPFS/
  IndexedDB/cache/SW/localStorage), sumber tunggal `COMMAND_WORDS` untuk bot & share target.

## [2.8.0]
- **Alias perintah** (`alias tf transfer`, target multi-kata, hapus/reset).

## [2.7.0]
- Audit P0–P4, offline precache, pengamanan data.

## [2.6.0]
- Paket kepercayaan: CSP, panel keamanan, Tentang.

Lihat `ROADMAP.md` untuk rencana selanjutnya.
