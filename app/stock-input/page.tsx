"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { formatThousandsInput, parseThousandsInput } from "@/lib/number-format";
import {formatJakartaDate,useSystemClock} from "@/lib/use-system-clock";
import { readIdentifierFromImage } from "@/lib/identifier-ocr";

type Product = { id: string; name: string; brand: string; condition: "NEW" | "SECOND" };
type Variant = { id: string; product_id: string; sku: string; network: string | null; ram: string | null; rom: string | null; color: string | null; warranty_type: string | null };
type UnitRow = { identifier: string; identifier_type: "IMEI" | "SN"; unit_cost: string };
type ReceiptItem = {
  key: string; condition: "NEW" | "SECOND"; product_id: string; create_product: boolean; product_name: string; brand: string;
  variant_id: string; create_variant: boolean;
  network: string; ram: string; rom: string; color: string; warranty: string; units: UnitRow[];
};

const ramOptions = ["2GB","3GB","4GB","6GB","8GB","12GB","16GB","18GB","24GB","32GB","64GB"];
const romOptions = ["16GB","32GB","64GB","128GB","256GB","512GB","1TB","2TB","4TB"];
const blankUnit = (): UnitRow => ({ identifier: "", identifier_type: "IMEI", unit_cost: "" });
function normalizeStockIdentifier(value: string, type: "IMEI" | "SN") {
  const trimmed = value.trim().toLocaleUpperCase("id-ID");
  if (type === "SN") return trimmed;
  const imeiLabel = trimmed.match(/IMEI\\s*1?\\s*[:：#-]?\\s*([0-9\\s-]+)/i);
  const candidate = imeiLabel?.[1] ?? trimmed.replace(/^IMEI\\s*1?\\s*[:：#-]?/i, "");
  return candidate.replace(/\\D/g, "");
}


const blankItem = (): ReceiptItem => ({
  key: crypto.randomUUID(), condition: "NEW", product_id: "", create_product: false, product_name: "", brand: "",
  variant_id: "", create_variant: false,
  network: "4G", ram: "", rom: "", color: "", warranty: "Distributor", units: [blankUnit()]
});

export default function StockInputPage() {
  const supabase = useMemo(() => createClient(), []);
  const systemNow = useSystemClock();
  const systemDate = formatJakartaDate(systemNow);
  const [userId, setUserId] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [items, setItems] = useState<ReceiptItem[]>([blankItem()]);
  const [qtyDraft, setQtyDraft] = useState<Record<string, string>>({});
  const [sourceType, setSourceType] = useState<"SUPPLIER" | "CUSTOMER_BUYBACK" | "OTHER">("SUPPLIER");
  const [sourceName, setSourceName] = useState("");
  const [sourceNameHistory, setSourceNameHistory] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!error && !message) return;
    const timeout = window.setTimeout(() => {
      setError(current => current === error ? "" : current);
      setMessage(current => current === message ? "" : current);
    }, 5000);
    return () => window.clearTimeout(timeout);
  }, [error, message]);
  const [scannerTarget, setScannerTarget] = useState<{ itemKey: string; unitIndex: number; identifierType: "IMEI" | "SN" } | null>(null);
  useEffect(() => {
    if (!scannerTarget) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setScannerTarget(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [scannerTarget]);
  const [scannerStatus, setScannerStatus] = useState("Menyiapkan kamera...");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerControlsRef = useRef<{ stop: () => void } | null>(null);

  const refreshCatalog = useCallback(async () => {
    const [productResult, variantResult, sourceHistoryResult] = await Promise.all([
      supabase.from("products").select("id,name,brand,condition").order("name"),
      supabase.from("product_variants").select("id,product_id,sku,network,ram,rom,color,warranty_type").order("sku"),
      supabase.from("stock_receipts").select("source_name").order("received_at", { ascending: false }).limit(200)
    ]);
    if (productResult.error) throw productResult.error;
    if (variantResult.error) throw variantResult.error;
    if (sourceHistoryResult.error) throw sourceHistoryResult.error;
    setProducts((productResult.data ?? []) as Product[]);
    setVariants((variantResult.data ?? []) as Variant[]);
    setSourceNameHistory([...new Set((sourceHistoryResult.data ?? []).map(row => row.source_name?.trim()).filter((name): name is string => Boolean(name))) ]);
  }, [supabase]);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const { data: { session }, error: authError } = await supabase.auth.getSession();
        if (!alive) return;
        if (authError) throw authError;
        const user = session?.user ?? null;
        setUserId(user?.id ?? null);
        if (!user) return;
        await refreshCatalog();
      } catch (cause) {
        if (alive) setError(cause instanceof Error ? cause.message : "Gagal memuat data Stock Input.");
      } finally {
        if (alive) setInitialLoading(false);
      }
    }
    void load();
    return () => { alive = false; };
  }, [supabase, refreshCatalog]);

  useEffect(() => {
    if (!scannerTarget || !videoRef.current) return;
    const target = scannerTarget;
    let stopped = false;
    let stream: MediaStream | null = null;
    let scanTimer: ReturnType<typeof setTimeout> | null = null;
    let scanning = false;
    let lastStatusAt = 0;
    let lastOcrAt = 0;
    const video = videoRef.current;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });

    setError("");
    setScannerStatus("Memuat decoder barcode gratis...");
    setMessage("");

    const normalize = (raw: string) => {
      const value = raw.trim().toLocaleUpperCase("id-ID");
      if (target.identifierType === "IMEI") {
        const digits = value.replace(/\D/g, "");
        return /^\d{5,15}$/.test(digits) ? digits : "";
      }
      return value.length >= 5 && value.length <= 100 ? value : "";
    };
    const accept = (raw: string) => {
      const value = normalize(raw);
      if (!value || stopped) return false;
      updateUnit(target.itemKey, target.unitIndex, "identifier", value);
      setScannerStatus("Berhasil dibaca: " + value);
      setMessage("Barcode berhasil dibaca. Periksa kembali sebelum menyimpan.");
      setScannerTarget(null);
      return true;
    };

    async function startScanner() {
      if (!context) throw new Error("Browser tidak dapat membuat area pemindaian.");
      // Open-source WebAssembly decoder: detects multiple 1D/2D barcodes and returns their coordinates.
      const zbar = await import("@undecaf/zbar-wasm");
      if (stopped) return;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 24, max: 30 },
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
        const capabilities = track.getCapabilities() as MediaTrackCapabilities & { focusMode?: string[] };
        if (capabilities.focusMode?.includes("continuous")) {
          void track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => undefined);
        }
      }

      setScannerStatus("Pemindai aktif. Arahkan barcode atau teks IMEI/SN ke kotak tengah.");

      const scan = async () => {
        if (stopped || scanning) return;
        scanning = true;
        try {
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth && video.videoHeight) {
            // Scan the full frame once so the decoder can locate every barcode and report its position.
            const scale = Math.min(1, 960 / video.videoWidth);
            canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
            canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
            const symbols = await zbar.scanImageData(imageData);
            const candidates = symbols.map(symbol => {
              const value = symbol.decode();
              const points = symbol.points ?? [];
              const centerX = points.length ? points.reduce((sum, point) => sum + point.x, 0) / points.length : canvas.width / 2;
              const centerY = points.length ? points.reduce((sum, point) => sum + point.y, 0) / points.length : canvas.height / 2;
              const distance = Math.hypot(centerX / canvas.width - 0.5, centerY / canvas.height - 0.5);
              return { value, type: symbol.typeName, distance };
            });
            const matching = candidates
              .map(candidate => ({ ...candidate, normalized: normalize(candidate.value) }))
              .filter(candidate => candidate.normalized)
              .sort((left, right) => left.distance - right.distance);

            if (matching.length) {
              // Choose the valid IMEI/SN closest to the physical center of the viewfinder.
              if (matching[0].distance <= 0.24 && accept(matching[0].normalized)) return;
              const count = matching.length;
              setScannerStatus(count + " barcode sesuai format ditemukan. Pusatkan barcode yang ingin diambil di kotak tengah.");
            } else if (candidates.length) {
              const types = [...new Set(candidates.map(candidate => candidate.type))].join(", ");
              setScannerStatus("Barcode terdeteksi (" + types + "), tetapi tidak ada nilai " + target.identifierType + " yang valid.");
            } else {
              const now = Date.now();
              if (now - lastStatusAt > 1300) {
                setScannerStatus("Mencari barcode... dekatkan label, pastikan fokus tajam, lalu arahkan barcode ke kotak tengah.");
                lastStatusAt = now;
              }
            }
            const now = Date.now();
            if (now - lastOcrAt >= 1400) {
              lastOcrAt = now;
              try {
                const recognized = await readIdentifierFromImage(canvas, target.identifierType);
                if (recognized && accept(recognized)) {
                  setScannerStatus((target.identifierType === "IMEI" ? "IMEI 1" : "Serial Number") + " berhasil dibaca melalui kamera: " + recognized);
                  setMessage("Identitas berhasil dibaca dari teks layar atau label. Periksa sebelum menyimpan.");
                  return;
                }
              } catch (ocrError) {
                if (now - lastStatusAt > 5000) {
                  setScannerStatus("Pemindaian teks belum siap. " + (ocrError instanceof Error ? ocrError.message : "Coba arahkan kamera lebih dekat."));
                  lastStatusAt = now;
                }
              }
            }
          }
        } catch (scanError) {
          const now = Date.now();
          if (now - lastStatusAt > 1800 && !stopped) {
            setScannerStatus("Decoder gagal membaca frame. " + (scanError instanceof Error ? scanError.message : "Coba posisikan ulang label."));
            lastStatusAt = now;
          }
        } finally {
          scanning = false;
          if (!stopped) scanTimer = setTimeout(() => { void scan(); }, 180);
        }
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
        if (scanTimer) clearTimeout(scanTimer);
        stream?.getTracks().forEach(track => track.stop());
        video.pause();
        video.srcObject = null;
      }
    };

    return () => {
      stopped = true;
      if (scanTimer) clearTimeout(scanTimer);
      stream?.getTracks().forEach(track => track.stop());
      video.pause();
      video.srcObject = null;
      scannerControlsRef.current = null;
    };
  }, [scannerTarget]);

  function updateItem(key: string, patch: Partial<ReceiptItem>) {
    if (patch.units) setQtyDraft(current => ({ ...current, [key]: String(patch.units!.length) }));
    setItems(current => current.map(item => item.key === key ? { ...item, ...patch } : item));
  }

  function removeUnit(key: string, index: number) {
    const item = items.find(row => row.key === key);
    if (!item || item.units.length <= 1) return;
    const nextUnits = item.units.filter((_unit, unitIndex) => unitIndex !== index);
    setItems(current => current.map(row => row.key === key ? { ...row, units: nextUnits } : row));
    setQtyDraft(current => ({ ...current, [key]: String(nextUnits.length) }));
  }

  function updateItemQty(key: string, rawQty: string) {
    const qty = Number(rawQty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 100) return;
    const currentItem = items.find(item => item.key === key);
    if (!currentItem) return;
    if (qty < currentItem.units.length) {
      const removedRows = currentItem.units.slice(qty);
      if (removedRows.some(unit => unit.identifier.trim() || unit.unit_cost.trim())) {
        setError("Kosongkan IMEI/SN dan harga modal pada unit yang akan dihapus sebelum mengurangi Qty.");
        return;
      }
    }
    setItems(current => current.map(item => {
      if (item.key !== key) return item;
      return {
        ...item,
        units: qty < item.units.length
          ? item.units.slice(0, qty)
          : [...item.units, ...Array.from({ length: qty - item.units.length }, blankUnit)]
      };
    }));
    setQtyDraft(current => ({ ...current, [key]: rawQty }));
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
      if (items.some(item => item.units.length === 0)) throw new Error("Setiap item produk wajib memiliki minimal satu unit fisik dengan IMEI/SN.");
      if (!sourceName.trim()) throw new Error("Nama sumber barang wajib diisi untuk penerimaan unit fisik.");
      if (!items.length) throw new Error("Tambahkan minimal satu item produk.");
      const allIdentifiers = items.flatMap(item => item.units.map(unit => normalizeStockIdentifier(unit.identifier, unit.identifier_type)));
      if (items.some(item => item.units.some(unit => !unit.identifier.trim() || unit.unit_cost === "" || !Number.isFinite(parseThousandsInput(unit.unit_cost)) || parseThousandsInput(unit.unit_cost) < 0))) {
        throw new Error("Setiap unit wajib memiliki IMEI/SN dan harga modal yang valid.");
      }
      if (items.some(item => item.units.some(unit => unit.identifier_type === "IMEI" && !/^\\d{5,15}$/.test(normalizeStockIdentifier(unit.identifier, "IMEI"))))) {
        throw new Error("IMEI wajib berupa 5 sampai 15 digit angka. Lima digit terakhir dapat digunakan.");
      }
      if (items.some(item => item.units.some(unit => unit.identifier_type === "SN" && (unit.identifier.trim().length < 5 || unit.identifier.trim().length > 100)))) {
        throw new Error("Serial Number harus berisi 5 sampai 100 karakter.");
      }
      if (new Set(allIdentifiers).size !== allIdentifiers.length) throw new Error("Ada IMEI/SN duplikat pada input ini.");
      if (items.some(item => item.create_product ? (!item.product_name.trim() || !item.brand.trim()) : !item.product_id)) {
        throw new Error("Setiap item harus memiliki Product terdaftar atau identitas Product baru yang lengkap.");
      }
      if (items.some(item => !item.create_product && !item.create_variant && !item.variant_id)) {
        throw new Error("Pilih SKU terdaftar atau buat Variant baru.");
      }
      if (items.some(item => (item.create_product || item.create_variant) && !item.ram.trim() && !item.rom.trim() && !item.color.trim())) {
        throw new Error("Isi minimal satu spesifikasi Variant: RAM, ROM, atau warna.");
      }

      const payload = {
        receipt_number: "SI-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
        source_type: sourceType,
        source_name: sourceName.trim().toLocaleUpperCase("id-ID"),
        items: items.map(item => ({
          product_id: item.create_product ? null : item.product_id,
          create_product: item.create_product,
          product: item.create_product ? {
            name: item.product_name.trim().toLocaleUpperCase("id-ID"),
            brand: item.brand.trim().toLocaleUpperCase("id-ID"),
            category: "Lainnya",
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
          units: item.units.map(unit => ({
            identifier_type: unit.identifier_type,
            identifier: normalizeStockIdentifier(unit.identifier, unit.identifier_type),
            unit_cost: parseThousandsInput(unit.unit_cost)
          }))
        }))
      };

      const { error: saveError } = await supabase.rpc("save_stock_input", { p_payload: payload });
      if (saveError) throw saveError;
      setMessage("Penerimaan berhasil disimpan. Data unit tercatat pada Stock Balance.");
      setItems([blankItem()]);
      void refreshCatalog().catch(catalogError => {
        console.error("Pembaruan katalog Stock Input berjalan di latar belakang dan akan dicoba kembali saat data diminta.", catalogError);
      });
    } catch (cause) {
      console.error("Stock Input gagal disimpan:", cause);
      const failure = cause && typeof cause === "object"
        ? cause as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown }
        : null;
      const parts = [
        failure?.message,
        failure?.details,
        failure?.hint,
        failure?.code ? "Kode: " + String(failure.code) : null
      ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
      const reason = parts.length
        ? [...new Set(parts)].join(" — ")
        : typeof cause === "string"
          ? cause
          : "Penyebab teknis tidak dikirim oleh server.";
      setError("Penyimpanan gagal: " + reason + ". Tidak ada transaksi parsial yang dibuat.");
    } finally {
      setBusy(false);
    }
  }

  if (initialLoading) return (
    <div className="stock-input-loader" role="status" aria-label="Memuat Stock Input">
      <span className="stock-input-loader-track"><span /></span>
    </div>
  );

  if (!userId) return (
    <main className="content stock-input-page"><div className="panel">
      <p className="page-description">Login diperlukan untuk membuat penerimaan stok.</p>
      <Link className="status-pill" href="/login">Buka Login</Link>
    </div></main>
  );


  return (
    <main className="content stock-input-page">
      <p className="page-description">Daftarkan atau pilih Product dan Variant, lalu input setiap unit fisik beserta IMEI/SN dan harga modal dalam satu penerimaan. Setiap item wajib memiliki minimal satu unit fisik.</p>

      <form onSubmit={handleSubmit}>
        {items.some(item => item.units.length > 0) && <section className="panel">
          <h2 className="panel-title">Informasi unit fisik</h2>
          <div className="form-grid">
            <label className="field">Sumber barang
              <select value={sourceType} onChange={e => setSourceType(e.target.value as typeof sourceType)}>
                <option value="SUPPLIER">Supplier</option><option value="CUSTOMER_BUYBACK">Pembelian dari pelanggan</option><option value="OTHER">Lainnya</option>
              </select>
            </label>
            <label className="field">Nama sumber / supplier
              <input required list="stock-input-source-history" autoComplete="off" value={sourceName} onChange={e => setSourceName(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="PILIH RIWAYAT ATAU MASUKKAN NAMA BARU" />
              <datalist id="stock-input-source-history">{sourceNameHistory.map(name => <option key={name} value={name} />)}</datalist>
            </label>
            <label className="field">Tanggal penerimaan
              <input type="date" value={systemDate} readOnly required aria-readonly="true" />
            </label>
          </div>
        </section>}

        <div className="items-toolbar"><button className="secondary-button add-item-button" type="button" onClick={() => setItems(current => [...current, blankItem()])}>+ Tambah product</button></div>
        {items.map((item, itemIndex) => {
          const itemVariants = variants.filter(variant => variant.product_id === item.product_id);
          return (
            <section className="panel" key={item.key}>
              <div className="panel-heading">
                <h2 className="panel-title">Item produk</h2>
                <button className="remove-button compact-remove-button" type="button" disabled={items.length === 1} onClick={() => setItems(current => current.filter(row => row.key !== item.key))}>Hapus item</button>
              </div>
              <div className="form-grid">
              <label className="field">Kondisi
                <select value={item.condition} onChange={e => updateItem(item.key, { condition: e.target.value as ReceiptItem["condition"], product_id: "", variant_id: "", create_product: false, create_variant: false })}>
                  <option value="NEW">New</option><option value="SECOND">Second</option>
                </select>
              </label>
              <label className="field">Product
                <select required value={item.create_product ? "__NEW_PRODUCT__" : item.product_id} onChange={e => {
                  const value = e.target.value;
                  const selectedProduct = products.find(product => product.id === value);
                  updateItem(item.key, value === "__NEW_PRODUCT__"
                    ? { create_product: true, product_id: "", variant_id: "", create_variant: true, product_name: "", brand: "", network: "4G", ram: "", rom: "", color: "", warranty: "Distributor", units: [blankUnit()] }
                    : { create_product: false, condition: selectedProduct?.condition ?? item.condition, product_id: value, variant_id: "", create_variant: false, product_name: "", brand: "", ram: "", rom: "", color: "", units: [blankUnit()] });
                }}>
                  <option value="">Pilih product terdaftar</option>
                  {products.map(product => <option key={product.id} value={product.id}>{product.name} — {product.brand} · {product.condition === "SECOND" ? "Second" : "New"}</option>)}
                  <option value="__NEW_PRODUCT__">+ Buat product baru</option>
                </select>
              </label>
              </div>
              {item.create_product && <div className="form-grid">
                <label className="field">Nama product<input required value={item.product_name} onChange={e => updateItem(item.key, { product_name: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="NAMA PRODUCT" /></label>
                <label className="field">Brand<input required value={item.brand} onChange={e => updateItem(item.key, { brand: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="BRAND" /></label>
              </div>}
              {!item.create_product && item.product_id && <label className="field">SKU / Variant
                <select required value={item.create_variant ? "__NEW_VARIANT__" : item.variant_id} onChange={e => {
                  const value = e.target.value;
                  updateItem(item.key, value === "__NEW_VARIANT__"
                    ? { create_variant: true, variant_id: "", network: "4G", ram: "", rom: "", color: "", warranty: "Distributor", units: [blankUnit()] }
                    : { create_variant: false, variant_id: value });
                }}>
                  <option value="">Pilih SKU / variant</option>
                  {itemVariants.map(variant => <option key={variant.id} value={variant.id}>{variant.sku} · {[variant.network,variant.ram,variant.rom,variant.color,variant.warranty_type].filter(Boolean).join(" / ")}</option>)}
                  <option value="__NEW_VARIANT__">+ Tambah variant untuk product ini</option>
                </select>
              </label>}
              {(item.create_product || item.create_variant) && <div className="form-grid">
                <label className="field">Network<select value={item.network} onChange={e => updateItem(item.key, { network: e.target.value })}><option>2G</option><option>3G</option><option>4G</option><option>5G</option><option>Wi-Fi</option><option>LTE</option><option>Other</option></select></label>
                <label className="field">RAM<input list={`ram-${item.key}`} value={item.ram} onChange={e => updateItem(item.key, { ram: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="PILIH ATAU KETIK RAM" /><datalist id={`ram-${item.key}`}>{ramOptions.map(value => <option key={value} value={value} />)}</datalist></label>
                <label className="field">ROM / Penyimpanan<input list={`rom-${item.key}`} value={item.rom} onChange={e => updateItem(item.key, { rom: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="PILIH ATAU KETIK ROM" /><datalist id={`rom-${item.key}`}>{romOptions.map(value => <option key={value} value={value} />)}</datalist></label>
                <label className="field">Warna<input value={item.color} onChange={e => updateItem(item.key, { color: e.target.value.toLocaleUpperCase("id-ID") })} placeholder="WARNA" /></label>
                <label className="field">Garansi<select value={item.warranty} onChange={e => updateItem(item.key, { warranty: e.target.value })}><option>Distributor</option><option>Resmi</option><option>Personal</option><option>Tanpa Garansi</option></select></label>
              </div>}

              {item.units.length > 0 && <>
              <div className="panel-heading" style={{ marginTop: 22 }}>
                <h3 className="panel-title">Identitas unit dan harga modal</h3>
                <div className="unit-quantity-control">
                  <label className="field">Qty unit<input type="number" min="1" max="100" step="1" value={qtyDraft[item.key] ?? String(item.units.length)} onFocus={e => e.currentTarget.select()} onWheel={e => e.currentTarget.blur()} onChange={e => { const value = e.target.value; setQtyDraft(current => ({ ...current, [item.key]: value })); if (value) updateItemQty(item.key, value); }} onBlur={() => setQtyDraft(current => ({ ...current, [item.key]: String(item.units.length) }))} /></label>
                </div>
              </div>
              <div className="unit-list">
                {item.units.map((unit, unitIndex) => (
                  <div className="unit-row" key={unitIndex}>
                    <label className="field">Jenis identitas<select value={unit.identifier_type} onChange={e => updateUnit(item.key, unitIndex, "identifier_type", e.target.value)}><option value="IMEI">IMEI</option><option value="SN">Serial Number</option></select></label>
                    <div className="field unit-identity-field"><span>IMEI / Serial Number (minimal 5 karakter)</span><div className="unit-identity-control"><input required value={unit.identifier} onChange={e => updateUnit(item.key, unitIndex, "identifier", e.target.value)} placeholder="SCAN BARCODE ATAU INPUT MINIMAL 5 KARAKTER" /><button className="secondary-button" type="button" aria-label="Buka kamera untuk scan IMEI atau Serial Number" title="Scan barcode" onClick={() => setScannerTarget({ itemKey: item.key, unitIndex, identifierType: unit.identifier_type })}><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" style={{ fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" }}><path d="M4 7h3l1.5-2h7L17 7h3v12H4z"/><circle cx="12" cy="13" r="3.5"/><path d="M8 3h8"/></svg></button></div></div>
                    <label className="field">Harga modal (Rp)<input required type="text" inputMode="numeric" value={unit.unit_cost} onFocus={e => e.currentTarget.select()} onChange={e => updateUnit(item.key, unitIndex, "unit_cost", formatThousandsInput(e.target.value))} placeholder="0" /></label>
                    <button className="remove-button compact-remove-button unit-remove-button" type="button" disabled={item.units.length === 1} onClick={() => removeUnit(item.key, unitIndex)}>Hapus unit</button>
                  </div>
                ))}
              </div>
              </>}
            </section>
          );
        })}

        {scannerTarget && (
          <div className="scanner-overlay" role="dialog" aria-modal="true" aria-label="Pemindai barcode">
            <div className="scanner-dialog">
              <div className="scanner-heading"><div><h2 className="panel-title">Scan IMEI / Serial Number</h2><p className="panel-copy">Arahkan kamera ke barcode atau layar informasi *#06#. Scanner membaca IMEI 1 atau SN secara otomatis melalui barcode dan teks.</p></div><button className="remove-button" type="button" onClick={() => setScannerTarget(null)}>Tutup</button></div>
              <div className="scanner-viewfinder"><video ref={videoRef} className="scanner-video" autoPlay muted playsInline /><div className="scanner-target-frame" aria-hidden="true"><span /></div></div>
              <div className="scanner-live-status" role="status">{scannerStatus}</div>
              <p className="panel-copy">Pastikan browser mendapat izin kamera dan halaman dibuka melalui HTTPS.</p>
            </div>
          </div>
        )}
        {error && <p className="error-message" role="alert">{error}</p>}
        {message && <p className="success-message" role="status">{message}</p>}
        <div className="submit-row">
          <button className="primary-button" disabled={busy||!systemDate} type="submit">{busy ? "Memproses..." : "Simpan Data"}</button>
        </div>
      </form>
    </main>
  );
}
