import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:Record<string,unknown>,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
async function deriveAuthPassword(serviceKey:string,roleId:string,password:string):Promise<string>{
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(serviceKey),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signature=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(`essacell-role-auth:v1:${roleId}:${password}`));
 return Array.from(new Uint8Array(signature),b=>b.toString(16).padStart(2,"0")).join("");
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 try{
  const authorization=req.headers.get("Authorization")??"";
  const token=authorization.startsWith("Bearer ")?authorization.slice(7):"";
  if(!token)return reply({error:"Sesi login tidak ditemukan. Silakan login kembali."},401);
  const {current_password:currentPassword,new_password:newPassword}=await req.json();
  if(typeof currentPassword!=="string"||(currentPassword.length!==4&&(currentPassword.length<8||currentPassword.length>64)))return reply({error:"Kata sandi saat ini tidak valid."},400);
  if(typeof newPassword!=="string"||newPassword.length<8||newPassword.length>64)return reply({error:"Kata sandi baru harus 8–64 karakter."},400);
  if(currentPassword===newPassword)return reply({error:"Kata sandi baru harus berbeda dari kata sandi lama."},400);
  const url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anonKey=Deno.env.get("SUPABASE_ANON_KEY");
  if(!url||!serviceKey||!anonKey)return reply({error:"Konfigurasi autentikasi server belum lengkap."},500);
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const auth=createClient(url,anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
  
  const {data:identity,error:identityError}=await auth.auth.getUser(token);
  if(identityError||!identity.user)return reply({error:"Sesi login tidak valid. Silakan login kembali."},401);
  const {data:profile,error:profileError}=await admin.from("user_profiles").select("role_id,auth_email,is_active").eq("user_id",identity.user.id).maybeSingle();
  if(profileError||!profile||!profile.is_active)return reply({error:"Akun tidak aktif atau profil tidak ditemukan."},403);
  const oldAuthPassword=await deriveAuthPassword(serviceKey,profile.role_id,currentPassword);
  const {error:verifyError}=await auth.auth.signInWithPassword({email:profile.auth_email,password:oldAuthPassword});
  if(verifyError)return reply({error:"Kata sandi saat ini tidak sesuai."},401);
  const nextAuthPassword=await deriveAuthPassword(serviceKey,profile.role_id,newPassword);
  const passwordResponse=await fetch(`${url}/auth/v1/user`,{method:"PUT",headers:{apikey:anonKey,Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({password:nextAuthPassword})});
  if(!passwordResponse.ok){console.error("change-role-password password update failed:",await passwordResponse.text());return reply({error:"Supabase Auth gagal memperbarui kata sandi."},400);}
  const appMetadata={...(identity.user.app_metadata??{}),password_policy_version:2};
  const {error:updateError}=await admin.auth.admin.updateUserById(identity.user.id,{app_metadata:appMetadata});
  if(updateError){console.error("change-role-password policy marker update failed:",updateError.message);return reply({error:"Kata sandi berubah, tetapi penanda kebijakan belum tersimpan. Hubungi administrator."},500);}
  return reply({updated:true},200);
 }catch(error){
  console.error("change-role-password failed:",error instanceof Error?error.message:String(error));
  return reply({error:"Permintaan penggantian kata sandi tidak dapat diproses."},400);
 }
});