"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import {createClient} from "@/lib/supabase/client";
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
export default function CashFlowPage(){
 const db=useMemo(()=>createClient(),[]);
 const [rows,setRows]=useState<any[]>([]);
 const [date,setDate]=useState(today()),[amount,setAmount]=useState(""),[from,setFrom]=useState("1000"),[to,setTo]=useState("1010"),[description,setDescription]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const load=useCallback(async()=>{const {data,error}=await db.from("cash_flow_transactions").select("*").order("transaction_date",{ascending:false}).limit(200);if(error)setError(error.message);else setRows(data??[]);},[db]);
 useEffect(()=>{void load();},[load]);
 async function save(){setBusy(true);setError("");setMessage("");const value=Number(amount);if(!Number.isFinite(value)||value<=0){setError("Nominal harus lebih besar dari nol.");setBusy(false);return;}if(from===to){setError("Akun asal dan tujuan harus berbeda.");setBusy(false);return;}const {error}=await db.rpc("post_cash_flow_transaction",{p_date:date,p_type:"TRANSFER",p_amount:value,p_from_account:from,p_to_account:to,p_description:description,p_evidence_url:null,p_receipt_id:null});if(error)setError(error.message);else{setMessage("Transfer berhasil dicatat.");setAmount("");setDescription("");await load();}setBusy(false);}
 return <main className="content accounting-page" style={{color:"#24364b"}}>
  <section className="panel" style={{background:"#fff",color:"#24364b",borderColor:"#d8e2ed"}}>
   <div className="panel-heading"><div><h2 className="panel-title" style={{color:"#173b60"}}>Cash Flow</h2><p className="panel-copy" style={{color:"#526b86"}}>Arus masuk/keluar dari transaksi sumber tercatat otomatis. Halaman ini hanya mencatat transfer antar Kas dan Bank.</p></div></div>
   {error&&<p className="error-message" role="alert">{error}</p>}{message&&<p className="success-message" role="status">{message}</p>}
   <div className="form-grid">
    <label className="field">Tanggal<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <label className="field">Dari akun<select value={from} onChange={e=>setFrom(e.target.value)}><option value="1000">Kas</option><option value="1010">Bank</option></select></label>
    <label className="field">Ke akun<select value={to} onChange={e=>setTo(e.target.value)}><option value="1000">Kas</option><option value="1010">Bank</option></select></label>
    <label className="field">Nominal (Rp)<input type="number" min="1" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    <label className="field">Keterangan<input value={description} onChange={e=>setDescription(e.target.value)}/></label>
   </div>
   <button className="primary-button" style={{marginTop:16}} disabled={busy||!amount||!description.trim()||from===to} onClick={()=>void save()}>{busy?"Menyimpan...":"Simpan Transfer"}</button>
  </section>
  <section className="panel" style={{background:"#fff",color:"#24364b",borderColor:"#d8e2ed"}}>
   <div className="panel-heading"><h2 className="panel-title" style={{color:"#173b60"}}>Riwayat Cash Flow</h2></div>
   <div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Tanggal</th><th>Nomor</th><th>Jenis</th><th>Arus</th><th>Nominal</th><th>Keterangan</th></tr></thead><tbody>{rows.map(x=><tr key={x.id}><td>{x.transaction_date}</td><td>{x.transaction_number}</td><td>{x.transaction_type==="OUTFLOW"?"Pengeluaran":x.transaction_type==="INFLOW"?"Penerimaan":"Transfer"}</td><td>{x.from_account?(x.from_account==="1000"?"Kas":"Bank")+" → ":""}{x.to_account?(x.to_account==="1000"?"Kas":"Bank"):x.transaction_type==="OUTFLOW"?"Keluar":""}</td><td>{money(Number(x.amount))}</td><td>{x.description}</td></tr>)}{rows.length===0&&<tr><td colSpan={6}>Belum ada transaksi Cash Flow.</td></tr>}</tbody></table></div>
  </section>
 </main>;
}
