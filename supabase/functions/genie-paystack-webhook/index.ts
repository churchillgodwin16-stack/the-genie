import { verifyPaystackWebhookSignature } from "./signature.ts";
import { paystackRefundMatchesEvent } from "./refund.ts";
import {
  normalizePaystackSubscriptionEvent,
  paystackSubscriptionCode,
  paystackSubscriptionStatus,
  paystackSubscriptionCancelAtPeriodEnd
} from "./subscription.ts";

const corsHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store"
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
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

  // Subscription lifecycle notifications are signed but never treated as payment.
  // In particular, subscription.create alone must not activate access.
  const subscriptionEvent = normalizePaystackSubscriptionEvent(eventName);
  if (subscriptionEvent) {
    const subscriptionCode = paystackSubscriptionCode(data);
    if (!subscriptionCode) return json({ error: "Subscription event is missing its subscription code." }, 400);

    const subscriptionUrl = new URL(supabaseUrl + "/rest/v1/genie_user_subscriptions");
    subscriptionUrl.searchParams.set("select", "id,status,cancel_at_period_end,current_period_end");
    subscriptionUrl.searchParams.set("payment_provider", "eq.paystack");
    subscriptionUrl.searchParams.set("provider_subscription_id", "eq." + subscriptionCode);
    subscriptionUrl.searchParams.set("limit", "2");
    const subscriptionResponse = await rest(subscriptionUrl.toString(), serviceKey);
    if (!subscriptionResponse.ok) return json({ error: "Could not load Genie subscription." }, 503);
    const matches = await subscriptionResponse.json().catch(() => []);
    if (!Array.isArray(matches)) return json({ error: "Invalid subscription lookup response." }, 503);
    if (matches.length === 0) {
      // Do not create or activate a Genie subscription from an unlinked provider event.
      return json({ received: true, linked: false, access_changed: false });
    }
    if (matches.length !== 1) return json({ error: "Provider subscription identity is ambiguous." }, 409);

    const current = matches[0];
    const currentStatus = String(current.status) as
      "pending" | "trialing" | "active" | "past_due" | "cancelled" | "expired" | "incomplete";
    const nextStatus = paystackSubscriptionStatus(subscriptionEvent, currentStatus);
    const nextCancelAtPeriodEnd = paystackSubscriptionCancelAtPeriodEnd(
      subscriptionEvent, current.cancel_at_period_end === true
    );
    const patch: Record<string, unknown> = {};
    if (nextStatus !== currentStatus) patch.status = nextStatus;
    if (nextCancelAtPeriodEnd !== (current.cancel_at_period_end === true)) {
      patch.cancel_at_period_end = nextCancelAtPeriodEnd;
    }
    // Paystack's disable notification does not prove the paid-through date has elapsed.
    // Keep current_period_end intact; expiry is handled by the period-end cleanup.
    if (Object.keys(patch).length > 0) {
      patch.updated_at = new Date().toISOString();
      const patchUrl = new URL(supabaseUrl + "/rest/v1/genie_user_subscriptions");
      patchUrl.searchParams.set("id", "eq." + current.id);
      const patchResponse = await rest(patchUrl.toString(), serviceKey, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Prefer": "return=minimal" },
        body: JSON.stringify(patch)
      });
      if (!patchResponse.ok) return json({ error: "Subscription status update needs retry." }, 503);
    }
    return json({
      received: true,
      linked: true,
      access_changed: nextStatus !== currentStatus,
      status: nextStatus,
      cancel_at_period_end: nextCancelAtPeriodEnd
    });
  }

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
  if (eventName === "charge.success" &&
      !["created", "pending", "paid"].includes(String(order.status))) {
    return json({ error: "This payment order is not eligible for payment finalization." }, 409);
  }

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
      return json({ received: true, ignored: true, reason: "Refund is not in a processed state." });
    }

    // A signed webhook is not sufficient by itself to grant a refund reversal.
    // Independently retrieve the refund and original transaction from Paystack.
    const refundResponse = await fetch(
      "https://api.paystack.co/refund/" + encodeURIComponent(String(providerObjectId)),
      { headers: { "Authorization": "Bearer " + paystackSecret } }
    );
    if (!refundResponse.ok) return json({ error: "Could not independently verify the Paystack refund." }, 503);
    const refundEnvelope = await refundResponse.json().catch(() => null);
    const verifiedRefund = refundEnvelope?.status === true ? refundEnvelope.data : null;
    if (!paystackRefundMatchesEvent(verifiedRefund, data, providerObjectId, amountMinor, currency)) {
      return json({ error: "Paystack refund details do not match the signed event." }, 409);
    }
    const verifiedTransactionId = Number(verifiedRefund.transaction);

    const originalResponse = await fetch(
      "https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference),
      { headers: { "Authorization": "Bearer " + paystackSecret } }
    );
    if (!originalResponse.ok) return json({ error: "Could not verify the original refunded transaction." }, 503);
    const originalEnvelope = await originalResponse.json().catch(() => null);
    const original = originalEnvelope?.status === true ? originalEnvelope.data : null;
    if (!original || original.status !== "success" || original.reference !== reference ||
        Number(original.id) !== verifiedTransactionId ||
        String(original.currency || "").toUpperCase() !== currency) {
      return json({ error: "Refund does not belong to the stored Genie payment order." }, 409);
    }

    amountMinor = Number(verifiedRefund.amount);
    currency = String(verifiedRefund.currency).toUpperCase();
    eventStatus = "succeeded";
    verifiedAt = new Date().toISOString();
  }

  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0 || !/^[A-Z]{3}$/.test(currency)) {
    return json({ error: "Invalid payment amount or currency." }, 400);
  }

  const eventId = eventName + ":" + String(providerObjectId);
  const digest = await sha256Hex(rawBody);
  const rawFee = Number(data.fees ?? 0);
  const feeMinor = Number.isSafeInteger(rawFee) && rawFee >= 0 ? rawFee : 0;
  const netMinor = Number.isSafeInteger(amountMinor - feeMinor)
    ? Math.max(0, amountMinor - feeMinor) : null;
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
      fee_minor: feeMinor,
      tax_minor: 0,
      net_minor: netMinor,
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

    if (order.order_type === "first_look_pass") {
      const duration = Number(order.metadata?.pass_max_duration_seconds);
      const maxCost = Number(order.metadata?.pass_max_cost_micro_usd);
      const validityDays = Number(order.metadata?.pass_validity_days);
      if (!Number.isInteger(duration) || duration < 30 || duration > 600 ||
          !Number.isSafeInteger(maxCost) || maxCost <= 0 ||
          !Number.isInteger(validityDays) || validityDays < 1 || validityDays > 30) {
        return json({ error: "Payment verified, but First Look Pass product grant settings are invalid." }, 503);
      }
      const expiresAt = new Date(Date.now() + validityDays * 86400000).toISOString();
      const grant = await rest(supabaseUrl + "/rest/v1/rpc/genie_grant_first_look_pass", serviceKey, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_payment_order_id: order.id,
          p_max_duration_seconds: duration,
          p_max_cost_micro_usd: maxCost,
          p_expires_at: expiresAt
        })
      });
      if (!grant.ok) return json({ error: "Payment verified; First Look Pass grant needs retry." }, 503);
    } else if (order.order_type === "topup") {
      const walletCredit = Number(order.metadata?.wallet_credit_micro_usd);
      if (!Number.isSafeInteger(walletCredit) || walletCredit <= 0) {
        return json({ error: "Payment verified, but wallet credit settings are invalid." }, 503);
      }
      const grant = await rest(supabaseUrl + "/rest/v1/rpc/genie_grant_wallet_credit", serviceKey, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_user_id: order.user_id,
          p_bucket: "topup",
          p_source_type: "topup_purchase",
          p_amount_micro_usd: walletCredit,
          p_expires_at: null,
          p_idempotency_key: "paystack-order:" + order.id,
          p_source_reference: order.id
        })
      });
      if (!grant.ok) return json({ error: "Payment verified; wallet credit grant needs retry." }, 503);
    } else if (order.order_type === "subscription") {
      return json({ error: "Payment verified; subscription lifecycle handler is not yet enabled." }, 503);
    }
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
