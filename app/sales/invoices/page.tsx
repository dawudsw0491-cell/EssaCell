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
    const {data:paymentRows,error:paymentError}=await db.from("sales_payment_lines").select("transaction_id,method,amount").in("transaction_id",transactionIds);
    if(paymentError){setError(paymentError.message);setRows([]);}
    else{
     const paymentByTransaction=new Map<string,{paid:number;paylater:number}>();
     for(const payment of paymentRows??[]){
      const current=paymentByTransaction.get(payment.transaction_id)??{paid:0,paylater:0};
      const amount=Number(payment.amount??0);
      if(payment.method==="PAYLATER")current.paylater+=amount;else current.paid+=amount;
      paymentByTransaction.set(payment.transaction_id,current);
     }
     setRows(invoiceRows.map((row:any)=>{
      const payment=paymentByTransaction.get(row.transaction_id);
      return {...row,...(payment??{paid:0,paylater:0}),hasPayment:Boolean(payment)};
     }));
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
  <div className="eyebrow">SALES / DOKUMEN PENJUALAN</div>
  <div className="balance-title-row"><div><h1 className="page-title">Invoice</h1><p className="page-description">Daftar invoice dari transaksi penjualan.</p></div><Link className="secondary-button" href="/sales">Kembali ke Sales</Link></div>
  <section className="invoice-create-strip">
   <div><strong>Buat invoice</strong><span>Pilih transaksi yang belum memiliki invoice.</span></div>
   <select aria-label="Pilih transaksi" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Pilih transaksi...</option>{transactions.map(x=><option key={x.id} value={x.id}>{x.transaction_number} · {x.customer_name||"Umum"} · {money(Number(x.total_amount))}</option>)}</select>
   <button className="primary-button" disabled={!selected||saving} onClick={()=>void create()}>{saving?"Membuat...":"Buat Invoice"}</button>
  </section>
  {error&&<p className="error-message">{error}</p>}{success&&<p className="success-message">{success}</p>}
  <section className="invoice-list-section">
   <div className="invoice-list-heading"><strong>Daftar invoice</strong><span>{rows.length} dokumen</span></div>
   {loading?<p className="panel-copy">Memuat invoice...</p>:!rows.length?<p className="panel-copy">Belum ada invoice.</p>:
    <div className="balance-table-wrap"><table className="invoice-items invoice-list-table"><thead><tr><th>NO. INVOICE</th><th>TRANSAKSI</th><th>PELANGGAN</th><th>TANGGAL</th><th>STATUS</th><th className="invoice-number-cell">TOTAL</th><th></th></tr></thead><tbody>{rows.map(x=><tr key={x.id}><td><strong>{x.invoice_number}</strong></td><td>{x.sales_transactions?.transaction_number||"—"}</td><td>{x.sales_transactions?.customer_name||"Umum"}</td><td>{new Date(x.created_at).toLocaleDateString("id-ID")}</td><td>{!x.hasPayment?<span className="sales-mismatch">PEMBAYARAN TIDAK TERBACA</span>:Number(x.paylater)>0?<span className="sales-mismatch">{Number(x.paid)>0?"SEBAGIAN DIBAYAR":"BELUM LUNAS"} · {money(Number(x.paylater))}</span>:<span className="sales-available">LUNAS</span>}</td><td className="invoice-number-cell">{money(Number(x.sales_transactions?.total_amount||0))}</td><td><Link className="module-link" href={"/sales/invoices/"+x.id}>Buka invoice</Link></td></tr>)}</tbody></table></div>}
  </section>
 </main>;
}
