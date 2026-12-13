# Paystack webhook adapter (not deployed)

This is the first provider adapter for THE GENIE. It is deliberately isolated on
`genie-billing-foundation`; it is not deployed and does not enable checkout.

## Required Supabase Edge Function secrets

- `PAYSTACK_SECRET_KEY`: server-only Paystack test secret during development.
- `PAYSTACK_WEBHOOK_SECRET`: Paystack webhook signing secret beginning with `whsec_`.
- Existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

Never put any of these values in browser code, Git, issue comments, or chat.

## Current behavior

- Accepts POST only and verifies the timestamped `Paystack-Signature` against
  the exact raw request body (300-second tolerance).
- Ignores unsupported event types.
- For `charge.success`, independently calls Paystack Verify Transaction and
  requires exact reference, amount (kobo), currency and successful status match
  against the server-created Genie order.
- Appends a verified event to the immutable payment-event ledger. Provider
  event IDs are deterministic and duplicate deliveries are acknowledged safely.
- Marks the matching order paid only after successful provider verification.
- For processed refunds, records the signed event and invokes the privileged,
  idempotent First Look Pass revocation RPC when the order is a pass.

- Before accepting `refund.processed`, the handler now independently fetches the refund by Paystack refund ID, requires the provider's status to be `processed`, matches refund amount/currency/transaction ID, and independently verifies that the original transaction belongs to the stored Genie order. Pending, processing, failed, mismatched, or unverifiable refunds cannot revoke an entitlement.

## Not yet implemented / launch blockers

- No customer checkout/order-creation endpoint is connected.
- No product prices, active subscription plans, First Look Pass price or pass
  cost/duration limits have been approved/configured.
- Refund reconciliation against Paystack's refund API and chargeback/dispute
  lifecycle handling still need a dedicated implementation and tests.
- No Paystack account keys or webhook secret have been configured.
- No Edge Function deployment, live payment, or customer billing activation
  has been performed.

Before deployment, add automated tests for signature parsing, stale timestamps,
tampered payloads, amount/currency mismatch, duplicate delivery, refund replay,
and database failure recovery. Then run test-mode end-to-end payments and
refunds before any live-mode configuration.
