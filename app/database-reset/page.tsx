"use client";

export default function DatabaseResetPage() {
  return (
    <main className="content maintenance-page">
      <section className="panel" style={{ marginTop: 0 }}>
        <div className="panel-heading">
          <div>
            <h2 className="panel-title">Reset Database</h2>
            <p className="panel-copy">Menghapus data operasional database tanpa mengubah akun login, role, konfigurasi, struktur, atau fungsi sistem.</p>
          </div>
        </div>
        <div className="maintenance-warning">
          <strong>Reset belum dapat dijalankan</strong>
          <p className="panel-copy">Daftar tabel dan hubungan antar-data harus dikunci terlebih dahulu agar seluruh data operasional terhapus secara konsisten tanpa menghapus data akses atau konfigurasi sistem.</p>
        </div>
      </section>
      <section className="panel">
        <h2 className="panel-title">Cakupan reset</h2>
        <div className="maintenance-scope-grid">
          <div>
            <strong className="maintenance-scope-title">Data yang akan dibersihkan</strong>
            <ul>
              <li>Master produk dan varian</li>
              <li>Penerimaan stok dan unit IMEI/SN</li>
              <li>Saldo dan riwayat pergerakan stok</li>
              <li>Transaksi penjualan dan invoice</li>
              <li>Retur pelanggan dan supplier</li>
              <li>Stock Opname dan riwayat sesi</li>
              <li>Jurnal, transaksi kas, modal, dan penarikan laba</li>
            </ul>
          </div>
          <div>
            <strong className="maintenance-scope-title">Data yang wajib dipertahankan</strong>
            <ul>
              <li>Akun login dan sesi autentikasi</li>
              <li>Role dan hak akses</li>
              <li>Konfigurasi akun dan pengaturan sistem</li>
              <li>Struktur tabel, relasi, dan indeks</li>
              <li>Fungsi database, pemicu, dan kebijakan akses</li>
              <li>Riwayat migrasi dan alur kerja aplikasi</li>
            </ul>
          </div>
        </div>
      </section>
      <section className="panel">
        <h2 className="panel-title">Syarat sebelum reset</h2>
        <ol className="maintenance-checklist">
          <li>Cadangan database lengkap berhasil dibuat dan dapat dibuka.</li>
          <li>Daftar tabel operasional dan tabel yang dipertahankan telah diverifikasi.</li>
          <li>Proses reset diuji agar tidak menghapus role, konfigurasi, atau fungsi sistem.</li>
          <li>Reset dijalankan dalam satu transaksi agar dapat dibatalkan bila terjadi kegagalan.</li>
        </ol>
        <button className="remove-button" type="button" disabled>Reset Database</button>
      </section>
    </main>
  );
}
