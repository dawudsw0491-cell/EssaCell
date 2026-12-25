"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const tableNames = [
  "products", "product_variants", "stock_receipts", "stock_receipt_items",
  "inventory_units", "stock_ledger", "user_profiles", "inventory_unit_audit",
  "sales_transactions", "sales_transaction_items", "sales_payment_lines", "sales_invoices",
  "stock_opname_sessions", "stock_opname_lines", "accounting_accounts", "accounting_journals",
  "accounting_journal_lines", "accounting_closebooks", "accounting_profit_withdrawals",
  "investor_capital_commitments", "investor_capital_realizations", "capital_cash_movements",
  "cash_flow_transactions", "sales_tradeins", "supplier_returns", "supplier_return_items",
  "customer_returns"
];

const displayNames: Record<string, string> = {
  products: "Master Produk", product_variants: "Varian Produk",
  stock_receipts: "Penerimaan Stok", stock_receipt_items: "Rincian Penerimaan",
  inventory_units: "Unit Persediaan", stock_ledger: "Pergerakan Stok",
  user_profiles: "Profil Pengguna", inventory_unit_audit: "Riwayat Perubahan Unit",
  sales_transactions: "Penjualan", sales_transaction_items: "Rincian Penjualan",
  sales_payment_lines: "Pembayaran", sales_invoices: "Faktur",
  stock_opname_sessions: "Sesi Stock Opname", stock_opname_lines: "Rincian Stock Opname",
  accounting_accounts: "Daftar Akun", accounting_journals: "Jurnal",
  accounting_journal_lines: "Rincian Jurnal", accounting_closebooks: "Penutupan Buku",
  accounting_profit_withdrawals: "Penarikan Laba",
  investor_capital_commitments: "Komitmen Modal", investor_capital_realizations: "Realisasi Modal",
  capital_cash_movements: "Pergerakan Kas Modal", cash_flow_transactions: "Arus Kas",
  sales_tradeins: "Tukar Tambah", supplier_returns: "Retur Supplier",
  supplier_return_items: "Rincian Retur Supplier", customer_returns: "Retur Pelanggan"
};

type SheetData = { name: string; rows: Record<string, unknown>[] };

function xmlEscape(value: unknown) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function cell(value: unknown, style = "Body") {
  const numeric = typeof value === "number" && Number.isFinite(value);
  const bool = typeof value === "boolean";
  const type = numeric ? "Number" : bool ? "Boolean" : "String";
  const rendered = bool ? (value ? "1" : "0") : value instanceof Object ? JSON.stringify(value) : value ?? "";
  return `<Cell ss:StyleID="${style}"><Data ss:Type="${type}">${xmlEscape(rendered)}</Data></Cell>`;
}

function worksheet(name: string, rows: Record<string, unknown>[]) {
  const columns = Array.from(new Set(rows.flatMap(row => Object.keys(row))));
  const safeName = xmlEscape(name.slice(0, 31));
  const header = `<Row ss:StyleID="Header">${columns.map(col => cell(col, "HeaderCell")).join("")}</Row>`;
  const body = rows.map(row => `<Row>${columns.map(col => cell(row[col])).join("")}</Row>`).join("");
  return `<Worksheet ss:Name="${safeName}"><Table>${header}${body}</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions></Worksheet>`;
}

function createWorkbook(sheets: SheetData[]) {
  const summaryRows = sheets.map(sheet => ({ "Nama Lembar": sheet.name, "Jumlah Baris": sheet.rows.length }));
  const summaryColumns = ["Nama Lembar", "Jumlah Baris"];
  const summary = `<Worksheet ss:Name="Ringkasan"><Table><Row>${summaryColumns.map(c => cell(c, "HeaderCell")).join("")}</Row>${summaryRows.map(row => `<Row>${cell(row["Nama Lembar"])}${cell(row["Jumlah Baris"])}</Row>`).join("")}</Table></Worksheet>`;
  const styles = `<Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Arial" ss:Size="10" ss:Color="#20364D"/><Interior ss:Color="#FFFFFF" ss:Pattern="Solid"/></Style>
    <Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#173B60" ss:Pattern="Solid"/></Style>
    <Style ss:ID="HeaderCell"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#173B60" ss:Pattern="Solid"/><Alignment ss:Vertical="Center" ss:WrapText="1"/></Style>
    <Style ss:ID="Body"><Interior ss:Color="#FFFFFF" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D7E3EF"/></Borders></Style>
  </Styles>`;
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">${styles}${summary}${sheets.map(s => worksheet(s.name, s.rows)).join("")}</Workbook>`;
}

export default function BackupPage() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function downloadWorkbook() {
    setBusy(true);
    setMessage("Mengambil data dari database...");
    setError("");
    try {
      const supabase = createClient();
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Sesi login tidak ditemukan. Masuk kembali sebelum mencadangkan data.");
      const sheets: SheetData[] = [];
      for (const table of tableNames) {
        const rows: Record<string, unknown>[] = [];
        const pageSize = 1000;
        for (let offset = 0; ; offset += pageSize) {
          const { data, error: queryError } = await supabase.from(table).select("*").range(offset, offset + pageSize - 1);
          if (queryError) throw new Error(`Gagal membaca tabel ${table}: ${queryError.message}`);
          rows.push(...((data ?? []) as Record<string, unknown>[]));
          if (!data || data.length < pageSize) break;
        }
        sheets.push({ name: displayNames[table] ?? table, rows });
        setMessage(`Membaca data: ${displayNames[table] ?? table}...`);
      }
      const workbook = createWorkbook(sheets);
      const blob = new Blob([workbook], { type: "application/vnd.ms-excel;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `ESA-CELL-Cadangan-Data-${new Date().toISOString().slice(0, 10)}.xls`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setMessage(`Berkas Excel berhasil dibuat. ${sheets.length} lembar data telah disertakan.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Pencadangan gagal. Periksa koneksi dan hak akses database.");
      setMessage("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="content">
      <section className="panel" style={{ marginTop: 0 }}>
        <div className="panel-heading">
          <div>
            <h2 className="panel-title">Cadangkan Database</h2>
            <p className="panel-copy">Unduh data ESA CELL ke satu buku kerja Excel. Setiap tabel disimpan pada lembar terpisah agar hubungan data dan identitas transaksi tetap dapat ditelusuri.</p>
          </div>
        </div>
        <div className="module-card" style={{ marginTop: 14 }}>
          <h3>Catatan pencadangan</h3>
          <p style={{ minHeight: 0 }}>Tombol di bawah mengunduh data aplikasi dalam format Excel (.xls) yang dapat dibuka di Microsoft Excel atau diimpor ke Google Sheets. Google Sheets tidak perlu diotorisasi untuk mengunduh berkas ini.</p>
          <p style={{ minHeight: 0, marginTop: 8 }}>Berkas ini adalah salinan data tabel aplikasi, bukan cadangan penuh struktur database, fungsi, pemicu, kebijakan akses, atau akun login. Untuk cadangan penuh yang dapat memulihkan sistem, gunakan Supabase Dashboard atau Supabase CLI.</p>
          <p style={{ minHeight: 0, marginTop: 8 }}>Simpan berkas di lokasi aman. Pastikan unduhan selesai dan ukuran berkas masuk akal sebelum melakukan reset.</p>
        </div>
        <div className="submit-row" style={{ justifyContent: "flex-start", margin: "16px 0 0" }}>
          <button className="primary-button" type="button" onClick={downloadWorkbook} disabled={busy}>{busy ? "Menyiapkan berkas..." : "Unduh Cadangan Excel"}</button>
        </div>
        {message && <p className="success-message" style={{ marginTop: 12, textAlign: "left" }}>{message}</p>}
        {error && <p className="error-message" style={{ marginTop: 12, textAlign: "left" }}>{error}</p>}
      </section>
    </main>
  );
}
