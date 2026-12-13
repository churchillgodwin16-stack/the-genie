export type GenieSubscriptionStatus =
  | "pending" | "trialing" | "active" | "past_due" | "cancelled" | "expired" | "incomplete";

export type PaystackSubscriptionEvent =
  | "subscription.create"
  | "subscription.not_renew"
  | "subscription.disable"
  | "invoice.create"
  | "invoice.update"
  | "invoice.payment_failed";

export function normalizePaystackSubscriptionEvent(value: unknown): PaystackSubscriptionEvent | null {
  const allowed = new Set<PaystackSubscriptionEvent>([
    "subscription.create", "subscription.not_renew", "subscription.disable",
    "invoice.create", "invoice.update", "invoice.payment_failed"
  ]);
  return typeof value === "string" && allowed.has(value as PaystackSubscriptionEvent)
    ? value as PaystackSubscriptionEvent : null;
}

export function paystackSubscriptionCode(data: any): string | null {
  const value = data?.subscription_code ?? data?.subscription?.subscription_code;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function paystackCustomerCode(data: any): string | null {
  const value = data?.customer?.customer_code ?? data?.customer_code;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function paystackPlanCode(data: any): string | null {
  const value = data?.plan?.plan_code ?? data?.plan_object?.plan_code ??
    data?.subscription?.plan?.plan_code;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function paystackSubscriptionStatus(
  event: PaystackSubscriptionEvent,
  current: GenieSubscriptionStatus
): GenieSubscriptionStatus {
  switch (event) {
    case "subscription.create":
      // Identity notification alone is not proof of a successful first charge.
      return current;
    case "invoice.payment_failed":
      return current === "active" || current === "trialing" ? "past_due" : current;
    case "subscription.not_renew":
      return current;
    case "subscription.disable":
      return current === "expired" ? "expired" : "cancelled";
    case "invoice.create":
    case "invoice.update":
      return current;
  }
}

export function paystackSubscriptionCancelAtPeriodEnd(
  event: PaystackSubscriptionEvent,
  current: boolean
): boolean {
  if (event === "subscription.not_renew") return true;
  if (event === "subscription.create") return false;
  return current;
}

export function paystackPeriodEnd(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function paystackRenewalIdempotencyKey(transactionId: unknown): string | null {
  const id = typeof transactionId === "number" && Number.isSafeInteger(transactionId) && transactionId > 0
    ? String(transactionId)
    : typeof transactionId === "string" && /^[1-9][0-9]*$/.test(transactionId)
      ? transactionId : null;
  return id ? "paystack-renewal:" + id : null;
}
