"use client";

import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {createClient} from "@/lib/supabase/client";

type MonitorItem={product_id:string;variant_id:string;product_name:string;brand:string;sku:string;variant_label:string;available_units:number;days_without_sale?:number;last_sale_date?:string|null;first_received_date?:string|null};
type Monitoring={fast_moving:MonitorItem[];slow_moving:MonitorItem[];unsold_five_days:MonitorItem[];as_of:string};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const modules=[["Stock Input","Pusat pembentukan produk, varian, SKU, identitas IMEI/SN, dan penerimaan unit.","/stock-input"],["Stock Balance","Saldo persediaan yang dihitung dari seluruh pergerakan Stock Ledger.","/stock-balance"],["Stock Opname","Sesi hitung fisik, rekonsiliasi, dan penyesuaian terotorisasi.","/stock-opname"],["Sales","Penjualan unit dan pengakuan omzet serta HPP.","/sales"],["Accounting","Modal, jurnal debit-kredit, closebook, dan penarikan laba.","/accounting"]];
function ProductList({title,caption,items,kind}:{title:string;caption:string;items:MonitorItem[];kind:"fast"|"slow"|"aged"}){
 return <section className="panel"><div className="panel-heading"><div><h2 className="panel-title">{title}</h2><p className="panel-copy">{caption}</p></div><strong>{items.length}</strong></div>{items.length===0?<p className="panel-copy">Tidak ada produk pada kategori ini.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Produk / SKU</th><th>Varian</th><th>Stok tersedia</th><th>{kind==="fast"?"Penjualan": "Hari tanpa penjualan"}</th></tr></thead><tbody>{items.map(x=><tr key={x.product_id+"-"+x.variant_id}><td><strong>{x.product_name}</strong><span className="balance-subtext">{x.brand} · {x.sku}</span></td><td>{x.variant_label||"—"}</td><td>{x.available_units}</td><td>{kind==="fast"?"Terjual 2 hari berturut-turut":x.days_without_sale+" hari"}</td></tr>)}</tbody></table></div>}</section>;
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
 return <main className="content"><div className="eyebrow">ERP Kasir &amp; Inventory</div><h1 className="page-title">Dashboard Operasional</h1><p className="page-description">Ringkasan penjualan, nilai persediaan berdasarkan HPP, dan pemantauan pergerakan produk.</p>{error&&<p className="error-message" role="alert">{error}</p>}
 <div className="stat-grid">{[["Modal",loading?"Memuat...":money(stats.capital)],["Nilai Stok (HPP)",loading?"Memuat...":money(stats.stockValue)],["Unit Available",loading?"Memuat...":stats.stockUnits.toLocaleString("id-ID")],["Omzet Keseluruhan",loading?"Memuat...":money(stats.totalRevenue)],["Omzet Hari Ini",loading?"Memuat...":money(stats.todayRevenue)],["Laba Keseluruhan",loading?"Memuat...":money(stats.totalProfit)],["Laba Hari Ini",loading?"Memuat...":money(stats.todayProfit)]].map(([label,value])=><article className="stat-card" key={label}><div className="stat-label">{label}</div><div className="stat-value">{value}</div></article>)}</div>
 <section className="panel module-panel"><div className="panel-heading"><div><h2 className="panel-title">Modul operasional</h2><p className="panel-copy">Akses modul aktif.</p></div></div><div className="module-grid">{modules.map(([name,description,href],index)=><article className="module-card" key={name}><div className="module-index">{String(index+1).padStart(2,"0")}</div><h3>{name}</h3><p>{description}</p><Link href={href} className="module-link">Buka modul <span>→</span></Link></article>)}</div></section>
 <div className="panel-heading"><div><div className="eyebrow">Inventory Intelligence</div><h2 className="panel-title">Monitoring Pergerakan Produk</h2><p className="panel-copy">Tanggal analisis: {monitor.as_of||"—"}. Perhitungan menggunakan transaksi penjualan yang sudah berhasil diposting.</p></div></div>
 <ProductList title="Fast Moving" caption="SKU yang sama terjual pada dua hari kalender berturut-turut." items={monitor.fast_moving??[]} kind="fast"/>
 <ProductList title="Slow Moving" caption="SKU yang tidak mengalami penjualan selama 3–4 hari dan masih memiliki stok AVAILABLE." items={monitor.slow_moving??[]} kind="slow"/>
 <ProductList title="Tidak Terjual 5 Hari" caption="SKU yang tidak mengalami penjualan selama minimal 5 hari. Produk dipindahkan dari daftar Slow Moving." items={monitor.unsold_five_days??[]} kind="aged"/>
 </main>;
}