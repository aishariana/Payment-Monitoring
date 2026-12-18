# Panduan Deployment Produksi — Vercel + Supabase

Panduan ini digunakan setelah uji coba lokal selesai dan aplikasi siap di-deploy ke **Vercel** dan **Supabase (PostgreSQL + Auth + RLS)**.

---

## 1. Buat Project Supabase

1. Login ke [Supabase Dashboard](https://supabase.com/dashboard) dan klik **New Project**.
2. Pilih region terdekat (mis. **Singapore / `ap-southeast-1`**) dan simpan password database dengan aman.
3. Setelah project aktif, buka **Project Settings → API** dan catat:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public key` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role secret key` → `SUPABASE_SERVICE_ROLE_KEY` *(khusus server API Routes, jangan pernah diekspos ke client)*.

## 2. Jalankan Migrasi SQL & Kebijakan RLS

1. Buka **SQL Editor** di Supabase Dashboard (atau gunakan Supabase CLI `supabase db push`).
2. Jalankan seluruh isi berkas:
   - `supabase/migrations/001_initial_schema.sql`
3. Verifikasi pada **Table Editor** bahwa 8 tabel telah terbentuk dan **RLS Enabled** aktif pada semua tabel:
   - `master_tables`, `table_columns`, `records`, `record_values`, `profiles`, `user_access`, `audit_logs`, `login_attempts`.
4. Verifikasi fungsi helper RLS (`is_super_admin()`, `is_editor_or_admin()`, `can_access_table()`, `can_access_record()`) terpasang di schema `public`.

## 3. Konfigurasi Environment Variables di Vercel

1. Push repository ke GitHub/GitLab/Bitbucket, lalu impor project di [Vercel](https://vercel.com/new).
2. Di **Project Settings → Environment Variables**, tambahkan variabel berikut (lihat `.env.example`):

| Variable | Contoh / Keterangan |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key dari Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key (Server-only, **jangan** berawalan `NEXT_PUBLIC_`) |
| `APP_DEADLINE_SOON_DAYS` | `30` |
| `APP_REMINDER_SOON_DAYS` | `14` |
| `APP_AUDIT_RETENTION_DAYS` | `180` |
| `CRON_SECRET` | String acak kuat untuk melindungi `/api/cron/maintenance` |

## 4. Deploy Produksi & Cron Maintenance

1. Klik **Deploy** di Vercel (atau jalankan `vercel --prod`).
2. Berkas `vercel.json` sudah mendaftarkan cron harian (`0 2 * * *`) ke `/api/cron/maintenance` untuk membersihkan `audit_logs` lebih tua dari `APP_AUDIT_RETENTION_DAYS`.
3. Pastikan header keamanan pada `next.config.ts` (`CSP`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`) aktif di respons HTTP produksi.

## 5. Setup Super Admin Pertama & Custom Domain

1. Akses domain produksi Anda → sistem otomatis mengarahkan ke `/setup` selama tabel `profiles` masih kosong.
2. Buat akun **Super Admin** pertama (gunakan password minimal 8 karakter yang kuat).
3. Setelah tersimpan, `/setup` otomatis terkunci (`403` / redirect ke `/login`).
4. Pasang domain resmi perusahaan melalui **Vercel → Project Settings → Domains**, lalu sesuaikan URL Redirect pada **Supabase → Authentication → URL Configuration**.
5. Ganti aset logo resmi perusahaan di `public/img/logo-injourney-hospitality.png` dan `public/img/favicon.png` bila diperlukan sebelum rilis publik.
