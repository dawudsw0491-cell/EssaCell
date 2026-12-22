"use client";
import {useCallback,useEffect,useMemo,useState} from "react";import Link from "next/link";import {createClient} from "@/lib/supabase/client";
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
function groupBy(a:any[],k:string){return a.reduce((o,x)=>{(o[x[k]]??=[]).push(x);return o;},{} as Record<string,any[]>);}
const PAGE_SIZE=50;
export default function SalesHistory(){
 const db=useMemo(()=>createClient(),[]);
 const [rows,setRows]=useState<any[]>([]),[items,setItems]=useState<Record<string,any[]>>({}),[pays,setPays]=useState<Record<string,any[]>>({}),[summary,setSummary]=useState<any>({transaction_count:0,unit_count:0,revenue:0,cost:0,profit:0,cash:0,transfer:0,paylater:0}),[error,setError]=useState(""),[loading,setLoading]=useState(true),[loadingMore,setLoadingMore]=useState(false),[hasMore,setHasMore]=useState(true);
 const loadPage=useCallback(async(offset:number,replace:boolean)=>{
  const {data,error}=await db.from("sales_transactions").select("id,transaction_number,customer_name,total_amount,total_cost,gross_profit,created_at").order("created_at",{ascending:false}).range(offset,offset+PAGE_SIZE-1);
  if(error){setError(error.message);return;}
  const list=data??[];
  setHasMore(list.length===PAGE_SIZE);
  const ids=list.map(x=>x.id);
  if(ids.length){
   const [a,b]=await Promise.all([db.from("sales_transaction_items").select("transaction_id,product_name,sku,variant_label,identifier_type,identifier,unit_cost,sale_price,gross_profit").in("transaction_id",ids),db.from("sales_payment_lines").select("transaction_id,method,amount").in("transaction_id",ids)]);
   if(a.error||b.error){setError(a.error?.message||b.error?.message||"Gagal memuat rincian transaksi.");return;}
   const nextItems=groupBy(a.data??[],"transaction_id"),nextPays=groupBy(b.data??[],"transaction_id");
   setItems(v=>replace?nextItems:{...v,...nextItems});setPays(v=>replace?nextPays:{...v,...nextPays});
  }
  setRows(v=>replace?list:[...v,...list]);
 },[db]);
 const loadSummary=useCallback(async()=>{
  const start=new Date();start.setHours(0,0,0,0);const end=new Date(start);end.setDate(end.getDate()+1);
  const {data,error}=await db.rpc("get_sales_daily_summary",{p_start:start.toISOString(),p_end:end.toISOString()});
  if(error)setError(error.message);else setSummary(data??{});
 },[db]);
 const refresh=useCallback(async()=>{setLoading(true);setError("");setRows([]);setItems({});setPays({});setHasMore(true);await Promise.all([loadPage(0,true),loadSummary()]);setLoading(false);},[loadPage,loadSummary]);
 useEffect(()=>{void refresh();},[refresh]);
 async function more(){setLoadingMore(true);await loadPage(rows.length,false);setLoadingMore(false);}
 return <main className="content"><div className="eyebrow">Finance / Sales / History</div><div className="balance-title-row"><div><h1 className="page-title">History Penjualan</h1><p className="page-description">Rincian unit terjual, metode pembayaran, omzet, modal, dan laba per transaksi.</p></div><Link className="secondary-button" href="/sales">Kembali ke Sales</Link></div>
 <section className="sales-summary"><article className="stat-card"><div className="stat-label">Transaksi hari ini</div><div className="stat-value">{Number(summary.transaction_count??0)}</div></article><article className="stat-card"><div className="stat-label">Unit terjual hari ini</div><div className="stat-value">{Number(summary.unit_count??0)}</div></article><article className="stat-card"><div className="stat-label">Omzet hari ini</div><div className="stat-value">{money(Number(summary.revenue??0))}</div></article><article className="stat-card"><div className="stat-label">Modal / HPP hari ini</div><div className="stat-value">{money(Number(summary.cost??0))}</div></article><article className="stat-card"><div className="stat-label">Laba hari ini</div><div className="stat-value">{money(Number(summary.profit??0))}</div></article><article className="stat-card"><div className="stat-label">Omzet Cash</div><div className="stat-value">{money(Number(summary.cash??0))}</div></article><article className="stat-card"><div className="stat-label">Omzet Transfer</div><div className="stat-value">{money(Number(summary.transfer??0))}</div></article><article className="stat-card"><div className="stat-label">Omzet Paylater</div><div className="stat-value">{money(Number(summary.paylater??0))}</div></article></section>
 <section className="panel"><div className="panel-heading"><h2 className="panel-title">Seluruh transaksi</h2><span className="balance-result-count">{rows.length} transaksi dimuat</span></div>{error&&<p className="error-message">{error}</p>}{loading?<p className="panel-copy">Memuat history...</p>:!rows.length?<p className="panel-copy">Belum ada transaksi.</p>:<><div className="balance-table-wrap"><table className="balance-table sales-history-table"><thead><tr><th>Waktu / Nomor</th><th>Customer</th><th>Unit</th><th>Pembayaran</th><th>Omzet</th><th>Modal</th><th>Laba</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.transaction_number}</strong><span className="balance-subtext">{new Date(r.created_at).toLocaleString("id-ID")}</span></td><td>{r.customer_name||"Umum / tanpa nama"}</td><td>{(items[r.id]??[]).map(x=><div className="sales-history-unit" key={x.identifier}><strong>{x.product_name} · {x.sku}</strong><span>{x.variant_label} · {x.identifier_type}: {x.identifier}</span><small>Jual {money(Number(x.sale_price))} · Modal {money(Number(x.unit_cost))}</small></div>)}</td><td>{(pays[r.id]??[]).map((p,i)=><div key={i}>{p.method==="CASH"?"Tunai":p.method==="TRANSFER"?"Transfer":"Paylater"}: {money(Number(p.amount))}</div>)}</td><td>{money(Number(r.total_amount))}</td><td>{money(Number(r.total_cost))}</td><td className={Number(r.gross_profit)<0?"sales-mismatch":"sales-match"}>{money(Number(r.gross_profit))}</td></tr>)}</tbody></table></div>{hasMore&&<div className="sales-history-more"><button className="secondary-button" disabled={loadingMore} onClick={()=>void more()}>{loadingMore?"Memuat...":"Muat 50 transaksi berikutnya"}</button></div>}</>}</section></main>;
}
