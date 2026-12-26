# Notifikasi Aktivitas Sistem ESA CELL

## Perilaku
- Panel notifikasi berada di header global dan dapat ditutup dengan klik di luar panel atau tombol Escape.
- Pemantauan aktivitas berjalan selama pengguna masuk, terlepas dari panel sedang terbuka atau tertutup.
- Perubahan pada sumber yang tercakup memicu pemuatan ulang melalui Supabase Realtime; beberapa perubahan beruntun digabung dengan jeda 250 ms.
- Suara hanya diputar untuk aktivitas baru setelah pemuatan awal, jika pengaturan suara pengguna aktif.
- Status baca dan pengaturan suara disimpan per pengguna pada localStorage browser; keduanya tidak disinkronkan lintas perangkat.
- Maksimal 40 aktivitas terbaru ditampilkan.
- Data dibaca dari tabel transaksi dan audit yang sudah ada. Tidak dibuat tabel transaksi atau tabel log baru.

## Sumber aktivitas yang dibaca
| Modul | Sumber | Aktivitas |
|---|---|---|
| Master Data | products | Produk dibuat atau perubahan terakhir yang tercermin pada updated_at |
| Master Data / Persediaan | product_variants | SKU dibuat; pembuatan varian awal digabung secara tampilan dengan pembuatan produk |
| Persediaan | stock_receipts, stock_receipt_items | Satu aktivitas per penerimaan; rincian unit dibaca dari item penerimaan |
| Persediaan | inventory_units, inventory_unit_audit | Data unit dan perubahan unit yang memang tercatat pada audit |
| Persediaan | stock_ledger | RETURN, STOCK_ADJUSTMENT, REVERSAL; gerakan yang sudah tercakup dalam dokumen retur tidak ditampilkan ulang |
| Stock Opname | stock_opname_sessions, stock_opname_lines | Sesi dan hasil hitung; perubahan status sesi menghasilkan identitas aktivitas berbeda |
| Penjualan | sales_transactions, sales_transaction_items, sales_tradeins | Satu aktivitas per transaksi; rincian barang dan trade-in disertakan dalam detail transaksi |
| Penjualan | sales_invoices | Penerbitan invoice opsional sebagai aktivitas dokumen tersendiri |
| Retur | customer_returns | Pencatatan retur dan perubahan status/waktu pengembalian dana |
| Retur | supplier_returns, supplier_return_items | Pencatatan retur supplier dan perubahan status/waktu pengembalian dana |
| Keuangan | owner_fund_transfers | Pemindahan dana ke Owner |
| Keuangan | cash_flow_transactions | Perpindahan Kas/Bank |
| Keuangan | accounting_journals, accounting_journal_lines | Jurnal untuk sumber yang memang dipilih sebagai aktivitas: modal awal, modal Owner, dan pelunasan utang pembelian unit |
| Keuangan | accounting_closebooks | Riwayat penutupan periode yang masih tersimpan pada tabel |

## Realtime
Tabel berikut dipublikasikan ke `supabase_realtime` agar perubahan dapat memicu pemuatan ulang aktivitas:
- accounting_journal_lines
- cash_flow_transactions
- customer_returns
- inventory_unit_purchase_funding
- owner_fund_transfers
- sales_tradeins
- supplier_return_items
- supplier_returns

Tabel komitmen dan realisasi modal investor tidak menjadi sumber aktivitas ESA CELL dan tidak dibaca atau diikuti oleh panel ini.

## Akses dan batasan
- Query memakai Supabase client dengan sesi pengguna yang sedang login dan tetap tunduk pada kebijakan RLS.
- Tidak membaca `user_profiles` untuk menampilkan nama pelaku.
- Pelaku hanya dapat ditampilkan sebagai pengguna aktif atau pengguna lain jika identitasnya tersedia pada data sumber; nama tidak direkayasa.
- Perubahan varian setelah dibuat belum memiliki tabel audit historis khusus. Perubahan master produk hanya dapat dikenali dari `updated_at`, bukan seluruh riwayat nilai sebelumnya.
- Pengaturan aplikasi, login/logout, serta perubahan yang tidak menghasilkan catatan pada tabel transaksi/audit yang disebutkan belum mempunyai sumber aktivitas historis.
- `inventory_unit_purchase_funding` dipantau sebagai pemicu perubahan penerimaan/pembiayaan unit, tetapi tidak dibuat sebagai notifikasi terpisah agar satu penerimaan tidak menghasilkan aktivitas ganda.
- Suara browser tetap bergantung pada dukungan dan kebijakan audio browser/perangkat. Jika browser menolak pemutaran audio, notifikasi visual tetap berjalan.

## Verifikasi
- Struktur kolom, tabel, kebijakan SELECT, dan publikasi Realtime diperiksa pada project Supabase ESA CELL.
- Penambahan delapan tabel ke publikasi Realtime diterapkan melalui migration dan file migration disimpan pada branch GitHub.
- Build, lint, serta uji penerimaan UI lintas modul belum dijalankan. Pengujian transaksi tetap harus dilakukan melalui alur aplikasi, bukan SQL langsung.
