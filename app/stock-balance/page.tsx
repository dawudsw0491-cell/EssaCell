"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Product = { id: string; name: string; brand: string };
type Variant = { id: string; product_id: string; sku: string; network: string | null; ram: string | null; rom: string | null; color: string | null; warranty_type: string | null };
type Unit = { id: string; product_id: string; variant_id: string; identifier_type: "IMEI" | "SN"; identifier: string; acquisition_cost: number | string; status: "AVAILABLE" | "SOLD"; is_present: boolean; received_at: string };
type StockRow = { product: Product; variant: Variant; unit: Unit };

const money = (value: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
const date = (value: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(value));
const variantLabel = (variant: Variant) => [variant.network, variant.ram, variant.rom, variant.color, variant.warranty_type].filter(Boolean).join(" / ") || "Tanpa spesifikasi tambahan";

export default function StockBalancePage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [rows, setRows] = useState<StockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const loadBalance = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) { router.replace("/login"); return; }

      const [productResult, variantResult] = await Promise.all([
        supabase.from("products").select("id,name,brand").order("name"),
        supabase.from("product_variants").select("id,product_id,sku,network,ram,rom,color,warranty_type").order("sku")
      ]);
      if (productResult.error) throw productResult.error;
      if (variantResult.error) throw variantResult.error;

      const allUnits: Unit[] = [];
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const { data, error: unitError } = await supabase
          .from("inventory_units")
          .select("id,product_id,variant_id,identifier_type,identifier,acquisition_cost,status,is_present,received_at")
          .eq("status", "AVAILABLE")
          .eq("is_present", true)
          .order("received_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, from + pageSize - 1);
        if (unitError) throw unitError;
        const page = (data ?? []) as Unit[];
        allUnits.push(...page);
        if (page.length < pageSize) break;
      }

      const productMap = new Map((productResult.data ?? []).map((product: Product) => [product.id, product]));
      const variantMap = new Map((variantResult.data ?? []).map((variant: Variant) => [variant.id, variant]));
      setRows(allUnits.flatMap(unit => {
        const product = productMap.get(unit.product_id);
        const variant = variantMap.get(unit.variant_id);
        return product && variant ? [{ product, variant, unit }] : [];
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat Stock Balance.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router, supabase]);

  useEffect(() => { void loadBalance(); }, [loadBalance]);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("id-ID");
    if (!query) return rows;
    return rows.filter(({ product, variant, unit }) => [
      product.name, product.brand, variant.sku, variant.network, variant.ram, variant.rom,
      variant.color, variant.warranty_type, unit.identifier_type, unit.identifier
    ].filter(Boolean).join(" ").toLocaleLowerCase("id-ID").includes(query));
  }, [rows, search]);

  const totals = useMemo(() => ({
    availableQty: rows.length,
    availableValue: rows.reduce((sum, row) => sum + Number(row.unit.acquisition_cost || 0), 0),
    skuCount: new Set(rows.map(row => row.variant.id)).size
  }), [rows]);

  return (
    <main className="content">
      <div className="balance-title-row">
        <p className="page-description">Daftar unit fisik yang masih tersedia. Pencarian berjalan otomatis berdasarkan IMEI, Serial Number, Product, Brand, SKU, dan spesifikasi.</p>
        <button className="secondary-button" type="button" onClick={() => void loadBalance(true)} disabled={loading || refreshing}>{refreshing ? "Memuat..." : "Refresh"}</button>
      </div>

      <section className="balance-stats">
        <article className="stat-card balance-stat-card"><div className="stat-label">Unit tersedia</div><div className="stat-value">{totals.availableQty.toLocaleString("id-ID")}</div></article>
        <article className="stat-card balance-stat-card"><div className="stat-label">Nilai modal tersedia</div><div className="stat-value balance-money">{money(totals.availableValue)}</div></article>
        <article className="stat-card balance-stat-card"><div className="stat-label">SKU dengan stok</div><div className="stat-value">{totals.skuCount.toLocaleString("id-ID")}</div></article>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><h2 className="panel-title">Daftar stok tersedia</h2><p className="panel-copy">Satu baris mewakili satu unit fisik. SKU membuka detail Product.</p></div>
          <span className="balance-result-count">{filteredRows.length} / {rows.length} unit</span>
        </div>
        <div className="balance-filters" style={{ gridTemplateColumns: "minmax(240px, 1fr)" }}>
          <label className="field balance-search">Cari IMEI / SN / Product / Brand / SKU / spesifikasi
            <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Ketik untuk mencari otomatis..." />
          </label>
        </div>
        {error && <p className="error-message" role="alert">{error}</p>}
        {loading ? <p className="panel-copy">Memuat stok tersedia...</p> : filteredRows.length === 0 ? <p className="balance-empty">{rows.length === 0 ? "Belum ada unit AVAILABLE." : "Tidak ada unit yang sesuai dengan pencarian."}</p> : (
          <div className="balance-table-wrap">
            <table className="balance-table">
              <thead><tr><th>Product</th><th>Kode SKU</th><th>IMEI / Serial Number</th><th>Qty</th><th>Nilai modal</th><th>Status</th><th>Diterima</th></tr></thead>
              <tbody>{filteredRows.map(({ product, variant, unit }) => (
                <tr key={unit.id}>
                  <td><strong>{product.name}</strong><span className="balance-subtext">{product.brand}</span></td>
                  <td><Link className="stock-balance-sku-link" href={"/products/" + product.id + "?sku=" + variant.id}>{variant.sku}</Link><span className="balance-subtext">{variantLabel(variant)}</span></td>
                  <td><strong>{unit.identifier_type}: {unit.identifier}</strong></td>
                  <td>1</td>
                  <td>{money(Number(unit.acquisition_cost))}</td>
                  <td><span className="balance-status status-available">AVAILABLE</span></td>
                  <td>{date(unit.received_at)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
      <p className="panel-copy balance-footnote">Sumber data: products, product_variants, inventory_units. Hanya unit berstatus AVAILABLE dan tercatat hadir secara fisik yang ditampilkan. Unit SOLD tidak ditampilkan di Stock Balance.</p>
    </main>
  );
}
