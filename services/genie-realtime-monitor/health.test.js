"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { verifyHealthTicket } = require("./health");

const secret = "genie-monitor-health-test-secret-which-is-long-enough";

function base64Url(value) {
  return Buffer.from(value).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function ticket(payload, signingSecret = secret) {
  const body = base64Url(JSON.stringify(payload));
  const signature = crypto.createHmac("sha256", signingSecret).update(body).digest();
  return body + "." + base64Url(signature);
}

test("accepts a valid short-lived billing health ticket", () => {
  const now = 1_800_000_000;
  assert.equal(verifyHealthTicket(ticket({ type: "health", expires_at: now + 30, nonce: "nonce-12345678" }), secret, now), true);
});

test("rejects a ticket signed with a different monitor secret", () => {
  const now = 1_800_000_000;
  assert.throws(() => verifyHealthTicket(ticket({ type: "health", expires_at: now + 30, nonce: "nonce-12345678" }, "different-secret-that-is-long-enough"), secret, now));
});

test("rejects expired and overlong-lived health tickets", () => {
  const now = 1_800_000_000;
  assert.throws(() => verifyHealthTicket(ticket({ type: "health", expires_at: now - 1, nonce: "nonce-12345678" }), secret, now));
  assert.throws(() => verifyHealthTicket(ticket({ type: "health", expires_at: now + 61, nonce: "nonce-12345678" }), secret, now));
});

test("rejects malformed ticket payloads", () => {
  const now = 1_800_000_000;
  assert.throws(() => verifyHealthTicket(ticket({ type: "not-health", expires_at: now + 30, nonce: "nonce-12345678" }), secret, now));
  assert.throws(() => verifyHealthTicket(ticket({ type: "health", expires_at: now + 30, nonce: "short" }), secret, now));
});
