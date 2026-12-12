# Genie billing launch checklist

**Status: development foundation is in place; customer billing is not launch-ready and remains disabled.**

## Live safety state

- Global wallet enforcement: OFF.
- Realtime per-session reservation ceiling: NULL.
- Free-user company AI budget cap: 0.
- Paid plans: inactive.
- Payment provider: none connected.
- First Look Pass: no orders or entitlements granted; checkout remains disconnected.
- Billing admin allowlist: empty.
- Cloud Run sideband monitor: code prepared, not deployed.
- No customer wallet has been charged by this billing work.

## Implemented

- Atomic wallet grants, reservations, settlements, releases and expiry cleanup.
- Database-level activation triggers reject active plans without positive daily/monthly spend caps and block the global wallet switch unless an active free plan, capped active plans and exactly one current complete text pricing row exist.
- Idempotent ledger entries, credit lots, expiry handling, emergency stop and company free-user budget reservations.
- Text reservation/settlement path behind the global OFF switch; provisional cost ceiling is not approved.
- Realtime reservation/settlement path behind the global OFF switch; monitor and per-session ceiling are mandatory before activation.
- Provider-neutral payment orders and append-only verified payment events.
- One-time First Look Pass order/entitlement guards, verified-payment grant, dedicated pass-only Realtime reservation/settlement, append-only usage ledger, pre-delivery setup-failure restoration, delivered-session consumption on unverified finalization, and verified any-refund/chargeback revocation. The checkout UI and signed payment-provider webhook are not connected, so it cannot be sold.
- Private owner/finance report endpoint and responsive admin-billing.html page, including First Look Pass verified revenue, entitlement lifecycle, AI cost and company-absorbed overage.
- Reports separate NGN revenue from USD AI cost, distinguish provider usage from unverified browser reports, and show top-cost accounts and Realtime monitor health.
- Minute-based cleanup schedule for expired wallet holds and stale Realtime session slots.
- Rollback-only SQL tests for wallet, payment, First Look Pass lifecycle/reservation/refund, financial reporting, admin access, Realtime wallet settlement, daily/monthly spend caps and expired-reservation cleanup.

## Decisions and work still required before launch

1. **Owner access:** add the owner's Supabase Auth account to the private admin allowlist. Required detail: the email used to sign into Genie/Supabase or the Auth user ID.
2. **Realtime monitor deployment:** deploy services/genie-realtime-monitor to Cloud Run, configure its secrets in Google Secret Manager, then set GENIE_REALTIME_MONITOR_URL and GENIE_REALTIME_MONITOR_SECRET in Supabase. The service README contains the deployment command. Do not paste service-role or OpenAI secrets into chat.
3. **Controlled provider testing:** restore a small OpenAI API credit balance and run approved text, voice, camera and transcription tests. Verify token/audio/image usage and provider event shapes. No live cost figures should be invented.
4. **Image and search ceilings:** validate model-specific image input sizing, image-generation output usage and web-search call/context costs before allowing these features under wallet enforcement.
5. **Payment provider:** choose one primary Nigerian provider after merchant eligibility and recurring-payment access are confirmed. Paystack and Flutterwave fees are compared in GENIE_MONETIZATION_AND_TRIAL_POLICY.md. No provider credentials are connected.
6. **Commercial pricing:** set monthly plan prices, included usage, top-up pricing, free-user budget and First Look Pass price/duration only after measured p50/p90/p99 costs and payment fees are known.
7. **Webhook and refund integration:** implement the selected provider's signed webhook adapter, verify order amount/currency, make events idempotent, and connect successful payments/refunds to the grant/revoke functions.
8. **Operational review:** verify emergency stop, cleanup schedule, settlement reconciliation, chargeback handling, admin reporting and support process.
9. **Release:** review and merge the draft pull request only after all launch gates pass; then deploy the matching frontend and backend versions together.

## Recommended customer access model

- **Free preview:** let users open the local camera preview and view a short prepared demonstration. This demonstrates the interface without sending every free user into a paid cloud AI session.
- **First Look Pass:** one one-time paid, non-renewing, short live camera/voice experience per account. Its price, duration and AI cost ceiling stay unset until provider usage has been measured. The database prevents duplicate active orders and duplicate entitlement grants.
- **Subscriptions:** monthly included Genie usage with clear renewal and expiry terms. Do not promise unlimited AI.
- **After allowance:** users can buy transparent top-up usage or wait for their next renewal.
- **Free cloud AI:** start with no open-ended free live camera/voice. Any future free AI allowance must have per-account limits and a hard company-wide budget with an emergency stop.

## Release rule

Do not enable wallet enforcement, activate plans, sell passes or accept customer payments until the provider cost ceilings, realtime sideband monitor, payment webhook, admin access and live test evidence have all been reviewed.

- **First Look Pass sales remain blocked:** the backend reservation/settlement lifecycle is implemented and rollback-tested, but the customer checkout UI and selected payment-provider webhook are not connected. Do not sell or advertise the pass until those are completed and live sideband metering is validated.


- **Per-user spend caps:** daily and subscription-period hard cost caps are required on every plan before activation. They are currently unconfigured on inactive templates; choose values only after provider usage and margin analysis.


- **Active First Look refund protection:** the monitor checks pass status before attachment and every 15 seconds during a pass-backed live session. A verified refund/chargeback, expiry or status-check failure ends the call. Confirm this in the controlled live sideband test before launch.
