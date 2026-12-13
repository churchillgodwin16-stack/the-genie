const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store"
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

function parseDate(value: unknown, fallback: Date): string | null {
  if (value === undefined || value === null || value === "") return fallback.toISOString();
  if (typeof value !== "string") return null;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  return parsed.toISOString();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authorization = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/i.test(authorization)) return json({ error: "Authentication required." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey) return json({ error: "Billing administration is not configured." }, 503);

  let userResponse: Response;
  try {
    userResponse = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { "apikey": serviceKey, "Authorization": authorization }
    });
  } catch (_) {
    return json({ error: "Could not verify your account." }, 503);
  }
  if (!userResponse.ok) return json({ error: "Your login could not be verified." }, 401);
  const user = await userResponse.json().catch(() => null);
  if (!user || typeof user.id !== "string") return json({ error: "Your login could not be verified." }, 401);

  const adminUrl = new URL(supabaseUrl + "/rest/v1/genie_billing_admins");
  adminUrl.searchParams.set("select", "role");
  adminUrl.searchParams.set("user_id", "eq." + user.id);
  adminUrl.searchParams.set("is_active", "eq.true");
  adminUrl.searchParams.set("limit", "1");
  const adminResponse = await fetch(adminUrl.toString(), {
    headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey }
  });
  if (!adminResponse.ok) return json({ error: "Could not verify billing administrator access." }, 503);
  const admins = await adminResponse.json().catch(() => []);
  const role = Array.isArray(admins) && admins.length === 1 ? admins[0].role : null;
  if (role !== "owner" && role !== "finance") return json({ error: "You are not authorised to view Genie financial reports." }, 403);

  let input: any = {};
  if (req.method === "POST") {
    try { input = await req.json(); } catch (_) { return json({ error: "Invalid report request." }, 400); }
    if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "Invalid report request." }, 400);
  } else {
    const url = new URL(req.url);
    input.from = url.searchParams.get("from") || undefined;
    input.to = url.searchParams.get("to") || undefined;
  }

  if (input.action === "check_access") return json({ authorized: true, role });

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const from = parseDate(input.from, monthStart);
  const to = parseDate(input.to, now);
  if (!from || !to || new Date(to).getTime() <= new Date(from).getTime()) {
    return json({ error: "The report date range is invalid." }, 400);
  }
  if (new Date(to).getTime() - new Date(from).getTime() > 366 * 24 * 60 * 60 * 1000) {
    return json({ error: "Reports are limited to a 366-day range." }, 400);
  }

  const reportResponse = await fetch(supabaseUrl + "/rest/v1/rpc/genie_billing_admin_summary", {
    method: "POST",
    headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey, "Content-Type": "application/json" },
    body: JSON.stringify({ p_from: from, p_to: to })
  });
  if (!reportResponse.ok) {
    console.error("Billing admin summary RPC failed:", reportResponse.status);
    return json({ error: "The financial report is temporarily unavailable." }, 503);
  }
  const report = await reportResponse.json().catch(() => null);
  if (!report || typeof report !== "object") return json({ error: "The financial report returned invalid data." }, 503);
  return json({ report });
});
