import { verifyPaystackWebhookSignature } from "./signature.ts";

async function sign(secret: string, timestamp: number, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]
  );
  const bytes = await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(timestamp + "." + body)
  );
  const hex = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
  return "t=" + timestamp + ",v1=whk_test:" + hex;
}

Deno.test("accepts a valid timestamped Paystack signature", async () => {
  const secret = "whsec_test_secret";
  const body = '{"event":"charge.success","data":{"id":123}}';
  const now = 1_800_000_000;
  const header = await sign(secret, now, body);
  if (!await verifyPaystackWebhookSignature(body, header, secret, now)) {
    throw new Error("Valid signature was rejected.");
  }
});

Deno.test("rejects a payload changed after signing", async () => {
  const secret = "whsec_test_secret";
  const body = '{"event":"charge.success","data":{"id":123}}';
  const now = 1_800_000_000;
  const header = await sign(secret, now, body);
  if (await verifyPaystackWebhookSignature(body + " ", header, secret, now)) {
    throw new Error("Tampered payload was accepted.");
  }
});

Deno.test("rejects signatures outside the five-minute window", async () => {
  const secret = "whsec_test_secret";
  const body = '{"event":"charge.success","data":{"id":123}}';
  const now = 1_800_000_000;
  const header = await sign(secret, now - 301, body);
  if (await verifyPaystackWebhookSignature(body, header, secret, now)) {
    throw new Error("Stale signature was accepted.");
  }
});

Deno.test("rejects missing headers and non-webhook secrets", async () => {
  if (await verifyPaystackWebhookSignature("{}", null, "whsec_test_secret")) {
    throw new Error("Missing signature was accepted.");
  }
  if (await verifyPaystackWebhookSignature("{}", "t=1,v1=abc", "sk_test_not_a_webhook_secret", 1)) {
    throw new Error("API secret was accepted as a webhook signing secret.");
  }
});
