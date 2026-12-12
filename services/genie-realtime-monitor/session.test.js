"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { requireSingleSession, hasReachedReservationCap } = require("./session");

test("returns the single owned Realtime session row as an object", () => {
  const row = { id: "session-1", status: "issued", reservation_id: "reservation-1" };
  assert.equal(requireSingleSession([row]), row);
});

test("rejects missing or ambiguous Realtime session rows", () => {
  assert.throws(() => requireSingleSession([]));
  assert.throws(() => requireSingleSession([{ id: "one" }, { id: "two" }]));
  assert.throws(() => requireSingleSession(null));
});


test("reservation cost ceiling triggers at or above the reserved micro-USD amount", () => {
  assert.equal(hasReachedReservationCap(49999, 50000), false);
  assert.equal(hasReachedReservationCap(50000, 50000), true);
  assert.equal(hasReachedReservationCap(50001, 50000), true);
  assert.equal(hasReachedReservationCap(50000, 0), false);
  assert.equal(hasReachedReservationCap(50000, null), false);
});
