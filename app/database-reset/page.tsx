"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const clearItems = [
  "Produk dan varian",
  "Penerimaan stok, unit IMEI/SN, dan riwayat pergerakan stok",
  "Penjualan, pembayaran, invoice, dan trade-in",
  "Retur pelanggan dan retur supplier",
  "Sesi serta rincian Stock Opname",
  "Jurnal, arus kas, realisasi modal, dan penarikan laba"
];
const keepItems = [
  "Akun login, profil pengguna, dan role",
  "Daftar akun akuntansi dan rekening bank Owner",
  "Struktur tabel, relasi, dan indeks database",
  "Fungsi database, pemicu, dan kebijakan akses",
  "Riwayat migrasi dan implementasi aplikasi"
];

export default function DatabaseResetPage() {
  const router = useRouter();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function runReset() {
    if (confirmation.trim() !== "RESET ESA CELL" || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const client = createClient();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError || !auth.user) throw new Error("Sesi login tidak ditemukan. Silakan masuk kembali.");
      const { data, error: resetError } = await client.rpc("reset_operational_data");
      if (resetError) throw new Error(resetError.message);
      if (!data?.success) throw new Error("Database tidak mengembalikan status reset berhasil.");
      setMessage("Reset berhasil. Data operasional pada Supabase telah dikosongkan. Akun login, role, dan struktur sistem tetap dipertahankan.");
      setConfirmation("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Reset gagal. Tidak ada konfirmasi keberhasilan dari database.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="content">
      <section className="panel" style={{ marginTop: 0 }}>
        <div className="panel-heading">
          <div>
            <h2 className="panel-title">Reset Database</h2>
            <p className="panel-copy">Menghapus data operasional langsung pada Supabase yang terhubung ke ESA CELL. Akun login dan struktur sistem tetap dipertahankan.</p>
          </div>
        </div>
        <div className="module-card" style={{ marginTop: 14 }}>
          <h3>Perhatian</h3>
          <p style={{ minHeight: 0 }}>Reset bersifat permanen dan tidak dapat dibatalkan dari aplikasi. Pencadangan dianjurkan, tetapi tidak diwajibkan untuk menjalankan reset.</p>
          <div className="submit-row" style={{ justifyContent: "flex-start", margin: "14px 0 0" }}>
            <button className="secondary-button" type="button" onClick={() => router.push("/backup")}>Cadangkan Database</button>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2 className="panel-title">Cakupan Reset</h2>
            <p className="panel-copy">Data yang dihapus dan yang dipertahankan.</p>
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
        <h2 className="panel-title">Konfirmasi Reset</h2>
        <p className="panel-copy">Untuk mencegah reset tidak sengaja, ketik <strong>RESET ESA CELL</strong> lalu jalankan proses.</p>
        <input
          type="text"
          value={confirmation}
          onChange={event => setConfirmation(event.target.value)}
          placeholder="Ketik RESET ESA CELL"
          autoComplete="off"
          disabled={busy}
          style={{ width: "100%", maxWidth: 420, marginTop: 12 }}
        />
        <div className="submit-row" style={{ justifyContent: "flex-start", margin: "14px 0 0" }}>
          <button className="remove-button" type="button" onClick={runReset} disabled={busy || confirmation.trim() !== "RESET ESA CELL"}>
            {busy ? "Mereset database..." : "Tetap Reset Database"}
          </button>
        </div>
        {message && <p className="panel-copy" style={{ marginTop: 12 }}>{message}</p>}
        {error && <p className="error-message" style={{ marginTop: 12, textAlign: "left" }}>{error}</p>}
      </section>
    </main>
  );
}
