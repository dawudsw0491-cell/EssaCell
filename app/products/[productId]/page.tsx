"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Product = { id: string; name: string; brand: string; category: string; condition: string; notes: string | null; created_at: string };
type Variant = { id: string; product_id: string; sku: string; network: string | null; ram: string | null; rom: string | null; color: string | null; warranty_type: string | null; created_at: string };
type Unit = { id: string; variant_id: string; identifier_type: "IMEI" | "SN"; identifier: string; acquisition_cost: number | string; status: "AVAILABLE" | "SOLD"; is_present: boolean; received_at: string };

const money = (value: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
const date = (value: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(value));
const specs = (variant: Variant) => [variant.network, variant.ram, variant.rom, variant.color, variant.warranty_type].filter(Boolean).join(" / ") || "Tanpa spesifikasi tambahan";

export default function ProductDetailPage() {
  const params = useParams<{ productId: string }>();
  const db = useMemo(() => createClient(), []);
  const [product, setProduct] = useState<Product | null>(null);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [selectedSku, setSelectedSku] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setSelectedSku(new URLSearchParams(window.location.search).get("sku") ?? "");
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      const [productResult, variantResult, unitResult] = await Promise.all([
        db.from("products").select("id,name,brand,category,condition,notes,created_at").eq("id", params.productId).maybeSingle(),
        db.from("product_variants").select("id,product_id,sku,network,ram,rom,color,warranty_type,created_at").eq("product_id", params.productId).order("sku"),
        db.from("inventory_units").select("id,variant_id,identifier_type,identifier,acquisition_cost,status,is_present,received_at").eq("product_id", params.productId).eq("status", "AVAILABLE").eq("is_present", true).order("received_at", { ascending: false })
      ]);
      if (!active) return;
      if (productResult.error) setError(productResult.error.message);
      else if (!productResult.data) setError("Product tidak ditemukan.");
      else setProduct(productResult.data as Product);
      if (variantResult.error) setError(variantResult.error.message);
      else setVariants((variantResult.data ?? []) as Variant[]);
      if (unitResult.error) setError(unitResult.error.message);
      else setUnits((unitResult.data ?? []) as Unit[]);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [db, params.productId]);

  const variantMap = useMemo(() => new Map(variants.map(variant => [variant.id, variant])), [variants]);
  const visibleUnits = useMemo(() => units.filter(unit => !selectedSku || unit.variant_id === selectedSku), [units, selectedSku]);
  const totalValue = visibleUnits.reduce((sum, unit) => sum + Number(unit.acquisition_cost || 0), 0);

  return (
    <main className="content">
      <div className="balance-title-row">
        <div><p className="eyebrow">Inventory / Product Detail</p><h1 className="page-title">{product?.name ?? "Detail Product"}</h1><p className="page-description">{product ? product.brand + " · " + product.category + " · " + product.condition : "Informasi Product dan unit persediaan."}</p></div>
        <Link className="secondary-button" href="/stock-balance">Kembali ke Stock Balance</Link>
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      {loading ? <p className="panel-copy">Memuat detail Product...</p> : product && (
        <>
          <section className="balance-stats">
            <article className="stat-card balance-stat-card"><div className="stat-label">SKU terdaftar</div><div className="stat-value">{variants.length.toLocaleString("id-ID")}</div></article>
            <article className="stat-card balance-stat-card"><div className="stat-label">Unit tersedia</div><div className="stat-value">{visibleUnits.length.toLocaleString("id-ID")}</div></article>
            <article className="stat-card balance-stat-card"><div className="stat-label">Nilai modal tersedia</div><div className="stat-value balance-money">{money(totalValue)}</div></article>
          </section>
          <section className="panel">
            <div className="panel-heading"><div><h2 className="panel-title">Daftar SKU Product</h2><p className="panel-copy">Pilih kode SKU untuk memfilter unit fisik pada Product ini.</p></div></div>
            <div className="product-detail-sku-list">
              <button type="button" className={selectedSku === "" ? "product-detail-sku active" : "product-detail-sku"} onClick={() => setSelectedSku("")}>Semua SKU</button>
              {variants.map(variant => <button type="button" key={variant.id} className={selectedSku === variant.id ? "product-detail-sku active" : "product-detail-sku"} onClick={() => setSelectedSku(variant.id)}><strong>{variant.sku}</strong><span>{specs(variant)}</span></button>)}
            </div>
          </section>
          <section className="panel">
            <div className="panel-heading"><div><h2 className="panel-title">Unit tersedia</h2><p className="panel-copy">Hanya unit AVAILABLE yang hadir secara fisik.</p></div><span className="balance-result-count">{visibleUnits.length} unit</span></div>
            {visibleUnits.length === 0 ? <p className="balance-empty">Tidak ada unit AVAILABLE pada SKU ini.</p> : (
              <div className="balance-table-wrap">
                <table className="balance-table">
                  <thead><tr><th>Kode SKU</th><th>Spesifikasi</th><th>IMEI / Serial Number</th><th>Qty</th><th>Nilai modal</th><th>Status</th><th>Diterima</th></tr></thead>
                  <tbody>{visibleUnits.map(unit => {
                    const variant = variantMap.get(unit.variant_id);
                    return <tr key={unit.id}>
                      <td><strong>{variant?.sku ?? "—"}</strong></td>
                      <td>{variant ? specs(variant) : "—"}</td>
                      <td><strong>{unit.identifier_type}: {unit.identifier}</strong></td>
                      <td>1</td>
                      <td>{money(Number(unit.acquisition_cost))}</td>
                      <td><span className="balance-status status-available">AVAILABLE</span></td>
                      <td>{date(unit.received_at)}</td>
                    </tr>;
                  })}</tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
