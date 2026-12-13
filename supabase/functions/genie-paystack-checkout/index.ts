const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" };
function reply(body: unknown, status=200) {
  return new Response(JSON.stringify(body), { status, headers });
}
async function db(url: string, key: string, init: RequestInit={}) {
  return fetch(url, { ...init, headers: {
    apikey: key, Authorization: "Bearer " + key, ...(init.headers || {})
  }});
}
function safeReference() {
  return "genie" + crypto.randomUUID().replaceAll("-", "");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-idempotency-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  }});
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
  const callbackUrl = Deno.env.get("GENIE_PAYMENT_CALLBACK_URL") || "";
  if (!supabaseUrl || !anonKey || !serviceKey || !paystackSecret) {
    return reply({ error: "Payment checkout is not configured." }, 503);
  }

  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return reply({ error: "Sign in is required." }, 401);
  const userResponse = await fetch(supabaseUrl + "/auth/v1/user", {
    headers: { apikey: anonKey, Authorization: authorization }
  });
  if (!userResponse.ok) return reply({ error: "Your session is invalid or expired." }, 401);
  const user = await userResponse.json().catch(() => null);
  if (!user?.id || !user?.email || !user?.email_confirmed_at) return reply({ error: "A verified account email is required for checkout." }, 400);

  let input: any;
  try { input = await req.json(); } catch (_) { return reply({ error: "Invalid JSON body." }, 400); }
  const productCode = typeof input?.product_code === "string" ? input.product_code.trim() : "";
  const idempotencyKey = req.headers.get("X-Idempotency-Key") || input?.idempotency_key;
  if (!/^[a-zA-Z0-9._:-]{12,128}$/.test(idempotencyKey || "") ||
      !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(productCode)) {
    return reply({ error: "A valid product code and idempotency key are required." }, 400);
  }

  const productUrl = new URL(supabaseUrl + "/rest/v1/genie_payment_products");
  productUrl.searchParams.set("select", "id,product_code,order_type,display_name,currency,amount_minor,plan_id,paystack_plan_code,wallet_credit_micro_usd,pass_max_duration_seconds,pass_max_cost_micro_usd,pass_validity_days,is_active");
  productUrl.searchParams.set("product_code", "eq." + productCode);
  productUrl.searchParams.set("is_active", "eq.true");
  productUrl.searchParams.set("limit", "2");
  const productResponse = await db(productUrl.toString(), serviceKey);
  if (!productResponse.ok) return reply({ error: "Could not load the product catalogue." }, 503);
  const products = await productResponse.json().catch(() => []);
  if (!Array.isArray(products) || products.length !== 1) {
    return reply({ error: "This product is unavailable for purchase." }, 404);
  }
  const product = products[0];
  const amount = Number(product.amount_minor);
  if (!Number.isSafeInteger(amount) || amount <= 0 || product.currency !== "NGN") {
    return reply({ error: "This product has an invalid or unsupported checkout configuration." }, 409);
  }
  if (product.order_type === "subscription" && (!product.plan_id || !product.paystack_plan_code)) {
    return reply({ error: "The subscription plan is not configured." }, 409);
  }
  if (product.order_type === "subscription") {
    const planUrl = new URL(supabaseUrl + "/rest/v1/genie_billing_plans");
    planUrl.searchParams.set("select", "id,currency,price_minor_units,is_active");
    planUrl.searchParams.set("id", "eq." + product.plan_id);
    planUrl.searchParams.set("limit", "1");
    const planResponse = await db(planUrl.toString(), serviceKey);
    const plans = planResponse.ok ? await planResponse.json().catch(() => []) : [];
    if (!Array.isArray(plans) || plans.length !== 1 || plans[0].is_active !== true ||
        Number(plans[0].price_minor_units) !== amount ||
        String(plans[0].currency).trim() !== product.currency) {
      return reply({ error: "The subscription price does not match an active Genie plan." }, 409);
    }
    return reply({ error: "Subscription checkout is not open yet; its recurring billing lifecycle is still being completed." }, 409);
  }
  if (product.order_type === "first_look_pass" &&
      (!Number.isInteger(Number(product.pass_max_duration_seconds)) ||
       Number(product.pass_max_duration_seconds) < 30 || Number(product.pass_max_duration_seconds) > 600 ||
       !Number.isSafeInteger(Number(product.pass_max_cost_micro_usd)) ||
       Number(product.pass_max_cost_micro_usd) <= 0 ||
       !Number.isInteger(Number(product.pass_validity_days)) ||
       Number(product.pass_validity_days) < 1 || Number(product.pass_validity_days) > 30)) {
    return reply({ error: "The First Look Pass grant settings are not configured safely." }, 409);
  }
  if (product.order_type === "topup" &&
      (!Number.isSafeInteger(Number(product.wallet_credit_micro_usd)) ||
       Number(product.wallet_credit_micro_usd) <= 0)) {
    return reply({ error: "The wallet credit amount is not configured." }, 409);
  }

  const existingUrl = new URL(supabaseUrl + "/rest/v1/genie_payment_orders");
  existingUrl.searchParams.set("select", "id,status,provider_reference,checkout_url,amount_minor,currency,payment_provider,metadata");
  existingUrl.searchParams.set("user_id", "eq." + user.id);
  existingUrl.searchParams.set("idempotency_key", "eq." + idempotencyKey);
  existingUrl.searchParams.set("limit", "1");
  const existingResponse = await db(existingUrl.toString(), serviceKey);
  if (!existingResponse.ok) return reply({ error: "Could not check your existing checkout." }, 503);
  const existingRows = await existingResponse.json().catch(() => []);
  if (Array.isArray(existingRows) && existingRows.length) {
    const old = existingRows[0];
    if (old.amount_minor !== amount || old.currency.trim() !== product.currency ||
        old.metadata?.product_code !== product.product_code) {
      return reply({ error: "This idempotency key was already used for a different order." }, 409);
    }
    if (old.checkout_url && ["created", "pending"].includes(old.status)) {
      return reply({ checkout_url: old.checkout_url, reference: old.provider_reference, reused: true });
    }
    return reply({ error: "This order already exists and cannot be checked out again.", order_id: old.id, status: old.status }, 409);
  }

  const reference = safeReference();
  const metadata = {
    product_code: product.product_code,
    product_name: product.display_name,
    ...(product.order_type === "first_look_pass" ? {
      pass_max_duration_seconds: product.pass_max_duration_seconds,
      pass_max_cost_micro_usd: product.pass_max_cost_micro_usd,
      pass_validity_days: product.pass_validity_days
    } : {}),
    ...(product.order_type === "topup" ? {
      wallet_credit_micro_usd: product.wallet_credit_micro_usd
    } : {})
  };
  const orderResponse = await db(supabaseUrl + "/rest/v1/genie_payment_orders", serviceKey, {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({
      user_id: user.id,
      order_type: product.order_type,
      plan_id: product.plan_id,
      amount_minor: amount,
      currency: product.currency,
      status: "created",
      payment_provider: "paystack",
      provider_reference: reference,
      idempotency_key: idempotencyKey,
      expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      metadata
    })
  });
  if (!orderResponse.ok) return reply({ error: "Could not create your payment order." }, 503);
  const created = await orderResponse.json().catch(() => []);
  if (!Array.isArray(created) || created.length !== 1) return reply({ error: "Payment order creation was incomplete." }, 503);
  const order = created[0];

  const initializeBody: Record<string, unknown> = {
    email: user.email,
    currency: product.currency,
    reference,
    metadata: { genie_order_id: order.id, product_code: product.product_code }
  };
  if (product.order_type === "subscription") initializeBody.plan = product.paystack_plan_code;
  else initializeBody.amount = amount;
  if (callbackUrl) initializeBody.callback_url = callbackUrl;
  const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: "Bearer " + paystackSecret, "Content-Type": "application/json" },
    body: JSON.stringify(initializeBody)
  });
  const paystack = await paystackResponse.json().catch(() => null);
  if (!paystackResponse.ok || paystack?.status !== true ||
      paystack?.data?.reference !== reference ||
      typeof paystack?.data?.authorization_url !== "string") {
    const failUrl = new URL(supabaseUrl + "/rest/v1/genie_payment_orders");
    failUrl.searchParams.set("id", "eq." + order.id);
    await db(failUrl.toString(), serviceKey, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "failed", updated_at: new Date().toISOString() })
    });
    return reply({ error: "Paystack could not initialize this checkout." }, 502);
  }

  const updateUrl = new URL(supabaseUrl + "/rest/v1/genie_payment_orders");
  updateUrl.searchParams.set("id", "eq." + order.id);
  const updateResponse = await db(updateUrl.toString(), serviceKey, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({
      status: "pending",
      checkout_url: paystack.data.authorization_url,
      updated_at: new Date().toISOString()
    })
  });
  if (!updateResponse.ok) return reply({ error: "Checkout was initialized but could not be saved. Contact support before retrying." }, 503);
  return reply({
    checkout_url: paystack.data.authorization_url,
    reference,
    order_id: order.id,
    amount_minor: amount,
    currency: product.currency
  });
});
