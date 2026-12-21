"use client";
import { ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
const navGroups = [
 {label:"Workspace",items:[{label:"Dashboard",href:"/"}]},
 {label:"Inventory",items:[{label:"Stock Input",href:"/stock-input"},{label:"Stock Balance",href:"/stock-balance",disabled:true},{label:"Purchasing",href:"/purchasing",disabled:true},{label:"Retur",href:"/returns",disabled:true},{label:"Stock Opname",href:"/stock-opname",disabled:true}]},
 {label:"Finance",items:[{label:"Sales",href:"/sales",disabled:true},{label:"Accounting",href:"/accounting",disabled:true}]}
];
function pageTitle(path:string){if(path==="/")return"Dashboard";if(path.startsWith("/stock-input"))return"Stock Input";if(path.startsWith("/stock-balance"))return"Stock Balance";if(path.startsWith("/purchasing"))return"Purchasing";if(path.startsWith("/returns"))return"Retur";if(path.startsWith("/stock-opname"))return"Stock Opname";if(path.startsWith("/sales"))return"Sales";if(path.startsWith("/accounting"))return"Accounting";return"Workspace";}
export default function AppFrame({children}:{children:ReactNode}){
 const pathname=usePathname();const router=useRouter();const supabase=useMemo(()=>createClient(),[]);
 const [authChecked,setAuthChecked]=useState(false);const [signedIn,setSignedIn]=useState(false);const [identity,setIdentity]=useState("Pengguna");const [signingOut,setSigningOut]=useState(false);
 useEffect(()=>{
  if(pathname==="/login"||pathname==="/setup"){setAuthChecked(true);return;}
  let active=true;
  async function load(){const{data,error}=await supabase.auth.getUser();if(!active)return;const valid=!error&&Boolean(data.user);setSignedIn(valid);setIdentity(data.user?.user_metadata?.role_id??"Pengguna");setAuthChecked(true);if(!valid)router.replace("/login");}
  setAuthChecked(false);void load();
  const{data:listener}=supabase.auth.onAuthStateChange((_event,session)=>{if(!active)return;const valid=Boolean(session?.user);setSignedIn(valid);setIdentity(session?.user?.user_metadata?.role_id??"Pengguna");if(!valid)router.replace("/login");});
  return()=>{active=false;listener.subscription.unsubscribe();};
 },[pathname,router,supabase]);
 if(pathname==="/login"||pathname==="/setup")return <>{children}</>;
 if(!authChecked||!signedIn)return <main className="login-shell"><div className="login-card" role="status">Memeriksa akses akun...</div></main>;
 async function logout(){setSigningOut(true);await supabase.auth.signOut();setSigningOut(false);router.replace("/login");router.refresh();}
 return <div className="app-shell"><aside className="sidebar">
  <Link className="brand-lockup" href="/"><span className="brand-mark">E</span><span><span className="brand">ERP KASIR &amp; INVENTORY</span><span className="brand-subtitle">Powered by HexaCore</span></span></Link>
  <div className="sidebar-divider"/>
  <nav className="sidebar-nav" aria-label="Navigasi utama">{navGroups.map(group=><div className="nav-group" key={group.label}><div className="nav-label">{group.label}</div>{group.items.map(item=>item.disabled?<span className="nav-item nav-disabled" key={item.href} aria-disabled="true"><span>{item.label}</span><small>Segera</small></span>:<Link className={"nav-item"+(pathname===item.href?" active":"")} href={item.href} key={item.href}><span>{item.label}</span>{pathname===item.href&&<span className="nav-active-dot"/>}</Link>)}</div>)}</nav>
  <div className="sidebar-footer"><span className="sidebar-footer-label">ERP KASIR &amp; INVENTORY</span><span className="sidebar-footer-copy">Powered by HexaCore</span></div>
 </aside><div className="main-area"><header className="topbar"><div><div className="eyebrow">EssaCell / Workspace</div><strong>{pageTitle(pathname)}</strong></div><div className="topbar-user"><span className="user-identity">{identity}</span><button className="topbar-action" disabled={signingOut} onClick={()=>void logout()}>{signingOut?"Keluar...":"Logout"}</button></div></header>{children}</div></div>;
}