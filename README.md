# Arabic Mate, versi revisi kosakata dan percakapan

Media belajar bahasa Arab fusha tingkat pemula tanpa backend atau database. Tampilan memakai palet pastel. Materi ditampilkan dalam enam tema.

## Perubahan utama

- **168 kosakata**, masing-masing **28 kata per tema**. Setiap kosakata memiliki ilustrasi SVG yang disimpan **secara lokal**, kata Arab berharakat, transliterasi, arti bahasa Indonesia, audio pelafalan (jika suara Arab tersedia), dan tombol penanda progres.
- **72 giliran percakapan**, masing-masing **12 giliran per tema**. Siswa merespons dengan **ketikan bahasa Arab**, **rekaman suara**, atau keduanya. Tidak lagi wajib memilih salah satu opsi balasan. Terdapat dua contoh balasan untuk setiap giliran, yang bisa dibuka jika memerlukan bantuan.
- **Dikte Arab** (opsional) untuk mengubah ucapan menjadi ketikan pada browser yang mendukung `SpeechRecognition`.
- Rekaman suara bisa didengarkan sebelum dikirim, dihapus, serta diputar kembali di riwayat percakapan **selama halaman aktif**. Rekaman tidak diunggah ke server, tidak termasuk berkas ekspor progres, dan hilang ketika halaman ditutup atau di-refresh. Dikte dapat menggunakan layanan penyedia browser.
- Flashcard menggunakan ilustrasi yang sama. Kuis bertambah menjadi 28 soal per tema, menyesuaikan seluruh kosakata.
- Penyimpanan progres lama (`arabicmate:v1`) dan berkas ekspor JSON versi 1 tetap didukung. Kata awal mempertahankan indeks sebelumnya.

## Fitur tambahan: frasa, musik latar, dan catatan login

### Frasa sehari-hari

Setiap tema punya tab **Frasa** (urutan tab: Kosakata, Frasa, Flashcard, Percakapan, Kuis). Isinya 10 frasa per tema, total 60, masing-masing dengan kalimat Arab berharakat, transliterasi, arti, dan keterangan pemakaian (termasuk bentuk untuk perempuan bila berbeda). Murid bisa mendengarkan pelafalan, menandai frasa yang sudah dipelajari, dan memakai **Mode uji diri** yang menyembunyikan arti sampai diketuk. Jumlah frasa yang dipelajari tampil di halaman Progres dan ikut tersimpan di berkas ekspor/impor (berkas lama tanpa frasa tetap bisa dibuka). Isi frasa ada di `src/phrases.js`, mudah ditambah atau diubah. Sebaiknya diperiksa pengajar bahasa Arab sebelum dipakai sebagai materi resmi.

### Musik latar

Tombol **Musik** di pojok kanan bawah menyalakan atau mematikan musik latar; tombol roda gigi di sebelahnya membuka pilihan suasana (**Tenang**, **Syahdu**, **Ceria**) dan volume. Musik dibangkitkan langsung oleh browser lewat Web Audio: drone lembut, petikan bergaya oud pada tangga nada maqam (Rast, Hijaz, Bayati), gema ruang, dan tabuhan ringan pada mood Ceria. Tidak ada berkas audio, jadi tidak ada unduhan tambahan, tidak ada soal hak cipta, dan tetap berjalan tanpa internet. Melodi dibuat acak setiap kali sehingga tidak berulang.

- Menyala otomatis setelah murid atau guru menekan Masuk (browser baru mengizinkan suara setelah ada klik). Pilihan mati, mood, dan volume diingat di browser.
- Otomatis dijeda saat merekam suara atau memakai dikte, mengecil saat contoh pelafalan diputar, dan dijeda saat tab tidak terlihat.
- Kodenya di `src/music.js`. Mood baru cukup menambah satu entri di `MOODS`.

### Catatan login: siapa saja yang sudah masuk

Saat murid menekan Masuk, kelas, nomor absen, dan nama (jika diisi) dikirim ke `/api/login` dan dicatat. Guru melihatnya di **Ruang guru, Aktivitas login murid**: daftar murid, login terakhir, jumlah login, penanda "masuk hari ini", filter kelas, dan riwayat login terbaru (diperbarui otomatis tiap 30 detik).

Fitur ini membutuhkan penyimpanan di server, karena Vercel tidak menyimpan berkas secara permanen. Pemasangannya:

1. Di dashboard Vercel, buka proyek ini, lalu tambahkan database **Upstash Redis** dari tab **Storage** (Marketplace), paket gratis cukup, dan hubungkan ke proyek. Vercel menambahkan environment variable `KV_REST_API_URL` dan `KV_REST_API_TOKEN` (atau `UPSTASH_REDIS_REST_URL` dan `UPSTASH_REDIS_REST_TOKEN`); kode mendukung keduanya. Nama menu di Vercel dapat berubah dari waktu ke waktu.
2. Di **Settings, Environment Variables**, tambahkan `ADMIN_KEY` berisi kata sandi pilihanmu (minimal 6 karakter, sebaiknya sulit ditebak).
3. **Redeploy** proyek. Environment variable baru hanya berlaku pada deployment baru.
4. Buka web, masuk sebagai guru, lalu isi **Kunci admin** di panel Aktivitas login murid dengan nilai `ADMIN_KEY` tadi.

Mencoba di komputer sendiri: `ADMIN_KEY=rahasia123 npm run dev`. Di mode ini data disimpan di memori dan hilang saat server dimatikan. Pratinjau `ArabicMate-Preview.html` yang dibuka sebagai berkas tidak punya server, jadi murid tetap bisa masuk tetapi tidak ada yang tercatat.

Yang perlu diketahui:

- **Kunci admin berbeda dari PIN guru.** PIN guru hanya mengunci tampilan di satu browser (lihat bagian di bawah), sedangkan daftar login dilindungi `ADMIN_KEY` di sisi server. Murid yang membuka halaman Ruang guru di perangkatnya tidak bisa melihat daftar tanpa kunci itu. Setelah 8 kali salah dari satu jaringan, percobaan dari jaringan itu dikunci 15 menit (di sekolah, artinya semua perangkat di jaringan yang sama ikut terkunci sementara).
- **Catatan ini bukan bukti identitas.** Kelas dan nomor absen diketik sendiri oleh murid, jadi daftar menunjukkan siapa yang *mengaku* masuk. Murid bisa mengetik nomor absen temannya.
- **Data yang disimpan:** kelas, nomor absen, nama (opsional), waktu login pertama dan terakhir, jumlah login, dan 200 login terakhir. Alamat IP tidak disimpan; untuk pembatas laju hanya dipakai kode acak (hash) yang kedaluwarsa dalam 10 sampai 15 menit. Progres belajar dan rekaman suara tidak dikirim. Karena yang dicatat adalah data murid, beri tahu murid dan orang tua; gerbang masuk sudah memuat pemberitahuannya.
- Penghapusan data murid dilakukan langsung di database Upstash (dashboard Upstash, hapus kunci berawalan `am:`).

## Cara menjalankan

Diperlukan Node.js minimal versi 20, tanpa instalasi dependensi tambahan (`npm install` tidak diperlukan).

```sh
npm run dev
```

Buka **http://localhost:3000**. Untuk verifikasi dan build:

```sh
npm test
npm run build
```

Build menyiapkan `dist/` sebagai situs statis dan memperbarui **`ArabicMate-Preview.html`** sebagai pratinjau satu berkas dengan gambar tersemat. Pratinjau ini bisa dibuka secara langsung untuk melihat desain, tetapi **uji rekaman suara sebaiknya memakai `localhost` atau situs HTTPS** agar browser dapat mengizinkan mikrofon.

## Mengunggah ke GitHub dan Vercel

Unggah isi folder proyek (termasuk `package.json`, `index.html`, `src/`, `api/`, `server/`, `scripts/`, dan `vercel.json`) ke root repositori. Folder `api/` dan `server/` wajib ikut agar catatan login berfungsi. Di Vercel pilih Framework Preset **Other**, Build Command `npm run build`, Output Directory **`dist`**. Tidak diperlukan environment variable. Jika folder proyek berada di subfolder repositori, set Root Directory ke subfolder tersebut.

## Masuk sebagai guru atau murid

Halaman pertama adalah gerbang masuk. **Murid** memasukkan kelas dan nomor absen (nama opsional); progres disimpan di browser per kelas dan nomor absen, sehingga satu komputer bisa dipakai bergantian. **Guru** membuat PIN 4-8 angka pada masuk pertama, lalu membuka **Ruang guru** untuk mengimpor berkas ekspor murid, memfilter per kelas, dan mengunduh CSV.

Penting: ini bukan login sungguhan. PIN dan nomor absen tidak setara akun. Murid yang mengetik nomor absen temannya di perangkatnya sendiri tidak diblokir. Siapa yang masuk dicatat lewat `/api/login` (lihat bagian Catatan login), tetapi progres belajar murid tetap sampai ke guru lewat berkas ekspor. Akun sungguhan dan sinkronisasi progres otomatis memerlukan backend yang lebih lengkap.

## Batasan dan privasi

- Percakapan adalah **latihan terbuka berbasis skenario**, bukan AI interaktif. Ketikan dan rekaman siswa **tidak diperiksa otomatis**. Setelah siswa mengirim balasan, skenario berpindah ke giliran berikutnya. Guru perlu menilai pelafalan serta ketepatan jawaban bila digunakan sebagai tugas penilaian.
- Rekaman memerlukan izin mikrofon. API perekaman tidak tersedia pada semua browser atau akses non-HTTPS. Fitur dikte lebih terbatas lagi karena dukungan browser dan bahasa Arab berbeda menurut perangkat. Keduanya opsional: ketikan tetap tersedia.
- Progres kata, frasa, status penyelesaian dialog, dan hasil kuis disimpan lokal pada browser. Tidak ada akun, sinkronisasi progres, atau penyimpanan audio permanen. Satu-satunya data yang dikirim ke server adalah catatan login (kelas, nomor absen, nama opsional).
- Ilustrasi menggunakan file SVG lokal yang berisi pictogram emoji sesuai kata. Tampilan ikon emoji bisa sedikit berbeda antar sistem operasi. Gambar tidak mengambil aset eksternal.
- Contoh kalimat ditujukan bagi pembelajar pemula dan sebaiknya diperiksa ulang oleh pengajar bahasa Arab sebelum pemakaian sebagai materi resmi; beberapa sapaan menggunakan bentuk maskulin tunggal.

## Struktur

- `src/data.js`: kosakata, rujukan ilustrasi, dialog, dan generator kuis.
- `src/phrases.js`: 60 frasa sehari-hari (10 per tema).
- `src/music.js`: mesin musik latar (Web Audio) dan kontrol di pojok layar.
- `api/login.js`, `api/logins.js`: Vercel Functions untuk mencatat dan menampilkan login.
- `server/handlers.js`, `server/store.js`: validasi, otorisasi `ADMIN_KEY`, pembatas laju, dan penyimpanan (Upstash Redis, atau memori saat pengembangan lokal).
- `src/images/vocabulary/`: 168 ilustrasi kosakata dalam SVG.
- `src/images/scenes/`: 6 ilustrasi latar percakapan (pasar, bandara, warung, taman, rumah, kelas). Dibuat ulang lewat `node scripts/make-scenes.mjs`.
- `src/app.js`: tampilan, interaksi latihan teks dan suara, progres, dan router.
- `src/style.css`: desain responsif.
- `scripts/build-preview.mjs`: membuat pratinjau HTML mandiri dengan gambar yang disematkan.
- `tests/content.test.js`: validasi materi, gambar, dan soal.
- `tests/features.test.js`: validasi frasa dan mesin musik.
- `tests/server.test.js`: validasi input, otorisasi, pembatas laju, dan penyimpanan.
