"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Product = { id: string; name: string; brand: string; category: string; condition: "NEW" | "SECOND" };
type Variant = { id: string; product_id: string; sku: string; network: string | null; ram: string | null; rom: string | null; color: string | null; warranty_type: string | null };
type UnitRow = { identifier: string; identifier_type: "IMEI" | "SN"; unit_cost: string };
type ReceiptItem = {
  key: string; product_id: string; create_product: boolean; product_name: string; brand: string;
  category: string; condition: "NEW" | "SECOND"; variant_id: string; create_variant: boolean; master_only: boolean;
  network: string; ram: string; rom: string; color: string; warranty: string; units: UnitRow[];
};

const categories = ["Smartphone", "Tablet", "Laptop", "Desktop / PC", "Smartwatch", "Feature Phone", "Audio", "Aksesoris", "Komponen", "Printer", "Networking", "Lainnya"];
const ramOptions = ["2GB","3GB","4GB","6GB","8GB","12GB","16GB","18GB","24GB","32GB","64GB"];
const romOptions = ["16GB","32GB","64GB","128GB","256GB","512GB","1TB","2TB","4TB"];
const blankUnit = (): UnitRow => ({ identifier: "", identifier_type: "IMEI", unit_cost: "" });
const blankItem = (): ReceiptItem => ({
  key: crypto.randomUUID(), product_id: "", create_product: false, product_name: "", brand: "",
  category: "Smartphone", condition: "NEW", variant_id: "", create_variant: false, master_only: false,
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
  const [scannerTarget, setScannerTarget] = useState<{ itemKey: string; unitIndex: number; identifierType: "IMEI" | "SN" } | null>(null);
  const [scannerStatus, setScannerStatus] = useState("Menyiapkan kamera...");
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
    const target = scannerTarget;
    let stopped = false;
    let stream: MediaStream | null = null;
    let scanFrameId = 0;
    let frameCounter = 0;
    let lastStatusAt = 0;
    let lastScanAt = 0;
    const video = videoRef.current!;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const hints = new Map<DecodeHintType, unknown>([
      [DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF,
        BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E, BarcodeFormat.CODABAR
      ]],
      [DecodeHintType.TRY_HARDER, true]
    ]);
    const zxing = new BrowserMultiFormatReader(hints);
    let nativeDetector: { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string; boundingBox?: DOMRectReadOnly }>> } | null = null;

    setError("");
    setScannerStatus("Meminta izin kamera...");
    setMessage("");

    const isValid = (raw: string) => {
      const value = raw.trim().toLocaleUpperCase("id-ID");
      return target.identifierType === "IMEI" ? /^\\d{15}$/.test(value) : value.length >= 4 && value.length <= 64;
    };
    const accept = (raw: string) => {
      const value = raw.trim().toLocaleUpperCase("id-ID");
      if (!isValid(value) || stopped) return false;
      updateUnit(target.itemKey, target.unitIndex, "identifier", value);
      setScannerStatus("Berhasil dibaca: " + value);
      setMessage("Barcode berhasil dibaca. Periksa kembali sebelum menyimpan.");
      setScannerTarget(null);
      return true;
    };

    async function startScanner() {
      if (!context) throw new Error("Browser tidak dapat membuat area pemindaian.");
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet]
        }
      });
      if (stopped) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      await video.play();
      const track = stream.getVideoTracks()[0];
      if (track) {
        const capabilities = track.getCapabilities() as MediaTrackCapabilities & { focusMode?: string[]; zoom?: { min: number; max: number; step?: number } };
        if (capabilities.focusMode?.includes("continuous")) {
          void track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => undefined);
        }
      }

      const Detector = (window as Window & { BarcodeDetector?: new (options?: { formats?: string[] }) => typeof nativeDetector extends infer T ? NonNullable<T> : never }).BarcodeDetector;
      if (Detector) {
        try {
          const supported = await (Detector as unknown as { getSupportedFormats?: () => Promise<string[]> }).getSupportedFormats?.() ?? [];
          const wanted = ["code_128", "code_39", "itf", "ean_13", "ean_8", "upc_a", "upc_e", "codabar"];
          const formats = wanted.filter(format => supported.includes(format));
          if (formats.length) nativeDetector = new (Detector as unknown as new (options: { formats: string[] }) => NonNullable<typeof nativeDetector>)({ formats });
        } catch {
          nativeDetector = null;
        }
      }

      setScannerStatus(nativeDetector
        ? "Scanner cepat aktif. Pusatkan SATU barcode pada kotak hijau."
        : "Scanner aktif. Pusatkan SATU barcode pada kotak hijau.");

      const scan = async () => {
        if (stopped) return;
        const scanNow = performance.now();
        if (scanNow - lastScanAt < 120) {
          scanFrameId = window.requestAnimationFrame(() => { void scan(); });
          return;
        }
        lastScanAt = scanNow;
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth && video.videoHeight) {
          frameCounter += 1;
          const cropWidth = Math.round(video.videoWidth * 0.94);
          const cropHeight = Math.round(video.videoHeight * 0.16);
          const cropX = Math.round((video.videoWidth - cropWidth) / 2);
          const cropY = Math.round((video.videoHeight - cropHeight) / 2);
          canvas.width = cropWidth * 2;
          canvas.height = cropHeight * 2;
          context.drawImage(video, cropX, cropY, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);

          try {
            if (nativeDetector) {
              const detected = await nativeDetector.detect(canvas);
              for (const code of detected) {
                if (accept(code.rawValue)) return;
              }
              if (detected.length) {
                setScannerStatus("Barcode terlihat, tetapi bukan format " + target.identifierType + ". Pastikan memilih barcode IMEI.");
              }
              // Native detector is fast, but use ZXing as a fallback on the same crop.
              try {
                const fallbackResult = zxing.decodeFromCanvas(canvas);
                if (accept(fallbackResult.getText())) return;
              } catch {
                if (frameCounter % 3 === 0) {
                  for (const heightRatio of [0.22, 0.30]) {
                    const h = Math.round(video.videoHeight * heightRatio);
                    const y = Math.max(0, Math.min(video.videoHeight - h, Math.round((video.videoHeight - h) / 2)));
                    canvas.width = cropWidth * 2;
                    canvas.height = h * 2;
                    context.drawImage(video, cropX, y, cropWidth, h, 0, 0, canvas.width, canvas.height);
                    try {
                      const fallbackWide = zxing.decodeFromCanvas(canvas);
                      if (accept(fallbackWide.getText())) return;
                    } catch {
                      // Wider crop also had no barcode; continue the live scan.
                    }
                  }
                }
              }
            } else {
              const result = zxing.decodeFromCanvas(canvas);
              if (accept(result.getText())) return;
              setScannerStatus("Barcode terbaca, tetapi formatnya bukan " + target.identifierType + ".");
            }
          } catch {
            // Coba beberapa tinggi area bidik agar barcode tidak terpotong saat posisi sedikit bergeser.
            if (frameCounter % 3 === 0) {
              for (const heightRatio of [0.22, 0.30]) {
                const h = Math.round(video.videoHeight * heightRatio);
                const y = Math.max(0, Math.min(video.videoHeight - h, Math.round((video.videoHeight - h) / 2)));
                canvas.width = Math.round(video.videoWidth * 0.94) * 2;
                canvas.height = h * 2;
                context.drawImage(video, cropX, y, Math.round(video.videoWidth * 0.94), h, 0, 0, canvas.width, canvas.height);
                try {
                  const result = zxing.decodeFromCanvas(canvas);
                  if (accept(result.getText())) return;
                } catch {
                  // No barcode in this alternate crop.
                }
              }
            }
          }
          const now = Date.now();
          if (now - lastStatusAt > 1800 && !stopped) {
            setScannerStatus("Belum terbaca. Geser barcode ke tengah kotak, dekatkan perlahan, lalu tahan stabil.");
            lastStatusAt = now;
          }
        }
        if (!stopped) scanFrameId = window.requestAnimationFrame(() => { void scan(); });
      };
      void scan();
    }

    void startScanner().catch(e => {
      if (!stopped) {
        setError(e instanceof Error ? e.message : "Kamera gagal diakses. Periksa izin kamera browser.");
        setScannerTarget(null);
      }
    });

    scannerControlsRef.current = {
      stop: () => {
        stopped = true;
        window.cancelAnimationFrame(scanFrameId);
        stream?.getTracks().forEach(track => track.stop());
        video.pause();
        video.srcObject = null;
      }
    };

    return () => {
      stopped = true;
      window.cancelAnimationFrame(scanFrameId);
      stream?.getTracks().forEach(track => track.stop());
      video.pause();
      video.srcObject = null;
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
    try {
      if (!userId) throw new Error("Silakan login terlebih dahulu.");
      const hasPhysicalUnits = items.some(item => !item.master_only && item.units.length > 0);
      if (hasPhysicalUnits && !sourceName.trim()) throw new Error("Nama sumber barang wajib diisi untuk penerimaan unit fisik.");
      if (!items.length) throw new Error("Tambahkan minimal satu item produk.");
      const allIdentifiers = items.flatMap(item => item.units.map(unit => unit.identifier.trim().toLocaleUpperCase("id-ID")));
      if (items.some(item => !item.master_only && (!item.units.length || item.units.some(unit => !unit.identifier.trim() || unit.unit_cost === "" || !Number.isFinite(Number(unit.unit_cost)) || Number(unit.unit_cost) < 0)))) {
        throw new Error("Setiap unit wajib memiliki IMEI/SN dan harga modal yang valid.");
      }
      if (new Set(allIdentifiers).size !== allIdentifiers.length) throw new Error("Ada IMEI/SN duplikat pada input ini.");
      if (items.some(item => item.create_product ? (!item.product_name.trim() || !item.brand.trim()) : !item.product_id)) {
        throw new Error("Setiap item harus memiliki Product terdaftar atau identitas Product baru yang lengkap.");
      }
      if (items.some(item => item.master_only && !item.create_product && !item.create_variant)) throw new Error("Pendaftaran tanpa stok harus membuat Product atau SKU baru.");
      if (items.some(item => !item.create_product && !item.create_variant && !item.variant_id)) {
        throw new Error("Pilih SKU terdaftar atau buat Variant baru.");
      }
      if (items.some(item => (item.create_product || item.create_variant) && !item.ram.trim() && !item.rom.trim() && !item.color.trim())) {
        throw new Error("Isi minimal satu spesifikasi Variant: RAM, ROM, atau warna.");
      }

      const payload = {
        receipt_number: "SI-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
        source_type: sourceType,
        source_name: sourceName.trim() ? sourceName.trim().toLocaleUpperCase("id-ID") : "MASTER PRODUCT/SKU",
        received_at: new Date(receivedAt + "T00:00:00").toISOString(),
        items: items.map(item => ({
          product_id: item.create_product ? null : item.product_id,
          create_product: item.create_product,
          product: item.create_product ? {
            name: item.product_name.trim().toLocaleUpperCase("id-ID"),
            brand: item.brand.trim().toLocaleUpperCase("id-ID"),
            category: item.category,
            condition: item.condition
          } : null,
          create_variant: item.create_product || item.create_variant,
          variant_id: item.create_product || item.create_variant ? null : item.variant_id,
          variant: item.create_product || item.create_variant ? {
            network: item.network || null,
            ram: item.ram.trim().toLocaleUpperCase("id-ID") || null,
            rom: item.rom.trim().toLocaleUpperCase("id-ID") || null,
            color: item.color.trim().toLocaleUpperCase("id-ID") || null,
            warranty_type: item.warranty || null
          } : null,
          units: item.master_only ? [] : item.units.map(unit => ({
            identifier_type: unit.identifier_type,
            identifier: unit.identifier.trim().toLocaleUpperCase("id-ID"),
            unit_cost: Number(unit.unit_cost)
          }))
        }))
      };

      const { data, error: saveError } = await supabase.rpc("save_stock_input", { p_payload: payload });
      if (saveError) throw saveError;
      const savedUnits = Number(data?.units_saved ?? totalUnits);
      const savedMasters = Number(data?.master_items_saved ?? 0);
      setMessage(savedUnits > 0
        ? "Data berhasil disimpan. " + savedUnits + " unit langsung tercatat pada Stock Balance."
        : savedMasters + " Product/SKU berhasil didaftarkan. Stok tetap 0 sampai unit fisik dimasukkan.");
      setItems([blankItem()]);
      try {
        await refreshCatalog();
      } catch (catalogError) {
        setError("Transaksi berhasil disimpan, tetapi katalog belum diperbarui. Muat ulang halaman. " + (catalogError instanceof Error ? catalogError.message : ""));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Data gagal disimpan. Tidak ada transaksi parsial yang dibuat.");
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
              <input required={items.some(item => !item.master_only)} value={sourceName} onChange={e => setSourceName(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="NAMA SUPPLIER / PELANGGAN" />
            </label>
            <label className="field">Tanggal penerimaan
              <input type="date" required value={receivedAt} onChange={e => setReceivedAt(e.target.value)} />
            </label>
          </div>
        </section>

        <div className="items-toolbar"><span className="items-toolbar-label">2. Item produk</span><button className="secondary-button add-item-button" type="button" onClick={() => setItems(current => [...current, blankItem()])}>+ Tambah item produk</button></div>
        {items.map((item, itemIndex) => {
          const itemVariants = variants.filter(variant => variant.product_id === item.product_id);
          return (
            <section className="panel" key={item.key}>
              <div className="panel-heading">
                <h2 className="panel-title">Item produk {itemIndex + 1}</h2>
                <button className="remove-button compact-remove-button" type="button" disabled={items.length === 1} onClick={() => setItems(current => current.filter(row => row.key !== item.key))}>Hapus item</button>
              </div>
              <label className="field-label">
                <input type="checkbox" checked={item.master_only} disabled={!item.create_product && !item.create_variant}
                  onChange={e => updateItem(item.key, { master_only: e.target.checked, units: e.target.checked ? [] : [blankUnit()] })} />
                Daftarkan Product & SKU saja (stok tetap 0)
              </label>
              <label className="field-label">
                <input type="checkbox" checked={item.create_product} onChange={e => updateItem(item.key, { create_product: e.target.checked, product_id: "", variant_id: "", create_variant: e.target.checked, master_only: e.target.checked ? item.master_only : false })} />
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
                  <input type="checkbox" checked={item.create_variant} onChange={e => updateItem(item.key, { create_variant: e.target.checked, variant_id: "", master_only: e.target.checked ? item.master_only : false })} />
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

              {!item.master_only && <>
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
                      <button className="secondary-button" type="button" onClick={() => setScannerTarget({ itemKey: item.key, unitIndex, identifierType: unit.identifier_type })}>Buka kamera & scan</button>
                    </label>
                    <label className="field">Harga modal (Rp)<input required type="number" min="0" step="1" value={unit.unit_cost} onChange={e => updateUnit(item.key, unitIndex, "unit_cost", e.target.value)} placeholder="0" /></label>
                    <button className="remove-button compact-remove-button unit-remove-button" type="button" disabled={item.units.length === 1} onClick={() => updateItem(item.key, { units: item.units.filter((_unit, index) => index !== unitIndex) })}>Hapus unit</button>
                  </div>
                ))}
              </div>
              <p className="panel-copy">{item.units.length} unit · Nilai item Rp {item.units.reduce((sum, unit) => sum + (Number(unit.unit_cost) || 0), 0).toLocaleString("id-ID")}</p>
              </>}
              {item.master_only && <p className="panel-copy">Product dan SKU akan tersimpan sebagai master. Belum ada unit fisik, sehingga Stock Balance tetap 0.</p>}
            </section>
          );
        })}

        {scannerTarget && (
          <div className="scanner-overlay" role="dialog" aria-modal="true" aria-label="Pemindai barcode">
            <div className="scanner-dialog">
              <div className="scanner-heading"><div><h2 className="panel-title">Scan IMEI / Serial Number</h2><p className="panel-copy">Pusatkan satu barcode di kotak bidik. Area pembacaan lebih lebar agar barcode tidak terpotong; IMEI hanya diterima jika tepat 15 digit.</p></div><button className="remove-button" type="button" onClick={() => setScannerTarget(null)}>Tutup</button></div>
              <div className="scanner-viewfinder"><video ref={videoRef} className="scanner-video" autoPlay muted playsInline /><div className="scanner-target-frame" aria-hidden="true"><span /></div></div>
              <div className="scanner-live-status" role="status">{scannerStatus}</div>
              <p className="panel-copy">Pastikan browser mendapat izin kamera dan halaman dibuka melalui HTTPS.</p>
            </div>
          </div>
        )}
        {error && <p className="error-message" role="alert">{error}</p>}
        {message && <p className="success-message" role="status">{message}</p>}
        <div className="submit-row">
          <span className="panel-copy">{items.length} item · {totalUnits} unit · Total nilai Rp {totalValue.toLocaleString("id-ID")}</span>
          <button className="primary-button" disabled={busy} type="submit">{busy ? "Memproses..." : "Simpan Data"}</button>
        </div>
      </form>
    </main>
  );
}
