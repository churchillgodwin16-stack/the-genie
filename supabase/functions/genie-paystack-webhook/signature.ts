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
