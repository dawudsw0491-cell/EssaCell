"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import {createClient} from "@/lib/supabase/client";
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
export default function CashFlowPage(){
 const db=useMemo(()=>createClient(),[]);
 const [rows,setRows]=useState<any[]>([]);
 const [error,setError]=useState("");
 const load=useCallback(async()=>{const {data,error}=await db.from("cash_flow_transactions").select("*").order("transaction_date",{ascending:false}).limit(200);if(error)setError(error.message);else setRows(data??[]);},[db]);
 useEffect(()=>{void load();},[load]);
 return <main className="content accounting-page" style={{color:"#24364b"}}>
  <section className="panel" style={{background:"#fff",color:"#24364b",borderColor:"#d8e2ed"}}>
   <div className="panel-heading"><div><h2 className="panel-title" style={{color:"#173b60"}}>Riwayat Arus Dana</h2><p className="panel-copy" style={{color:"#526b86"}}>Seluruh penerimaan dan pengeluaran kas/bank toko dicatat otomatis dari transaksi sumber. Kas dan bank menggunakan satu saldo gabungan.</p></div></div>
   {error&&<p className="error-message" role="alert">{error}</p>}
   <div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Tanggal</th><th>Nomor</th><th>Jenis</th><th>Arus</th><th>Nominal</th><th>Keterangan</th></tr></thead><tbody>{rows.map(x=><tr key={x.id}><td>{x.transaction_date}</td><td>{x.transaction_number}</td><td>{x.transaction_type==="OUTFLOW"?"Pengeluaran":x.transaction_type==="INFLOW"?"Penerimaan":"Transfer"}</td><td>{x.transaction_type==="OUTFLOW"?"Keluar":x.transaction_type==="INFLOW"?"Masuk":"Perpindahan internal"}</td><td>{money(Number(x.amount))}</td><td>{x.description}</td></tr>)}{rows.length===0&&<tr><td colSpan={6}>Belum ada riwayat arus dana.</td></tr>}</tbody></table></div>
  </section>
 </main>;
}
