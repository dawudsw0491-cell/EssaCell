import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:Record<string,unknown>,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
async function deriveAuthPassword(serviceKey:string,roleId:string,pin:string):Promise<string>{
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(serviceKey),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signature=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(`essacell-role-auth:v1:${roleId}:${pin}`));
 return Array.from(new Uint8Array(signature),b=>b.toString(16).padStart(2,"0")).join("");
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 try{
  const {role_id,password:pin}=await req.json();const roleId=String(role_id??"").trim().toUpperCase();
  if(!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(roleId)||typeof pin!=="string"||(pin.length!==4&& (pin.length<8||pin.length>64)))return reply({error:"Role ID atau PIN tidak valid."},400);
  const url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anonKey=Deno.env.get("SUPABASE_ANON_KEY");
  if(!url||!serviceKey||!anonKey)return reply({error:"Konfigurasi autentikasi server belum lengkap."},500);
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const auth=createClient(url,anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile,error:profileError}=await admin.from("user_profiles").select("user_id,auth_email,is_active").eq("role_id",roleId).maybeSingle();
  if(profileError||!profile||!profile.is_active)return reply({error:"Role ID atau PIN salah, atau akun tidak aktif."},401);
  const {data:authUser,error:authUserError}=await admin.auth.admin.getUserById(profile.user_id);\n  if(authUserError||!authUser?.user)return reply({error:"Role ID atau kata sandi salah, atau akun tidak aktif."},401);\n  const policyVersion=Number(authUser.user.app_metadata?.password_policy_version??0);\n  if(policyVersion>=2&&pin.length<8)return reply({error:"Kata sandi minimal 8 karakter."},401);\n  const authPassword=await deriveAuthPassword(serviceKey,roleId,pin);
  const {data,error}=await auth.auth.signInWithPassword({email:profile.auth_email,password:authPassword});
  if(error||!data.session)return reply({error:"Role ID atau PIN salah, atau akun tidak aktif."},401);
  return reply({access_token:data.session.access_token,refresh_token:data.session.refresh_token,expires_at:data.session.expires_at,token_type:data.session.token_type,must_change_password:policyVersion<2});
 }catch(error){console.error("role-login failed:",error instanceof Error?error.message:String(error));return reply({error:"Permintaan login tidak dapat diproses."},400);}
});