import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...cors, "Content-Type": "application/json" } });
  }

  try {
    const { role_id, password } = await req.json();
    const normalizedRoleId = String(role_id ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(normalizedRoleId) || typeof password !== "string" || password.length < 8 || password.length > 128) {
      return new Response(JSON.stringify({ error: "Role ID atau password tidak valid." }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const auth = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: profile, error: profileError } = await admin
      .from("user_profiles")
      .select("auth_email,is_active")
      .eq("role_id", normalizedRoleId)
      .maybeSingle();

    if (profileError || !profile || !profile.is_active) {
      return new Response(JSON.stringify({ error: "Role ID atau password salah, atau akun tidak aktif." }), { status: 401, headers: { ...cors, "Content-Type": "application/json" } });
    }

    const { data, error } = await auth.auth.signInWithPassword({ email: profile.auth_email, password });
    if (error || !data.session) {
      return new Response(JSON.stringify({ error: "Role ID atau password salah, atau akun tidak aktif." }), { status: 401, headers: { ...cors, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ access_token: data.session.access_token, refresh_token: data.session.refresh_token, expires_at: data.session.expires_at, token_type: data.session.token_type }), {
      status: 200, headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch {
    return new Response(JSON.stringify({ error: "Permintaan login tidak dapat diproses." }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
  }
});
