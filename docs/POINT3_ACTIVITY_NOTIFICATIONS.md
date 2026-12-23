# Point 3 — Notifikasi Aktivitas Sistem

## Implementasi
- Notification center berada di header global dan menggunakan tema Midnight Blue.
- Data dibaca dari tabel transaksi/audit yang sudah ada; tidak membuat tabel transaksi atau log duplikat.
- Daftar diperbarui saat panel dibuka dan otomatis setiap 60 detik.
- Aktivitas dapat dibuka ke modal detail, lalu pengguna dapat menuju modul terkait.
- Status baca disimpan per user pada localStorage browser. Status baca tidak disinkronkan lintas perangkat.
- Maksimal 40 aktivitas terbaru ditampilkan setelah penggabungan sumber.

## Sumber aktivitas
| Kategori | Sumber | Aturan |
|---|---|---|
| Master Data | products, product_variants | Product create/update terakhir; variant create |
| Penjualan | sales_transactions | Satu event per transaksi |
| Invoice | sales_invoices | Event dokumen invoice terpisah dari penjualan |
| Stock Input | stock_receipts | Satu event per dokumen penerimaan |
| Inventory | inventory_unit_audit | Perubahan identitas/detail/void/missing |
| Inventory | stock_ledger | Hanya RETURN, STOCK_ADJUSTMENT, REVERSAL; mengecualikan STOCK_INPUT dan SALE agar tidak menggandakan receipt/penjualan |
| Stock Opname | stock_opname_sessions | Satu event per sesi, memakai posted_at bila tersedia |
| Accounting | accounting_expenses, accounting_profit_withdrawals | Aktivitas sumber; jurnal otomatis tidak ditampilkan ulang |
| Accounting | accounting_closebooks | Penutupan periode |
| Accounting | accounting_journals | Hanya OPENING_CAPITAL; jurnal turunan aktivitas lain dikecualikan |

## Akses dan keamanan
- Query dilakukan melalui Supabase client dengan sesi pengguna yang sedang login.
- Sumber yang digunakan memiliki kebijakan SELECT/ALL untuk authenticated yang diverifikasi di Supabase.
- Tidak membaca user_profiles karena tabel tersebut sengaja deny-by-default tanpa policy SELECT.
- Pelaku ditampilkan sebagai "Anda" bila actor ID sama dengan user aktif, "Pengguna lain" bila berbeda. Nama lengkap tidak direkayasa atau diambil dengan melewati RLS.
- Tidak ada perubahan database atau migration pada tahap ini.

## Batasan yang teridentifikasi
- Tidak ada tabel audit untuk perubahan variant setelah dibuat.
- Riwayat perubahan master product hanya dapat menampilkan nilai terakhir melalui updated_at, bukan setiap perubahan.
- Belum ada sumber data di schema aktif untuk perubahan pengaturan, login/logout, atau aktivitas modul yang tidak tercatat di tabel-tabel di atas.
- Karena itu, notifikasi mencakup aktivitas yang sudah tercatat, bukan klaim bahwa seluruh perubahan sistem sudah diaudit secara historis.
- Saat ini status baca tersimpan di browser/perangkat, bukan lintas perangkat.

## Verifikasi
- Struktur tabel, kolom, dan kebijakan RLS sumber diperiksa dari project Supabase aktif.
- Hitungan data saat implementasi: stock_opname_sessions 1 baris; sumber aktivitas lainnya yang diperiksa 0 baris. Panel dapat terlihat hampir kosong sampai aktivitas baru terjadi.
- File komponen dan stylesheet telah tersimpan di branch GitHub.
- Build, lint, dan UI acceptance test belum dijalankan. Deployment tidak dilakukan.
