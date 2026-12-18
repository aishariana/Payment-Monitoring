# Panduan Pengguna — Payment Monitoring

## 1. Akses Awal & Login

- **First-Time Setup (`/setup`):** Hanya muncul sekali saat aplikasi belum memiliki akun. Buat akun **Super Admin** pertama (username, nama lengkap, email, password minimal 8 karakter).
- **Login (`/login`):** Masuk menggunakan **username** dan **password**. Setelah 5 kali percobaan gagal berturut-turut, username akan dikunci otomatis selama 15 menit.
- **Profil (Sidebar Kiri Bawah):** Klik **Password** untuk mengganti password sendiri atau **Sign Out** untuk keluar.

---

## 2. Navigasi Multi–Master Table (Sidebar Kiri)

- Daftar **Master Table** di sidebar kiri menampilkan semua tabel yang dapat diakses beserta jumlah baris datanya.
- Klik nama tabel untuk berpindah tabel aktif.
- *(Super Admin)* Klik **`+ Kelola Master Table`** untuk:
  - Membuat Master Table baru dari 5 sumber: **Template Kosong (0 kolom)**, **Tagihan & Invoice Hotel (8 kolom)**, **Kontrak & Vendor**, **Rencana Kerja / Proyek**, atau **Duplikasi Struktur** dari tabel lain.
  - Mengatur urutan (`↑`/`↓`), mengubah nama/label kolom utama, menetapkan tabel default, menghapus tabel (minimal 1 tabel tetap dipertahankan), atau membersihkan data contoh.

---

## 3. Menu 1 — Master Table

- **Tambah & Edit Data:** Klik `+ Tambah Data` atau tombol `Edit` pada baris.
  - **Aturan Kondisional Pembayaran:** Ketika `Status Pembayaran` diubah ke **`Sudah Bayar`**, kolom **Pembayaran ke Bank Apa (`Bank Pembayaran`)** otomatis muncul dan wajib diisi. Ketika diubah kembali ke **`Belum Bayar`**, nilai bank otomatis dibersihkan.
  - **Close Project per Kolom:** Pada kolom tanggal yang tampil di Timeline, centang **`Close Project`** di kanan label kolom untuk menutup jadwal kolom tersebut secara terpisah.
- **Detail Ringkas:** Klik judul baris atau tombol `Detail` untuk melihat seluruh atribut serta tombol cepat **`Tandai Sudah Bayar`**, **`Ubah ke Belum Bayar`**, **`Edit`**, dan **`Close All Project` / `Buka Kembali (Reopen)`**.
- **Import Excel (.xlsx)** *(Super Admin)*: Unggah file `.xlsx` (mendukung header 1 baris & 2 baris, kolom grup `TRUE/FALSE`, auto-skip kolom `No`, warna baris orange/blue). Setelah impor sukses, tombol terkunci menjadi **`Import Berhasil`** untuk mencegah klik ganda.
- **Export:** Pilih **Export .xlsx** (*Tabel Aktif* atau *Semua Master Table Multi-Sheet*) atau **Export .csv** (UTF-8 BOM).

---

## 4. Menu 2 — Timeline

- Pilih cakupan **`Master Table Aktif`** atau **`Semua Master Table`**, serta rentang tahun (**`Rentang Dinamis`** atau tahun spesifik).
- Gunakan filter cepat (`Semua`, `Belum Bayar`, `Jatuh Tempo ≤ 30 Hari`, `Lewat Jatuh Tempo`, `Sudah Bayar / Closed`, `Tanggal Belum Lengkap`) dan kolom pencarian (Entitas, Hotel, Periode, Bank).
- Klik tombol **`Ke Hari Ini`** untuk langsung menggulir ke garis vertikal merah **Today**.
- Pada panel kiri, klik badge **`Belum Bayar`** (untuk Super Admin & Editor) untuk langsung menandai **`Sudah Bayar`** dan memasukkan **Bank Pembayaran**.
- Item berstatus **`Sudah Bayar`** atau **`Closed`** tampil berwarna abu-abu tenang tanpa alarm merah jatuh tempo.
- Arahkan kursor pada batang Gantt untuk tooltip instan, atau klik baris untuk membuka modal **Detail**.

---

## 5. Menu 3 — Edit Column Table *(Super Admin)*

- Mengelola skema kolom **Master Table aktif**. Seluruh kolom bersifat terbuka (tidak ada kolom terkunci) sehingga bebas diubah tipenya (12 tipe kolom), disembunyikan, dimasukkan ke Timeline, maupun dihapus.
- Klik **`Edit`** pada 1 baris untuk masuk mode edit aman, atau **`Atur Urutan`** untuk drag-and-drop (`⋮⋮`) dan panah `↑`/`↓`.

---

## 6. Menu 4 — Log Aktivitas *(Super Admin)*

- Menampilkan seluruh riwayat aktivitas secara kronologis (terbaru di atas) lengkap dengan filter **Master Table**, **Aksi**, **Username**, dan **Rentang Tanggal**.

---

## 7. Menu 5 — User & Access Management *(Super Admin)*

- Kelola akun dengan 3 role: **Super Admin**, **Editor**, dan **Viewer**.
- Untuk **Editor** dan **Viewer**, pilih 1 dari 3 cakupan akses:
  1. **Semua Master Table**
  2. **Pilih Master Table**
  3. **Kustom per Item** (dikelompokkan per Master Table)
- **Reset Password** dan **Nonaktifkan User** akan langsung memutus sesi aktif pengguna terkait. Sistem otomatis melindungi akun Super Admin aktif terakhir agar tidak terkunci keluar.
