"use client";

import {useEffect,useMemo,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import {formatJakartaDate,formatJakartaDateTime,useSystemClock} from "@/lib/use-system-clock";

type MonitorItem={product_id:string;variant_id:string;product_name:string;brand:string;sku:string;variant_label:string;available_units:number;days_without_sale?:number;last_sale_date?:string|null;first_received_date?:string|null};
type Monitoring={fast_moving:MonitorItem[];slow_moving:MonitorItem[];unsold_five_days:MonitorItem[];as_of:string};
type MonitorUnit={id:string;product_id:string;variant_id:string;identifier_type:"IMEI"|"SN";identifier:string;acquisition_cost:number|string};
type SalesPoint={date:string;revenue:number;transactionCount:number};
type PaymentMix={method:string;amount:number};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const JAKARTA_OFFSET_MS=7*60*60*1000;
const DAY_MS=24*60*60*1000;
function getJakartaSalesWindow(nowMs=Date.now()){
 const jakarta=new Date(nowMs+JAKARTA_OFFSET_MS);
 const cutoffToday=Date.UTC(jakarta.getUTCFullYear(),jakarta.getUTCMonth(),jakarta.getUTCDate())-JAKARTA_OFFSET_MS;
 const startMs=nowMs>=cutoffToday?cutoffToday:cutoffToday-DAY_MS;
 return {start:new Date(startMs),end:new Date(startMs+DAY_MS),nextReset:startMs+DAY_MS,asOf:new Date(nowMs+JAKARTA_OFFSET_MS).toISOString().slice(0,10)};
}

const modules=[["Stock Input","Pusat pembentukan produk, varian, SKU, identitas IMEI/SN, dan penerimaan unit.","/stock-input"],["Stock Balance","Saldo persediaan yang dihitung dari seluruh pergerakan Stock Ledger.","/stock-balance"],["Stock Opname","Sesi hitung fisik, rekonsiliasi, dan penyesuaian terotorisasi.","/stock-opname"],["Sales","Penjualan unit dan pengakuan omzet serta HPP.","/sales"],["Accounting","Modal, jurnal debit-kredit, closebook, dan penarikan laba.","/accounting"]];
function ProductList({title,caption,items,units}:{title:string;caption:string;items:MonitorItem[];units:MonitorUnit[]}){
 const rows=items.flatMap(item=>units.filter(unit=>unit.variant_id===item.variant_id).map(unit=>({item,unit})));
 return <section className="panel dashboard-monitor-card"><div className="panel-heading"><div><h2 className="panel-title">{title}</h2><p className="panel-copy">{caption}</p></div><strong className="dashboard-monitor-count" aria-label={items.reduce((sum,item)=>sum+item.available_units,0)+" unit tersedia"}>{items.reduce((sum,item)=>sum+item.available_units,0)}</strong></div>
 {items.length===0?<p className="dashboard-monitor-empty">Tidak ada produk pada kategori ini.</p>:rows.length===0?<p className="dashboard-monitor-empty">Unit fisik tidak ditemukan pada hasil pemantauan.</p>:<div className="balance-table-wrap dashboard-monitor-list"><table className="balance-table"><thead><tr><th>Nama Product / SKU</th><th>IMEI / Serial Number</th><th>Harga Modal</th><th>Qty Stok</th></tr></thead><tbody>{rows.map(({item,unit})=><tr key={unit.id}><td><strong>{item.product_name}</strong><span className="balance-subtext">{item.brand} · {item.sku}{item.variant_label?" · "+item.variant_label:""}</span></td><td><strong>{unit.identifier_type}: {unit.identifier}</strong></td><td>{money(Number(unit.acquisition_cost||0))}</td><td>1</td></tr>)}</tbody></table></div>}</section>;
}
export default function HomePage(){
 const db=useMemo(()=>createClient(),[]);
 const systemNow=useSystemClock();
 const systemDate=formatJakartaDate(systemNow);
 const [stats,setStats]=useState({todayRevenue:0,todayProfit:0,todayCost:0,todayTransactions:0,totalRevenue:0,totalProfit:0,totalCost:0,totalTransactions:0,todayCashMovement:0,stockUnits:0,totalAssets:0,ownerFunds:0,storeFunds:0,physicalAssets:0,capital:0,stockValuationDifference:0,unpaidUnitPurchase:0});
 const [monitor,setMonitor]=useState<Monitoring>({fast_moving:[],slow_moving:[],unsold_five_days:[],as_of:""});
 const [monitorUnits,setMonitorUnits]=useState<MonitorUnit[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 const [chartRange,setChartRange]=useState<7|30|90>(7);
 const [salesSeries,setSalesSeries]=useState<SalesPoint[]>([]);
 const [salesChartLoading,setSalesChartLoading]=useState(true),[salesChartError,setSalesChartError]=useState("");
 const [activeSalesPoint,setActiveSalesPoint]=useState<number|null>(null);
 const [paymentMix,setPaymentMix]=useState<PaymentMix[]>([]);
 const [overviewLoading,setOverviewLoading]=useState(true);
 const [activeSummaryCard,setActiveSummaryCard]=useState<string|null>(null);
 const [showSummaryDetail,setShowSummaryDetail]=useState(false);
 useEffect(()=>{if(!activeSummaryCard){setShowSummaryDetail(false);return;}const timer=setTimeout(()=>setShowSummaryDetail(true),1500);return()=>clearTimeout(timer);},[activeSummaryCard]);
 useEffect(()=>{
  let active=true;
  async function loadSalesChart(){
   if(!systemNow)return;
   setSalesChartLoading(true);setSalesChartError("");setActiveSalesPoint(null);setSalesSeries([]);
   const now=systemNow.getTime();
   const jakartaNow=new Date(now+JAKARTA_OFFSET_MS);
   const todayStart=Date.UTC(jakartaNow.getUTCFullYear(),jakartaNow.getUTCMonth(),jakartaNow.getUTCDate())-JAKARTA_OFFSET_MS;
   const start=new Date(todayStart-(chartRange-1)*DAY_MS);
   const end=new Date(todayStart+DAY_MS);
   const startDate=new Date(start.getTime()+JAKARTA_OFFSET_MS).toISOString().slice(0,10);
   const endDate=new Date(end.getTime()+JAKARTA_OFFSET_MS).toISOString().slice(0,10);
   const [transactionsResult,returnsResult]=await Promise.all([
    db.from("sales_transactions").select("created_at,total_amount").gte("created_at",start.toISOString()).lt("created_at",end.toISOString()).order("created_at",{ascending:true}),
    db.from("customer_returns").select("return_date,refund_amount").gte("return_date",startDate).lt("return_date",endDate)
   ]);
   if(!active)return;
   if(transactionsResult.error||returnsResult.error){setSalesChartError(transactionsResult.error?.message||returnsResult.error?.message||"Gagal memuat ringkasan penjualan.");setSalesSeries([]);setSalesChartLoading(false);return;}
   const transactions=transactionsResult.data??[];
   const returns=returnsResult.data??[];
   const daily=new Map<string,{revenue:number;transactionCount:number}>();
   for(let offset=0;offset<chartRange;offset++){
    const day=new Date(start.getTime()+offset*DAY_MS+JAKARTA_OFFSET_MS);
    const key=[day.getUTCFullYear(),String(day.getUTCMonth()+1).padStart(2,"0"),String(day.getUTCDate()).padStart(2,"0")].join("-");
    daily.set(key,{revenue:0,transactionCount:0});
   }
   for(const row of transactions){
    const date=new Date(new Date(row.created_at).getTime()+JAKARTA_OFFSET_MS);
    const key=[date.getUTCFullYear(),String(date.getUTCMonth()+1).padStart(2,"0"),String(date.getUTCDate()).padStart(2,"0")].join("-");
    const current=daily.get(key);
    if(current){current.revenue+=Number(row.total_amount??0);current.transactionCount+=1;}
   }
   for(const row of returns){
    const current=daily.get(row.return_date);
    if(current)current.revenue-=Number(row.refund_amount??0);
   }
   setSalesSeries(Array.from(daily,([date,value])=>({date,...value})));
   setSalesChartLoading(false);
  }
  void loadSalesChart();
  const channel=db.channel("dashboard-sales-chart-live")
   .on("postgres_changes",{event:"*",schema:"public",table:"sales_transactions"},()=>{void loadSalesChart();})
   .on("postgres_changes",{event:"*",schema:"public",table:"sales_payment_lines"},()=>{void loadSalesChart();})
   .on("postgres_changes",{event:"*",schema:"public",table:"sales_tradeins"},()=>{void loadSalesChart();})
   .subscribe();
  return()=>{active=false;void db.removeChannel(channel);};
 },[db,chartRange,systemDate]);
 useEffect(()=>{
  let active=true;
  async function loadDashboardPanels(){
   setOverviewLoading(true);
   const [payments,units,tradeins,returns]=await Promise.all([
    db.from("sales_payment_lines").select("transaction_id,method,amount,created_at").order("created_at",{ascending:false}),
    db.from("inventory_units").select("id,product_id,variant_id,identifier_type,identifier,acquisition_cost").eq("status","AVAILABLE").eq("is_present",true),
    db.from("sales_tradeins").select("trade_in_value,transaction_id,sales_transactions!inner(total_amount,created_at)").order("created_at",{ascending:false}),
    db.from("customer_returns").select("sales_transaction_id,refund_amount,refund_status").eq("refund_status","REFUNDED")
   ]);
   if(!active)return;
   setMonitorUnits((units.data??[]) as MonitorUnit[]);
   const mix=new Map<string,number>();
   const paymentRows=payments.data??[];
   for(const row of paymentRows){const method=String(row.method||"Lainnya");mix.set(method,(mix.get(method)||0)+Number(row.amount||0));}
   for(const returned of returns.data??[]){
    const originalPayments=paymentRows.filter(row=>row.transaction_id===returned.sales_transaction_id);
    const originalTotal=originalPayments.reduce((sum,row)=>sum+Number(row.amount||0),0);
    if(originalTotal<=0)continue;
    const refund=Math.min(Number(returned.refund_amount||0),originalTotal);
    for(const payment of originalPayments){
     const method=String(payment.method||"Lainnya");
     const deduction=refund*Number(payment.amount||0)/originalTotal;
     mix.set(method,Math.max(0,(mix.get(method)||0)-deduction));
    }
   }
   for(const row of tradeins.data??[]){const transactionTotal=Number((row as any).sales_transactions?.total_amount??0);const appliedTradeIn=Math.min(Number(row.trade_in_value||0),transactionTotal);mix.set("Trade-in",(mix.get("Trade-in")||0)+appliedTradeIn);}
   setPaymentMix(Array.from(mix,([method,amount])=>({method,amount})).sort((a,b)=>b.amount-a.amount));
   setOverviewLoading(false);
  }
  void loadDashboardPanels();
  const channel=db.channel("dashboard-payment-mix-live")
   .on("postgres_changes",{event:"*",schema:"public",table:"sales_payment_lines"},()=>{void loadDashboardPanels();})
   .on("postgres_changes",{event:"*",schema:"public",table:"sales_tradeins"},()=>{void loadDashboardPanels();})
   .on("postgres_changes",{event:"*",schema:"public",table:"customer_returns"},()=>{void loadDashboardPanels();})
   .subscribe();
  return()=>{active=false;void db.removeChannel(channel);};
 },[db]);
 useEffect(()=>{
  let active=true;
  let resetTimer:ReturnType<typeof setTimeout>|undefined;
  let refreshTimer:ReturnType<typeof setTimeout>|undefined;
  async function load(){
   if(!systemNow)return;
   setLoading(true);setError("");
   const {data:serverClock}=await db.rpc("get_system_clock");
   const referenceTime=serverClock?new Date(serverClock as string).getTime():systemNow.getTime();
   const window=getJakartaSalesWindow(referenceTime);
   const [today,total,stock,monitoring,accounting,cashMovement]=await Promise.all([
    db.rpc("get_sales_daily_summary",{p_start:window.start.toISOString(),p_end:window.end.toISOString()}),
    db.rpc("get_sales_daily_summary",{p_start:"2000-01-01T00:00:00.000Z",p_end:"2100-01-01T00:00:00.000Z"}),
    db.from("inventory_units").select("id,acquisition_cost").eq("status","AVAILABLE").eq("is_present",true),
    db.rpc("get_inventory_product_monitoring",{p_as_of:window.asOf}),
    db.rpc("get_accounting_summary"),
    db.from("accounting_journal_lines").select("debit,credit,accounting_journals!inner(journal_date,status)").eq("account_code","1000").eq("accounting_journals.status","POSTED").eq("accounting_journals.journal_date",window.asOf)
   ]);
   if(!active)return;
   const failures=[today.error,total.error,stock.error,monitoring.error,accounting.error,cashMovement.error].filter(Boolean);
   if(failures.length)setError(failures.map(x=>x!.message).join(" · "));
   const t=today.data as any||{},a=total.data as any||{},units=(stock.data??[]) as any[],financial=accounting.data as any||{},storeFunds=Number(financial.store_cash??0)+Number(financial.store_bank??0),unpaidUnitPurchases=Number(financial.unpaid_unit_purchase??0),todayCashMovement=(cashMovement.data??[]).reduce((sum:any,line:any)=>sum+Number(line.debit??0)-Number(line.credit??0),0),physicalInventory=units.reduce((sum,unit)=>sum+Number(unit.acquisition_cost??0),0);
   setStats({todayRevenue:Number(t.revenue??0),todayProfit:Number(t.margin??t.profit??0),todayCost:Number(t.cost??0),todayTransactions:Number(t.transaction_count??0),totalRevenue:Number(a.revenue??0),totalProfit:Number(a.margin??a.profit??0),totalCost:Number(a.cost??0),totalTransactions:Number(a.transaction_count??0),todayCashMovement,stockUnits:units.length,totalAssets:storeFunds+physicalInventory,ownerFunds:storeFunds,storeFunds,physicalAssets:physicalInventory,capital:storeFunds,stockValuationDifference:Number(financial.inventory??0)-physicalInventory,unpaidUnitPurchase:unpaidUnitPurchases});
   if(monitoring.data)setMonitor(monitoring.data as Monitoring);
   setLoading(false);
  }
  function scheduleReset(){
   if(resetTimer)clearTimeout(resetTimer);
   const {nextReset}=getJakartaSalesWindow(systemNow?.getTime());
   resetTimer=setTimeout(()=>{void load();},Math.max(0,nextReset-(systemNow?.getTime()??Date.now())+100));
  }
  function scheduleRealtimeRefresh(){
   if(refreshTimer)clearTimeout(refreshTimer);
   refreshTimer=setTimeout(()=>{void load();},300);
  }
  void load();
  scheduleReset();
  const channel=db.channel("dashboard-sales-daily-live")
   .on("postgres_changes",{event:"*",schema:"public",table:"sales_transactions"},scheduleRealtimeRefresh)
   .on("postgres_changes",{event:"*",schema:"public",table:"inventory_units"},scheduleRealtimeRefresh)
   .on("postgres_changes",{event:"*",schema:"public",table:"sales_payment_lines"},scheduleRealtimeRefresh)
   .on("postgres_changes",{event:"*",schema:"public",table:"sales_tradeins"},scheduleRealtimeRefresh)
   .on("postgres_changes",{event:"*",schema:"public",table:"accounting_journals"},scheduleRealtimeRefresh)
   .subscribe();
  return()=>{
   active=false;
   if(resetTimer)clearTimeout(resetTimer);
   if(refreshTimer)clearTimeout(refreshTimer);
   void db.removeChannel(channel);
  };
 },[db,systemDate]);
 return <main className="content dashboard-content">
 <section className="welcome-card" aria-label="Selamat datang">
  <div className="welcome-copy">
   <span className="welcome-kicker">ESA CELL WORKSPACE</span>
   <h1>Selamat Datang</h1>
   <p>Pantau kinerja operasional, stok, dan transaksi secara realtime.</p>
  </div>
  <div className="welcome-date">
   <span className="welcome-calendar" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></svg></span>
   <span><strong>{systemNow?new Intl.DateTimeFormat("id-ID",{weekday:"long",day:"2-digit",month:"short",year:"numeric",timeZone:"Asia/Jakarta"}).format(systemNow):"Menyinkronkan tanggal..."}</strong><small>{formatJakartaDateTime(systemNow)}</small></span>
  </div>
 </section>
 {error&&<p className="error-message" role="alert">{error}</p>}

 <section className="dashboard-summary" aria-label="Ringkasan dashboard">
  <article className="dashboard-summary-card dashboard-summary-dual" tabIndex={0} aria-describedby="dashboard-asset-detail" onMouseEnter={()=>setActiveSummaryCard("assets")} onMouseLeave={()=>setActiveSummaryCard(null)} onFocus={()=>setActiveSummaryCard("assets")} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setActiveSummaryCard(null);}} style={{overflow:"visible",zIndex:activeSummaryCard==="assets"?20:1}}>
   <div className="summary-card-heading"><span className="summary-label">Modal &amp; Nilai Stok</span><span className="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 7.5h18v11H3z"/><path d="M3 10h18M7 15h3M17 4v3.5"/></svg></span></div>
   <strong className="summary-value">{loading?"Memuat...":money(stats.totalAssets)}</strong>
   <div><span>Kas/Bank Toko</span><strong>{loading?"Memuat...":money(stats.ownerFunds)}</strong></div>
   <div><span>Nilai Stok</span><strong>{loading?"Memuat...":money(stats.physicalAssets)}</strong></div>
   <aside id="dashboard-asset-detail" role="tooltip" style={{display:activeSummaryCard==="assets"&&showSummaryDetail?"block":"none",position:"absolute",top:"calc(100% + 6px)",left:0,width:"min(270px, calc(100vw - 32px))",padding:"10px 11px",borderRadius:9,background:"#ffffff",border:"1px solid #dbe3ec",boxShadow:"0 8px 20px rgba(15,35,60,.14)",color:"#23364b",zIndex:50,whiteSpace:"normal",fontSize:10,lineHeight:1.4,fontStyle:"italic",fontWeight:600}}>
    <strong style={{display:"block",fontSize:11,fontWeight:700,marginBottom:7,color:"#23364b"}}>Rincian Modal &amp; Nilai Stok</strong>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Kas/Bank Toko</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":money(stats.ownerFunds)}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Nilai Stok Tersedia</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":money(stats.physicalAssets)}</strong></div>
    {stats.unpaidUnitPurchase>0&&<div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Utang Pembelian Unit</span><strong style={{color:"#23364b"}}>{money(stats.unpaidUnitPurchase)}</strong></div>}
    <div style={{display:"flex",justifyContent:"space-between",gap:8,paddingTop:7,marginTop:3,borderTop:"1px solid #dbe3ec",fontSize:11,fontWeight:700}}><strong style={{color:"#172b42"}}>Total Gabungan</strong><strong style={{color:"#172b42"}}>{loading?"Memuat...":money(stats.totalAssets)}</strong></div>
    <p style={{margin:"5px 0 0",color:"#536579",fontSize:9,fontWeight:600}}>Utang pembelian unit sudah dikurangkan dari kas toko.</p>
   </aside>
  </article>
  <article className="dashboard-summary-card" tabIndex={0} aria-describedby="dashboard-stock-detail" onMouseEnter={()=>setActiveSummaryCard("stock")} onMouseLeave={()=>setActiveSummaryCard(null)} onFocus={()=>setActiveSummaryCard("stock")} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setActiveSummaryCard(null);}} style={{position:"relative",overflow:"visible",zIndex:activeSummaryCard==="stock"?20:1}}>
   <div className="summary-card-heading"><span className="summary-label">Stok Keseluruhan</span><span className="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m12 3 9 4.5v9L12 21l-9-4.5v-9L12 3Z"/><path d="m3.5 7.7 8.5 4.4 8.5-4.4M12 12.1V21M7.5 5.3l9 4.5"/></svg></span></div>
   <strong className="summary-value">{loading?"Memuat...":stats.stockUnits.toLocaleString("id-ID")+" Unit"}</strong>
   <aside id="dashboard-stock-detail" role="tooltip" style={{display:activeSummaryCard==="stock"&&showSummaryDetail?"block":"none",position:"absolute",top:"calc(100% + 6px)",left:0,width:"min(270px, calc(100vw - 32px))",padding:"10px 11px",borderRadius:9,background:"#ffffff",border:"1px solid #dbe3ec",boxShadow:"0 8px 20px rgba(15,35,60,.14)",color:"#23364b",zIndex:50,whiteSpace:"normal",fontSize:10,lineHeight:1.4,fontStyle:"italic",fontWeight:600}}>
    <strong style={{display:"block",fontSize:11,fontWeight:700,marginBottom:7,color:"#23364b"}}>Rincian Stok Keseluruhan</strong>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Unit tersedia secara fisik</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":stats.stockUnits.toLocaleString("id-ID")+" Unit"}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0"}}><span style={{color:"#536579"}}>Nilai modal stok</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":money(stats.physicalAssets)}</strong></div>
    {Math.abs(stats.stockValuationDifference)>0&&<div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderTop:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Selisih catatan persediaan</span><strong style={{color:"#23364b"}}>{money(stats.stockValuationDifference)}</strong></div>}
    <p style={{margin:"5px 0 0",color:"#536579",fontSize:9,fontWeight:600}}>Menghitung unit berstatus tersedia dan tercatat ada secara fisik. Setiap unit memiliki IMEI atau nomor seri.</p>
   </aside>
  </article>
  <article className="dashboard-summary-card" aria-label="Dana hari ini">
   <div className="summary-card-heading"><span className="summary-label">Dana Hari Ini</span><span className="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 7.5h18v11H3z"/><path d="M3 10h18M7 15h3M17 4v3.5"/></svg></span></div>
   <strong className="summary-value">{loading?"Memuat...":money(stats.todayCashMovement)}</strong>
  </article>
  {/* REVENUE_CARD_REMOVED */}
  {false&&<article className="dashboard-summary-card dashboard-summary-dual" tabIndex={0} aria-describedby="dashboard-revenue-detail" onMouseEnter={()=>setActiveSummaryCard("revenue")} onMouseLeave={()=>setActiveSummaryCard(null)} onFocus={()=>setActiveSummaryCard("revenue")} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setActiveSummaryCard(null);}} style={{position:"relative",overflow:"visible",zIndex:activeSummaryCard==="revenue"?20:1}}>
   <div className="summary-card-heading"><span className="summary-label">Omzet</span><span className="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 19V5M4 19h17"/><path d="m7 15 4-4 3 2 6-7"/><path d="M16 6h4v4"/></svg></span></div>
   <div><span>Hari ini</span><strong>{loading?"Memuat...":money(stats.todayRevenue)}</strong></div>
   <div><span>Keseluruhan</span><strong>{loading?"Memuat...":money(stats.totalRevenue)}</strong></div>
   <aside id="dashboard-revenue-detail" role="tooltip" style={{display:activeSummaryCard==="revenue"&&showSummaryDetail?"block":"none",position:"absolute",top:"calc(100% + 6px)",left:0,width:"min(270px, calc(100vw - 32px))",padding:"10px 11px",borderRadius:9,background:"#ffffff",border:"1px solid #dbe3ec",boxShadow:"0 8px 20px rgba(15,35,60,.14)",color:"#23364b",zIndex:50,whiteSpace:"normal",fontSize:10,lineHeight:1.4,fontStyle:"italic",fontWeight:600}}>
    <strong style={{display:"block",fontSize:11,fontWeight:700,marginBottom:7,color:"#23364b"}}>Rincian Omzet</strong>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Omzet bersih hari ini</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":money(stats.todayRevenue)}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Transaksi hari ini</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":stats.todayTransactions.toLocaleString("id-ID")}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Omzet bersih keseluruhan</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":money(stats.totalRevenue)}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0"}}><span style={{color:"#536579"}}>Transaksi keseluruhan</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":stats.totalTransactions.toLocaleString("id-ID")}</strong></div>
    <p style={{margin:"5px 0 0",color:"#536579",fontSize:9,fontWeight:600}}>Omzet bersih sudah memperhitungkan pengembalian pelanggan.</p>
   </aside>
  </article>}
  <article className="dashboard-summary-card dashboard-summary-dual" tabIndex={0} aria-describedby="dashboard-margin-detail" onMouseEnter={()=>setActiveSummaryCard("margin")} onMouseLeave={()=>setActiveSummaryCard(null)} onFocus={()=>setActiveSummaryCard("margin")} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setActiveSummaryCard(null);}} style={{position:"relative",overflow:"visible",zIndex:activeSummaryCard==="margin"?20:1}}>
   <div className="summary-card-heading"><span className="summary-label">Margin</span><span className="summary-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 18 9 13l3 3 8-9"/><path d="M15 7h5v5"/><path d="M4 21h16"/></svg></span></div>
   <div><span>Hari ini</span><strong>{loading?"Memuat...":money(stats.todayProfit)}</strong></div>
   <div><span>Keseluruhan</span><strong>{loading?"Memuat...":money(stats.totalProfit)}</strong></div>
   <aside id="dashboard-margin-detail" role="tooltip" style={{display:activeSummaryCard==="margin"&&showSummaryDetail?"block":"none",position:"absolute",top:"calc(100% + 6px)",left:0,width:"min(270px, calc(100vw - 32px))",padding:"10px 11px",borderRadius:9,background:"#ffffff",border:"1px solid #dbe3ec",boxShadow:"0 8px 20px rgba(15,35,60,.14)",color:"#23364b",zIndex:50,whiteSpace:"normal",fontSize:10,lineHeight:1.4,fontStyle:"italic",fontWeight:600}}>
    <strong style={{display:"block",fontSize:11,fontWeight:700,marginBottom:7,color:"#23364b"}}>Rincian Margin</strong>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Omzet bersih hari ini</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":money(stats.todayRevenue)}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>HPP hari ini</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":money(stats.todayCost)}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Margin hari ini</span><strong style={{color:"#172b42"}}>{loading?"Memuat...":money(stats.todayProfit)}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>Omzet bersih keseluruhan</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":money(stats.totalRevenue)}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0",borderBottom:"1px solid #e8edf2"}}><span style={{color:"#536579"}}>HPP keseluruhan</span><strong style={{color:"#23364b"}}>{loading?"Memuat...":money(stats.totalCost)}</strong></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,padding:"4px 0"}}><span style={{color:"#536579"}}>Margin keseluruhan</span><strong style={{color:"#172b42"}}>{loading?"Memuat...":money(stats.totalProfit)}</strong></div>
    <p style={{margin:"5px 0 0",color:"#536579",fontSize:9,fontWeight:600}}>Margin dihitung dari omzet bersih dikurangi HPP, tanpa biaya operasional.</p>
   </aside>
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
   const jakartaNow=new Date(Date.now()+JAKARTA_OFFSET_MS);
   const todayStart=Date.UTC(jakartaNow.getUTCFullYear(),jakartaNow.getUTCMonth(),jakartaNow.getUTCDate());
   const displaySeries=salesSeries.length?salesSeries:Array.from({length:chartRange},(_,index)=>{
    const day=new Date(todayStart-(chartRange-1-index)*DAY_MS);
    return {date:[day.getUTCFullYear(),String(day.getUTCMonth()+1).padStart(2,"0"),String(day.getUTCDate()).padStart(2,"0")].join("-"),revenue:0,transactionCount:0};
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
 <div className="panel-heading dashboard-monitor-heading"><div><h2 className="panel-title">Monitoring Pergerakan Produk</h2><p className="panel-copy">Tanggal analisis: {monitor.as_of||"—"}. Perhitungan menggunakan transaksi penjualan yang sudah berhasil diposting.</p></div></div>
 <section className="dashboard-monitor-grid" aria-label="Monitoring pergerakan produk">
  <ProductList title="FAST MOVING" caption="Terjual pada dua hari berturut-turut." items={monitor.fast_moving??[]} units={monitorUnits}/>
  <ProductList title="SLOW MOVING" caption="Tidak terjual selama 3–4 hari." items={monitor.slow_moving??[]} units={monitorUnits}/>
  <ProductList title="TIDAK TERJUAL 5 HARI" caption="Tidak terjual minimal 5 hari." items={monitor.unsold_five_days??[]} units={monitorUnits}/>
 </section>
</main>;
}