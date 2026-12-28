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

const normalizeConfirmation = (value: string) =>
  value.replace(/\s+/g, " ").trim().toUpperCase();

export default function DatabaseResetPage() {
  const router = useRouter();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function runReset() {
    if (normalizeConfirmation(confirmation) !== "RESET ESA CELL" || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const client = createClient();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError || !auth.user) throw new Error("Sesi masuk tidak ditemukan. Silakan masuk kembali.");
      const { data, error: resetError } = await client.rpc("reset_operational_data");
      if (resetError) {
        const detail = resetError.message.toLowerCase();
        if (detail.includes("cannot truncate a table referenced in a foreign key constraint") || detail.includes("foreign key constraint")) {
          throw new Error("Reset gagal karena masih ada data yang saling terhubung. Hubungan data perlu diperbaiki terlebih dahulu.");
        }
        throw new Error("Reset gagal. Periksa hubungan data atau hubungi pengelola sistem.");
      }
      if (!data?.success) throw new Error("Reset belum berhasil. Silakan coba lagi atau hubungi pengelola sistem.");
      setMessage("Reset berhasil. Data operasional pada Supabase telah dikosongkan. Akun login, role, dan struktur sistem tetap dipertahankan.");
      setConfirmation("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Reset gagal. Silakan hubungi pengelola sistem.");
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
        <div className="module-card" style={{ marginTop: 14, background: "#ffffff", color: "#20364d", border: "1px solid #d8e2ed", boxShadow: "0 5px 16px rgba(24,59,96,.06)" }}>
          <h3 style={{ color: "#173b60" }}>Perhatian</h3>
          <p style={{ minHeight: 0, color: "#526579" }}>Reset bersifat permanen dan tidak dapat dibatalkan dari aplikasi. Pencadangan dianjurkan, tetapi tidak diwajibkan untuk menjalankan reset.</p>
        </div>
        <div className="submit-row" style={{ justifyContent: "flex-start", margin: "14px 0 0" }}>
          <button className="primary-button" type="button" onClick={() => router.push("/backup")}>Cadangkan Database</button>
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
          <article className="module-card" style={{ background: "#ffffff", color: "#20364d", border: "1px solid #d8e2ed", boxShadow: "0 5px 16px rgba(24,59,96,.06)" }}>
            <span className="module-index" style={{ color: "#647b91" }}>DIHAPUS</span>
            <h3 style={{ color: "#173b60" }}>Data operasional</h3>
            <ul style={{ color: "#526579", paddingLeft: 20, margin: "12px 0 0", lineHeight: 1.9 }}>{clearItems.map(item => <li key={item}>{item}</li>)}</ul>
          </article>
          <article className="module-card" style={{ background: "#ffffff", color: "#20364d", border: "1px solid #d8e2ed", boxShadow: "0 5px 16px rgba(24,59,96,.06)" }}>
            <span className="module-index" style={{ color: "#647b91" }}>DIPERTAHANKAN</span>
            <h3 style={{ color: "#173b60" }}>Data sistem dan akses</h3>
            <ul style={{ color: "#526579", paddingLeft: 20, margin: "12px 0 0", lineHeight: 1.9 }}>{keepItems.map(item => <li key={item}>{item}</li>)}</ul>
          </article>
        </div>
      </section>

      <section className="panel" style={{ paddingBottom: 16 }}>
        <h2 className="panel-title">Konfirmasi Reset</h2>
        <p className="panel-copy">Untuk mencegah reset tidak sengaja, ketik <strong>RESET ESA CELL</strong> lalu jalankan proses.</p>
        <input
          type="text"
          value={confirmation}
          onChange={event => setConfirmation(event.target.value)}
          autoComplete="off"
          disabled={busy}
          style={{ display: "block", width: "100%", maxWidth: 420, marginTop: 8 }}
        />
        {message && <p className="panel-copy" style={{ marginTop: 8 }}>{message}</p>}
        {error && <p className="error-message" style={{ marginTop: 8, textAlign: "left" }}>{error}</p>}
      </section>
      <div className="submit-row" style={{ justifyContent: "flex-start", margin: "10px 0 0" }}>
        <button
  className="remove-button"
  type="button"
  onClick={runReset}
  disabled={busy || normalizeConfirmation(confirmation) !== "RESET ESA CELL"}
>
          {busy ? "Mereset database..." : "Reset"}
        </button>
      </div>
    </main>
  );
}
