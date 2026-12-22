# Panduan Deploy Sanak (PHP + SQLite) di aaPanel & Cloudflare Tunnel

Aplikasi **Sanak — Silsilah Keluarga Interaktif** sekarang dilengkapi **backend PHP 8 + database SQLite (`api/data/sanak.db`)** langsung di dalam folder hasil build (`dist/`), **tanpa Firebase** dan **tanpa perlu menjalankan Node.js Project** di aaPanel.

---

## Ringkasan Sistem

- **Frontend:** File statis hasil build (`index.html`, `assets/`, PWA).
- **Backend API:** `api/index.php` (PHP 8.1+ dengan ekstensi `pdo_sqlite`, tanpa Composer).
- **Database:** SQLite otomatis dibuat saat pertama kali diakses di `api/data/sanak.db` (terlindungi `.htaccess` + aturan Nginx `403`).
- **Role & Hirarki 4 Tingkat:**
  - **Super Admin (Lv 100):** Pendaftar pertama otomatis mendapat akses penuh.
  - **Pengurus Inti (Lv 80):** Kelola silsilah, persetujuan semua cabang, kontak pengurus, ekspor cadangan.
  - **Koordinator Cabang (Lv 50):** Tambah/ubah anggota & tinjau pengajuan cabangnya, akses Ruang Pengurus.
  - **Anggota Keluarga (Lv 10):** Lihat silsilah, perbarui profil tertaut, ajukan anggota, unggah foto, RSVP, obrolan terenkripsi.

---

## Langkah 1 — Ambil Paket Siap Upload (`sanak-aapanel.zip`)

1. Dorong (*push*) perubahan ke GitHub Anda.
2. Buka tab **Actions** → pilih workflow **Build Siap Upload aaPanel** terbaru yang sukses.
3. Unduh artifact **`sanak-aapanel`** lalu ekstrak.
   - Pastikan di dalam hasil ekstrak **langsung terdapat**:
     - `index.html`
     - `assets/`
     - `api/index.php`
     - `api/.htaccess`
     - `api/data/`
     - `api/nginx-rewrite.conf`
     - `.htaccess`
   - **Penting:** Jangan upload `index.html` mentah dari root source code (yang masih memanggil `/src/main.tsx`), karena itu yang menyebabkan halaman blank putih.

---

## Langkah 2 — Buat Website PHP di aaPanel

1. Buka aaPanel → menu **Website** → **PHP Project** → **Add Site**.
2. Isi konfigurasi:
   - **Domain:** `silsilah.iqom.my.id`
   - **Document Root:** `/www/wwwroot/silsilah.iqom.my.id`
   - **Database:** **Do not create** (karena sudah memakai SQLite otomatis!)
   - **PHP Version:** **PHP 8.1 / 8.2 / 8.3**
3. Pastikan ekstensi **`pdo_sqlite`** aktif:
   - **App Store → PHP 8.x → Settings → Install extensions →** cek `pdo_sqlite` / `sqlite3` (umumnya sudah aktif bawaan aaPanel).
4. Upload seluruh isi folder `sanak-aapanel` ke `/www/wwwroot/silsilah.iqom.my.id` (pastikan file tersembunyi `.htaccess` ikut terupload).
5. Pastikan izin folder `api/data/` dapat ditulis oleh user `www`:
   - Di File Manager aaPanel → klik kanan folder `api/data` → **Permission** → pilih **`755`** dan owner **`www`**.

---

## Langkah 3 — Atur URL Rewrite (Nginx)

Jika aaPanel Anda memakai **Nginx** (default):
1. Klik domain **`silsilah.iqom.my.id`** → tab **URL Rewrite**.
2. Tempel isi file **`api/nginx-rewrite.conf`** berikut, lalu klik **Save**:

```nginx
location ^~ /api/data/ {
    deny all;
    return 403;
}
location ~* \.(db|sqlite|sqlite3|wal|shm)$ {
    deny all;
    return 403;
}

rewrite "^/api/(?!index\.php)(.*)$" /api/index.php?route=/$1 last;

if (!-e $request_filename) {
    rewrite ^(.*)$ /index.html last;
}
```

Jika aaPanel Anda memakai **Apache**, tidak perlu konfigurasi manual karena file `.htaccess` dan `api/.htaccess` sudah otomatis bekerja (pastikan `mod_rewrite` aktif).

---

## Langkah 4 — Cek Cloudflare Tunnel & Tes API

1. Di **Cloudflare Zero Trust → Networks → Tunnels → Public Hostname**, arahkan `silsilah.iqom.my.id` ke Web Server aaPanel:
   - **Service Type:** `HTTP`
   - **URL:** `127.0.0.1:80`
2. Buka **`https://silsilah.iqom.my.id/api/health`** di browser.
   - Jika berhasil, akan tampil:
     ```json
     {"ok":true,"database":"SQLite (PHP PDO)","phpVersion":"8.x.x","version":1}
     ```
3. Buka **`https://silsilah.iqom.my.id/api/data/sanak.db`** — pastikan muncul **403 Forbidden** (artinya database aman tidak bisa diunduh orang lain).
4. Buka **`https://silsilah.iqom.my.id`**, daftar akun pertama Anda → otomatis menjadi **Super Admin**.

---

## Backup & Update Versi Baru

- **Backup mudah:** Login sebagai Pengurus Inti / Super Admin → **Pengurus → Akses & Cadangan → Ekspor Data (.json)**.
- **Backup file SQLite:** Salin file `api/data/sanak.db` ke komputer/cloud Anda.
- **Saat update aplikasi:** Timpa file hasil build terbaru **tanpa menghapus folder `api/data/`**, agar seluruh akun dan data silsilah keluarga tetap aman.

---

## Catatan Pemecahan Masalah

- **Blank putih:** Pastikan yang diupload adalah isi `dist/` dari GitHub Actions (`sanak-aapanel.zip`), bukan file source mentah.
- **`Ekstensi PHP pdo_sqlite belum aktif`:** Aktifkan ekstensi `pdo_sqlite` di pengaturan PHP 8.x aaPanel lalu restart PHP.
- **Error `404` pada `/api/health`:** Pastikan blok URL Rewrite di Langkah 3 sudah disimpan.
- **Gagal menulis database (`readonly database`):** Ubah permission folder `api/data` menjadi `755` dengan owner **`www`**.
- **Anggota lupa kata sandi:** Minta **Super Admin** mengganti kata sandi sementara di menu **Pengurus → Role & Hirarki**.
