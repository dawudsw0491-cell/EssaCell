"use client";

export default function BackupPage() {
  return (
    <main className="content maintenance-page">
      <section className="panel" style={{ marginTop: 0 }}>
        <div className="panel-heading">
          <div>
            <h2 className="panel-title">Cadangkan Database</h2>
            <p className="panel-copy">Cadangan data ESA CELL disusun dalam lembar yang saling terhubung untuk dibuka dan diolah melalui Google Sheets.</p>
          </div>
        </div>
        <div className="maintenance-status">
          <span className="maintenance-status-dot" />
          <div>
            <strong>Integrasi Google Sheets belum tersambung</strong>
            <p className="panel-copy">Pembuatan lembar Google Sheets dan pengunduhan cadangan belum diaktifkan. Tidak ada cadangan yang dibuat pada halaman ini.</p>
          </div>
        </div>
      </section>
      <section className="panel">
        <h2 className="panel-title">Rancangan lembar cadangan</h2>
        <p className="panel-copy">Setiap lembar akan memiliki hubungan berdasarkan ID transaksi, produk, varian, dan unit. Ringkasan akan memakai rumus yang membaca data dari lembar sumber.</p>
        <div className="maintenance-sheet-grid">
          {[
            ["Ringkasan", "Ikhtisar jumlah data, persediaan, penjualan, dan nilai keuangan."],
            ["Master Produk", "Produk dan varian sebagai acuan data persediaan."],
            ["Penerimaan & Unit", "Penerimaan stok dan identitas IMEI/SN setiap unit."],
            ["Pergerakan Stok", "Riwayat perubahan stok yang terhubung ke unit dan transaksi."],
            ["Penjualan", "Transaksi, rincian unit terjual, dan metode pembayaran."],
            ["Retur", "Retur pelanggan dan supplier beserta nilai pengembaliannya."],
            ["Akuntansi", "Jurnal, rincian debit-kredit, modal, dan penarikan laba."],
            ["Stock Opname", "Sesi, hasil hitung, dan selisih persediaan."]
          ].map(([title,description]) => (
            <article className="maintenance-sheet-card" key={title}>
              <strong>{title}</strong>
              <span>{description}</span>
            </article>
          ))}
        </div>
      </section>
      <section className="panel">
        <h2 className="panel-title">Koneksi yang diperlukan</h2>
        <p className="panel-copy">Agar sistem dapat membuat Google Sheets langsung di Google Drive dan mengunduhnya, aplikasi memerlukan otorisasi Google Sheets/Drive melalui OAuth atau layanan backend yang terhubung ke akun Google. Koneksi tersebut belum tersedia pada integrasi aplikasi saat ini.</p>
        <button className="primary-button" type="button" disabled>Cadangkan dan unduh</button>
      </section>
    </main>
  );
}
