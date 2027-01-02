import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

let genieRealtimePricingCache: { fetchedAt: number; rows: any[] } | null = null;
function decodePersonalKeyBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
async function loadOwnerRealtimeOpenAiKey(userId: string): Promise<string> {
  const ownerId = "514294d2-b949-4b44-9617-3a2d6f3229bc";
  const allowedTestUsers = new Set([ownerId, "7de53bc2-fe0c-4a52-9452-345f58289ee0"]);
  if (!allowedTestUsers.has(userId)) throw new Error("This Genie test environment is restricted to the two approved testing accounts.");
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const encodedSecret = Deno.env.get("GENIE_USER_KEY_ENCRYPTION_SECRET") || "";
  if (!supabaseUrl || !serviceKey || !encodedSecret) throw new Error("Personal provider storage is not configured.");
  const secretBytes = decodePersonalKeyBase64(encodedSecret);
  if (secretBytes.byteLength !== 32) throw new Error("Personal provider encryption is not configured.");
  const key = await crypto.subtle.importKey("raw", secretBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const url = new URL(supabaseUrl.replace(/\\/$/, "") + "/rest/v1/genie_user_api_connections");
  url.searchParams.set("select", "encrypted_api_key,encryption_iv,provider");
  url.searchParams.set("user_id", "eq." + ownerId);
  url.searchParams.set("limit", "1");
  const response = await fetch(url.toString(), { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } });
  if (!response.ok) throw new Error("Could not retrieve the owner's personal provider connection.");
  const rows = await response.json();
  const connection = Array.isArray(rows) ? rows[0] : null;
  if (!connection || connection.provider !== "openai") throw new Error("The owner must connect and verify the personal OpenAI key first.");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decodePersonalKeyBase64(connection.encryption_iv) }, key, decodePersonalKeyBase64(connection.encrypted_api_key));
  const apiKey = new TextDecoder().decode(plaintext);
  if (!apiKey.startsWith("sk-")) throw new Error("The saved personal provider key is invalid.");
  return apiKey;
}

async function loadRealtimePricing(): Promise<any[]> {
  if (genieRealtimePricingCache && Date.now() - genieRealtimePricingCache.fetchedAt < 60000) return genieRealtimePricingCache.rows;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  if (!serviceKey || !supabaseUrl) throw new Error("Pricing catalogue credentials unavailable.");
  const today = new Date().toISOString().slice(0, 10);
  const url = new URL(supabaseUrl + "/rest/v1/genie_ai_model_pricing");
  url.searchParams.set("select", "model,modality,pricing_version,input_usd_per_million,cached_input_usd_per_million,output_usd_per_million,per_call_usd,per_minute_usd,effective_from,effective_to");
  url.searchParams.set("effective_from", "lte." + today);
  url.searchParams.set("or", "(effective_to.is.null,effective_to.gte." + today + ")");
  url.searchParams.set("order", "effective_from.desc");
  const response = await fetch(url.toString(), { headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey } });
  if (!response.ok) throw new Error("Pricing catalogue lookup failed (" + response.status + ").");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("Pricing catalogue response is invalid.");
  genieRealtimePricingCache = { fetchedAt: Date.now(), rows };
  return rows;
}
function realtimePrice(rows: any[], model: string, modality: string): any | null {
  return rows.find((row: any) => row.model === model && row.modality === modality) || null;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function signMonitorTicket(payload: Record<string, unknown>, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return body + "." + toBase64Url(signature);
}

function toMonitorHealthUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || (url.pathname !== "" && url.pathname !== "/") || url.search || url.hash) {
    throw new Error("The billing monitor must use its HTTPS service root URL.");
  }
  url.pathname = "/health/billing";
  return url.toString();
}

async function checkRealtimeMonitorHealth(value: string, secret: string): Promise<boolean> {
  const ticket = await signMonitorTicket({
    type: "health",
    expires_at: Math.floor(Date.now() / 1000) + 30,
    nonce: crypto.randomUUID()
  }, secret);
  const response = await fetch(toMonitorHealthUrl(value), {
    method: "GET",
    headers: { "x-genie-monitor-health-ticket": ticket },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) return false;
  const result = await response.json().catch(() => null);
  return result?.ok === true && result?.billing_ready === true && result?.service === "genie-realtime-monitor";
}

function toMonitorWebSocketUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol === "https:") url.protocol = "wss:";
  else if (url.protocol === "http:") url.protocol = "ws:";
  else if (url.protocol !== "wss:" && url.protocol !== "ws:") throw new Error("Invalid monitor URL protocol.");
  url.pathname = url.pathname.replace(/\/$/, "") + "/monitor";
  return url.toString();
}

async function reserveRealtimeSessionSlot(supabaseUrl: string, serviceKey: string, userId: string, feature: string, maxDurationSeconds = 600) {
  const response = await fetch(supabaseUrl + "/rest/v1/rpc/genie_reserve_realtime_session_slot", {
    method: "POST",
    headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      p_user_id: userId,
      p_feature: feature,
      p_max_sessions: 6,
      p_window_seconds: 86400,
      p_max_duration_seconds: maxDurationSeconds
    })
  });
  if (!response.ok) throw new Error("Realtime session slot reservation failed (" + response.status + ").");
  return await response.json();
}

async function billingRpc(supabaseUrl: string, serviceKey: string, name: string, args: Record<string, unknown>) {
  const response = await fetch(supabaseUrl + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey, "Content-Type": "application/json" },
    body: JSON.stringify(args)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error("Billing RPC failed: " + name + " (" + response.status + ")");
  return data;
}

async function releaseRealtimeWalletReservation(supabaseUrl: string, serviceKey: string, reservationId: string, reason: string) {
  const result = await billingRpc(supabaseUrl, serviceKey, "genie_release_ai_reservation", {
    p_reservation_id: reservationId,
    p_reason: reason
  });
  if (result?.released !== true) console.error("Realtime wallet reservation release was not confirmed:", result?.reason || "unknown");
}

async function markRealtimeSlotFailed(supabaseUrl: string, serviceKey: string, sessionRecordId: string, status: "setup_failed" | "monitor_failed", reason: string, reservationId: string | null = null) {
  if (reservationId) {
    const releaseReason = status === "setup_failed" || status === "monitor_failed"
      ? "setup_failed:" + reason
      : reason;
    try { await releaseRealtimeWalletReservation(supabaseUrl, serviceKey, reservationId, releaseReason); }
    catch (error) { console.error("Realtime wallet reservation release failed:", String(error)); }
  }
  const query = new URLSearchParams({ id: "eq." + sessionRecordId });
  await updateRealtimeSessionRow(supabaseUrl, serviceKey, query, {
    status,
    finalization_status: "unconfirmed",
    closed_at: new Date().toISOString(),
    monitor_error: reason
  }).catch(error => console.error("Could not release Realtime session slot:", String(error)));
}

async function updateRealtimeSessionRow(supabaseUrl: string, serviceKey: string, query: URLSearchParams, values: Record<string, unknown>) {
  const url = new URL(supabaseUrl + "/rest/v1/genie_realtime_sessions");
  url.search = query.toString();
  return await fetch(url.toString(), {
    method: "PATCH",
    headers: {
      "apikey": serviceKey,
      "Authorization": "Bearer " + serviceKey,
      "Content-Type": "application/json",
      "Prefer": "return=representation"
    },
    body: JSON.stringify(values)
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!token || !supabaseUrl || !publishableKey) return json({ error: "Sign in to THE GENIE before using live voice." }, 401);
  const authCheck = await fetch(supabaseUrl + "/auth/v1/user", {
    headers: { "Authorization": "Bearer " + token, "apikey": publishableKey },
  });
  if (!authCheck.ok) return json({ error: "Your sign-in session has expired. Please sign in again." }, 401);
  const authUser = await authCheck.json();
  if (!authUser?.id) return json({ error: "Could not verify your account." }, 401);

  let requestBody: any = {};
  try { requestBody = await req.json(); } catch (_) {}

  if (!["create_call", "register_call", "log_usage"].includes(requestBody.mode)) {
    return json({ error: "Unsupported live voice request." }, 400);
  }

  const allowedTestUsers = new Set(["514294d2-b949-4b44-9617-3a2d6f3229bc", "7de53bc2-fe0c-4a52-9452-345f58289ee0"]);
  const personalProviderMode = requestBody.provider_mode === "personal";
  if (requestBody.mode === "create_call" && !personalProviderMode) {
    return json({ error: "Live voice requires the approved owner's personal OpenAI connection. The shared server key is disabled for live voice." }, 403);
  }
  if ((requestBody.mode === "register_call" || personalProviderMode) && !allowedTestUsers.has(authUser.id)) {
    return json({ error: "Live OpenAI access is restricted to the two approved Genie testing accounts." }, 403);
  }
  if (requestBody.mode === "register_call") {
    if (!serviceKey) return json({ error: "Live session monitoring is not configured." }, 503);
    const providerSessionId = typeof requestBody.session_id === "string" ? requestBody.session_id.trim() : "";
    const providerCallId = typeof requestBody.call_id === "string" ? requestBody.call_id.trim() : "";
    if (!/^sess_[A-Za-z0-9_-]{8,160}$/.test(providerSessionId) || !/^rtc_[A-Za-z0-9_-]{8,200}$/.test(providerCallId)) {
      return json({ error: "The live session could not be verified." }, 400);
    }
    const sessionUrl = new URL(supabaseUrl + "/rest/v1/genie_realtime_sessions");
    sessionUrl.searchParams.set("select", "id,user_id,provider_session_id,feature,max_duration_seconds,monitor_nonce,reservation_id,transcription_model");
    sessionUrl.searchParams.set("user_id", "eq." + authUser.id);
    sessionUrl.searchParams.set("provider_session_id", "eq." + providerSessionId);
    sessionUrl.searchParams.set("status", "eq.issued");
    sessionUrl.searchParams.set("created_at", "gte." + new Date(Date.now() - 10 * 60 * 1000).toISOString());
    sessionUrl.searchParams.set("limit", "1");
    const sessionCheck = await fetch(sessionUrl.toString(), {
      headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey }
    });
    if (!sessionCheck.ok) return json({ error: "Could not verify the live session. Please try again." }, 503);
    const sessionRows = await sessionCheck.json();
    if (!Array.isArray(sessionRows) || sessionRows.length !== 1) {
      return json({ error: "This live session has expired or does not belong to your account." }, 403);
    }
    const sessionRow = sessionRows[0];
    const registerControlUrl = new URL(supabaseUrl + "/rest/v1/genie_billing_controls");
    registerControlUrl.searchParams.set("select", "wallet_enforcement_enabled,realtime_transcription_model");
    registerControlUrl.searchParams.set("singleton_id", "eq.1");
    registerControlUrl.searchParams.set("limit", "1");
    const registerControlResponse = await fetch(registerControlUrl.toString(), {
      headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey }
    });
    if (!registerControlResponse.ok) return json({ error: "Live voice safety controls could not be checked." }, 503);
    const registerControls = await registerControlResponse.json();
    if (!Array.isArray(registerControls) || registerControls.length !== 1) return json({ error: "Live voice safety controls are unavailable." }, 503);
    const registerBillingEnabled = registerControls[0].wallet_enforcement_enabled === true;
    const monitorUrl = Deno.env.get("GENIE_REALTIME_MONITOR_URL") || "";
    const monitorSecret = Deno.env.get("GENIE_REALTIME_MONITOR_SECRET") || "";
    let monitorWebSocketUrl = "";
    try { if (monitorUrl && monitorSecret) monitorWebSocketUrl = toMonitorWebSocketUrl(monitorUrl); } catch (error) { console.error("Invalid Realtime monitor URL:", String(error)); }
    if (registerBillingEnabled && (!sessionRow.reservation_id || !monitorWebSocketUrl || monitorSecret.length < 32)) {
      return json({ error: "This older live session has no approved wallet reservation and cannot continue while billing controls are active." }, 503);
    }
    if (registerBillingEnabled) {
      try {
        if (!await checkRealtimeMonitorHealth(monitorUrl, monitorSecret)) {
          return json({ error: "The authenticated Realtime monitor is unavailable. This session cannot continue." }, 503);
        }
      } catch (error) {
        console.error("Realtime register-call authenticated monitor health check failed:", String(error));
        return json({ error: "The authenticated Realtime monitor is unavailable. This session cannot continue." }, 503);
      }
    }
    const updateQuery = new URLSearchParams({
      id: "eq." + sessionRow.id,
      user_id: "eq." + authUser.id,
      provider_session_id: "eq." + providerSessionId,
      status: "eq.issued"
    });
    const updateValues: Record<string, unknown> = {
      provider_call_id: providerCallId,
      attached_at: new Date().toISOString(),
      status: monitorWebSocketUrl ? "issued" : "unverified",
      monitor_error: monitorWebSocketUrl ? null : "Cloud Run sideband monitor is not configured."
    };
    const registered = await updateRealtimeSessionRow(supabaseUrl, serviceKey, updateQuery, updateValues);
    if (!registered.ok) return json({ error: "Could not register the live call for monitoring." }, 503);
    const registeredRows = await registered.json();
    if (!Array.isArray(registeredRows) || registeredRows.length !== 1) {
      return json({ error: "This live call has already been registered or is no longer valid." }, 409);
    }
    if (!monitorWebSocketUrl) {
      return json({ monitor_ready: false, transcription_model: sessionRow.transcription_model || "gpt-4o-mini-transcribe" });
    }
    const ticket = await signMonitorTicket({
      user_id: authUser.id,
      session_id: providerSessionId,
      call_id: providerCallId,
      feature: sessionRow.feature,
      max_seconds: sessionRow.max_duration_seconds,
      nonce: sessionRow.monitor_nonce,
      expires_at: Math.floor(Date.now() / 1000) + 90
    }, monitorSecret);
    return json({ monitor_ready: true, monitor_url: monitorWebSocketUrl, monitor_ticket: ticket, transcription_model: sessionRow.transcription_model || "gpt-4o-mini-transcribe" });
  }

  let realtimeSessionRecordId: string | null = null;
  let realtimeSessionNonce: string | null = null;
  let realtimeMaxDurationSeconds = 600;
  let realtimeReservationTtlSeconds = 900;
  let realtimeReservationCapMicroUsd = 0;
  let realtimeWalletReservationId: string | null = null;
  let walletEnforcementEnabled = false;
  let sessionFeature = requestBody.feature === "realtime_camera" ? "realtime_camera" : "realtime_voice";
  let realtimeTranscriptionModel = "gpt-4o-mini-transcribe";
  let openAiKey: string | null = null;

  if (requestBody.mode === "log_usage" && personalProviderMode) {
    return json({ recorded: false, reason: "owner_personal_provider", message: "Personal OpenAI usage is billed directly to the owner's OpenAI project and is not charged to a Genie wallet." }, 202);
  }

  if (requestBody.mode !== "log_usage") {
    if (!serviceKey) return json({ error: "Live voice safety controls are not configured. Please try again later." }, 503);
    if (personalProviderMode) {
      try { openAiKey = await loadOwnerRealtimeOpenAiKey(authUser.id); }
      catch (error) {
        console.error("Realtime personal provider selection failed:", error instanceof Error ? error.message : "unknown error");
        return json({ error: "The owner's personal OpenAI connection is unavailable. Verify it and try again." }, 503);
      }
    } else {
      return json({ error: "The shared server OpenAI key is disabled for live voice." }, 403);
    }

    // Realtime can only enter billable mode when a trusted sideband monitor and
    // an explicitly approved per-session ceiling are both configured.
    const billingControlUrl = new URL(supabaseUrl + "/rest/v1/genie_billing_controls");
    billingControlUrl.searchParams.set("select", "wallet_enforcement_enabled,realtime_reservation_cap_micro_usd,realtime_reservation_ttl_seconds,realtime_max_duration_seconds,realtime_transcription_model");
    billingControlUrl.searchParams.set("singleton_id", "eq.1");
    billingControlUrl.searchParams.set("limit", "1");
    const billingControlResponse = await fetch(billingControlUrl.toString(), {
      headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey }
    });
    if (!billingControlResponse.ok) {
      console.error("Realtime billing control lookup failed:", billingControlResponse.status);
      return json({ error: "Live voice safety controls could not be checked. Please try again later." }, 503);
    }
    const billingControlRows = await billingControlResponse.json();
    if (!Array.isArray(billingControlRows) || billingControlRows.length !== 1) {
      return json({ error: "Live voice safety controls are unavailable. Please try again later." }, 503);
    }
    walletEnforcementEnabled = !personalProviderMode && billingControlRows[0].wallet_enforcement_enabled === true;
    realtimeTranscriptionModel = billingControlRows[0].realtime_transcription_model === "gpt-live-transcribe" ? "gpt-live-transcribe" : "gpt-4o-mini-transcribe";
    if (walletEnforcementEnabled) {
      if (requestBody.mode !== "create_call") {
        return json({ error: "Live voice requires the secure monitored connection before billing can be enabled. Please update the app." }, 503);
      }
      realtimeReservationCapMicroUsd = Number(billingControlRows[0].realtime_reservation_cap_micro_usd) || 0;
      realtimeReservationTtlSeconds = Math.max(600, Math.min(3600, Number(billingControlRows[0].realtime_reservation_ttl_seconds) || 900));
      realtimeMaxDurationSeconds = Math.max(30, Math.min(600, Number(billingControlRows[0].realtime_max_duration_seconds) || 600));
      const monitorUrl = Deno.env.get("GENIE_REALTIME_MONITOR_URL") || "";
      const monitorSecret = Deno.env.get("GENIE_REALTIME_MONITOR_SECRET") || "";
      let monitorReady = false;
      try {
        if (monitorUrl && monitorSecret.length >= 32) {
          toMonitorWebSocketUrl(monitorUrl);
          monitorReady = await checkRealtimeMonitorHealth(monitorUrl, monitorSecret);
        }
      } catch (error) { console.error("Realtime monitor signed health check failed:", String(error)); }
      if (!realtimeReservationCapMicroUsd || !Number.isSafeInteger(realtimeReservationCapMicroUsd) || !monitorReady) {
        return json({ error: "The secure live usage monitor is not ready. No live session was started." }, 503);
      }
    }

    let slot: any;
    try { slot = await reserveRealtimeSessionSlot(supabaseUrl, serviceKey, authUser.id, sessionFeature, realtimeMaxDurationSeconds); }
    catch (error) {
      console.error("Realtime session slot check failed:", String(error));
      return json({ error: "Could not check your live voice allowance. Please try again shortly." }, 503);
    }
    if (!slot?.allowed) {
      return json({ error: "You have reached the temporary limit of 6 live voice sessions in 24 hours. This protects your account while we measure usage." }, 429);
    }
    if (typeof slot.session_record_id !== "string" || typeof slot.monitor_nonce !== "string") {
      return json({ error: "Could not reserve a safe live session slot. Please try again." }, 503);
    }
    realtimeSessionRecordId = slot.session_record_id;
    realtimeSessionNonce = slot.monitor_nonce;
    realtimeMaxDurationSeconds = Math.max(30, Math.min(600, Number(slot.max_duration_seconds) || realtimeMaxDurationSeconds));
    if (walletEnforcementEnabled) {
      try {
        const useFirstLookPass = requestBody.use_first_look_pass === true;
        const reservation = useFirstLookPass
          ? await billingRpc(supabaseUrl, serviceKey, "genie_reserve_first_look_pass_usage", {
              p_user_id: authUser.id,
              p_idempotency_key: "realtime-pass-session:" + realtimeSessionRecordId,
              p_feature: sessionFeature,
              p_reservation_ttl_seconds: realtimeReservationTtlSeconds
            })
          : await billingRpc(supabaseUrl, serviceKey, "genie_reserve_ai_usage", {
              p_user_id: authUser.id,
              p_idempotency_key: "realtime-session:" + realtimeSessionRecordId,
              p_feature: sessionFeature,
              p_max_cost_micro_usd: realtimeReservationCapMicroUsd,
              p_reservation_ttl_seconds: realtimeReservationTtlSeconds
            });
        if (!reservation?.allowed || typeof reservation.reservation_id !== "string") {
          await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId, "setup_failed", "Wallet or pass reservation was denied.");
          const reason = reservation?.reason;
          if (useFirstLookPass) {
            if (reason === "company_emergency_stop") {
              return json({ error: "Live Genie is temporarily paused for safety. Please try again later." }, 503);
            }
            return json({ error: "Your First Look Pass is unavailable, expired, or already used. Please check your pass or choose a subscription." }, 402);
          }
          if (reason === "insufficient_ai_balance") {
            return json({ error: "Your Genie AI balance is too low for this live session. Top up your allowance or choose a plan." }, 402);
          }
          if (reason === "user_daily_ai_cap_reached" || reason === "user_monthly_ai_cap_reached") {
            return json({ error: "You have reached your current live AI usage limit. Please try again after the limit resets." }, 429);
          }
          if (reason === "free_company_budget_exhausted") {
            return json({ error: "The free live AI allowance is temporarily used up. Please try again later or choose a paid plan when available." }, 429);
          }
          return json({ error: "Live session billing could not be safely confirmed. No session was started." }, 503);
        }
        realtimeWalletReservationId = reservation.reservation_id;
        if (useFirstLookPass && Number.isFinite(Number(reservation.max_duration_seconds))) {
          realtimeMaxDurationSeconds = Math.max(30, Math.min(realtimeMaxDurationSeconds, Number(reservation.max_duration_seconds)));
        }
      } catch (error) {
        await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId, "setup_failed", "Wallet reservation service failed.");
        console.error("Realtime wallet reservation failed:", String(error));
        return json({ error: "Live session billing could not be confirmed. No session was started." }, 503);
      }
    }
  }

  if (requestBody.mode === "log_usage") {
    if (!serviceKey) return json({ error: "Usage logging is not configured." }, 503);
    const usageControlUrl = new URL(supabaseUrl + "/rest/v1/genie_billing_controls");
    usageControlUrl.searchParams.set("select", "wallet_enforcement_enabled,realtime_transcription_model");
    usageControlUrl.searchParams.set("singleton_id", "eq.1");
    usageControlUrl.searchParams.set("limit", "1");
    const usageControlResponse = await fetch(usageControlUrl.toString(), {
      headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey }
    });
    if (!usageControlResponse.ok) return json({ error: "Usage reporting controls could not be checked." }, 503);
    const usageControls = await usageControlResponse.json();
    if (!Array.isArray(usageControls) || usageControls.length !== 1) return json({ error: "Usage reporting controls are unavailable." }, 503);
    if (usageControls[0].wallet_enforcement_enabled === true) {
      return json({ recorded: false, reason: "server_sideband_only", message: "Usage is recorded by the secure server monitor when billing controls are active." }, 202);
    }
    const allowedFeatures = ["realtime_voice", "realtime_camera", "realtime_transcription"];
    const feature = allowedFeatures.includes(requestBody.feature) ? requestBody.feature : "realtime_voice";
    const usage = requestBody.usage && typeof requestBody.usage === "object" ? requestBody.usage : {};
    const inputTokens = Math.max(0, Math.min(10000000, Number(usage.input_tokens) || 0));
    const outputTokens = Math.max(0, Math.min(10000000, Number(usage.output_tokens) || 0));
    const rawAudioSeconds = Math.max(0, Math.min(3600, Number(usage.seconds ?? usage.audio_seconds) || 0));
    const audioSeconds = Math.ceil(rawAudioSeconds);
    const imageFrames = Math.max(0, Math.min(10000, Math.floor(Number(requestBody.image_frames) || 0)));
    const providerEventId = typeof requestBody.provider_event_id === "string" && requestBody.provider_event_id.trim()
      ? requestBody.provider_event_id.trim().slice(0, 200)
      : null;

    let model = "gpt-realtime-2.1-mini";
    let estimatedCost: number | null = null;
    let cachedTokensAccounted = false;
    let pricingVersion = "unverified";
    let pricingRows: any[] = [];
    try { pricingRows = await loadRealtimePricing(); }
    catch (error) { console.error("Realtime pricing catalogue unavailable:", String(error)); }

    if (feature === "realtime_transcription") {
      model = usageControls[0].realtime_transcription_model === "gpt-live-transcribe" ? "gpt-live-transcribe" : "gpt-4o-mini-transcribe";
      const transcriptionPricing = realtimePrice(pricingRows, model, "audio");
      if (usage.type === "duration" && rawAudioSeconds > 0 && transcriptionPricing?.per_minute_usd != null) {
        estimatedCost = (rawAudioSeconds / 60) * Number(transcriptionPricing.per_minute_usd);
        pricingVersion = transcriptionPricing.pricing_version || "unverified";
      } else if ((usage.type === "tokens" || inputTokens + outputTokens > 0) && transcriptionPricing) {
        estimatedCost = (inputTokens * Number(transcriptionPricing.input_usd_per_million)
          + outputTokens * Number(transcriptionPricing.output_usd_per_million)) / 1000000;
        pricingVersion = transcriptionPricing.pricing_version || "unverified";
      }
    } else {
      const inputDetails = usage.input_token_details || {};
      const outputDetails = usage.output_token_details || {};
      const audioIn = Math.max(0, Number(inputDetails.audio_tokens) || 0);
      const imageIn = Math.max(0, Number(inputDetails.image_tokens) || 0);
      const textIn = Math.max(0, Number(inputDetails.text_tokens) || 0);
      const audioOut = Math.max(0, Number(outputDetails.audio_tokens) || 0);
      const textOut = Math.max(0, Number(outputDetails.text_tokens) || 0);
      const cachedDetails = inputDetails.cached_tokens_details || {};
      const cachedAudioIn = Math.min(audioIn, Math.max(0, Number(cachedDetails.audio_tokens) || 0));
      const cachedImageIn = Math.min(imageIn, Math.max(0, Number(cachedDetails.image_tokens) || 0));
      const cachedTextIn = Math.min(textIn, Math.max(0, Number(cachedDetails.text_tokens) || 0));
      const audioPricing = realtimePrice(pricingRows, model, "audio");
      const imagePricing = realtimePrice(pricingRows, model, "image");
      const textPricing = realtimePrice(pricingRows, model, "text");
      const hasBreakdown = audioIn + imageIn + textIn + audioOut + textOut > 0;
      if (hasBreakdown && audioPricing && imagePricing && textPricing) {
        estimatedCost = (
          (audioIn - cachedAudioIn) * Number(audioPricing.input_usd_per_million)
          + cachedAudioIn * Number(audioPricing.cached_input_usd_per_million)
          + (imageIn - cachedImageIn) * Number(imagePricing.input_usd_per_million)
          + cachedImageIn * Number(imagePricing.cached_input_usd_per_million)
          + (textIn - cachedTextIn) * Number(textPricing.input_usd_per_million)
          + cachedTextIn * Number(textPricing.cached_input_usd_per_million)
          + audioOut * Number(audioPricing.output_usd_per_million)
          + textOut * Number(textPricing.output_usd_per_million)
        ) / 1000000;
        pricingVersion = audioPricing.pricing_version || "unverified";
      }
      cachedTokensAccounted = true;
    }

    const insertUrl = new URL(supabaseUrl + "/rest/v1/genie_ai_usage_events");
    insertUrl.searchParams.set("on_conflict", "user_id,feature,provider_event_id");
    const insertResponse = await fetch(insertUrl.toString(), {
      method: "POST",
      headers: {
        "apikey": serviceKey,
        "Authorization": "Bearer " + serviceKey,
        "Content-Type": "application/json",
        "Prefer": "resolution=ignore-duplicates,return=minimal"
      },
      body: JSON.stringify({
        user_id: authUser.id,
        feature,
        model,
        provider_event_id: providerEventId,
        accounting_source: "client_reported",
        billing_status: "unverified",
        pricing_version: pricingVersion,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        audio_seconds: audioSeconds,
        image_frames: imageFrames,
        estimated_cost_usd: estimatedCost,
        raw_usage: {
          ...usage,
          _genie_metering: {
            source: "client_reported",
            billing_status: "unverified",
            cached_tokens_accounted: cachedTokensAccounted,
            provider_event_id: providerEventId
          }
        }
      }),
    });
    if (!insertResponse.ok) {
      console.error("Usage event insert failed:", insertResponse.status);
      return json({ error: "Could not record usage." }, 502);
    }
    return json({ recorded: true, billing_status: "unverified" });
  }

  if (requestBody.mode === "create_call") {
    const offerSdp = typeof requestBody.offer_sdp === "string" ? requestBody.offer_sdp : "";
    if (!offerSdp.startsWith("v=0") || offerSdp.length > 1024 * 1024) {
      await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Invalid or oversized SDP offer.", realtimeWalletReservationId);
      return json({ error: "The live connection offer is invalid or too large." }, 400);
    }
    let callResponse: Response;
    try {
      const callForm = new FormData();
      callForm.set("sdp", offerSdp);
      callForm.set("session", JSON.stringify({
        type: "realtime",
        model: "gpt-realtime-2.1-mini"
      }));
      callResponse = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + openAiKey,
          "Accept": "application/sdp"
        },
        body: callForm
      });
    } catch (error) {
      await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Provider network failure before call creation.", realtimeWalletReservationId);
      console.error("Realtime call creation network failure:", String(error));
      return json({ error: "Could not connect to the live voice service. Please try again." }, 502);
    }
    const answerSdp = await callResponse.text();
    if (!callResponse.ok) {
      console.error("Realtime call creation failed:", callResponse.status, answerSdp.slice(0, 200));
      await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Provider rejected call creation.", realtimeWalletReservationId);
      if (callResponse.status === 401) return json({ error: "The OpenAI API key was rejected. Check the server-side API key." }, 502);
      if (callResponse.status === 429) return json({ error: "Your credits have run out. Please upgrade your plan or purchase more credits to continue using Genie." }, 429);
      return json({ error: "The live voice service could not create a call." }, 502);
    }
    const locationHeader = callResponse.headers.get("location") || callResponse.headers.get("Location") || "";
    let providerCallId = "";
    try {
      const callUrl = new URL(locationHeader, "https://api.openai.com");
      providerCallId = callUrl.pathname.split("/").filter(Boolean).pop() || "";
    } catch (_) {}
    if (!/^rtc_[A-Za-z0-9_-]{8,200}$/.test(providerCallId) || !answerSdp.startsWith("v=0")) {
      if (/^rtc_[A-Za-z0-9_-]{8,200}$/.test(providerCallId)) {
        await fetch("https://api.openai.com/v1/realtime/calls/" + encodeURIComponent(providerCallId) + "/hangup", {
          method: "POST", headers: { "Authorization": "Bearer " + openAiKey }
        }).catch(() => null);
      }
      await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Provider response lacked a valid call ID or SDP answer.", realtimeWalletReservationId);
      console.error("Realtime call response lacked a valid call ID or SDP answer.");
      return json({ error: "The live service returned an incomplete connection response." }, 502);
    }
    const monitorUrl = Deno.env.get("GENIE_REALTIME_MONITOR_URL") || "";
    const monitorSecret = Deno.env.get("GENIE_REALTIME_MONITOR_SECRET") || "";
    let monitorWebSocketUrl = "";
    // Personal-provider sessions are paid directly to OpenAI and deliberately do
    // not enter Genie wallet monitoring or wallet settlement.
    if (!personalProviderMode) {
      try { if (monitorUrl && monitorSecret) monitorWebSocketUrl = toMonitorWebSocketUrl(monitorUrl); } catch (error) { console.error("Invalid Realtime monitor URL:", String(error)); }
    }
    const nonce = realtimeSessionNonce!;
    const sessionUpdateQuery = new URLSearchParams({ id: "eq." + realtimeSessionRecordId, status: "eq.issued" });
    const sessionUpdate = await updateRealtimeSessionRow(supabaseUrl, serviceKey, sessionUpdateQuery, {
      provider_call_id: providerCallId,
      provider_session_id: null,
      status: monitorWebSocketUrl ? "issued" : "unverified",
      finalization_status: "pending",
      max_duration_seconds: realtimeMaxDurationSeconds,
      monitor_nonce: nonce,
      monitor_error: personalProviderMode ? "Personal OpenAI session: billed directly by OpenAI; Genie wallet monitor not attached." : monitorWebSocketUrl ? null : "Cloud Run sideband monitor is not configured.",
      reservation_id: realtimeWalletReservationId,
      transcription_model: realtimeTranscriptionModel,
      max_duration_seconds: realtimeMaxDurationSeconds
    });
    const sessionRows = sessionUpdate.ok ? await sessionUpdate.json() : [];
    if (!Array.isArray(sessionRows) || sessionRows.length !== 1) {
      await fetch("https://api.openai.com/v1/realtime/calls/" + encodeURIComponent(providerCallId) + "/hangup", {
        method: "POST", headers: { "Authorization": "Bearer " + openAiKey }
      }).catch(() => null);
      await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Could not store the provider call mapping.", realtimeWalletReservationId);
      console.error("Realtime call ownership record could not be stored:", sessionUpdate.status);
      return json({ error: "Could not prepare safe live session monitoring. Please try again." }, 503);
    }
    const startLog = personalProviderMode ? null : await fetch(supabaseUrl + "/rest/v1/genie_ai_usage_events", {
      method: "POST",
      headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey, "Content-Type": "application/json", "Prefer": "return=minimal" },
      body: JSON.stringify({ user_id: authUser.id, feature: sessionFeature, model: "gpt-realtime-2.1-mini", raw_usage: { event: "session_start", provider_call_id: providerCallId, accounting_source: "server_created" } })
    });
    if (startLog && !startLog.ok) {
      await fetch("https://api.openai.com/v1/realtime/calls/" + encodeURIComponent(providerCallId) + "/hangup", {
        method: "POST", headers: { "Authorization": "Bearer " + openAiKey }
      }).catch(() => null);
      await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Could not record session start.", realtimeWalletReservationId);
      console.error("Realtime session start could not be logged:", startLog.status);
      return json({ error: "Could not record the live session safety check. Please try again." }, 503);
    }
    let ticket: string | null = null;
    try {
      ticket = monitorWebSocketUrl ? await signMonitorTicket({
        user_id: authUser.id,
        call_id: providerCallId,
        feature: sessionFeature,
        max_seconds: realtimeMaxDurationSeconds,
        nonce,
        expires_at: Math.floor(Date.now() / 1000) + 90
      }, monitorSecret) : null;
    } catch (error) {
      await fetch("https://api.openai.com/v1/realtime/calls/" + encodeURIComponent(providerCallId) + "/hangup", {
        method: "POST", headers: { "Authorization": "Bearer " + openAiKey }
      }).catch(() => null);
      await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "monitor_failed", "Could not sign the monitor ticket.", realtimeWalletReservationId);
      console.error("Realtime monitor ticket signing failed:", String(error));
      return json({ error: "Could not start secure live monitoring. Please try again." }, 503);
    }
    return json({
      answer_sdp: answerSdp,
      call_id: providerCallId,
      monitor_ready: personalProviderMode ? false : Boolean(ticket),
      monitor_url: !personalProviderMode && ticket ? monitorWebSocketUrl : null,
      monitor_ticket: !personalProviderMode ? ticket : null,
      personal_provider: personalProviderMode
    });
  }

  const response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + openAiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ expires_after: { anchor: "created_at", seconds: 600 }, session: { type: "realtime", model: "gpt-realtime-2.1-mini", max_output_tokens: 1200 } })
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Provider rejected client-secret creation.", realtimeWalletReservationId);
    console.error("Realtime client secret failed:", response.status, result?.error?.code || "unknown");
    if (response.status === 401) return json({ error: "The OpenAI API key was rejected. Check the server-side API key." }, 502);
    if (response.status === 429) return json({ error: "Your credits have run out. Please upgrade your plan or purchase more credits to continue using Genie." }, 429);
    return json({ error: result?.error?.message || "Could not start the live voice service." }, 502);
  }
  if (!result.value) {
    await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Provider client secret returned no value.", realtimeWalletReservationId);
    return json({ error: "The voice service did not return a temporary session key." }, 502);
  }
  const providerSessionId = typeof result.session?.id === "string" ? result.session.id : "";
  if (!/^sess_[A-Za-z0-9_-]{8,160}$/.test(providerSessionId)) {
    await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Provider client secret returned no valid session ID.", realtimeWalletReservationId);
    console.error("Realtime client secret did not include a valid provider session id.");
    return json({ error: "The live voice service returned an invalid session." }, 502);
  }
  const sessionUpdateQuery = new URLSearchParams({ id: "eq." + realtimeSessionRecordId, status: "eq.issued" });
  const sessionUpdate = await updateRealtimeSessionRow(supabaseUrl, serviceKey, sessionUpdateQuery, {
    provider_session_id: providerSessionId,
    model: "gpt-realtime-2.1-mini",
    feature: sessionFeature,
    status: "issued",
    max_duration_seconds: realtimeMaxDurationSeconds,
    transcription_model: realtimeTranscriptionModel
  });
  const sessionRows = sessionUpdate.ok ? await sessionUpdate.json() : [];
  if (!Array.isArray(sessionRows) || sessionRows.length !== 1) {
    await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Could not store provider session ownership.", realtimeWalletReservationId);
    console.error("Realtime session ownership record could not be stored:", sessionUpdate.status);
    return json({ error: "Could not prepare safe live session monitoring. Please try again." }, 503);
  }

  const startLog = await fetch(supabaseUrl + "/rest/v1/genie_ai_usage_events", {
    method: "POST",
    headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey, "Content-Type": "application/json", "Prefer": "return=minimal" },
    body: JSON.stringify({ user_id: authUser.id, feature: sessionFeature, model: "gpt-realtime-2.1-mini", raw_usage: { event: "session_start", provider_session_id: providerSessionId } }),
  });
  if (!startLog.ok) {
    await markRealtimeSlotFailed(supabaseUrl, serviceKey, realtimeSessionRecordId!, "setup_failed", "Could not record session start.", realtimeWalletReservationId);
    console.error("Realtime session start could not be logged:", startLog.status);
    return json({ error: "Could not record the live session safety check. Please try again." }, 503);
  }
  return json({ client_secret: result.value, expires_at: result.expires_at, model: "gpt-realtime-2.1-mini", transcription_model: realtimeTranscriptionModel, session_id: providerSessionId });
});