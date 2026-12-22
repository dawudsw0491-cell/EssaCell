"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Supplier = { id:string; name:string; phone:string|null; email:string|null; address:string|null; city:string|null; province:string|null; credit_limit:number|string; payment_term_days:number; is_active:boolean };
type Product = { id:string; name:string; brand:string; category:string; condition:string };
type Variant = { id:string; product_id:string; sku:string; ram:string|null; rom:string|null; color:string|null; network:string|null };
type POLine = { key:string; product_id:string; variant_id:string; quantity_ordered:string; unit_price:string };
type PurchaseOrder = { id:string; po_number:string; supplier_id:string; ordered_at:string; due_date:string|null; status:string; created_at:string };
const money=(v:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(v);
const blankLine=():POLine=>({key:crypto.randomUUID(),product_id:"",variant_id:"",quantity_ordered:"1",unit_price:""});
export default function PurchasingPage(){
 const supabase=useMemo(()=>createClient(),[]);
 const [tab,setTab]=useState<"orders"|"suppliers">("orders");
 const [suppliers,setSuppliers]=useState<Supplier[]>([]);
 const [products,setProducts]=useState<Product[]>([]);
 const [variants,setVariants]=useState<Variant[]>([]);
 const [orders,setOrders]=useState<PurchaseOrder[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const [supplierForm,setSupplierForm]=useState({name:"",phone:"",email:"",address:"",city:"",province:"",credit_limit:"50000000",payment_term_days:"14"});
 const [poForm,setPoForm]=useState({supplier_id:"",ordered_at:new Date().toISOString().slice(0,10),due_date:"",notes:""});
 const [lines,setLines]=useState<POLine[]>([blankLine()]);
 const [search,setSearch]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const [s,p,v,o]=await Promise.all([
   supabase.from("suppliers").select("id,name,phone,email,address,city,province,credit_limit,payment_term_days,is_active").order("name"),
   supabase.from("products").select("id,name,brand,category,condition").order("name"),
   supabase.from("product_variants").select("id,product_id,sku,ram,rom,color,network").order("sku"),
   supabase.from("purchase_orders").select("id,po_number,supplier_id,ordered_at,due_date,status,created_at").order("created_at",{ascending:false})
  ]);
  for(const r of [s,p,v,o]) if(r.error){setError(r.error.message);setLoading(false);return;}
  setSuppliers((s.data??[]) as Supplier[]);setProducts((p.data??[]) as Product[]);setVariants((v.data??[]) as Variant[]);setOrders((o.data??[]) as PurchaseOrder[]);setLoading(false);
 },[supabase]);
 useEffect(()=>{void load();},[load]);
 const updateLine=(key:string,patch:Partial<POLine>)=>setLines(curr=>curr.map(line=>line.key===key?{...line,...patch}:line));
 const total=lines.reduce((sum,line)=>sum+(Math.max(0,Number(line.quantity_ordered)||0)*Math.max(0,Number(line.unit_price)||0)),0);
 async function saveSupplier(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError("");setMessage("");
  try{
   const {data:{user}}=await supabase.auth.getUser();if(!user)throw new Error("Sesi login tidak ditemukan.");
   const {error:e1}=await supabase.from("suppliers").insert({name:supplierForm.name.trim(),phone:supplierForm.phone.trim()||null,email:supplierForm.email.trim()||null,address:supplierForm.address.trim()||null,city:supplierForm.city.trim()||null,province:supplierForm.province.trim()||null,credit_limit:Number(supplierForm.credit_limit),payment_term_days:Number(supplierForm.payment_term_days),created_by:user.id});
   if(e1)throw e1;
   setSupplierForm({name:"",phone:"",email:"",address:"",city:"",province:"",credit_limit:"50000000",payment_term_days:"14"});
   setMessage("Supplier berhasil didaftarkan.");await load();
  }catch(e){setError(e instanceof Error?e.message:"Gagal menyimpan supplier.");}finally{setBusy(false);}
 }
 async function savePO(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError("");setMessage("");
  try{
   if(lines.some(line=>!line.product_id||!line.variant_id||Number(line.quantity_ordered)<=0||line.unit_price===""||!Number.isFinite(Number(line.unit_price))||Number(line.unit_price)<0))throw new Error("Lengkapi Product, SKU, qty, dan harga satuan pada setiap baris.");
   const {data,error:e1}=await supabase.rpc("save_purchase_order",{p_payload:{supplier_id:poForm.supplier_id,ordered_at:poForm.ordered_at,due_date:poForm.due_date||null,notes:poForm.notes,items:lines.map(line=>({product_id:line.product_id,variant_id:line.variant_id,quantity_ordered:Number(line.quantity_ordered),unit_price:Number(line.unit_price)}))}});
   if(e1)throw e1;
   setMessage("PO "+data.po_number+" berhasil dibuat. Total "+money(Number(data.total))+".");setLines([blankLine()]);setPoForm(v=>({...v,notes:""}));await load();
  }catch(e){setError(e instanceof Error?e.message:"Gagal membuat Purchase Order.");}finally{setBusy(false);}
 }
 const filteredOrders=orders.filter(order=>{const q=search.toLowerCase();const supplier=suppliers.find(s=>s.id===order.supplier_id)?.name??"";return !q||order.po_number.toLowerCase().includes(q)||supplier.toLowerCase().includes(q);});
 const supplierName=(id:string)=>suppliers.find(s=>s.id===id)?.name??"Supplier tidak ditemukan";
 return <main className="content">
  <div className="eyebrow">Inventory / Purchasing</div>
  <div className="balance-title-row"><div><h1 className="page-title">Purchasing</h1><p className="page-description">Pencatatan pembelian berdasarkan Product dan SKU yang sudah terdaftar. Harga dicatat per unit; total PO dihitung otomatis.</p></div><button type="button" className="secondary-button" onClick={()=>void load()} disabled={loading}>Refresh</button></div>
  <section className="balance-stats">
   <article className="stat-card balance-stat-card"><div className="stat-label">Supplier aktif</div><div className="stat-value">{suppliers.filter(s=>s.is_active).length}</div></article>
   <article className="stat-card balance-stat-card"><div className="stat-label">Purchase Order</div><div className="stat-value">{orders.length}</div></article>
   <article className="stat-card balance-stat-card"><div className="stat-label">PO terbuka</div><div className="stat-value">{orders.filter(o=>o.status==="OPEN"||o.status==="PARTIAL").length}</div></article>
  </section>
  <section className="panel">
   <div className="purchasing-tabs"><button type="button" className={tab==="orders"?"active":""} onClick={()=>setTab("orders")}>Purchase Order</button><button type="button" className={tab==="suppliers"?"active":""} onClick={()=>setTab("suppliers")}>Supplier</button></div>
   {error&&<p className="error-message" role="alert">{error}</p>}{message&&<p className="success-message" role="status">{message}</p>}
   {tab==="orders"?<>
    <div className="panel-heading"><div><h2 className="panel-title">Buat Purchase Order</h2><p className="panel-copy">Satu PO dapat memuat beberapa SKU dari satu supplier. Tidak ada MOQ atau Lead Time terpisah.</p></div></div>
    <form onSubmit={savePO}>
     <div className="form-grid">
      <label className="field">Supplier<select required value={poForm.supplier_id} onChange={e=>setPoForm(v=>({...v,supplier_id:e.target.value}))}><option value="">Pilih supplier</option>{suppliers.filter(s=>s.is_active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className="field">Tanggal PO<input type="date" required value={poForm.ordered_at} onChange={e=>setPoForm(v=>({...v,ordered_at:e.target.value}))}/></label>
      <label className="field">Jatuh tempo<input type="date" min={poForm.ordered_at} value={poForm.due_date} onChange={e=>setPoForm(v=>({...v,due_date:e.target.value}))}/></label>
      <label className="field">Catatan<input value={poForm.notes} onChange={e=>setPoForm(v=>({...v,notes:e.target.value}))} placeholder="Opsional"/></label>
     </div>
     <div className="panel-heading purchasing-lines-heading"><div><h3 className="panel-title">Item pembelian</h3><p className="panel-copy">Pilih Product lalu SKU/Variant yang sesuai.</p></div><button type="button" className="secondary-button" onClick={()=>setLines(v=>[...v,blankLine()])}>Tambah SKU</button></div>
     <div className="purchasing-line-list">{lines.map((line,index)=>{
      const productVariants=variants.filter(v=>v.product_id===line.product_id);
      const product=products.find(p=>p.id===line.product_id);
      return <div className="purchasing-line" key={line.key}>
       <div className="purchasing-line-title"><strong>Baris {index+1}</strong>{lines.length>1&&<button type="button" className="remove-button" onClick={()=>setLines(v=>v.filter(x=>x.key!==line.key))}>Hapus</button>}</div>
       <div className="form-grid">
        <label className="field">Product<select required value={line.product_id} onChange={e=>updateLine(line.key,{product_id:e.target.value,variant_id:""})}><option value="">Pilih Product terdaftar</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.brand}</option>)}</select></label>
        <label className="field">SKU / Variant<select required disabled={!line.product_id} value={line.variant_id} onChange={e=>updateLine(line.key,{variant_id:e.target.value})}><option value="">Pilih SKU</option>{productVariants.map(v=><option key={v.id} value={v.id}>{v.sku} · {[v.network,v.ram,v.rom,v.color].filter(Boolean).join(" / ")}</option>)}</select></label>
        <label className="field">Qty pembelian<input type="number" min="1" step="1" required value={line.quantity_ordered} onChange={e=>updateLine(line.key,{quantity_ordered:e.target.value})}/></label>
        <label className="field">Harga per unit (Rp)<input type="number" min="0" step="1" required value={line.unit_price} onChange={e=>updateLine(line.key,{unit_price:e.target.value})}/></label>
       </div>
       <div className="purchasing-line-total"><span>{product?.name??"Product belum dipilih"}</span><strong>{money((Number(line.quantity_ordered)||0)*(Number(line.unit_price)||0))}</strong></div>
      </div>;
     })}</div>
     <div className="purchasing-total"><span>Total nilai PO</span><strong>{money(total)}</strong></div>
     <div className="submit-row"><span className="panel-copy">PO disimpan dengan status OPEN. Stok belum bertambah saat PO dibuat.</span><button className="primary-button" type="submit" disabled={busy||loading||suppliers.filter(s=>s.is_active).length===0||products.length===0}>{busy?"Menyimpan...":"Simpan Purchase Order"}</button></div>
    </form>
    <div className="panel-heading purchasing-history-heading"><div><h2 className="panel-title">Riwayat Purchase Order</h2><p className="panel-copy">Daftar PO dan supplier terkait.</p></div><input className="purchasing-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nomor PO / supplier"/></div>
    {loading?<p className="panel-copy">Memuat data...</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Nomor PO</th><th>Supplier</th><th>Tanggal</th><th>Jatuh tempo</th><th>Status</th></tr></thead><tbody>{filteredOrders.map(o=><tr key={o.id}><td><strong>{o.po_number}</strong></td><td>{supplierName(o.supplier_id)}</td><td>{o.ordered_at}</td><td>{o.due_date??"—"}</td><td><span className="balance-status">{o.status}</span></td></tr>)}{filteredOrders.length===0&&<tr><td colSpan={5}>Belum ada Purchase Order.</td></tr>}</tbody></table></div>}
   </>:<>
    <div className="panel-heading"><div><h2 className="panel-title">Daftarkan Supplier</h2><p className="panel-copy">Data supplier digunakan bersama oleh seluruh Purchase Order.</p></div></div>
    <form onSubmit={saveSupplier}>
     <div className="form-grid">
      <label className="field">Nama supplier<input required minLength={2} maxLength={160} value={supplierForm.name} onChange={e=>setSupplierForm(v=>({...v,name:e.target.value}))} placeholder="Nama supplier"/></label>
      <label className="field">Nomor telepon<input value={supplierForm.phone} onChange={e=>setSupplierForm(v=>({...v,phone:e.target.value}))} placeholder="Nomor telepon"/></label>
      <label className="field">Email<input type="email" value={supplierForm.email} onChange={e=>setSupplierForm(v=>({...v,email:e.target.value}))} placeholder="Email (opsional)"/></label>
      <label className="field">Alamat<input value={supplierForm.address} onChange={e=>setSupplierForm(v=>({...v,address:e.target.value}))} placeholder="Alamat supplier"/></label>
      <label className="field">Kota<input value={supplierForm.city} onChange={e=>setSupplierForm(v=>({...v,city:e.target.value}))} placeholder="Kota"/></label>
      <label className="field">Provinsi<input value={supplierForm.province} onChange={e=>setSupplierForm(v=>({...v,province:e.target.value}))} placeholder="Provinsi"/></label>
      <label className="field">Batas kredit (Rp)<input type="number" min="0" required value={supplierForm.credit_limit} onChange={e=>setSupplierForm(v=>({...v,credit_limit:e.target.value}))}/></label>
      <label className="field">Tempo pembayaran (hari)<input type="number" min="0" max="365" required value={supplierForm.payment_term_days} onChange={e=>setSupplierForm(v=>({...v,payment_term_days:e.target.value}))}/></label>
     </div>
     <div className="submit-row"><span className="panel-copy">Default: batas kredit Rp50.000.000 dan tempo 14 hari. Mata uang menggunakan IDR.</span><button className="primary-button" type="submit" disabled={busy}>{busy?"Menyimpan...":"Simpan Supplier"}</button></div>
    </form>
    <div className="panel-heading purchasing-history-heading"><div><h2 className="panel-title">Daftar Supplier</h2><p className="panel-copy">Satu supplier terdaftar satu kali dan dipilih pada saat membuat PO.</p></div></div>
    <div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Supplier</th><th>Kontak</th><th>Lokasi</th><th>Batas kredit</th><th>Tempo</th><th>Status</th></tr></thead><tbody>{suppliers.map(s=><tr key={s.id}><td><strong>{s.name}</strong></td><td>{s.phone??"—"}<span className="balance-subtext">{s.email??""}</span></td><td>{[s.city,s.province].filter(Boolean).join(", ")||s.address||"—"}</td><td>{money(Number(s.credit_limit))}</td><td>{s.payment_term_days} hari</td><td>{s.is_active?"Aktif":"Nonaktif"}</td></tr>)}{suppliers.length===0&&<tr><td colSpan={6}>Belum ada supplier.</td></tr>}</tbody></table></div>
   </>}
  </section>
  <p className="panel-copy balance-footnote">Tahap ini mencakup master supplier dan pembuatan PO. Penerimaan barang (GR), alokasi pembayaran, dan saldo hutang supplier harus diintegrasikan pada tahap berikutnya sebelum Purchasing dinyatakan selesai.</p>
 </main>;
}
