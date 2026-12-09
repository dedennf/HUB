# Uji Perangkat Kompas

**Hasil 2026-12-09: semua item (A1 sampai E4) lolos menurut laporan pemilik.**

Daftar uji untuk item SPEC 14 dan SPEC 15 yang hanya bisa dicoba pemilik di perangkat dan akun asli. Perkiraan waktu 15 sampai 20 menit. Pakai app yang sudah ter-deploy di Vercel, bukan localhost.

Cara melapor: salin daftar ini ke chat dengan isian **L** (lolos), **G** (gagal, beri catatan singkat), atau **-** (belum dicoba). Item yang lolos akan dicentang di `SPEC.md`.

Perangkat yang dipakai: HP (Android/iPhone, sebut browsernya) dan laptop.

---

## A. Perangkat dan PWA (SPEC 14)

| No | Langkah | Hasil yang diharapkan |
|---|---|---|
| A1 | Buka Kompas di browser **laptop**, masuk, lalu buka Beranda, Kalender, Uang, dan Kuliah | Semua halaman tampil tanpa error |
| A2 | Buka Kompas di **HP**, pasang ke layar utama (Android: menu ⋮ → Instal aplikasi. iPhone: Bagikan → Tambah ke Layar Utama), lalu buka dari ikon | App terbuka layar penuh tanpa bilah alamat |
| A3 | Di HP, buka Beranda, Uang, dan Kuliah sekali. Nyalakan **mode pesawat**, lalu buka lagi ketiganya lewat menu bawah | Ketiganya tampil dengan data terakhir dan pita kuning "Tidak ada sinyal" |
| A4 | Masih mode pesawat, tutup app sepenuhnya lalu buka lagi | Beranda tetap tampil. Halaman yang belum pernah dibuka menampilkan "Halaman ini belum tersimpan di perangkat" |
| A5 | Matikan mode pesawat, tekan Coba lagi atau buka halaman lain | Pita hilang, data kembali segar |

## B. Notifikasi (SPEC 14 dan 15)

| No | Langkah | Hasil yang diharapkan |
|---|---|---|
| B1 | Di **HP**: Pengaturan → Notifikasi → Aktifkan notifikasi, izinkan, lalu tekan Kirim notifikasi uji | Notifikasi masuk di HP |
| B2 | Ulangi B1 di **laptop** | Notifikasi masuk di laptop. HP tetap terdaftar (multi perangkat) |
| B3 | Ketuk notifikasi uji | Kompas terbuka ke halaman tujuan |
| B4 | Atur jam tenang supaya mencakup jam sekarang, simpan, lalu tunggu satu pengingat terjadwal (mis. pengingat air atau tugas) | Pengingat tidak muncul selama jam tenang. Kembalikan jam tenang setelahnya |

## C. Ra dan konfirmasi (SPEC 15)

| No | Langkah | Hasil yang diharapkan |
|---|---|---|
| C1 | Ketik ke Ra: "makan bakso 15rb pakai gopay" | Muncul kartu usulan. Saldo **belum** berubah sebelum disetujui |
| C2 | Ucapkan kalimat yang sama lewat tombol mikrofon | Kartu usulan setara dengan C1 (nominal, akun, kategori) |
| C3 | Setujui kartu C1, catat saldo GoPay, lalu tekan **Batalkan** di toast | Transaksi hilang dan saldo GoPay kembali persis ke angka sebelum C1 |
| C4 | Foto atau tempel satu struk ke Ra, setujui. Kirim struk yang sama sekali lagi | Kiriman kedua ditolak sebagai duplikat |
| C5 | Ketik: "pindah 50rb dari BRI ke GoPay" lalu setujui | Tercatat sebagai transfer. Cashflow bulan ini (Masuk/Keluar) tidak berubah |
| C6 | Ketik: "tugas laporan kumpul Jumat depan" dan "tadi pagi beli kopi 10rb" | Tenggat jatuh di Jumat minggu depan pukul 23.59, transaksi kopi bertanggal hari ini pagi (WIB) |
| C7 | Pengaturan → Pemakaian Gemini, isi batas harian 1 token, simpan, lalu ketik ke Ra: "makan 20rb tunai" | Muncul banner "Ra sedang tidak tersambung" dan kartu tetap dibuat oleh pengurai lokal. Kembalikan batasnya setelah uji |
| C8 | Masih dengan batas 1 token, tambah transaksi manual lewat tombol + di Uang | Tersimpan normal tanpa Gemini |

## D. Data production (SPEC 14)

| No | Langkah | Hasil yang diharapkan |
|---|---|---|
| D1 | Jawab saja: apakah cadangan app lama (Hub Pribadi) sudah diimpor ke Supabase production lewat Pengaturan → Cadangan & impor | Ya atau belum |
| D2 | Bila sudah: buka Pengaturan, bagian Pemeriksaan saldo | Semua saldo akun cocok, tidak ada selisih |

## E. Fitur lama (SPEC 15, AUDIT Bagian 7)

| No | Langkah | Hasil yang diharapkan |
|---|---|---|
| E1 | Buka satu tugas, tambah dua subtugas, centang satu | Tampil "1 dari 2 selesai" dan "1/2 subtugas" di daftar Kuliah |
| E2 | Pengaturan → Kategori dan budget → Gabung kategori, coba dengan dua kategori percobaan (buat dulu bila perlu) | Transaksi pindah, kategori asal hilang (setelah migrasi 0029 dijalankan) |
| E3 | Uang → Ringkasan | Grafik cashflow 6 bulan tampil bila bulan lalu ada transaksi |
| E4 | Kuliah | Bagian Statistik menampilkan tugas selesai, tepat waktu, dan hari tanpa terlambat |
