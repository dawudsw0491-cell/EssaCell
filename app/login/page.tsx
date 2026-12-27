"use client";
import {FormEvent,useMemo,useState} from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {createClient} from "@/lib/supabase/client";
export default function LoginPage(){
 const supabase=useMemo(()=>createClient(),[]);const router=useRouter();
 const[roleId,setRoleId]=useState("");const[password,setPassword]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError("");try{
  const{data,error}=await supabase.functions.invoke("role-login",{body:{role_id:roleId.trim().toUpperCase(),password}});
  if(error)throw new Error(data?.error??"ID/nama pengguna atau kata sandi tidak valid.");
  if(!data?.access_token||!data?.refresh_token)throw new Error(data?.error??"Sesi login tidak diterima.");
  const{error:sessionError}=await supabase.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});
  if(sessionError)throw sessionError;router.replace(data.must_change_password?"/ganti-kata-sandi":"/");
 }catch(err){setError(err instanceof Error?err.message:"Login gagal.");}finally{setBusy(false);}}
 return <main className="login-shell"><form className="login-card" onSubmit={submit}>
  <div className="login-brand">ESA CELL</div>
  <div className="login-brand-tagline">Interprise Sistem Workflow</div>
  <label className="field">ID / Nama Pengguna<input autoComplete="username" required maxLength={32} value={roleId} onChange={e=>setRoleId(e.target.value.toUpperCase())} placeholder="Masukkan ID atau nama pengguna"/></label>
  <label className="field">Kata Sandi<input type="password" inputMode="text" autoComplete="current-password" minLength={4} maxLength={64} required value={password} onChange={e=>setPassword(e.target.value.slice(0,64))} placeholder="Masukkan kata sandi"/></label>
  {error&&<p className="error-message" role="alert">{error}</p>}<button className="primary-button login-submit" disabled={busy||password.length<4}>{busy?"Memverifikasi...":"Masuk"}</button>
  <p className="login-footnote">Belum memiliki akun? <Link href="/setup">Buat Akun</Link></p>
  <div className="login-brand-subtitle">Powered by HexaCore</div>
 </form></main>;
}