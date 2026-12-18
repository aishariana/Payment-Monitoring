# Payment Monitoring — InJourney Hospitality

Platform web **Multi–Master Table Planning**, pemantauan **Tagihan & Invoice Hotel (8 kolom)**, dan **Timeline Pembayaran (Gantt Chart Horizontal)** dengan antarmuka **putih clean**, dibangun menggunakan **Next.js App Router + TypeScript + Tailwind CSS v4**.

## Fitur Utama

- **5 Menu Utama Terfokus:**
  1. **Master Table** — tampilan spreadsheet *sticky* dengan 8 kolom tagihan hotel siap pakai, validasi kondisional **Status Pembayaran = `Sudah Bayar` wajib mengisi `Bank Pembayaran`**, sorotan baris (*Orange* / *Blue*), `Close Project` per kolom & `Close All Project`, modal Detail ringkas, serta Import Excel cerdas & Export `.xlsx` / `.csv` UTF-8 BOM.
  2. **Timeline** — Gantt Chart horizontal bulanan (skala normal, garis merah **Today**, label sejajar Today saat melintasi hari ini, warna status lunas abu-abu tanpa alarm overdue, pemisahan lane aktif vs Closed, pin pengingat berlabel, ringkasan nominal `Belum Bayar` vs `Sudah Bayar`, dan tombol update `Sudah Bayar + Bank` langsung).
  3. **Edit Column Table** *(Super Admin)* — 12 tipe kolom umum, tanpa kolom terkunci (seluruh kolom bebas diubah tipenya secara live maupun dihapus), mode aman edit 1 baris, dan drag-and-drop urutan kolom.
  4. **Log Aktivitas** *(Super Admin)* — audit trail kronologis dengan filter Master Table, aksi, username, rentang tanggal, paginasi, dan auto-purge retensi.
  5. **User & Access Management** *(Super Admin)* — First-Time Setup (`/setup`), login username + brute-force lockout (5 gagal = kunci 15 menit), 3 role (`super_admin`, `editor`, `viewer`), 3 cakupan akses (`all`, `tables`, `custom`), reset password & nonaktifkan akun dengan invalidasi sesi seketika.
- **Multi–Master Table Independen:** Template Kosong (default), Tagihan & Invoice Hotel (8 kolom), Kontrak & Vendor, Rencana Kerja / Proyek, serta Duplikasi Struktur dari tabel lain.

## Menjalankan Uji Coba di Local

Prasyarat: **Node.js 22.5+ / 24+** (sudah memiliki `node:sqlite` bawaan untuk database lokal instan tanpa perlu setup cloud terlebih dahulu).

```bash
npm install
npm run dev
```

1. Buka `http://localhost:3000`.
2. Pada kunjungan pertama, aplikasi otomatis mengarahkan ke **`/setup`** untuk membuat akun **Super Admin** pertama (setelah selesai, `/setup` otomatis nonaktif permanen).
3. Tabel contoh **`Tagihan & Invoice Hotel`** dengan 4 baris data contoh (Sudah Bayar, Mendekati Jatuh Tempo, Lewat Jatuh Tempo, dan Aman) otomatis tersedia untuk uji coba.
4. Untuk membersihkan data contoh tanpa menyentuh data asli:
   - Melalui tombol **Bersihkan Data Contoh** di modal `+ Kelola Master Table`, atau
   - Via CLI: `npm run purge-demo`

## Perintah Pengujian & Build

```bash
npm run test      # Jalankan seluruh test suite Vitest
npm run lint      # Cek ESLint
npm run build     # Build produksi & cek TypeScript strict
```

## Dokumentasi Lanjutan

- Panduan Deploy ke Vercel + Supabase (saat siap produksi): [docs/DEPLOY_VERCEL_SUPABASE.md](docs/DEPLOY_VERCEL_SUPABASE.md)
- Panduan Pengguna 5 Menu Utama: [docs/USER_MANUAL.md](docs/USER_MANUAL.md)
