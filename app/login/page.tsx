"use client";
import {FormEvent,useMemo,useState} from "react";
import {useRouter, useSearchParams} from "next/navigation";
import {createClient} from "@/lib/supabase/client";
export default function LoginPage(){
 const supabase=useMemo(()=>createClient(),[]);const router=useRouter();const search=useSearchParams();
 const[roleId,setRoleId]=useState("");const[password,setPassword]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError("");try{
  const{data,error}=await supabase.functions.invoke("role-login",{body:{role_id:roleId.trim().toUpperCase(),password}});
  if(error)throw new Error(data?.error??"Role ID atau password tidak valid.");
  if(!data?.access_token||!data?.refresh_token)throw new Error(data?.error??"Sesi login tidak diterima.");
  const{error:sessionError}=await supabase.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});
  if(sessionError)throw sessionError;router.replace("/");router.refresh();
 }catch(err){setError(err instanceof Error?err.message:"Login gagal.");}finally{setBusy(false);}}
 return <main className="login-shell"><form className="login-card" onSubmit={submit}>
  <div className="login-brand-mark">E</div><div className="login-brand">ESSACELL</div><div className="login-brand-subtitle">Integrated ERP</div>
  <div className="login-heading"><h1>Masuk ke sistem</h1><p>Gunakan Role ID dan PIN 4 karakter yang sudah dibuat.</p></div>{search.get("created")==="1"&&<p className="success-message" role="status">Akun berhasil dibuat. Silakan login.</p>}
  <label className="field">Role ID<input autoComplete="username" required maxLength={32} value={roleId} onChange={e=>setRoleId(e.target.value.toUpperCase())} placeholder="Contoh: EC-ADMIN01"/></label>
  <label className="field">PIN<input type="password" inputMode="text" autoComplete="current-password" minLength={4} maxLength={4} required value={password} onChange={e=>setPassword(e.target.value.slice(0,4))} placeholder="4 karakter"/></label>
  {error&&<p className="error-message" role="alert">{error}</p>}<button className="primary-button login-submit" disabled={busy||password.length!==4}>{busy?"Memverifikasi...":"Login"}</button>
  <p className="login-footnote">Belum memiliki akun? <a href="/setup">Create Account</a></p>
 </form></main>;
}