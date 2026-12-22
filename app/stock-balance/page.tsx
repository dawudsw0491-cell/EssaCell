"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Product = { id: string; name: string; brand: string; category: string; condition: "NEW" | "SECOND" };
type Variant = { id: string; product_id: string; sku: string; network: string | null; ram: string | null; rom: string | null; color: string | null; warranty_type: string | null };
type Unit = { id: string; product_id: string; variant_id: string; identifier_type: "IMEI" | "SN"; identifier: string; acquisition_cost: number | string; status: "AVAILABLE" | "SOLD" | "RETURNED_OUT" | "VOIDED"; received_at: string };
type BalanceRow = { product: Product; variant: Variant; units: Unit[]; availableQty: number; availableValue: number; soldQty: number; returnedOutQty: number; voidedQty: number };

const money = (value: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
const date = (value: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(value));

export default function StockBalancePage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [rows, setRows] = useState<BalanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [stockFilter, setStockFilter] = useState("ALL");
  const [activeAction, setActiveAction] = useState<{ unit: Unit; action: "EDIT" | "VOID" } | null>(null);
  const [identifierDraft, setIdentifierDraft] = useState("");
  const [variantDraft, setVariantDraft] = useState("");
  const [costDraft, setCostDraft] = useState("");
  const [reasonDraft, setReasonDraft] = useState("");
  const [savingUnit, setSavingUnit] = useState(false);

  const loadBalance = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) { router.replace("/login"); return; }
      const [productResult, variantResult] = await Promise.all([
        supabase.from("products").select("id,name,brand,category,condition").order("name"),
        supabase.from("product_variants").select("id,product_id,sku,network,ram,rom,color,warranty_type").order("sku")
      ]);
      if (productResult.error) throw productResult.error;
      if (variantResult.error) throw variantResult.error;

      const allUnits: Unit[] = [];
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const { data, error: unitError } = await supabase
          .from("inventory_units")
          .select("id,product_id,variant_id,identifier_type,identifier,acquisition_cost,status,received_at")
          .order("received_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, from + pageSize - 1);
        if (unitError) throw unitError;
        const page = (data ?? []) as Unit[];
        allUnits.push(...page);
        if (page.length < pageSize) break;
      }

      const productMap = new Map((productResult.data ?? []).map((p: Product) => [p.id, p]));
      const unitsByVariant = new Map<string, Unit[]>();
      for (const unit of allUnits) {
        const list = unitsByVariant.get(unit.variant_id) ?? [];
        list.push(unit);
        unitsByVariant.set(unit.variant_id, list);
      }
      const nextRows = ((variantResult.data ?? []) as Variant[]).flatMap(variant => {
        const product = productMap.get(variant.product_id);
        if (!product) return [];
        const units = unitsByVariant.get(variant.id) ?? [];
        const available = units.filter(unit => unit.status === "AVAILABLE");
        return [{
          product, variant, units,
          availableQty: available.length,
          availableValue: available.reduce((sum, unit) => sum + Number(unit.acquisition_cost || 0), 0),
          soldQty: units.filter(unit => unit.status === "SOLD").length,
          returnedOutQty: units.filter(unit => unit.status === "RETURNED_OUT").length,
          voidedQty: units.filter(unit => unit.status === "VOIDED").length
        }];
      });
      setRows(nextRows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat Stock Balance.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router, supabase]);

  useEffect(() => { void loadBalance(); }, [loadBalance]);

  async function submitUnitAction() {
    if (!activeAction) return;
    if (activeAction.action === "EDIT" && !variantDraft) { setError("Variant tujuan wajib dipilih."); return; }
    if (activeAction.action === "EDIT" && reasonDraft.trim().length < 3) { setError("Alasan wajib diisi minimal 3 karakter."); return; }
    setSavingUnit(true);
    setError("");
    try {
      const result = activeAction.action === "EDIT"
        ? await supabase.rpc("edit_inventory_unit_detail", { p_unit_id: activeAction.unit.id, p_variant_id: variantDraft, p_identifier: identifierDraft, p_acquisition_cost: Number(costDraft), p_reason: reasonDraft })
        : await supabase.rpc("void_inventory_unit", { p_unit_id: activeAction.unit.id, p_reason: "Penghapusan unit dari Stock Balance (koreksi salah input)" });
      if (result.error) throw result.error;
      setActiveAction(null);
      setIdentifierDraft("");
      setVariantDraft("");
      setCostDraft("");
      setReasonDraft("");
      await loadBalance(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tindakan unit gagal diproses.");
    } finally {
      setSavingUnit(false);
    }
  }



  const filteredRows = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("id-ID");
    return rows.filter(row => {
      const haystack = [row.product.name,row.product.brand,row.product.category,row.product.condition,row.variant.sku,row.variant.network,row.variant.ram,row.variant.rom,row.variant.color,row.variant.warranty_type].filter(Boolean).join(" ").toLocaleLowerCase("id-ID");
      const matchesSearch = !q || haystack.includes(q);
      const matchesStock = stockFilter === "ALL" || (stockFilter === "IN_STOCK" ? row.availableQty > 0 : row.availableQty === 0);
      const matchesStatus = statusFilter === "ALL" || row.units.some(unit => unit.status === statusFilter);
      return matchesSearch && matchesStock && matchesStatus;
    });
  }, [rows, search, stockFilter, statusFilter]);

  const totals = useMemo(() => ({
    skuCount: rows.length,
    availableQty: rows.reduce((sum,row) => sum + row.availableQty,0),
    availableValue: rows.reduce((sum,row) => sum + row.availableValue,0),
    soldQty: rows.reduce((sum,row) => sum + row.soldQty,0),
    voidedQty: rows.reduce((sum,row) => sum + row.voidedQty,0)
  }), [rows]);

  return (
    <main className="content">
      <div className="eyebrow">Inventory / Stock Balance</div>
      <div className="balance-title-row">
        <div><h1 className="page-title">Stock Balance</h1><p className="page-description">Saldo persediaan aktual per SKU, dihitung dari unit fisik di Supabase. Tidak ada input saldo manual.</p></div>
        <button className="secondary-button" type="button" onClick={() => void loadBalance(true)} disabled={loading || refreshing}>{refreshing ? "Memuat..." : "Refresh"}</button>
      </div>
      <section className="balance-stats">
        <article className="stat-card balance-stat-card"><div className="stat-label">Unit tersedia</div><div className="stat-value">{totals.availableQty.toLocaleString("id-ID")}</div></article>
        <article className="stat-card balance-stat-card"><div className="stat-label">Nilai modal tersedia</div><div className="stat-value balance-money">{money(totals.availableValue)}</div></article>
        <article className="stat-card balance-stat-card"><div className="stat-label">SKU terdaftar</div><div className="stat-value">{totals.skuCount.toLocaleString("id-ID")}</div></article>
        <article className="stat-card balance-stat-card"><div className="stat-label">Unit terjual</div><div className="stat-value">{totals.soldQty.toLocaleString("id-ID")}</div></article>
        <article className="stat-card balance-stat-card"><div className="stat-label">Unit dibatalkan</div><div className="stat-value">{totals.voidedQty.toLocaleString("id-ID")}</div></article>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2 className="panel-title">Daftar saldo per SKU</h2><p className="panel-copy">SKU tanpa unit tetap ditampilkan dengan saldo 0.</p></div><span className="balance-result-count">{filteredRows.length} / {rows.length} SKU</span></div>
        <div className="balance-filters">
          <label className="field balance-search">Cari Product / Brand / SKU / RAM / ROM / Warna<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Ketik kata pencarian..." /></label>
          <label className="field">Kondisi stok<select value={stockFilter} onChange={e => setStockFilter(e.target.value)}><option value="ALL">Semua SKU</option><option value="IN_STOCK">Ada stok</option><option value="ZERO">Stok kosong</option></select></label>
          <label className="field">Aktivitas unit<select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="ALL">Semua status</option><option value="AVAILABLE">Available</option><option value="SOLD">Sold</option><option value="RETURNED_OUT">Returned Out</option><option value="VOIDED">Dibatalkan</option></select></label>
        </div>
        {error && <p className="error-message" role="alert">{error}</p>}
        {loading ? <p className="panel-copy">Memuat saldo persediaan...</p> : filteredRows.length === 0 ? <p className="balance-empty">Tidak ada SKU yang sesuai dengan filter.</p> : (
          <div className="balance-table-wrap"><table className="balance-table">
            <thead><tr><th>Product</th><th>SKU / Variant</th><th>Available</th><th>Nilai modal</th><th>Sold</th><th>Returned Out</th><th>Detail unit</th></tr></thead>
            <tbody>{filteredRows.map(row => {
              const visibleUnits = statusFilter === "ALL" ? row.units : row.units.filter(unit => unit.status === statusFilter);
              return (
              <tr key={row.variant.id}>
                <td><strong>{row.product.name}</strong><span className="balance-subtext">{row.product.brand} · {row.product.condition === "NEW" ? "Baru" : "Second"}</span></td>
                <td><strong>{row.variant.sku}</strong><span className="balance-subtext">{[row.variant.network,row.variant.ram,row.variant.rom,row.variant.color,row.variant.warranty_type].filter(Boolean).join(" / ") || "Tanpa spesifikasi tambahan"}</span></td>
                <td><span className={row.availableQty > 0 ? "balance-qty-positive" : "balance-qty-zero"}>{row.availableQty}</span></td>
                <td>{money(row.availableValue)}</td><td>{row.soldQty}</td><td>{row.returnedOutQty}</td>
                <td><details className="balance-details"><summary>Lihat {visibleUnits.length} unit</summary>
                  {visibleUnits.length === 0 ? <p className="panel-copy">Belum ada unit fisik sesuai filter.</p> : <div className="balance-unit-list">{visibleUnits.map(unit => (
                    <div className="balance-unit" key={unit.id}>
                      <div><strong>{unit.identifier_type}: {unit.identifier}</strong><span className="balance-subtext">Diterima {date(unit.received_at)}</span></div>
                      <div>{money(Number(unit.acquisition_cost))}</div>
                      <span className={"balance-status status-" + unit.status.toLowerCase()}>{unit.status === "RETURNED_OUT" ? "RETURNED OUT" : unit.status === "VOIDED" ? "DIBATALKAN" : unit.status}</span>
                      {unit.status === "AVAILABLE" && <div className="balance-unit-actions">
                        <button type="button" className="secondary-button" onClick={() => { setActiveAction({unit,action:"EDIT"}); setIdentifierDraft(unit.identifier); setVariantDraft(unit.variant_id); setCostDraft(String(unit.acquisition_cost)); setReasonDraft(""); }}>Edit</button>
                        <button type="button" className="remove-button" onClick={() => { setActiveAction({unit,action:"VOID"}); setIdentifierDraft(unit.identifier); setVariantDraft(unit.variant_id); setReasonDraft(""); }}>Hapus unit</button>
                      </div>}

                    </div>
                  ))}</div>}
                </details></td>
              </tr>
            );})}</tbody>
          </table></div>
        )}
      </section>
      {activeAction && (() => {
        const context = rows.find(row => row.variant.id === activeAction.unit.variant_id);
        const oldCost = Number(activeAction.unit.acquisition_cost || 0);
        const newCost = Number(costDraft || 0);
        const delta = newCost - oldCost;
        return <div className="balance-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !savingUnit) setActiveAction(null); }}>
          <section className="balance-edit-modal" role="dialog" aria-modal="true" aria-labelledby="balance-edit-title">
            <div className="balance-modal-heading">
              <div><span className="eyebrow">Inventory / Stock Balance / Unit</span><h2 id="balance-edit-title">{activeAction.action === "EDIT" ? "Form Edit Detail Unit" : "Hapus Unit dari Stock Balance"}</h2><p className="panel-copy">{activeAction.action === "EDIT" ? "Periksa identitas unit dan nilai sebelum menyimpan perubahan." : "Unit akan langsung dibatalkan dari stok tersedia. Tidak ada approval atau PIN tambahan."}</p></div>
              <button type="button" className="secondary-button" disabled={savingUnit} onClick={() => setActiveAction(null)}>Tutup</button>
            </div>
            {context && <div className="balance-edit-context">
              <div><span>Nama Product (tetap)</span><strong>{context.product.name}</strong></div>
              <div><span>Brand / Kondisi</span><strong>{context.product.brand} · {context.product.condition === "NEW" ? "Baru" : "Second"}</strong></div>
              <div><span>Tanggal diterima</span><strong>{date(activeAction.unit.received_at)}</strong></div>
              <div><span>Status unit</span><strong>{activeAction.unit.status}</strong></div>
            </div>}
            {activeAction.action === "EDIT" ? <div className="balance-edit-fields">
              <div className="balance-edit-section-title">Product</div>
              <div className="form-grid">
                <label className="field">Nama Product<input value={context?.product.name ?? ""} readOnly /></label>
                <label className="field">Perubahan Product<input value="Tidak diubah" readOnly /></label>
              </div>
              <div className="balance-edit-section-title">Variant / SKU — unit ini saja</div>
              <div className="form-grid">
                <label className="field">Variant saat ini<input value={context?.variant.sku ?? "—"} readOnly /></label>
                <label className="field">Variant baru
                  <select value={variantDraft} onChange={e => setVariantDraft(e.target.value)}>
                    {(rows.filter(row => row.product.id === activeAction.unit.product_id)).map(row => <option key={row.variant.id} value={row.variant.id}>{row.variant.sku} · {[row.variant.network,row.variant.ram,row.variant.rom,row.variant.color,row.variant.warranty_type].filter(Boolean).join(" / ")}</option>)}
                  </select>
                </label>
              </div>
              <div className="balance-edit-comparison">
                <div><span>Spesifikasi sebelumnya</span><strong>{[context?.variant.network,context?.variant.ram,context?.variant.rom,context?.variant.color,context?.variant.warranty_type].filter(Boolean).join(" / ") || "—"}</strong></div>
                <div><span>Spesifikasi setelah edit</span><strong>{(() => { const v=rows.find(row=>row.variant.id===variantDraft)?.variant; return v ? [v.network,v.ram,v.rom,v.color,v.warranty_type].filter(Boolean).join(" / ") || "—" : "—"; })()}</strong></div>
              </div>
              <div className="balance-edit-section-title">Harga modal</div>
              <div className="form-grid">
                <label className="field">Harga modal sebelumnya<input value={money(oldCost)} readOnly /></label>
                <label className="field">Harga modal baru (Rp)<input type="number" min="0" step="1" value={costDraft} onChange={e => setCostDraft(e.target.value)} placeholder="Masukkan harga modal baru" /></label>
              </div>
              <div className="balance-cost-delta"><span>Perubahan nilai modal</span><strong className={delta > 0 ? "balance-delta-up" : delta < 0 ? "balance-delta-down" : ""}>{delta > 0 ? "+" : ""}{money(Number.isFinite(delta) ? delta : 0)}</strong><small>{delta > 0 ? "Nilai modal bertambah" : delta < 0 ? "Nilai modal berkurang" : "Tidak ada perubahan nilai modal"}</small></div>
              <div className="balance-edit-section-title">IMEI / Serial Number</div>
              <div className="form-grid">
                <label className="field">IMEI / SN sebelumnya<input value={activeAction.unit.identifier} readOnly /></label>
                <label className="field">IMEI / SN baru<input value={identifierDraft} onChange={e => setIdentifierDraft(e.target.value.toUpperCase())} maxLength={100} /></label>
              </div>
              <p className="panel-copy">Perubahan Variant memindahkan unit terpilih ke SKU tujuan dalam Product yang sama. Saldo SKU asal dan tujuan dihitung ulang dari unit fisik. Riwayat ledger penerimaan tetap menyimpan SKU saat transaksi asal.</p>
            </div> : <div className="balance-edit-fields"><p className="panel-copy">Unit ini langsung dibatalkan dari stok tersedia. Status menjadi VOIDED, saldo diperbarui, dan riwayat audit tetap tersimpan. Tidak perlu mengisi alasan, meminta approval, atau memasukkan PIN ulang.</p></div>}
            {activeAction.action === "EDIT" && <label className="field balance-reason-field">Alasan perubahan (wajib)<textarea value={reasonDraft} onChange={e => setReasonDraft(e.target.value)} maxLength={500} rows={3} placeholder="Jelaskan alasan koreksi unit..." /></label>}
            {error && <p className="error-message" role="alert">{error}</p>}
            <div className="balance-modal-actions"><button type="button" className="secondary-button" disabled={savingUnit} onClick={() => setActiveAction(null)}>Batal</button><button type="button" className="primary-button" disabled={savingUnit} onClick={() => void submitUnitAction()}>{savingUnit ? "Menyimpan..." : activeAction.action === "EDIT" ? "Simpan perubahan" : "Hapus unit"}</button></div>
          </section>
        </div>;
      })()}
      <p className="panel-copy balance-footnote">Sumber data: products, product_variants, inventory_units, stock_ledger. Nilai modal hanya menjumlahkan unit AVAILABLE. Penghapusan unit merupakan pembatalan (VOIDED), bukan DELETE permanen; koreksi dan pembatalan tercatat dalam audit log.</p>
    </main>
  );
}
