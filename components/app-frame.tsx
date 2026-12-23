"use client";

import { ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type NavItem = { label: string; href: string; disabled?: boolean };
type NavGroup = { label: string; items: NavItem[] };

const navGroups: NavGroup[] = [
  { label: "Workspace", items: [{ label: "Dashboard", href: "/" }] },
  {
    label: "Inventory",
    items: [
      { label: "Stock Input", href: "/stock-input" },
      { label: "Stock Balance", href: "/stock-balance" },
      { label: "Stock Opname", href: "/stock-opname" },
    ],
  },
  {
    label: "Finance",
    items: [
      { label: "Sales", href: "/sales" },
      { label: "Accounting", href: "/accounting" },
    ],
  },
];

function pageTitle(path: string) {
  if (path === "/") return "Dashboard";
  if (path.startsWith("/stock-input")) return "Stock Input";
  if (path.startsWith("/stock-balance")) return "Stock Balance";
  if (path.startsWith("/stock-opname")) return "Stock Opname";
  if (path.startsWith("/sales")) return "Sales";
  if (path.startsWith("/accounting")) return "Accounting";
  return "Workspace";
}

function isNavActive(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
}

export default function AppFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [authChecked, setAuthChecked] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [identity, setIdentity] = useState("Pengguna");
  const [signingOut, setSigningOut] = useState(false);
  const identityInitial = (identity.trim().charAt(0) || "P").toUpperCase();

  useEffect(() => {
    if (pathname === "/login" || pathname === "/setup") {
      setAuthChecked(true);
      return;
    }

    let active = true;

    async function load() {
      const { data, error } = await supabase.auth.getUser();
      if (!active) return;
      const valid = !error && Boolean(data.user);
      setSignedIn(valid);
      setIdentity(data.user?.user_metadata?.role_id ?? "Pengguna");
      setAuthChecked(true);
      if (!valid) router.replace("/login");
    }

    setAuthChecked(false);
    void load();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const valid = Boolean(session?.user);
      setSignedIn(valid);
      setIdentity(session?.user?.user_metadata?.role_id ?? "Pengguna");
      if (!valid) router.replace("/login");
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [pathname, router, supabase]);

  if (pathname === "/login" || pathname === "/setup") return <>{children}</>;
  if (!authChecked || !signedIn) {
    return (
      <main className="login-shell">
        <div className="login-card" role="status">Memeriksa akses akun...</div>
      </main>
    );
  }

  async function logout() {
    if (signingOut) return;
    setSigningOut(true);
    const { error } = await supabase.auth.signOut();
    setSigningOut(false);
    if (!error) {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand-lockup" href="/" aria-label="ESA CELL — Dashboard">
          <span className="brand-mark">E</span>
          <span className="brand-copy">
            <span className="brand">ESA CELL</span>
            <span className="brand-subtitle">Powered by HexaCore</span>
          </span>
        </Link>
        <div className="sidebar-divider" />
        <nav className="sidebar-nav" aria-label="Navigasi utama">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-label">{group.label}</div>
              {group.items.map((item) =>
                item.disabled ? (
                  <span className="nav-item nav-disabled" key={item.href} aria-disabled="true">
                    <span>{item.label}</span><small>Segera</small>
                  </span>
                ) : (
                  <Link
                    className={"nav-item" + (isNavActive(pathname, item.href) ? " active" : "")}
                    href={item.href}
                    key={item.href}
                    aria-current={isNavActive(pathname, item.href) ? "page" : undefined}
                  >
                    <span>{item.label}</span>
                    {isNavActive(pathname, item.href) && <span className="nav-active-dot" aria-hidden="true" />}
                  </Link>
                )
              )}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="sidebar-footer-label">ESA CELL</span>
          <span className="sidebar-footer-copy">Powered by HexaCore</span>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-heading">
            <div className="eyebrow">
              <span>ESA CELL</span>
              <span className="topbar-breadcrumb-separator" aria-hidden="true">/</span>
              <span>Workspace</span>
            </div>
            <strong>{pageTitle(pathname)}</strong>
          </div>
          <div className="topbar-user">
            <div className="user-profile" aria-label={"Pengguna aktif: " + identity}>
              <span className="user-avatar" aria-hidden="true">{identityInitial}</span>
              <span className="user-profile-copy">
                <span className="user-profile-caption">AKUN AKTIF</span>
                <span className="user-identity">{identity}</span>
              </span>
            </div>
            <button className="topbar-action" disabled={signingOut} onClick={() => void logout()}>
              <span className="logout-symbol" aria-hidden="true">↗</span>
              {signingOut ? "Keluar..." : "Keluar"}
            </button>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
