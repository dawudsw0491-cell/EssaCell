"use client";

const clearItems = [
  "Master produk dan varian",
  "Penerimaan stok, unit IMEI/SN, dan pergerakan persediaan",
  "Penjualan, rincian transaksi, pembayaran, dan invoice",
  "Retur pelanggan dan supplier",
  "Sesi serta rincian Stock Opname",
  "Jurnal, transaksi kas, modal, dan penarikan laba"
];
const keepItems = [
  "Akun login dan role pengguna",
  "Konfigurasi akun dan pengaturan sistem",
  "Struktur tabel, relasi, dan indeks database",
  "Fungsi database, pemicu, dan kebijakan akses",
  "Riwayat migrasi dan alur kerja aplikasi"
];

export default function DatabaseResetPage() {
  return (
    <main className="content">
      <section className="panel" style={{ marginTop: 0 }}>
        <div className="panel-heading">
          <div>
            <h2 className="panel-title">Reset Database</h2>
            <p className="panel-copy">Membersihkan data operasional tanpa mengubah akun login, role, konfigurasi, struktur, dan fungsi sistem. Proses hanya boleh dilakukan setelah cadangan database penuh berhasil dibuat dan pemulihannya teruji.</p>
          </div>
        </div>
        <div className="module-card" style={{ marginTop: 16 }}>
          <h3>Reset belum dapat dijalankan</h3>
          <p style={{ minHeight: 0 }}>Buat cadangan database penuh melalui Supabase Dashboard atau Supabase CLI terlebih dahulu. Google Sheets bukan pengganti cadangan database dan otorisasi Google tidak membuka kunci reset.</p>
          <p style={{ minHeight: 0, marginTop: 10 }}>Setelah cadangan tersedia, pengelola wajib memeriksa isi berkas dan menguji pemulihan pada lingkungan terpisah. Reset tetap dikunci sampai pemeriksaan tabel, relasi, serta pengecualian data sistem selesai.</p>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2 className="panel-title">Cakupan reset</h2>
            <p className="panel-copy">Pemisahan data yang dihapus dan data yang tetap dipertahankan.</p>
          </div>
        </div>
        <div className="module-grid" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
          <article className="module-card">
            <span className="module-index">DIHAPUS</span>
            <h3>Data operasional</h3>
            <ul style={{ color: "#d7e4f2", paddingLeft: 20, margin: "12px 0 0", lineHeight: 1.9 }}>{clearItems.map(item => <li key={item}>{item}</li>)}</ul>
          </article>
          <article className="module-card">
            <span className="module-index">DIPERTAHANKAN</span>
            <h3>Data sistem dan akses</h3>
            <ul style={{ color: "#d7e4f2", paddingLeft: 20, margin: "12px 0 0", lineHeight: 1.9 }}>{keepItems.map(item => <li key={item}>{item}</li>)}</ul>
          </article>
        </div>
      </section>
      <section className="panel">
        <h2 className="panel-title">Pemeriksaan sebelum reset</h2>
        <p className="panel-copy">Reset baru dapat diaktifkan setelah seluruh syarat berikut dipenuhi.</p>
        <ol className="panel-copy" style={{ paddingLeft: 20, lineHeight: 2 }}>
          <li>Cadangan penuh dibuat melalui Supabase dan berkasnya dapat dibaca.</li>
          <li>Pemulihan cadangan berhasil diuji pada lingkungan terpisah; akun, role, konfigurasi, dan fungsi sistem tetap utuh.</li>
          <li>Daftar tabel operasional dan tabel yang dipertahankan telah diverifikasi.</li>
          <li>Penghapusan data diuji tanpa menghapus role, konfigurasi, atau fungsi sistem.</li>
          <li>Proses reset berjalan dalam satu transaksi agar kegagalan dapat dibatalkan.</li>
        </ol>
        <button className="remove-button" type="button" disabled>Reset Database</button>
      </section>
    </main>
  );
}
