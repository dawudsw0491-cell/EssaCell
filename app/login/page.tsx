"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [mode,setMode]=useState<"login"|"signup">("login");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");

  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      if(mode==="login") {
        const {error}=await supabase.auth.signInWithPassword({email,password});
        if(error) throw error;
        router.push("/stock-input"); router.refresh();
      } else {
        const {data,error}=await supabase.auth.signUp({email,password});
        if(error) throw error;
        if(data.session) { router.push("/stock-input"); router.refresh(); }
        else setMessage("Pendaftaran diterima. Periksa email untuk konfirmasi sebelum login.");
      }
    } catch(err) { setError(err instanceof Error?err.message:"Autentikasi gagal."); }
    finally { setBusy(false); }
  }

  return <main className="login-shell"><form className="login-card" onSubmit={submit}>
    <div className="brand">ESSACELL</div><div className="brand-subtitle">Integrated ERP</div>
    <h1>{mode==="login"?"Masuk ke EssaCell":"Buat akun EssaCell"}</h1>
    <label className="field">Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} /></label>
    <label className="field">Password<input type="password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} /></label>
    {error&&<p className="error-message">{error}</p>}{message&&<p className="success-message">{message}</p>}
    <button className="primary-button" disabled={busy}>{busy?"Memproses...":mode==="login"?"Masuk":"Daftar"}</button>
    <button className="link-button" type="button" onClick={()=>{setMode(mode==="login"?"signup":"login");setError("");setMessage("");}}>{mode==="login"?"Belum punya akun? Daftar":"Sudah punya akun? Masuk"}</button>
  </form></main>;
}
