import {
  normalizePaystackSubscriptionEvent,
  paystackSubscriptionCode,
  paystackCustomerCode,
  paystackPlanCode,
  paystackSubscriptionStatus,
  paystackSubscriptionCancelAtPeriodEnd,
  paystackPeriodEnd,
  paystackRenewalIdempotencyKey
} from "./subscription.ts";

Deno.test("recognizes supported Paystack subscription lifecycle events only", () => {
  if (normalizePaystackSubscriptionEvent("subscription.create") !== "subscription.create") throw new Error("create event rejected");
  if (normalizePaystackSubscriptionEvent("invoice.payment_failed") !== "invoice.payment_failed") throw new Error("failed invoice rejected");
  if (normalizePaystackSubscriptionEvent("charge.success") !== null) throw new Error("charge event misclassified");
  if (normalizePaystackSubscriptionEvent("made_up") !== null) throw new Error("unknown event accepted");
});

Deno.test("extracts provider identities from documented nested and flat payload shapes", () => {
  if (paystackSubscriptionCode({ subscription: { subscription_code: "SUB_1" } }) !== "SUB_1") throw new Error("nested subscription code failed");
  if (paystackSubscriptionCode({ subscription_code: "SUB_2" }) !== "SUB_2") throw new Error("flat subscription code failed");
  if (paystackCustomerCode({ customer: { customer_code: "CUS_1" } }) !== "CUS_1") throw new Error("customer code failed");
  if (paystackPlanCode({ plan: { plan_code: "PLN_1" } }) !== "PLN_1") throw new Error("plan code failed");
});

Deno.test("failed invoice moves only an entitled subscription to past_due", () => {
  if (paystackSubscriptionStatus("invoice.payment_failed", "active") !== "past_due") throw new Error("active subscription not marked past_due");
  if (paystackSubscriptionStatus("invoice.payment_failed", "pending") !== "pending") throw new Error("pending subscription incorrectly changed");
});

Deno.test("not-renew preserves current access until period end", () => {
  if (paystackSubscriptionStatus("subscription.not_renew", "active") !== "active") throw new Error("active access was cut off early");
  if (!paystackSubscriptionCancelAtPeriodEnd("subscription.not_renew", false)) throw new Error("cancel-at-period-end was not set");
  if (paystackSubscriptionCancelAtPeriodEnd("invoice.payment_failed", false)) throw new Error("failed invoice changed cancellation flag");
});

Deno.test("subscription identity notification never grants access by itself", () => {
  if (paystackSubscriptionStatus("subscription.create", "pending") !== "pending") throw new Error("subscription.create granted access without a verified charge");
});

Deno.test("disable cancels; create does not reactivate a cancelled subscription", () => {
  if (paystackSubscriptionStatus("subscription.disable", "active") !== "cancelled") throw new Error("disable did not cancel");
  if (paystackSubscriptionStatus("subscription.create", "cancelled") !== "cancelled") throw new Error("duplicate create reactivated cancellation");
});

Deno.test("period end and renewal idempotency reject invalid values", () => {
  if (paystackPeriodEnd("not-a-date") !== null) throw new Error("invalid date accepted");
  if (paystackPeriodEnd("2027-01-01T00:00:00Z") !== "2027-01-01T00:00:00.000Z") throw new Error("date normalization failed");
  if (paystackRenewalIdempotencyKey(12345) !== "paystack-renewal:12345") throw new Error("numeric transaction id failed");
  if (paystackRenewalIdempotencyKey("0") !== null) throw new Error("zero transaction id accepted");
});
