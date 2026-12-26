"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatThousandsInput, parseThousandsInput } from "@/lib/number-format";

type SupplierUnit = {
  id:string; identifier:string; identifier_type:"IMEI"|"SN"; unit_sku:string;
  acquisition_cost:number|string; purchase_cost:number|string|null; purchase_paid:number; purchase_outstanding:number; source_receipt_id:string;
  products:{name:string;brand:string}|null;
  product_variants:{sku:string}|null;
  stock_receipts:{receipt_number:string;source_type:string;source_name:string;funding_source:string|null;funding_account_code:string|null}|null;
};
type SupplierReturn = {id:string;return_number:string;supplier_name:string;return_date:string;created_at:string;total_value:number|string;refund_status:"PENDING"|"REFUNDED";refund_account_code:string|null;refund_receivable_amount:number|string;notes:string|null};
type CustomerUnit = {id:string;identifier:string;identifier_type:"IMEI"|"SN";unit_sku:string;acquisition_cost:number|string;product_name:string;brand:string;sku:string;transaction_number:string;sale_price:number|string;customer_name:string|null};
type CustomerReturn = {id:string;return_number:string;customer_name:string;return_date:string;created_at:string;refund_amount:number|string;margin_subsidy:number|string;refund_status:"PENDING"|"REFUNDED";reason:string};
type RefundTarget = {kind:"SUPPLIER";row:SupplierReturn}|{kind:"CUSTOMER";row:CustomerReturn};
const money=(value:number|string)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(Number(value)||0);
const date=(value:string)=>new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"medium",hourCycle:"h23",timeZone:"Asia/Jakarta"}).format(new Date(value));

export default function ReturPage(){
 const db=useMemo(()=>createClient(),[]);
 const [type,setType]=useState<"SUPPLIER"|"CUSTOMER">("SUPPLIER");
 const [supplierUnits,setSupplierUnits]=useState<SupplierUnit[]>([]);
 const [supplierReturns,setSupplierReturns]=useState<SupplierReturn[]>([]);
 const [customerUnits,setCustomerUnits]=useState<CustomerUnit[]>([]);
 const [customerReturns,setCustomerReturns]=useState<CustomerReturn[]>([]);
 const [selectedSupplier,setSelectedSupplier]=useState<string[]>([]);
 const [selectedCustomer,setSelectedCustomer]=useState("");
 const [search,setSearch]=useState("");
 const [notes,setNotes]=useState("");
 const [customerName,setCustomerName]=useState("");
 const [customerAmount,setCustomerAmount]=useState("");
 const [customerSubsidyEnabled,setCustomerSubsidyEnabled]=useState(false);
 const [customerSubsidyAmount,setCustomerSubsidyAmount]=useState("");
 const [customerReason,setCustomerReason]=useState("");
 const [refundReceived,setRefundReceived]=useState(false);
 const [refundAccount,setRefundAccount]=useState<"1000">("1000");
 const [refundTarget,setRefundTarget]=useState<RefundTarget|null>(null);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");

 useEffect(()=>{
  if(!error&&!message)return;
  const timer=window.setTimeout(()=>{setError("");setMessage("");},4000);
  return ()=>window.clearTimeout(timer);
 },[error,message]);

 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const [supplierUnitResult,supplierReturnResult,soldResult,customerReturnResult]=await Promise.all([
   db.from("inventory_units").select("id,identifier,identifier_type,unit_sku,acquisition_cost,source_receipt_id,products(name,brand),product_variants(sku),stock_receipts!inner(receipt_number,source_type,source_name,funding_source,funding_account_code)").eq("status","AVAILABLE").eq("is_present",true).eq("stock_receipts.source_type","SUPPLIER").order("received_at",{ascending:false}),
   db.from("supplier_returns").select("id,return_number,supplier_name,return_date,created_at,total_value,refund_status,refund_account_code,refund_receivable_amount,notes").order("created_at",{ascending:false}),
   db.from("sales_transaction_items").select("id,inventory_unit_id,identifier,sale_price,inventory_units!inner(id,identifier,identifier_type,unit_sku,acquisition_cost,status,is_present,products(name,brand),product_variants(sku)),sales_transactions!inner(transaction_number,customer_name)").eq("inventory_units.status","SOLD").eq("inventory_units.is_present",false).order("created_at",{ascending:false}),
   db.from("customer_returns").select("id,return_number,customer_name,return_date,created_at,refund_amount,margin_subsidy,refund_status,reason").order("created_at",{ascending:false})
  ]);
  if(supplierUnitResult.error)setError(supplierUnitResult.error.message);else {const supplierRows=(supplierUnitResult.data??[]) as any[];const receiptIds=[...new Set(supplierRows.map(u=>u.source_receipt_id).filter(Boolean))];const [receiptItems,fundingRows]=await Promise.all([receiptIds.length?db.from("stock_receipt_items").select("receipt_id,identifier,identifier_type,unit_cost").in("receipt_id",receiptIds):Promise.resolve({data:[],error:null}),db.from("inventory_unit_purchase_funding").select("inventory_unit_id,purchase_cost,paid_amount,outstanding_amount").in("inventory_unit_id",supplierRows.map(u=>u.id))]);if(receiptItems.error)setError(receiptItems.error.message);if(fundingRows.error)setError(fundingRows.error.message);const purchaseCosts=new Map((receiptItems.data??[]).map((item:any)=>[item.receipt_id+"|"+item.identifier_type+"|"+item.identifier,Number(item.unit_cost)]));const fundingByUnit=new Map((fundingRows.data??[]).map((row:any)=>[row.inventory_unit_id,row]));setSupplierUnits(supplierRows.map(u=>{const funding=fundingByUnit.get(u.id) as any;return {...u,purchase_cost:funding?.purchase_cost??purchaseCosts.get(u.source_receipt_id+"|"+u.identifier_type+"|"+u.identifier)??null,purchase_paid:Number(funding?.paid_amount??0),purchase_outstanding:Number(funding?.outstanding_amount??0)}}));}

  if(supplierReturnResult.error)setError(supplierReturnResult.error.message);else setSupplierReturns((supplierReturnResult.data??[]) as SupplierReturn[]);
  if(soldResult.error)setError(soldResult.error.message);else setCustomerUnits((soldResult.data??[]).map((item:any)=>({id:item.inventory_units.id,identifier:item.inventory_units.identifier,identifier_type:item.inventory_units.identifier_type,unit_sku:item.inventory_units.unit_sku,acquisition_cost:item.inventory_units.acquisition_cost,product_name:item.inventory_units.products?.name??"—",brand:item.inventory_units.products?.brand??"—",sku:item.inventory_units.product_variants?.sku??item.inventory_units.unit_sku,transaction_number:item.sales_transactions.transaction_number,sale_price:item.sale_price,customer_name:item.sales_transactions.customer_name})));
  if(customerReturnResult.error)setError(customerReturnResult.error.message);else setCustomerReturns((customerReturnResult.data??[]) as CustomerReturn[]);
  setLoading(false);
 },[db]);
 useEffect(()=>{void load();},[load]);

 const supplierFiltered=useMemo(()=>{const q=search.trim().toLocaleLowerCase("id-ID");return supplierUnits.filter(u=>!q||[u.identifier,u.unit_sku,u.products?.name,u.products?.brand,u.product_variants?.sku,u.stock_receipts?.source_name,u.stock_receipts?.receipt_number].filter(Boolean).join(" ").toLocaleLowerCase("id-ID").includes(q));},[supplierUnits,search]);
 const customerFiltered=useMemo(()=>{const q=search.trim().toLocaleLowerCase("id-ID");return customerUnits.filter(u=>!q||[u.identifier,u.unit_sku,u.product_name,u.brand,u.sku,u.transaction_number,u.customer_name].filter(Boolean).join(" ").toLocaleLowerCase("id-ID").includes(q));},[customerUnits,search]);
 const chosen=supplierUnits.filter(u=>selectedSupplier.includes(u.id));
 const total=chosen.reduce((sum,u)=>sum+Number(u.purchase_cost??0),0);
 const selectedCustomerUnit=customerUnits.find(u=>u.id===selectedCustomer);

 function toggleSupplier(id:string,checked:boolean){setSelectedSupplier(current=>checked?[...current,id]:current.filter(value=>value!==id));}
 async function submitSupplier(){
  if(!selectedSupplier.length){setError("Pilih minimal satu unit supplier.");return;}
  setSaving(true);setError("");setMessage("");
  try{const {data,error:rpcError}=await db.rpc("create_supplier_return",{p_unit_ids:selectedSupplier,p_refund_received:refundReceived,p_refund_account_code:refundReceived?refundAccount:null,p_notes:notes.trim()||null});if(rpcError)throw rpcError;setMessage("Retur supplier "+data.return_number+" berhasil dicatat sebesar "+money(data.total_value)+".");setSelectedSupplier([]);setNotes("");setRefundReceived(false);await load();}
  catch(cause){setError(cause instanceof Error?cause.message:"Retur supplier gagal disimpan.");}finally{setSaving(false);}
 }
 async function submitCustomer(){
  if(!selectedCustomer){setError("Pilih unit terjual berdasarkan IMEI/SN.");return;}
  if(!customerName.trim()||!customerAmount||parseThousandsInput(customerAmount)<=0||!customerReason.trim()){setError("Nama pelanggan, nilai pengembalian, dan alasan retur wajib diisi.");return;}if(customerSubsidyEnabled){const subsidy=parseThousandsInput(customerSubsidyAmount||"0"),maximum=Math.max(0,parseThousandsInput(customerAmount)-Number(customerUnits.find(unit=>unit.id===selectedCustomer)?.acquisition_cost??0));if(subsidy<=0||subsidy>maximum){setError("Subsidi harus lebih dari nol dan tidak boleh melebihi selisih harga pembelian kembali dengan modal awal unit.");return;}}
  setSaving(true);setError("");setMessage("");
  try{const {data,error:rpcError}=await db.rpc("create_customer_return",{p_inventory_unit_id:selectedCustomer,p_customer_name:customerName.trim(),p_refund_amount:parseThousandsInput(customerAmount),p_reason:customerReason.trim(),p_refund_received:refundReceived,p_refund_account_code:refundReceived?refundAccount:null,p_margin_subsidy:customerSubsidyEnabled?parseThousandsInput(customerSubsidyAmount||"0"):0});if(rpcError)throw rpcError;setMessage("Retur pelanggan "+data.return_number+" berhasil dicatat.");setSelectedCustomer("");setCustomerName("");setCustomerAmount("");setCustomerSubsidyEnabled(false);setCustomerSubsidyAmount("");setCustomerReason("");setRefundReceived(false);await load();}
  catch(cause){const detail=cause&&typeof cause==="object"&&"message" in cause?String((cause as {message:unknown}).message):cause instanceof Error?cause.message:"";setError(detail||"Retur pelanggan gagal disimpan.");}finally{setSaving(false);}
 }
 async function receiveRefund(){
  if(!refundTarget)return;
  setSaving(true);setError("");setMessage("");
  try{
   const isSupplier=refundTarget.kind==="SUPPLIER";
   const {error:rpcError}=await db.rpc(isSupplier?"receive_supplier_return_refund":"receive_customer_return_refund",{p_return_id:refundTarget.row.id,p_account_code:refundTarget.kind==="SUPPLIER"?null:refundAccount});
   if(rpcError)throw rpcError;
   setMessage("Pembayaran kepada "+(refundTarget.kind==="CUSTOMER"?"pelanggan ":"supplier ")+refundTarget.row.return_number+" berhasil dicatat.");setRefundTarget(null);await load();
  }catch(cause){setError(cause instanceof Error?cause.message:"Penerimaan dana gagal dicatat.");}finally{setSaving(false);}
 }

 return <main className="content retur-page">
  <section className="panel" style={{marginTop:0}}>
   <div className="panel-heading"><div><h2 className="panel-title">Retur</h2><p className="panel-copy">Retur supplier mengikuti harga pembelian pada bukti penerimaan. Pembelian kembali unit pelanggan dicatat terpisah dari penjualan; subsidi margin mengurangi nilai modal unit sesuai nominal yang dipilih.</p></div></div>
   <div className="form-grid" style={{gridTemplateColumns:"repeat(2,minmax(0,1fr))",marginBottom:18}}>
    <button className={type==="SUPPLIER"?"primary-button":"secondary-button"} type="button" onClick={()=>{setType("SUPPLIER");setSearch("");setError("");}}>Retur Supplier</button>
    <button className={type==="CUSTOMER"?"primary-button":"secondary-button"} type="button" onClick={()=>{setType("CUSTOMER");setSearch("");setError("");}}>Retur Pelanggan</button>
   </div>
   <label className="field">Cari IMEI / SN / produk / SKU / {type==="SUPPLIER"?"supplier":"nomor penjualan"}
    <input value={search} onChange={event=>setSearch(event.target.value.toLocaleUpperCase("id-ID"))} placeholder="Ketik untuk mencari otomatis..." />
   </label>
   {type==="SUPPLIER"?<>
    {loading?<p className="panel-copy">Memuat unit supplier...</p>:supplierFiltered.length===0?<p className="panel-copy">Tidak ada unit supplier yang tersedia untuk diretur.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Pilih</th><th>Supplier / Bukti terima</th><th>Produk / SKU</th><th>IMEI / SN</th><th>Pembayaran pembelian</th><th>Harga beli supplier</th></tr></thead><tbody>{supplierFiltered.map(unit=><tr key={unit.id}><td><input aria-label={"Pilih unit "+unit.identifier} type="checkbox" checked={selectedSupplier.includes(unit.id)} onChange={event=>toggleSupplier(unit.id,event.target.checked)} /></td><td><strong>{unit.stock_receipts?.source_name??"—"}</strong><span className="balance-subtext">{unit.stock_receipts?.receipt_number??"—"}</span></td><td><strong>{unit.products?.name??"—"}</strong><span className="balance-subtext">{unit.product_variants?.sku??unit.unit_sku}</span></td><td>{unit.identifier_type}: {unit.identifier}</td><td><strong>{unit.purchase_outstanding<=0?"Lunas":"Belum lunas"}</strong><span className="balance-subtext">Dibayar {money(unit.purchase_paid)} · Sisa {money(unit.purchase_outstanding)}</span></td><td>{unit.purchase_cost===null?"Harga asal tidak ditemukan":money(Number(unit.purchase_cost))}</td></tr>)}</tbody></table></div>}
    <div className="form-grid" style={{marginTop:18}}><label className="field">Catatan retur (opsional)<input value={notes} onChange={event=>setNotes(event.target.value.toLocaleUpperCase("id-ID"))} placeholder="Alasan / kondisi barang" /></label><label className="field">Status pembayaran pembelian kembali<select value={refundReceived?"REFUNDED":"PENDING"} onChange={event=>setRefundReceived(event.target.value==="REFUNDED")}><option value="PENDING">Belum diterima — catat piutang pengembalian dana</option><option value="REFUNDED">Sudah diterima ke kas toko</option></select></label></div>
    <div className="sales-totals"><div><span>Unit dipilih</span><strong>{chosen.length}</strong></div><div><span>Total nilai retur (harga pembelian asal)</span><strong>{money(total)}</strong></div></div>
    <button className="primary-button" type="button" disabled={saving||loading||!selectedSupplier.length||chosen.some(unit=>unit.purchase_cost===null)} onClick={()=>void submitSupplier()}>{saving?"Memproses...":"Simpan Retur Supplier"}</button>
   </>:<>
    <p className="panel-copy">Pilih unit SOLD berdasarkan IMEI/SN. Nilai pembelian kembali diisi manual dan tidak dikunci ke harga penjualan asal.</p>
    {loading?<p className="panel-copy">Memuat unit terjual...</p>:customerFiltered.length===0?<p className="panel-copy">Tidak ada unit terjual yang sesuai dengan pencarian.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Pilih</th><th>Produk / SKU</th><th>IMEI / SN</th><th>Penjualan asal</th><th>Harga jual asal</th></tr></thead><tbody>{customerFiltered.map(unit=><tr key={unit.id}><td><input type="radio" name="customer-return-unit" checked={selectedCustomer===unit.id} onChange={()=>{setSelectedCustomer(unit.id);setCustomerAmount("");setCustomerSubsidyEnabled(false);setCustomerSubsidyAmount("");setCustomerName(unit.customer_name??"");}} /></td><td><strong>{unit.product_name}</strong><span className="balance-subtext">{unit.brand} · {unit.sku}</span></td><td>{unit.identifier_type}: {unit.identifier}</td><td>{unit.transaction_number}</td><td>{money(unit.sale_price)}</td></tr>)}</tbody></table></div>}
    <div className="form-grid" style={{marginTop:18}}><label className="field">Nama pelanggan<input value={customerName} onChange={event=>setCustomerName(event.target.value.toLocaleUpperCase("id-ID"))} placeholder="Nama pelanggan" /></label><label className="field">Nilai pembelian kembali (Rp)<input type="text" inputMode="numeric" value={customerAmount} onChange={event=>setCustomerAmount(formatThousandsInput(event.target.value))} placeholder="Masukkan nilai pengembalian" /></label><label className="field">Subsidi dari margin<select value={customerSubsidyEnabled?"YES":"NO"} onChange={event=>{setCustomerSubsidyEnabled(event.target.value==="YES");setCustomerSubsidyAmount("");}}><option value="NO">Tidak menggunakan subsidi</option><option value="YES">Gunakan subsidi margin</option></select></label>{customerSubsidyEnabled&&<label className="field">Nilai subsidi (Rp)<input type="text" inputMode="numeric" value={customerSubsidyAmount} onChange={event=>setCustomerSubsidyAmount(formatThousandsInput(event.target.value))} placeholder="Masukkan subsidi margin" /></label>}<label className="field">Alasan retur<input value={customerReason} onChange={event=>setCustomerReason(event.target.value.toLocaleUpperCase("id-ID"))} placeholder="Alasan / kondisi barang" /></label><label className="field">Status pengembalian dana<select value={refundReceived?"REFUNDED":"PENDING"} onChange={event=>setRefundReceived(event.target.value==="REFUNDED")}><option value="PENDING">Belum dibayar</option><option value="REFUNDED">Sudah dibayar</option></select></label>{refundReceived&&<label className="field">Dana keluar dari<select value={refundAccount} onChange={event=>setRefundAccount("1000")}><option value="1000">Kas/Bank Toko</option></select></label>}</div>
    <div className="sales-totals"><div><span>Unit dibeli kembali</span><strong>{selectedCustomerUnit?1:0}</strong></div><div><span>Modal awal unit</span><strong>{money(selectedCustomerUnit?.acquisition_cost??0)}</strong></div><div><span>Harga pembelian kembali</span><strong>{money(customerAmount)}</strong></div><div><span>Subsidi margin</span><strong>{money(customerSubsidyEnabled?customerSubsidyAmount:"0")}</strong></div><div><span>Modal unit setelah subsidi</span><strong>{money(Math.max(0,parseThousandsInput(customerAmount||"0")-parseThousandsInput(customerSubsidyEnabled?customerSubsidyAmount||"0":"0")))}</strong></div></div>
    <button className="primary-button" type="button" disabled={saving||loading||!selectedCustomer} onClick={()=>void submitCustomer()}>{saving?"Memproses...":"Simpan Retur Pelanggan"}</button>
   </>}
   {error&&<p className="error-message" role="alert">{error}</p>}{message&&<p className="success-message" role="status">{message}</p>}
  </section>
  <section className="panel">
   <div className="panel-heading"><h2 className="panel-title">Riwayat Retur {type==="SUPPLIER"?"Supplier":"Pelanggan"}</h2></div>
   {type==="SUPPLIER"?(supplierReturns.length===0?<p className="panel-copy">Belum ada retur supplier.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Nomor retur</th><th>Tanggal</th><th>Supplier</th><th>Nilai retur</th><th>Pengembalian dana</th><th>Tindakan</th></tr></thead><tbody>{supplierReturns.map(item=><tr key={item.id}><td><strong>{item.return_number}</strong></td><td>{date(item.created_at)}</td><td>{item.supplier_name}</td><td>{money(item.total_value)}</td><td>{item.refund_status==="REFUNDED"?"Sudah diterima":Number(item.refund_receivable_amount)>0?"Menunggu "+money(item.refund_receivable_amount):"Tidak ada dana tertunda"}</td><td>{item.refund_status==="PENDING"&&Number(item.refund_receivable_amount)>0?<button className="secondary-button" type="button" disabled={saving} onClick={()=>{setRefundTarget({kind:"SUPPLIER",row:item});setRefundAccount("1000");}}>Catat dana diterima</button>:"—"}</td></tr>)}</tbody></table></div>):(customerReturns.length===0?<p className="panel-copy">Belum ada retur pelanggan.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Nomor retur</th><th>Tanggal</th><th>Pelanggan</th><th>Harga pembelian kembali</th><th>Subsidi margin</th><th>Status dana</th><th>Tindakan</th></tr></thead><tbody>{customerReturns.map(item=><tr key={item.id}><td><strong>{item.return_number}</strong></td><td>{date(item.return_date)}</td><td>{item.customer_name}</td><td>{money(item.refund_amount)}</td><td>{money(item.margin_subsidy)}</td><td>{item.refund_status==="REFUNDED"?"Sudah dikembalikan":"Belum dikembalikan"}</td><td>{item.refund_status==="PENDING"?<button className="secondary-button" type="button" disabled={saving} onClick={()=>{setRefundTarget({kind:"CUSTOMER",row:item});setRefundAccount("1000");}}>Catat pembayaran ke pelanggan</button>:"—"}</td></tr>)}</tbody></table></div>)}
  </section>
  {refundTarget&&<div className="scanner-overlay" role="dialog" aria-modal="true" aria-label="Konfirmasi pengembalian dana" onMouseDown={event=>{if(event.target===event.currentTarget&&!saving)setRefundTarget(null);}}><section className="scanner-dialog" style={{width:"min(480px, calc(100vw - 32px))"}}><div className="scanner-heading"><div><h2 className="panel-title">{refundTarget.kind==="CUSTOMER"?"Konfirmasi pembayaran ke pelanggan":"Konfirmasi dana pengembalian supplier diterima"}</h2><p className="panel-copy">{refundTarget.row.return_number} · {money(refundTarget.kind==="SUPPLIER"?refundTarget.row.total_value:refundTarget.row.refund_amount)}</p></div><button className="remove-button" type="button" disabled={saving} onClick={()=>setRefundTarget(null)}>Tutup</button></div>{refundTarget.kind==="SUPPLIER"?<p className="panel-copy">Dana dikembalikan ke rekening sumber pembelian sesuai bukti penerimaan.</p>:<label className="field">Dana keluar dari<select value={refundAccount} onChange={()=>setRefundAccount("1000")}><option value="1000">Kas/Bank Toko</option></select></label>}<div className="balance-modal-actions"><button className="secondary-button" type="button" disabled={saving} onClick={()=>setRefundTarget(null)}>Batal</button><button className="primary-button" type="button" disabled={saving} onClick={()=>void receiveRefund()}>{saving?"Memproses...":{refundTarget.kind==="CUSTOMER"?"Konfirmasi pembayaran":"Konfirmasi dana diterima"}}</button></div></section></div>}
 </main>;
}
