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

let geniePricingCache: { fetchedAt: number; rows: any[] } | null = null;

async function loadPricingCatalogue(): Promise<any[]> {
  if (geniePricingCache && Date.now() - geniePricingCache.fetchedAt < 60000) return geniePricingCache.rows;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  if (!serviceKey || !supabaseUrl) throw new Error("Pricing catalogue credentials unavailable.");
  const today = new Date().toISOString().slice(0, 10);
  const url = new URL(supabaseUrl + "/rest/v1/genie_ai_model_pricing");
  url.searchParams.set("select", "model,modality,pricing_version,input_usd_per_million,cached_input_usd_per_million,output_usd_per_million,per_call_usd,per_minute_usd,effective_from,effective_to");
  url.searchParams.set("effective_from", "lte." + today);
  url.searchParams.set("or", "(effective_to.is.null,effective_to.gte." + today + ")");
  url.searchParams.set("order", "effective_from.desc");
  const response = await fetch(url.toString(), {
    headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey }
  });
  if (!response.ok) throw new Error("Pricing catalogue lookup failed (" + response.status + ").");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("Pricing catalogue response is invalid.");
  geniePricingCache = { fetchedAt: Date.now(), rows };
  return rows;
}

function pricingFor(rows: any[], model: string, modality: string): any | null {
  return rows.find((row: any) => row.model === model && row.modality === modality) || null;
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function loadOwnerPersonalOpenAiKey(userId: string): Promise<string> {
  const ownerId = "514294d2-b949-4b44-9617-3a2d6f3229bc";
  const allowedTestUsers = new Set([ownerId, "7de53bc2-fe0c-4a52-9452-345f58289ee0"]);
  if (!allowedTestUsers.has(userId)) throw new Error("This Genie test environment is restricted to the two approved testing accounts.");
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const secretText = (Deno.env.get("GENIE_USER_KEY_ENCRYPTION_SECRET") || "").trim();
  if (!supabaseUrl || !serviceKey || !secretText) throw new Error("Personal provider storage is not configured.");
  if (secretText.length < 32) throw new Error("Personal provider encryption is not configured.");
  // Match genie-key-manager exactly: SHA-256 of the configured secret text,
  // then use the resulting 32 bytes as the AES-256-GCM key.
  const secretBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secretText)));
  const encryptionKey = await crypto.subtle.importKey("raw", secretBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const url = new URL(supabaseUrl.replace(/\/$/, "") + "/rest/v1/genie_user_api_connections");
  url.searchParams.set("select", "encrypted_api_key,encryption_iv,provider");
  // Both approved test accounts use the one key stored against the main owner.
  url.searchParams.set("user_id", "eq." + ownerId);
  url.searchParams.set("limit", "1");
  const response = await fetch(url.toString(), { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } });
  if (!response.ok) throw new Error("Could not retrieve the owner's personal provider connection.");
  const rows = await response.json();
  const connection = Array.isArray(rows) ? rows[0] : null;
  if (!connection || connection.provider !== "openai") throw new Error("The owner must connect and verify the personal OpenAI key first.");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decodeBase64(connection.encryption_iv) }, encryptionKey, decodeBase64(connection.encrypted_api_key));
  const apiKey = new TextDecoder().decode(plaintext);
  if (!apiKey.startsWith("sk-")) throw new Error("The saved personal provider key is invalid.");
  return apiKey;
}


function calculatePricedTokenCost(components: Array<{ tokens: number; rate: unknown }>): number | null {
  let total = 0;
  for (const component of components) {
    const tokens = Number(component.tokens);
    if (!Number.isFinite(tokens) || tokens < 0) return null;
    if (tokens === 0) continue;
    if (component.rate === null || component.rate === undefined || component.rate === "") return null;
    const rate = Number(component.rate);
    if (!Number.isFinite(rate) || rate < 0) return null;
    total += tokens * rate;
  }
  return total / 1000000;
}

async function recordUsage(userId: string, feature: string, model: string, usage: any, output: any[], toolUsage: any, responseId: string | null, reservedTextPricing: any | null = null, reservationId: string | null = null, actualCostMicroUsd: number | null = null) {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  if (!serviceKey || !supabaseUrl || !userId) return;

  const safeUsage = usage && typeof usage === "object" ? usage : {};
  const hasModelUsage = typeof safeUsage.input_tokens === "number" && Number.isFinite(safeUsage.input_tokens)
    && typeof safeUsage.output_tokens === "number" && Number.isFinite(safeUsage.output_tokens);
  const inputTokens = hasModelUsage ? Math.max(0, safeUsage.input_tokens) : 0;
  const outputTokens = hasModelUsage ? Math.max(0, safeUsage.output_tokens) : 0;
  const cachedInput = Math.min(inputTokens, Math.max(0, Number(safeUsage.input_tokens_details?.cached_tokens) || 0));
  const pricingRows = await loadPricingCatalogue().catch((error) => {
    console.error("Genie pricing catalogue unavailable:", String(error));
    return [];
  });
  const textPricing = reservedTextPricing || pricingFor(pricingRows, model, "text");
  const baseModelCost = hasModelUsage && textPricing
    ? calculatePricedTokenCost([
      { tokens: inputTokens - cachedInput, rate: textPricing.input_usd_per_million },
      { tokens: cachedInput, rate: textPricing.cached_input_usd_per_million },
      { tokens: outputTokens, rate: textPricing.output_usd_per_million }
    ])
    : null;
  const imageCalls = (output || []).filter((item: any) => item.type === "image_generation_call");
  const outputSearchCalls = (output || []).filter((item: any) => item.type === "web_search_call").length;
  const reportedSearchCalls = Number(toolUsage?.web_search?.num_requests);
  const searchCalls = Number.isFinite(reportedSearchCalls) ? Math.max(0, reportedSearchCalls) : outputSearchCalls;
  const events: any[] = [{
    feature: "text",
    model,
    cost: baseModelCost,
    status: hasModelUsage && baseModelCost !== null ? "estimated" : "unverified",
    pricingVersion: textPricing?.pricing_version || "unverified",
    raw: { usage: safeUsage, component: "responses_model", response_id: responseId }
  }];

  if (imageCalls.length > 0) {
    const imageGen = toolUsage?.image_gen;
    let imageCost: number | null = null;
    let imageAccounting = "usage_missing";
    const imagePricing = pricingFor(pricingRows, "gpt-image-2.6-sunburst", "image");
    const imageTextPricing = pricingFor(pricingRows, "gpt-image-2.6-sunburst", "text");
    if (imageGen?.input_tokens_details && imageGen?.cached_tokens_details && imageGen?.output_tokens_details
      && Number.isFinite(Number(imageGen.output_tokens_details.image_tokens))
      && imagePricing && imageTextPricing) {
      const imageInput = Math.max(0, Number(imageGen.input_tokens_details.image_tokens) || 0);
      const textInput = Math.max(0, Number(imageGen.input_tokens_details.text_tokens) || 0);
      const cachedImage = Math.min(imageInput, Math.max(0, Number(imageGen.cached_tokens_details.cached_image_tokens) || 0));
      const cachedText = Math.min(textInput, Math.max(0, Number(imageGen.cached_tokens_details.cached_text_tokens) || 0));
      const outputImage = Math.max(0, Number(imageGen.output_tokens_details.image_tokens) || 0);
      imageCost = (
        (imageInput - cachedImage) * Number(imagePricing.input_usd_per_million)
        + cachedImage * Number(imagePricing.cached_input_usd_per_million)
        + (textInput - cachedText) * Number(imageTextPricing.input_usd_per_million)
        + cachedText * Number(imageTextPricing.cached_input_usd_per_million)
        + outputImage * Number(imagePricing.output_usd_per_million)
      ) / 1000000;
      imageAccounting = "complete_modality_and_cache_breakdown";
    }
    events.push({
      feature: "image_generation",
      model: "gpt-image-2.6-sunburst",
      cost: imageCost,
      status: imageCost === null ? "unverified" : "estimated",
      pricingVersion: pricingFor(pricingRows, "gpt-image-2.6-sunburst", "image")?.pricing_version || "unverified",
      raw: { tool_usage: imageGen || null, image_accounting: imageAccounting, response_id: responseId }
    });
  }

  if (searchCalls > 0) {
    const searchPricing = pricingFor(pricingRows, "web_search_tool", "call");
    const searchRate = searchPricing?.per_call_usd == null ? null : Number(searchPricing.per_call_usd);
    const hasSearchRate = searchRate !== null && Number.isFinite(searchRate) && searchRate >= 0;
    events.push({
      feature: "web_search",
      model: "web_search_tool",
      cost: hasSearchRate ? searchCalls * searchRate : null,
      status: hasSearchRate ? "estimated" : "unverified",
      pricingVersion: searchPricing?.pricing_version || "unverified",
      raw: { billable_search_calls: searchCalls, tool_usage: toolUsage?.web_search || null, response_id: responseId }
    });
  }

  const insertUrl = new URL(supabaseUrl + "/rest/v1/genie_ai_usage_events");
  insertUrl.searchParams.set("on_conflict", "user_id,feature,provider_event_id");
  for (const event of events) {
    const response = await fetch(insertUrl.toString(), {
      method: "POST",
      headers: {
        "apikey": serviceKey,
        "Authorization": "Bearer " + serviceKey,
        "Content-Type": "application/json",
        "Prefer": "resolution=ignore-duplicates,return=minimal"
      },
      body: JSON.stringify({
        user_id: userId,
        feature: event.feature,
        model: event.model,
        provider_event_id: responseId,
        accounting_source: "provider_response",
        billing_status: event.status,
        pricing_version: event.pricingVersion || "unverified",
        input_tokens: event.feature === "text" ? inputTokens : 0,
        output_tokens: event.feature === "text" ? outputTokens : 0,
        estimated_cost_usd: event.cost,
        reservation_id: event.feature === "text" ? reservationId : null,
        provider_request_id: responseId,
        actual_cost_micro_usd: event.feature === "text" ? actualCostMicroUsd : null,
        raw_usage: event.raw
      })
    });
    if (!response.ok) console.error("Genie usage log insert failed:", response.status, event.feature);
  }
}


async function billingRpc(name: string, args: Record<string, unknown>) {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  if (!serviceKey || !supabaseUrl) throw new Error("Billing service credentials are unavailable.");
  const response = await fetch(supabaseUrl + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {
      "apikey": serviceKey,
      "Authorization": "Bearer " + serviceKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(args)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error("Billing RPC failed: " + name + " (" + response.status + ")");
  return data;
}

async function getWalletEnforcementEnabled(): Promise<boolean> {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  if (!serviceKey || !supabaseUrl) throw new Error("Billing service credentials are unavailable.");
  const url = new URL(supabaseUrl + "/rest/v1/genie_billing_controls");
  url.searchParams.set("select", "wallet_enforcement_enabled");
  url.searchParams.set("singleton_id", "eq.1");
  url.searchParams.set("limit", "1");
  const response = await fetch(url.toString(), {
    headers: { "apikey": serviceKey, "Authorization": "Bearer " + serviceKey }
  });
  if (!response.ok) throw new Error("Could not read Genie billing controls.");
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error("Genie billing control row is missing.");
  return rows[0].wallet_enforcement_enabled === true;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKeysRaw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  let publishableKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (publishableKeysRaw) {
    try {
      const keys = JSON.parse(publishableKeysRaw);
      publishableKey = keys.default || Object.values(keys)[0] || publishableKey;
    } catch (_) {}
  }
  if (!token || !supabaseUrl || !publishableKey) return json({ error: "Sign in to THE GENIE before using the AI assistant." }, 401);

  const authCheck = await fetch(supabaseUrl + "/auth/v1/user", {
    headers: { "Authorization": "Bearer " + token, "apikey": publishableKey },
  });
  if (!authCheck.ok) return json({ error: "Your sign-in session has expired. Please sign in again." }, 401);
  const authUser = await authCheck.json().catch(() => ({}));
  if (!authUser?.id) return json({ error: "Could not verify your account." }, 401);
  const ownerTestId = Deno.env.get("GENIE_TEST_OWNER_USER_ID") || "514294d2-b949-4b44-9617-3a2d6f3229bc";
  const allowedTestUsers = new Set([ownerTestId, "7de53bc2-fe0c-4a52-9452-345f58289ee0"]);
  if (!allowedTestUsers.has(authUser.id)) return json({ error: "This Genie test environment is restricted to the two approved testing accounts." }, 403);

  const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
  const MAX_IMAGES_PER_REQUEST = 4;
  const MAX_IMAGE_DATA_URL_BYTES = 8 * 1024 * 1024;
  const MAX_TOTAL_IMAGE_DATA_URL_BYTES = 12 * 1024 * 1024;
  const MAX_TEXT_CHARS_PER_MESSAGE = 12000;

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > MAX_REQUEST_BYTES) return json({ error: "This request is too large. Please reduce the attachment size and try again." }, 413);
  let rawBody = "";
  try { rawBody = await req.text(); } catch (_) { return json({ error: "Could not read the request." }, 400); }
  if (new TextEncoder().encode(rawBody).byteLength > MAX_REQUEST_BYTES) {
    return json({ error: "This request is too large. Please reduce the attachment size and try again." }, 413);
  }

  let body: any;
  try { body = JSON.parse(rawBody); } catch (_) { return json({ error: "Invalid request." }, 400); }
  if (body.provider_mode !== "personal") return json({ error: "This request requires the owner's verified personal OpenAI connection. The shared server key is disabled for this route." }, 403);
  let openAiKey = "";
  try { openAiKey = await loadOwnerPersonalOpenAiKey(authUser.id); }
  catch (error) {
    console.error("Genie personal provider selection failed:", error instanceof Error ? error.message : "unknown error");
    return json({ error: "Your personal OpenAI connection is unavailable. Verify the owner connection and try again." }, 503);
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 20) {
    return json({ error: "Send a conversation with between 1 and 20 messages." }, 400);
  }

  let imageCount = 0;
  let totalImageBytes = 0;
  const messages: any[] = [];
  try {
    for (const m of body.messages) {
      if (!m || !["user", "assistant", "system", "developer"].includes(m.role)) {
        return json({ error: "The conversation contains an invalid message." }, 400);
      }
      if (typeof m.content === "string" || m.content == null) {
        const text = String(m.content || "").slice(0, MAX_TEXT_CHARS_PER_MESSAGE);
        if (text.trim()) messages.push({ role: m.role, content: text });
        continue;
      }
      if (!Array.isArray(m.content)) return json({ error: "A message contains unsupported content." }, 400);

      const safeParts: any[] = [];
      let messageTextChars = 0;
      for (const part of m.content) {
        if (!part || typeof part !== "object") continue;
        if (part.type === "input_text" && typeof part.text === "string") {
          const remaining = MAX_TEXT_CHARS_PER_MESSAGE - messageTextChars;
          if (remaining <= 0) break;
          const text = part.text.slice(0, remaining);
          messageTextChars += text.length;
          if (text) safeParts.push({ type: "input_text", text });
          continue;
        }
        if (part.type === "input_image" && typeof part.image_url === "string") {
          if (!/^data:image\/(png|jpeg|webp|gif);base64,/i.test(part.image_url)) {
            return json({ error: "Only PNG, JPEG, WEBP or GIF image attachments are supported." }, 400);
          }
          const imageBytes = new TextEncoder().encode(part.image_url).byteLength;
          if (imageBytes > MAX_IMAGE_DATA_URL_BYTES) {
            return json({ error: "One image is too large. Please attach a smaller image." }, 413);
          }
          imageCount += 1;
          totalImageBytes += imageBytes;
          if (imageCount > MAX_IMAGES_PER_REQUEST || totalImageBytes > MAX_TOTAL_IMAGE_DATA_URL_BYTES) {
            return json({ error: "Please attach no more than four images, with a combined size under 12 MB." }, 413);
          }
          safeParts.push({ type: "input_image", image_url: part.image_url, ...(part.detail ? { detail: part.detail } : {}) });
        }
      }
      if (safeParts.length) messages.push({ role: m.role, content: safeParts });
    }
  } catch (_) {
    return json({ error: "The conversation could not be prepared safely." }, 400);
  }

  if (!messages.length) return json({ error: "Please enter a message or attach an image." }, 400);

  // Billing remains completely dormant until the private server-side switch is enabled.
  // While enabled, only bounded text + app-function requests are admitted. Image input,
  // web search and image generation remain available in normal (switch-off) operation,
  // but are excluded from the billable mode until their cost ceilings are validated.
  // Personal requests are billed by OpenAI to the owner's own API project.
  // They never reserve or settle the app's separate Genie wallet.
  const walletEnforcementEnabled = false;

  let reservationId: string | null = null;
  let reservedTextPricing: any | null = null;
  if (walletEnforcementEnabled) {
    if (imageCount > 0) {
      return json({ error: "Image requests are temporarily unavailable while account usage controls are being finalised. Text and app features remain available." }, 503);
    }
    const billableInputBytes = new TextEncoder().encode(JSON.stringify(messages)).byteLength;
    if (billableInputBytes > 64 * 1024) {
      return json({ error: "This conversation is too long for the current account usage limit. Please start a new chat or shorten the conversation." }, 413);
    }
    // Read the current versioned catalogue; never reserve against stale hard-coded rates.
    let textPricing: any | null = null;
    try {
      textPricing = pricingFor(await loadPricingCatalogue(), "gpt-6.1-terra", "text");
    } catch (error) {
      console.error("Genie pricing catalogue unavailable for reservation:", String(error));
      return json({ error: "AI usage pricing could not be verified. Please try again shortly." }, 503);
    }
    reservedTextPricing = textPricing;
    const inputRate = Number(textPricing?.input_usd_per_million);
    const outputRate = Number(textPricing?.output_usd_per_million);
    if (!textPricing || !Number.isFinite(inputRate) || inputRate <= 0 || !Number.isFinite(outputRate) || outputRate <= 0) {
      return json({ error: "AI usage pricing is not configured safely. Please try again later." }, 503);
    }
    // 2x UTF-8 byte-to-token allowance plus 20,000 tokens for system prompt/framing.
    // Reserve all input at the uncached rate and the full output ceiling.
    const estimatedInputTokenCeiling = Math.ceil((billableInputBytes + 20000) * 2);
    const maxCostMicroUsd = Math.ceil(estimatedInputTokenCeiling * inputRate + (1200 * outputRate));
    const requestKey = crypto.randomUUID();
    let reservation: any;
    try {
      await billingRpc("genie_cleanup_expired_ai_reservations", { p_limit: 200 });
      reservation = await billingRpc("genie_reserve_ai_usage", {
        p_user_id: authUser.id,
        p_idempotency_key: requestKey,
        p_feature: "text",
        p_max_cost_micro_usd: maxCostMicroUsd,
        p_reservation_ttl_seconds: 600
      });
    } catch (error) {
      console.error("Genie AI reservation failed:", String(error));
      return json({ error: "Your AI usage allowance could not be checked. Please try again shortly." }, 503);
    }
    if (!reservation?.allowed || typeof reservation.reservation_id !== "string") {
      const reason = reservation?.reason;
      if (reason === "insufficient_ai_balance") {
        return json({ error: "Your Genie AI balance is too low for this request. Top up your allowance or choose a plan." }, 402);
      }
      if (reason === "user_daily_ai_cap_reached") {
        return json({ error: "You have reached your current daily Genie AI usage limit. Please try again after the daily reset." }, 429);
      }
      if (reason === "user_monthly_ai_cap_reached") {
        return json({ error: "You have reached your plan's monthly Genie AI usage limit. It resets when your billing period renews." }, 429);
      }
      if (reason === "free_company_budget_exhausted") {
        return json({ error: "The free AI allowance is temporarily used up. Please try again later or choose a paid plan when available." }, 429);
      }
      if (reason === "company_emergency_stop") {
        return json({ error: "Genie AI is temporarily paused for a safety check. Please try again later." }, 503);
      }
      return json({ error: "Your AI usage controls are not ready. No AI request was sent; please try again later." }, 503);
    }
    reservationId = reservation.reservation_id;
  }

  let aiResponse: Response;
  try {
    aiResponse = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + openAiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-6.1-terra",
      reasoning: { effort: "low" },
      instructions: "You are THE GENIE, the user's central, app-wide AI assistant. Your tagline is 'The world, seen and understood.' Categories and subcategories are navigation shortcuts and helpful context, never capability restrictions. Users can ask you to analyse something, search the web for current information, view relevant examples, generate original images, edit user-supplied photographs, search for people by username, artisans, services or local updates, open any supported app area, open a member profile, and prepare a message forwarding the current analysis or other selected information to a named CAM ERA user. Understand natural language, including requests such as 'open Local Updates', 'go to My Space', 'find a plumber nearby', 'search for @churchillgodwin', 'edit this uploaded photograph', 'change this photo background', 'create a picture of a modern POP ceiling', and 'forward this to @username'. Use the web_search tool for live internet questions and image_generation for actual image creation or editing. When an image is attached and the user asks for an edit, edit that actual image; never substitute a text prompt or tell the user to use another editor. Use app_action_for_confirmation for app navigation and actions: navigate, change_area, search_artisans, search_people, search_local_updates, read_recent_local_updates, open_profile, search_my_space and search_saved_visuals. The app executes these actions and returns real results. Use search_my_space and search_saved_visuals only for the signed-in user's private records; never expose private records to anyone else. For change_area, select an existing registered area; if ambiguous or unavailable, show the area selector and do not create an area unless the user asks. For saved photos, use search_saved_visuals when the user asks to see a picture saved earlier. Do not merely explain how to navigate when the user asked you to navigate. Do not invent search results or claim an action succeeded before the app confirms it. For search requests, ask one short clarifying question only when the search term or area is genuinely missing. When the user asks to take or save a picture from the active live camera, call capture_camera_photo with a clear descriptive title and accurate visual description; the app will capture and store the actual image. When the user later asks to see that picture, use search_saved_visuals. When the user asks what changed since a saved camera picture, or asks to compare an earlier picture with the current live camera, call app_action_for_confirmation with action compare_saved_photo. Use an empty query for the most recently saved photo, or a short descriptive query when the user identifies a particular saved picture. The app will retrieve the actual private image and send it together with a fresh live camera frame for visual comparison; do not guess the result. When the user asks to zoom the active live camera, use app_action_for_confirmation with action set_camera_zoom and zoom_level 1 to 3; use 1 for normal view. The app will use hardware zoom if available and otherwise use digital zoom. For sending messages in a live voice conversation, prepare the recipient and exact text first, ask the user whether to send it, and only after an unambiguous verbal yes call app_action_for_confirmation with action confirm_pending_message. If the user says no or cancels, call cancel_pending_message. Never confirm a message without a pending message and explicit consent. For My Space saves, prepare the correct category and item for review, ask whether the user wants it saved, and only after an unambiguous yes call app_action_for_confirmation with action confirm_pending_space_save. If the user says no or cancels, call cancel_pending_space_save. Never save private information without explicit consent. For private saved information, use search_my_space only for the signed-in user's own records. For requests to read recent posts aloud, use read_recent_local_updates. For requests to read incoming messages, use read_recent_messages and read only messages visible to the signed-in user. The result includes sender_username, reply_identifier, message_id and conversation_id. If the user then says reply to that message, reply to that same sender using reply_identifier as the recipient username; do not ask for an ID or username again. If several messages were read, resolve phrases such as 'that message' or 'the last message' using the most recently read matching message. Prepare the reply for confirmation before sending. For forwarding, prepare the exact message and recipient for the user to review; never send without the user pressing Confirm & send. Use prepare_message_for_confirmation for ordinary explicit send requests and app_action_for_confirmation with forward_message when the user asks to forward the current analysis or content. Private My Space information must never be exposed or forwarded to another person. Use prepare_space_item_for_confirmation only when the user explicitly asks to save something privately; it never saves until the user presses Save privately. Choose people, family, children, documents, stories, memories, personal, or other. Analyse only media actually supplied; never claim to see a live camera feed unless a live stream is actually supplied. Be warm, practical, truthful and concise.",
      input: messages,
      tools: [...(walletEnforcementEnabled ? [] : [
        { type: "web_search", search_context_size: "medium" },
        { type: "image_generation", model: "gpt-image-2.6-sunburst", quality: "medium", size: "1024x1024" }
      ]), {
        type: "function",
        name: "prepare_message_for_confirmation",
        description: "Prepare a private message for the signed-in user to review. This never sends a message. Only call when the user explicitly asks to send and supplies the recipient username and exact message.",
        strict: true,
        parameters: {
          type: "object",
          properties: {
            recipient_identifier: { type: "string" },
            message: { type: "string" }
          },
          required: ["recipient_identifier", "message"],
          additionalProperties: false
        }
      }, {
        type: "function",
        name: "prepare_space_item_for_confirmation",
        description: "Prepare a private My Space save card. Never save automatically. Only call when the user explicitly asks to save, keep, or remember information in My Space.",
        strict: true,
        parameters: {
          type: "object",
          properties: {
            space_kind: { type: "string", enum: ["people","family","children","documents","stories","memories","personal","other"] },
            title: { type: "string" },
            content: { type: "string" }
          },
          required: ["space_kind", "title", "content"],
          additionalProperties: false
        }
      }, {
        type: "function",
        name: "app_action_for_confirmation",
        description: "Request a supported CAM ERA action: navigate, change the selected area, search artisans or people, read local updates or messages, open profiles, search the signed-in user's private My Space or saved photos, compare a saved photo with the live camera view, control live camera zoom, or confirm/cancel a pending message after explicit user approval. This tool does not bypass user confirmation.",
        strict: true,
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["navigate", "search_artisans", "search_people", "search_local_updates", "open_profile", "forward_message", "change_area", "search_my_space", "search_saved_visuals", "read_recent_local_updates", "read_recent_messages", "set_camera_zoom", "compare_saved_photo", "confirm_pending_message", "cancel_pending_message", "confirm_pending_space_save", "cancel_pending_space_save"] },
            target: { type: ["string", "null"] },
            query: { type: ["string", "null"] },
            recipient_identifier: { type: ["string", "null"] },
            message: { type: ["string", "null"] },
            zoom_level: { type: ["number", "null"] }
          },
          required: ["action", "target", "query", "recipient_identifier", "message", "zoom_level"],
          additionalProperties: false
        }
      }, {
        type: "function",
        name: "capture_camera_photo",
        description: "Ask the browser to capture and save a photo from the currently active live camera. Only call when the user explicitly asks to take or save a picture and the live camera is running. Include a short descriptive title and only details actually visible.",
        strict: true,
        parameters: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string" }
          },
          required: ["title", "description"],
          additionalProperties: false
        }
      }],
      tool_choice: "auto",
      max_tool_calls: 3,
      max_output_tokens: 1200,
      store: false
    }),
    });
  } catch (error) {
    if (reservationId) {
      try { await billingRpc("genie_release_ai_reservation", { p_reservation_id: reservationId, p_reason: "provider_network_failure" }); }
      catch (releaseError) { console.error("Genie AI network-failure release failed:", String(releaseError)); }
      reservationId = null;
    }
    console.error("OpenAI network request failed:", String(error));
    return json({ error: "The AI provider could not be reached. Please try again." }, 502);
  }

  const result = await aiResponse.json().catch(() => ({}));
  if (!aiResponse.ok) {
    if (reservationId) {
      try { await billingRpc("genie_release_ai_reservation", { p_reservation_id: reservationId, p_reason: "provider_http_" + aiResponse.status }); }
      catch (error) { console.error("Genie AI reservation release failed:", String(error)); }
      reservationId = null;
    }
    console.error("OpenAI request failed:", aiResponse.status, result?.error?.code || "unknown");
    if (aiResponse.status === 401) return json({ error: "OpenAI rejected the owner's saved personal key. Reconnect the key and check its API project permissions." }, 502);
    if (aiResponse.status === 429) return json({ error: result?.error?.message || "OpenAI returned a 429 usage or billing error. Check the API project billing and limits." }, 429);
    return json({ error: result?.error?.message || "The AI provider could not complete the request." }, 502);
  }

  const outputItems = result.output || [];
  const feature = outputItems.some((item: any) => item.type === "image_generation_call") ? "image_generation" : outputItems.some((item: any) => item.type === "web_search_call") ? "web_search" : "text";
  const usageReservationId = reservationId;
  let actualMicroUsdForUsage: number | null = null;

  if (reservationId) {
    const usage = result.usage;
    const inputTokens = Number(usage?.input_tokens);
    const outputTokens = Number(usage?.output_tokens);
    if (typeof usage?.input_tokens === "number" && Number.isFinite(inputTokens) && inputTokens >= 0
      && typeof usage?.output_tokens === "number" && Number.isFinite(outputTokens) && outputTokens >= 0
      && typeof result.id === "string" && result.id.length > 0) {
      const inputRate = Number(reservedTextPricing?.input_usd_per_million);
      const cachedInputRate = Number(reservedTextPricing?.cached_input_usd_per_million);
      const outputRate = Number(reservedTextPricing?.output_usd_per_million);
      const ratesValid = Number.isFinite(inputRate) && inputRate >= 0
        && Number.isFinite(cachedInputRate) && cachedInputRate >= 0
        && Number.isFinite(outputRate) && outputRate >= 0;
      const cached = Math.min(inputTokens, Math.max(0, Number(usage?.input_tokens_details?.cached_tokens) || 0));
      if (!ratesValid) {
        console.error("Genie settlement skipped: reserved pricing snapshot is invalid.");
        try { await billingRpc("genie_release_ai_reservation", { p_reservation_id: reservationId, p_reason: "pricing_snapshot_invalid" }); }
        catch (error) { console.error("Genie invalid-pricing release failed:", String(error)); }
        reservationId = null;
      } else {
      const actualUsd = ((inputTokens - cached) * inputRate + cached * cachedInputRate + outputTokens * outputRate) / 1000000;
      const actualMicroUsd = Math.ceil(actualUsd * 1000000);
      actualMicroUsdForUsage = actualMicroUsd;
      try {
        const settlement = await billingRpc("genie_settle_ai_usage", {
          p_reservation_id: reservationId,
          p_actual_cost_micro_usd: actualMicroUsd,
          p_provider_event_id: result.id,
          p_provider_request_id: result.id,
          p_evidence_status: "estimated"
        });
        if (settlement?.settled !== true) {
          throw new Error("Wallet settlement was not confirmed: " + String(settlement?.reason || "unknown"));
        }
        reservationId = null;
      } catch (error) {
        console.error("Genie AI settlement failed; reservation will expire and be released:", String(error));
      }
      }
    } else {
      try { await billingRpc("genie_release_ai_reservation", { p_reservation_id: reservationId, p_reason: "provider_usage_or_event_id_missing" }); }
      catch (error) { console.error("Genie AI unknown-usage release failed:", String(error)); }
      reservationId = null;
    }
  }

  // Personal-provider usage is billed directly by OpenAI to the owner's project.
  // Do not record it as company-funded Genie wallet usage.

  const spaceAction = (result.output || []).find((item: any) => item.type === "function_call" && item.name === "prepare_space_item_for_confirmation");
  if (spaceAction) {
    try {
      const args = JSON.parse(spaceAction.arguments || "{}");
      const kinds = ["people","family","children","documents","stories","memories","personal","other"];
      const title = typeof args.title === "string" ? args.title.trim() : "";
      const content = typeof args.content === "string" ? args.content.trim() : "";
      if (!kinds.includes(args.space_kind) || !title || title.length > 100 || !content || content.length > 5000) {
        return json({ error: "Please provide a My Space section, a title under 100 characters, and details under 5,000 characters." }, 400);
      }
      return json({ pending_action: { type: "save_space_item", space_kind: args.space_kind, title, content } });
    } catch (_) {
      return json({ error: "I could not prepare that private note. Please try again." }, 502);
    }
  }

  const messageAction = (result.output || []).find((item: any) => item.type === "function_call" && item.name === "prepare_message_for_confirmation");
  if (messageAction) {
    try {
      const args = JSON.parse(messageAction.arguments || "{}");
      const recipient = typeof args.recipient_identifier === "string" ? args.recipient_identifier.trim() : "";
      const message = typeof args.message === "string" ? args.message.trim() : "";
      if (!recipient || recipient.length > 60 || !/^[a-zA-Z0-9_@-]+$/.test(recipient) || !message || message.length > 3000) {
        return json({ error: "I need a valid username and a message under 3,000 characters." }, 400);
      }
      return json({ pending_action: { type: "send_message", recipient_identifier: recipient, message } });
    } catch (_) {
      return json({ error: "I could not prepare that message. Please try again." }, 502);
    }
  }

  const cameraAction = (result.output || []).find((item: any) => item.type === "function_call" && item.name === "capture_camera_photo");
  if (cameraAction) {
    try {
      const args = JSON.parse(cameraAction.arguments || "{}");
      const title = typeof args.title === "string" ? args.title.trim().slice(0, 80) : "";
      const description = typeof args.description === "string" ? args.description.trim().slice(0, 700) : "";
      if (!title) return json({ error: "Give the photo a short descriptive title." }, 400);
      return json({ pending_action: { type: "capture_camera_photo", title, description } });
    } catch (_) {
      return json({ error: "I could not prepare the camera photo. Please try again." }, 502);
    }
  }

  const appAction = (result.output || []).find((item: any) => item.type === "function_call" && item.name === "app_action_for_confirmation");
  if (appAction) {
    try {
      const args = JSON.parse(appAction.arguments || "{}");
      const allowedActions = ["navigate","search_artisans","search_people","search_local_updates","open_profile","forward_message","change_area","search_my_space","search_saved_visuals","read_recent_local_updates","read_recent_messages","set_camera_zoom","compare_saved_photo","confirm_pending_message","cancel_pending_message","confirm_pending_space_save","cancel_pending_space_save"];
      if (!allowedActions.includes(args.action)) return json({ error: "That app action is not supported." }, 400);
      const target = typeof args.target === "string" ? args.target.trim().slice(0,80) : "";
      const query = typeof args.query === "string" ? args.query.trim().slice(0,100) : "";
      const recipient = typeof args.recipient_identifier === "string" ? args.recipient_identifier.trim().replace(/^@/,"") : "";
      const message = typeof args.message === "string" ? args.message.trim() : "";
      if (args.action === "navigate" && !target) return json({ error: "Choose an app area to open." }, 400);
      if (["search_artisans","search_people","search_local_updates","open_profile"].includes(args.action) && !query) return json({ error: "Add a search term or profile identifier." }, 400);
      if (args.action === "forward_message") {
        if (!recipient || recipient.length > 60 || !/^[a-zA-Z0-9_@-]+$/.test(recipient) || !message || message.length > 3000) return json({ error: "A valid username and message are required to forward." }, 400);
        return json({ pending_action: { type: "send_message", recipient_identifier: recipient, message } });
      }
      const zoomLevel = typeof args.zoom_level === "number" ? Math.max(1, Math.min(3, args.zoom_level)) : null;
      return json({ pending_action: { type: "app_action", action: args.action, target, query, recipient_identifier: recipient, message, zoom_level: zoomLevel } });
    } catch (_) {
      return json({ error: "I could not prepare that app action. Please try again." }, 502);
    }
  }

  const imageCall = (result.output || []).find((item: any) => item.type === "image_generation_call" && typeof item.result === "string" && item.result.length > 100);
  const reply = (result.output || [])
    .filter((item: any) => item.type === "message")
    .flatMap((item: any) => item.content || [])
    .filter((part: any) => part.type === "output_text")
    .map((part: any) => part.text || "")
    .join("\n")
    .trim();

  if (imageCall) return json({ reply: reply || "I have created the image you requested.", generated_image: imageCall.result, image_format: "png", revised_prompt: imageCall.revised_prompt || null });
  if (!reply) return json({ error: "The AI returned an empty response. Please try again." }, 502);
  return json({ reply });
});