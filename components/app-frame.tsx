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
 const [signedIn,setSignedIn]=useState(false);const [identity,setIdentity]=useState("Belum login");const [signingOut,setSigningOut]=useState(false);
 useEffect(()=>{if(pathname==="/login")return;let active=true;async function load(){const{data}=await supabase.auth.getUser();if(!active)return;setSignedIn(Boolean(data.user));setIdentity(data.user?.user_metadata?.role_id??"Pengguna");}void load();const{data:listener}=supabase.auth.onAuthStateChange((_event,session)=>{if(!active)return;setSignedIn(Boolean(session?.user));setIdentity(session?.user?.user_metadata?.role_id??"Pengguna");});return()=>{active=false;listener.subscription.unsubscribe();};},[pathname,supabase]);
 if(pathname==="/login")return <>{children}</>;
 async function logout(){setSigningOut(true);await supabase.auth.signOut();setSigningOut(false);router.push("/login");router.refresh();}
 return <div className="app-shell"><aside className="sidebar">
  <Link className="brand-lockup" href="/"><span className="brand-mark">E</span><span><span className="brand">ESSACELL</span><span className="brand-subtitle">Integrated ERP</span></span></Link>
  <div className="sidebar-divider"/>
  <nav className="sidebar-nav" aria-label="Navigasi utama">{navGroups.map(group=><div className="nav-group" key={group.label}><div className="nav-label">{group.label}</div>{group.items.map(item=>item.disabled?<span className="nav-item nav-disabled" key={item.href} aria-disabled="true"><span>{item.label}</span><small>Segera</small></span>:<Link className={"nav-item"+(pathname===item.href?" active":"")} href={item.href} key={item.href}><span>{item.label}</span>{pathname===item.href&&<span className="nav-active-dot"/>}</Link>)}</div>)}</nav>
  <div className="sidebar-footer"><span className="sidebar-footer-label">ESSACELL ERP</span><span className="sidebar-footer-copy">Operations workspace</span></div>
 </aside><div className="main-area"><header className="topbar"><div><div className="eyebrow">EssaCell / Workspace</div><strong>{pageTitle(pathname)}</strong></div><div className="topbar-user"><span className="user-identity">{signedIn?identity:"Belum login"}</span>{signedIn?<button className="topbar-action" disabled={signingOut} onClick={()=>void logout()}>{signingOut?"Keluar...":"Logout"}</button>:<Link className="topbar-action" href="/login">Login</Link>}</div></header>{children}</div></div>;
}