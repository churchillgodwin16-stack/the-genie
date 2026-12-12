# Genie monetization and trial policy — working proposal

**Status: design only. Nothing in this document activates a plan, grants credits, enables billing, or changes the live app.** Pricing and trial limits must be approved after measured provider usage and payment-fee validation.

## 1. Commercial rule

Genie should never promise unlimited cloud AI. Subscriptions sell a clear monthly allowance of Genie usage, not unlimited model access. The customer sees a simple credit/allowance meter; the company records provider-level token, modality, request and cost details privately.

When an allowance is exhausted, the customer can buy a top-up or wait until renewal. No silent overage debit. Included monthly allowance and separately purchased top-ups must have clearly different expiry terms.

## 2. Recommended customer journey

### Free account
- Use ordinary app functions that do not call paid AI services.
- Explore the interface, local camera preview, sample demonstrations and capability explanations.
- Do not grant open-ended free cloud voice, camera, image generation or web search.
- A small free text allowance may be considered after the text reservation path has been validated and a company-wide free-user budget is approved.

### First paid experience
Offer a clearly labelled, one-time **Genie First Look Pass** before requiring a monthly subscription. This lets a doubtful customer pay a small amount and test the real product without giving away unlimited inference.

The pass should buy one guided, short camera/voice experience with a hard server-enforced duration and usage ceiling. It must be one-time per verified account, with no automatic renewal. Its price and duration must be calculated from measured audio, image-frame, transcription and model costs, payment fees, taxes and the target margin. Do not publish a naira price or duration before authoritative sideband metering exists.

A free static-photo demonstration could be tested later, but only after image-input token sizing and one-image request limits are validated. Do not assume it is cost-free.

### Paid plans
- **Standard:** a predictable monthly allowance for regular AI use.
- **Plus:** a larger monthly allowance and access to higher-cost capabilities within explicit limits.
- Both plans use feature-specific cost accounting. Image generation, live voice/camera and web search must not consume the same flat allowance blindly.
- Add-on top-ups are separate credit lots, with transparent purchase and expiry terms.
- If credits run out, stop paid inference cleanly and explain how to top up or wait for renewal.

The existing ₦4,500 / ₦9,000 figures and prior dollar cost assumptions are research placeholders only. They are not approved plan prices.

## 3. Trial and abuse protections required before launch

1. Server-side identity and entitlement checks; never trust a browser-only timer or client-reported usage for charging.
2. Atomic pre-request reservations, idempotent settlement and release on failure.
3. Hard per-request, per-user, per-day and company-wide ceilings.
4. A company emergency stop that blocks new paid inference.
5. One-time trial entitlement, with replay protection and verified-account checks.
6. Realtime sideband monitoring that records authoritative usage and closes a session at the server-approved ceiling.
7. Feature-specific cost estimators for text, image input, image generation, web search, transcription and Realtime audio.
8. Usage reconciliation against provider billing reports before invoices and profit reports are considered final.
9. Clear customer messages before use, at low balance, and when the allowance is exhausted.
10. No automatic subscription renewal or stored payment-method charge without the customer's clear consent and a working cancellation path.

## 4. Nigeria payment provider research snapshot

Official public pricing reviewed on 12 December 2026; confirm the current merchant-specific offer and tax treatment before signing.

| Provider | Nigeria local collections | International collections | Recurring billing |
|---|---:|---:|---|
| Paystack | 1.5% + ₦100; ₦100 waived below ₦2,500; local fee cap ₦2,000 | 3.9% + ₦100 (American Express may differ) | Subscriptions support cards and Direct Debit in Nigeria |
| Flutterwave | 2% total (1.4% transaction + 0.6% platform); published fees subject to 7.5% VAT | 4.8%; published fees subject to 7.5% VAT | Payment plans support recurring subscriptions |

Sources:
- Paystack pricing: https://paystack.com/pricing
- Paystack subscriptions: https://paystack.com/docs/payments/subscriptions/
- Paystack recurring payments: https://paystack.com/docs/v2/payments/recurring
- Flutterwave Nigeria pricing: https://www.flutterwave.com/ng/pricing
- Flutterwave payment plans: https://developer.flutterwave.com/docs/recurring-payments/payment-plans

**Decision:** keep both as candidates for now. Flutterwave's percentage-only local fee can be cheaper on mid-sized subscription amounts; Paystack's waived ₦100 fee on low-value transactions and Nigeria Direct Debit support may be useful. The best choice depends on final plan prices, payment mix, recurring-payment success rates, settlement terms, chargeback handling and merchant eligibility. Do not integrate both just for the sake of it; launch with one provider after the business account is ready, then add a second only if customer demand justifies the complexity.

## 5. Profit calculation

Net contribution = customer payment - processor fee - applicable taxes - provider AI cost - allocated hosting/storage/monitoring cost - refunds/chargebacks - support allowance.

Set the customer allowance so that the expected cost at normal usage remains comfortably below net revenue. Also model heavy users, not just average users. A small number of unusually expensive customers must not erase the margin from the rest.

Use measured p50, p90 and p99 feature costs from real usage. Set the allowance using conservative p90/p99 exposure and explicit company absorption caps. Do not derive a retail plan price from a single short test.

## 6. Current implementation status

- Private wallet, credit lots, reservations, ledger, plan templates and company free-user budget exist.
- Reservation and settlement are wired into genie-ai behind a private OFF switch.
- Text, image-generation and search accounting read the versioned database pricing catalogue.
- Realtime accounting reads the same catalogue but is still marked client-reported/unverified.
- New Realtime sessions are blocked automatically if the wallet switch is enabled, until authoritative sideband metering is ready.
- All plan templates remain inactive; plan prices and allowances are unset.
- Company free-user budget cap remains zero.
- No payment provider is connected; no customer payment or charge has been made.

## 7. Launch blockers

- Validate text reservation ceilings against actual provider usage.
- Validate image input sizing and image-generation cost evidence.
- Deploy and test Realtime sideband metering, hard session closure and final usage settlement.
- Add and test trusted scheduled reservation cleanup.
- Complete payment provider webhook signature verification, idempotent event processing, payment reconciliation, refunds, cancellation and renewal lifecycle.
- Build a protected admin view of revenue, provider costs, customer allowance consumption, free-user spend, margin and anomalies.
- Obtain business/payment-provider account verification and keys from the owner only when the technical integration is ready.
- Review Nigerian tax, consumer disclosure and data-protection obligations with qualified advisers before launch.


## 8. Transcription cost and migration risk

OpenAI's current guide recommends gpt-live-transcribe for live microphone/call transcription. The existing gpt-4o-mini-transcribe model is scheduled to shut down on 26 February 2027. Current listed rates are $0.003/minute for the old model and $0.017/minute for gpt-live-transcribe. This roughly 5.7x increase must be included in any camera/voice trial price. Genie has the replacement price in its private catalogue, but the live model switch is intentionally pending a funded compatibility and quality test. A free camera/voice trial should not be priced using the old transcription rate as though it will remain available.


## 9. Payment accounting foundation

The database now has provider-neutral payment orders and an append-only provider event ledger. It is ready to support subscription payments, top-ups and a one-time First Look Pass while deduplicating webhook events and recording processor fees/taxes. It stores normalized fields and a payload digest rather than raw card data or full provider payloads. No payment provider has been selected or connected yet; the eventual integration must verify webhook signatures before any subscription activation or wallet credit grant.


## 10. Management and investor reporting

A private service-role financial summary now reports verified payment collections by currency, refunds, processor fees, taxes, active subscriptions, AI cost by feature, unknown usage, company-absorbed overage, outstanding reservations and wallet balances. It deliberately does not calculate net profit until FX conversion and infrastructure/support/tax/chargeback costs are included. A protected admin endpoint and UI still need the owner's authenticated account added to the admin allowlist; normal users cannot call the summary function.


## 11. Owner report page

A private admin-billing.html page is prepared in the working branch. It uses the normal Genie sign-in session and the JWT-protected owner/finance endpoint. It shows verified collections by currency, processor fees and taxes, AI costs by feature, usage uncertainty, subscriptions, wallet exposure and free-user budget. It does not claim profit while FX and operating costs are missing. The page is not linked publicly; the owner account must be added to the private allowlist before it can display reports.


The private admin report now breaks AI costs down by both feature and model. This is important because Realtime voice, auxiliary transcription, image generation and web search can have different cost profiles and should not be priced as one undifferentiated service.


The owner report also highlights the 20 highest AI-cost accounts in the selected period. This supports per-account cost control and anomaly review before the company increases free access or raises plan allowances.


The First Look Pass has a private entitlement record that permits one grant per account, plus a database guard against multiple live checkout orders. The entitlement stores the eventual session limit, duration and maximum cost ceiling. It is not granted until a verified payment is received and its limits are calibrated from actual provider usage.


The First Look Pass can only be granted after a signed, successful provider payment event matches the order amount and currency. Repeated payment notifications do not create duplicate passes. Any verified refund (including a partial refund) or chargeback revokes the pass; unsigned or unverified events cannot alter entitlement. The session duration and cost ceiling are deliberately left unset until real provider usage has been measured.


## 12. Nigeria payment-provider comparison (current published fees)

Official pricing pages were checked on 12 December 2026:

- **Paystack Nigeria:** local transactions are 1.5% + ₦100, with the ₦100 waived below ₦2,500 and a ₦2,000 fee cap. International cards are 3.9% + ₦100. Its subscriptions API supports cards and Nigerian Direct Debit, but its subscription documentation says failed subscription charges are not retried automatically; Genie would need its own recovery/dunning workflow. Sources: https://paystack.com/pricing and https://paystack.com/docs/payments/subscriptions/
- **Flutterwave Nigeria:** local payments are 2% (1.4% transaction + 0.6% platform fee), with 7.5% VAT applied to the fee; international payments are 4.8%. Its payment plans manage recurring billing; Nigerian E-mandate direct debit requires provider approval. Sources: https://www.flutterwave.com/ng/pricing and https://developer.flutterwave.com/docs/recurring-payments/payment-plans

Illustrative fee comparison using the provisional prices (not final prices):
- ₦500 one-time pass: Paystack about ₦7.50; Flutterwave about ₦10.75.
- ₦4,500 monthly plan: Paystack about ₦167.50; Flutterwave about ₦96.75.
- ₦9,000 monthly plan: Paystack about ₦235; Flutterwave about ₦193.50.

Recommendation for evaluation, not yet an integration decision: Flutterwave is cheaper on the provisional monthly plan amounts; Paystack is cheaper for a small pass below ₦2,500 and has a mature Nigeria subscription/Direct Debit flow. Starting with one provider reduces operational complexity. We should confirm merchant eligibility, recurring payment availability, settlement, refund/chargeback handling and actual checkout fees before choosing. The provider-neutral payment ledger is already prepared for either provider.


Realtime voice/camera sessions now have a wallet reservation path designed around a server-side sideband monitor. The per-session ceiling remains unset until real usage is measured; wallet enforcement fails closed if the monitor or ceiling is missing. The owner report distinguishes provider-sourced costs from unverified browser reports and shows Realtime monitor health, so a client cannot inflate the financial cost rankings by spoofing usage events.


## 13. First Look Pass integration status — do not sell yet

The verified-payment order and entitlement controls now connect to a dedicated First Look Pass reservation path for Realtime. The pass uses a separate append-only usage ledger, reserves a per-session cost ceiling before provider connection, enforces the entitlement's maximum session duration and feature scope, settles provider-reported speech and transcription costs, restores the session allowance only after a confirmed pre-delivery setup failure, and consumes it after an unverified session finalization once the session was delivered. Verified refunds/chargebacks revoke the entitlement. It does not create wallet credit. Rollback-only lifecycle tests pass. The Edge Function accepts an explicit pass-use flag, but customer checkout/UI is not connected. Do not publish or sell the pass until a payment provider and signed webhook are integrated, the Cloud Run sideband monitor is deployed, cost/duration ceilings are calibrated from real usage, and owner reporting is accessible.



The reservation engine now supports mandatory per-account daily and subscription-period spend ceilings. These values must be set on each plan before activation; open reservations count against the ceiling, and after settlement the actual provider cost replaces the temporary hold. This is a safety limit in addition to the customer's included monthly allowance, not a replacement for it. No cap amounts are configured yet.
