# The Mummy Tactical Motor

Web aplikasi operasional bengkel **The Mummy Tactical Motor** (`mummytactical.pemstd.my.id`) berbasis **HTML, CSS, dan JavaScript statis** dengan backend **Supabase** (Postgres + Data API + Realtime).

## Daftar Route & Prioritas Perangkat
- `/` & `/home/` — Informasi bengkel & CTA Booking/Konsultasi (**Mobile-first: iPhone 12 Pro 390px**)
- `/booking/` — Katalog jasa, form booking dinamis (oli stok check, layanan panggilan + consent UU PDP + peta radius 5 km), antrean real-time, QR DP, & peta OTW 30 detik (**Mobile-first, 2 kolom di desktop**)
- `/bayar/` — Simulasi pembayaran QRIS untuk DP Rp 20.000 maupun pelunasan akhir (**Mobile-first**)
- `/mekanik/` — Antrean tugas aktif (1 kartu per mekanik), timer berjalan maju, pengambilan stok gudang (hanya stok > 0), & konfirmasi ketik nama jasa (**Mobile-first**)
- `/kasir/` — POS cockpit antrean pelanggan (terlama di kiri atas), notifikasi suara + auto-open layanan panggilan, verifikasi WA, pilih mekanik, override harga dengan alasan min. 10 karakter, Cash/QRIS, cetak struk & arsip e-Nota (**Desktop-first**)
- `/owner/` — Dashboard analitik, pemisahan omzet jasa vs suku cadang, log audit override kasir, stok & prediksi restock otomatis ke pengeluaran, CRM anonimisasi UU PDP, CRUD karyawan + bayar gaji, CRUD pengeluaran (Owner only), papan SOP internal, & arsip e-Nota (**Tablet-first: iPad Mini 6 744px**)

## PIN Demo Staf
- **Made Wirawan** (Mekanik): `1111`
- **Komang Adi** (Mekanik): `2222`
- **Putu Sari** (Kasir): `3333`
- **Bli Gede** (Owner): `0000`

## Deploy ke Cloudflare Pages (`mummytactical.pemstd.my.id`)
1. Push folder ini ke repository GitHub/GitLab, **atau** upload langsung via Cloudflare Dashboard -> **Workers & Pages** -> **Create** -> **Pages** -> **Direct Upload** (atau `npx wrangler pages deploy . --project-name mummytactical`).
2. Build command: *(kosongkan / tidak perlu build step)*
3. Build output directory: `.` (root folder)
4. Masuk ke **Custom domains** di project Pages -> tambahkan `mummytactical.pemstd.my.id` (pastikan domain `pemstd.my.id` sudah berada di Cloudflare DNS agar CNAME otomatis terpasang).
