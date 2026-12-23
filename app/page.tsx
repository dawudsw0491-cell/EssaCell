"use client";

import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {createClient} from "@/lib/supabase/client";

type MonitorItem={product_id:string;variant_id:string;product_name:string;brand:string;sku:string;variant_label:string;available_units:number;days_without_sale?:number;last_sale_date?:string|null;first_received_date?:string|null};
type Monitoring={fast_moving:MonitorItem[];slow_moving:MonitorItem[];unsold_five_days:MonitorItem[];as_of:string};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const modules=[["Stock Input","Pusat pembentukan produk, varian, SKU, identitas IMEI/SN, dan penerimaan unit.","/stock-input"],["Stock Balance","Saldo persediaan yang dihitung dari seluruh pergerakan Stock Ledger.","/stock-balance"],["Stock Opname","Sesi hitung fisik, rekonsiliasi, dan penyesuaian terotorisasi.","/stock-opname"],["Sales","Penjualan unit dan pengakuan omzet serta HPP.","/sales"],["Accounting","Modal, jurnal debit-kredit, closebook, dan penarikan laba.","/accounting"]];
function ProductList({title,caption,items,kind}:{title:string;caption:string;items:MonitorItem[];kind:"fast"|"slow"|"aged"}){
 return <section className="panel dashboard-monitor-card"><div className="panel-heading"><div><h2 className="panel-title">{title}</h2><p className="panel-copy">{caption}</p></div><strong className="dashboard-monitor-count" aria-label={items.length+" produk"}>{items.length}</strong></div>{items.length===0?<p className="dashboard-monitor-empty">Tidak ada produk pada kategori ini.</p>:<div className="balance-table-wrap dashboard-monitor-list"><table className="balance-table"><thead><tr><th>Produk / SKU</th><th>Varian</th><th>Stok tersedia</th><th>{kind==="fast"?"Penjualan": "Hari tanpa penjualan"}</th></tr></thead><tbody>{items.map(x=><tr key={x.product_id+"-"+x.variant_id}><td><strong>{x.product_name}</strong><span className="balance-subtext">{x.brand} · {x.sku}</span></td><td>{x.variant_label||"—"}</td><td>{x.available_units}</td><td>{kind==="fast"?"Terjual 2 hari berturut-turut":x.days_without_sale+" hari"}</td></tr>)}</tbody></table></div>}</section>;
}
export default function HomePage(){
 const db=useMemo(()=>createClient(),[]);
 const [stats,setStats]=useState({todayRevenue:0,todayProfit:0,totalRevenue:0,totalProfit:0,stockValue:0,stockUnits:0,capital:0});
 const [monitor,setMonitor]=useState<Monitoring>({fast_moving:[],slow_moving:[],unsold_five_days:[],as_of:""});
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{let active=true;async function load(){
  setLoading(true);setError("");
  const now=new Date(),start=new Date(now);start.setHours(0,0,0,0);const end=new Date(start);end.setDate(end.getDate()+1);
  const asOf=[now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");
  const [today,total,stock,monitoring,accounting]=await Promise.all([
   db.rpc("get_sales_daily_summary",{p_start:start.toISOString(),p_end:end.toISOString()}),
   db.rpc("get_sales_daily_summary",{p_start:"2000-01-01T00:00:00.000Z",p_end:"2100-01-01T00:00:00.000Z"}),
   db.from("inventory_units").select("id,acquisition_cost").eq("status","AVAILABLE").eq("is_present",true),
   db.rpc("get_inventory_product_monitoring",{p_as_of:asOf}),
   db.rpc("get_accounting_summary")
  ]);
  if(!active)return;
  const failures=[today.error,total.error,stock.error,monitoring.error,accounting.error].filter(Boolean);
  if(failures.length)setError(failures.map(x=>x!.message).join(" · "));
  const t=today.data as any||{},a=total.data as any||{},units=(stock.data??[]) as any[];
  setStats({todayRevenue:Number(t.revenue??0),todayProfit:Number(t.profit??0),totalRevenue:Number(a.revenue??0),totalProfit:Number(a.profit??0),stockValue:units.reduce((sum,x)=>sum+Number(x.acquisition_cost??0),0),stockUnits:units.length,capital:Number((accounting.data as any)?.capital??0)});
  if(monitoring.data)setMonitor(monitoring.data as Monitoring);
  setLoading(false);
 }void load();return()=>{active=false;};},[db]);
 return <main className="content dashboard-content">
 <section className="welcome-card" aria-label="Selamat datang">
  <div className="welcome-copy">
   <span className="welcome-kicker">ESA CELL WORKSPACE</span>
   <h1>Selamat Datang</h1>
   <p>Pantau kinerja operasional, stok, dan transaksi secara realtime.</p>
  </div>
  <div className="welcome-date">
   <span className="welcome-calendar" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></svg></span>
   <span><strong>{new Intl.DateTimeFormat("id-ID",{weekday:"long",day:"2-digit",month:"short",year:"numeric"}).format(new Date())}</strong><small>Periode : {new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric"}).format(new Date())}</small></span>
  </div>
 </section>
 {error&&<p className="error-message" role="alert">{error}</p>}
 <section className="dashboard-summary" aria-label="Ringkasan dashboard">
  <article className="dashboard-summary-card">
   <span className="summary-label">Modal</span>
   <strong className="summary-value">{loading?"Memuat...":money(stats.capital)}</strong>
  </article>
  <article className="dashboard-summary-card">
   <span className="summary-label">Stok Keseluruhan</span>
   <strong className="summary-value">{loading?"Memuat...":stats.stockUnits.toLocaleString("id-ID")+" Unit"}</strong>
   <small>Nilai HPP {loading?"—":money(stats.stockValue)}</small>
  </article>
  <article className="dashboard-summary-card dashboard-summary-dual">
   <span className="summary-label">Omzet</span>
   <div><span>Hari ini</span><strong>{loading?"Memuat...":money(stats.todayRevenue)}</strong></div>
   <div><span>Keseluruhan</span><strong>{loading?"Memuat...":money(stats.totalRevenue)}</strong></div>
  </article>
  <article className="dashboard-summary-card dashboard-summary-dual">
   <span className="summary-label">Margin</span>
   <div><span>Hari ini</span><strong>{loading?"Memuat...":money(stats.todayProfit)}</strong></div>
   <div><span>Keseluruhan</span><strong>{loading?"Memuat...":money(stats.totalProfit)}</strong></div>
  </article>
 </section>
 <div className="panel-heading dashboard-monitor-heading"><div><h2 className="panel-title">Monitoring Pergerakan Produk</h2><p className="panel-copy">Tanggal analisis: {monitor.as_of||"—"}. Perhitungan menggunakan transaksi penjualan yang sudah berhasil diposting.</p></div></div>
 <section className="dashboard-monitor-grid" aria-label="Ringkasan pergerakan produk">
  <ProductList title="Fast Moving" caption="Terjual pada dua hari berturut-turut." items={monitor.fast_moving??[]} kind="fast"/>
  <ProductList title="Slow Moving" caption="Tidak terjual selama 3–4 hari." items={monitor.slow_moving??[]} kind="slow"/>
  <ProductList title="Tidak Terjual 5 Hari" caption="Tidak terjual minimal 5 hari." items={monitor.unsold_five_days??[]} kind="aged"/>
 </section> </main>;
}