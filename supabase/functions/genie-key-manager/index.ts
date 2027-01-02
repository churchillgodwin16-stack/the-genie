import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://churchillgodwin16-stack.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64(value: string): Uint8Array {
  // Dashboard/clipboard values can arrive with surrounding quotes, whitespace,
  // a UTF-8 BOM, or URL-safe Base64 characters. Normalize those harmless
  // formatting differences before decoding.
  let normalized = value.replace(/^\\uFEFF/, "").trim();
  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1).trim();
  }
  normalized = normalized.replace(/^base64:/i, "").replace(/\\s+/g, "")
    .replace(/-/g, "+").replace(/_/g, "/");

  // Also accept a 32-byte hexadecimal secret, without weakening the length check.
  if (/^[0-9a-fA-F]{64}$/.test(normalized)) {
    return Uint8Array.from(normalized.match(/.{2}/g)!, (pair) => parseInt(pair, 16));
  }

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    throw new Error("Credential encryption secret must be Base64 or 64-character hexadecimal.");
  }
  normalized = normalized.replace(/=+$/, "");
  normalized += "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(normalized);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function getEncryptionSecret(): Promise<Uint8Array> {
  // Treat the configured dashboard secret as secret text, not as Base64.
  // Hashing it to 32 bytes avoids clipboard/formatting-dependent Base64
  // decoding failures while preserving AES-256-GCM key strength when the
  // configured secret contains at least 32 characters of random material.
  const secret = (Deno.env.get("GENIE_USER_KEY_ENCRYPTION_SECRET") || "").trim();
  if (!secret) throw new Error("Credential encryption is not configured.");
  if (secret.length < 32) {
    throw new Error("Credential encryption secret must contain at least 32 characters.");
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return new Uint8Array(digest);
}

async function encryptionKey() {
  return await crypto.subtle.importKey(
    "raw",
    await getEncryptionSecret(),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptApiKey(apiKey: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey();
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(apiKey),
  );
  return { encrypted_api_key: encodeBase64(new Uint8Array(ciphertext)), encryption_iv: encodeBase64(iv) };
}

async function decryptApiKey(ciphertext: string, iv: string) {
  const key = await encryptionKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decodeBase64(iv) },
    key,
    decodeBase64(ciphertext),
  );
  return new TextDecoder().decode(plaintext);
}

function backendCredentials() {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !serviceKey) throw new Error("Credential storage is not configured.");
  return { url: url.replace(/\/$/, ""), serviceKey };
}

async function verifySignedInUser(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const { url } = backendCredentials();
  const publishableRaw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  let publishableKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (publishableRaw) {
    try {
      const parsed = JSON.parse(publishableRaw);
      publishableKey = parsed.default || Object.values(parsed)[0] || publishableKey;
    } catch (_) {}
  }
  if (!token || !publishableKey) return null;
  const response = await fetch(url + "/auth/v1/user", {
    headers: { Authorization: "Bearer " + token, apikey: publishableKey },
  });
  if (!response.ok) return null;
  const user = await response.json().catch(() => null);
  return typeof user?.id === "string" ? user : null;
}

async function restRequest(path: string, init: RequestInit = {}) {
  const { url, serviceKey } = backendCredentials();
  const response = await fetch(url + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  return response;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const user = await verifySignedInUser(req);
    if (!user) return json({ error: "Sign in before managing your OpenAI connection." }, 401);
    const ownerTestId = "514294d2-b949-4b44-9617-3a2d6f3229bc";
    const allowedTestUsers = new Set([ownerTestId, "7de53bc2-fe0c-4a52-9452-345f58289ee0"]);
    if (!allowedTestUsers.has(user.id)) return json({ error: "Personal OpenAI access is restricted to the two approved Genie testing accounts." }, 403);

    const body = await req.json().catch(() => null);
    const action = body?.action;
    if (!["connect", "status", "disconnect"].includes(action)) {
      return json({ error: "Choose connect, status or disconnect." }, 400);
    }

    // The owner account owns the single encrypted API key. The approved second
    // test account may read its connection status, but cannot replace or remove it.
    const userFilter = "user_id=eq." + encodeURIComponent(ownerTestId);

    if (action === "status") {
      const response = await restRequest(
        "genie_user_api_connections?select=provider,key_last_four,verified_at,updated_at&" + userFilter,
      );
      if (!response.ok) return json({ error: "Could not read connection status." }, 502);
      const rows = await response.json().catch(() => []);
      const connection = Array.isArray(rows) ? rows[0] : null;
      return json({
        connected: Boolean(connection),
        provider: connection?.provider || null,
        key_last_four: connection?.key_last_four || null,
        verified_at: connection?.verified_at || null,
        updated_at: connection?.updated_at || null,
      });
    }

    if (action === "disconnect") {
      if (user.id !== ownerTestId) return json({ error: "Only the main owner account can disconnect the shared testing key." }, 403);
      const response = await restRequest("genie_user_api_connections?" + userFilter, { method: "DELETE" });
      if (!response.ok) return json({ error: "Could not disconnect the OpenAI account." }, 502);
      return json({ connected: false });
    }

    if (user.id !== ownerTestId) return json({ error: "Only the main owner account can connect or replace the shared testing key." }, 403);
    const apiKey = typeof body?.api_key === "string" ? body.api_key.trim() : "";
    if (apiKey.length < 20 || apiKey.length > 512 || !apiKey.startsWith("sk-")) {
      return json({ error: "Enter a valid OpenAI project API key." }, 400);
    }

    // Verify the key with OpenAI before storing it. Never log or return it.
    const verification = await fetch("https://api.openai.com/v1/models", {
      headers: { Authorization: "Bearer " + apiKey },
    });
    if (!verification.ok) {
      if (verification.status === 401) return json({ error: "OpenAI rejected this key. Check it and try again." }, 400);
      if (verification.status === 429) return json({ error: "OpenAI could not verify the key because of a rate or usage limit. Try again later." }, 429);
      return json({ error: "OpenAI could not verify this key right now." }, 502);
    }

    const encrypted = await encryptApiKey(apiKey);
    const verifiedAt = new Date().toISOString();
    const saved = await restRequest("genie_user_api_connections?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        user_id: ownerTestId,
        provider: "openai",
        ...encrypted,
        key_last_four: apiKey.slice(-4),
        verified_at: verifiedAt,
        updated_at: verifiedAt,
      }),
    });
    if (!saved.ok) return json({ error: "The key was verified but could not be saved securely. Please try again." }, 502);

    return json({ connected: true, provider: "openai", key_last_four: apiKey.slice(-4), verified_at: verifiedAt });
  } catch (error) {
    // Do not log exception payloads that could ever contain request data.
    console.error("Genie key manager failed:", error instanceof Error ? error.message : "unknown error");
    return json({ error: "The secure connection service is not ready. Please try again later." }, 503);
  }
});
