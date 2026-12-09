# KONSEP-MAKAN.md · Modul Makan & Puasa

**Status: Disetujui pemilik (2026-12-07). Tahap A selesai (D-76), Tahap B selesai tanpa seed TKPI (D-77), Tahap C selesai (D-78), Tahap D selesai (D-79).** Penyimpangan dari rancangan di bawah dicatat di D-76 sampai D-79. Yang masih tertunda: seed TKPI, ringkasan mingguan, cek tenaga, pemantauan zat gizi mikro. Belum ada kode, migrasi, atau UI yang dibuat. Setelah pemilik menjawab Bagian 10, konsep ini dipindah ke `docs/ROADMAP.md` sebagai fase sendiri dan dicatat di `docs/DECISIONS.md`.

---

## 1. Masalah yang mau dipecahkan

Tiga hal yang selama ini terpisah dan tidak saling bicara:

1. **Jadwal makan** (misalnya intermittent fasting 16:8) diatur di kepala atau di aplikasi lain.
2. **Isi makanan dan minuman** (energi, gula, garam, protein) tidak tercatat, padahal minuman manis kemasan dan es kopi susu bisa menghabiskan batas gula harian dalam satu gelas.
3. **Uang makan** sudah tercatat di Kompas (kategori `o_makan` "Makan & minum"), tetapi hanya sebagai angka rupiah. Kompas tahu kamu menghabiskan Rp35.000 di warteg, tetapi tidak tahu apa yang kamu makan.

Modul ini menyatukan ketiganya: **satu kali catat, tiga hal terisi** (jadwal puasa, gizi, dan transaksi), lalu Ra memakai riwayat itu untuk menyusun rencana makan harian yang masuk akal secara gizi **dan** sesuai uang saku.

## 2. Prinsip

1. **Kompas bukan alat medis.** Angka gizi adalah perkiraan untuk kebiasaan sehari-hari, bukan diagnosis atau resep diet. Setiap layar target menampilkan sumber angkanya.
2. **Asal-usul angka selalu terlihat.** Setiap nilai gizi diberi label sumber: `TKPI`, `label kemasan`, `manual`, atau `perkiraan Ra`. Perkiraan Ra tidak pernah ditampilkan seolah-olah data resmi.
3. **Konfirmasi tetap berlaku** (SPEC 6.3 dan 6.4). Ra mengusulkan catatan makan, transaksi, dan rencana makan lewat kartu. Tidak ada yang tersimpan sebelum disetujui.
4. **Satu kali catat.** Foto, struk GoFood, atau kalimat "makan bakso 15rb" cukup sekali untuk mengisi catatan makan dan transaksi sekaligus.
5. **Hemat Gemini.** Makanan yang sudah pernah dicatat dipakai ulang dari katalog pribadi tanpa memanggil model lagi.
6. **Tidak menghakimi.** Bahasa netral ("gula hari ini 62 g dari batas 50 g"), tanpa label "makanan buruk", tanpa hukuman, tanpa streak yang memaksa.

## 3. Rujukan angka

| Kebutuhan | Rujukan | Isi yang dipakai |
|---|---|---|
| Kebutuhan harian (energi, protein, lemak, karbohidrat, serat, air) | Permenkes No. 28 Tahun 2019 tentang Angka Kecukupan Gizi (AKG) | Tabel per jenis kelamin dan kelompok umur. Contoh kelompok 19 sampai 29 tahun: laki-laki 2650 kkal, protein 65 g, lemak 75 g, karbohidrat 430 g, serat 37 g, air 2500 mL. Perempuan 2250 kkal, protein 60 g, lemak 65 g, karbohidrat 360 g, serat 32 g, air 2350 mL. |
| Batas gula, garam, lemak | Permenkes No. 30 Tahun 2013 (diubah Permenkes No. 63 Tahun 2015) | Per orang per hari: gula 50 g (4 sendok makan), natrium 2000 mg (5 g garam atau 1 sendok teh), lemak 67 g (5 sendok makan minyak). |
| Gula bebas | WHO (2015), *Guideline: Sugars intake for adults and children* | Gula bebas di bawah 10% energi, lebih baik di bawah 5%. Ditampilkan sebagai catatan, bukan target utama. |
| Komposisi bahan pangan | Tabel Komposisi Pangan Indonesia (TKPI) Kemenkes, dapat diakses di panganku.org | Energi, protein, lemak, karbohidrat, serat, natrium per 100 g bahan. TKPI tidak memuat gula total, jadi gula diambil dari label kemasan atau ditandai sebagai perkiraan. |

Angka AKG adalah rata-rata kelompok dengan berat dan tinggi badan acuan. Pengguna boleh mengganti target dengan angka sendiri (misalnya dari ahli gizi), dan Kompas memakai angka itu.

**Catatan bukti soal intermittent fasting.** Uji acak TREAT (Lowe dkk., 2020, *JAMA Internal Medicine*) menemukan pola makan 16:8 tanpa pembatasan kalori tidak menurunkan berat badan lebih banyak dibanding kelompok kontrol. Uji Liu dkk. (2022, *New England Journal of Medicine*) menemukan pembatasan waktu makan yang digabung dengan pembatasan kalori tidak lebih unggul dibanding pembatasan kalori saja selama 12 bulan. Artinya, jendela makan membantu sebagian orang mengatur kebiasaan, tetapi isi makanannya tetap yang paling menentukan. Karena itu modul ini menggabungkan jadwal puasa dengan pelacakan gizi, bukan hanya pengatur waktu.

## 4. Fitur

### 4.1 Profil makan (sekali isi)

- Jenis kelamin, tanggal lahir, tinggi dan berat badan (opsional), tingkat aktivitas.
- Target harian otomatis dari tabel AKG sesuai umur dan jenis kelamin. Bisa diganti manual.
- Batas gula, garam, dan lemak dari Permenkes 30/2013. Bisa diperketat.
- Preferensi dan pantangan: halal, vegetarian, alergi, makanan yang tidak disukai.
- Anggaran makan harian (Rp). Kalau kosong, diambil dari anggaran kategori `o_makan` bulan ini dibagi jumlah hari.
- **Pemeriksaan keamanan sebelum mode puasa aktif.** Kompas menampilkan peringatan dan menyarankan konsultasi tenaga kesehatan bila pengguna hamil atau menyusui, berusia di bawah 18 tahun, punya diabetes atau minum obat penurun gula darah, atau punya riwayat gangguan makan. Pengguna tetap memutuskan sendiri.

### 4.2 Jadwal puasa

- Pilihan protokol: **16:8**, **14:10**, **18:6**, **5:2** (dua hari kalori rendah per minggu), dan **kustom** (jam mulai dan selesai sendiri).
- Pilihan **puasa ibadah** (Ramadan, Senin-Kamis): jendela makan dari magrib sampai imsak. Jam imsak dan magrib dihitung di perangkat untuk lokasi yang dipilih pengguna (default Bandung), tanpa API luar.
- **Kartu pengatur waktu** di Beranda: cincin progres "Puasa 13 j 20 m dari 16 j" atau "Jendela makan tutup 2 j lagi".
- Mulai dan selesai bisa ditekan manual. **Catatan makan pertama** di luar jendela otomatis mengakhiri puasa (dengan konfirmasi), supaya tidak perlu dua kali tekan.
- Pengingat push untuk jendela puasa, waktu makan, dan minum air. Rinciannya di 4.7.
- Riwayat: puasa yang selesai, panjang rata-rata per minggu. Tidak ada streak yang reset menjadi nol.

### 4.3 Catat makan dan minum

Lima cara mencatat, semuanya berujung ke kartu usulan Ra yang sama:

| Cara | Contoh | Jalur |
|---|---|---|
| Ketik atau ucap | "sarapan nasi uduk telur sama teh manis 12rb" | Ra memecah menjadi item, mencari di katalog pribadi, lalu TKPI, lalu memperkirakan sisanya. |
| Foto makanan | foto piring nasi padang | Jalur gambar D-72. Ekstraksi struk mengenali bukan struk, lalu diteruskan ke Ra yang memperkirakan item dan porsi. |
| Foto label gizi kemasan | label "Informasi Nilai Gizi" teh botol | Ra membaca takaran saji, energi, gula, natrium dari label. Sumber dicatat `label kemasan`, angka paling akurat. Disimpan ke katalog untuk dipakai lagi. |
| Struk atau riwayat pesan antar | struk GoFood dengan 2 item | Jalur struk yang sudah ada menghasilkan transaksi. Ra menambahkan usulan catatan makan dari item di struk dalam kartu yang sama. |
| Ketuk cepat | "Ulangi sarapan kemarin" atau pilih dari favorit | Tanpa Gemini sama sekali. |

Isi kartu usulan:

```
Makan siang · 12.40 · di dalam jendela makan
  Nasi padang rendang      ±720 kkal · gula 6 g · natrium 980 mg   perkiraan Ra
  Es teh manis              ±90 kkal · gula 22 g                    perkiraan Ra
Transaksi: Rp28.000 · Makan & minum · GoPay      [Ubah porsi] [Setujui] [Tolak]
```

- Porsi bisa diubah dengan ukuran rumah tangga (centong, potong, gelas, sendok makan) yang diterjemahkan ke gram.
- Minum air putih dicatat dengan ketukan cepat (+250 mL) tanpa Ra.
- Item yang sering dicatat masuk **katalog pribadi**, sehingga pencatatan berikutnya tidak memanggil Gemini.

### 4.4 Ringkasan gizi harian

- Kartu **Hari ini**: energi, protein, karbohidrat, lemak, serat, air sebagai batang progres terhadap target AKG.
- **Batas yang tidak boleh dilewati** (gula, natrium, lemak) tampil terpisah dengan warna peringatan dari token desain, karena logikanya terbalik: semakin sedikit semakin baik.
- Setiap angka bisa diketuk untuk melihat item penyumbangnya ("gula 62 g: 70% dari es kopi susu dan teh botol").
- Persentase angka yang berasal dari perkiraan Ra ditampilkan, misalnya "40% angka hari ini adalah perkiraan".
- Mingguan: rata-rata per hari, hari yang melewati batas gula, pola jam makan.

### 4.5 Sambungan ke keuangan

Ini bagian yang membedakan Kompas dari aplikasi diet biasa.

- **Satu catatan, dua isi.** Catatan makan menyimpan `transaction_id`. Kalau makan dibeli, transaksi kategori `o_makan` dibuat di kartu yang sama. Kalau masak sendiri atau ditraktir, transaksi tidak dibuat.
- **Struk lama bisa ditautkan.** Transaksi `o_makan` yang belum punya catatan makan muncul sebagai saran "Kemarin Rp22.000 di Warteg dekat kampus, mau dicatat isinya" (tanpa paksaan).
- **Wawasan biaya gizi**, dihitung dari data sendiri:
  - Rata-rata harga per makan dan per hari.
  - Rupiah per 10 g protein per tempat makan, untuk menemukan sumber protein termurah.
  - Pengeluaran minuman manis per bulan beserta total gulanya.
  - Perbandingan masak sendiri dan beli.
- **Anggaran makan** memakai anggaran kategori `o_makan` yang sudah ada, tidak membuat sistem anggaran baru.

### 4.6 Rencana makan harian

Rencana makan untuk 1 sampai 7 hari ke depan disusun oleh **mesin rencana tanpa Gemini** (`lib/nutrition/planner.ts`). Gemini hanya dipakai bila pengguna meminta lewat chat Ra (lihat bawah).

**Cara kerja mesin rencana.** Ini versi kecil dari "diet problem" klasik (Stigler, 1945): memilih kombinasi makanan yang memenuhi kebutuhan gizi dengan biaya serendah mungkin.

1. **Kandidat menu** diambil dari data sendiri: kombinasi makanan yang pernah dicatat (satu catatan makan = satu kandidat), item katalog pribadi, dan kombinasi dasar dari TKPI berpola Isi Piringku Kemenkes (makanan pokok, lauk, sayur, buah).
2. **Harga** diambil dari median harga yang pernah dibayar di tempat itu (transaksi tertaut). Kandidat tanpa data harga ditandai "harga belum diketahui", tidak dikarang.
3. **Penyaringan:** buang yang melanggar pantangan, di luar jendela makan, atau sudah muncul dalam 2 hari terakhir (supaya bervariasi).
4. **Penilaian:** setiap susunan harian diberi skor dari jarak ke target energi dan protein, pelanggaran batas gula, natrium, dan lemak (penalti berat), lantai gizi (4.8), biaya terhadap anggaran, dan kecocokan dengan jadwal Kalender.
5. **Pencarian:** greedy per slot makan lalu perbaikan lokal (tukar satu item, hitung ulang skor) sampai tidak membaik. Untuk ukuran data pribadi (puluhan sampai ratusan kandidat) ini selesai dalam milidetik di server, tanpa token.
6. **Kalimat penjelasan** ("Kemarin gula lewat batas, minuman hari ini tanpa gula tambahan") dibuat dari templat berdasarkan alasan skor, bukan oleh model.

Kelebihannya: angka gizi dan harga selalu dari database (tidak ada angka karangan), hasilnya bisa diuji otomatis dengan unit test, gratis, dan tetap jalan saat Gemini offline atau kuota habis.

Keterbatasannya: mesin hanya bisa menyarankan makanan yang sudah dikenal Kompas. Di minggu-minggu awal, saat katalog masih sedikit, rencana akan lebih sering berisi kombinasi dasar TKPI dan menu yang berulang. Tombol "Ide menu baru" menyerahkan permintaan ke Ra (Gemini) untuk mengusulkan makanan baru, yang setelah disetujui masuk katalog.

**Batasan yang dipenuhi setiap rencana:**

1. Hanya di dalam jendela makan dari protokol puasa aktif.
2. Mendekati target energi dan protein, tidak melewati batas gula, natrium, lemak.
3. Tidak melewati anggaran makan per hari.
4. Memakai makanan yang **benar-benar tersedia bagi pengguna**: katalog pribadi, tempat makan dari riwayat transaksi beserta harga yang pernah dibayar, dan bahan TKPI untuk masak sendiri.
5. Menghormati pantangan dan preferensi.
6. Menyesuaikan jadwal di Kalender: hari kuliah pagi atau hari lapangan diberi bekal yang praktis.

Contoh tampilan untuk satu hari (angka ilustrasi, bukan hasil hitung):

```
Selasa 8 Des · jendela 12.00 sampai 20.00 · target 2650 kkal · anggaran Rp45.000
12.00  Nasi, ayam bakar, tumis kangkung (Warteg dekat kampus, ±Rp18.000)   ±760 kkal · protein 32 g
16.00  Pisang 2 buah + susu UHT tawar 250 mL (±Rp9.000)               ±330 kkal · protein 10 g · gula 30 g
19.30  Nasi, pecel lele, tempe, lalapan (±Rp17.000)                    ±820 kkal · protein 35 g
Total ±1910 kkal · protein 77 g · gula 34 g · Rp44.000
Kurang ±740 kkal: tambah porsi nasi atau camilan kacang di jam 16.00.
```

- Rencana diterima lewat kartu, lalu muncul di Beranda dan briefing pagi.
- Satu ketukan "Sudah makan sesuai rencana" langsung mengisi catatan makan dan transaksinya.
- **Daftar belanja** mingguan untuk menu masak sendiri, dengan perkiraan biaya dari riwayat belanja.
- Setiap item rencana bisa ditukar ("ganti yang lebih murah", "ganti yang tanpa gorengan").

### 4.7 Pengingat makan dan minum

Memakai sistem push yang sudah ada (service worker dan otomasi pg_cron). Semua bisa dimatikan satu per satu di halaman **Makan & puasa → Pengingat**.

| Pengingat | Waktu bawaan | Isi |
|---|---|---|
| Jendela makan dibuka | 12.00 | puasa selesai, menu siang dari rencana |
| Sebelum jendela tutup | 19.00 (1 jam sebelum 20.00) | muncul hanya bila makan malam belum dicatat, beserta sisa energi hari ini |
| Waktu makan | jam tiap menu di rencana | nama menu dan perkiraan harga |
| Belum dicatat | 45 menit setelah jam menu | hanya bila belum ada catatan makan di sekitar jam itu |
| Minum air | tiap 2 jam, 07.00 sampai 22.00, termasuk saat puasa | jumlah air hari ini terhadap target. Dilewati bila ada catatan minum dalam 60 menit terakhir |

- Tombol aksi di notifikasi: "Sudah makan", "Tunda 15 menit", "+250 mL", "Catat sekarang". "Sudah makan" dan "+250 mL" langsung menyimpan catatan karena pengguna sendiri yang menekan, sama seperti ketuk cepat di app. Di iPhone tombol aksi bisa tidak muncul, jadi ketuk notifikasi membuka halaman yang sesuai.
- Pengingat ditahan selama jam tenang (`quiet_hours` di pengaturan) dan tidak dikirim menyusul.
- Tidak memakai Gemini: isi notifikasi diambil dari rencana dan total hari ini.
- Pengingat masuk Tahap A (jendela puasa, minum air) dan Tahap D (waktu makan dari rencana).

### 4.8 Diet tanpa lemas

Tujuannya: kalau pemilik ingin menurunkan berat badan, defisitnya pelan dan kebutuhan pokok tetap terpenuhi, sehingga badan tidak lemas saat kuliah atau lapangan.

**Mode target** di profil makan:

| Mode | Energi | Protein |
|---|---|---|
| Pertahankan (bawaan) | AKG 2019 (2650 kkal untuk laki-laki 19 sampai 29 tahun) | AKG 2019 (65 g) |
| Turun pelan | AKG dikurangi paling banyak 500 kkal | 1,2 sampai 1,6 g per kg berat badan |

- Batas defisit 500 kkal adalah pilihan desain Kompas yang sengaja hati-hati, bukan angka resmi. Pedoman lama NICE CG189 (2014) menyebut defisit sekitar 600 kkal, tetapi pedoman itu sudah diganti NICE NG246 (2025) dan angkanya belum diperiksa ulang di pedoman baru. Kompas tidak pernah mengusulkan rencana di bawah batas ini, dan Ra menolak membuat diet ekstrem.
- Target protein lebih tinggi saat defisit mengikuti tinjauan Leidy dkk. (2015) di *American Journal of Clinical Nutrition*: asupan 1,2 sampai 1,6 g/kg/hari membantu menjaga massa otot dan rasa kenyang selama penurunan berat badan. Butuh berat badan di profil.

**Lantai gizi** (dicek setiap hari dan setiap rencana makan):

- Energi tidak di bawah target mode yang dipilih dikurangi 10%.
- Protein, serat, dan air memenuhi target.
- Zat gizi mikro yang sering kurang ikut dipantau dari TKPI: zat besi (AKG 2019 laki-laki 19 sampai 29 tahun: 9 mg), kalsium (1000 mg), vitamin C (90 mg). Ditampilkan sebagai "cukup" atau "kurang" mingguan, bukan angka harian yang bikin cemas.
- Makan pertama setelah puasa disusun seimbang (karbohidrat, protein, sayur), bukan hanya minuman manis.

**Cek tenaga:**

- Kartu kecil dua kali sehari (bawaan 10.00 dan 17.00): "Tenaga sekarang" dengan 5 pilihan, satu ketukan, tanpa Gemini.
- Mingguan, Ra membandingkan hari yang terasa lemas dengan catatan hari itu (energi, protein, air, jam tidur bila ada) dan mengusulkan penyesuaian rencana, misalnya menambah protein di makan pertama atau memajukan pengingat minum.
- **Hari berat** (lapangan, praktikum, olahraga) yang terdeteksi dari Kalender mendapat energi tambahan di rencana, dan Ra boleh mengusulkan jendela 14:10 untuk hari itu.
- Bila pengguna mencatat pusing berat, gemetar, jantung berdebar, atau hampir pingsan, Kompas menyarankan berhenti puasa hari itu, makan dan minum, lalu ke tenaga kesehatan bila berulang. Kompas tidak mendiagnosis.

## 5. Ra: tool baru di `lib/agent/tools/nutrition.ts`

| Tool | Jenis | Isi |
|---|---|---|
| `get_nutrition_today` | baca | total hari ini, sisa target, status puasa |
| `get_nutrition_history` | baca | ringkasan per hari atau minggu, penyumbang terbesar |
| `search_food` | baca | cari di katalog pribadi lalu TKPI |
| `log_meal` | tulis (usulan) | item, porsi, waktu, jenis makan, dan transaksi opsional dalam satu kartu |
| `log_water` | tulis (usulan) | jumlah mL |
| `save_food` | tulis (usulan) | simpan item atau label kemasan ke katalog pribadi |
| `start_fast` / `end_fast` | tulis (usulan) | mulai atau akhiri sesi puasa |
| `set_fasting_protocol` | tulis (usulan) | ganti protokol |
| `plan_meals` | tulis (usulan) | memanggil mesin rencana tanpa Gemini, Ra hanya meneruskan parameter dari chat (tanggal, anggaran, pantangan tambahan) |
| `swap_planned_meal` | tulis (usulan) | tukar satu item rencana |

`log_meal` yang membawa transaksi memakai jalur `add_transaction` yang sudah ada di dalam satu kartu, supaya saldo tetap konsisten dan bisa di-undo bersama.

Aturan baru di `context-builder`:

- Untuk foto makanan, sebutkan bahwa porsi adalah perkiraan dan minta koreksi bila ragu.
- Untuk label kemasan, salin angka dari label apa adanya dan catat takaran sajinya. Jangan membulatkan dari ingatan.
- Jangan memberi saran medis, dosis, atau diet ekstrem. Bila pengguna menyebut gejala, sarankan tenaga kesehatan.
- Jangan pernah mengarang nilai gizi yang diakui sebagai data resmi.

## 6. Data (rancangan tabel)

Semua tabel memakai `user_id default auth.uid()`, RLS `owner_all`, dan grant seperti migrasi 0014. Angka gizi disimpan per item sebagai snapshot, sehingga mengubah katalog tidak mengubah riwayat.

```
nutrition_profiles      (user_id pk, sex, birth_date, height_cm, weight_kg, activity,
                         target_energy_kcal, target_protein_g, target_fat_g, target_carb_g,
                         target_fiber_g, target_water_ml, limit_sugar_g, limit_sodium_mg,
                         limit_fat_g, target_source ['akg_2019','custom'],
                         daily_food_budget, diet_tags text[], avoid text[], safety_ack_at)

fasting_protocols       (id, kind ['16_8','14_10','18_6','5_2','custom','religious'],
                         eat_start time, eat_end time, low_cal_days int[], location, active bool)

fasting_sessions        (id, protocol_id, started_at, ended_at, target_hours,
                         ended_by ['manual','meal','auto'])

foods                   (id, name, aliases text[], brand, serving_label, serving_g,
                         per_100g: energy_kcal, protein_g, fat_g, carb_g, fiber_g, sugar_g, sodium_mg,
                         source ['tkpi','label','manual','ai_estimate'], source_ref,
                         default_price, merchant, use_count)

meal_logs               (id, eaten_at, meal_type ['breakfast','lunch','dinner','snack','drink'],
                         in_window bool, transaction_id → transactions on delete set null,
                         plan_item_id, source ['manual','agent','receipt','photo','plan'], note)

meal_log_items          (id, meal_log_id, food_id, name, grams, servings,
                         energy_kcal, protein_g, fat_g, carb_g, fiber_g, sugar_g, sodium_mg,
                         estimate bool)

water_logs              (id, drank_at, ml)

meal_plans              (id, plan_date, status ['proposed','accepted','done'], budget, notes)
meal_plan_items         (id, meal_plan_id, planned_time, food_id, name, grams,
                         est_price, est_energy_kcal, est_protein_g, est_sugar_g, done_meal_log_id)

tkpi_foods              (kode, nama, kelompok, per 100 g: energi, protein, lemak, karbohidrat,
                         serat, natrium, …)   -- data referensi bersama, baca saja
```

- Gizi disimpan sebagai angka desimal dalam satuan standar (kkal, g, mg, mL). Uang tetap integer rupiah.
- Batas hari mengikuti Asia/Jakarta. Puasa yang melewati tengah malam dihitung ke hari selesainya.
- `tkpi_foods` diisi dari TKPI lewat seed sekali jalan. Sebelum seed, lisensi dan cara pengambilan data dari panganku.org dicek dan dicatat di DECISIONS.
- Cadangan otomatis (D-69) dan pemulihan (D-70) ditambah tabel-tabel baru ini.

## 7. Tampilan

- **HP:** halaman baru `/makan` dijangkau dari **Saya** (menu "Makan & puasa") dan dari kartu pengatur waktu puasa di Beranda. Navigasi bawah lima slot tidak diubah (DESIGN.md 5.1).
- **Laptop:** menu "Makan" di sidebar.
- Tab di `/makan`: **Hari ini** (pengatur waktu, ringkasan gizi, daftar makan), **Rencana**, **Riwayat**, **Katalog**.
- Di **Uang**, transaksi `o_makan` yang punya catatan makan diberi ikon kecil dan bisa diketuk untuk melihat isinya.
- Mockup mengikuti token dan komponen di DESIGN.md dan dibuat sebelum kode.

## 8. Pemakaian Gemini

| Aksi | Panggilan Gemini |
|---|---|
| Ketuk cepat, ulangi makan, air putih, item dari katalog | 0 |
| Ketik atau ucap | 1 |
| Foto makanan atau label tanpa pesan | 2 (cek struk lalu Ra, seperti D-72). Dengan pesan dulu: 1 |
| Rencana makan 1 sampai 7 hari (mesin rencana) | 0 |
| Minta ide menu baru atau ubah rencana lewat chat Ra | 1 |

Semuanya tercatat di meteran Gemini (D-68) dengan fitur baru `nutrition` dan tunduk pada batas harian.

## 9. Pembagian pengerjaan

| Tahap | Isi | Bisa dipakai tanpa tahap berikutnya |
|---|---|---|
| A · Puasa | profil, protokol, sesi, pengatur waktu Beranda, pengingat jendela puasa dan minum air | ya |
| B · Catat gizi | `foods`, `meal_logs`, katalog pribadi, seed TKPI, ringkasan harian, tool Ra baca/tulis, foto makanan dan label | ya |
| C · Sambung uang | `transaction_id`, kartu gabungan, struk pesan antar, wawasan biaya gizi | ya |
| D · Rencana makan | `meal_plans`, `plan_meals`, daftar belanja, briefing pagi | butuh B dan C |

Setiap tahap satu branch dan satu pull request.

## 10. Keputusan yang perlu ditetapkan pemilik

1. **Posisi di roadmap.** Dikerjakan sebelum Fase 10 Ruang Skripsi, sesudahnya, atau berselang-seling per tahap.
2. **Protokol puasa awal** yang ingin langsung dipakai (16:8, 14:10, puasa ibadah, atau kustom).
3. **Target harian:** pakai AKG 2019 sesuai umur dan jenis kelamin, atau angka sendiri dari tenaga kesehatan.
4. **Foto makanan:** disimpan di Storage (berguna untuk riwayat, memakan kuota) atau dibuang setelah dibaca seperti screenshot tugas.
5. **Seed TKPI:** dimasukkan ke database (pencarian cepat tanpa Gemini) atau Ra memperkirakan semuanya (lebih sederhana, kurang akurat).
6. **Lokasi untuk jam imsak dan magrib**, bila puasa ibadah dipakai.

### Jawaban pemilik (2026-12-07)

1. Posisi di roadmap: **diserahkan ke agen**. Usulan: dikerjakan setelah Fase 9 selesai dan sebelum Fase 10, per tahap (A, B, C, D), karena tahap A dan B kecil dan langsung terpakai setiap hari.
2. Protokol awal: **16:8, jendela makan 12.00 sampai 20.00**, puasa 20.00 sampai 12.00 keesokan harinya.
3. Target harian: **AKG 2019, laki-laki, 22 tahun** (kelompok 19 sampai 29 tahun): 2650 kkal, protein 65 g, lemak 75 g, karbohidrat 430 g, serat 37 g, air 2500 mL.
4. Foto makanan: **dibuang setelah dibaca**, sama seperti screenshot tugas (D-72). Yang tersimpan hanya catatan makannya.
5. Data TKPI: pemilik belum memilih. Usulan agen: **dimasukkan ke database**, supaya pencarian bahan cepat, akurat, dan tidak memakai kuota Gemini. Bisa diubah sebelum Tahap B.
6. Puasa ibadah: **belum dipakai**. Penghitung jam imsak dan magrib ditunda, protokol bawaan 16:8.

Contoh UI (data ilustrasi) ada di kanvas desain Artifact "Kompas Makan & Puasa": Hari ini, Catat lewat Ra, Rencana makan, Riwayat dan biaya gizi, Pengingat makan dan minum.

## 11. Sumber

- Kementerian Kesehatan RI. (2019). *Peraturan Menteri Kesehatan Nomor 28 Tahun 2019 tentang Angka Kecukupan Gizi yang Dianjurkan untuk Masyarakat Indonesia*. https://peraturan.bpk.go.id/Details/138621
- Kementerian Kesehatan RI. (2013). *Peraturan Menteri Kesehatan Nomor 30 Tahun 2013 tentang Pencantuman Informasi Kandungan Gula, Garam, dan Lemak serta Pesan Kesehatan untuk Pangan Olahan dan Pangan Siap Saji*. https://peraturan.bpk.go.id/Details/172111/permenkes-no-30-tahun-2013
- Kementerian Kesehatan RI. *Tabel Komposisi Pangan Indonesia*. https://www.panganku.org
- World Health Organization. (2015). *Guideline: Sugars intake for adults and children*. https://www.who.int/publications/i/item/9789241549028
- Stigler, G. J. (1945). The cost of subsistence. *Journal of Farm Economics, 27*(2), 303–314. https://doi.org/10.2307/1231810
- Kementerian Kesehatan RI. *Isi Piringku*. Panduan porsi sekali makan dari Kemenkes yang mengacu pada Pedoman Gizi Seimbang (Permenkes No. 41 Tahun 2014).
- Lowe, D. A., Wu, N., Rohdin-Bibby, L., dkk. (2020). Effects of time-restricted eating on weight loss and other metabolic parameters: The TREAT randomized clinical trial. *JAMA Internal Medicine, 180*(11), 1491–1499. https://doi.org/10.1001/jamainternmed.2020.4153
- Leidy, H. J., Clifton, P. M., Astrup, A., dkk. (2015). The role of protein in weight loss and maintenance. *American Journal of Clinical Nutrition, 101*(6), 1320S–1329S. https://doi.org/10.3945/ajcn.114.084038
- National Institute for Health and Care Excellence. (2025). *Overweight and obesity management* (NICE guideline NG246). https://www.nice.org.uk/guidance/ng246
- Liu, D., Huang, Y., Huang, C., dkk. (2022). Calorie restriction with or without time-restricted eating in weight loss. *New England Journal of Medicine, 386*(16), 1495–1504. https://doi.org/10.1056/NEJMoa2114833
