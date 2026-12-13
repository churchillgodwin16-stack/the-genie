import { paystackRefundMatchesEvent } from "./refund.ts";

Deno.test("accepts a provider-verified processed refund matching the event", () => {
  const ok = paystackRefundMatchesEvent(
    { id: 55, status: "processed", amount: 2500, currency: "NGN", transaction: 1234 },
    { transaction: { id: 1234 } },
    55, 2500, "NGN"
  );
  if (!ok) throw new Error("Matching processed refund was rejected.");
});

Deno.test("rejects pending, mismatched, and unrelated refunds", () => {
  const base = { id: 55, status: "processed", amount: 2500, currency: "NGN", transaction: 1234 };
  const event = { transaction: { id: 1234 } };
  if (paystackRefundMatchesEvent({ ...base, status: "pending" }, event, 55, 2500, "NGN")) {
    throw new Error("Pending refund was accepted.");
  }
  if (paystackRefundMatchesEvent({ ...base, amount: 2501 }, event, 55, 2500, "NGN")) {
    throw new Error("Wrong refund amount was accepted.");
  }
  if (paystackRefundMatchesEvent({ ...base, transaction: 9999 }, event, 55, 2500, "NGN")) {
    throw new Error("Refund for another transaction was accepted.");
  }
  if (paystackRefundMatchesEvent(base, event, 56, 2500, "NGN")) {
    throw new Error("Wrong refund ID was accepted.");
  }
});
