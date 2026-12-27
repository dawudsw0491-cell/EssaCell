"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {createClient} from "@/lib/supabase/client";
import {formatThousandsInput,parseThousandsInput} from "@/lib/number-format";
import {formatJakartaDate,useSystemClock} from "@/lib/use-system-clock";

const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(n);
const formatWib=(value:string)=>new Intl.DateTimeFormat("id-ID",{dateStyle:"medium",timeStyle:"medium",hourCycle:"h23",timeZone:"Asia/Jakarta"}).format(new Date(value));

export default function ModalOwnerPage(){
 const db=useMemo(()=>createClient(),[]);
 const systemDate=formatJakartaDate(useSystemClock());
 const [openingAmount,setOpeningAmount]=useState("");
 const [openingNotes,setOpeningNotes]=useState("");
 const [ownerTransferAmount,setOwnerTransferAmount]=useState("");
 const [ownerTransferDescription,setOwnerTransferDescription]=useState("");
 const ownerTransferDescriptionHistory=useMemo(()=>Array.from(new Set(ownerTransfers.map((row:any)=>String(row.description??"").trim().toLocaleUpperCase("id-ID")).filter(Boolean))),[ownerTransfers]);
 const [ownerTransferBankId,setOwnerTransferBankId]=useState("");
 const [ownerBankAccounts,setOwnerBankAccounts]=useState<any[]>([]);
 const [ownerTransfers,setOwnerTransfers]=useState<any[]>([]);
 const [openingHistory,setOpeningHistory]=useState<any[]>([]);
 const [newBankName,setNewBankName]=useState("");
 const [newBankNumber,setNewBankNumber]=useState("");
 const [newBankHolder,setNewBankHolder]=useState("");
 const [bankDialogOpen,setBankDialogOpen]=useState(false);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [bankSaving,setBankSaving]=useState(false);
 const [notice,setNotice]=useState<{type:"success"|"error";text:string}|null>(null);

 useEffect(()=>{if(!notice)return;const timeout=window.setTimeout(()=>setNotice(null),4000);return()=>window.clearTimeout(timeout);},[notice]);

 const load=useCallback(async()=>{
  setLoading(true);
  const [banks,transfers,journals]=await Promise.all([
   db.from("owner_bank_accounts").select("id,bank_name,account_number,account_holder").eq("is_active",true).order("bank_name"),
   db.from("owner_fund_transfers").select("id,transfer_date,created_at,amount,description,journal_id,owner_bank_accounts(bank_name,account_number,account_holder),accounting_journals(journal_number,journal_date,description)").order("created_at",{ascending:false}).limit(100),
   db.from("accounting_journals").select("id,journal_number,journal_date,created_at,description,source_type,accounting_journal_lines(account_code,debit,credit,memo,accounting_accounts(name))").in("source_type",["OPENING_CAPITAL","OWNER_CAPITAL"]).order("created_at",{ascending:false}).limit(100)
  ]);
  if(banks.error||transfers.error||journals.error)setNotice({type:"error",text:"Riwayat gagal dimuat. Silakan muat ulang halaman."});
  else{setOwnerBankAccounts(banks.data??[]);setOwnerTransfers(transfers.data??[]);setOpeningHistory(journals.data??[]);}
  setLoading(false);
 },[db]);
 useEffect(()=>{void load();},[load]);

 async function saveOpening(){
  if(saving)return;
  setSaving(true);setNotice(null);
  try{
   const {error}=await db.rpc("post_opening_capital_with_notes",{p_amount:parseThousandsInput(openingAmount),p_date:systemDate||null,p_notes:openingNotes.trim()||null});
   if(error)setNotice({type:"error",text:"Saldo modal awal gagal disimpan. Silakan periksa kembali."});
   else{setOpeningAmount("");setOpeningNotes("");setNotice({type:"success",text:"Saldo modal awal berhasil disimpan."});await load();}
  }catch{
   setNotice({type:"error",text:"Saldo modal awal gagal disimpan. Silakan coba kembali."});
  }finally{setSaving(false);}
 }
 async function saveOwnerTransfer(){
  if(saving)return;
  setSaving(true);setNotice(null);
  try{
   const {error}=await db.rpc("post_owner_transfer",{p_date:systemDate,p_amount:parseThousandsInput(ownerTransferAmount),p_owner_bank_account_id:ownerTransferBankId,p_description:ownerTransferDescription.trim()});
   if(error)setNotice({type:"error",text:"Setoran Owner gagal disimpan. Silakan periksa kembali."});
   else{setOwnerTransferAmount("");setOwnerTransferDescription("");setNotice({type:"success",text:"Setoran Owner berhasil disimpan."});await load();}
  }catch{
   setNotice({type:"error",text:"Setoran Owner gagal disimpan. Silakan coba kembali."});
  }finally{setSaving(false);}
 }
 async function saveBank(){
  if(bankSaving)return;
  setBankSaving(true);setNotice(null);
  try{
   const {data,error}=await db.rpc("save_owner_bank_account",{p_bank_name:newBankName.trim(),p_account_number:newBankNumber.trim(),p_account_holder:newBankHolder.trim()});
   if(error)setNotice({type:"error",text:"Rekening Owner gagal disimpan: "+error.message});
   else{
    const {data:rows,error:readError}=await db.from("owner_bank_accounts").select("id,bank_name,account_number,account_holder").eq("is_active",true).order("bank_name");
    if(readError)setNotice({type:"error",text:"Rekening tersimpan, tetapi daftar rekening gagal diperbarui."});
    else{setOwnerBankAccounts(rows??[]);setOwnerTransferBankId(data);setBankDialogOpen(false);setNewBankName("");setNewBankNumber("");setNewBankHolder("");setNotice({type:"success",text:"Rekening Owner berhasil disimpan."});}
   }
  }catch{
   setNotice({type:"error",text:"Rekening Owner gagal disimpan. Silakan coba kembali."});
  }finally{setBankSaving(false);}
 }

 return <main className="content accounting-page" style={{color:"#24364b"}}>
  {notice&&<div role="status" aria-live="polite" style={{position:"fixed",top:20,right:20,zIndex:1500,maxWidth:"min(420px,calc(100vw - 32px))",padding:"13px 18px",borderRadius:10,background:notice.type==="success"?"#e8f7ee":"#fff0f0",border:"1px solid "+(notice.type==="success"?"#a8dfba":"#efb5b5"),color:notice.type==="success"?"#176534":"#a32626",boxShadow:"0 8px 24px rgba(15,35,55,.16)",fontWeight:600}}>{notice.text}</div>}
  <div style={{display:"flex",justifyContent:"flex-end",marginBottom:12}}><Link className="secondary-button" href="/accounting">Kembali ke Accounting</Link></div>
  <section className="panel" style={{background:"#ffffff",color:"#24364b",borderColor:"#d8e2ed",boxShadow:"0 5px 16px rgba(24,59,96,.06)"}}>
   <div className="panel-heading"><div><h2 className="panel-title" style={{color:"#173b60"}}>Saldo Modal Awal</h2><p className="panel-copy" style={{color:"#526b86"}}>Catat saldo awal kas/bank toko satu kali. Nilai ini menjadi saldo awal kas dan dasar pelunasan otomatis utang pembelian unit.</p></div></div>
   <div className="form-grid">
    <label className="field">Tanggal<input type="date" value={systemDate} readOnly aria-readonly="true"/></label>
    <label className="field">Jenis Saldo<select value="1000" onChange={()=>{}}><option value="1000">Kas/Bank Toko</option></select></label>
    <label className="field">Input Saldo (Rp)<input type="text" inputMode="numeric" value={openingAmount} onChange={e=>setOpeningAmount(formatThousandsInput(e.target.value))} placeholder="Masukkan saldo awal"/></label>
    <label className="field">Catatan<input value={openingNotes} onChange={e=>setOpeningNotes(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="Catatan (opsional)"/></label>
   </div>
   <button className="primary-button" style={{marginTop:16}} disabled={saving||!systemDate||!openingAmount||parseThousandsInput(openingAmount)<=0} onClick={()=>void saveOpening()}>Simpan Saldo Awal</button>
   <div style={{marginTop:22}}><h3 className="panel-title" style={{color:"#173b60"}}>Riwayat Saldo Modal Awal</h3><div className="balance-table-wrap"><table className="balance-table" style={{background:"#ffffff",color:"#24364b",textAlign:"center",minWidth:760}}><thead><tr><th style={{textAlign:"center"}}>Nomor Jurnal</th><th style={{textAlign:"center"}}>Tanggal &amp; Waktu</th><th style={{textAlign:"center"}}>Nilai Modal Awal</th><th style={{textAlign:"center"}}>Rincian Akun</th><th style={{textAlign:"center"}}>Keterangan</th></tr></thead><tbody>{loading?<tr><td colSpan={5} style={{textAlign:"center",background:"#ffffff",color:"#24364b"}}>Memuat riwayat...</td></tr>:openingHistory.length===0?<tr><td colSpan={5} style={{textAlign:"center",background:"#ffffff",color:"#24364b"}}>Belum ada pencatatan saldo modal awal.</td></tr>:openingHistory.map((x:any)=>{const lines=x.accounting_journal_lines??[];const cash=lines.find((line:any)=>line.account_code==="1000");const capital=lines.find((line:any)=>line.account_code==="3000");const amount=Number(cash?.debit??capital?.credit??0);return <tr key={x.id}><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",whiteSpace:"nowrap"}}>{x.journal_number}</td><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",whiteSpace:"nowrap"}}>{formatWib(x.created_at)}</td><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",whiteSpace:"nowrap",fontWeight:700}}>{money(amount)}</td><td style={{textAlign:"left",background:"#ffffff",color:"#24364b",lineHeight:1.6,paddingLeft:16}}><div>Debit: {cash?.accounting_accounts?.name??"Kas/Bank Toko"} · {money(Number(cash?.debit??0))}</div><div>Kredit: {capital?.accounting_accounts?.name??"Modal"} · {money(Number(capital?.credit??0))}</div></td><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",whiteSpace:"normal",minWidth:220,lineHeight:1.5}}>{x.description}</td></tr>;})}</tbody></table></div></div>
  </section>
  <section className="panel" style={{background:"#ffffff",color:"#24364b",borderColor:"#d8e2ed",boxShadow:"0 5px 16px rgba(24,59,96,.06)"}}>
   <div className="panel-heading"><div><h2 className="panel-title" style={{color:"#173b60"}}>Setoran Owner</h2><p className="panel-copy" style={{color:"#526b86"}}>Catat penyerahan sebagian laba usaha dari Kas/Bank Toko ke rekening Owner, termasuk untuk kebutuhan penggajian. Transaksi mengurangi saldo laba dan saldo Kas/Bank Toko, bukan akun Modal atau margin penjualan.</p></div></div>
   <div className="form-grid">
    <label className="field">Tanggal<input type="date" value={systemDate} readOnly aria-readonly="true"/></label>
    <label className="field">Tujuan Rekening Owner<div style={{display:"flex",gap:8}}><select style={{flex:1,minWidth:0}} value={ownerTransferBankId} onChange={e=>setOwnerTransferBankId(e.target.value)}><option value="">Pilih rekening Owner</option>{ownerBankAccounts.map((bank:any)=><option key={bank.id} value={bank.id}>{bank.bank_name} · {bank.account_number} · {bank.account_holder}</option>)}</select><button type="button" className="secondary-button" onClick={()=>setBankDialogOpen(true)}>Tambah Rekening</button></div></label>
    <label className="field">Nominal (Rp)<input type="text" inputMode="numeric" value={ownerTransferAmount} onChange={e=>setOwnerTransferAmount(formatThousandsInput(e.target.value))} placeholder="Masukkan nominal"/></label>
    <label className="field">Keterangan<input value={ownerTransferDescription} onChange={e=>setOwnerTransferDescription(e.target.value.toLocaleUpperCase("id-ID"))} list="owner-transfer-description-history" autoComplete="off" placeholder="PILIH RIWAYAT ATAU MASUKKAN KETERANGAN BARU"/><datalist id="owner-transfer-description-history">{ownerTransferDescriptionHistory.map((description:string)=><option key={description} value={description}/>)}</datalist></label>
   </div>
   <button className="primary-button" style={{marginTop:16}} disabled={saving||!systemDate||!ownerTransferBankId||!ownerTransferAmount||parseThousandsInput(ownerTransferAmount)<=0||!ownerTransferDescription.trim()} onClick={()=>void saveOwnerTransfer()}>Simpan Setoran Owner</button>
   <div style={{marginTop:22}}><h3 className="panel-title" style={{color:"#173b60"}}>Riwayat Setoran Owner</h3><div className="balance-table-wrap"><table className="balance-table" style={{background:"#ffffff",color:"#24364b",textAlign:"center",minWidth:980}}><thead><tr><th style={{textAlign:"center"}}>Nomor Jurnal</th><th style={{textAlign:"center"}}>Tanggal Transaksi</th><th style={{textAlign:"center"}}>Tanggal &amp; Waktu Pencatatan</th><th style={{textAlign:"center"}}>Tujuan Rekening</th><th style={{textAlign:"center"}}>Nama Pemilik</th><th style={{textAlign:"center"}}>Keterangan</th><th style={{textAlign:"center"}}>Nominal</th></tr></thead><tbody>{loading?<tr><td colSpan={7} style={{textAlign:"center",background:"#ffffff",color:"#24364b"}}>Memuat riwayat...</td></tr>:ownerTransfers.length===0?<tr><td colSpan={7} style={{textAlign:"center",background:"#ffffff",color:"#24364b"}}>Belum ada setoran Owner.</td></tr>:ownerTransfers.map((x:any)=><tr key={x.id}><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",whiteSpace:"nowrap"}}>{x.accounting_journals?.journal_number??"—"}</td><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",whiteSpace:"nowrap"}}>{x.transfer_date}</td><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",whiteSpace:"nowrap"}}>{formatWib(x.created_at)}</td><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",lineHeight:1.5}}>{x.owner_bank_accounts?.bank_name??"—"}<div>{x.owner_bank_accounts?.account_number??"—"}</div></td><td style={{textAlign:"center",background:"#ffffff",color:"#24364b"}}>{x.owner_bank_accounts?.account_holder??"—"}</td><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",whiteSpace:"normal",minWidth:220,lineHeight:1.5}}>{x.description}</td><td style={{textAlign:"center",background:"#ffffff",color:"#24364b",whiteSpace:"nowrap",fontWeight:700}}>{money(Number(x.amount))}</td></tr>)}</tbody></table></div></div>
  </section>
  {bankDialogOpen&&<div role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setBankDialogOpen(false);}} style={{position:"fixed",inset:0,zIndex:1200,background:"rgba(10,27,48,.48)",display:"grid",placeItems:"center",padding:16}}>
   <section role="dialog" aria-modal="true" aria-labelledby="owner-bank-dialog-title" className="panel" style={{width:"min(520px,100%)",margin:0,background:"#fff",color:"#24364b",borderColor:"#d8e2ed",boxShadow:"0 18px 50px rgba(8,25,48,.28)"}}>
    <div className="panel-heading"><h2 id="owner-bank-dialog-title" className="panel-title" style={{color:"#173b60"}}>Data Rekening Owner</h2><button type="button" className="secondary-button" onClick={()=>setBankDialogOpen(false)}>Tutup</button></div>
    <div className="form-grid"><label className="field">Nama Bank<input value={newBankName} onChange={e=>setNewBankName(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="Contoh: BRI"/></label><label className="field">Nomor Rekening<input inputMode="numeric" value={newBankNumber} onChange={e=>setNewBankNumber(e.target.value.replace(/[^0-9]/g,""))} placeholder="Nomor rekening Owner"/></label><label className="field">Nama Pemilik Rekening<input value={newBankHolder} onChange={e=>setNewBankHolder(e.target.value.toLocaleUpperCase("id-ID"))} placeholder="Sesuai rekening bank"/></label></div>
    <button type="button" className="primary-button" style={{marginTop:16}} disabled={bankSaving||!newBankName.trim()||!newBankNumber.trim()||!newBankHolder.trim()} onClick={()=>void saveBank()}>Simpan Rekening Owner</button>
   </section>
  </div>}
 </main>;
}
