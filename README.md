# Brigade State

Aplikasi web berbasis **Next.js (App Router + TypeScript + Tailwind CSS + Framer Motion)** dengan desain 3 slide sesuai `BrigadeState.pdf` dan lapisan keamanan autentikasi sisi server.

## Fitur Utama & Animasi
1. **Slide 1 — Splash Screen**
   - Animasi *fade-in* layar, background wave, logo Akpol (kiri atas), logo Polri (kanan atas), dan tipografi `BRIGADE STATE`.
   - Teks `TAP ANYWHERE TO CONTINUE` berkedip halus pada rentang transparansi **0% – 60%**.
2. **Slide 2 — Passcode Screen**
   - Transisi halus `BRIGADE STATE` naik ke atas.
   - 6 slot PIN kaca (*glassmorphism*) muncul satu per satu dengan animasi *fade-in* dan *slide-up*.
   - Teks `ENTER THE PASSCODE` berkedip halus pada rentang transparansi **0% – 60%**.
   - Jika passcode salah, `ENTER THE PASSCODE` berganti menjadi `WRONG PASSWORD` disertai efek getar halus pada slot PIN.
3. **Slide 3 — Dashboard**
   - Transisi elegan *slide-up* dan *fade-in* untuk setiap elemen: header `BRIGADE STATE`, 6 ikon `APK ICON` (grid 2×3), jam waktu nyata (WIB, format `12.00`), dan tanggal bahasa Indonesia (`SELASA, 22 DESEMBER 2026`).
   - Tombol `LOCK` untuk mengakhiri sesi dengan aman.

## Arsitektur Keamanan
- **Verifikasi sisi server (`POST /api/auth/verify`)**: Passcode tidak pernah dikirim atau disimpan di bundle client.
- **Hashing & perbandingan konstan**: Menggunakan `crypto.scryptSync` (dengan *salt* unik) dan `crypto.timingSafeEqual` untuk mencegah *timing attack*.
- **Session Cookie aman**: Token ditandatangani dengan **HMAC-SHA256**, disimpan sebagai cookie `HttpOnly`, `SameSite=Lax`, dan `Secure` (di mode produksi).
- **Rate Limiting**: Perlindungan *brute-force* berbasis IP (maksimal 5 percobaan gagal per menit, respons `429 Too Many Requests`).
- **HTTP Security Headers**: Konfigurasi `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`, dan menonaktifkan `X-Powered-By`.

## Menjalankan Proyek
```bash
npm install
npm run dev
```

Passcode default untuk pengujian lokal di `.env.local`: **`123456`**

### Mengganti Passcode
Buat hash baru dengan perintah:
```bash
node -e "const c=require('crypto'); const s=c.randomBytes(16).toString('hex'); console.log(s+':'+c.scryptSync('PIN_6_DIGIT_BARU',s,64).toString('hex'))"
```
Lalu perbarui nilai `BRIGADE_PASSCODE_HASH` di `.env.local` (dan buat `SESSION_SECRET` acak baru untuk produksi).
