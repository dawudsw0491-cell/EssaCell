"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Product = { id: string; name: string; brand: string; category: string; condition: "NEW" | "SECOND" };
type Variant = { id: string; product_id: string; sku: string; network: string | null; ram: string | null; rom: string | null; color: string | null; warranty_type: string | null };
type UnitRow = { identifier: string; identifier_type: "IMEI" | "SN"; unit_cost: string };

const categories = ["Smartphone", "Tablet", "Laptop", "Desktop / PC", "Smartwatch", "Feature Phone", "Audio", "Aksesoris", "Komponen", "Printer", "Networking", "Lainnya"];

export default function StockInputPage() {
  const supabase = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [selectedProduct, setSelectedProduct] = useState("");
  const [selectedVariant, setSelectedVariant] = useState("");
  const [newProduct, setNewProduct] = useState(false);
  const [newVariant, setNewVariant] = useState(false);
  const [productName, setProductName] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("Smartphone");
  const [condition, setCondition] = useState<"NEW" | "SECOND">("NEW");
  const [network, setNetwork] = useState("4G");
  const [ram, setRam] = useState("");
  const [rom, setRom] = useState("");
  const [color, setColor] = useState("");
  const [warranty, setWarranty] = useState("Distributor");
  const [sourceType, setSourceType] = useState<"SUPPLIER" | "CUSTOMER_BUYBACK" | "OTHER">("SUPPLIER");
  const [sourceName, setSourceName] = useState("");
  const [receivedAt, setReceivedAt] = useState(new Date().toISOString().slice(0, 10));
  const [units, setUnits] = useState<UnitRow[]>([{ identifier: "", identifier_type: "IMEI", unit_cost: "" }]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [scanningIndex, setScanningIndex] = useState<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerControlsRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    let alive = true;
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!alive) return;
      setUserId(user?.id ?? null);
      if (!user) return;
      const { data, error } = await supabase.from("products").select("id,name,brand,category,condition").order("name");
      if (error) setError(error.message);
      else setProducts((data ?? []) as Product[]);
    }
    void load();
    return () => { alive = false; };
  }, [supabase]);

  useEffect(() => {
    let alive = true;
    async function loadVariants() {
      if (!selectedProduct) { setVariants([]); setSelectedVariant(""); return; }
      const { data, error } = await supabase.from("product_variants")
        .select("id,product_id,sku,network,ram,rom,color,warranty_type")
        .eq("product_id", selectedProduct).order("sku");
      if (!alive) return;
      if (error) setError(error.message);
      else setVariants((data ?? []) as Variant[]);
    }
    void loadVariants();
    return () => { alive = false; };
  }, [selectedProduct, supabase]);

  useEffect(() => {
    if (scanningIndex === null || !videoRef.current) return;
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
            updateUnit(scanningIndex, "identifier", value);
            setMessage("Barcode berhasil dibaca. Periksa kembali IMEI/SN sebelum posting.");
            setScanningIndex(null);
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
        setScanningIndex(null);
      }
    });
    return () => {
      cancelled = true;
      scannerControlsRef.current?.stop();
      scannerControlsRef.current = null;
    };
  }, [scanningIndex]);


  function updateUnit(index: number, field: keyof UnitRow, value: string) {
    const normalizedValue = field === "identifier" ? value.toLocaleUpperCase("id-ID") : value;
    setUnits(current => current.map((unit, i) => i === index ? { ...unit, [field]: normalizedValue } : unit));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      if (!userId) throw new Error("Silakan login terlebih dahulu.");
      if (!sourceName.trim()) throw new Error("Nama sumber barang wajib diisi.");
      if (units.length === 0 || units.some(u => !u.identifier.trim() || !u.unit_cost || Number(u.unit_cost) < 0)) {
        throw new Error("Setiap unit wajib memiliki IMEI/SN dan harga perolehan.");
      }
      const normalized = units.map(u => u.identifier.trim().toUpperCase());
      if (new Set(normalized).size !== normalized.length) throw new Error("Ada IMEI/SN duplikat dalam input ini.");

      let productId = selectedProduct;
      if (newProduct || !productId) {
        if (!productName.trim() || !brand.trim()) throw new Error("Nama produk dan merek wajib diisi.");
        const { data, error } = await supabase.from("products").insert({
          name: productName.trim().toLocaleUpperCase("id-ID"), brand: brand.trim().toLocaleUpperCase("id-ID"), category, condition, created_by: userId
        }).select("id").single();
        if (error) throw error;
        productId = data.id;
      }

      let variantId = selectedVariant;
      if (newVariant || !variantId) {
        const { data, error } = await supabase.from("product_variants").insert({
          product_id: productId, network: network || null, ram: ram || null,
          rom: rom.trim().toLocaleUpperCase("id-ID") || null, color: color.trim().toLocaleUpperCase("id-ID") || null, warranty_type: warranty || null, created_by: userId
        }).select("id").single();
        if (error) throw error;
        variantId = data.id;
      }
      if (!productId || !variantId) throw new Error("Produk dan varian belum dipilih.");

      const { data: receipt, error: receiptError } = await supabase.from("stock_receipts").insert({
        receipt_number: "SI-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
        source_type: sourceType, source_name: sourceName.trim().toLocaleUpperCase("id-ID"),
        received_at: new Date(receivedAt + "T00:00:00").toISOString(), created_by: userId
      }).select("id").single();
      if (receiptError) throw receiptError;

      const { error: itemsError } = await supabase.from("stock_receipt_items").insert(
        units.map(unit => ({
          receipt_id: receipt.id, product_id: productId, variant_id: variantId,
          identifier_type: unit.identifier_type, identifier: unit.identifier.trim().toUpperCase(),
          unit_cost: Number(unit.unit_cost)
        }))
      );
      if (itemsError) throw itemsError;

      const { data: posted, error: postError } = await supabase.rpc("post_stock_receipt", { p_receipt_id: receipt.id });
      if (postError) throw postError;

      setMessage("Penerimaan berhasil diposting. " + String(posted?.units_posted ?? units.length) + " unit masuk Stock Balance.");
      setSelectedProduct(productId); setNewProduct(false); setNewVariant(false);
      setProductName(""); setBrand(""); setSelectedVariant(""); setUnits([{ identifier: "", identifier_type: "IMEI", unit_cost: "" }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Terjadi kesalahan saat menyimpan penerimaan.");
    } finally {
      setBusy(false);
    }
  }

  if (!userId) return (
    <main className="content">
      <div className="panel">
        <h1 className="page-title">Stock Input</h1>
        <p className="page-description">Login diperlukan untuk membuat produk, varian, dan transaksi penerimaan stok.</p>
        <Link className="status-pill" href="/login">Buka Login</Link>
      </div>
    </main>
  );

  return (
    <main className="content">
      <div className="eyebrow">Inventory / Stock Input</div>
      <h1 className="page-title">Stock Input</h1>
      <p className="page-description">Satu alur untuk membuat identitas produk, varian, unit IMEI/SN, mencatat harga perolehan, dan memposting stok.</p>

      <form onSubmit={handleSubmit}>
        <section className="panel">
          <h2 className="panel-title">1. Identitas produk</h2>
          <label className="field-label"><input type="checkbox" checked={newProduct} onChange={e => { setNewProduct(e.target.checked); setSelectedProduct(""); }} /> Buat produk baru</label>
          {!newProduct ? (
            <label className="field">Pilih produk
              <select required value={selectedProduct} onChange={e => setSelectedProduct(e.target.value)}>
                <option value="">Pilih produk terdaftar</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name} — {p.brand} ({p.condition === "NEW" ? "Baru" : "Second"})</option>)}
              </select>
            </label>
          ) : (
            <div className="form-grid">
              <label className="field">Nama produk<input required value={productName} onChange={e => setProductName(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="Contoh: Samsung Galaxy A56" /></label>
              <label className="field">Merek<input required value={brand} onChange={e => setBrand(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="Samsung" /></label>
              <label className="field">Kategori<select value={category} onChange={e => setCategory(e.target.value)}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
              <label className="field">Kondisi<select value={condition} onChange={e => setCondition(e.target.value as "NEW" | "SECOND")}><option value="NEW">Baru</option><option value="SECOND">Second</option></select></label>
            </div>
          )}
        </section>

        <section className="panel">
          <h2 className="panel-title">2. Varian produk</h2>
          <label className="field-label"><input type="checkbox" checked={newVariant} onChange={e => { setNewVariant(e.target.checked); setSelectedVariant(""); }} /> Buat varian baru</label>
          {!newVariant && variants.length > 0 ? (
            <label className="field">Pilih SKU / varian
              <select required value={selectedVariant} onChange={e => setSelectedVariant(e.target.value)}>
                <option value="">Pilih varian</option>
                {variants.map(v => <option key={v.id} value={v.id}>{v.sku} · {[v.network,v.ram,v.rom,v.color,v.warranty_type].filter(Boolean).join(" / ")}</option>)}
              </select>
            </label>
          ) : (
            <div className="form-grid">
              <label className="field">Network<select value={network} onChange={e => setNetwork(e.target.value)}><option>2G</option><option>3G</option><option>4G</option><option>5G</option><option>Wi-Fi</option><option>LTE</option><option>Other</option></select></label>
              <label className="field">RAM<input list="ram-options" value={ram} onChange={e => setRam(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="Pilih atau ketik RAM, contoh 8GB" /><datalist id="ram-options">{["2GB","3GB","4GB","6GB","8GB","12GB","16GB","18GB","24GB","32GB","64GB"].map(value => <option key={value} value={value} />)}</datalist></label>
              <label className="field">ROM / Penyimpanan<input list="rom-options" value={rom} onChange={e => setRom(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="Pilih atau ketik ROM, contoh 256GB" /><datalist id="rom-options">{["16GB","32GB","64GB","128GB","256GB","512GB","1TB","2TB","4TB"].map(value => <option key={value} value={value} />)}</datalist></label>
              <label className="field">Warna<input value={color} onChange={e => setColor(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="Black" /></label>
              <label className="field">Garansi<select value={warranty} onChange={e => setWarranty(e.target.value)}><option>Distributor</option><option>Resmi</option><option>Personal</option><option>Tanpa Garansi</option></select></label>
            </div>
          )}
          {newProduct && <p className="panel-copy">Varian baru akan dibuat untuk produk yang baru disimpan.</p>}
        </section>

        <section className="panel">
          <h2 className="panel-title">3–4. Sumber barang dan identitas unit</h2>
          <div className="form-grid">
            <label className="field">Sumber barang<select value={sourceType} onChange={e => setSourceType(e.target.value as typeof sourceType)}><option value="SUPPLIER">Supplier</option><option value="CUSTOMER_BUYBACK">Pembelian dari pelanggan</option><option value="OTHER">Lainnya</option></select></label>
            <label className="field">Nama sumber / supplier<input required value={sourceName} onChange={e => setSourceName(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="Nama supplier / pelanggan" /></label>
            <label className="field">Tanggal penerimaan<input type="date" required value={receivedAt} onChange={e => setReceivedAt(e.target.value)} /></label>
          </div>
          <div className="unit-list">
            {units.map((unit, index) => (
              <div className="unit-row" key={index}>
                <label className="field">Jenis identitas<select value={unit.identifier_type} onChange={e => updateUnit(index,"identifier_type",e.target.value)}><option value="IMEI">IMEI</option><option value="SN">Serial Number</option></select></label>
                <label className="field">IMEI / Serial Number<input required value={unit.identifier} onChange={e => updateUnit(index,"identifier",e.target.value)} placeholder="Scan barcode atau ketik identitas" /><button className="secondary-button" type="button" onClick={() => setScanningIndex(index)}>Buka kamera & scan</button></label>
                <label className="field">Harga perolehan (Rp)<input required type="number" min="0" step="1" value={unit.unit_cost} onChange={e => updateUnit(index,"unit_cost",e.target.value)} placeholder="0" /></label>
                <button className="remove-button" type="button" onClick={() => setUnits(current => current.filter((_,i) => i !== index))} disabled={units.length === 1}>Hapus</button>
              </div>
            ))}
          </div>
          <button className="secondary-button" type="button" onClick={() => setUnits(current => [...current,{identifier:"",identifier_type:"IMEI",unit_cost:""}])}>+ Tambah unit</button>
        </section>

        {scanningIndex !== null && (
          <div className="scanner-overlay" role="dialog" aria-modal="true" aria-label="Pemindai barcode">
            <div className="scanner-dialog">
              <div className="scanner-heading">
                <div><h2 className="panel-title">Scan IMEI / Serial Number</h2><p className="panel-copy">Arahkan barcode ke bingkai kamera. Kamera belakang diprioritaskan.</p></div>
                <button className="remove-button" type="button" onClick={() => setScanningIndex(null)}>Tutup</button>
              </div>
              <video ref={videoRef} className="scanner-video" autoPlay muted playsInline />
              <p className="panel-copy">Pastikan browser mendapat izin kamera dan halaman dibuka melalui HTTPS.</p>
            </div>
          </div>
        )}
        {error && <p className="error-message" role="alert">{error}</p>}
        {message && <p className="success-message" role="status">{message}</p>}
        <div className="submit-row">
          <span className="panel-copy">{units.length} unit · Total nilai Rp {units.reduce((sum,u)=>sum+(Number(u.unit_cost)||0),0).toLocaleString("id-ID")}</span>
          <button className="primary-button" disabled={busy} type="submit">{busy ? "Memproses..." : "Simpan & Posting Stok"}</button>
        </div>
      </form>
    </main>
  );
}
