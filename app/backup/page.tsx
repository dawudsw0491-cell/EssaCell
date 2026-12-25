"use client";

const sheets = [
  ["Ringkasan", "Ikhtisar persediaan, penjualan, nilai aset, dan saldo keuangan."],
  ["Master Produk", "Data produk dan varian sebagai acuan identitas unit."],
  ["Penerimaan Stok", "Nomor penerimaan, sumber barang, dan rincian penerimaan."],
  ["Unit Persediaan", "Identitas IMEI/SN, SKU, HPP, dan status setiap unit."],
  ["Pergerakan Stok", "Riwayat masuk, keluar, penjualan, dan retur per unit."],
  ["Penjualan", "Transaksi, rincian barang, harga jual, dan pembayaran."],
  ["Retur", "Retur pelanggan dan supplier beserta nilai pengembaliannya."],
  ["Akuntansi", "Jurnal, modal, arus kas, dan penarikan laba."],
  ["Stock Opname", "Sesi pemeriksaan fisik dan hasil penyesuaian."]
];

export default function BackupPage() {
  return (
    <main className="content">
      <section className="panel" style={{ marginTop: 0 }}>
        <div className="panel-heading">
          <div>
            <h2 className="panel-title">Cadangkan Database</h2>
            <p className="panel-copy">Cadangan ESA CELL dirancang sebagai satu buku Google Sheets dengan lembar data yang saling terhubung.</p>
          </div>
        </div>
        <div className="stat-grid" style={{ gridTemplateColumns: "repeat(3,minmax(0,1fr))", marginTop: 16 }}>
          <article className="stat-card"><span className="stat-label">Bentuk cadangan</span><div className="stat-value">Google Sheets</div></article>
          <article className="stat-card"><span className="stat-label">Hubungan data</span><div className="stat-value">Antarlembar</div></article>
          <article className="stat-card"><span className="stat-label">Status koneksi</span><div className="stat-value">Belum terhubung</div></article>
        </div>
        <p className="error-message" style={{ marginTop: 16, textAlign: "left" }}>
          Google Sheets dan Google Drive belum diotorisasi pada aplikasi. Karena itu, pembuatan cadangan dan unduhan belum dapat dijalankan.
        </p>
        <div className="submit-row" style={{ justifyContent: "flex-start", marginBottom: 0 }}>
          <button className="primary-button" type="button" disabled>Cadangkan dan unduh</button>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2 className="panel-title">Susunan lembar cadangan</h2>
            <p className="panel-copy">Ringkasan menggunakan rumus dari lembar sumber. Hubungan antarlembar memakai ID transaksi, ID produk, ID varian, dan ID unit.</p>
          </div>
        </div>
        <div className="module-grid">
          {sheets.map(([title, description], index) => (
            <article className="module-card" key={title}>
              <span className="module-index">{String(index + 1).padStart(2, "0")}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="panel">
        <h2 className="panel-title">Rumus dan keterkaitan data</h2>
        <p className="panel-copy">Rumus akan ditempatkan pada lembar Ringkasan dan kolom perhitungan yang relevan, bukan menggantikan data sumber. Nilai persediaan, jumlah unit tersedia, omzet, HPP, laba, dan saldo jurnal dihitung dari lembar transaksi terkait.</p>
      </section>
    </main>
  );
}
