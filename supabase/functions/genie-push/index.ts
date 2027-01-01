import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { buildPushPayload } from "npm:@block65/webcrypto-web-push@2.0.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "https://cmfvslnpgzkkzwqhaagy.supabase.co";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "sb_publishable_bav2mIzVcI_OqsTeGGnWsQ_rbBPN2BV";
const APP_ORIGIN = "https://churchillgodwin16-stack.github.io";
const APP_PATH = "/the-genie/";
const cors = {
  "Access-Control-Allow-Origin": APP_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-genie-push-hook",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: cors });
}
function base64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function randomToken(length = 48) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return base64url(bytes);
}
async function adminRequest(path: string, init: RequestInit = {}) {
  if (!SERVICE_KEY) throw new Error("Supabase service role key is not available to the push function.");
  const headers = new Headers(init.headers || {});
  headers.set("apikey", SERVICE_KEY);
  headers.set("Authorization", "Bearer " + SERVICE_KEY);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(SUPABASE_URL + path, { ...init, headers });
  const text = await response.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) throw new Error("Supabase request failed (" + response.status + "): " + String(data?.message || data?.hint || text).slice(0, 300));
  return data;
}
async function rpc(name: string, args: Record<string, unknown> = {}) {
  return await adminRequest("/rest/v1/rpc/" + name, { method: "POST", body: JSON.stringify(args) });
}
async function getConfig() {
  let config = await rpc("get_genie_push_config");
  if (config?.public_key && config?.private_key && config?.subject) return config;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const rawPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (!privateJwk.d || rawPublic.length !== 65 || rawPublic[0] !== 4) throw new Error("Could not generate a valid VAPID key pair.");
  await rpc("store_genie_push_config", {
    p_public: base64url(rawPublic),
    p_private: privateJwk.d,
    p_hook: randomToken(48),
    p_subject: APP_ORIGIN,
  });
  config = await rpc("get_genie_push_config");
  if (!config?.public_key || !config?.private_key) throw new Error("Push encryption keys could not be initialized.");
  return config;
}
async function authenticateUser(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const response = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers: { "Authorization": "Bearer " + token, "apikey": PUBLIC_KEY },
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null);
  return user?.id ? user : null;
}
async function sendToUser(userId: string, kind: string, senderName: string, eventId: string, eventData: Record<string, string> = {}) {
  const config = await getConfig();
  const rows = await adminRequest("/rest/v1/genie_push_subscriptions?select=id,endpoint,subscription,ai_voice_enabled&user_id=eq." + encodeURIComponent(userId));
  const list = Array.isArray(rows) ? rows : [];
  const title = kind === "friend_request" ? "CAM ERA · Friend request" : kind === "room_invite" ? "CAM ERA · Room invitation" : kind === "ai_complete" ? "CAM ERA · Your creation is ready" : "CAM ERA · New message";
  const body = kind === "friend_request"
    ? "You have a friend request from @" + senderName + ". Open CAM ERA to review it."
    : kind === "room_invite"
      ? "@" + senderName + " invited you to " + (eventData.room_title || "a shared Genie room") + "."
      : kind === "ai_complete"
        ? (eventData.task_title || "Your AI task") + " is complete. Open CAM ERA to view the result."
        : "You have a new message from @" + senderName + ". Open CAM ERA to read it.";
  let delivered = 0;
  let removed = 0;
  const failures: string[] = [];
  for (const row of list) {
    try {
      const payload = JSON.stringify({
        title, body, url: APP_PATH, kind, eventId, senderName,
        silent: row.ai_voice_enabled !== true,
        tag: "cam-era-" + kind + "-" + eventId,
        conversationId: eventData.conversation_id || "",
        roomTitle: eventData.room_title || "",
        senderId: eventData.sender_id || "",
        requestId: eventData.request_id || "",
        test: eventId.startsWith("test-"),
      });
      const request = await buildPushPayload(
        { data: payload, options: { ttl: 3600 } },
        row.subscription,
        { subject: config.subject, publicKey: config.public_key, privateKey: config.private_key },
      );
      const response = await fetch(row.endpoint, request);
      if (response.status === 404 || response.status === 410) {
        await adminRequest("/rest/v1/genie_push_subscriptions?id=eq." + encodeURIComponent(row.id), { method: "DELETE" });
        removed++;
      } else if (response.ok) {
        delivered++;
      } else {
        const detail = (await response.text()).slice(0, 180);
        failures.push(response.status + (detail ? ": " + detail : ""));
      }
    } catch (error) {
      failures.push(String(error).slice(0, 180));
    }
  }
  return { delivered, removed, attempted: list.length, failures: failures.slice(0, 3) };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body." }, 400); }

  // Database-triggered deliveries authenticate with a high-entropy secret kept in Supabase Vault.
  const hookSecret = req.headers.get("x-genie-push-hook") || "";
  if (hookSecret) {
    try {
      const valid = await rpc("verify_genie_push_hook", { candidate: hookSecret });
      if (valid !== true) return json({ error: "Unauthorized push event." }, 401);
      if (!body?.recipient_id || !["message", "friend_request", "room_invite", "ai_complete"].includes(body.kind)) return json({ error: "Invalid push event." }, 400);
      const result = await sendToUser(String(body.recipient_id), body.kind, String(body.sender_name || "a CAM ERA member").slice(0, 64), String(body.message_id || body.request_id || ""), { conversation_id: String(body.conversation_id || ""), sender_id: String(body.sender_id || ""), request_id: String(body.request_id || ""), room_title: String(body.room_title || "") });
      return json({ ok: true, ...result });
    } catch (error) {
      console.error("Database push delivery failed:", error);
      return json({ error: "Push delivery failed." }, 500);
    }
  }

  const user = await authenticateUser(req);
  if (!user) return json({ error: "Sign in to CAM ERA to manage phone notifications." }, 401);
  const action = String(body?.action || "");
  try {
    if (action === "config") {
      const config = await getConfig();
      return json({ publicKey: config.public_key });
    }
    if (action === "subscribe") {
      const subscription = body.subscription;
      if (!subscription?.endpoint?.startsWith("https://") || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
        return json({ error: "The browser returned an incomplete push subscription." }, 400);
      }
      await adminRequest("/rest/v1/genie_push_subscriptions?on_conflict=endpoint", {
        method: "POST",
        headers: { "Prefer": "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          user_id: user.id,
          endpoint: subscription.endpoint,
          subscription,
          device_label: String(body.device_label || "CAM ERA device").slice(0, 80),
          ai_voice_enabled: body.ai_voice_enabled === true,
          updated_at: new Date().toISOString(),
          last_seen_at: new Date().toISOString(),
        }),
      });
      return json({ ok: true, message: "This device is registered for CAM ERA push notifications." });
    }
    if (action === "preference") {
      const endpoint = String(body.endpoint || "");
      if (!endpoint.startsWith("https://")) return json({ error: "Invalid device endpoint." }, 400);
      await adminRequest("/rest/v1/genie_push_subscriptions?user_id=eq." + encodeURIComponent(user.id) + "&endpoint=eq." + encodeURIComponent(endpoint), {
        method: "PATCH",
        headers: { "Prefer": "return=minimal" },
        body: JSON.stringify({ ai_voice_enabled: body.ai_voice_enabled === true, updated_at: new Date().toISOString() }),
      });
      return json({ ok: true });
    }
    if (action === "unsubscribe") {
      const endpoint = String(body.endpoint || "");
      if (!endpoint.startsWith("https://")) return json({ error: "Invalid device endpoint." }, 400);
      await adminRequest("/rest/v1/genie_push_subscriptions?user_id=eq." + encodeURIComponent(user.id) + "&endpoint=eq." + encodeURIComponent(endpoint), { method: "DELETE" });
      return json({ ok: true });
    }
    if (action === "test") {
      const result = await sendToUser(user.id, "message", "CAM ERA", "test-" + crypto.randomUUID());
      return json({ ok: true, ...result });
    }
    return json({ error: "Unknown push action." }, 400);
  } catch (error) {
    console.error("CAM ERA push function error:", error);
    return json({ error: String(error?.message || error).slice(0, 350) }, 500);
  }
});
