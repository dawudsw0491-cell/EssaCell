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
            <p className="panel-copy">Cadangan utama ESA CELL adalah berkas database yang dapat dipulihkan. Google Sheets hanya menjadi pilihan ekspor untuk melihat dan mengolah data, bukan syarat pencadangan.</p>
          </div>
        </div>
        <div className="module-card" style={{ marginTop: 16 }}>
          <h3>Prosedur pencadangan saat ini</h3>
          <p style={{ minHeight: 0 }}>Google Sheets belum diotorisasi, sehingga ekspor langsung ke Google Sheets belum tersedia. Pencadangan database tetap dapat dilakukan melalui Supabase Dashboard atau Supabase CLI oleh pengelola yang memiliki akses proyek.</p>
          <p style={{ minHeight: 0, marginTop: 10 }}>Simpan berkas cadangan di tempat aman di luar aplikasi. Pastikan berkas mencakup data operasional dan komponen database yang diperlukan untuk pemulihan. Uji pemulihan pada lingkungan terpisah sebelum menjadikannya dasar reset.</p>
          <p style={{ minHeight: 0, marginTop: 10 }}>Halaman ini belum menjalankan pencadangan otomatis dan tidak boleh dianggap sudah menghasilkan berkas cadangan.</p>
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
        <p className="panel-copy">Susunan sembilan lembar ini merupakan rancangan ekspor Google Sheets. Rumus dan hubungan antarlembar baru dapat digunakan setelah integrasi Google diotorisasi dan proses ekspor dibangun. Rancangan ini bukan bukti bahwa cadangan database sudah tersedia.</p>
      </section>
    </main>
  );
}
