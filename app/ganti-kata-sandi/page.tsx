"use client";
import {FormEvent,useMemo,useState} from "react";
import {useRouter} from "next/navigation";
import {createClient} from "@/lib/supabase/client";


const PasswordEye=({hidden}:{hidden:boolean})=><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{hidden?<><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 002.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0112 5c5 0 9 4.5 10 7-.4 1.1-1.3 2.4-2.6 3.5"/><path d="M6.2 6.2C3.9 7.6 2.5 9.7 2 12c1 2.5 5 7 10 7 1.1 0 2.1-.2 3-.6"/></>:<><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></>}</svg>;

export default function ChangePasswordPage(){
 const supabase=useMemo(()=>createClient(),[]);
 const router=useRouter();
 const[currentPassword,setCurrentPassword]=useState("");
 const[newPassword,setNewPassword]=useState("");
 const[confirmPassword,setConfirmPassword]=useState("");
 const[busy,setBusy]=useState(false);
 const[error,setError]=useState("");
 const[success,setSuccess]=useState("");
 const[showCurrent,setShowCurrent]=useState(false);
 const[showNew,setShowNew]=useState(false);
 const[showConfirm,setShowConfirm]=useState(false);

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setError("");setSuccess("");
  if(newPassword.length<8||newPassword.length>64){setError("Kata sandi baru harus 8–64 karakter.");return;}
  if(newPassword!==confirmPassword){setError("Konfirmasi kata sandi tidak sama.");return;}
  if(currentPassword===newPassword){setError("Kata sandi baru harus berbeda dari kata sandi lama.");return;}
  setBusy(true);
  try{
   const {data,error:invokeError}=await supabase.functions.invoke("change-role-password",{body:{current_password:currentPassword,new_password:newPassword}});
   if(invokeError)throw new Error(data?.error??"Penggantian kata sandi gagal.");
   if(!data?.updated)throw new Error(data?.error??"Kata sandi belum berhasil diperbarui.");
   const {error:refreshError}=await supabase.auth.refreshSession();
   if(refreshError)throw refreshError;
   setSuccess("Kata sandi berhasil diperbarui. Mengalihkan ke Dashboard...");
   window.setTimeout(()=>router.replace("/"),700);
  }catch(err){
   let message=err instanceof Error?err.message:"Penggantian kata sandi gagal.";
   const context=(err as {context?:Response})?.context;
   if(context instanceof Response){try{const payload=await context.clone().json();if(typeof payload?.error==="string")message=payload.error;}catch{}}
   setError(message);
  }finally{setBusy(false);}
 }

 return <main className="login-shell"><form className="login-card" onSubmit={submit}>
  <div className="login-brand">ESA CELL</div>
  <div className="login-brand-subtitle">Powered by HexaCore</div>
  <div className="login-heading"><h1>Perbarui Kata Sandi</h1><p>Kata sandi baru wajib terdiri dari 8 sampai 64 karakter. Masukkan kata sandi lama untuk memverifikasi akun.</p></div>
  <label className="field">Kata sandi saat ini<span style={{position:"relative",display:"block"}}><input type={showCurrent?"text":"password"} autoComplete="current-password" required minLength={4} maxLength={64} value={currentPassword} onChange={event=>setCurrentPassword(event.target.value.slice(0,64))} placeholder="Masukkan kata sandi saat ini" style={{paddingRight:44}}/><button type="button" aria-label={showCurrent?"Sembunyikan kata sandi saat ini":"Lihat kata sandi saat ini"} onClick={()=>setShowCurrent(value=>!value)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",border:0,background:"transparent",padding:6,cursor:"pointer",color:"#52657a"}}><PasswordEye hidden={showCurrent}/></button></span></label>
  <label className="field">Kata sandi baru<span style={{position:"relative",display:"block"}}><input type={showNew?"text":"password"} autoComplete="new-password" required minLength={8} maxLength={64} value={newPassword} onChange={event=>setNewPassword(event.target.value.slice(0,64))} placeholder="Minimal 8 karakter" style={{paddingRight:44}}/><button type="button" aria-label={showNew?"Sembunyikan kata sandi baru":"Lihat kata sandi baru"} onClick={()=>setShowNew(value=>!value)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",border:0,background:"transparent",padding:6,cursor:"pointer",color:"#52657a"}}><PasswordEye hidden={showNew}/></button></span></label>
  <label className="field">Ulangi kata sandi baru<span style={{position:"relative",display:"block"}}><input type={showConfirm?"text":"password"} autoComplete="new-password" required minLength={8} maxLength={64} value={confirmPassword} onChange={event=>setConfirmPassword(event.target.value.slice(0,64))} placeholder="Ulangi kata sandi baru" style={{paddingRight:44}}/><button type="button" aria-label={showConfirm?"Sembunyikan konfirmasi kata sandi":"Lihat konfirmasi kata sandi"} onClick={()=>setShowConfirm(value=>!value)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",border:0,background:"transparent",padding:6,cursor:"pointer",color:"#52657a"}}><PasswordEye hidden={showConfirm}/></button></span></label>
  {error&&<p className="error-message" role="alert">{error}</p>}
  {success&&<p className="success-message" role="status">{success}</p>}
  <button className="primary-button login-submit" disabled={busy||currentPassword.length<4||newPassword.length<8||confirmPassword.length<8}>{busy?"Memperbarui...":"Simpan Kata Sandi Baru"}</button>
 </form></main>;
}