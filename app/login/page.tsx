"use client";
import {FormEvent,useMemo,useState} from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import PwaInstallButton from "@/components/pwa-install-button";
import {createClient} from "@/lib/supabase/client";

const PasswordEye=({hidden}:{hidden:boolean})=><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{hidden?<><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 002.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0112 5c5 0 9 4.5 10 7-.4 1.1-1.3 2.4-2.6 3.5"/><path d="M6.2 6.2C3.9 7.6 2.5 9.7 2 12c1 2.5 5 7 10 7 1.1 0 2.1-.2 3-.6"/></>:<><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></>}</svg>;

export default function LoginPage(){
 const supabase=useMemo(()=>createClient(),[]);const router=useRouter();
 const[roleId,setRoleId]=useState("");const[password,setPassword]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");
 const[mustChange,setMustChange]=useState(false);
 const[newPassword,setNewPassword]=useState("");const[confirmPassword,setConfirmPassword]=useState("");
 const[showPassword,setShowPassword]=useState(false);const[showNew,setShowNew]=useState(false);const[showConfirm,setShowConfirm]=useState(false);

 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError("");
  try{
   const{data,error}=await supabase.functions.invoke("role-login",{body:{role_id:roleId.trim().toUpperCase(),password}});
   if(error)throw new Error(data?.error??"ID/nama pengguna atau kata sandi tidak valid.");
   if(!data?.access_token||!data?.refresh_token)throw new Error(data?.error??"Sesi login tidak diterima.");
   const{error:sessionError}=await supabase.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});
   if(sessionError)throw sessionError;
   if(data.must_change_password){setMustChange(true);setError("");}
   else router.replace("/");
  }catch(err){setError(err instanceof Error?err.message:"Login gagal.");}
  finally{setBusy(false);}
 }

 async function updatePassword(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setError("");
  if(newPassword.length<8||newPassword.length>64){setError("Kata sandi baru harus 8–64 karakter.");return;}
  if(newPassword!==confirmPassword){setError("Konfirmasi kata sandi tidak sama.");return;}
  if(password===newPassword){setError("Kata sandi baru harus berbeda dari kata sandi lama.");return;}
  setBusy(true);
  try{
   const{data,error}=await supabase.functions.invoke("change-role-password",{body:{current_password:password,new_password:newPassword}});
   if(error)throw new Error(data?.error??"Penggantian kata sandi gagal.");
   if(!data?.updated)throw new Error(data?.error??"Kata sandi belum berhasil diperbarui.");
   const{error:refreshError}=await supabase.auth.refreshSession();if(refreshError)throw refreshError;
   router.replace("/");
  }catch(err){
   let message=err instanceof Error?err.message:"Penggantian kata sandi gagal.";
   const context=(err as {context?:Response})?.context;
   if(context instanceof Response){try{const payload=await context.clone().json();if(typeof payload?.error==="string")message=payload.error;}catch{}}
   setError(message);
  }finally{setBusy(false);}
 }

 return <main className="login-shell"><div className="login-install-control"><PwaInstallButton /></div><form className="login-card" onSubmit={mustChange?updatePassword:submit}>
  <div className="login-brand"><img src="/icons/erp-mark.svg" alt="" />E.R.P</div>
  <div className="login-brand-tagline">Interprise Sistem Workflow</div>
  {mustChange?<div className="login-heading"><h1>Perbarui Kata Sandi</h1><p>Kata sandi akun lama harus diperbarui menjadi minimal 8 karakter sebelum masuk ke sistem.</p></div>:null}
  {!mustChange?<><label className="field">ID / Nama Pengguna<input autoComplete="username" required maxLength={32} value={roleId} onChange={e=>setRoleId(e.target.value.toUpperCase())} placeholder="Masukkan ID atau nama pengguna"/></label>
  <label className="field">Kata Sandi<span style={{position:"relative",display:"block"}}><input type={showPassword?"text":"password"} inputMode="text" autoComplete="current-password" minLength={4} maxLength={64} required value={password} onChange={e=>setPassword(e.target.value.slice(0,64))} placeholder="Masukkan kata sandi" style={{paddingRight:44}}/><button type="button" aria-label={showPassword?"Sembunyikan kata sandi":"Lihat kata sandi"} onClick={()=>setShowPassword(value=>!value)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",border:0,background:"transparent",padding:6,cursor:"pointer",color:"#52657a"}}><PasswordEye hidden={showPassword}/></button></span></label></>:<>
  <label className="field">Kata sandi saat ini<span style={{position:"relative",display:"block"}}><input type={showPassword?"text":"password"} autoComplete="current-password" required minLength={4} maxLength={64} value={password} onChange={e=>setPassword(e.target.value.slice(0,64))} style={{paddingRight:44}}/><button type="button" aria-label={showPassword?"Sembunyikan kata sandi saat ini":"Lihat kata sandi saat ini"} onClick={()=>setShowPassword(value=>!value)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",border:0,background:"transparent",padding:6,cursor:"pointer",color:"#52657a"}}><PasswordEye hidden={showPassword}/></button></span></label>
  <label className="field">Kata sandi baru<span style={{position:"relative",display:"block"}}><input type={showNew?"text":"password"} autoComplete="new-password" required minLength={8} maxLength={64} value={newPassword} onChange={e=>setNewPassword(e.target.value.slice(0,64))} placeholder="Minimal 8 karakter" style={{paddingRight:44}}/><button type="button" aria-label={showNew?"Sembunyikan kata sandi baru":"Lihat kata sandi baru"} onClick={()=>setShowNew(value=>!value)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",border:0,background:"transparent",padding:6,cursor:"pointer",color:"#52657a"}}><PasswordEye hidden={showNew}/></button></span></label>
  <label className="field">Ulangi kata sandi baru<span style={{position:"relative",display:"block"}}><input type={showConfirm?"text":"password"} autoComplete="new-password" required minLength={8} maxLength={64} value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value.slice(0,64))} placeholder="Ulangi kata sandi baru" style={{paddingRight:44}}/><button type="button" aria-label={showConfirm?"Sembunyikan konfirmasi kata sandi":"Lihat konfirmasi kata sandi"} onClick={()=>setShowConfirm(value=>!value)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",border:0,background:"transparent",padding:6,cursor:"pointer",color:"#52657a"}}><PasswordEye hidden={showConfirm}/></button></span></label>
  </>}
  {error&&<p className="error-message" role="alert">{error}</p>}
  <button className="primary-button login-submit" disabled={busy||(mustChange?(newPassword.length<8||confirmPassword.length<8):(password.length<4))}>{busy?(mustChange?"Memperbarui...":"Memverifikasi..."):(mustChange?"Simpan Kata Sandi Baru":"Masuk")}</button>
  {!mustChange&&<p className="login-footnote">Belum memiliki akun? <Link href="/setup">Buat Akun</Link></p>}
  <div className="login-brand-subtitle">Powered by HexaCore</div>
 </form></main>;
}
