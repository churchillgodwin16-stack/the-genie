"use strict";

const http = require("node:http");
const crypto = require("node:crypto");
const { WebSocket, WebSocketServer } = require("ws");
const { findPrice, numeric, calculateRealtimeUsage, calculateTranscriptionUsage } = require("./pricing");
const { verifyHealthTicket } = require("./health");
const { requireSingleSession, hasReachedReservationCap } = require("./session");

const PORT = Number(process.env.PORT || 8080);
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
const MONITOR_SECRET = process.env.GENIE_REALTIME_MONITOR_SECRET || "";
const ALLOWED_ORIGINS = new Set((process.env.ALLOWED_ORIGINS || "https://churchillgodwin16-stack.github.io").split(",").map(x => x.trim()).filter(Boolean));

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !OPENAI_API_KEY || !MONITOR_SECRET) {
  throw new Error("SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY and GENIE_REALTIME_MONITOR_SECRET are required.");
}

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ ok: true, service: "genie-realtime-monitor" }));
    return;
  }
  if (req.url === "/health/billing") {
    try {
      verifyHealthTicket(req.headers["x-genie-monitor-health-ticket"], MONITOR_SECRET);
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: true, service: "genie-realtime-monitor", billing_ready: true }));
    } catch (_) {
      res.writeHead(403, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: false, billing_ready: false }));
    }
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 16384 });
server.on("upgrade", (req, socket, head) => {
  const origin = req.headers.origin || "";
  if (req.url !== "/monitor" || !ALLOWED_ORIGINS.has(origin)) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
});

function send(ws, value) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value));
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized + "=".repeat((4 - normalized.length % 4) % 4), "base64");
}

function verifyTicket(ticket) {
  if (typeof ticket !== "string" || ticket.length > 4096) throw new Error("Invalid monitor ticket.");
  const parts = ticket.split(".");
  if (parts.length !== 2) throw new Error("Invalid monitor ticket.");
  const expected = crypto.createHmac("sha256", MONITOR_SECRET).update(parts[0]).digest();
  const supplied = decodeBase64Url(parts[1]);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) throw new Error("Monitor ticket signature is invalid.");
  const payload = JSON.parse(decodeBase64Url(parts[0]).toString("utf8"));
  if (!payload || typeof payload !== "object") throw new Error("Monitor ticket payload is invalid.");
  if (!Number.isInteger(payload.expires_at) || payload.expires_at < Math.floor(Date.now() / 1000)) throw new Error("Monitor ticket expired.");
  if (typeof payload.user_id !== "string" || typeof payload.call_id !== "string" || typeof payload.nonce !== "string") throw new Error("Monitor ticket is incomplete.");
  if (!/^rtc_[A-Za-z0-9_-]{8,200}$/.test(payload.call_id)) throw new Error("Invalid provider call ID.");
  if (!["realtime_voice", "realtime_camera"].includes(payload.feature)) throw new Error("Invalid Realtime feature.");
  payload.max_seconds = Math.max(30, Math.min(3600, Number(payload.max_seconds) || 600));
  return payload;
}

async function supabaseRequest(path, options = {}) {
  const response = await fetch(SUPABASE_URL + path, {
    ...options,
    headers: {
      "apikey": SUPABASE_SERVICE_ROLE_KEY,
      "Authorization": "Bearer " + SUPABASE_SERVICE_ROLE_KEY,
      ...(options.headers || {})
    }
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) {}
  if (!response.ok) throw new Error("Supabase request failed (" + response.status + "): " + text.slice(0, 300));
  return { response, data };
}

async function getSession(payload) {
  const q = new URLSearchParams({
    select: "id,user_id,provider_call_id,provider_session_id,feature,model,transcription_model,status,max_duration_seconds,monitor_nonce,reservation_id",
    user_id: "eq." + payload.user_id,
    provider_call_id: "eq." + payload.call_id,
    monitor_nonce: "eq." + payload.nonce,
    limit: "1"
  });
  const result = await supabaseRequest("/rest/v1/genie_realtime_sessions?" + q.toString());
  return requireSingleSession(result.data);
}

async function getReservationDetails(session) {
  if (!session.reservation_id) return { cap_micro_usd: 0, pass_entitlement_id: null };
  const q = new URLSearchParams({
    select: "id,user_id,status,reserved_cost_micro_usd,expires_at,first_look_pass_entitlement_id",
    id: "eq." + session.reservation_id,
    user_id: "eq." + session.user_id,
    limit: "1"
  });
  const result = await supabaseRequest("/rest/v1/genie_ai_usage_reservations?" + q.toString());
  const reservation = requireSingleSession(result.data);
  const cap = Number(reservation.reserved_cost_micro_usd);
  if (reservation.status !== "reserved" || !Number.isSafeInteger(cap) || cap <= 0
      || !reservation.expires_at || Date.parse(reservation.expires_at) <= Date.now()) {
    throw new Error("Realtime wallet reservation is not open or has no valid cost ceiling.");
  }
  return { cap_micro_usd: cap, pass_entitlement_id: reservation.first_look_pass_entitlement_id || null };
}

async function getFirstLookPassStatus(session) {
  const q = new URLSearchParams({
    select: "id,status",
    id: "eq." + session.first_look_pass_entitlement_id,
    user_id: "eq." + session.user_id,
    limit: "1"
  });
  const result = await supabaseRequest("/rest/v1/genie_first_look_pass_entitlements?" + q.toString());
  return requireSingleSession(result.data).status;
}

async function recordProviderUsage(session, eventId, usage, pricingRows, feature = session.feature, model = session.model) {
  if (!eventId || !usage || typeof usage !== "object") throw new Error("Provider usage event ID or usage payload is missing.");
  let cost;
  let inputTokens = 0;
  let outputTokens = 0;
  let audioSecondsForRow = 0;
  let pricingVersion = "unverified";
  if (feature === "realtime_transcription") {
    const calc = calculateTranscriptionUsage(usage, pricingRows, model || session.transcription_model || "gpt-4o-mini-transcribe");
    cost = calc.cost_usd;
    inputTokens = calc.input_tokens;
    outputTokens = calc.output_tokens;
    audioSecondsForRow = calc.audio_seconds;
    pricingVersion = calc.pricing_version;
  } else {
    const calc = calculateRealtimeUsage(usage, pricingRows);
    cost = calc.cost_usd;
    inputTokens = calc.input_tokens;
    outputTokens = calc.output_tokens;
    pricingVersion = calc.pricing_version;
  }
  if (!Number.isFinite(cost) || cost < 0) throw new Error("Provider usage cost is invalid.");
  const payload = {
    user_id: session.user_id,
    reservation_id: session.reservation_id || null,
    feature,
    model,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    audio_seconds: feature === "realtime_transcription" ? audioSecondsForRow : 0,
    image_frames: 0,
    estimated_cost_usd: cost,
    raw_usage: { ...usage, _genie_metering: { source: "provider_sideband", billing_status: "confirmed", pricing_version: pricingVersion } },
    provider_event_id: eventId,
    accounting_source: "provider_sideband",
    billing_status: "confirmed",
    pricing_version: pricingVersion,
    provider_request_id: eventId,
    actual_cost_micro_usd: Math.ceil(cost * 1000000)
  };
  const q = new URLSearchParams({ on_conflict: "user_id,feature,provider_event_id" });
  const result = await supabaseRequest("/rest/v1/genie_ai_usage_events?" + q.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json", "Prefer": "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify(payload)
  });
  return Array.isArray(result.data) && result.data.length === 1 ? Math.ceil(cost * 1000000) : 0;
}

async function patchSession(id, values, status = null) {
  const q = new URLSearchParams({ id: "eq." + id });
  if (status) q.set("status", "eq." + status);
  const result = await supabaseRequest("/rest/v1/genie_realtime_sessions?" + q.toString(), {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Prefer": "return=representation" },
    body: JSON.stringify(values)
  });
  return Array.isArray(result.data) && result.data.length > 0;
}

async function hangupCall(callId) {
  const response = await fetch("https://api.openai.com/v1/realtime/calls/" + encodeURIComponent(callId) + "/hangup", {
    method: "POST",
    headers: { "Authorization": "Bearer " + OPENAI_API_KEY }
  });
  return response.ok;
}

wss.on("connection", client => {
  let upstream = null;
  let session = null;
  let payload = null;
  let pricingRows = [];
  let authenticated = false;
  let finalizing = false;
  let closing = false;
  let sessionClaimed = false;
  let hangupOnDisconnect = true;
  let usageCapStopScheduled = false;
  let passStatusCheckRunning = false;
  let usageAccountingFailed = false;
  let providerClosedConfirmed = false;
  let totalCostMicroUsd = 0;
  let responseCount = 0;
  let usageEvidenceCount = 0;
  let usageQueue = Promise.resolve();
  let lastEventId = null;
  let durationTimer = null;
  let pingTimer = null;
  let passStatusTimer = null;

  const fail = (message, shouldHangup = true) => {
    hangupOnDisconnect = shouldHangup;
    send(client, { type: "monitor_error", message });
    if (shouldHangup && payload?.call_id) {
      void finalize("monitor_setup_failed", true);
      return;
    }
    try { client.close(1011, "monitor setup failed"); } catch (_) {}
  };

  const enqueueUsage = task => {
    usageQueue = usageQueue.then(async () => {
      if (!finalizing && !usageCapStopScheduled) await task();
    }).catch(error => {
      usageAccountingFailed = true;
      console.error("Genie Realtime usage queue failed:", error.message);
      send(client, { type: "monitor_error", message: "Live usage accounting could not be confirmed. The session will be stopped for safety." });
      void finalize("usage_accounting_failed", true);
    });
  };

  const finalize = async (reason, callHangup = true) => {
    if (closing || finalizing) return;
    closing = true;
    if (durationTimer) clearTimeout(durationTimer);
    if (pingTimer) clearInterval(pingTimer);
    if (passStatusTimer) clearInterval(passStatusTimer);
    let confirmed = providerClosedConfirmed;
    if (callHangup && payload?.call_id) {
      try { confirmed = (await hangupCall(payload.call_id)) || confirmed; } catch (_) {}
    }
    if (confirmed) await new Promise(resolve => setTimeout(resolve, 2000));
    let drainedQueue;
    do {
      drainedQueue = usageQueue;
      await drainedQueue;
    } while (drainedQueue !== usageQueue);
    finalizing = true;
    if (session) {
      try {
        const fullyConfirmed = confirmed && !usageAccountingFailed && usageEvidenceCount > 0;
        await patchSession(session.id, {
          status: fullyConfirmed || (reason === "provider_closed" && !usageAccountingFailed) ? "closed" : "unverified",
          finalization_status: fullyConfirmed ? "confirmed" : "unconfirmed",
          closed_at: new Date().toISOString(),
          total_cost_micro_usd: totalCostMicroUsd,
          final_usage: { reason, responses: responseCount, usage_events: usageEvidenceCount, total_cost_micro_usd: totalCostMicroUsd, finalization_confirmed: fullyConfirmed },
          last_provider_event_id: lastEventId
        });

        if (session.reservation_id) {
          if (fullyConfirmed) {
            try {
              const settlement = await supabaseRequest("/rest/v1/rpc/genie_settle_ai_usage", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  p_reservation_id: session.reservation_id,
                  p_actual_cost_micro_usd: totalCostMicroUsd,
                  p_provider_event_id: payload.call_id,
                  p_provider_request_id: session.provider_session_id || payload.call_id,
                  p_evidence_status: "confirmed"
                })
              });
              if (settlement.data?.settled !== true) {
                console.error("Realtime wallet settlement was not confirmed:", settlement.data?.reason || "unknown");
              }
            } catch (error) {
              console.error("Realtime wallet settlement failed; reservation expiry cleanup will release any remaining hold:", error.message);
            }
          } else {
            try {
              const release = await supabaseRequest("/rest/v1/rpc/genie_release_ai_reservation", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  p_reservation_id: session.reservation_id,
                  p_reason: (!authenticated ? "setup_failed:monitor_attach_failed:" : "realtime_finalization_unconfirmed:") + reason
                })
              });
              if (release.data?.released !== true) {
                console.error("Realtime wallet reservation release was not confirmed:", release.data?.reason || "unknown");
              }
            } catch (error) {
              console.error("Realtime wallet reservation release failed; expiry cleanup will retry:", error.message);
            }
          }
        }
      } catch (error) {
        console.error("Could not finalize Genie Realtime session:", error.message);
      }
    }
    if (reason === "duration_limit") send(client, { type: "session_limit_reached" });
    else if (authenticated) send(client, { type: "session_ended", reason, finalization_confirmed: confirmed });
    try { if (upstream && upstream.readyState === WebSocket.OPEN) upstream.close(); } catch (_) {}
    try { if (client.readyState === WebSocket.OPEN) client.close(1000, "session ended"); } catch (_) {}
  };

  client.on("message", async raw => {
    if (authenticated) return;
    try {
      const message = JSON.parse(raw.toString());
      if (message.type !== "authenticate") return fail("Monitor authentication is required.");
      payload = verifyTicket(message.ticket);
      session = await getSession(payload);
      if (finalizing) return;
      if (session.status === "attached" || session.status === "closed") {
        return fail("This live monitor ticket has already been claimed.", false);
      }
      if (session.status !== "issued") {
        throw new Error("Realtime session is not in an attachable state.");
      }
      const reservationDetails = await getReservationDetails(session);
      session.reservation_cap_micro_usd = reservationDetails.cap_micro_usd;
      session.first_look_pass_entitlement_id = reservationDetails.pass_entitlement_id;
      if (session.first_look_pass_entitlement_id && await getFirstLookPassStatus(session) !== "active") {
        throw new Error("First Look Pass is no longer active.");
      }
      if (session.feature !== payload.feature || session.max_duration_seconds !== payload.max_seconds) {
        throw new Error("Monitor ticket does not match the stored session.");
      }
      const claimed = await patchSession(session.id, { status: "attached", attached_at: new Date().toISOString() }, "issued");
      if (!claimed) return fail("This monitor ticket has already been claimed.", false);
      sessionClaimed = true;
      pricingRows = await loadPricing();
      if (finalizing) return;
      upstream = new WebSocket("wss://api.openai.com/v1/realtime?call_id=" + encodeURIComponent(payload.call_id), {
        headers: { "Authorization": "Bearer " + OPENAI_API_KEY }
      });
      const connectTimer = setTimeout(() => fail("Could not attach to the live provider session."), 10000);
      upstream.on("message", async data => {
        if (finalizing) return;
        let event;
        try { event = JSON.parse(data.toString()); } catch (_) { return; }
        if (event.type === "session.created") {
          clearTimeout(connectTimer);
          const providerSessionId = event.session?.id;
          if (typeof providerSessionId !== "string" || !/^sess_[A-Za-z0-9_-]{8,160}$/.test(providerSessionId)
            || (session.provider_session_id && session.provider_session_id !== providerSessionId)) {
            await finalize("invalid_provider_session", true);
            return;
          }
          try {
            const updated = await patchSession(session.id, {
              provider_session_id: providerSessionId,
              status: "attached",
              monitor_error: null
            }, "attached");
            if (!updated) throw new Error("The Realtime session was not in the expected state.");
            authenticated = true;
            send(client, { type: "authenticated", max_seconds: payload.max_seconds });
            durationTimer = setTimeout(() => usageQueue.then(() => finalize("duration_limit", true)), payload.max_seconds * 1000);
            if (session.first_look_pass_entitlement_id) {
              passStatusTimer = setInterval(async () => {
                if (finalizing || passStatusCheckRunning) return;
                passStatusCheckRunning = true;
                try {
                  const passStatus = await getFirstLookPassStatus(session);
                  if (passStatus !== "active") {
                    send(client, { type: "session_limit_reached", reason: "first_look_pass_unavailable" });
                    void finalize("first_look_pass_unavailable", true);
                  }
                } catch (error) {
                  console.error("First Look Pass status check failed:", error.message);
                  send(client, { type: "monitor_error", message: "First Look Pass status could not be verified. The live session was stopped for safety." });
                  void finalize("first_look_pass_status_unverified", true);
                } finally {
                  passStatusCheckRunning = false;
                }
              }, 15000);
            }
            pingTimer = setInterval(() => {
              try { if (client.readyState === WebSocket.OPEN) client.ping(); } catch (_) {}
            }, 25000);
          } catch (error) {
            console.error("Could not attach Genie Realtime session:", error.message);
            await finalize("database_attach_failed", true);
          }
          return;
        }
        if (event.type === "session.closed") {
          providerClosedConfirmed = true;
          lastEventId = event.event_id || lastEventId;
          void finalize("provider_session_closed", false);
          return;
        }
        if (event.type === "response.done" && !event.response?.usage) {
          usageAccountingFailed = true;
          send(client, { type: "monitor_error", message: "The provider did not return usage for a completed live response. The session will be stopped for safety." });
          void finalize("provider_usage_missing", true);
          return;
        }
        if (event.type === "response.done" && event.response?.usage) {
          enqueueUsage(async () => {
            responseCount++;
            lastEventId = event.event_id || event.response.id || lastEventId;
            const added = await recordProviderUsage(session, event.response.id || event.event_id, event.response.usage, pricingRows);
            usageEvidenceCount++;
            totalCostMicroUsd += added;
            await patchSession(session.id, {
              total_cost_micro_usd: totalCostMicroUsd,
              cumulative_usage: { responses: responseCount, total_cost_micro_usd: totalCostMicroUsd },
              last_provider_event_id: lastEventId
            }, "attached");
            if (hasReachedReservationCap(totalCostMicroUsd, session.reservation_cap_micro_usd)) {
              usageCapStopScheduled = true;
              send(client, { type: "session_limit_reached", reason: "usage_cap_reached" });
              setImmediate(() => void finalize("usage_cap_reached", true));
            }
          });
        }
        const isTranscriptionCompleted = event.type === "input_audio_transcription.completed"
          || event.type === "conversation.item.input_audio_transcription.completed";
        if (isTranscriptionCompleted && !event.usage) {
          usageAccountingFailed = true;
          send(client, { type: "monitor_error", message: "The provider did not return usage for input transcription. The live session will be stopped for billing safety." });
          void finalize("transcription_usage_missing", true);
          return;
        }
        if (isTranscriptionCompleted && event.usage) {
          const transcriptionId = event.event_id || event.item_id;
          enqueueUsage(async () => {
            const added = await recordProviderUsage(session, transcriptionId, event.usage, pricingRows, "realtime_transcription", session.transcription_model || "gpt-4o-mini-transcribe");
            usageEvidenceCount++;
            totalCostMicroUsd += added;
            await patchSession(session.id, {
              total_cost_micro_usd: totalCostMicroUsd,
              cumulative_usage: { responses: responseCount, total_cost_micro_usd: totalCostMicroUsd },
              last_provider_event_id: transcriptionId || lastEventId
            }, "attached");
            if (session.reservation_cap_micro_usd > 0 && totalCostMicroUsd >= session.reservation_cap_micro_usd) {
              usageCapStopScheduled = true;
              send(client, { type: "session_limit_reached", reason: "usage_cap_reached" });
              setImmediate(() => void finalize("usage_cap_reached", true));
            }
          });
        }
        if (event.type === "error") send(client, { type: "provider_error", message: event.error?.message || "Realtime provider error." });
      });
      upstream.on("open", () => {});
      upstream.on("error", error => {
        console.error("Genie Realtime sideband socket error:", error.message);
        if (!authenticated) fail("Could not attach the secure usage monitor.");
        else usageQueue.then(() => finalize("sideband_connection_error", true));
      });
      upstream.on("close", () => {
        if (!finalizing) usageQueue.then(() => finalize("provider_closed", false));
      });
    } catch (error) {
      console.error("Genie monitor authentication failed:", error.message);
      fail("The live session could not be securely monitored.");
    }
  });

  client.on("close", () => {
    if (!finalizing && payload?.call_id && hangupOnDisconnect) usageQueue.then(() => finalize("client_disconnected", true));
  });
  client.on("error", () => {
    if (!finalizing && payload?.call_id && hangupOnDisconnect) usageQueue.then(() => finalize("client_socket_error", true));
  });
});

let shuttingDown = false;
function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.warn("Genie Realtime monitor received", signal, "- closing live sessions safely.");
  server.close();
  for (const client of wss.clients) {
    try { client.close(1012, "Realtime monitor restarting"); }
    catch (_) { try { client.terminate(); } catch (_) {} }
  }
  const forceTimer = setTimeout(() => {
    for (const client of wss.clients) {
      try { client.terminate(); } catch (_) {}
    }
    process.exit(1);
  }, 8000);
  forceTimer.unref();
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

server.listen(PORT, "0.0.0.0", () => {
  console.log("Genie Realtime monitor listening on", PORT);
});
