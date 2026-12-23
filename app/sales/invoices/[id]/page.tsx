"use client";
import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {useParams} from "next/navigation";
import {createClient} from "@/lib/supabase/client";

const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);

export default function InvoiceDetail(){
 const {id}=useParams<{id:string}>();
 const db=useMemo(()=>createClient(),[]);
 const [invoice,setInvoice]=useState<any>(null);
 const [items,setItems]=useState<any[]>([]);
 const [payments,setPayments]=useState<any[]>([]);
 const [error,setError]=useState("");
 const [loading,setLoading]=useState(true);

 useEffect(()=>{
  let active=true;
  (async()=>{
   const {data,error}=await db.from("sales_invoices")
    .select("id,invoice_number,created_at,sales_transactions(id,transaction_number,customer_name,total_amount,note)")
    .eq("id",id).maybeSingle();
   if(!active)return;
   if(error){setError(error.message);setLoading(false);return;}
   if(!data){setError("Invoice tidak ditemukan. Periksa kembali nomor invoice atau transaksi sumber.");setLoading(false);return;}
   const tx=(data as any).sales_transactions;
   if(!tx){setError("Data transaksi untuk invoice ini tidak ditemukan.");setLoading(false);return;}
   const [a,b]=await Promise.all([
    db.from("sales_transaction_items").select("product_name,brand,sku,variant_label,identifier_type,identifier,sale_price").eq("transaction_id",tx.id),
    db.from("sales_payment_lines").select("method,amount").eq("transaction_id",tx.id)
   ]);
   if(!active)return;
   if(a.error||b.error){setError(a.error?.message||b.error?.message||"Gagal memuat rincian invoice.");setLoading(false);return;}
   setInvoice(data);setItems(a.data??[]);setPayments(b.data??[]);setLoading(false);
  })();
  return ()=>{active=false;};
 },[db,id]);

 if(loading)return <main className="content"><p className="panel-copy">Memuat invoice...</p></main>;
 if(error)return <main className="content"><div className="eyebrow">SALES / INVOICE</div><section className="invoice-error"><strong>Invoice tidak dapat dibuka</strong><p>{error}</p><Link className="secondary-button" href="/sales/invoices">Kembali ke daftar invoice</Link></section></main>;
 const tx=invoice.sales_transactions;
 const paymentTotal=payments.reduce((sum,p)=>sum+Number(p.amount??0),0);
 const invoiceDate=new Date(invoice.created_at).toLocaleDateString("id-ID",{day:"2-digit",month:"long",year:"numeric"});
 const whatsappMessage=[
  "INVOICE ESA CELL",
  "No: "+invoice.invoice_number,
  "Tanggal: "+invoiceDate,
  "Transaksi: "+tx.transaction_number,
  "Pelanggan: "+(tx.customer_name||"Pelanggan umum"),
  "",
  "Rincian:",
  ...items.map((item,index)=>(index+1)+". "+item.product_name+" · "+(item.variant_label||"")+" · "+item.identifier_type+": "+item.identifier+" · "+money(Number(item.sale_price))),
  "",
  "Status: "+(paymentTotal>=Number(tx.total_amount??0)?"LUNAS":"BELUM LUNAS"),
  "Total: "+money(Number(tx.total_amount)),
  "Terima kasih telah bertransaksi dengan ESA CELL."
 ].join("\n");
 const whatsappUrl="https://wa.me/?text="+encodeURIComponent(whatsappMessage);
 const paymentStatus=payments.length===0?"PEMBAYARAN TIDAK TERVERIFIKASI":paymentTotal<Number(tx.total_amount??0)?"PEMBAYARAN TIDAK LENGKAP":"LUNAS";
 return <main className="content invoice-page">
  <div className="balance-title-row invoice-actions">
   <div><div className="eyebrow">SALES / DOKUMEN PENJUALAN</div><h1 className="page-title">Invoice</h1><p className="page-description">Dokumen transaksi penjualan ESA CELL.</p></div>
   <div className="invoice-toolbar"><button className="secondary-button" type="button" onClick={()=>window.print()}>Cetak</button><button className="primary-button" type="button" onClick={()=>window.print()}>Simpan PDF</button><a className="secondary-button invoice-whatsapp-button" href={whatsappUrl} target="_blank" rel="noopener noreferrer">Kirim WhatsApp</a><Link className="secondary-button" href="/sales/invoices">Kembali</Link></div>
  </div>
  <article className="invoice-sheet">
   <header className="invoice-sheet-header">
    <div><strong className="invoice-company">ESA CELL</strong><span className="invoice-company-caption">SALES DOCUMENT</span></div>
    <div className="invoice-heading"><span>INVOICE</span><strong>{invoice.invoice_number}</strong></div>
   </header>
   <section className="invoice-information">
    <div><span>TANGGAL</span><strong>{invoiceDate}</strong></div>
    <div><span>NO. TRANSAKSI</span><strong>{tx.transaction_number}</strong></div>
    <div><span>PELANGGAN</span><strong>{tx.customer_name||"Pelanggan umum"}</strong></div>
    <div><span>STATUS PEMBAYARAN</span><strong>{paymentStatus}</strong></div>
   </section>
   <div className="invoice-items-wrap">
    <table className="invoice-items">
     <thead><tr><th>NO</th><th>PRODUK / VARIAN</th><th>IMEI / SN</th><th className="invoice-number-cell">HARGA</th></tr></thead>
     <tbody>{items.map((x,i)=><tr key={i}><td>{String(i+1).padStart(2,"0")}</td><td><strong>{x.product_name}</strong><span>{x.brand||""}{x.brand&&x.variant_label?" · ":""}{x.variant_label||""} · {x.sku}</span></td><td>{x.identifier_type}: {x.identifier}</td><td className="invoice-number-cell">{money(Number(x.sale_price))}</td></tr>)}</tbody>
    </table>
   </div>
   <section className="invoice-summary">
    <div className="invoice-payment"><span>METODE PEMBAYARAN</span>{payments.map((p,i)=><div key={i}><span>{p.method==="CASH"?"Tunai":p.method==="TRANSFER"?"Transfer":"Paylater"}</span><strong>{money(Number(p.amount))}</strong></div>)}</div>
    <div className="invoice-grand-total"><span>TOTAL TAGIHAN</span><strong>{money(Number(tx.total_amount))}</strong></div>
   </section>
   {tx.note&&<div className="invoice-note"><span>CATATAN</span><p>{tx.note}</p></div>}
   <footer className="invoice-sheet-footer"><span>ESA CELL</span><span>Dokumen dibuat dari transaksi penjualan yang tervalidasi.</span></footer>
  </article>
 </main>;
}
