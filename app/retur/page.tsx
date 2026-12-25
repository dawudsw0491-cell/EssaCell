"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type UnitRow = {
  id: string; identifier: string; identifier_type: "IMEI" | "SN"; unit_sku: string;
  acquisition_cost: number | string; source_receipt_id: string;
  products: { name: string; brand: string } | null;
  product_variants: { sku: string } | null;
  stock_receipts: { receipt_number: string; source_type: string; source_name: string } | null;
};
type CustomerUnitRow = { id:string; identifier:string; identifier_type:"IMEI"|"SN"; unit_sku:string; acquisition_cost:number|string; product_name:string; brand:string; sku:string; transaction_id:string; transaction_number:string; sale_price:number|string; sold_customer:string|null };
type CustomerReturnRow = { id:string; return_number:string; customer_name:string; return_date:string; refund_amount:number|string; refund_status:"PENDING"|"REFUNDED"; reason:string };
type ReturnRow = {
  id: string; return_number: string; supplier_name: string; return_date: string;
  total_value: number | string; refund_status: "PENDING" | "REFUNDED";
  refund_account_code: string | null; notes: string | null;
};

const money = (value: number | string) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(value) || 0);
const date = (value: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(value + "T00:00:00"));

export default function ReturPage() {
  const db = useMemo(() => createClient(), []);
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [returns, setReturns] = useState<ReturnRow[]>([]);\n  const [customerUnits,setCustomerUnits]=useState<CustomerUnitRow[]>([]);\n  const [customerReturns,setCustomerReturns]=useState<CustomerReturnRow[]>([]);\n  const [returnType,setReturnType]=useState<"SUPPLIER"|"CUSTOMER">("SUPPLIER");\n  const [customerUnitId,setCustomerUnitId]=useState("");\n  const [customerName,setCustomerName]=useState("");\n  const [customerAmount,setCustomerAmount]=useState("");\n  const [customerReason,setCustomerReason]=useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [refundReceived, setRefundReceived] = useState(false);
  const [refundAccount, setRefundAccount] = useState<"1000" | "1010">("1000");
  const [refundTarget, setRefundTarget] = useState<ReturnRow | null>(null);
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const [unitResult, returnResult, soldResult, customerReturnResult] = await Promise.all([
      db.from("inventory_units")
        .select("id,identifier,identifier_type,unit_sku,acquisition_cost,source_receipt_id,products(name,brand),product_variants(sku),stock_receipts!inner(receipt_number,source_type,source_name)")
        .eq("status", "AVAILABLE").eq("is_present", true)
        .eq("stock_receipts.source_type", "SUPPLIER")
        .order("received_at", { ascending: false }),
      db.from("supplier_returns")
        .select("id,return_number,supplier_name,return_date,total_value,refund_status,refund_account_code,notes")
        .order("created_at", { ascending: false })
    ]);
    if (unitResult.error) setError(unitResult.error.message);
    else setUnits((unitResult.data ?? []) as unknown as UnitRow[]);
    if (returnResult.error) setError(returnResult.error.message);
    else setReturns((returnResult.data ?? []) as ReturnRow[]);
    if(soldResult.error) setError(soldResult.error.message); else setCustomerUnits((soldResult.data??[]).map((row:any)=>({id:row.inventory_units.id,identifier:row.inventory_units.identifier,identifier_type:row.inventory_units.identifier_type,unit_sku:row.inventory_units.unit_sku,acquisition_cost:row.inventory_units.acquisition_cost,product_name:row.inventory_units.products?.name??"—",brand:row.inventory_units.products?.brand??"—",sku:row.inventory_units.product_variants?.sku??row.inventory_units.unit_sku,transaction_id:row.transaction_id,transaction_number:row.sales_transactions.transaction_number,sale_price:row.sale_price,sold_customer:row.sales_transactions.customer_name})));\n    if(customerReturnResult.error) setError(customerReturnResult.error.message); else setCustomerReturns((customerReturnResult.data??[]) as CustomerReturnRow[]);\n    setLoading(false);
  }, [db]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("id-ID");
    if (!q) return units;
    return units.filter(unit => [
      unit.identifier, unit.unit_sku, unit.products?.name, unit.products?.brand,
      unit.product_variants?.sku, unit.stock_receipts?.source_name, unit.stock_receipts?.receipt_number
    ].filter(Boolean).join(" ").toLocaleLowerCase("id-ID").includes(q));
  }, [units, search]);

  const chosen = units.filter(unit => selected.includes(unit.id));\n  const customerFiltered=customerUnits.filter(unit=>!search.trim()||[unit.identifier,unit.unit_sku,unit.product_name,unit.brand,unit.sku,unit.transaction_number,unit.sold_customer].filter(Boolean).join(" ").toLowerCase().includes(search.trim().toLowerCase()));\n  const selectedCustomerUnit=customerUnits.find(unit=>unit.id===customerUnitId);
  const total = chosen.reduce((sum, unit) => sum + Number(unit.acquisition_cost), 0);

  function toggle(id: string, checked: boolean) {
    setSelected(current => checked ? [...current, id] : current.filter(value => value !== id));
  }

  async function submitReturn() {
    if (!selected.length) { setError("Pilih minimal satu unit yang akan diretur."); return; }
    setSaving(true); setError(""); setMessage("");
    try {
      const { data, error: rpcError } = await db.rpc("create_supplier_return", {
        p_unit_ids: selected,
        p_refund_received: refundReceived,
        p_refund_account_code: refundReceived ? refundAccount : null,
        p_notes: notes.trim() || null
      });
      if (rpcError) throw rpcError;
      setMessage("Retur " + data.return_number + " berhasil dicatat sebesar " + money(data.total_value) + ".");
      setSelected([]); setNotes(""); setRefundReceived(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Retur supplier gagal disimpan.");
    } finally { setSaving(false); }
  }

  async function submitCustomerReturn(){\n    if(!customerUnitId){setError("Pilih unit terjual berdasarkan IMEI/SN.");return;}\n    if(!customerName.trim()||!customerAmount||Number(customerAmount)<=0||!customerReason.trim()){setError("Nama pelanggan, nilai pengembalian, dan alasan retur wajib diisi.");return;}\n    setSaving(true);setError("");setMessage("");\n    try{const {data,error:rpcError}=await db.rpc("create_customer_return",{p_inventory_unit_id:customerUnitId,p_customer_name:customerName.trim(),p_refund_amount:Number(customerAmount),p_reason:customerReason.trim(),p_refund_received:refundReceived,p_refund_account_code:refundReceived?refundAccount:null});if(rpcError)throw rpcError;setMessage("Retur pelanggan "+data.return_number+" berhasil dicatat.");setCustomerUnitId("");setCustomerName("");setCustomerAmount("");setCustomerReason("");setRefundReceived(false);await load();}catch(cause){setError(cause instanceof Error?cause.message:"Retur pelanggan gagal disimpan.");}finally{setSaving(false);}\n  }\n\n  async function receiveCustomerRefund(item:CustomerReturnRow){setSaving(true);setError("");try{const {error:rpcError}=await db.rpc("receive_customer_return_refund",{p_return_id:item.id,p_account_code:refundAccount});if(rpcError)throw rpcError;setMessage("Pengembalian dana "+item.return_number+" berhasil dicatat.");await load();}catch(cause){setError(cause instanceof Error?cause.message:"Penerimaan dana gagal dicatat.");}finally{setSaving(false);}}\n\n  async function receiveRefund(item: ReturnRow) {
    setSaving(true); setError(""); setMessage("");
    try {
      const { error: rpcError } = await db.rpc("receive_supplier_return_refund", { p_return_id: item.id, p_account_code: refundAccount });
      if (rpcError) throw rpcError;
      setMessage("Pengembalian dana " + item.return_number + " berhasil dicatat.");
      setRefundTarget(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Penerimaan dana gagal dicatat.");
    } finally { setSaving(false); }
  }

  return (
    <main className="content retur-page">
      <section className="panel" style={{ marginTop: 0 }}>
        <div className="panel-heading"><div><h2 className="panel-title">Retur</h2><p className="panel-copy">Retur supplier menggunakan HPP pembelian. Retur pelanggan menggunakan nilai pengembalian manual.</p></div></div>\n        <div className="form-grid" style={{gridTemplateColumns:"repeat(2,minmax(0,1fr))",marginBottom:18}}><button className={returnType==="SUPPLIER"?"primary-button":"secondary-button"} type="button" onClick={()=>{setReturnType("SUPPLIER");setSearch("");setError("");}}>Retur Supplier</button><button className={returnType==="CUSTOMER"?"primary-button":"secondary-button"} type="button" onClick={()=>{setReturnType("CUSTOMER");setSearch("");setError("");}}>Retur Pelanggan</button></div>
        <label className="field">Cari supplier / produk / SKU / IMEI / SN
          <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Ketik untuk mencari otomatis..." />
        </label>
        {returnType==="SUPPLIER" && (loading ? <p className="panel-copy">Memuat unit supplier...</p> : filtered.length === 0 ? <p className="panel-copy">Tidak ada unit supplier yang tersedia untuk diretur.</p> : (
          <div className="balance-table-wrap"><table className="balance-table">
            <thead><tr><th>Pilih</th><th>Supplier / Bukti terima</th><th>Produk / SKU</th><th>IMEI / SN</th><th>HPP</th></tr></thead>
            <tbody>{filtered.map(unit => <tr key={unit.id}>
              <td><input aria-label={"Pilih unit " + unit.identifier} type="checkbox" checked={selected.includes(unit.id)} onChange={event => toggle(unit.id, event.target.checked)} /></td>
              <td><strong>{unit.stock_receipts?.source_name ?? "—"}</strong><span className="balance-subtext">{unit.stock_receipts?.receipt_number ?? "—"}</span></td>
              <td><strong>{unit.products?.name ?? "—"}</strong><span className="balance-subtext">{unit.product_variants?.sku ?? unit.unit_sku}</span></td>
              <td>{unit.identifier_type}: {unit.identifier}</td><td>{money(unit.acquisition_cost)}</td>
            </tr>)}</tbody>
          </table></div>
        )}
        {returnType==="SUPPLIER" && <><div className="form-grid" style={{ marginTop: 18 }}>
          <label className="field">Catatan retur (opsional)<input value={notes} onChange={event => setNotes(event.target.value)} placeholder="Alasan / kondisi barang" /></label>
          <label className="field">Status pengembalian dana<select value={refundReceived ? "REFUNDED" : "PENDING"} onChange={event => setRefundReceived(event.target.value === "REFUNDED")}><option value="PENDING">Belum diterima — catat piutang supplier</option><option value="REFUNDED">Sudah diterima</option></select></label>
          {refundReceived && <label className="field">Dana diterima ke<select value={refundAccount} onChange={event => setRefundAccount(event.target.value as "1000" | "1010")}><option value="1000">Kas Toko</option><option value="1010">Bank Toko</option></select></label>}
        </div>
        <div className="sales-totals"><div><span>Unit dipilih</span><strong>{chosen.length}</strong></div><div><span>Total nilai retur (HPP)</span><strong>{money(total)}</strong></div></div>
        <button className="primary-button" type="button" disabled={saving || loading || !selected.length} onClick={() => void submitReturn()}>{saving ? "Memproses..." : "Simpan Retur Supplier"}</button></>}\n        {returnType==="CUSTOMER" && <><p className="panel-copy">Pilih unit SOLD berdasarkan IMEI/SN. Nilai pengembalian ditentukan manual oleh petugas.</p>{loading?<p className="panel-copy">Memuat riwayat unit terjual...</p>:customerFiltered.length===0?<p className="panel-copy">Tidak ada unit terjual yang cocok dengan pencarian.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Pilih</th><th>Produk / SKU</th><th>IMEI / SN</th><th>Penjualan asal</th><th>Harga jual asal</th></tr></thead><tbody>{customerFiltered.map(unit=><tr key={unit.id}><td><input type="radio" name="customer-return-unit" checked={customerUnitId===unit.id} onChange={()=>{setCustomerUnitId(unit.id);setCustomerAmount(String(unit.sale_price));setCustomerName(unit.sold_customer??"");}} /></td><td><strong>{unit.product_name}</strong><span className="balance-subtext">{unit.brand} · {unit.sku}</span></td><td>{unit.identifier_type}: {unit.identifier}</td><td>{unit.transaction_number}</td><td>{money(unit.sale_price)}</td></tr>)}</tbody></table></div>}<div className="form-grid" style={{marginTop:18}}><label className="field">Nama pelanggan<input value={customerName} onChange={e=>setCustomerName(e.target.value)} placeholder="Nama pelanggan" /></label><label className="field">Nilai pengembalian (Rp)<input type="number" min="1" step="1" value={customerAmount} onChange={e=>setCustomerAmount(e.target.value)} placeholder="Masukkan nilai manual" /></label><label className="field">Alasan retur<input value={customerReason} onChange={e=>setCustomerReason(e.target.value)} placeholder="Alasan / kondisi barang" /></label><label className="field">Status pengembalian dana<select value={refundReceived?"REFUNDED":"PENDING"} onChange={e=>setRefundReceived(e.target.value==="REFUNDED")}><option value="PENDING">Belum dikembalikan</option><option value="REFUNDED">Sudah dikembalikan</option></select></label>{refundReceived&&<label className="field">Dana keluar dari<select value={refundAccount} onChange={e=>setRefundAccount(e.target.value as "1000"|"1010")}><option value="1000">Kas Toko</option><option value="1010">Bank Toko</option></select></label>}</div><div className="sales-totals"><div><span>Unit diretur</span><strong>{selectedCustomerUnit?1:0}</strong></div><div><span>Nilai pengembalian manual</span><strong>{money(customerAmount)}</strong></div></div><button className="primary-button" type="button" disabled={saving||loading||!customerUnitId} onClick={()=>void submitCustomerReturn()}>{saving?"Memproses...":"Simpan Retur Pelanggan"}</button></> }
      </section>
      <section className="panel">
        <div className="panel-heading"><h2 className="panel-title">Riwayat Retur</h2></div>
        {returnType==="SUPPLIER" ? (returns.length === 0 ? <p className="panel-copy">Belum ada retur supplier.</p> : <div className="balance-table-wrap"><table className="balance-table">
          <thead><tr><th>Nomor retur</th><th>Tanggal</th><th>Supplier</th><th>Nilai retur</th><th>Pengembalian dana</th><th>Tindakan</th></tr></thead>
          <tbody>{returns.map(item => <tr key={item.id}>
            <td><strong>{item.return_number}</strong></td><td>{date(item.return_date)}</td><td>{item.supplier_name}</td><td>{money(item.total_value)}</td>
            <td>{item.refund_status === "REFUNDED" ? "Sudah diterima" : "Belum diterima"}</td>
            <td>{item.refund_status === "PENDING" ? <button className="secondary-button" type="button" disabled={saving} onClick={() => { setRefundTarget(item); setRefundAccount("1000"); }}>Catat dana diterima</button> : "—"}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      {refundTarget && <div className="scanner-overlay" role="dialog" aria-modal="true" aria-label="Konfirmasi penerimaan pengembalian supplier" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setRefundTarget(null); }}>
        <section className="scanner-dialog" style={{ width: "min(480px, calc(100vw - 32px))" }}>
          <div className="scanner-heading"><div><h2 className="panel-title">Konfirmasi dana diterima</h2><p className="panel-copy">{refundTarget.return_number} · {money(refundTarget.total_value)}</p></div><button className="remove-button" type="button" disabled={saving} onClick={() => setRefundTarget(null)}>Tutup</button></div>
          <label className="field">Dana masuk ke<select value={refundAccount} onChange={event => setRefundAccount(event.target.value as "1000" | "1010")}><option value="1000">Kas Toko</option><option value="1010">Bank Toko</option></select></label>
          <div className="balance-modal-actions"><button className="secondary-button" type="button" disabled={saving} onClick={() => setRefundTarget(null)}>Batal</button><button className="primary-button" type="button" disabled={saving} onClick={() => void receiveRefund(refundTarget)}>{saving ? "Memproses..." : "Konfirmasi dana diterima"}</button></div>
        </section>
      </div>}
      {error && <p className="error-message" role="alert">{error}</p>}
      {message && <p className="success-message" role="status">{message}</p>}
    </main>
  );
}
