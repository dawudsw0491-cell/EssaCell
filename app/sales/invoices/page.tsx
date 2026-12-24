"use client";
import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {createClient} from "@/lib/supabase/client";

const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);

export default function SalesInvoices(){
 const db=useMemo(()=>createClient(),[]);
 const [rows,setRows]=useState<any[]>([]);
 const [transactions,setTransactions]=useState<any[]>([]);
 const [selected,setSelected]=useState("");
 const [error,setError]=useState("");
 const [success,setSuccess]=useState("");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);

 async function load(){
  setLoading(true);setError("");
  const [a,b]=await Promise.all([
   db.from("sales_invoices").select("id,invoice_number,transaction_id,created_at,sales_transactions(transaction_number,customer_name,total_amount)").order("created_at",{ascending:false}),
   db.from("sales_transactions").select("id,transaction_number,customer_name,total_amount,sales_invoices(id)").order("created_at",{ascending:false}).limit(500)
  ]);
  if(a.error)setError(a.error.message);else{
   const invoiceRows=a.data??[];
   const transactionIds=invoiceRows.map((x:any)=>x.transaction_id);
   if(transactionIds.length){
    const [paymentResult,tradeinResult]=await Promise.all([db.from("sales_payment_lines").select("transaction_id,method,amount").in("transaction_id",transactionIds),db.from("sales_tradeins").select("transaction_id,trade_in_value").in("transaction_id",transactionIds)]);
    const paymentRows=paymentResult.data;const paymentError=paymentResult.error;const tradeinRows=tradeinResult.data;const tradeinError=tradeinResult.error;
    if(paymentError||tradeinError){setError(paymentError?.message||tradeinError?.message||"Gagal memuat settlement transaksi.");setRows([]);}
    else{
     const paymentByTransaction=new Map<string,number>();
     for(const payment of paymentRows??[]){paymentByTransaction.set(payment.transaction_id,(paymentByTransaction.get(payment.transaction_id)??0)+Number(payment.amount??0));}
     const tradeinByTransaction=new Map<string,number>();
     for(const tradein of tradeinRows??[]){tradeinByTransaction.set(tradein.transaction_id,(tradeinByTransaction.get(tradein.transaction_id)??0)+Number(tradein.trade_in_value??0));}
     setRows(invoiceRows.map((row:any)=>{const paymentTotal=paymentByTransaction.get(row.transaction_id)??0;const tradeInTotal=tradeinByTransaction.get(row.transaction_id)??0;return {...row,paymentTotal,tradeInTotal,settledTotal:paymentTotal+tradeInTotal,hasSettlement:paymentByTransaction.has(row.transaction_id)||tradeinByTransaction.has(row.transaction_id)};}));
    }
   }else setRows([]);
  }
  if(b.error)setError(b.error.message);else setTransactions((b.data??[]).filter((x:any)=>!x.sales_invoices?.length));
  setLoading(false);
 }
 useEffect(()=>{void load();},[]);

 async function create(){
  setSaving(true);setError("");setSuccess("");
  const {data,error}=await db.rpc("create_sales_invoice",{p_transaction_id:selected});
  if(error)setError(error.message);
  else{setSuccess("Invoice "+(data as any).invoice_number+" berhasil dibuat.");setSelected("");await load();}
  setSaving(false);
 }

 return <main className="content invoice-page">
  <div className="balance-title-row"><div><h1 className="page-title">Invoice</h1><p className="page-description">Daftar invoice dari transaksi penjualan.</p></div><Link className="secondary-button" href="/sales">Kembali ke Sales</Link></div>
  <section className="invoice-create-strip">
   <div><strong>Buat invoice</strong><span>Pilih transaksi yang belum memiliki invoice.</span></div>
   <select aria-label="Pilih transaksi" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Pilih transaksi...</option>{transactions.map(x=><option key={x.id} value={x.id}>{x.transaction_number} · {x.customer_name||"Umum"} · {money(Number(x.total_amount))}</option>)}</select>
   <button className="primary-button" disabled={!selected||saving} onClick={()=>void create()}>{saving?"Membuat...":"Buat Invoice"}</button>
  </section>
  {error&&<p className="error-message">{error}</p>}{success&&<p className="success-message">{success}</p>}
  <section className="invoice-list-section">
   <div className="invoice-list-heading"><strong>Daftar invoice</strong></div>
   {loading?<p className="panel-copy">Memuat invoice...</p>:!rows.length?<p className="panel-copy">Belum ada invoice.</p>:
    <div className="balance-table-wrap"><table className="invoice-items invoice-list-table"><thead><tr><th>NO. INVOICE</th><th>TRANSAKSI</th><th>PELANGGAN</th><th>TANGGAL</th><th>STATUS</th><th className="invoice-number-cell">TOTAL</th><th></th></tr></thead><tbody>{rows.map(x=><tr key={x.id}><td><strong>{x.invoice_number}</strong></td><td>{x.sales_transactions?.transaction_number||"—"}</td><td>{x.sales_transactions?.customer_name||"Umum"}</td><td>{new Date(x.created_at).toLocaleDateString("id-ID")}</td><td>{!x.hasSettlement?<span className="sales-mismatch">PEMBAYARAN TIDAK TERVERIFIKASI</span>:Number(x.settledTotal)<Number(x.sales_transactions?.total_amount??0)?<span className="sales-mismatch">PEMBAYARAN TIDAK LENGKAP</span>:<span className="sales-available">LUNAS</span>}</td><td className="invoice-number-cell">{money(Number(x.sales_transactions?.total_amount||0))}</td><td><Link className="module-link" href={"/sales/invoices/"+x.id}>Buka invoice</Link></td></tr>)}</tbody></table></div>}
  </section>
 </main>;
}
