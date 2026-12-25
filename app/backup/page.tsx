"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Row = Record<string, any>;
type ReportSheet = { name: string; rows: Row[] };

const money = (value: unknown) => Number(value ?? 0) || 0;
const dateText = (value: unknown) => value ? new Date(String(value)).toLocaleDateString("id-ID") : "-";
const xml = (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

function makeCell(value: unknown, header = false) {
  const isNumber = typeof value === "number" && Number.isFinite(value);
  const type = isNumber ? "Number" : "String";
  return `<Cell ss:StyleID="${header ? "Header" : "Body"}"><Data ss:Type="${type}">${xml(value)}</Data></Cell>`;
}

function makeSheet(sheet: ReportSheet) {
  const columns = Object.keys(sheet.rows[0] ?? { Keterangan: "Tidak ada data" });
  const header = `<Row>${columns.map(column => makeCell(column, true)).join("")}</Row>`;
  const rows = sheet.rows.length
    ? sheet.rows.map(row => `<Row>${columns.map(column => makeCell(row[column])).join("")}</Row>`).join("")
    : `<Row>${columns.map(() => makeCell("-")).join("")}</Row>`;
  return `<Worksheet ss:Name="${xml(sheet.name)}"><Table>${header}${rows}</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions></Worksheet>`;
}

function workbook(sheets: ReportSheet[]) {
  const styles = `<Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Arial" ss:Size="10" ss:Color="#20364D"/></Style>
    <Style ss:ID="Header"><Font ss:FontName="Arial" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#173B60" ss:Pattern="Solid"/><Alignment ss:Vertical="Center" ss:WrapText="1"/></Style>
    <Style ss:ID="Body"><Font ss:FontName="Arial" ss:Size="10" ss:Color="#20364D"/><Interior ss:Color="#FFFFFF" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D7E3EF"/></Borders></Style>
  </Styles>`;
  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">${styles}${sheets.map(makeSheet).join("")}</Workbook>`;
}

async function readAll(client: ReturnType<typeof createClient>, table: string): Promise<Row[]> {
  const result: Row[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.from(table).select("*").range(offset, offset + 999);
    if (error) throw new Error(`Gagal membaca ${table}: ${error.message}`);
    result.push(...(data ?? []));
    if (!data || data.length < 1000) return result;
  }
}

export default function BackupPage() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function downloadReport() {
    setBusy(true);
    setNote("Mengambil data dan menyusun laporan...");
    setError("");
    try {
      const client = createClient();
      const { data: auth, error: authError } = await client.auth.getUser();
      if (authError || !auth.user) throw new Error("Sesi login tidak ditemukan. Silakan masuk kembali.");

      const tableNames = [
        "products", "product_variants", "inventory_units",
        "sales_transactions", "sales_transaction_items",
        "customer_returns", "supplier_returns",
        "accounting_journals", "accounting_journal_lines", "accounting_accounts",
        "cash_flow_transactions", "investor_capital_commitments",
        "investor_capital_realizations", "accounting_profit_withdrawals"
      ];
      const data: Record<string, Row[]> = {};
      for (const table of tableNames) {
        data[table] = await readAll(client, table);
        setNote(`Mengolah ${table.replaceAll("_", " ")}...`);
      }

      const products = data.products;
      const variants = data.product_variants;
      const units = data.inventory_units;
      const productMap = new Map(products.map(row => [row.id, row]));
      const variantMap = new Map(variants.map(row => [row.id, row]));

      const inventoryGroups = new Map<string, Row>();
      for (const unit of units.filter(row => row.is_present !== false)) {
        const product = productMap.get(unit.product_id);
        const variant = variantMap.get(unit.variant_id);
        const key = `${unit.product_id}|${unit.variant_id}`;
        const group = inventoryGroups.get(key) ?? {
          Merek: product?.brand ?? "-", Produk: product?.name ?? "-",
          Varian: [variant?.ram, variant?.rom, variant?.color].filter(Boolean).join(" / ") || "-",
          "Unit Tersedia": 0, "Nilai Persediaan": 0
        };
        if (unit.status === "AVAILABLE") {
          group["Unit Tersedia"] += 1;
          group["Nilai Persediaan"] += money(unit.acquisition_cost);
        }
        inventoryGroups.set(key, group);
      }
      const inventoryRows = [...inventoryGroups.values()].sort((a,b) => String(a.Produk).localeCompare(String(b.Produk)));

      const salesRows = data.sales_transactions.map(transaction => {
        const items = data.sales_transaction_items.filter(item => item.transaction_id === transaction.id);
        return {
          Tanggal: dateText(transaction.created_at),
          "Nomor Penjualan": transaction.transaction_number,
          Pelanggan: transaction.customer_name || "Umum",
          "Jumlah Unit": items.length,
          "Total Penjualan": money(transaction.total_amount),
          "Total HPP": money(transaction.total_cost),
          "Laba Kotor": money(transaction.gross_profit)
        };
      }).sort((a,b) => String(b.Tanggal).localeCompare(String(a.Tanggal)));

      const journalMap = new Map(data.accounting_journals.map(row => [row.id, row]));
      const accountMap = new Map(data.accounting_accounts.map(row => [row.code, row.name]));
      const financeRows: Row[] = [];
      for (const journal of data.accounting_journals) {
        const lines = data.accounting_journal_lines.filter(line => line.journal_id === journal.id);
        financeRows.push({
          Tanggal: dateText(journal.journal_date),
          Keterangan: journal.description || journal.journal_number,
          Jenis: "Jurnal",
          Akun: [...new Set(lines.map(line => accountMap.get(line.account_code) || line.account_code))].join(", "),
          "Debit": lines.reduce((sum,line) => sum + money(line.debit), 0),
          "Kredit": lines.reduce((sum,line) => sum + money(line.credit), 0)
        });
      }
      for (const row of data.customer_returns) financeRows.push({
        Tanggal: dateText(row.return_date), Keterangan: row.return_number,
        Jenis: "Retur Pelanggan", Akun: row.customer_name,
        Debit: money(row.refund_amount), Kredit: 0
      });
      for (const row of data.supplier_returns) financeRows.push({
        Tanggal: dateText(row.return_date), Keterangan: row.return_number,
        Jenis: "Retur Supplier", Akun: row.supplier_name,
        Debit: 0, Kredit: money(row.total_value)
      });
      for (const row of data.cash_flow_transactions) financeRows.push({
        Tanggal: dateText(row.transaction_date), Keterangan: row.description,
        Jenis: "Arus Kas", Akun: row.transaction_type,
        Debit: row.transaction_type === "OUTFLOW" ? money(row.amount) : 0,
        Kredit: row.transaction_type === "INFLOW" ? money(row.amount) : 0
      });
      for (const row of data.investor_capital_realizations) financeRows.push({
        Tanggal: dateText(row.transaction_date), Keterangan: row.notes || "Realisasi modal",
        Jenis: "Realisasi Modal", Akun: row.realization_type,
        Debit: 0, Kredit: money(row.amount)
      });
      for (const row of data.accounting_profit_withdrawals) financeRows.push({
        Tanggal: dateText(row.withdrawal_date), Keterangan: row.description || "Penarikan laba",
        Jenis: "Penarikan Laba", Akun: "Penarikan laba",
        Debit: money(row.amount), Kredit: 0
      });
      financeRows.sort((a,b) => String(b.Tanggal).localeCompare(String(a.Tanggal)));

      const totalSales = data.sales_transactions.reduce((sum,row) => sum + money(row.total_amount), 0);
      const totalCost = data.sales_transactions.reduce((sum,row) => sum + money(row.total_cost), 0);
      const availableUnits = units.filter(row => row.is_present !== false && row.status === "AVAILABLE");
      const summaryRows = [
        { "LAPORAN ESA CELL": "Ringkasan untuk pemilik", "NILAI": "" },
        { "LAPORAN ESA CELL": "Tanggal dibuat", "NILAI": new Date().toLocaleString("id-ID") },
        { "LAPORAN ESA CELL": "Jumlah unit tersedia", "NILAI": availableUnits.length },
        { "LAPORAN ESA CELL": "Nilai persediaan tersedia", "NILAI": availableUnits.reduce((sum,row) => sum + money(row.acquisition_cost), 0) },
        { "LAPORAN ESA CELL": "Total penjualan tercatat", "NILAI": totalSales },
        { "LAPORAN ESA CELL": "Total HPP penjualan", "NILAI": totalCost },
        { "LAPORAN ESA CELL": "Laba kotor penjualan", "NILAI": totalSales - totalCost },
        { "LAPORAN ESA CELL": "Jumlah transaksi penjualan", "NILAI": data.sales_transactions.length },
        { "LAPORAN ESA CELL": "Retur pelanggan", "NILAI": data.customer_returns.reduce((sum,row) => sum + money(row.refund_amount), 0) },
        { "LAPORAN ESA CELL": "Retur supplier", "NILAI": data.supplier_returns.reduce((sum,row) => sum + money(row.total_value), 0) },
        { "LAPORAN ESA CELL": "Penarikan laba", "NILAI": data.accounting_profit_withdrawals.reduce((sum,row) => sum + money(row.amount), 0) },
        { "LAPORAN ESA CELL": "Catatan", "NILAI": "Ringkasan operasional. Untuk cadangan database penuh, tetap gunakan Supabase." }
      ];

      const file = workbook([
        { name: "Ringkasan Owner", rows: summaryRows },
        { name: "Persediaan", rows: inventoryRows },
        { name: "Penjualan", rows: salesRows },
        { name: "Keuangan", rows: financeRows }
      ]);
      const blob = new Blob([file], { type: "application/vnd.ms-excel;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `ESA-CELL-Laporan-Owner-${new Date().toISOString().slice(0,10)}.xls`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNote("Laporan berhasil diunduh. Berkas berisi 4 lembar ringkas untuk pemilik.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Laporan gagal dibuat. Periksa koneksi dan hak akses.");
      setNote("");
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
            <p className="panel-copy">Unduh laporan ringkas ESA CELL untuk pemilik dalam satu berkas Excel yang dapat dibuka atau diimpor ke Google Sheets.</p>
          </div>
        </div>
        <div className="module-card" style={{ marginTop: 14 }}>
          <h3>Isi laporan</h3>
          <p style={{ minHeight: 0 }}>Berkas diringkas menjadi empat lembar: Ringkasan Owner, Persediaan, Penjualan, dan Keuangan. Data teknis seperti ID internal, catatan sistem, dan rincian mentah yang tidak diperlukan untuk laporan tidak ditampilkan.</p>
          <p style={{ minHeight: 0, marginTop: 8 }}>Angka disusun dari data transaksi aplikasi saat tombol ditekan. Berkas ini adalah laporan operasional, bukan cadangan penuh struktur, fungsi, pemicu, kebijakan akses, atau akun database.</p>
        </div>
        <div className="submit-row" style={{ justifyContent: "flex-start", margin: "16px 0 0" }}>
          <button className="primary-button" type="button" onClick={downloadReport} disabled={busy}>{busy ? "Menyiapkan laporan..." : "Unduh Laporan Owner"}</button>
        </div>
        {note && <p className="panel-copy" style={{ marginTop: 12 }}>{note}</p>}
        {error && <p className="error-message" style={{ marginTop: 12, textAlign: "left" }}>{error}</p>}
      </section>
    </main>
  );
}
