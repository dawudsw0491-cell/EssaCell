"use client";

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type NavItem = { label: string; href: string; icon: string; disabled?: boolean };
type NavGroup = { label: string; items: NavItem[] };
type ActivityCategory = "sales" | "inventory" | "opname" | "accounting";
type ActivityNotification = {
  id: string;
  category: ActivityCategory;
  title: string;
  description: string;
  detail: string;
  createdAt: string;
  actorId: string | null;
  sourceId: string | null;
  href: string;
};

const navGroups: NavGroup[] = [
  { label: "Workspace", items: [{ label: "Dashboard", href: "/", icon: "home" }] },
  {
    label: "Inventory",
    items: [
      { label: "Stock Input", href: "/stock-input", icon: "layers" },
      { label: "Stock Balance", href: "/stock-balance", icon: "box" },
      { label: "Stock Opname", href: "/stock-opname", icon: "clipboard" },
      { label: "Retur", href: "/retur", icon: "return" },
    ],
  },
  {
    label: "Finance",
    items: [
      { label: "Sales", href: "/sales", icon: "cart" },
      { label: "Accounting", href: "/accounting", icon: "book" },
    ],
  },
  {
    label: "Pemeliharaan Data",
    items: [
      { label: "Cadangkan Database", href: "/backup", icon: "download" },
      { label: "Reset Database", href: "/database-reset", icon: "refresh" },
    ],
  },
];

function pageTitle(path: string) {
  if (path === "/") return "Dashboard";
  if (path.startsWith("/stock-input")) return "Stock Input";
  if (path.startsWith("/stock-balance")) return "Stock Balance";
  if (path.startsWith("/stock-opname")) return "Stock Opname";
  if (path.startsWith("/retur")) return "Retur";
  if (path.startsWith("/products/")) return "Product Detail";
  if (path.startsWith("/sales")) return "Sales";
  if (path.startsWith("/accounting")) return "Accounting";
  if (path.startsWith("/backup")) return "Cadangkan Database";
  if (path.startsWith("/database-reset")) return "Reset Database";
  return "Workspace";
}

function isNavActive(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
}

let activityAudioContext: AudioContext | null = null;

async function playActivityNotificationSound() {
  try {
    const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    if (!activityAudioContext || activityAudioContext.state === "closed") {
      activityAudioContext = new AudioContextClass();
    }
    const context = activityAudioContext;
    if (context.state !== "running") await context.resume();
    if (context.state !== "running") return;

    const now = context.currentTime;
    const notes = [
      { at: 0, frequency: 659.25, duration: 0.34 },
      { at: 0.28, frequency: 783.99, duration: 0.36 },
      { at: 0.57, frequency: 987.77, duration: 0.42 },
      { at: 0.96, frequency: 659.25, duration: 0.48 },
    ];

    notes.forEach(({ at, frequency, duration }) => {
      const start = now + at;
      const end = start + duration;
      const fundamental = context.createOscillator();
      const harmonic = context.createOscillator();
      const envelope = context.createGain();
      const harmonicEnvelope = context.createGain();

      fundamental.type = "triangle";
      fundamental.frequency.setValueAtTime(frequency, start);
      harmonic.type = "sine";
      harmonic.frequency.setValueAtTime(frequency * 2, start);

      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(0.2, start + 0.025);
      envelope.gain.exponentialRampToValueAtTime(0.0001, end);

      harmonicEnvelope.gain.setValueAtTime(0.0001, start);
      harmonicEnvelope.gain.exponentialRampToValueAtTime(0.045, start + 0.02);
      harmonicEnvelope.gain.exponentialRampToValueAtTime(0.0001, end);

      fundamental.connect(envelope);
      harmonic.connect(harmonicEnvelope);
      envelope.connect(context.destination);
      harmonicEnvelope.connect(context.destination);
      fundamental.start(start);
      harmonic.start(start);
      fundamental.stop(end + 0.02);
      harmonic.stop(end + 0.02);
    });
  } catch { /* Browser audio may be unavailable or blocked. */ }
}
function formatActivityDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Waktu tidak tersedia";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(date);
}

function formatActivityAmount(value: unknown) {
  const amount = Number(value ?? 0);
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function shortReference(value: string | null | undefined) {
  return value ? value.slice(0, 8).toUpperCase() : "—";
}

function formatAuditChanges(beforeValue: unknown, afterValue: unknown) {
  const before = beforeValue && typeof beforeValue === "object" && !Array.isArray(beforeValue)
    ? beforeValue as Record<string, unknown> : {};
  const after = afterValue && typeof afterValue === "object" && !Array.isArray(afterValue)
    ? afterValue as Record<string, unknown> : {};
  const labels: Record<string, string> = {
    status: "Status",
    is_present: "Keberadaan",
    acquisition_cost: "Harga modal",
  };
  const display = (key: string, value: unknown) => {
    if (value === null || value === undefined || value === "") return "—";
    if (typeof value === "boolean") return value ? "Ya" : "Tidak";
    return key === "acquisition_cost" ? formatActivityAmount(value) : String(value);
  };
  const changes = Object.entries(labels)
    .filter(([key]) => Object.prototype.hasOwnProperty.call(before, key) || Object.prototype.hasOwnProperty.call(after, key))
    .filter(([key]) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null))
    .map(([key, label]) => label + ":\\u001f" + display(key, before[key]) + "\\u001f" + display(key, after[key]));
  return changes.length ? changes.join("\n") : "";
}

export default function AppFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const router = useRouter();

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);
  const supabase = useMemo(() => createClient(), []);
  const [authChecked, setAuthChecked] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [identity, setIdentity] = useState("Pengguna");
  const [signingOut, setSigningOut] = useState(false);
  const [notifications, setNotifications] = useState<ActivityNotification[]>([]);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationWrapRef = useRef<HTMLDivElement | null>(null);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState("");
  const [soundEnabled, setSoundEnabled] = useState(false);
  const soundEnabledRef = useRef(false);
  const seenNotificationIdsRef = useRef<Set<string> | null>(null);
  const [selectedNotification, setSelectedNotification] = useState<ActivityNotification | null>(null);
  const selectedNotificationRef = useRef<ActivityNotification | null>(null);
  selectedNotificationRef.current = selectedNotification;

  useEffect(() => {
    if (!selectedNotification && !notificationsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (selectedNotification) setSelectedNotification(null);
      else setNotificationsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedNotification, notificationsOpen]);
  const routeProgressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const identityInitial = (identity.trim().charAt(0) || "P").toUpperCase();
  const unreadCount = notifications.filter((item) => !readNotificationIds.includes(item.id)).length;

  const startRouteProgress = useCallback(() => {
    if (routeProgressTimer.current) clearTimeout(routeProgressTimer.current);
    document.documentElement.classList.add("app-route-loading");
    routeProgressTimer.current = setTimeout(() => {
      document.documentElement.classList.remove("app-route-loading");
    }, 12000);
  }, []);

  useEffect(() => {
    function handleInternalNavigation(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === pathname) return;
      startRouteProgress();
    }
    function handlePopState() { startRouteProgress(); }
    document.addEventListener("click", handleInternalNavigation, true);
    window.addEventListener("popstate", handlePopState);
    return () => {
      document.removeEventListener("click", handleInternalNavigation, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [pathname, startRouteProgress]);

  useEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains("app-route-loading")) return;
    root.classList.add("app-route-complete");
    if (routeProgressTimer.current) clearTimeout(routeProgressTimer.current);
    routeProgressTimer.current = setTimeout(() => {
      root.classList.remove("app-route-loading", "app-route-complete");
    }, 220);
    return () => {
      if (routeProgressTimer.current) clearTimeout(routeProgressTimer.current);
    };
  }, [pathname]);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await supabase.auth.getUser();
      if (!active) return;
      const valid = !error && Boolean(data.user);
      setSignedIn(valid);
      setAuthUserId(data.user?.id ?? null);
      setIdentity(data.user?.user_metadata?.role_id ?? "Pengguna");
      setAuthChecked(true);
      if (!valid && pathnameRef.current !== "/login" && pathnameRef.current !== "/setup") router.replace("/login");
    }

    void load();
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const valid = Boolean(session?.user);
      setSignedIn(valid);
      setAuthUserId(session?.user?.id ?? null);
      setIdentity(session?.user?.user_metadata?.role_id ?? "Pengguna");
      if (!valid && pathname !== "/login" && pathname !== "/setup") router.replace("/login");
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  // Authentication is checked once for the persistent application shell, not on every route.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, supabase]);

  useEffect(() => {
    if (!authUserId || pathname === "/login" || pathname === "/setup") {
      setReadNotificationIds([]);
      return;
    }
    try {
      const stored = window.localStorage.getItem("esa-cell:notifications-read:" + authUserId);
      setReadNotificationIds(stored ? (JSON.parse(stored) as string[]) : []);
    } catch {
      setReadNotificationIds([]);
    }
  }, [authUserId, pathname]);

  const loadNotifications = useCallback(async (announceNew = false) => {
    if (!authUserId || !signedIn) return;
    setNotificationsLoading(true);
    setNotificationsError("");

    const [products, variants, units, sales, invoices, receipts, audits, ledger, opname, closebooks, journals, journalLines, saleItems, salePayments, saleTradeins, receiptItems, opnameLines, customerReturns, supplierReturns, supplierReturnItems, ownerTransfers, cashFlows, unitFunding] = await Promise.all([
      supabase.from("products").select("id,name,brand,category,condition,created_by,created_at,updated_at").order("created_at", { ascending: false }).limit(15),
      supabase.from("product_variants").select("id,product_id,sku,network,ram,rom,color,warranty_type,created_by,created_at").order("created_at", { ascending: false }).limit(15),
      supabase.from("inventory_units").select("id,product_id,variant_id,identifier_type,identifier,acquisition_cost,received_at").order("received_at", { ascending: false }).limit(300),
      supabase.from("sales_transactions").select("id,transaction_number,customer_name,total_amount,total_cost,gross_profit,note,created_by,created_at").order("created_at", { ascending: false }).limit(15),
      supabase.from("sales_invoices").select("id,invoice_number,transaction_id,created_by,created_at").order("created_at", { ascending: false }).limit(15),
      supabase.from("stock_receipts").select("id,receipt_number,source_type,source_name,notes,created_by,received_at,created_at").order("created_at", { ascending: false }).limit(15),
      supabase.from("inventory_unit_audit").select("id,inventory_unit_id,action,reason,before_data,after_data,changed_by,changed_at").order("changed_at", { ascending: false }).limit(15),
      supabase.from("stock_ledger").select("id,inventory_unit_id,quantity,movement_type,direction,source_type,source_id,created_by,occurred_at").in("movement_type", ["RETURN", "STOCK_ADJUSTMENT", "REVERSAL"]).order("occurred_at", { ascending: false }).limit(15),
      supabase.from("stock_opname_sessions").select("id,opname_number,notes,status,expected_units,counted_units,missing_units,created_by,posted_by,created_at,posted_at").order("created_at", { ascending: false }).limit(15),
       supabase.from("accounting_closebooks").select("id,period_start,period_end,revenue,net_profit,closed_by,closed_at").order("closed_at", { ascending: false }).limit(10),
      supabase.from("accounting_journals").select("id,journal_number,source_type,description,created_by,created_at").in("source_type", ["OPENING_CAPITAL", "OWNER_CAPITAL", "UNIT_PURCHASE_PAYABLE_SETTLEMENT"]).order("created_at", { ascending: false }).limit(30),
      supabase.from("accounting_journal_lines").select("journal_id,account_code,debit,credit,memo").in("account_code", ["1000", "2200", "3000"]),
      supabase.from("sales_transaction_items").select("transaction_id,product_name,brand,sku,variant_label,identifier_type,identifier,unit_cost,sale_price,gross_profit").order("created_at", { ascending: false }).limit(300),
      supabase.from("sales_payment_lines").select("transaction_id,method,amount").order("created_at", { ascending: false }).limit(100),
      supabase.from("sales_tradeins").select("transaction_id,inventory_unit_id,trade_in_value,payout_account,created_at").order("created_at", { ascending: false }).limit(100),
      supabase.from("stock_receipt_items").select("receipt_id,product_id,variant_id,identifier_type,identifier,unit_cost").order("created_at", { ascending: false }).limit(300),
      supabase.from("stock_opname_lines").select("session_id,product_id,variant_id,identifier,is_counted").limit(500),
      supabase.from("customer_returns").select("id,return_number,customer_name,return_date,refund_amount,refund_status,reason,created_by,created_at,refunded_at").order("created_at", { ascending: false }).limit(15),
      supabase.from("supplier_returns").select("id,return_number,supplier_name,return_date,total_value,refund_status,notes,created_by,created_at,refunded_at").order("created_at", { ascending: false }).limit(15),
      supabase.from("supplier_return_items").select("supplier_return_id,inventory_unit_id,unit_cost").limit(300),
      supabase.from("owner_fund_transfers").select("id,transfer_date,amount,description,created_by,created_at,journal_id").order("created_at", { ascending: false }).limit(15),
      supabase.from("cash_flow_transactions").select("id,transaction_number,transaction_date,transaction_type,from_account,to_account,amount,description,created_by,created_at,journal_id").order("created_at", { ascending: false }).limit(15),
      supabase.from("inventory_unit_purchase_funding").select("inventory_unit_id,receipt_id,source_type,purchase_cost,paid_amount,outstanding_amount,funding_account_code,settled_at,created_at").order("created_at", { ascending: false }).limit(300),
    ]);

    const responses = [products, variants, units, sales, invoices, receipts, audits, ledger, opname, closebooks, journals, journalLines, saleItems, salePayments, saleTradeins, receiptItems, opnameLines, customerReturns, supplierReturns, supplierReturnItems, ownerTransfers, cashFlows, unitFunding];
    const hasError = responses.some((response) => response.error);
    const events: ActivityNotification[] = [];

    const productRows = (products.data ?? []) as any[];
    const variantRows = (variants.data ?? []) as any[];
    const unitRows = (units.data ?? []) as any[];
    const productsById = new Map(productRows.map((row) => [row.id, row]));
    const variantsById = new Map(variantRows.map((row) => [row.id, row]));

    for (const row of variantRows) {
      const product = productsById.get(row.product_id);
      const productCreatedAt = product ? new Date(product.created_at).getTime() : Number.NaN;
      const variantCreatedAt = new Date(row.created_at).getTime();
      const isInitialVariant = Boolean(product)
        && Number.isFinite(productCreatedAt)
        && Number.isFinite(variantCreatedAt)
        && Math.abs(variantCreatedAt - productCreatedAt) <= 5000;
      const specs = [row.network, row.ram, row.rom, row.color, row.warranty_type].filter(Boolean).join(" · ");
      const relatedUnits = unitRows.filter((unit) =>
        unit.variant_id === row.id
      );
      const unitDetails = relatedUnits.length
        ? relatedUnits.map((unit) => unit.identifier_type + " " + unit.identifier + " · Harga modal " + formatActivityAmount(unit.acquisition_cost)).join("\n")
        : "Detail IMEI/SN dan harga modal tidak tersedia pada sumber aktivitas yang dimuat.";
      events.push({
        id: "product-variant:" + row.id,
        category: "inventory",
        title: isInitialVariant ? "Produk dan SKU dibuat" : "SKU ditambahkan",
        description: (product ? product.brand + " · " + product.name : "Product") + (row.color ? " · " + row.color : ""),
        detail: (specs ? "Spesifikasi variant: " + specs + ".\n\n" : "") + "SKU: " + row.sku + ".\n\nRincian unit fisik:\n" + unitDetails,
        createdAt: row.created_at,
        actorId: row.created_by ?? product?.created_by ?? null,
        sourceId: row.sku ?? row.id,
        href: "/stock-balance",
      });
    }

    for (const row of productRows) {
      const updatedAt = new Date(row.updated_at ?? row.created_at).getTime();
      const createdAt = new Date(row.created_at).getTime();
      const wasUpdated = Number.isFinite(updatedAt) && Number.isFinite(createdAt) && updatedAt - createdAt > 1000;
      if (!wasUpdated) {
        const hasInitialVariant = variantRows.some((variant) => variant.product_id === row.id
          && Math.abs(new Date(variant.created_at).getTime() - createdAt) <= 5000);
        if (hasInitialVariant) continue;
      }
      events.push({
        id: "product:" + row.id + (wasUpdated ? ":updated:" + row.updated_at : ":created"),
        category: "inventory",
        title: wasUpdated ? "Produk diperbarui" : "Produk dibuat",
        description: row.brand + " · " + row.name,
        detail: "Kategori " + row.category + " · kondisi " + row.condition + ".",
        createdAt: wasUpdated ? row.updated_at : row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.id,
        href: "/stock-balance",
      });
    }

    for (const row of (sales.data ?? []) as any[]) {
      const transactionItems = ((saleItems.data ?? []) as any[]).filter((item) => item.transaction_id === row.id);
      events.push({
        id: "sale:" + row.id,
        category: "sales",
        title: "Penjualan berhasil dicatat",
        description: row.transaction_number + (row.customer_name ? " · " + row.customer_name : ""),
        detail: [
          transactionItems.map((item) => [
            "Produk: " + item.product_name,
            "SKU: " + item.sku,
            "Harga jual: " + formatActivityAmount(item.sale_price),
          ].join("\n")).join("\n"),
          ...((saleTradeins.data ?? []) as any[]).filter((tradein) => tradein.transaction_id === row.id).map((tradein) =>
            "Trade-in: " + shortReference(tradein.inventory_unit_id) + " · Nilai taksir " + formatActivityAmount(tradein.trade_in_value) + " · Akun pembayaran " + (tradein.payout_account || "—")
          ),
        ].filter(Boolean).join("\n\n"),
        createdAt: row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.transaction_number ?? row.id,
        href: "/sales",
      });
    }

    for (const row of (invoices.data ?? []) as any[]) {
      events.push({
        id: "invoice:" + row.id,
        category: "sales",
        title: "Invoice diterbitkan",
        description: row.invoice_number,
        detail: [
          "No. Invoice: " + row.invoice_number,
          "Status invoice: Diterbitkan",
        ].join("\n"),
        createdAt: row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.invoice_number ?? row.id,
        href: "/sales",
      });
    }

    for (const row of (receipts.data ?? []) as any[]) {
      events.push({
        id: "receipt:" + row.id,
        category: "inventory",
        title: "Penerimaan stok dicatat",
        description: row.receipt_number + " · " + row.source_name,
        detail: [
          "Nomor penerimaan: " + row.receipt_number,
          "Sumber: " + (({ SUPPLIER: "Supplier", CUSTOMER: "Pelanggan", OWNER: "Pemilik" } as Record<string,string>)[row.source_type] ?? row.source_type) + (row.source_name ? " · " + row.source_name : ""),
          "Tanggal penerimaan: " + formatActivityDate(row.received_at ?? row.created_at),
          "Catatan: " + (row.notes || "—"),
          "Rincian unit diterima:",
          ...((receiptItems.data ?? []) as any[]).filter((item) => item.receipt_id === row.id).map((item, index) => {
            const product = productsById.get(item.product_id);
            const variant = variantsById.get(item.variant_id);
            const specs = variant ? [variant.network, variant.ram, variant.rom, variant.color, variant.warranty_type].filter(Boolean).join(" · ") : "Varian tidak tersedia";
            return (index + 1) + ". " + (product ? product.name : "Produk") + " · " + (variant?.sku ?? "SKU tidak tersedia")
              + "\n   " + specs + "\n   " + item.identifier_type + ": " + item.identifier
              + " · HPP: " + formatActivityAmount(item.unit_cost);
          }),
          "Jumlah unit: " + ((receiptItems.data ?? []) as any[]).filter((item) => item.receipt_id === row.id).length,
        ].join("\n"),
        createdAt: row.received_at ?? row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.receipt_number ?? row.id,
        href: "/stock-balance",
      });
    }

    for (const row of (audits.data ?? []) as any[]) {
      const actionLabels: Record<string, string> = {
        IDENTIFIER_UPDATED: "Identitas unit diperbarui",
        UNIT_VOIDED: "Unit dibatalkan",
        UNIT_MARKED_MISSING: "Unit ditandai tidak ditemukan",
        UNIT_DETAILS_UPDATED: "Detail unit diperbarui",
      };
      const auditedUnit = unitRows.find((unit) => unit.id === row.inventory_unit_id);
      const beforeSnapshot = row.before_data && typeof row.before_data === "object" ? row.before_data as Record<string, unknown> : {};
      const afterSnapshot = row.after_data && typeof row.after_data === "object" ? row.after_data as Record<string, unknown> : {};
      const auditedProductId = String(afterSnapshot.product_id ?? beforeSnapshot.product_id ?? auditedUnit?.product_id ?? "");
      const auditedProduct = auditedProductId ? productsById.get(auditedProductId) : null;
      const changes = formatAuditChanges(row.before_data, row.after_data);
      events.push({
        id: "unit-audit:" + row.id,
        category: "inventory",
        title: actionLabels[row.action] ?? "Perubahan unit inventory",
        description: auditedProduct ? auditedProduct.name : "Unit " + shortReference(row.inventory_unit_id),
        detail: [
          changes,
          row.reason ? "Alasan: " + row.reason : "",
        ].filter(Boolean).join("\n"),
        createdAt: row.changed_at,
        actorId: row.changed_by ?? null,
        sourceId: row.inventory_unit_id ?? row.id,
        href: "/stock-balance",
      });
    }

    for (const row of (ledger.data ?? []) as any[]) {
      if (["SUPPLIER_RETURN", "CUSTOMER_RETURN", "SUPPLIER_RETURN_REFUND", "CUSTOMER_RETURN_REFUND"].includes(row.source_type)) continue;
      const movementLabels: Record<string, string> = {
        RETURN: "Retur",
        STOCK_ADJUSTMENT: "Penyesuaian stok",
        REVERSAL: "Pembatalan pergerakan stok",
      };
      const sourceLabels: Record<string, string> = {
        SUPPLIER_RETURN: "Retur Supplier",
        CUSTOMER_RETURN: "Retur Pelanggan",
        SUPPLIER_RETURN_REFUND: "Pengembalian dana supplier",
        CUSTOMER_RETURN_REFUND: "Pengembalian dana pelanggan",
      };
      events.push({
        id: "ledger:" + row.id,
        category: "inventory",
        title: movementLabels[row.movement_type] ?? "Pergerakan stok",
        description: (sourceLabels[row.source_type] ?? row.source_type) + " · " + (Number(row.direction) > 0 ? "Stok masuk" : "Stok keluar"),
        detail: ["Jenis pergerakan: " + (movementLabels[row.movement_type] ?? row.movement_type), "Arah: " + (Number(row.direction) > 0 ? "Stok masuk" : "Stok keluar"), "Kuantitas: " + row.quantity + " unit", "Identitas unit: " + (row.inventory_unit_id ?? "—"), "Nomor referensi: " + shortReference(row.source_id), "Dicatat pada: Catatan Pergerakan Stok."].join("\n"),
        createdAt: row.occurred_at,
        actorId: row.created_by ?? null,
        sourceId: row.source_id ?? row.id,
        href: "/stock-balance",
      });
    }

    for (const row of (opname.data ?? []) as any[]) {
      events.push({
        id: "opname:" + row.id + ":" + row.status + ":" + (row.posted_at ?? row.created_at),
        category: "opname",
        title: "Aktivitas stock opname",
        description: row.opname_number + " · " + row.status,
        detail: [
          "Nomor sesi: " + row.opname_number,
          "Status: " + row.status,
          "Unit fisik: " + row.expected_units,
          "Ditemukan: " + row.counted_units,
          "Tidak ditemukan: " + row.missing_units,
          "Rincian hasil hitung:",
          ...((opnameLines.data ?? []) as any[]).filter((line) => line.session_id === row.id).map((line, index) => {
            const product = productsById.get(line.product_id);
            const variant = variantsById.get(line.variant_id);
            return (index + 1) + ". " + (product?.name ?? "Produk") + " · " + (variant?.sku ?? "SKU tidak tersedia")
              + " · " + line.identifier + " · " + (line.is_counted ? "Ditemukan" : "Tidak ditemukan");
          }),
        ].join("\n"),
        createdAt: row.posted_at ?? row.created_at,
        actorId: row.posted_by ?? row.created_by ?? null,
        sourceId: row.opname_number ?? row.id,
        href: "/stock-opname",
      });
    }

    for (const row of (closebooks.data ?? []) as any[]) {
      events.push({
        id: "closebook:" + row.id,
        category: "accounting",
        title: "Periode akuntansi ditutup",
        description: row.period_start + " sampai " + row.period_end,
        detail: "Omzet periode " + formatActivityAmount(row.revenue) + " · laba bersih " + formatActivityAmount(row.net_profit) + ".",
        createdAt: row.closed_at,
        actorId: row.closed_by ?? null,
        sourceId: row.id,
        href: "/accounting",
      });
    }

    for (const row of (journals.data ?? []) as any[]) {
      const journalActivity = row.source_type === "OWNER_CAPITAL"
        ? { id: "owner-capital:", title: "Saldo Modal dicatat" }
        : row.source_type === "UNIT_PURCHASE_PAYABLE_SETTLEMENT"
          ? { id: "purchase-payable-settlement:", title: "Pelunasan utang pembelian unit" }
          : { id: "opening-capital:", title: "Modal awal dicatat" };
      const relatedLines = ((journalLines.data ?? []) as any[]).filter((line) => line.journal_id === row.id);
      const cashLine = relatedLines.find((line) => line.account_code === "1000");
      const amount = Number(cashLine?.debit ?? 0) || Number(cashLine?.credit ?? 0);
      const lineMemo = relatedLines.map((line) => line.memo).filter(Boolean).join(" · ");
      events.push({
        id: journalActivity.id + row.id,
        category: "accounting",
        title: journalActivity.title,
        description: formatActivityAmount(amount),
        detail: [
          "Nominal: " + formatActivityAmount(amount),
          "Keterangan: " + (row.description || "—"),
          "Rincian: " + (lineMemo || "—"),
        ].join("\n"),
        createdAt: row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.journal_number ?? row.id,
        href: "/accounting",
      });
    }

    for (const row of (customerReturns.data ?? []) as any[]) {
      events.push({
        id: "customer-return:" + row.id + ":" + (row.refund_status ?? "BELUM_DIKEMBALIKAN") + ":" + (row.refunded_at ?? row.created_at),
        category: "inventory",
        title: "Retur pelanggan dicatat",
        description: row.return_number + (row.customer_name ? " · " + row.customer_name : ""),
        detail: ["Nomor retur: " + row.return_number, "Nilai pengembalian: " + formatActivityAmount(row.refund_amount), "Status pengembalian dana: " + (row.refund_status ?? "—"), "Alasan: " + (row.reason || "—")].join("\n"),
        createdAt: row.refunded_at ?? row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.return_number ?? row.id,
        href: "/retur",
      });
    }

    for (const row of (supplierReturns.data ?? []) as any[]) {
      const items = ((supplierReturnItems.data ?? []) as any[]).filter((item) => item.supplier_return_id === row.id);
      events.push({
        id: "supplier-return:" + row.id + ":" + (row.refund_status ?? "BELUM_DIKEMBALIKAN") + ":" + (row.refunded_at ?? row.created_at),
        category: "inventory",
        title: "Retur supplier dicatat",
        description: row.return_number + " · " + row.supplier_name,
        detail: ["Nomor retur: " + row.return_number, "Nilai retur: " + formatActivityAmount(row.total_value), "Status pengembalian dana: " + (row.refund_status ?? "—"), "Unit dikembalikan: " + items.length, "Catatan: " + (row.notes || "—")].join("\n"),
        createdAt: row.refunded_at ?? row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.return_number ?? row.id,
        href: "/retur",
      });
    }

    for (const row of (ownerTransfers.data ?? []) as any[]) {
      events.push({
        id: "owner-transfer:" + row.id,
        category: "accounting",
        title: "Pemindahan dana ke Owner dicatat",
        description: formatActivityAmount(row.amount),
        detail: ["Tanggal: " + row.transfer_date, "Nominal: " + formatActivityAmount(row.amount), "Keterangan: " + (row.description || "—"), "Jurnal: " + (row.journal_id || "—")].join("\n"),
        createdAt: row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.journal_id ?? row.id,
        href: "/accounting",
      });
    }

    for (const row of (cashFlows.data ?? []) as any[]) {
      events.push({
        id: "cash-flow:" + row.id,
        category: "accounting",
        title: "Perpindahan Kas/Bank dicatat",
        description: formatActivityAmount(row.amount),
        detail: ["Nomor transaksi: " + row.transaction_number, "Jenis: " + row.transaction_type, "Dari akun: " + (row.from_account || "—"), "Ke akun: " + (row.to_account || "—"), "Nominal: " + formatActivityAmount(row.amount), "Keterangan: " + (row.description || "—")].join("\n"),
        createdAt: row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.transaction_number ?? row.id,
        href: "/accounting",
      });
    }

    for (const row of (capitalCommitments.data ?? []) as any[]) {
      events.push({
        id: "capital-commitment:" + row.id,
        category: "accounting",
        title: "Komitmen modal investor dicatat",
        description: row.investor_name + " · " + formatActivityAmount(row.commitment_amount),
        detail: ["Investor: " + row.investor_name, "Nilai komitmen: " + formatActivityAmount(row.commitment_amount), "Status: " + row.status, "Keterangan: " + (row.notes || "—")].join("\n"),
        createdAt: row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.id,
        href: "/accounting",
      });
    }

    for (const row of (capitalRealizations.data ?? []) as any[]) {
      events.push({
        id: "capital-realization:" + row.id,
        category: "accounting",
        title: row.status === "VERIFIED" ? "Realisasi modal investor diverifikasi" : "Realisasi modal investor dicatat",
        description: row.realization_type === "GOODS" ? "Barang · " + formatActivityAmount(row.amount) : formatActivityAmount(row.amount),
        detail: ["Jenis realisasi: " + row.realization_type, "Nominal: " + formatActivityAmount(row.amount), "Status: " + row.status, "Tanggal: " + row.transaction_date, "Keterangan: " + (row.notes || "—")].join("\n"),
        createdAt: row.verified_at ?? row.created_at,
        actorId: row.created_by ?? null,
        sourceId: row.id,
        href: row.realization_type === "GOODS" ? "/stock-balance" : "/accounting",
      });
    }

    events.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const nextIds = new Set(events.map((event) => event.id));
    const previousIds = seenNotificationIdsRef.current;
    if (announceNew && previousIds && soundEnabledRef.current && events.some((event) => !previousIds.has(event.id))) playActivityNotificationSound();
    seenNotificationIdsRef.current = nextIds;
    setNotifications(events.slice(0, 40));
    if (hasError) setNotificationsError("Sebagian sumber aktivitas tidak dapat dimuat. Data yang tersedia tetap ditampilkan.");
    setNotificationsLoading(false);
  }, [authUserId, signedIn, supabase]);

  useEffect(() => {
    if (!authUserId || pathname === "/login" || pathname === "/setup") {
      soundEnabledRef.current = false;
      setSoundEnabled(false);
      seenNotificationIdsRef.current = null;
      return;
    }
    try {
      const enabled = window.localStorage.getItem("esa-cell:notification-sound:" + authUserId) === "true";
      soundEnabledRef.current = enabled;
      setSoundEnabled(enabled);
    } catch {
      soundEnabledRef.current = false;
      setSoundEnabled(false);
    }
  }, [authUserId, pathname]);

  useEffect(() => {
    if (!signedIn || !authUserId || pathname === "/login" || pathname === "/setup") return;
    seenNotificationIdsRef.current = null;
    void loadNotifications();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => void loadNotifications(true), 250);
    };
    const channel = supabase.channel("esa-cell-activity-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "products" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "product_variants" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_units" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "sales_transactions" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "sales_transaction_items" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "sales_payment_lines" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "sales_invoices" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "stock_receipts" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "stock_receipt_items" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_unit_audit" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "stock_ledger" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "stock_opname_sessions" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "stock_opname_lines" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "customer_returns" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "supplier_returns" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "owner_fund_transfers" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "cash_flow_transactions" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "sales_tradeins" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_unit_purchase_funding" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "supplier_return_items" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "accounting_journal_lines" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "accounting_closebooks" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "accounting_journals" }, refresh)
      .subscribe();
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [authUserId, loadNotifications, pathname, signedIn, supabase]);

  useEffect(() => {
    if (!notificationsOpen) return;
    function dismissOnOutsideTap(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !notificationWrapRef.current?.contains(target)) {
        if (selectedNotificationRef.current) {
          setSelectedNotification(null);
          return;
        }
        setNotificationsOpen(false);
      }
    }
    document.addEventListener("pointerdown", dismissOnOutsideTap);
    return () => document.removeEventListener("pointerdown", dismissOnOutsideTap);
  }, [notificationsOpen]);

  function toggleNotificationSound() {
    const next = !soundEnabledRef.current;
    soundEnabledRef.current = next;
    setSoundEnabled(next);
    if (authUserId) { try { window.localStorage.setItem("esa-cell:notification-sound:" + authUserId, String(next)); } catch {} }
    if (next) playActivityNotificationSound();
  }

  function persistReadIds(nextIds: string[]) {
    setReadNotificationIds(nextIds);
    if (!authUserId) return;
    try {
      window.localStorage.setItem("esa-cell:notifications-read:" + authUserId, JSON.stringify(nextIds));
    } catch {
      // Notification read state remains available for the current session.
    }
  }

  function markAllNotificationsRead() {
    persistReadIds(Array.from(new Set([...readNotificationIds, ...notifications.map((item) => item.id)])));
  }

  function openNotification(item: ActivityNotification) {
    if (!readNotificationIds.includes(item.id)) persistReadIds([...readNotificationIds, item.id]);
    setSelectedNotification(item);
  }

  async function logout() {
    if (signingOut) return;
    setSigningOut(true);
    const { error } = await supabase.auth.signOut();
    setSigningOut(false);
    if (!error) {
      router.replace("/login");
    }
  }

  if (pathname === "/login" || pathname === "/setup") return <>{children}</>;
  if (!authChecked || !signedIn) {
    return <div className="app-route-boot" aria-hidden="true"><span /></div>;
  }

  return (
    <div className="app-shell">
      <div className="app-route-progress" aria-hidden="true"><span /></div>
      <aside className="sidebar">
        <Link className="brand-lockup" href="/" aria-label="ESA CELL — Dashboard">
          <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="M8 16.2 24 7l16 9.2v7.1L24 32.5 8 23.3z" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinejoin="round"/><path d="m8 25.2 16 9.2 16-9.2v6.2L24 40.6 8 31.4z" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinejoin="round"/><path d="m8 16.2 8-4.6" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round"/></svg></span>
          <span className="brand-copy">
            <span className="brand">ESA CELL</span>
            <span className="brand-workflow"><span>Interprise</span> <strong>Sistem Workflow</strong></span>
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
                    <span className="nav-item-icon" aria-hidden="true">
                      {item.icon === "home" ? <svg viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>
                      : item.icon === "layers" ? <svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/></svg>
                      : item.icon === "box" ? <svg viewBox="0 0 24 24"><path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8"/></svg>
                      : item.icon === "clipboard" ? <svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8 13l3 3 5-6"/></svg>
                      : item.icon === "return" ? <svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-2"/></svg>
                      : item.icon === "cart" ? <svg viewBox="0 0 24 24"><path d="M2 3h2l2.5 12h12L21 7H5M9 20h.01M17 20h.01"/></svg>
                      : <svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5zM15 3v5h4M8 12h8M8 16h8"/></svg>}
                    </span>
                    <span className="nav-item-label">{item.label}</span>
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
            <strong>{pageTitle(pathname)}</strong>
          </div>
          <div className="topbar-user">
            <div className="topbar-account-group">
            <div className="notification-wrap" ref={notificationWrapRef}>
              <button
                type="button"
                className={"notification-trigger" + (notificationsOpen ? " is-open" : "")}
                aria-label={unreadCount ? "Notifikasi, " + unreadCount + " belum dibaca" : "Notifikasi"}
                aria-expanded={notificationsOpen}
                onClick={() => {
                  setNotificationsOpen((open) => !open);
                  if (!notificationsOpen) void loadNotifications();
                }}
              >
                <svg className="notification-bell" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
                <span>Notifikasi</span>
                {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
              </button>
              {notificationsOpen && (
                <div className="notification-panel" role="dialog" aria-label="Notifikasi aktivitas sistem">
                  <div className="notification-panel-heading">
                    <div>
                      <strong>Aktivitas Sistem</strong>
                      <span>{notifications.length} aktivitas terbaru</span>
                    </div>
                    <button type="button" className="notification-close" aria-label="Tutup notifikasi" onClick={() => setNotificationsOpen(false)}>×</button>
                  </div>
                  <div className="notification-toolbar">
                    <span>{unreadCount} belum dibaca</span>
                    <button type="button" onClick={toggleNotificationSound}>{soundEnabled ? "Matikan suara" : "Aktifkan suara"}</button>
                    <button type="button" onClick={markAllNotificationsRead} disabled={unreadCount === 0}>Tandai semua dibaca</button>
                    <button type="button" onClick={() => void loadNotifications()} disabled={notificationsLoading}>{notificationsLoading ? "Memuat..." : "Muat ulang"}</button>
                  </div>
                  {notificationsError && <p className="notification-error" role="status">{notificationsError}</p>}
                  <div className="notification-list">
                    {notificationsLoading && notifications.length === 0 ? (
                      <p className="notification-empty">Memuat aktivitas...</p>
                    ) : notifications.length === 0 ? (
                      <p className="notification-empty">Belum ada aktivitas yang tercatat.</p>
                    ) : notifications.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        className={"notification-item" + (readNotificationIds.includes(item.id) ? " is-read" : " is-unread")}
                        onClick={() => openNotification(item)}
                      >
                        <span className={"notification-category notification-category-" + item.category}>{item.category === "sales" ? "JUAL" : item.category === "inventory" ? "STOK" : item.category === "opname" ? "OPNAME" : "AKUN"}</span>
                        <span className="notification-item-copy">
                          <strong>{item.title}</strong>
                          <span>{item.description}</span>
                          <small>{formatActivityDate(item.createdAt)}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="notification-panel-footer">Aktivitas diperbarui otomatis melalui koneksi realtime.</div>
                </div>
              )}
            </div>
            <button
              type="button"
              className="user-profile user-profile-logout"
              disabled={signingOut}
              onClick={() => void logout()}
              aria-label={signingOut ? "Sedang keluar" : "Keluar dari akun"}
            >
              <span className="logout-symbol" aria-hidden="true">⏻</span>
              <span>{signingOut ? "Keluar..." : "Keluar"}</span>
            </button>
            </div>
          </div>
        </header>
        {children}
      </div>

      {selectedNotification && (
        <div className="activity-detail-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelectedNotification(null);
        }}>
          <section className="activity-detail-modal" role="dialog" aria-modal="true" aria-labelledby="activity-detail-title">
            <div className="activity-detail-heading">
              <div>
                <span className="eyebrow">DETAIL AKTIVITAS</span>
                <h2 id="activity-detail-title">{selectedNotification.title}</h2>
              </div>
              <button type="button" className="notification-close" aria-label="Tutup detail" onClick={() => setSelectedNotification(null)}>×</button>
            </div>
            <p className="activity-detail-description">{selectedNotification.description}</p>
            <div className="activity-detail-text">
              {selectedNotification.detail.split("\n").filter(Boolean).map((line, index) => {
                const separator = line.indexOf(":");
                const label = separator >= 0 ? line.slice(0, separator).trim() : "";
                const value = separator >= 0 ? line.slice(separator + 1).trim() : line;
                const parts = value.split("\\u001f");
                return label
                  ? <div className="activity-detail-field" key={index}>
                      <span className="activity-detail-label">{label}</span>
                      {parts.length === 3
                        ? <span className="activity-detail-value"><del>{parts[1]}</del><strong>{parts[2]}</strong></span>
                        : <span className="activity-detail-value">{value}</span>}
                    </div>
                  : <div key={index}>{line}</div>;
              })}
            </div>
            <dl className="activity-detail-meta">
              <div><dt>Waktu</dt><dd>{formatActivityDate(selectedNotification.createdAt)}</dd></div>
              <div><dt>Pengguna</dt><dd>{selectedNotification.actorId === authUserId ? (identity.trim() || "Tidak tersedia") : selectedNotification.actorId ? "Peran tidak tersedia" : "Tidak tercatat"}</dd></div>
              <div><dt>Referensi</dt><dd>{selectedNotification.sourceId ?? "—"}</dd></div>
              <div><dt>Kategori</dt><dd>{selectedNotification.category.toUpperCase()}</dd></div>
            </dl>
          </section>
        </div>
      )}
    </div>
  );
}
