"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Row = Record<string, unknown>;
type Sheet = { name: string; rows: Row[] };

const TABLES = [
  "products", "product_variants", "stock_receipts", "stock_receipt_items",
  "inventory_units", "stock_ledger", "user_profiles", "inventory_unit_audit",
  "sales_transactions", "sales_transaction_items", "sales_payment_lines",
  "sales_invoices", "stock_opname_sessions", "stock_opname_lines",
  "accounting_accounts", "accounting_journals", "accounting_journal_lines",
  "accounting_closebooks", "capital_cash_movements", "cash_flow_transactions", "sales_tradeins",
  "supplier_returns", "supplier_return_items", "customer_returns",
  "owner_bank_accounts", "owner_fund_transfers", "inventory_unit_purchase_funding",
  "investor_capital_commitments", "investor_capital_realizations",
  "investor_capital_commitments", "investor_capital_realizations"
];

const xml = (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const cell = (value: unknown, header = false) => {
  const normalized = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  const numeric = typeof value === "number" && Number.isFinite(value);
  return `<Cell ss:StyleID="${header ? "Header" : "Body"}"><Data ss:Type="${numeric ? "Number" : "String"}">${xml(normalized)}</Data></Cell>`;
};

function sheetXml(sheet: Sheet) {
  const columns = [...new Set(sheet.rows.flatMap(row => Object.keys(row)))];
  const safeColumns = columns.length ? columns : ["Keterangan"];
  const header = `<Row>${safeColumns.map(key => cell(key, true)).join("")}</Row>`;
  const body = sheet.rows.length
    ? sheet.rows.map(row => `<Row>${safeColumns.map(key => cell(row[key])).join("")}</Row>`).join("")
    : `<Row>${safeColumns.map(() => cell("Tidak ada data")).join("")}</Row>`;
  return `<Worksheet ss:Name="${xml(sheet.name.slice(0,31))}"><Table>${header}${body}</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions></Worksheet>`;
}

function createWorkbook(sheets: Sheet[]) {
  const styles = `<Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Arial" ss:Size="10" ss:Color="#20364D"/></Style>
    <Style ss:ID="Header"><Font ss:FontName="Arial" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#173B60" ss:Pattern="Solid"/><Alignment ss:Vertical="Center" ss:WrapText="1"/></Style>
    <Style ss:ID="Body"><Font ss:FontName="Arial" ss:Size="10" ss:Color="#20364D"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D7E3EF"/></Borders></Style>
  </Styles>`;
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">${styles}${sheets.map(sheetXml).join("")}</Workbook>`;
}

async function readAll(client: ReturnType<typeof createClient>, table: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.from(table).select("*").range(offset, offset + 999);
    if (error) throw new Error(`Gagal membaca tabel ${table}: ${error.message}`);
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) return rows;
  }
}

export default function BackupPage() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function downloadBackup() {
    setBusy(true);
    setStatus("Mengambil seluruh data dari Supabase...");
    setError("");
    try {
      const client = createClient();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError || !auth.user) throw new Error("Sesi login tidak ditemukan. Silakan masuk kembali.");

      const sheets: Sheet[] = [];
      const manifest: Row[] = [];
      for (let index = 0; index < TABLES.length; index += 1) {
        const table = TABLES[index];
        setStatus(`Mencadangkan ${table} (${index + 1}/${TABLES.length})...`);
        const rows = await readAll(client, table);
        if (rows.length > 1_048_575) throw new Error(`Tabel ${table} melebihi batas baris satu lembar Excel. Cadangan dibatalkan agar data tidak terpotong.`);
        sheets.push({ name: table, rows });
        manifest.push({ Tabel: table, "Jumlah baris": rows.length, "Jumlah kolom": Object.keys(rows[0] ?? {}).length });
      }

      const metadata: Sheet = {
        name: "Indeks Cadangan",
        rows: [
          { Keterangan: "Nama sistem", Nilai: "ESA CELL" },
          { Keterangan: "Sumber", Nilai: "Supabase - skema public" },
          { Keterangan: "Waktu pencadangan", Nilai: new Date().toLocaleString("id-ID") },
          { Keterangan: "Jumlah tabel", Nilai: TABLES.length },
          { Keterangan: "Jenis berkas", Nilai: "Ekspor data tabel; bukan dump SQL/native Supabase" },
          ...manifest
        ]
      };
      const content = createWorkbook([metadata, ...sheets]);
      const blob = new Blob(["\uFEFF", content], { type: "application/vnd.ms-excel;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `ESA-CELL-Cadangan-Data-Supabase-${new Date().toISOString().slice(0,10)}.xls`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Berhasil: ${TABLES.length} tabel dicadangkan. Setiap tabel memiliki lembar tersendiri.`);
    } catch (cause) {
      setStatus("");
      setError(cause instanceof Error ? cause.message : "Pencadangan gagal. Periksa koneksi dan hak akses database.");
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
            <p className="panel-copy">Ekspor data aktual seluruh tabel skema public dari Supabase ke berkas yang dapat dibuka melalui Excel atau diimpor ke Google Sheets.</p>
          </div>
        </div>
        <div className="module-card" style={{ marginTop: 14, background: "#ffffff", color: "#20364d", border: "1px solid #d8e2ed", boxShadow: "0 5px 16px rgba(24,59,96,.06)" }}>
          <h3 style={{ color: "#173b60" }}>Isi pencadangan</h3>
          <p style={{ minHeight: 0, color: "#526579" }}>Seluruh tabel skema public yang terdaftar dan tersedia diekspor, termasuk data master, stok, transaksi, retur, jurnal, pendanaan unit, dan profil pengguna. Setiap tabel disimpan pada lembar terpisah, disertai indeks jumlah baris dan kolom.</p>
          <p style={{ minHeight: 0, marginTop: 8, color: "#526579" }}>Berkas ini mencadangkan isi tabel, bukan struktur SQL, fungsi, pemicu, kebijakan akses, akun autentikasi, atau berkas Storage. Akun login dan kredensial tidak diekspor.</p>
        </div>
        <div className="submit-row" style={{ justifyContent: "flex-start", margin: "16px 0 0" }}>
          <button className="primary-button" type="button" onClick={downloadBackup} disabled={busy}>{busy ? "Mencadangkan..." : "Cadangkan Database ke Excel"}</button>
        </div>
        {status && <p className="panel-copy" style={{ marginTop: 12 }}>{status}</p>}
        {error && <p className="error-message" style={{ marginTop: 12, textAlign: "left" }}>{error}</p>}
      </section>
    </main>
  );
}
