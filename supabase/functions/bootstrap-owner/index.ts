import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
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
  const body=await req.json();
  const expectedToken=Deno.env.get("BOOTSTRAP_TOKEN");
  if(!expectedToken||typeof body.bootstrap_token!=="string"||body.bootstrap_token.length<24||body.bootstrap_token!==expectedToken)
   return reply({error:"Kunci aktivasi awal tidak valid."},401);
  const roleId=String(body.role_id??"").trim().toUpperCase();
  const displayName=String(body.display_name??"").trim();
  const pin=body.password;
  if(!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(roleId)||!displayName||displayName.length>80||typeof pin!=="string"||pin.length<8||pin.length>64)
   return reply({error:"Nama, Role ID, atau PIN tidak valid."},400);
  const url=Deno.env.get("SUPABASE_URL");const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!serviceKey)return reply({error:"Konfigurasi server belum lengkap."},500);
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profiles,error:profileCheck}=await admin.from("user_profiles").select("user_id").limit(1);
  if(profileCheck)return reply({error:"Pemeriksaan profil gagal."},500);
  const {data:users,error:userCheck}=await admin.auth.admin.listUsers({page:1,perPage:1});
  if(userCheck)return reply({error:"Pemeriksaan akun gagal."},500);
  if((profiles?.length??0)>0||users.users.length>0)return reply({error:"Akun pertama sudah dibuat. Silakan login."},409);
  const authEmail=`role-${roleId.toLowerCase()}@essacell.internal`;
  const authPassword=await deriveAuthPassword(serviceKey,roleId,pin);
  const {data:created,error:createError}=await admin.auth.admin.createUser({email:authEmail,password:authPassword,email_confirm:true,user_metadata:{role_id:roleId,display_name:displayName},app_metadata:{access_role:"SUPER_ADMIN"},user_metadata:{role_id:roleId,display_name:displayName,password_policy_version:2}});
  if(createError||!created.user){
   const detail=createError?.message??"Unknown Auth error";
   console.error("bootstrap-owner createUser failed:",detail);
   if(createError?.code==="email_exists")return reply({error:"Role ID sudah digunakan. Pilih Role ID lain."},409);
   return reply({error:`Supabase Auth menolak pembuatan akun: ${detail}`},400);
  }
  const {error:insertError}=await admin.from("user_profiles").insert({user_id:created.user.id,role_id:roleId,display_name:displayName,access_role:"SUPER_ADMIN",auth_email:authEmail,is_active:true});
  if(insertError){console.error("bootstrap-owner profile insert failed:",insertError.message);await admin.auth.admin.deleteUser(created.user.id);return reply({error:`Penyimpanan profil gagal: ${insertError.message}. Akun Auth sudah dibatalkan.`},500);}
  return reply({created:true,role_id:roleId,access_role:"SUPER_ADMIN"},201);
 }catch(error){
  console.error("bootstrap-owner unexpected error:",error instanceof Error?error.message:String(error));
  return reply({error:"Permintaan pembuatan akun tidak dapat diproses. Periksa kembali input dan coba lagi."},400);
 }
});