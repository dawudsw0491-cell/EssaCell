"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function formatJakartaDate(value: Date | null) {
  if (!value || Number.isNaN(value.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(value);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return part("year") + "-" + part("month") + "-" + part("day");
}

export function formatJakartaDateTime(value: Date | null) {
  if (!value || Number.isNaN(value.getTime())) return "Menyinkronkan waktu...";
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "2-digit", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23", timeZone: "Asia/Jakarta"
  }).format(value) + " WIB";
}

export function useSystemClock() {
  const db = useMemo(() => createClient(), []);
  const [systemNow, setSystemNow] = useState<Date | null>(null);

  useEffect(() => {
    let active = true;
    let tick: ReturnType<typeof setInterval> | undefined;
    let resync: ReturnType<typeof setInterval> | undefined;

    async function sync() {
      const receivedAt = Date.now();
      const { data, error } = await db.rpc("get_system_clock");
      if (!active || error || !data) return;
      const serverMs = new Date(data as string).getTime();
      if (!Number.isFinite(serverMs)) return;
      if (tick) clearInterval(tick);
      setSystemNow(new Date(serverMs));
      tick = setInterval(() => {
        if (active) setSystemNow(new Date(serverMs + Date.now() - receivedAt));
      }, 1000);
    }

    void sync();
    resync = setInterval(() => { void sync(); }, 60000);
    return () => {
      active = false;
      if (tick) clearInterval(tick);
      if (resync) clearInterval(resync);
    };
  }, [db]);

  return systemNow;
}
