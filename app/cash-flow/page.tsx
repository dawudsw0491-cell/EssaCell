"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import {createClient} from "@/lib/supabase/client";
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
type Receipt={id:string;receipt_number:string;source_name:string;stock_receipt_items:{unit_cost:number|string}[]};
export default function CashFlowPage(){
 const db=useMemo(()=>createClient(),[]);
 const [rows,setRows]=useState<any[]>([]),[receipts,setReceipts]=useState<Receipt[]>([]);
 const [type,setType]=useState<"INFLOW"|"OUTFLOW"|"TRANSFER">("OUTFLOW"),[date,setDate]=useState(today()),[amount,setAmount]=useState(""),[from,setFrom]=useState("1000"),[to,setTo]=useState("1010"),[description,setDescription]=useState(""),[evidence,setEvidence]=useState(""),[receiptId,setReceiptId]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const load=useCallback(async()=>{const [r,s]=await Promise.all([db.from("cash_flow_transactions").select("*").order("transaction_date",{ascending:false}).limit(200),db.from("stock_receipts").select("id,receipt_number,source_name,investor_realization_id,stock_receipt_items(unit_cost)").order("received_at",{ascending:false}).limit(200)]);if(r.error||s.error){setError(r.error?.message||s.error?.message||"Gagal memuat arus kas.");return;}setRows(r.data??[]);setReceipts((s.data??[]).filter((x:any)=>!x.investor_realization_id&&!(r.data??[]).some((row:any)=>row.receipt_id===x.id)));},[db]);
 useEffect(()=>{void load();},[load]);
 async function save(){setBusy(true);setError("");setMessage("");const value=Number(amount);if(!Number.isFinite(value)||value<=0){setError("Nominal harus lebih besar dari nol.");setBusy(false);return;}const {error}=await db.rpc("post_cash_flow_transaction",{p_date:date,p_type:type,p_amount:value,p_from_account:type==="INFLOW"?null:from,p_to_account:type==="OUTFLOW"?null:to,p_description:description,p_evidence_url:evidence||null,p_receipt_id:receiptId||null});if(error)setError(error.message);else{setMessage("Transaksi arus kas berhasil dicatat.");setAmount("");setDescription("");setEvidence("");setReceiptId("");await load();}setBusy(false);}
 return <main className="content accounting-page" style={{color:"#24364b"}}>
  <section className="panel" style={{background:"#fff",color:"#24364b",borderColor:"#d8e2ed"}}>
   <div className="panel-heading"><div><h2 className="panel-title" style={{color:"#173b60"}}>Cash Flow</h2><p className="panel-copy" style={{color:"#526b86"}}>Pergerakan kas/bank dicatat satu kali dari transaksi sumber. Pembayaran Trade-in muncul otomatis dari Penjualan; pembayaran stok ditautkan ke penerimaan.</p></div></div>
   {error&&<p className="error-message" role="alert">{error}</p>}{message&&<p className="success-message" role="status">{message}</p>}
   <div className="form-grid">
    <label className="field">Jenis transaksi<select value={type} onChange={e=>{setType(e.target.value as typeof type);setReceiptId("");}}><option value="OUTFLOW">Pembayaran penerimaan stok</option><option value="TRANSFER">Transfer Kas / Bank</option></select></label>
    <label className="field">Tanggal<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <label className="field">Nominal (Rp)<input type="number" min="1" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    {type!=="INFLOW"&&<label className="field">{type==="TRANSFER"?"Dari akun":"Akun pembayaran"}<select value={from} onChange={e=>setFrom(e.target.value)}><option value="1000">Kas</option><option value="1010">Bank</option></select></label>}
    {type!=="OUTFLOW"&&<label className="field">{type==="TRANSFER"?"Ke akun":"Akun penerimaan"}<select value={to} onChange={e=>setTo(e.target.value)}><option value="1000">Kas</option><option value="1010">Bank</option></select></label>}
    <label className="field">Keterangan<input value={description} onChange={e=>setDescription(e.target.value)} /></label>
    {type!=="TRANSFER"&&<label className="field">URL bukti transaksi<input value={evidence} onChange={e=>setEvidence(e.target.value)} placeholder="https://..."/></label>}
    {type==="OUTFLOW"&&<label className="field">Penerimaan Stock Input<select value={receiptId} onChange={e=>{const id=e.target.value;setReceiptId(id);const selected=receipts.find(x=>x.id===id);if(selected)setAmount(String(selected.stock_receipt_items.reduce((sum,line)=>sum+Number(line.unit_cost||0),0)));}}><option value="">Pilih penerimaan stok</option>{receipts.map(x=><option key={x.id} value={x.id}>{x.receipt_number} · {x.source_name}</option>)}</select></label>}
   </div>
   <button className="primary-button" style={{marginTop:16}} disabled={busy||!amount||!description.trim()||(type!=="TRANSFER"&&evidence.trim().length<5)||(type==="OUTFLOW"&&!receiptId)} onClick={()=>void save()}>{busy?"Menyimpan...":"Simpan Transaksi"}</button>
  </section>
  <section className="panel" style={{background:"#fff",color:"#24364b",borderColor:"#d8e2ed"}}>
   <div className="panel-heading"><h2 className="panel-title" style={{color:"#173b60"}}>Riwayat Cash Flow</h2></div>
   <div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Tanggal</th><th>Nomor</th><th>Jenis</th><th>Arus</th><th>Nominal</th><th>Keterangan</th><th>Bukti</th></tr></thead><tbody>{rows.map(x=><tr key={x.id}><td>{x.transaction_date}</td><td>{x.transaction_number}</td><td>{x.transaction_type}</td><td>{x.from_account?x.from_account+" → ":""}{x.to_account||""}</td><td>{money(Number(x.amount))}</td><td>{x.description}</td><td>{x.evidence_url?<a href={x.evidence_url} target="_blank" rel="noreferrer">Buka bukti</a>:"—"}</td></tr>)}{rows.length===0&&<tr><td colSpan={7}>Belum ada transaksi Cash Flow.</td></tr>}</tbody></table></div>
  </section>
 </main>;
}
