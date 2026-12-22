"use client";

import {useCallback,useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {createClient} from "@/lib/supabase/client";

type SaleRow={id:string;transaction_number:string;customer_name:string|null;total_amount:number|string;total_cost:number|string;gross_profit:number|string;created_at:string};
type SaleItem={transaction_id:string;product_name:string;brand:string;sku:string;variant_label:string|null;identifier_type:"IMEI"|"SN";identifier:string;unit_cost:number|string;sale_price:number|string;gross_profit:number|string};
type Payment={transaction_id:string;method:"CASH"|"TRANSFER"|"PAYLATER";amount:number|string};
const PAGE_SIZE=50;
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const dateValue=(d:Date)=>{const x=new Date(d);return [x.getFullYear(),String(x.getMonth()+1).padStart(2,"0"),String(x.getDate()).padStart(2,"0")].join("-");};
function grouped<T extends Record<string,any>>(rows:T[],key:keyof T){return rows.reduce((out,row)=>{const k=String(row[key]);(out[k]??=[]).push(row);return out;},{} as Record<string,T[]>);}

export default function SalesHistoryPanel(){
 const db=useMemo(()=>createClient(),[]);
 const [rows,setRows]=useState<SaleRow[]>([]),[items,setItems]=useState<Record<string,SaleItem[]>>({}),[payments,setPayments]=useState<Record<string,Payment[]>>({});
 const [search,setSearch]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState("");
 const [loading,setLoading]=useState(true),[loadingMore,setLoadingMore]=useState(false),[hasMore,setHasMore]=useState(false),[error,setError]=useState("");
 const [today,setToday]=useState({count:0,units:0,revenue:0,cost:0,profit:0}),[lifetime,setLifetime]=useState({count:0,units:0,revenue:0,cost:0,profit:0});
 const loadSummary=useCallback(async()=>{
  const now=new Date(),start=new Date(now);start.setHours(0,0,0,0);const end=new Date(start);end.setDate(end.getDate()+1);
  const [d,a]=await Promise.all([
   db.rpc("get_sales_daily_summary",{p_start:start.toISOString(),p_end:end.toISOString()}),
   db.rpc("get_sales_daily_summary",{p_start:"2000-01-01T00:00:00.000Z",p_end:"2100-01-01T00:00:00.000Z"})
  ]);
  if(d.error||a.error){setError(d.error?.message||a.error?.message||"Gagal memuat ringkasan.");return;}
  const map=(x:any)=>({count:Number(x?.transaction_count??0),units:Number(x?.unit_count??0),revenue:Number(x?.revenue??0),cost:Number(x?.cost??0),profit:Number(x?.profit??0)});
  setToday(map(d.data));setLifetime(map(a.data));
 },[db]);
 const loadPage=useCallback(async(offset:number,replace:boolean)=>{
  let query=db.from("sales_transactions").select("id,transaction_number,customer_name,total_amount,total_cost,gross_profit,created_at").order("created_at",{ascending:false}).range(offset,offset+PAGE_SIZE-1);
  if(from)query=query.gte("created_at",new Date(from+"T00:00:00").toISOString());
  if(to){const end=new Date(to+"T00:00:00");end.setDate(end.getDate()+1);query=query.lt("created_at",end.toISOString());}
  const result=await query;
  if(result.error){setError(result.error.message);return;}
  const list=(result.data??[]) as SaleRow[];setHasMore(list.length===PAGE_SIZE);
  const ids=list.map(x=>x.id);
  if(ids.length){
   const [it,pay]=await Promise.all([
    db.from("sales_transaction_items").select("transaction_id,product_name,brand,sku,variant_label,identifier_type,identifier,unit_cost,sale_price,gross_profit").in("transaction_id",ids),
    db.from("sales_payment_lines").select("transaction_id,method,amount").in("transaction_id",ids)
   ]);
   if(it.error||pay.error){setError(it.error?.message||pay.error?.message||"Gagal memuat rincian penjualan.");return;}
   const nextItems=grouped((it.data??[]) as SaleItem[],"transaction_id"),nextPayments=grouped((pay.data??[]) as Payment[],"transaction_id");
   setItems(v=>replace?nextItems:{...v,...nextItems});setPayments(v=>replace?nextPayments:{...v,...nextPayments});
  }else if(replace){setItems({});setPayments({});}
  setRows(v=>replace?list:[...v,...list]);
 },[db,from,to]);
 const refresh=useCallback(async()=>{setLoading(true);setError("");setRows([]);setItems({});setPayments({});await Promise.all([loadPage(0,true),loadSummary()]);setLoading(false);},[loadPage,loadSummary]);
 useEffect(()=>{void refresh();},[refresh]);
 const filtered=rows.filter(r=>{
  const term=search.trim().toLowerCase();if(!term)return true;
  const itemText=(items[r.id]??[]).map(x=>[x.product_name,x.brand,x.sku,x.variant_label,x.identifier].join(" ")).join(" ");
  return [r.transaction_number,r.customer_name??"",itemText].join(" ").toLowerCase().includes(term);
 });
 async function more(){setLoadingMore(true);await loadPage(rows.length,false);setLoadingMore(false);}
 const summaryCards=[["Transaksi hari ini",today.count],["Unit terjual hari ini",today.units],["Omzet hari ini",money(today.revenue)],["HPP hari ini",money(today.cost)],["Laba hari ini",money(today.profit)],["Omzet keseluruhan",money(lifetime.revenue)],["HPP keseluruhan",money(lifetime.cost)],["Laba keseluruhan",money(lifetime.profit)] ] as const;
 return <section className="sales-history-panel">
  <div className="balance-title-row"><div><div className="eyebrow">Sales / Riwayat</div><h2 className="panel-title">Daftar Penjualan</h2><p className="panel-copy">Rincian setiap unit terjual, termasuk varian, IMEI, HPP, harga jual, dan laba.</p></div><Link className="secondary-button" href="/sales/invoices">Daftar Invoice</Link></div>
  <section className="sales-summary">{summaryCards.map(([label,value])=><article className="stat-card" key={label}><div className="stat-label">{label}</div><div className="stat-value">{typeof value==="number"?value.toLocaleString("id-ID"):value}</div></article>)}</section>
  <section className="panel">
   <div className="panel-heading"><div><h3 className="panel-title">History transaksi</h3><p className="panel-copy">Setiap baris unit menyimpan snapshot HPP dan harga jual pada saat transaksi.</p></div><span className="balance-result-count">{filtered.length} transaksi tampil</span></div>
   <div className="balance-title-row sales-history-filters"><label className="field">Cari transaksi / produk / SKU / IMEI<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Ketik kata kunci..."/></label><label className="field">Dari tanggal<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="field">Sampai tanggal<input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label><button className="secondary-button" onClick={()=>void refresh()}>Terapkan</button></div>
   {error&&<p className="error-message" role="alert">{error}</p>}
   {loading?<p className="panel-copy">Memuat history penjualan...</p>:!filtered.length?<p className="panel-copy">Tidak ada transaksi sesuai filter.</p>:<div className="balance-table-wrap"><table className="balance-table sales-history-table"><thead><tr><th>Tanggal / Transaksi</th><th>Customer</th><th>Produk / Varian / IMEI</th><th>HPP</th><th>Harga Jual</th><th>Laba</th><th>Pembayaran</th></tr></thead><tbody>{filtered.map(r=><tr key={r.id}><td><strong>{r.transaction_number}</strong><span className="balance-subtext">{new Date(r.created_at).toLocaleString("id-ID")}</span></td><td>{r.customer_name||"Umum / tanpa nama"}</td><td>{(items[r.id]??[]).map((x,i)=><div className="sales-history-unit" key={x.identifier}><strong>{x.product_name}</strong><span>{x.brand} · {x.sku}</span><span>{x.variant_label||"Varian tidak tersedia"}</span><b>{x.identifier_type}: {x.identifier}</b></div>)}</td><td>{(items[r.id]??[]).map(x=><div className="sales-history-unit" key={x.identifier}>{money(Number(x.unit_cost))}</div>)}</td><td>{(items[r.id]??[]).map(x=><div className="sales-history-unit" key={x.identifier}>{money(Number(x.sale_price))}</div>)}</td><td>{(items[r.id]??[]).map(x=><div className={"sales-history-unit "+(Number(x.gross_profit)<0?"sales-mismatch":"sales-match")} key={x.identifier}>{money(Number(x.gross_profit))}</div>)}</td><td>{(payments[r.id]??[]).map((p,i)=><div key={i}>{p.method==="CASH"?"Tunai":p.method==="TRANSFER"?"Transfer":"Paylater"}: {money(Number(p.amount))}</div>)}</td></tr>)}</tbody></table></div>}
   {hasMore&&<div className="sales-history-more"><button className="secondary-button" disabled={loadingMore} onClick={()=>void more()}>{loadingMore?"Memuat...":"Muat 50 transaksi berikutnya"}</button></div>}
  </section>
 </section>;
}
