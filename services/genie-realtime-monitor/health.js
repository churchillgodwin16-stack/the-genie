"use strict";

const crypto = require("node:crypto");

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized + "=".repeat((4 - normalized.length % 4) % 4), "base64");
}

function verifyHealthTicket(ticket, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("Health secret is not configured.");
  if (typeof ticket !== "string" || ticket.length > 4096) throw new Error("Invalid health ticket.");
  const parts = ticket.split(".");
  if (parts.length !== 2) throw new Error("Invalid health ticket.");
  const expected = crypto.createHmac("sha256", secret).update(parts[0]).digest();
  const supplied = decodeBase64Url(parts[1]);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    throw new Error("Health ticket signature is invalid.");
  }
  const payload = JSON.parse(decodeBase64Url(parts[0]).toString("utf8"));
  if (payload?.type !== "health" || !Number.isInteger(payload.expires_at)
      || payload.expires_at < nowSeconds || payload.expires_at > nowSeconds + 60
      || typeof payload.nonce !== "string" || payload.nonce.length < 8) {
    throw new Error("Health ticket is invalid or expired.");
  }
  return true;
}

module.exports = { verifyHealthTicket };
