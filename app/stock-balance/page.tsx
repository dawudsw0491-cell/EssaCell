"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatThousandsInput, parseThousandsInput } from "@/lib/number-format";

type Product = { id: string; name: string; brand: string };
type Variant = { id: string; product_id: string; sku: string; network: string | null; ram: string | null; rom: string | null; color: string | null; warranty_type: string | null };
type ReceiptSource = { id: string; receipt_number: string; source_type: string; source_name: string; funding_source: string; funding_account_code: string | null };
type Unit = { id: string; product_id: string; variant_id: string; unit_sku: string; identifier_type: "IMEI" | "SN"; identifier: string; acquisition_cost: number | string; status: "AVAILABLE" | "SOLD"; is_present: boolean; received_at: string; source_receipt_id: string | null };
type CustomerReturnSource = { return_number: string; customer_name: string; created_at: string };
type StockRow = { product: Product; variant: Variant; unit: Unit; receipt: ReceiptSource | null; customerReturn: CustomerReturnSource | null };
const receiptSourceLabel = (source: string) => source === "CUSTOMER_BUYBACK" ? "Pembelian dari pelanggan" : source === "SUPPLIER" ? "Pembelian dari supplier" : "Lainnya";

const date = (value: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(value));
const money = (value: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
const specs = (variant: Variant) => [variant.network, variant.ram, variant.rom, variant.color, variant.warranty_type].filter(Boolean).join(" / ") || "Tanpa spesifikasi tambahan";

export default function StockBalancePage() {
  const db = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<StockRow[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<StockRow | null>(null);
  const [editing, setEditing] = useState(false);
  const [ram, setRam] = useState("");
  const [rom, setRom] = useState("");
  const [color, setColor] = useState("");
  const [cost, setCost] = useState("");
  const [reason, setReason] = useState("");
  const [auditHistory, setAuditHistory] = useState<any[]>([]);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const loadBalance = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      if (!user) { window.location.assign("/login"); return; }
      const [productsResult, variantsResult, unitsResult] = await Promise.all([
        db.from("products").select("id,name,brand").order("name"),
        db.from("product_variants").select("id,product_id,sku,network,ram,rom,color,warranty_type").order("sku"),
        db.from("inventory_units").select("id,product_id,variant_id,unit_sku,identifier_type,identifier,acquisition_cost,status,is_present,received_at,created_at,source_receipt_id").eq("status", "AVAILABLE").eq("is_present", true).order("received_at", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: false })
      ]);
      if (productsResult.error) throw productsResult.error;
      if (variantsResult.error) throw variantsResult.error;
      if (unitsResult.error) throw unitsResult.error;
      const unitList = (unitsResult.data ?? []) as Unit[];
      const receiptIds = [...new Set(unitList.map(unit => unit.source_receipt_id).filter((id): id is string => Boolean(id)))];
      const receiptsResult = receiptIds.length
        ? await db.from("stock_receipts").select("id,receipt_number,source_type,source_name,funding_source,funding_account_code").in("id", receiptIds)
        : { data: [], error: null };
      if (receiptsResult.error) throw receiptsResult.error;
      const returnedUnitIds = unitList.map(unit => unit.id);
      const customerReturnsResult = returnedUnitIds.length
        ? await db.from("customer_returns").select("inventory_unit_id,return_number,customer_name,created_at").in("inventory_unit_id", returnedUnitIds)
        : { data: [], error: null };
      if (customerReturnsResult.error) throw customerReturnsResult.error;
      const receiptMap = new Map(((receiptsResult.data ?? []) as ReceiptSource[]).map(receipt => [receipt.id, receipt]));
      const customerReturnMap = new Map(((customerReturnsResult.data ?? []) as { inventory_unit_id: string; return_number: string; customer_name: string; created_at: string }[]).map(item => [item.inventory_unit_id, item]));
      const productMap = new Map((productsResult.data ?? []).map((item: Product) => [item.id, item]));
      const variantList = (variantsResult.data ?? []) as Variant[];
      setVariants(variantList);
      const variantMap = new Map(variantList.map(item => [item.id, item]));
      setRows(unitList.flatMap(unit => {
        const product = productMap.get(unit.product_id);
        const variant = variantMap.get(unit.variant_id);
        const customerReturn = customerReturnMap.get(unit.id) ?? null;
        const receipt = unit.source_receipt_id ? receiptMap.get(unit.source_receipt_id) ?? null : null;
        return product && variant ? [{ product, variant, unit, receipt, customerReturn }] : [];
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal memuat Stock Balance.");
    } finally {
      setLoading(false);
    }
  }, [db]);

  useEffect(() => {
    void loadBalance();
    const channel = db.channel("stock-balance-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_units" }, () => { void loadBalance(); })
      .subscribe();
    return () => { void db.removeChannel(channel); };
  }, [db, loadBalance]);

  const filteredRows = useMemo(() => {
    const normalize = (value: string) => value.toLocaleLowerCase("id-ID").replace(/[^a-z0-9]/g, "");
    const query = normalize(search);
    if (!query) return rows;
    return rows.filter((row) => {
      const { product, variant, unit } = row;
      return [
        product.name, product.brand, unit.unit_sku, variant.sku, variant.network, variant.ram,
        variant.rom, variant.color, variant.warranty_type, unit.identifier_type, unit.identifier,
        row.receipt?.receipt_number, row.receipt?.source_name, row.receipt?.source_type, row.customerReturn?.return_number, row.customerReturn?.customer_name
      ].filter(Boolean).some(value => normalize(String(value)).includes(query));
    });
  }, [rows, search]);

  async function openDetail(row: StockRow) {
    setCancelReason("");
    setDetail(row);
    setEditing(false);
    setAuditHistory([]);
    setError("");
    const { data, error: auditError } = await db.from("inventory_unit_audit").select("action,reason,before_data,after_data,changed_at").eq("inventory_unit_id", row.unit.id).order("changed_at", { ascending: false }).limit(10);
    if (auditError) setError("Riwayat perubahan gagal dimuat: " + auditError.message);
    else setAuditHistory(data ?? []);
  }

  function openEdit() {
    if (!detail) return;
    setRam(detail.variant.ram ?? "");
    setRom(detail.variant.rom ?? "");
    setColor(detail.variant.color ?? "");
    setCost(formatThousandsInput(String(Number(detail.unit.acquisition_cost))));
    setReason("");
    setEditing(true);
    setError("");
  }

  async function saveEdit() {
    if (!detail) return;
    setSaving(true);
    setError("");
    try {
      const nextRam = ram.trim().toUpperCase() || null;
      const nextRom = rom.trim().toUpperCase() || null;
      const nextColor = color.trim().toUpperCase() || null;
      const nextCost = parseThousandsInput(cost);
      if (!Number.isFinite(nextCost) || nextCost < 0) throw new Error("Harga modal harus berupa angka nol atau lebih.");
      if (reason.trim().length < 3) throw new Error("Alasan koreksi wajib diisi minimal 3 karakter.");

      let target = variants.find(item =>
        item.product_id === detail.product.id &&
        item.network === detail.variant.network &&
        item.ram === nextRam && item.rom === nextRom &&
        item.color === nextColor && item.warranty_type === detail.variant.warranty_type
      );
      if (!target) {
        const { data: { user }, error: userError } = await db.auth.getUser();
        if (userError) throw userError;
        if (!user) throw new Error("Sesi login tidak ditemukan.");
        const { data, error: createError } = await db.from("product_variants").insert({
          product_id: detail.product.id,
          created_by: user.id,
          network: detail.variant.network,
          ram: nextRam,
          rom: nextRom,
          color: nextColor,
          warranty_type: detail.variant.warranty_type
        }).select("id,product_id,sku,network,ram,rom,color,warranty_type").single();
        if (createError) throw createError;
        target = data as Variant;
      }

      const { error: updateError } = await db.rpc("edit_inventory_unit_detail", {
        p_unit_id: detail.unit.id,
        p_variant_id: target.id,
        p_acquisition_cost: nextCost,
        p_reason: reason.trim()
      });
      if (updateError) throw updateError;

      setDetail(null);
      setEditing(false);
      await loadBalance();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Perubahan unit gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  async function cancelStockInputUnit() {
    if (!detail) return;
    if (cancelReason.trim().length < 3) {
      setError("Alasan pembatalan wajib diisi minimal 3 karakter.");
      return;
    }
    setCancelling(true);
    setError("");
    try {
      const { data, error: cancelError } = await db.rpc("cancel_stock_input_unit", {
        p_unit_id: detail.unit.id,
        p_reason: cancelReason.trim()
      });
      if (cancelError) throw cancelError;
      setDetail(null);
      setCancelReason("");
      await loadBalance();
      window.alert("Pembatalan berhasil. Jurnal " + (data?.journal_number ?? "") + " sudah dicatat.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Pembatalan Stock Input gagal.");
    } finally {
      setCancelling(false);
    }
  }

  return (
    <main className="content stock-balance-page">
      <section className="panel" style={{ marginTop: 0 }}>
        <div className="panel-heading">
          <div><h2 className="panel-title">Daftar stok tersedia</h2><p className="panel-copy">Setiap baris mewakili satu unit fisik dengan SKU dan IMEI/SN unik.</p></div>
        </div>
        <div className="balance-filters" style={{ gridTemplateColumns: "minmax(240px, 1fr)" }}>
          <label className="field balance-search">Cari IMEI / SN / Product / Brand / SKU / spesifikasi
            <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Ketik untuk mencari otomatis..." style={{ background: "#ffffff", borderColor: "#64748b", color: "#173454" }} />
          </label>
        </div>
        {error && !detail && <p className="error-message" role="alert">{error}</p>}
        {loading ? <p className="panel-copy">Memuat stok tersedia...</p> : filteredRows.length === 0 ? <p className="balance-empty">{rows.length === 0 ? "Belum ada unit AVAILABLE." : "Tidak ada unit yang sesuai dengan pencarian."}</p> : (
          <div className="balance-table-wrap">
            <table className="balance-table">
              <thead><tr><th>Product</th><th>Kode SKU</th><th>Sumber Barang</th><th>IMEI / Serial Number</th><th>Qty</th><th>Nilai modal</th><th>Status</th><th>Diterima</th></tr></thead>
              <tbody>{filteredRows.map(row => (
                <tr key={row.unit.id}>
                  <td style={{ textAlign: "left" }}><strong>{row.product.name}</strong><span className="balance-subtext">{row.product.brand}</span></td>
                  <td style={{ textAlign: "left" }}><button type="button" className="stock-balance-sku-link" onClick={() => openDetail(row)}>{row.unit.unit_sku}</button><span className="balance-subtext">{specs(row.variant)}</span></td>
                  <td style={{ textAlign: "left" }}>{row.receipt ? <><strong>{receiptSourceLabel(row.receipt.source_type)}</strong><span className="balance-subtext">{row.receipt.source_name} · {row.receipt.receipt_number}</span></> : <strong>Tidak tercatat</strong>}{row.customerReturn && <span className="balance-subtext">Retur dari pelanggan · {row.customerReturn.customer_name} · {row.customerReturn.return_number}</span>}</td>
                  <td><strong>{row.unit.identifier}</strong></td>
                  <td>1</td>
                  <td>{money(Number(row.unit.acquisition_cost))}</td>
                  <td><span className="balance-status status-available">AVAILABLE</span></td>
                  <td>{date(row.unit.received_at)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      {detail && (
        <div className="scanner-overlay" role="dialog" aria-modal="true" aria-label={editing ? "Edit unit stok" : "Detail unit stok"} onMouseDown={event => { if (event.target === event.currentTarget && !saving) { setDetail(null); setEditing(false); } }}>
          <section className="scanner-dialog" style={{ width: "min(560px, calc(100vw - 32px))", maxHeight: "90vh", overflowY: "auto" }}>
            <div className="scanner-heading">
              <div><h2 className="panel-title">{editing ? "Edit unit stok" : "Detail unit stok"}</h2><p className="panel-copy">{detail.product.name} · {detail.product.brand}</p></div>
              <button className="remove-button" type="button" disabled={saving} onClick={() => { setDetail(null); setEditing(false); }}>Tutup</button>
            </div>
            {!editing ? (
              <>
                <dl style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, margin: "18px 0", textAlign: "left" }}>
                  <div><dt className="panel-copy">Kode SKU</dt><dd style={{ margin: 0, textAlign: "left" }}><strong>{detail.unit.unit_sku}</strong></dd></div>
                  <div><dt className="panel-copy">IMEI / Serial Number</dt><dd style={{ margin: 0, textAlign: "left" }}><strong>{detail.unit.identifier}</strong></dd></div>
                  <div><dt className="panel-copy">RAM</dt><dd style={{ margin: 0, textAlign: "left" }}>{detail.variant.ram ?? "—"}</dd></div>
                  <div><dt className="panel-copy">ROM</dt><dd style={{ margin: 0, textAlign: "left" }}>{detail.variant.rom ?? "—"}</dd></div>
                  <div><dt className="panel-copy">Warna</dt><dd style={{ margin: 0, textAlign: "left" }}>{detail.variant.color ?? "—"}</dd></div>
                  <div><dt className="panel-copy">Harga modal</dt><dd style={{ margin: 0, textAlign: "left" }}>{money(Number(detail.unit.acquisition_cost))}</dd></div>
                  <div><dt className="panel-copy">Qty</dt><dd style={{ margin: 0, textAlign: "left" }}>1</dd></div>
                  <div><dt className="panel-copy">Diterima</dt><dd style={{ margin: 0, textAlign: "left" }}>{date(detail.unit.received_at)}</dd></div>
                  <div><dt className="panel-copy">Sumber barang</dt><dd style={{ margin: 0, textAlign: "left" }}>{detail.receipt ? receiptSourceLabel(detail.receipt.source_type) + " · " + detail.receipt.source_name + " · " + detail.receipt.receipt_number : "Tidak tercatat pada data penerimaan"}{detail.customerReturn && <span className="balance-subtext">Retur dari pelanggan · {detail.customerReturn.customer_name} · {detail.customerReturn.return_number}</span>}</dd></div>
                  <div><dt className="panel-copy">Sumber pendanaan</dt><dd style={{ margin: 0, textAlign: "left" }}>{detail.receipt ? (detail.receipt.funding_source === "OPENING_STOCK" ? "Stok awal toko" : detail.receipt.funding_source === "STORE_CASH" ? "Kas toko" : detail.receipt.funding_source === "STORE_BANK" ? "Bank toko" : detail.receipt.funding_source === "OWNER_CASH" ? "Kas Owner" : detail.receipt.funding_source === "OWNER_BANK" ? "Bank Owner" : detail.receipt.funding_source) : "Tidak tercatat pada data penerimaan"}</dd></div>
                </dl>
                <section style={{ margin: "4px 0 18px", borderTop: "1px solid #d8e2ed", paddingTop: 14 }}>
                  <h3 className="panel-title" style={{ fontSize: 14 }}>Riwayat perubahan</h3>
                  {auditHistory.length === 0 ? <p className="panel-copy">Belum ada perubahan yang tercatat.</p> : <div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Waktu</th><th>Perubahan</th><th>Harga sebelum</th><th>Harga sesudah</th><th>Alasan</th></tr></thead><tbody>{auditHistory.map((item, index) => <tr key={item.changed_at + "-" + index}><td>{date(item.changed_at)}</td><td>{item.action === "COST_UPDATED" ? "Koreksi harga modal" : "Perubahan data unit"}</td><td>{money(Number(item.before_data?.acquisition_cost ?? 0))}</td><td>{money(Number(item.after_data?.acquisition_cost ?? 0))}</td><td>{item.reason || "—"}</td></tr>)}</tbody></table></div>}
                </section>
                <button className="primary-button" type="button" onClick={openEdit} style={{ padding: "8px 14px", fontSize: 13, minHeight: 36 }}>Edit</button>
                {detail.unit.source_receipt_id && detail.unit.status === "AVAILABLE" && detail.unit.is_present && (
                  <section style={{ marginTop: 18, borderTop: "1px solid #d8e2ed", paddingTop: 14 }}>
                    <h3 className="panel-title" style={{ fontSize: 14 }}>Batalkan penerimaan unit</h3>
                    <p className="panel-copy">Hanya untuk unit Stock Input yang belum terjual dan belum memiliki pergerakan lanjutan. Nilai yang sudah dibayar dikembalikan ke Kas/Bank Toko; sisa utang pembelian dikoreksi melalui Buku Besar.</p>
                    <label className="field" style={{ display: "grid", gap: 8, marginBottom: 16 }}>Alasan pembatalan
                      <input value={cancelReason} onChange={event => setCancelReason(event.target.value)} placeholder="Contoh: salah input unit saat penerimaan" disabled={cancelling} />
                    </label>
                    <button className="remove-button" type="button" disabled={cancelling || cancelReason.trim().length < 3} onClick={() => void cancelStockInputUnit()} style={{ padding: "8px 12px", fontSize: 12, minHeight: 34, marginTop: 2 }}>
                      {cancelling ? "Memproses pembatalan..." : "Batalkan unit Stock Input"}
                    </button>
                  </section>
                )}
              </>
            ) : (
              <div className="form-grid" style={{ marginTop: 18 }}>
                <label className="field">RAM<input value={ram} onChange={event => setRam(event.target.value)} /></label>
                <label className="field">ROM<input value={rom} onChange={event => setRom(event.target.value)} /></label>
                <label className="field">Warna<input value={color} onChange={event => setColor(event.target.value)} /></label>
                <label className="field">Harga modal (Rp)<input type="text" inputMode="numeric" value={cost} onChange={event => setCost(formatThousandsInput(event.target.value))} /></label>
                <label className="field" style={{ gridColumn: "1 / -1" }}>Alasan koreksi<input value={reason} onChange={event => setReason(event.target.value)} placeholder="Alasan perubahan unit" /></label>
                <div style={{ display: "flex", gap: 8, gridColumn: "1 / -1", justifyContent: "flex-end" }}>
                  <button className="secondary-button" type="button" disabled={saving} onClick={() => setEditing(false)}>Batal</button>
                  <button className="primary-button" type="button" disabled={saving} onClick={() => void saveEdit()}>{saving ? "Menyimpan..." : "Simpan perubahan"}</button>
                </div>
              </div>
            )}
            {error && <p className="error-message" role="alert">{error}</p>}
          </section>
        </div>
      )}
    </main>
  );
}
