"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { requireSingleSession } = require("./session");

test("returns the single owned Realtime session row as an object", () => {
  const row = { id: "session-1", status: "issued", reservation_id: "reservation-1" };
  assert.equal(requireSingleSession([row]), row);
});

test("rejects missing or ambiguous Realtime session rows", () => {
  assert.throws(() => requireSingleSession([]));
  assert.throws(() => requireSingleSession([{ id: "one" }, { id: "two" }]));
  assert.throws(() => requireSingleSession(null));
});
