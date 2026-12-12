"use strict";

function requireSingleSession(rows) {
  if (!Array.isArray(rows) || rows.length !== 1 || !rows[0] || typeof rows[0] !== "object") {
    throw new Error("Realtime session record was not found or was ambiguous.");
  }
  return rows[0];
}

module.exports = { requireSingleSession };
