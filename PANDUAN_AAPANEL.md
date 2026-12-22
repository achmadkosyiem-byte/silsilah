# Panduan Deploy Sanak ke aaPanel + Cloudflare Tunnel (Tanpa CLI & Tanpa Firebase)

Aplikasi ini sudah **bebas Firebase sepenuhnya** dan dilengkapi workflow otomatis agar Anda **tidak perlu mengetik perintah terminal** untuk membuat folder `dist`.

## 1. Ambil File Siap Upload dari GitHub
1. Sinkronkan/push proyek ini ke repositori GitHub Anda.
2. Buka repositori di GitHub → tab **Actions**.
3. Tunggu workflow **Build Siap Upload aaPanel** selesai (centang hijau).
4. Klik proses tersebut → bagian **Artifacts** → unduh **`sanak-aapanel`** (file `.zip`).

> Di dalam file `.zip` ini sudah berisi `index.html` versi produksi (`/assets/index-....js`), folder `assets/`, `sw.js`, `manifest.webmanifest`, ikon PWA, dan `.htaccess`.

## 2. Pasang di aaPanel
1. Buka **Website → Add Site**.
2. Isi **Domain name** sesuai domain publik Anda (contoh: `silsilah.domainanda.com`).
3. Pada **PHP version**, pilih **Pure Static** → klik **Submit**.
4. Masuk ke **Files** → buka folder situs (`/www/wwwroot/silsilah.domainanda.com/`).
5. Hapus seluruh file lama (terutama kode sumber mentah jika sebelumnya sempat ter-upload).
6. **Upload** file `sanak-aapanel.zip` → klik kanan → **Unzip**.
7. Pastikan `index.html`, folder `assets/`, `sw.js`, dan `manifest.webmanifest` berada **langsung di dalam** `/www/wwwroot/silsilah.domainanda.com/` (bukan di dalam subfolder `dist/`).

## 3. URL Rewrite (Jika Menggunakan Nginx)
Buka **Website → klik domain → tab URL rewrite**, tempelkan aturan berikut lalu klik **Save**:

```nginx
location / {
  try_files $uri $uri/ /index.html;
}
```

*(Jika menggunakan **Apache**, file `.htaccess` sudah ikut terpasang otomatis dari paket build.)*

## 4. Pengaturan Cloudflare Tunnel
1. **Jangan aktifkan Force HTTPS / Let's Encrypt di aaPanel** agar tidak terjadi redirect loop.
2. Di **Cloudflare Zero Trust → Networks → Tunnels → Public Hostname**:
   - **Domain**: `silsilah.domainanda.com`
   - **Service Type**: `HTTP`
   - **URL**: `127.0.0.1:80` *(atau port khusus situs aaPanel Anda)*.
3. Biarkan mode caching Cloudflare di **Standard** agar pembaruan `sw.js` dan `index.html` selalu terbaca.

## 5. Cara Masuk & Cadangan Data (Tanpa Firebase)
- Tidak perlu pengaturan domain di Firebase atau database luar.
- Saat pertama kali membuka situs, pilih tab **Daftar Baru**. **Akun pertama otomatis menjadi Pengurus Keluarga** (kata sandi disimpan terenkripsi dengan hash PBKDF2 di browser).
- Data keluarga tersimpan lokal di browser masing-masing perangkat. Untuk mencadangkan atau memindahkan data antar perangkat, buka menu **Pengurus → Keamanan & Cadangan → Ekspor Data (.json) / Impor File Cadangan (.json)**.

## 6. Cara Cek Sudah Berhasil
Buka situs Anda → tekan **`Ctrl + Shift + R`** → **`Ctrl + Shift + I`** → tab **Elements**.
Pastikan baris `<script>` berbunyi `/assets/index-....js` (bukan `/src/main.tsx`).
