const corsHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store"
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function safeEqualHex(expected: string, received: string): boolean {
  if (!/^[0-9a-f]{128}$/i.test(received) || expected.length !== received.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ received.toLowerCase().charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha512(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyPaystackWebhookSignature(
  rawBody: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000)
): Promise<boolean> {
  if (!header || !secret.startsWith("whsec_")) return false;
  const fields = new Map<string, string[]>();
  for (const part of header.split(",")) {
    const index = part.indexOf("=");
    if (index < 1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    fields.set(key, [...(fields.get(key) || []), value]);
  }
  const timestamp = Number(fields.get("t")?.[0]);
  if (!Number.isInteger(timestamp) || Math.abs(nowSeconds - timestamp) > 300) return false;
  const signatures = fields.get("v1") || [];
  if (!signatures.length) return false;
  const expected = await hmacSha512(secret, timestamp + "." + rawBody);
  return signatures.some(value => {
    const colon = value.indexOf(":");
    const supplied = colon >= 0 ? value.slice(colon + 1) : value;
    return safeEqualHex(expected, supplied);
  });
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

async function rest(
  url: string, serviceKey: string, init: RequestInit = {}
): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: {
      "apikey": serviceKey,
      "Authorization": "Bearer " + serviceKey,
      ...(init.headers || {})
    }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
  const webhookSecret = Deno.env.get("PAYSTACK_WEBHOOK_SECRET") || "";
  if (!supabaseUrl || !serviceKey || !paystackSecret || !webhookSecret) {
    return json({ error: "Paystack webhook is not configured." }, 503);
  }

  const rawBody = await req.text();
  if (rawBody.length > 256_000) return json({ error: "Payload too large." }, 413);
  const signatureValid = await verifyPaystackWebhookSignature(
    rawBody, req.headers.get("Paystack-Signature"), webhookSecret
  );
  if (!signatureValid) return json({ error: "Invalid webhook signature." }, 401);

  let payload: any;
  try { payload = JSON.parse(rawBody); } catch (_) { return json({ error: "Invalid JSON payload." }, 400); }
  if (!payload || typeof payload.event !== "string" || !payload.data || typeof payload.data !== "object") {
    return json({ error: "Invalid Paystack event." }, 400);
  }

  const eventName = payload.event;
  const data = payload.data;
  if (eventName !== "charge.success" && eventName !== "refund.processed") {
    return json({ received: true, ignored: true });
  }

  const reference = eventName === "charge.success"
    ? data.reference
    : (data.transaction?.reference || data.reference);
  const providerObjectId = data.id;
  if (typeof reference !== "string" || !reference || (typeof providerObjectId !== "string" && typeof providerObjectId !== "number")) {
    return json({ error: "Event is missing its payment reference or provider ID." }, 400);
  }

  const orderUrl = new URL(supabaseUrl + "/rest/v1/genie_payment_orders");
  orderUrl.searchParams.set("select", "id,user_id,order_type,amount_minor,currency,status,payment_provider,provider_reference,metadata");
  orderUrl.searchParams.set("payment_provider", "eq.paystack");
  orderUrl.searchParams.set("provider_reference", "eq." + reference);
  orderUrl.searchParams.set("limit", "2");
  const orderResponse = await rest(orderUrl.toString(), serviceKey);
  if (!orderResponse.ok) return json({ error: "Could not load payment order." }, 503);
  const orders = await orderResponse.json().catch(() => []);
  if (!Array.isArray(orders) || orders.length !== 1) {
    return json({ error: "Payment order was not found or is ambiguous." }, 404);
  }
  const order = orders[0];

  let verifiedAt: string | null = null;
  let amountMinor = Number(data.amount);
  let currency = String(data.currency || "").toUpperCase();
  let eventType = eventName === "charge.success" ? "payment_succeeded" : "refund_succeeded";
  let eventStatus = eventName === "charge.success" ? "succeeded" : String(data.status || "").toLowerCase();

  if (eventName === "charge.success") {
    const verifyResponse = await fetch(
      "https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference),
      { headers: { "Authorization": "Bearer " + paystackSecret } }
    );
    if (!verifyResponse.ok) return json({ error: "Paystack transaction verification failed." }, 503);
    const verification = await verifyResponse.json().catch(() => null);
    const paid = verification?.status === true ? verification.data : null;
    if (!paid || paid.status !== "success" || paid.reference !== reference ||
        Number(paid.amount) !== Number(order.amount_minor) ||
        String(paid.currency || "").toUpperCase() !== String(order.currency).trim().toUpperCase()) {
      return json({ error: "Verified payment does not match the stored order." }, 409);
    }
    amountMinor = Number(paid.amount);
    currency = String(paid.currency).toUpperCase();
    eventStatus = "succeeded";
    eventType = order.order_type === "first_look_pass"
      ? "first_look_pass_payment_succeeded" : "payment_succeeded";
    verifiedAt = new Date().toISOString();
  } else {
    if (eventStatus !== "processed" || !Number.isSafeInteger(amountMinor) || amountMinor <= 0 ||
        currency !== String(order.currency).trim().toUpperCase()) {
      return json({ received: true, ignored: true, reason: "Refund is not in a verified processed state." });
    }
    eventStatus = "succeeded";
    verifiedAt = new Date().toISOString();
  }

  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0 || !/^[A-Z]{3}$/.test(currency)) {
    return json({ error: "Invalid payment amount or currency." }, 400);
  }

  const eventId = eventName + ":" + String(providerObjectId);
  const digest = await sha256Hex(rawBody);
  const eventInsert = await rest(supabaseUrl + "/rest/v1/genie_payment_events", serviceKey, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Prefer": "resolution=ignore-duplicates,return=representation"
    },
    body: JSON.stringify({
      order_id: order.id,
      user_id: order.user_id,
      payment_provider: "paystack",
      provider_event_id: eventId,
      provider_reference: reference,
      event_type: eventType,
      event_status: eventStatus,
      amount_minor: amountMinor,
      fee_minor: Number(data.fees ?? 0),
      tax_minor: 0,
      net_minor: Number.isSafeInteger(Number(data.amount) - Number(data.fees || 0))
        ? Math.max(0, Number(data.amount) - Number(data.fees || 0)) : null,
      currency,
      signature_valid: true,
      verified_at: verifiedAt,
      payload_digest: digest,
      metadata: { paystack_event: eventName, provider_object_id: String(providerObjectId) }
    })
  });
  if (!eventInsert.ok) return json({ error: "Could not record the verified payment event." }, 503);
  const inserted = await eventInsert.json().catch(() => []);
  if (!Array.isArray(inserted)) return json({ error: "Payment event insert returned an invalid response." }, 503);
  if (inserted.length === 0) {
    const existingUrl = new URL(supabaseUrl + "/rest/v1/genie_payment_events");
    existingUrl.searchParams.set("select", "payload_digest,signature_valid,verified_at");
    existingUrl.searchParams.set("payment_provider", "eq.paystack");
    existingUrl.searchParams.set("provider_event_id", "eq." + eventId);
    existingUrl.searchParams.set("limit", "1");
    const existingResponse = await rest(existingUrl.toString(), serviceKey);
    if (!existingResponse.ok) return json({ error: "Could not confirm duplicate payment event." }, 503);
    const existingRows = await existingResponse.json().catch(() => []);
    if (!Array.isArray(existingRows) || existingRows.length !== 1 ||
        existingRows[0].payload_digest !== digest ||
        existingRows[0].signature_valid !== true || !existingRows[0].verified_at) {
      return json({ error: "Conflicting or unverified duplicate provider event." }, 409);
    }
  }

  if (eventName === "charge.success") {
    const updateUrl = new URL(supabaseUrl + "/rest/v1/genie_payment_orders");
    updateUrl.searchParams.set("id", "eq." + order.id);
    updateUrl.searchParams.set("status", "in.(created,pending)");
    const updateResponse = await rest(updateUrl.toString(), serviceKey, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "Prefer": "return=minimal" },
      body: JSON.stringify({ status: "paid", paid_at: verifiedAt, updated_at: verifiedAt })
    });
    if (!updateResponse.ok) return json({ error: "Payment was verified and recorded; order finalization needs retry." }, 503);
    return json({ received: true, verified: true, order_id: order.id });
  }

  if (order.order_type === "first_look_pass") {
    const revokeResponse = await rest(supabaseUrl + "/rest/v1/rpc/genie_revoke_first_look_pass", serviceKey, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_payment_order_id: order.id, p_provider_event_id: eventId })
    });
    if (!revokeResponse.ok) return json({ error: "Refund recorded; First Look Pass revocation needs retry." }, 503);
  }
  return json({ received: true, refund_recorded: true, order_id: order.id });
});
