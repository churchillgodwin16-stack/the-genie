export function paystackRefundMatchesEvent(
  refund: any,
  eventData: any,
  refundId: string | number,
  amountMinor: number,
  currency: string
): boolean {
  const eventTransactionId = Number(eventData?.transaction?.id);
  const verifiedTransactionId = Number(refund?.transaction);
  return !!refund &&
    Number(refund.id) === Number(refundId) &&
    String(refund.status || "").toLowerCase() === "processed" &&
    Number(refund.amount) === amountMinor &&
    String(refund.currency || "").toUpperCase() === currency &&
    Number.isSafeInteger(eventTransactionId) &&
    Number.isSafeInteger(verifiedTransactionId) &&
    verifiedTransactionId === eventTransactionId;
}
