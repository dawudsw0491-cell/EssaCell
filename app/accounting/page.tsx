"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import {createClient} from "@/lib/supabase/client";

type Account={code:string;name:string;account_type:string};
type JournalLine={account_code:string;debit:number|string;credit:number|string;accounting_journals?:{status:string}|{status:string}[]};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const tenDayEnd=()=>{const d=new Date();d.setDate(d.getDate()+9);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const FUNDING_ACCOUNTS=[{code:"1200",label:"Kas Modal Owner"},{code:"1210",label:"Bank Modal Owner"}];
const WITHDRAWAL_ACCOUNTS=[{code:"1200",label:"Kas Modal Owner"},{code:"1210",label:"Bank Modal Owner"},{code:"1000",label:"Kas Toko"},{code:"1010",label:"Bank Toko"}];

export default function AccountingPage(){
 const db=useMemo(()=>createClient(),[]);
 const [summary,setSummary]=useState<any>({});
 const [accounts,setAccounts]=useState<Account[]>([]);
 const [accountBalances,setAccountBalances]=useState<Record<string,number>>({});
 const [journals,setJournals]=useState<any[]>([]);
 const [journalLines,setJournalLines]=useState<Record<string,any[]>>({});
 const [closebooks,setClosebooks]=useState<any[]>([]);
 const [expenses,setExpenses]=useState<any[]>([]);
 const [withdrawals,setWithdrawals]=useState<any[]>([]);
 const [capitalDate,setCapitalDate]=useState(today()),[capitalAccount,setCapitalAccount]=useState(""),[capitalAmount,setCapitalAmount]=useState(""),[capitalDescription,setCapitalDescription]=useState("Setoran modal Owner");
 const [closeStart,setCloseStart]=useState(today()),[closeEnd,setCloseEnd]=useState(tenDayEnd());
 const [withdrawDate,setWithdrawDate]=useState(today()),[withdrawAccount,setWithdrawAccount]=useState(""),[withdrawAmount,setWithdrawAmount]=useState(""),[withdrawDescription,setWithdrawDescription]=useState("");
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");

 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const [s,j,e,w,cb,a,lines]=await Promise.all([
   db.rpc("get_accounting_summary"),
   db.from("accounting_journals").select("id,journal_number,journal_date,description,source_type,status,created_at").order("created_at",{ascending:false}).limit(100),
   db.from("accounting_expenses").select("*").order("expense_date",{ascending:false}).limit(100),
   db.from("accounting_profit_withdrawals").select("*").order("withdrawal_date",{ascending:false}).limit(100),
   db.from("accounting_closebooks").select("*").order("period_end",{ascending:false}).limit(50),
   db.from("accounting_accounts").select("code,name,account_type").order("code"),
   db.from("accounting_journal_lines").select("journal_id,account_code,debit,credit,memo,accounting_accounts(name),accounting_journals!inner(status)")
  ]);
  const fail=s.error||j.error||e.error||w.error||cb.error||a.error||lines.error;
  if(fail)setError(fail.message);
  else{
   setSummary(s.data??{});setJournals(j.data??[]);setExpenses(e.data??[]);setWithdrawals(w.data??[]);setClosebooks(cb.data??[]);setAccounts(a.data??[]);
   const balances:Record<string,number>={};
   const grouped:Record<string,any[]>={};
   for(const line of (lines.data??[]) as JournalLine[]){
    const journal=Array.isArray(line.accounting_journals)?line.accounting_journals[0]:line.accounting_journals;
    if(journal?.status!=="POSTED")continue;
    balances[line.account_code]=(balances[line.account_code]??0)+Number(line.debit??0)-Number(line.credit??0);
    const journalId=(line as any).journal_id;
    (grouped[journalId]??=[]).push(line);
   }
   setAccountBalances(balances);setJournalLines(grouped);
  }
  setLoading(false);
 },[db]);
 useEffect(()=>{void load();},[load]);

 async function run(name:string,args:any,success:string){
  setSaving(true);setError("");setMessage("");
  const {error}=await db.rpc(name,args);
  if(error)setError(error.message);else{setMessage(success);await load();}
  setSaving(false);return !error;
 }
 async function postCapital(){
  if(!capitalAmount||!capitalAccount||!capitalDescription.trim())return;
  const ok=await run("post_owner_capital",{p_date:capitalDate,p_amount:Number(capitalAmount),p_account_code:capitalAccount,p_description:capitalDescription.trim()},"Setoran modal Owner berhasil dijurnal.");
  if(ok){setCapitalAmount("");setCapitalDescription("Setoran modal Owner");setCapitalAccount("");}
 }
 async function withdraw(){
  if(!withdrawAmount||!withdrawAccount||!withdrawDescription.trim())return;
  const ok=await run("post_profit_withdrawal",{p_date:withdrawDate,p_amount:Number(withdrawAmount),p_description:withdrawDescription.trim(),p_account_code:withdrawAccount},"Penarikan laba berhasil dicatat.");
  if(ok){setWithdrawAmount("");setWithdrawDescription("");setWithdrawAccount("");}
 }
 async function closeBook(){
  await run("close_accounting_period",{p_start:closeStart,p_end:closeEnd},"Periode berhasil ditutup.");
 }
 const accountLabel=(code:string)=>accounts.find(x=>x.code===code)?.name??"";
 return <main className="content">
  <div className="eyebrow">Finance / Accounting</div>
  <h1 className="page-title">Accounting</h1>
  <p className="page-description">Laporan keuangan dan jurnal bersifat read-only. Seluruh pencatatan dilakukan melalui form transaksi pada bagian bawah halaman.</p>
  {error&&<p className="error-message" role="alert">{error}</p>}
  {message&&<p className="success-message" role="status">{message}</p>}

  <section className="panel">
   <div className="panel-heading"><div><h2 className="panel-title">Saldo Akun</h2><p className="panel-copy">Saldo dihitung dari jurnal berstatus POSTED. Bagian ini hanya untuk membaca data.</p></div></div>
   {loading?<p className="panel-copy">Memuat saldo akun...</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Kode Akun</th><th>Nama Akun</th><th>Kategori</th><th>Saldo Debit</th><th>Saldo Kredit</th><th>Saldo Akhir</th></tr></thead><tbody>{accounts.map(account=>{const balance=accountBalances[account.code]??0;const debitSide=["ASSET","EXPENSE"].includes(account.account_type);return <tr key={account.code}><td>{account.code}</td><td>{account.name}</td><td>{account.account_type}</td><td>{money(debitSide?Math.max(balance,0):Math.max(-balance,0))}</td><td>{money(debitSide?Math.max(-balance,0):Math.max(balance,0))}</td><td>{money(Math.abs(balance))} {balance<0?"(Kredit)":balance>0?"(Debit)":""}</td></tr>;})}</tbody></table></div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><div><h2 className="panel-title">Ringkasan Laba dan Penarikan</h2><p className="panel-copy">Angka dibaca dari transaksi penjualan, closebook, dan pencatatan penarikan yang tersedia.</p></div></div>
   <div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Komponen</th><th>Nilai</th></tr></thead><tbody>
    <tr><td>Omzet</td><td>{money(Number(summary.revenue??0))}</td></tr>
    <tr><td>HPP</td><td>{money(Number(summary.cogs??0))}</td></tr>
    <tr><td>Laba Operasional (Omzet - HPP)</td><td>{money(Number(summary.operating_profit??0))}</td></tr>
    <tr><td>Laba Periode Tertutup</td><td>{money(Number(summary.closed_profit??0))}</td></tr>
    <tr><td>Penarikan Laba</td><td>{money(Number(summary.withdrawn_profit??0))}</td></tr>
    <tr><td><strong>Laba Tersedia</strong></td><td><strong>{money(Number(summary.available_profit??0))}</strong></td></tr>
   </tbody></table></div>
  </section>

  <section className="panel">
   <div className="panel-heading"><h2 className="panel-title">Riwayat Jurnal</h2><span>{journals.length} jurnal</span></div>
   {journals.length===0?<p className="panel-copy">Belum ada jurnal.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Nomor</th><th>Tanggal</th><th>Keterangan</th><th>Sumber</th><th>Status</th><th>Detail Debit / Kredit</th></tr></thead><tbody>{journals.map(x=><tr key={x.id}><td>{x.journal_number}</td><td>{x.journal_date}</td><td>{x.description}</td><td>{x.source_type}</td><td>{x.status}</td><td><details><summary>Lihat jurnal</summary>{(journalLines[x.id]??[]).map((line:any,i:number)=><div className="sales-history-unit" key={i}><strong>{line.account_code} · {line.accounting_accounts?.name||accountLabel(line.account_code)}</strong><small>Debit {money(Number(line.debit))} · Kredit {money(Number(line.credit))}</small><span>{line.memo||""}</span></div>)}</details></td></tr>)}</tbody></table></div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><h2 className="panel-title">Riwayat Closebook</h2><span>{closebooks.length} periode</span></div>
   {closebooks.length===0?<p className="panel-copy">Belum ada periode yang ditutup.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Periode</th><th>Omzet</th><th>HPP</th><th>Beban</th><th>Laba Bersih</th></tr></thead><tbody>{closebooks.map(x=><tr key={x.id}><td>{x.period_start} – {x.period_end}</td><td>{money(Number(x.revenue))}</td><td>{money(Number(x.cogs))}</td><td>{money(Number(x.expenses))}</td><td>{money(Number(x.net_profit))}</td></tr>)}</tbody></table></div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><h2 className="panel-title">Riwayat Penarikan Laba</h2><span>{withdrawals.length} transaksi</span></div>
   {withdrawals.length===0?<p className="panel-copy">Belum ada penarikan laba.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Nominal</th><th>Jurnal</th></tr></thead><tbody>{withdrawals.map(x=><tr key={x.id}><td>{x.withdrawal_date}</td><td>{x.description}</td><td>{money(Number(x.amount))}</td><td>{x.journal_id??"—"}</td></tr>)}</tbody></table></div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><h2 className="panel-title">Riwayat Beban Operasional</h2><span>{expenses.length} catatan</span></div>
   <p className="panel-copy">Data historis ditampilkan untuk referensi. Pencatatan beban operasional ESA CELL dikelola di luar ERP dan tidak ditambahkan melalui form Accounting.</p>
   {expenses.length===0?<p className="panel-copy">Belum ada catatan beban pada database.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th>Akun Pembayaran</th><th>Nominal</th></tr></thead><tbody>{expenses.map(x=><tr key={x.id}><td>{x.expense_date}</td><td>{x.category}</td><td>{x.description}</td><td>{x.payment_account}</td><td>{money(Number(x.amount))}</td></tr>)}</tbody></table></div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><div><h2 className="panel-title">Pencatatan Transaksi</h2><p className="panel-copy">Form input ditempatkan setelah seluruh tabel laporan dan riwayat.</p></div></div>
   <section className="accounting-entry-section">
    <h3 className="panel-title">Setoran Modal Owner</h3>
    <p className="panel-copy">Menambah saldo kas atau bank Owner dan menambah ekuitas Modal (3000). Setiap setoran menjadi jurnal tersendiri.</p>
    <div className="form-grid">
     <label className="field">Tanggal<input type="date" value={capitalDate} onChange={e=>setCapitalDate(e.target.value)}/></label>
     <label className="field">Masuk ke akun<select value={capitalAccount} onChange={e=>setCapitalAccount(e.target.value)}><option value="">Pilih akun tujuan</option>{FUNDING_ACCOUNTS.map(x=><option key={x.code} value={x.code}>{x.label}</option>)}</select></label>
     <label className="field">Nominal (Rp)<input type="number" min="1" value={capitalAmount} onChange={e=>setCapitalAmount(e.target.value)} placeholder="Masukkan nominal"/></label>
     <label className="field">Keterangan<input value={capitalDescription} onChange={e=>setCapitalDescription(e.target.value)} placeholder="Keterangan setoran"/></label>
    </div>
    <button className="primary-button" disabled={saving||!capitalDate||!capitalAccount||!capitalAmount||Number(capitalAmount)<=0||!capitalDescription.trim()} onClick={()=>void postCapital()}>Catat Setoran Modal</button>
   </section>
   <section className="accounting-entry-section">
    <h3 className="panel-title">Penarikan Laba / Dana Penggajian</h3>
    <p className="panel-copy">Penarikan dicatat sebagai pengurang laba melalui akun Penarikan Laba (3200), bukan Beban Operasional. Pilih akun kas/bank yang menjadi sumber dana.</p>
    <div className="form-grid">
     <label className="field">Tanggal<input type="date" value={withdrawDate} onChange={e=>setWithdrawDate(e.target.value)}/></label>
     <label className="field">Sumber dana<select value={withdrawAccount} onChange={e=>setWithdrawAccount(e.target.value)}><option value="">Pilih sumber dana</option>{WITHDRAWAL_ACCOUNTS.map(x=><option key={x.code} value={x.code}>{x.label}</option>)}</select></label>
     <label className="field">Nominal (Rp)<input type="number" min="1" value={withdrawAmount} onChange={e=>setWithdrawAmount(e.target.value)} placeholder="Masukkan nominal"/></label>
     <label className="field">Keterangan<input value={withdrawDescription} onChange={e=>setWithdrawDescription(e.target.value)} placeholder="Contoh: Penarikan laba / penggajian periode 10 hari"/></label>
    </div>
    <button className="primary-button" disabled={saving||!withdrawDate||!withdrawAccount||!withdrawAmount||Number(withdrawAmount)<=0||!withdrawDescription.trim()||Number(withdrawAmount)>Number(summary.available_profit??0)} onClick={()=>void withdraw()}>Catat Penarikan</button>
   </section>
   <section className="accounting-entry-section">
    <h3 className="panel-title">Closebook 10 Hari</h3>
    <p className="panel-copy">Periode maksimal 10 hari kalender dan tidak boleh tumpang tindih. Closebook menghitung omzet, HPP, dan laba periode; beban operasional ERP tidak ditambahkan.</p>
    <div className="form-grid">
     <label className="field">Mulai<input type="date" value={closeStart} onChange={e=>setCloseStart(e.target.value)}/></label>
     <label className="field">Sampai<input type="date" min={closeStart} value={closeEnd} onChange={e=>setCloseEnd(e.target.value)}/></label>
    </div>
    <button className="primary-button" disabled={saving||!closeStart||!closeEnd||new Date(closeEnd).getTime()-new Date(closeStart).getTime()>9*86400000||closeEnd<closeStart} onClick={()=>void closeBook()}>Tutup Periode</button>
   </section>
  </section>
 </main>;
}
