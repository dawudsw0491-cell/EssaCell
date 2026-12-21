"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Product = { id: string; name: string; brand: string; category: string; condition: "NEW" | "SECOND" };
type Variant = { id: string; product_id: string; sku: string; network: string | null; ram: string | null; rom: string | null; color: string | null; warranty_type: string | null };
type UnitRow = { identifier: string; identifier_type: "IMEI" | "SN"; unit_cost: string };
type ReceiptItem = {
  key: string; product_id: string; create_product: boolean; product_name: string; brand: string;
  category: string; condition: "NEW" | "SECOND"; variant_id: string; create_variant: boolean;
  network: string; ram: string; rom: string; color: string; warranty: string; units: UnitRow[];
};

const categories = ["Smartphone", "Tablet", "Laptop", "Desktop / PC", "Smartwatch", "Feature Phone", "Audio", "Aksesoris", "Komponen", "Printer", "Networking", "Lainnya"];
const ramOptions = ["2GB","3GB","4GB","6GB","8GB","12GB","16GB","18GB","24GB","32GB","64GB"];
const romOptions = ["16GB","32GB","64GB","128GB","256GB","512GB","1TB","2TB","4TB"];
const blankUnit = (): UnitRow => ({ identifier: "", identifier_type: "IMEI", unit_cost: "" });
const blankItem = (): ReceiptItem => ({
  key: crypto.randomUUID(), product_id: "", create_product: false, product_name: "", brand: "",
  category: "Smartphone", condition: "NEW", variant_id: "", create_variant: false,
  network: "4G", ram: "", rom: "", color: "", warranty: "Distributor", units: [blankUnit()]
});

export default function StockInputPage() {
  const supabase = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [items, setItems] = useState<ReceiptItem[]>([blankItem()]);
  const [sourceType, setSourceType] = useState<"SUPPLIER" | "CUSTOMER_BUYBACK" | "OTHER">("SUPPLIER");
  const [sourceName, setSourceName] = useState("");
  const [receivedAt, setReceivedAt] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [scannerTarget, setScannerTarget] = useState<{ itemKey: string; unitIndex: number } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerControlsRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    let alive = true;
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!alive) return;
      setUserId(user?.id ?? null);
      if (!user) return;
      const [productResult, variantResult] = await Promise.all([
        supabase.from("products").select("id,name,brand,category,condition").order("name"),
        supabase.from("product_variants").select("id,product_id,sku,network,ram,rom,color,warranty_type").order("sku")
      ]);
      if (!alive) return;
      if (productResult.error) setError(productResult.error.message);
      else setProducts((productResult.data ?? []) as Product[]);
      if (variantResult.error) setError(variantResult.error.message);
      else setVariants((variantResult.data ?? []) as Variant[]);
    }
    void load();
    return () => { alive = false; };
  }, [supabase]);

  useEffect(() => {
    if (!scannerTarget || !videoRef.current) return;
    let cancelled = false;
    const reader = new BrowserMultiFormatReader();
    setError("");
    setMessage("Mengaktifkan kamera. Izinkan akses kamera jika diminta.");
    reader.decodeFromConstraints(
      { video: { facingMode: { ideal: "environment" } }, audio: false },
      videoRef.current,
      (result, _scanError, controls) => {
        scannerControlsRef.current = controls;
        if (result && !cancelled) {
          const value = result.getText().trim().toLocaleUpperCase("id-ID");
          if (value) {
            updateUnit(scannerTarget.itemKey, scannerTarget.unitIndex, "identifier", value);
            setMessage("Barcode berhasil dibaca. Periksa kembali IMEI/SN sebelum posting.");
            setScannerTarget(null);
          }
        }
      }
    ).then(controls => {
      scannerControlsRef.current = controls;
      if (cancelled) controls.stop();
      else setMessage("Kamera aktif. Posisikan barcode IMEI/SN di dalam bingkai.");
    }).catch(e => {
      if (!cancelled) {
        setError(e instanceof Error ? e.message : "Kamera gagal diakses. Periksa izin kamera browser.");
        setScannerTarget(null);
      }
    });
    return () => {
      cancelled = true;
      scannerControlsRef.current?.stop();
      scannerControlsRef.current = null;
    };
  }, [scannerTarget]);

  function updateItem(key: string, patch: Partial<ReceiptItem>) {
    setItems(current => current.map(item => item.key === key ? { ...item, ...patch } : item));
  }

  async function refreshCatalog() {
    const [productResult, variantResult] = await Promise.all([
      supabase.from("products").select("id,name,brand,category,condition").order("name"),
      supabase.from("product_variants").select("id,product_id,sku,network,ram,rom,color,warranty_type").order("sku")
    ]);
    if (productResult.error) throw productResult.error;
    if (variantResult.error) throw variantResult.error;
    setProducts((productResult.data ?? []) as Product[]);
    setVariants((variantResult.data ?? []) as Variant[]);
  }

  function updateUnit(key: string, index: number, field: keyof UnitRow, value: string) {
    const normalized = field === "identifier" ? value.toLocaleUpperCase("id-ID") : value;
    setItems(current => current.map(item => item.key === key
      ? { ...item, units: item.units.map((unit, i) => i === index ? { ...unit, [field]: normalized } : unit) }
      : item));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    let receiptId: string | null = null;
    try {
      if (!userId) throw new Error("Silakan login terlebih dahulu.");
      if (!sourceName.trim()) throw new Error("Nama sumber barang wajib diisi.");
      if (!items.length) throw new Error("Tambahkan minimal satu item produk.");
      const allIdentifiers = items.flatMap(item => item.units.map(unit => unit.identifier.trim().toLocaleUpperCase("id-ID")));
      if (items.some(item => !item.units.length || item.units.some(unit => !unit.identifier.trim() || unit.unit_cost === "" || Number(unit.unit_cost) < 0))) {
        throw new Error("Setiap unit wajib memiliki IMEI/SN dan harga modal.");
      }
      if (new Set(allIdentifiers).size !== allIdentifiers.length) throw new Error("Ada IMEI/SN duplikat pada dokumen penerimaan.");
      if (items.some(item => item.create_product ? (!item.product_name.trim() || !item.brand.trim()) : !item.product_id)) {
        throw new Error("Setiap item harus memiliki produk terdaftar atau identitas produk baru yang lengkap.");
      }
      if (items.some(item => item.create_variant ? !item.create_product && !item.product_id : !item.variant_id)) {
        throw new Error("Pilih varian terdaftar atau lengkapi pembuatan varian baru pada setiap item.");
      }

      const { data: receipt, error: receiptError } = await supabase.from("stock_receipts").insert({
        receipt_number: "SI-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
        source_type: sourceType, source_name: sourceName.trim().toLocaleUpperCase("id-ID"),
        received_at: new Date(receivedAt + "T00:00:00").toISOString(), created_by: userId
      }).select("id").single();
      if (receiptError) throw receiptError;
      receiptId = receipt.id;

      const receiptRows: Array<Record<string, string | number>> = [];
      const productIdsByIdentity = new Map<string, string>();
      const variantIdsByIdentity = new Map<string, string>();
      for (const item of items) {
        let productId = item.product_id;
        if (item.create_product) {
          const productIdentity = [
            item.product_name.trim().toLocaleUpperCase("id-ID"),
            item.brand.trim().toLocaleUpperCase("id-ID"),
            item.category,
            item.condition
          ].join("|");
          const existingProductId = productIdsByIdentity.get(productIdentity);
          if (existingProductId) {
            productId = existingProductId;
          } else {
            const { data, error } = await supabase.from("products").insert({
              name: item.product_name.trim().toLocaleUpperCase("id-ID"),
              brand: item.brand.trim().toLocaleUpperCase("id-ID"),
              category: item.category, condition: item.condition, created_by: userId
            }).select("id").single();
            if (error) throw error;
            productId = data.id;
            productIdsByIdentity.set(productIdentity, productId);
          }
        }

        let variantId = item.variant_id;
        if (item.create_variant) {
          const variantIdentityParts = [
            productId, item.network || "",
            item.ram.trim().toLocaleUpperCase("id-ID"),
            item.rom.trim().toLocaleUpperCase("id-ID"),
            item.color.trim().toLocaleUpperCase("id-ID"),
            item.warranty || ""
          ];
          const variantIdentity = variantIdentityParts.join("|");
          const cachedVariantId = variantIdsByIdentity.get(variantIdentity);
          if (cachedVariantId) {
            variantId = cachedVariantId;
          } else {
            const matchingVariant = variants.find(variant =>
              variant.product_id === productId &&
              (variant.network ?? "") === (item.network || "") &&
              (variant.ram ?? "") === (item.ram.trim().toLocaleUpperCase("id-ID") || "") &&
              (variant.rom ?? "") === (item.rom.trim().toLocaleUpperCase("id-ID") || "") &&
              (variant.color ?? "") === (item.color.trim().toLocaleUpperCase("id-ID") || "") &&
              (variant.warranty_type ?? "") === (item.warranty || "")
            );
            if (matchingVariant) {
              variantId = matchingVariant.id;
            } else {
              const { data, error } = await supabase.from("product_variants").insert({
                product_id: productId, network: item.network || null,
                ram: item.ram.trim().toLocaleUpperCase("id-ID") || null,
                rom: item.rom.trim().toLocaleUpperCase("id-ID") || null,
                color: item.color.trim().toLocaleUpperCase("id-ID") || null,
                warranty_type: item.warranty || null, created_by: userId
              }).select("id").single();
              if (error) throw error;
              variantId = data.id;
            }
            variantIdsByIdentity.set(variantIdentity, variantId);
          }
        }
        if (!productId || !variantId) throw new Error("Produk atau varian item tidak valid.");
        for (const unit of item.units) {
          receiptRows.push({
            receipt_id: receipt.id, product_id: productId, variant_id: variantId,
            identifier_type: unit.identifier_type,
            identifier: unit.identifier.trim().toLocaleUpperCase("id-ID"),
            unit_cost: Number(unit.unit_cost)
          });
        }
      }

      const { error: itemsError } = await supabase.from("stock_receipt_items").insert(receiptRows);
      if (itemsError) throw itemsError;
      const { data: posted, error: postError } = await supabase.rpc("post_stock_receipt", { p_receipt_id: receipt.id });
      if (postError) throw postError;

      setMessage("Penerimaan berhasil diposting. " + String(posted?.units_posted ?? receiptRows.length) + " unit dari " + items.length + " kelompok produk masuk Stock Balance.");
      setItems([blankItem()]);
      try {
        await refreshCatalog();
      } catch (catalogError) {
        setError("Posting stok berhasil, tetapi daftar Product/SKU belum berhasil diperbarui. Muat ulang halaman. " + (catalogError instanceof Error ? catalogError.message : ""));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Terjadi kesalahan saat menyimpan penerimaan.");
      if (receiptId) {
        setError(prev => prev + " Dokumen penerimaan mungkin masih berstatus draft; periksa sebelum mencoba ulang.");
        try { await refreshCatalog(); } catch { /* Keep the original receipt error visible. */ }
      }
    } finally {
      setBusy(false);
    }
  }

  if (!userId) return (
    <main className="content"><div className="panel">
      <h1 className="page-title">Stock Input</h1>
      <p className="page-description">Login diperlukan untuk membuat penerimaan stok.</p>
      <Link className="status-pill" href="/login">Buka Login</Link>
    </div></main>
  );

  const totalUnits = items.reduce((sum, item) => sum + item.units.length, 0);
  const totalValue = items.reduce((sum, item) => sum + item.units.reduce((sub, unit) => sub + (Number(unit.unit_cost) || 0), 0), 0);

  return (
    <main className="content">
      <div className="eyebrow">Inventory / Stock Input</div>
      <h1 className="page-title">Stock Input</h1>
      <p className="page-description">Satu dokumen penerimaan dapat memuat banyak SKU. Setiap panel item mewakili satu kombinasi RAM, ROM, dan warna; beberapa panel dengan identitas Product yang sama akan menggunakan satu master Product yang sama. Setiap unit tetap memiliki IMEI/SN dan harga modal sendiri.</p>

      <form onSubmit={handleSubmit}>
        <section className="panel">
          <h2 className="panel-title">1. Informasi penerimaan</h2>
          <div className="form-grid">
            <label className="field">Sumber barang
              <select value={sourceType} onChange={e => setSourceType(e.target.value as typeof sourceType)}>
                <option value="SUPPLIER">Supplier</option><option value="CUSTOMER_BUYBACK">Pembelian dari pelanggan</option><option value="OTHER">Lainnya</option>
              </select>
            </label>
            <label className="field">Nama sumber / supplier
              <input required value={sourceName} onChange={e => setSourceName(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="NAMA SUPPLIER / PELANGGAN" />
            </label>
            <label className="field">Tanggal penerimaan
              <input type="date" required value={receivedAt} onChange={e => setReceivedAt(e.target.value)} />
            </label>
          </div>
        </section>

        {items.map((item, itemIndex) => {
          const itemVariants = variants.filter(variant => variant.product_id === item.product_id);
          return (
            <section className="panel" key={item.key}>
              <div className="panel-heading">
                <h2 className="panel-title">{itemIndex + 2}. Item produk</h2>
                <button className="remove-button" type="button" disabled={items.length === 1} onClick={() => setItems(current => current.filter(row => row.key !== item.key))}>Hapus item</button>
              </div>
              <label className="field-label">
                <input type="checkbox" checked={item.create_product} onChange={e => updateItem(item.key, { create_product: e.target.checked, product_id: "", variant_id: "", create_variant: e.target.checked })} />
                Buat produk baru
              </label>
              {item.create_product && <p className="panel-copy">Untuk beberapa SKU dari model yang sama dalam satu penerimaan, gunakan nama, Brand, kategori, dan kondisi Product yang sama persis pada setiap panel. Sistem akan menggunakan satu master Product dan membuat SKU berbeda berdasarkan kombinasi spesifikasi.</p>}
              {item.create_product ? (
                <div className="form-grid">
                  <label className="field">Nama produk<input required value={item.product_name} onChange={e => updateItem(item.key, { product_name: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="NAMA PRODUK" /></label>
                  <label className="field">Brand<input required value={item.brand} onChange={e => updateItem(item.key, { brand: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="BRAND" /></label>
                  <label className="field">Kategori<select value={item.category} onChange={e => updateItem(item.key, { category: e.target.value })}>{categories.map(value => <option key={value}>{value}</option>)}</select></label>
                  <label className="field">Kondisi<select value={item.condition} onChange={e => updateItem(item.key, { condition: e.target.value as "NEW" | "SECOND" })}><option value="NEW">Baru</option><option value="SECOND">Second</option></select></label>
                </div>
              ) : (
                <label className="field">Pilih produk
                  <select required value={item.product_id} onChange={e => updateItem(item.key, { product_id: e.target.value, variant_id: "", create_variant: false })}>
                    <option value="">Pilih produk terdaftar</option>
                    {products.map(product => <option key={product.id} value={product.id}>{product.name} — {product.brand} ({product.condition === "NEW" ? "Baru" : "Second"})</option>)}
                  </select>
                </label>
              )}

              {!item.create_product && (
                <label className="field-label">
                  <input type="checkbox" checked={item.create_variant} onChange={e => updateItem(item.key, { create_variant: e.target.checked, variant_id: "" })} />
                  Buat varian baru untuk produk ini
                </label>
              )}
              {item.create_product || item.create_variant ? (
                <div className="form-grid">
                  <label className="field">Network<select value={item.network} onChange={e => updateItem(item.key, { network: e.target.value })}><option>2G</option><option>3G</option><option>4G</option><option>5G</option><option>Wi-Fi</option><option>LTE</option><option>Other</option></select></label>
                  <label className="field">RAM<input list={`ram-${item.key}`} value={item.ram} onChange={e => updateItem(item.key, { ram: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="PILIH ATAU KETIK RAM" /><datalist id={`ram-${item.key}`}>{ramOptions.map(value => <option key={value} value={value} />)}</datalist></label>
                  <label className="field">ROM / Penyimpanan<input list={`rom-${item.key}`} value={item.rom} onChange={e => updateItem(item.key, { rom: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="PILIH ATAU KETIK ROM" /><datalist id={`rom-${item.key}`}>{romOptions.map(value => <option key={value} value={value} />)}</datalist></label>
                  <label className="field">Warna<input value={item.color} onChange={e => updateItem(item.key, { color: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="WARNA" /></label>
                  <label className="field">Garansi<select value={item.warranty} onChange={e => updateItem(item.key, { warranty: e.target.value })}><option>Distributor</option><option>Resmi</option><option>Personal</option><option>Tanpa Garansi</option></select></label>
                </div>
              ) : (
                <label className="field">Pilih SKU / varian
                  <select required value={item.variant_id} onChange={e => updateItem(item.key, { variant_id: e.target.value })}>
                    <option value="">Pilih varian</option>
                    {itemVariants.map(variant => <option key={variant.id} value={variant.id}>{variant.sku} · {[variant.network,variant.ram,variant.rom,variant.color,variant.warranty_type].filter(Boolean).join(" / ")}</option>)}
                  </select>
                </label>
              )}

              <div className="panel-heading" style={{ marginTop: 22 }}>
                <h3 className="panel-title">Identitas unit dan harga modal</h3>
                <button className="secondary-button" type="button" onClick={() => updateItem(item.key, { units: [...item.units, blankUnit()] })}>+ Tambah unit</button>
              </div>
              <div className="unit-list">
                {item.units.map((unit, unitIndex) => (
                  <div className="unit-row" key={unitIndex}>
                    <label className="field">Jenis identitas<select value={unit.identifier_type} onChange={e => updateUnit(item.key, unitIndex, "identifier_type", e.target.value)}><option value="IMEI">IMEI</option><option value="SN">Serial Number</option></select></label>
                    <label className="field">IMEI / Serial Number
                      <input required value={unit.identifier} onChange={e => updateUnit(item.key, unitIndex, "identifier", e.target.value)} placeholder="SCAN BARCODE ATAU KETIK IDENTITAS" />
                      <button className="secondary-button" type="button" onClick={() => setScannerTarget({ itemKey: item.key, unitIndex })}>Buka kamera & scan</button>
                    </label>
                    <label className="field">Harga modal (Rp)<input required type="number" min="0" step="1" value={unit.unit_cost} onChange={e => updateUnit(item.key, unitIndex, "unit_cost", e.target.value)} placeholder="0" /></label>
                    <button className="remove-button" type="button" disabled={item.units.length === 1} onClick={() => updateItem(item.key, { units: item.units.filter((_unit, index) => index !== unitIndex) })}>Hapus unit</button>
                  </div>
                ))}
              </div>
              <p className="panel-copy">{item.units.length} unit · Nilai item Rp {item.units.reduce((sum, unit) => sum + (Number(unit.unit_cost) || 0), 0).toLocaleString("id-ID")}</p>
            </section>
          );
        })}

        <button className="secondary-button" type="button" onClick={() => setItems(current => [...current, blankItem()])}>+ Tambah item produk</button>
        {scannerTarget && (
          <div className="scanner-overlay" role="dialog" aria-modal="true" aria-label="Pemindai barcode">
            <div className="scanner-dialog">
              <div className="scanner-heading"><div><h2 className="panel-title">Scan IMEI / Serial Number</h2><p className="panel-copy">Arahkan barcode ke bingkai kamera. Kamera belakang diprioritaskan.</p></div><button className="remove-button" type="button" onClick={() => setScannerTarget(null)}>Tutup</button></div>
              <video ref={videoRef} className="scanner-video" autoPlay muted playsInline />
              <p className="panel-copy">Pastikan browser mendapat izin kamera dan halaman dibuka melalui HTTPS.</p>
            </div>
          </div>
        )}
        {error && <p className="error-message" role="alert">{error}</p>}
        {message && <p className="success-message" role="status">{message}</p>}
        <div className="submit-row">
          <span className="panel-copy">{items.length} item · {totalUnits} unit · Total nilai Rp {totalValue.toLocaleString("id-ID")}</span>
          <button className="primary-button" disabled={busy} type="submit">{busy ? "Memproses..." : "Simpan & Posting Stok"}</button>
        </div>
      </form>
    </main>
  );
}
