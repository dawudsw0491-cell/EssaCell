const modules = [
  ["Stock Input", "Pusat pembentukan produk, varian, SKU, identitas IMEI/SN, dan penerimaan unit menjadi stok."],
  ["Stock Balance", "Saldo persediaan yang dihitung dari seluruh pergerakan Stock Ledger."],
  ["Purchasing", "Pembelian barang dari supplier dan penerimaan ke persediaan."],
  ["Retur", "Barang yang diterima kembali dan langsung menambah stok Available."],
  ["Stock Opname", "Sesi hitung fisik, rekonsiliasi, dan penyesuaian terotorisasi."],
  ["Sales", "Penjualan unit dan pengakuan omzet serta HPP."],
  ["Accounting", "Jurnal debit-kredit dan buku besar."],
];

export default function HomePage() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">ESSACELL</div>
        <div className="brand-subtitle">Integrated ERP</div>
        <nav className="sidebar-nav" aria-label="Navigasi utama">
          <div className="nav-label">Workspace</div>
          <a className="nav-item active" href="/">Dashboard</a>\n          <a className="nav-item" href="/login">Login</a>
          <div className="nav-label">Inventory</div>
          <a className="nav-item" href="/stock-input">Stock Input</a>
          <a className="nav-item" href="#modules">Stock Balance</a>
          <a className="nav-item" href="#modules">Purchasing</a>
          <a className="nav-item" href="#modules">Retur</a>
          <a className="nav-item" href="#modules">Stock Opname</a>
          <div className="nav-label">Finance</div>
          <a className="nav-item" href="#modules">Sales</a>
          <a className="nav-item" href="#modules">Accounting</a>
        </nav>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div>
            <div className="eyebrow">Operations overview</div>
            <strong>Dashboard</strong>
          </div>
          <span className="status-pill">Foundation build</span>
        </header>

        <section className="content">
          <div className="eyebrow">EssaCell / Overview</div>
          <h1 className="page-title">Dashboard Operasional</h1>
          <p className="page-description">
            Fondasi aplikasi sedang disiapkan. Angka keuangan dan persediaan belum ditampilkan sebagai data aktual
            sebelum modul transaksi dan ledger terhubung ke database.
          </p>

          <div className="stat-grid">
            {["Total Modal", "Total Stock", "Total Omzet", "Laba Bersih"].map((label) => (
              <article className="stat-card" key={label}>
                <div className="stat-label">{label}</div>
                <div className="stat-value">Belum tersedia</div>
              </article>
            ))}
          </div>

          <section className="panel" id="modules">
            <h2 className="panel-title">Ruang lingkup modul</h2>
            <p className="panel-copy">Modul akan diaktifkan bertahap setelah model data, kontrol akses, dan alur transaksi diselesaikan.</p>
            <div className="stat-grid">
              {modules.map(([name, description]) => (
                <article className="panel" key={name} style={{ marginTop: 0 }}>
                  <h3 className="panel-title">{name}</h3>
                  <p className="panel-copy">{description}</p>
                </article>
              ))}
            </div>
          </section>
        </section>
      </main>
    </div>
  );
}
