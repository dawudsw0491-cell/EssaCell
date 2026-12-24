"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import {createClient} from "@/lib/supabase/client";

type Account={code:string;name:string;account_type:string};
type JournalLine={account_code:string;debit:number|string;credit:number|string;accounting_journals?:{status:string}|{status:string}[]};
const SOURCE_TYPE_LABELS:Record<string,string>={STOCK_OPNAME:"Penyesuaian Stok",OWNER_CAPITAL:"Setoran Modal Pemilik",PROFIT_WITHDRAWAL:"Penarikan Laba",STOCK_INPUT:"Penerimaan Stok",SALES:"Penjualan"};
const ACCOUNT_TYPE_LABELS:Record<string,string>={ASSET:"Harta",LIABILITY:"Kewajiban",EQUITY:"Modal",REVENUE:"Pendapatan",EXPENSE:"Beban"};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const tenDayEnd=()=>{const d=new Date();d.setDate(d.getDate()+9);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");};
const FUNDING_ACCOUNTS=[{code:"1200",label:"Kas Modal Pemilik"},{code:"1210",label:"Bank Modal Pemilik"}];
const WITHDRAWAL_ACCOUNTS=[{code:"1200",label:"Kas Modal Pemilik"},{code:"1210",label:"Bank Modal Pemilik"},{code:"1000",label:"Kas Toko"},{code:"1010",label:"Bank Toko"}];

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
 const [capitalDate,setCapitalDate]=useState(today()),[capitalAccount,setCapitalAccount]=useState(""),[capitalAmount,setCapitalAmount]=useState(""),[capitalDescription,setCapitalDescription]=useState("Setoran modal pemilik");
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
  const ok=await run("post_pemilik_capital",{p_date:capitalDate,p_amount:Number(capitalAmount),p_account_code:capitalAccount,p_description:capitalDescription.trim()},"Setoran modal pemilik berhasil dicatat.");
  if(ok){setCapitalAmount("");setCapitalDescription("Setoran modal pemilik");setCapitalAccount("");}
 }
 async function withdraw(){
  if(!withdrawAmount||!withdrawAccount||!withdrawDescription.trim())return;
  const ok=await run("post_profit_withdrawal",{p_date:withdrawDate,p_amount:Number(withdrawAmount),p_description:withdrawDescription.trim(),p_account_code:withdrawAccount},"Penarikan laba berhasil dicatat.");
  if(ok){setWithdrawAmount("");setWithdrawDescription("");setWithdrawAccount("");}
 }
 async function closeBook(){
  await run("close_accounting_period",{p_start:closeStart,p_end:closeEnd},"Periode berhasil ditutup.");
 }
 const displayAccountName=(name:string)=>name.replaceAll("Owner","Pemilik");
 const accountLabel=(code:string)=>displayAccountName(accounts.find(x=>x.code===code)?.name??"");
 return <main className="content accounting-page">
  <p className="page-description">Laporan keuangan dan jurnal hanya dapat dibaca. Seluruh pencatatan dilakukan melalui formulir transaksi di bagian bawah halaman.</p>
  {error&&<p className="error-message" role="alert">{error}</p>}
  {message&&<p className="success-message" role="status">{message}</p>}

  <section className="panel">
   <div className="panel-heading"><div><h2 className="panel-title">Saldo Akun</h2><p className="panel-copy">Saldo dihitung dari jurnal yang sudah dibukukan. Bagian ini hanya untuk membaca data.</p></div></div>
   {loading?<p className="panel-copy">Memuat saldo akun...</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Kode Akun</th><th>Nama Akun</th><th>Kelompok Akun</th><th>Posisi Debet</th><th>Posisi Kredit</th><th>Saldo Bersih</th></tr></thead><tbody>{accounts.map(account=>{const balance=accountBalances[account.code]??0;const debitSide=["ASSET","EXPENSE"].includes(account.account_type);return <tr key={account.code}><td>{account.code}</td><td>{displayAccountName(account.name)}</td><td>{ACCOUNT_TYPE_LABELS[account.account_type]??account.account_type}</td><td>{money(debitSide?Math.max(balance,0):Math.max(-balance,0))}</td><td>{money(debitSide?Math.max(-balance,0):Math.max(balance,0))}</td><td>{money(Math.abs(balance))} {balance<0?"(Kredit)":balance>0?"(Debit)":""}</td></tr>;})}</tbody></table></div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><div><h2 className="panel-title">Ringkasan Laba dan Penarikan</h2><p className="panel-copy">Angka diambil dari transaksi penjualan, tutup buku, dan catatan penarikan yang tersedia.</p></div></div>
   <div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Uraian</th><th>Nilai</th></tr></thead><tbody>
    <tr><td>Omzet</td><td>{money(Number(summary.revenue??0))}</td></tr>
    <tr><td>Harga Pokok Penjualan</td><td>{money(Number(summary.cogs??0))}</td></tr>
    <tr><td>Laba Usaha (Omzet - Harga Pokok)</td><td>{money(Number(summary.operating_profit??0))}</td></tr>
    <tr><td>Penarikan Laba</td><td>{money(Number(summary.withdrawn_profit??0))}</td></tr>
    <tr><td><strong>Laba Tersedia</strong></td><td><strong>{money(Number(summary.available_profit??0))}</strong></td></tr>
   </tbody></table></div>
  </section>

  <section className="panel">
   <div className="panel-heading"><h2 className="panel-title">Riwayat Jurnal</h2></div>
   {journals.length===0?<p className="panel-copy">Belum ada jurnal.</p>:<div className="accounting-journal-list">{journals.map(x=>{const lines=journalLines[x.id]??[];return <article className="accounting-journal-entry" key={x.id}>
    <div className="accounting-journal-scroll">
    <div className="accounting-journal-meta">
     <div><span>Nomor Jurnal</span><strong>{x.journal_number}</strong></div>
     <div><span>Tanggal</span><strong>{x.journal_date}</strong></div>
     <div><span>Keterangan Jurnal</span><strong>{x.description}</strong></div>
     <div><span>Asal Transaksi</span><strong>{SOURCE_TYPE_LABELS[String(x.source_type)]??String(x.source_type??"—")}</strong></div>
     <div><span>Status</span><strong>{x.status==="POSTED"?"Dibukukan":x.status==="DRAFT"?"Draf":x.status==="VOID"?"Dibatalkan":x.status}</strong></div>
    </div>
    <div className="balance-table-wrap"><table className="balance-table accounting-journal-lines"><thead><tr><th>Akun</th><th>Debet</th><th>Kredit</th><th>Keterangan Rincian</th></tr></thead><tbody>{(lines.length?lines:[null]).map((line:any,i:number)=><tr key={x.id+"-line-"+i}><td>{line?<strong>{line.account_code} · {displayAccountName(line.accounting_accounts?.name||accountLabel(line.account_code))}</strong>:"—"}</td><td>{line?money(Number(line.debit)):"—"}</td><td>{line?money(Number(line.credit)):"—"}</td><td>{line?.memo||"—"}</td></tr>)}</tbody></table></div>
    </div>
   </article>;})}</div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><h2 className="panel-title">Riwayat Tutup Buku</h2></div>
   {closebooks.length===0?<p className="panel-copy">Belum ada periode yang ditutup.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Periode</th><th>Omzet</th><th>Harga Pokok</th><th>Beban</th><th>Laba Bersih</th></tr></thead><tbody>{closebooks.map(x=><tr key={x.id}><td>{x.period_start} – {x.period_end}</td><td>{money(Number(x.revenue))}</td><td>{money(Number(x.cogs))}</td><td>{money(Number(x.expenses))}</td><td>{money(Number(x.net_profit))}</td></tr>)}</tbody></table></div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><h2 className="panel-title">Riwayat Penarikan Laba</h2></div>
   {withdrawals.length===0?<p className="panel-copy">Belum ada penarikan laba.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Nominal</th><th>Nomor Jurnal</th></tr></thead><tbody>{withdrawals.map(x=><tr key={x.id}><td>{x.withdrawal_date}</td><td>{x.description}</td><td>{money(Number(x.amount))}</td><td>{x.journal_id??"—"}</td></tr>)}</tbody></table></div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><h2 className="panel-title">Riwayat Beban Operasional</h2></div>
   <p className="panel-copy">Catatan lama ditampilkan sebagai referensi. Pencatatan beban usaha ESA CELL dikelola di luar sistem ini dan tidak ditambahkan melalui formulir pembukuan.</p>
   {expenses.length===0?<p className="panel-copy">Belum ada catatan beban pada database.</p>:<div className="balance-table-wrap"><table className="balance-table"><thead><tr><th>Tanggal</th><th>Kelompok Akun</th><th>Keterangan</th><th>Akun Pembayaran</th><th>Nominal</th></tr></thead><tbody>{expenses.map(x=><tr key={x.id}><td>{x.expense_date}</td><td>{x.category}</td><td>{x.description}</td><td>{x.payment_account}</td><td>{money(Number(x.amount))}</td></tr>)}</tbody></table></div>}
  </section>

  <section className="panel">
   <div className="panel-heading"><div><h2 className="panel-title">Pencatatan Transaksi</h2><p className="panel-copy">Form input ditempatkan setelah seluruh tabel laporan dan riwayat.</p></div></div>
   <section className="panel">
    <h3 className="panel-title">Setoran Modal Pemilik</h3>
    <p className="panel-copy">Menambah saldo kas atau bank pemilik dan menambah akun Modal (3000). Setiap setoran dicatat sebagai jurnal tersendiri.</p>
    <div className="form-grid">
     <label className="field">Tanggal<input type="date" value={capitalDate} onChange={e=>setCapitalDate(e.target.value)}/></label>
     <label className="field">Simpan ke akun<select value={capitalAccount} onChange={e=>setCapitalAccount(e.target.value)}><option value="">Pilih akun tujuan</option>{FUNDING_ACCOUNTS.map(x=><option key={x.code} value={x.code}>{x.label}</option>)}</select></label>
     <label className="field">Nominal (Rp)<input type="number" min="1" value={capitalAmount} onChange={e=>setCapitalAmount(e.target.value)} placeholder="Masukkan nominal"/></label>
     <label className="field">Keterangan<input value={capitalDescription} onChange={e=>setCapitalDescription(e.target.value)} placeholder="Keterangan setoran"/></label>
    </div>
    <button className="primary-button" disabled={saving||!capitalDate||!capitalAccount||!capitalAmount||Number(capitalAmount)<=0||!capitalDescription.trim()} onClick={()=>void postCapital()}>Catat Setoran Modal</button>
   </section>
   <section className="panel">
    <h3 className="panel-title">Penarikan Laba / Dana Penggajian</h3>
    <p className="panel-copy">Penarikan dicatat sebagai pengurang laba melalui akun Penarikan Laba (3200), bukan sebagai beban usaha. Pilih akun kas atau bank sebagai sumber dana.</p>
    <div className="form-grid">
     <label className="field">Tanggal<input type="date" value={withdrawDate} onChange={e=>setWithdrawDate(e.target.value)}/></label>
     <label className="field">Ambil dana dari<select value={withdrawAccount} onChange={e=>setWithdrawAccount(e.target.value)}><option value="">Pilih sumber dana</option>{WITHDRAWAL_ACCOUNTS.map(x=><option key={x.code} value={x.code}>{x.label}</option>)}</select></label>
     <label className="field">Nominal (Rp)<input type="number" min="1" value={withdrawAmount} onChange={e=>setWithdrawAmount(e.target.value)} placeholder="Masukkan nominal"/></label>
     <label className="field">Keterangan<input value={withdrawDescription} onChange={e=>setWithdrawDescription(e.target.value)} placeholder="Contoh: Penarikan laba / penggajian periode 10 hari"/></label>
    </div>
    <button className="primary-button" disabled={saving||!withdrawDate||!withdrawAccount||!withdrawAmount||Number(withdrawAmount)<=0||!withdrawDescription.trim()||Number(withdrawAmount)>Number(summary.available_profit??0)} onClick={()=>void withdraw()}>Catat Penarikan</button>
   </section>
   <section className="panel">
    <h3 className="panel-title">Tutup Buku 10 Hari</h3>
    <p className="panel-copy">Periode paling lama 10 hari kalender dan tidak boleh bertumpang tindih. Proses tutup buku menghitung omzet, harga pokok, dan laba periode; beban usaha tidak ditambahkan.</p>
    <div className="form-grid">
     <label className="field">Mulai<input type="date" value={closeStart} onChange={e=>setCloseStart(e.target.value)}/></label>
     <label className="field">Sampai<input type="date" min={closeStart} value={closeEnd} onChange={e=>setCloseEnd(e.target.value)}/></label>
    </div>
    <button className="primary-button" disabled={saving||!closeStart||!closeEnd||new Date(closeEnd).getTime()-new Date(closeStart).getTime()>9*86400000||closeEnd<closeStart} onClick={()=>void closeBook()}>Tutup Periode</button>
   </section>
  </section>
 </main>;
}
