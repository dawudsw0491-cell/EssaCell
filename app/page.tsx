"use client";

import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {createClient} from "@/lib/supabase/client";

type MonitorItem={product_id:string;variant_id:string;product_name:string;brand:string;sku:string;variant_label:string;available_units:number;days_without_sale?:number;last_sale_date?:string|null;first_received_date?:string|null};
type Monitoring={fast_moving:MonitorItem[];slow_moving:MonitorItem[];unsold_five_days:MonitorItem[];as_of:string};
type SalesPoint={date:string;revenue:number;transactionCount:number};
type PaymentMix={method:string;amount:number};
type RecentSale={id:string;transaction_number:string;customer_name:string|null;total_amount:number;created_at:string};
type LowStock={key:string;name:string;brand:string;sku:string;variant:string;units:number};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const modules=[["Stock Input","Pusat pembentukan produk, varian, SKU, identitas IMEI/SN, dan penerimaan unit.","/stock-input"],["Stock Balance","Saldo persediaan yang dihitung dari seluruh pergerakan Stock Ledger.","/stock-balance"],["Stock Opname","Sesi hitung fisik, rekonsiliasi, dan penyesuaian terotorisasi.","/stock-opname"],["Sales","Penjualan unit dan pengakuan omzet serta HPP.","/sales"],["Accounting","Modal, jurnal debit-kredit, closebook, dan penarikan laba.","/accounting"]];
function ProductList({title,caption,items,kind}:{title:string;caption:string;items:MonitorItem[];kind:"fast"|"slow"|"aged"}){
 return <section className="panel dashboard-monitor-card"><div className="panel-heading"><div><h2 className="panel-title">{title}</h2><p className="panel-copy">{caption}</p></div><strong className="dashboard-monitor-count" aria-label={items.length+" produk"}>{items.length}</strong></div>{items.length===0?<p className="dashboard-monitor-empty">Tidak ada produk pada kategori ini.</p>:<div className="balance-table-wrap dashboard-monitor-list"><table className="balance-table"><thead><tr><th>Produk / SKU</th><th>Varian</th><th>Stok tersedia</th><th>{kind==="fast"?"Penjualan": "Hari tanpa penjualan"}</th></tr></thead><tbody>{items.map(x=><tr key={x.product_id+"-"+x.variant_id}><td><strong>{x.product_name}</strong><span className="balance-subtext">{x.brand} · {x.sku}</span></td><td>{x.variant_label||"—"}</td><td>{x.available_units}</td><td>{kind==="fast"?"Terjual 2 hari berturut-turut":x.days_without_sale+" hari"}</td></tr>)}</tbody></table></div>}</section>;
}
export default function HomePage(){
 const db=useMemo(()=>createClient(),[]);
 const [stats,setStats]=useState({todayRevenue:0,todayProfit:0,totalRevenue:0,totalProfit:0,stockValue:0,stockUnits:0,capital:0});
 const [monitor,setMonitor]=useState<Monitoring>({fast_moving:[],slow_moving:[],unsold_five_days:[],as_of:""});
 const [activeMonitor,setActiveMonitor]=useState<"fast"|"slow"|"aged"|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 const [chartRange,setChartRange]=useState<7|30|90>(7);
 const [salesSeries,setSalesSeries]=useState<SalesPoint[]>([]);
 const [salesChartLoading,setSalesChartLoading]=useState(true),[salesChartError,setSalesChartError]=useState("");
 const [activeSalesPoint,setActiveSalesPoint]=useState<number|null>(null);
 const [paymentMix,setPaymentMix]=useState<PaymentMix[]>([]),[recentSales,setRecentSales]=useState<RecentSale[]>([]),[lowStock,setLowStock]=useState<LowStock[]>([]);
 const [overviewLoading,setOverviewLoading]=useState(true),[overviewError,setOverviewError]=useState("");
 useEffect(()=>{
  let active=true;
  async function loadSalesChart(){
   setSalesChartLoading(true);setSalesChartError("");setActiveSalesPoint(null);setSalesSeries([]);
   const now=new Date();
   const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
   const start=new Date(today);start.setDate(start.getDate()-(chartRange-1));
   const end=new Date(today);end.setDate(end.getDate()+1);
   const {data,error}=await db.from("sales_transactions").select("created_at,total_amount").gte("created_at",start.toISOString()).lt("created_at",end.toISOString()).order("created_at",{ascending:true});
   if(!active)return;
   if(error){setSalesChartError(error.message);setSalesSeries([]);setSalesChartLoading(false);return;}
   const daily=new Map<string,{revenue:number;transactionCount:number}>();
   for(let offset=0;offset<chartRange;offset++){
    const day=new Date(start);day.setDate(start.getDate()+offset);
    const key=[day.getFullYear(),String(day.getMonth()+1).padStart(2,"0"),String(day.getDate()).padStart(2,"0")].join("-");
    daily.set(key,{revenue:0,transactionCount:0});
   }
   for(const row of data??[]){
    const date=new Date(row.created_at);
    const key=[date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
    const current=daily.get(key);
    if(current){current.revenue+=Number(row.total_amount??0);current.transactionCount+=1;}
   }
   setSalesSeries(Array.from(daily,([date,value])=>({date,...value})));
   setSalesChartLoading(false);
  }
  void loadSalesChart();
  return()=>{active=false;};
 },[db,chartRange]);
 useEffect(()=>{
  let active=true;
  async function loadDashboardPanels(){
   setOverviewLoading(true);setOverviewError("");
   const [sales,payments,units]=await Promise.all([
    db.from("sales_transactions").select("id,transaction_number,customer_name,total_amount,created_at").order("created_at",{ascending:false}).limit(5),
    db.from("sales_payment_lines").select("method,amount,created_at").order("created_at",{ascending:false}).limit(500),
    db.from("inventory_units").select("id,product_id,variant_id").eq("status","AVAILABLE").eq("is_present",true)
   ]);
   if(!active)return;
   const failures=[sales.error,payments.error,units.error].filter(Boolean);
   if(failures.length)setOverviewError(failures.map(x=>x!.message).join(" · "));
   setRecentSales((sales.data??[]) as RecentSale[]);
   const mix=new Map<string,number>();
   for(const row of payments.data??[]){const method=String(row.method||"Lainnya");mix.set(method,(mix.get(method)||0)+Number(row.amount||0));}
   setPaymentMix(Array.from(mix,([method,amount])=>({method,amount})).sort((a,b)=>b.amount-a.amount));
   const grouped=new Map<string,{productId:string;variantId:string;units:number}>();
   for(const unit of units.data??[]){const key=unit.product_id+":"+unit.variant_id;const item=grouped.get(key)||{productId:unit.product_id,variantId:unit.variant_id,units:0};item.units++;grouped.set(key,item);}
   const low=Array.from(grouped.values()).filter(item=>item.units>0&&item.units<=5).sort((a,b)=>a.units-b.units).slice(0,6);
   const productIds=Array.from(new Set(low.map(x=>x.productId)));
   const variantIds=Array.from(new Set(low.map(x=>x.variantId)));
   const [products,variants]=await Promise.all([
    productIds.length?db.from("products").select("id,name,brand").in("id",productIds):Promise.resolve({data:[],error:null}),
    variantIds.length?db.from("product_variants").select("id,sku,ram,rom,color").in("id",variantIds):Promise.resolve({data:[],error:null})
   ]);
   if(!active)return;
   const productMap=new Map((products.data??[]).map((x:any)=>[x.id,x]));
   const variantMap=new Map((variants.data??[]).map((x:any)=>[x.id,x]));
   setLowStock(low.map(item=>{
    const product=productMap.get(item.productId) as any,variant=variantMap.get(item.variantId) as any;
    return {key:item.productId+":"+item.variantId,name:product?.name||"Produk",brand:product?.brand||"",sku:variant?.sku||"—",variant:[variant?.ram,variant?.rom,variant?.color].filter(Boolean).join(" / ")||"Varian",units:item.units};
   }));
   setOverviewLoading(false);
  }
  void loadDashboardPanels();
  return()=>{active=false;};
 },[db]);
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
   <div className="summary-card-heading"><span className="summary-label">Modal</span><span className="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 7.5h18v11H3z"/><path d="M3 10h18M7 15h3M17 4v3.5"/></svg></span></div>
   <strong className="summary-value">{loading?"Memuat...":money(stats.capital)}</strong>
  </article>
  <article className="dashboard-summary-card">
   <div className="summary-card-heading"><span className="summary-label">Stok Keseluruhan</span><span className="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m12 3 9 4.5v9L12 21l-9-4.5v-9L12 3Z"/><path d="m3.5 7.7 8.5 4.4 8.5-4.4M12 12.1V21M7.5 5.3l9 4.5"/></svg></span></div>
   <strong className="summary-value">{loading?"Memuat...":stats.stockUnits.toLocaleString("id-ID")+" Unit"}</strong>
   <small>Nilai HPP {loading?"—":money(stats.stockValue)}</small>
  </article>
  <article className="dashboard-summary-card dashboard-summary-dual">
   <div className="summary-card-heading"><span className="summary-label">Omzet</span><span className="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 19V5M4 19h17"/><path d="m7 15 4-4 3 2 6-7"/><path d="M16 6h4v4"/></svg></span></div>
   <div><span>Hari ini</span><strong>{loading?"Memuat...":money(stats.todayRevenue)}</strong></div>
   <div><span>Keseluruhan</span><strong>{loading?"Memuat...":money(stats.totalRevenue)}</strong></div>
  </article>
  <article className="dashboard-summary-card dashboard-summary-dual">
   <div className="summary-card-heading"><span className="summary-label">Margin</span><span className="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 18 9 13l3 3 8-9"/><path d="M15 7h5v5"/><path d="M4 21h16"/></svg></span></div>
   <div><span>Hari ini</span><strong>{loading?"Memuat...":money(stats.todayProfit)}</strong></div>
   <div><span>Keseluruhan</span><strong>{loading?"Memuat...":money(stats.totalProfit)}</strong></div>
  </article>
 </section>
 <section className="dashboard-analytics-grid" aria-label="Analisis penjualan">
   <section className="sales-chart-card dashboard-panel" aria-label="Grafik penjualan harian">
  <div className="sales-chart-header">
   <div><h2>Penjualan Harian</h2><p>Omzet transaksi yang berhasil disimpan dalam sistem.</p></div>
   <div className="sales-chart-ranges" role="group" aria-label="Rentang grafik penjualan">
    {([7,30,90] as const).map(days=><button key={days} type="button" className={chartRange===days?"active":""} aria-pressed={chartRange===days} onClick={()=>setChartRange(days)}>{days} Hari</button>)}
   </div>
  </div>
  {(()=>{
   const width=760,height=260,left=58,right=18,top=20,bottom=38,plotWidth=width-left-right,plotHeight=height-top-bottom;
   const now=new Date(),today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
   const displaySeries=salesSeries.length?salesSeries:Array.from({length:chartRange},(_,index)=>{
    const day=new Date(today);day.setDate(today.getDate()-(chartRange-1-index));
    return {date:[day.getFullYear(),String(day.getMonth()+1).padStart(2,"0"),String(day.getDate()).padStart(2,"0")].join("-"),revenue:0,transactionCount:0};
   });
   const maxRevenue=Math.max(1,...displaySeries.map(point=>point.revenue));
   const points=displaySeries.map((point,index)=>({...point,x:left+(displaySeries.length===1?plotWidth/2:index/(displaySeries.length-1)*plotWidth),y:top+plotHeight-(point.revenue/maxRevenue)*plotHeight}));
   const line=points.map((point,index)=>(index===0?"M":"L")+point.x.toFixed(2)+" "+point.y.toFixed(2)).join(" ");
   const area=line+" L "+points[points.length-1].x+" "+(top+plotHeight)+" L "+points[0].x+" "+(top+plotHeight)+" Z";
   const active=activeSalesPoint===null?null:points[activeSalesPoint];
   const formatAxis=(value:number)=>value>=1000000?"Rp "+(value/1000000).toLocaleString("id-ID",{maximumFractionDigits:1})+" jt":value>=1000?"Rp "+(value/1000).toLocaleString("id-ID",{maximumFractionDigits:0})+" rb":"Rp "+value.toLocaleString("id-ID");
   const formatDay=(value:string)=>new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short"}).format(new Date(value+"T12:00:00"));
   const totalRevenue=displaySeries.reduce((sum,point)=>sum+point.revenue,0);
   const totalTransactions=displaySeries.reduce((sum,point)=>sum+point.transactionCount,0);
   return <div className="sales-chart-body">
    {active&&<div className="sales-chart-tooltip"><strong>{formatDay(active.date)}</strong><span>{money(active.revenue)}</span><small>{active.transactionCount} transaksi</small></div>}
    <svg className="sales-chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Grafik omzet penjualan ${chartRange} hari`}>
     {[0,1,2,3,4].map(tick=>{const y=top+plotHeight-(tick/4)*plotHeight;return <g key={tick}><line x1={left} x2={width-right} y1={y} y2={y} className="sales-chart-gridline"/><text x={left-10} y={y+4} textAnchor="end" className="sales-chart-axis">{formatAxis(maxRevenue*tick/4)}</text></g>})}
     <path d={area} className="sales-chart-area"/>
     <path d={line} className="sales-chart-line"/>
     {points.map((point,index)=><g key={point.date} role="button" tabIndex={0} aria-label={formatDay(point.date)+", "+money(point.revenue)+", "+point.transactionCount+" transaksi"} onMouseEnter={()=>setActiveSalesPoint(index)} onMouseLeave={()=>setActiveSalesPoint(null)} onFocus={()=>setActiveSalesPoint(index)} onBlur={()=>setActiveSalesPoint(null)} onClick={()=>setActiveSalesPoint(activeSalesPoint===index?null:index)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();setActiveSalesPoint(activeSalesPoint===index?null:index);}}}><circle cx={point.x} cy={point.y} r={activeSalesPoint===index?6:4} className="sales-chart-point-hit"/><circle cx={point.x} cy={point.y} r={activeSalesPoint===index?4:2.5} className="sales-chart-point"/></g>)}
     {points.filter((_,index)=>index===0||index===points.length-1||index===Math.floor((points.length-1)/2)||index===Math.floor((points.length-1)/4)||index===Math.floor((points.length-1)*3/4)).map(point=><text key={point.date} x={point.x} y={height-10} textAnchor="middle" className="sales-chart-axis">{formatDay(point.date)}</text>)}
    </svg>
    <div className="sales-chart-footer"><span>Total omzet periode</span><strong>{money(totalRevenue)}</strong><span>{totalTransactions} transaksi tercatat</span></div>
    {salesChartError&&<p className="sales-chart-inline-error" role="status">Data grafik gagal diperbarui. Tampilan grafik dipertahankan.</p>}
    {!salesChartLoading&&salesSeries.length===0&&!salesChartError&&<p className="sales-chart-inline-empty">Belum ada transaksi pada periode ini.</p>}
   </div>;
  })()}
 </section>
  <section className="sales-composition-card dashboard-panel">
   <div className="sales-chart-header"><div><h2>Komposisi Penjualan</h2><p>Distribusi berdasarkan metode pembayaran.</p></div></div>
   {overviewLoading?<div className="dashboard-panel-empty">Memuat komposisi...</div>:paymentMix.length===0?<div className="dashboard-panel-empty">Belum ada transaksi pembayaran.</div>:<div className="payment-mix-list">
    {paymentMix.map((item,index)=>{const total=paymentMix.reduce((sum,x)=>sum+x.amount,0);const percent=total?item.amount/total*100:0;return <div className="payment-mix-row" key={item.method}><div className="payment-mix-label"><span className={"payment-mix-dot tone-"+(index%4)}></span><strong>{item.method}</strong><b>{percent.toLocaleString("id-ID",{maximumFractionDigits:1})}%</b></div><div className="payment-mix-track"><span className={"tone-fill-"+(index%4)} style={{width:percent+"%"}}/></div><small>{money(item.amount)}</small></div>})}
   </div>}
  </section>
 </section>
 <section className="dashboard-operations-grid" aria-label="Aktivitas dan stok">
  <section className="dashboard-activity-card dashboard-panel">
   <div className="sales-chart-header"><div><h2>Aktivitas Terakhir</h2><p>Transaksi penjualan terbaru.</p></div><Link href="/sales">Lihat semua</Link></div>
   {overviewLoading?<div className="dashboard-panel-empty">Memuat aktivitas...</div>:recentSales.length===0?<div className="dashboard-panel-empty">Belum ada transaksi penjualan.</div>:<div className="dashboard-activity-list">
    {recentSales.map(item=><div className="dashboard-activity-row" key={item.id}><span className="dashboard-activity-icon">Rp</span><div><strong>{item.customer_name||"Pelanggan umum"}</strong><small>{item.transaction_number} · {new Intl.DateTimeFormat("id-ID",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}).format(new Date(item.created_at))}</small></div><b>{money(Number(item.total_amount||0))}</b></div>)}
   </div>}
  </section>
  <section className="dashboard-low-stock-card dashboard-panel">
   <div className="sales-chart-header"><div><h2>Stok Menipis (≤ 5 Unit)</h2><p>Varian dengan stok tersedia paling rendah.</p></div><Link href="/stock-balance">Lihat stok</Link></div>
   {overviewLoading?<div className="dashboard-panel-empty">Memuat stok...</div>:lowStock.length===0?<div className="dashboard-panel-empty">Tidak ada varian dengan stok 5 unit atau kurang.</div>:<div className="dashboard-low-stock-list">
    {lowStock.map(item=><div className="dashboard-low-stock-row" key={item.key}><span className="dashboard-stock-icon">▣</span><div><strong>{item.name}</strong><small>{item.brand} · {item.sku} · {item.variant}</small></div><b>{item.units}</b></div>)}
   </div>}
  </section>
 </section>

 <div className="panel-heading dashboard-monitor-heading"><div><h2 className="panel-title">Monitoring Pergerakan Produk</h2><p className="panel-copy">Tanggal analisis: {monitor.as_of||"—"}. Perhitungan menggunakan transaksi penjualan yang sudah berhasil diposting.</p></div></div>
 {(()=>{const total=(monitor.fast_moving?.length??0)+(monitor.slow_moving?.length??0)+(monitor.unsold_five_days?.length??0);const cards=[{id:"fast" as const,title:"FAST MOVING",caption:"Terjual pada dua hari berturut-turut.",items:monitor.fast_moving??[],kind:"fast" as const,icon:<svg viewBox="0 0 24 24"><path d="m4 16 5-5 3 3 8-9"/><path d="M14 5h6v6"/></svg>},{id:"slow" as const,title:"SLOW MOVING",caption:"Tidak terjual selama 3–4 hari.",items:monitor.slow_moving??[],kind:"slow" as const,icon:<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>},{id:"aged" as const,title:"TIDAK TERJUAL 5 HARI",caption:"Tidak terjual minimal 5 hari.",items:monitor.unsold_five_days??[],kind:"aged" as const,icon:<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 14h2M14 14h2M8 17h2"/></svg>}];return <><section className="dashboard-monitor-grid" aria-label="Ringkasan pergerakan produk">{cards.map(card=>{const percent=total?Math.round(card.items.length/total*100):0;return <button type="button" key={card.id} className={"dashboard-monitor-tile"+(activeMonitor===card.id?" is-active":"")} aria-expanded={activeMonitor===card.id} onClick={()=>setActiveMonitor(activeMonitor===card.id?null:card.id)}><div className="monitor-tile-top"><span className="monitor-tile-icon" aria-hidden="true">{card.icon}</span><span className="monitor-tile-count">{card.items.length.toLocaleString("id-ID")}</span></div><span className="monitor-tile-title">{card.title}</span><span className="monitor-tile-caption">{card.caption}</span><span className="monitor-tile-progress"><span style={{width:percent+"%"}}/></span><span className="monitor-tile-foot"><span>{percent}% dari kategori terpantau</span><span className="monitor-tile-action">{activeMonitor===card.id?"Tutup":"Lihat produk"} <span aria-hidden="true">›</span></span></span></button>})}</section>{activeMonitor&&<ProductList title={cards.find(card=>card.id===activeMonitor)!.title} caption="Daftar produk berdasarkan hasil monitoring aktual." items={cards.find(card=>card.id===activeMonitor)!.items} kind={cards.find(card=>card.id===activeMonitor)!.kind}/>}</>})()} </main>;
}