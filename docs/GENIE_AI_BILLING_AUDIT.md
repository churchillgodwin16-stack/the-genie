# Genie AI cost-control and billing audit

**Audit date:** 12 December 2026  
**Repository:** `churchillgodwin16-stack/the-genie`  
**Supabase project:** `THE GENIE` (`cmfvslnpgzkkzwqhaagy`)  
**Scope:** AI provider costs, metering, camera sampling, Realtime voice, customer allowances and company spend protection. Logo, domain and general hosting-price research are deliberately deferred.

## Executive finding

Genie now has an additive billing foundation: private plan and wallet records, atomic credit reservations and settlement, provider-neutral payment events, First Look Pass entitlements, per-user spend caps, private owner reporting, scheduled expiry cleanup, and a server-side Realtime reservation path. These foundations have rollback-only tests. However, **customer billing remains deliberately disabled and the system is not launch-ready**: the text reservation ceiling is still provisional, Realtime's per-session ceiling is unset, the Cloud Run sideband monitor is not deployed, image-input/image-generation/search cost ceilings need validation, no payment provider is connected, no plan is active, and the owner report allowlist is empty.

Do not weaken Genie's core intelligence to solve this. Measure actual provider usage, reserve safely before requests, settle only from trusted provider evidence, cap customer and company exposure, and make payment events independently verifiable before charging anyone.

## 1. Live implementation verified

### Supabase Edge Functions

- `genie-ai`: active version 35 (JWT verification enabled).
- `genie-realtime-token`: active version 35 (JWT verification enabled).
- `genie-billing-admin`: active version 1 (JWT verification enabled).
- `genie-push`: active version 4 (existing function; not part of billing work).

### Ordinary AI requests

The deployed `genie-ai` function calls the OpenAI Responses API using **`gpt-6.1-terra`**, low reasoning effort, and a maximum of 1,200 output tokens. It accepts between 1 and 20 messages and truncates individual string messages to 12,000 characters.

The function records provider usage in `public.genie_ai_usage_events` and supports reservation/settlement integration behind the private global wallet switch. The switch is OFF; the current text ceiling is provisional and must not be treated as approved customer pricing. Its current standard text-cost calculation uses $1 per million uncached input tokens, $0.05 per million cached input tokens, and $5 per million output tokens. These match the current published standard rates for GPT-6.1 Terra.

**Gap:** all customers currently use the same model in this function. There is no plan-aware model selection, wallet check, allowance reservation or per-user spend limit before the OpenAI request.

### Live voice and live camera

The deployed `genie-realtime-token` function creates Realtime client secrets for **`gpt-realtime-2.1-mini`**. The current standard rates are:

- Audio input: $10 per million tokens.
- Audio output: $20 per million tokens.
- Text input: $0.60 per million tokens.
- Text output: $2.40 per million tokens.
- Image input: $0.80 per million tokens.
- Cached input has separate lower rates: audio $0.30, text $0.06, image $0.08 per million tokens.

The deployed usage calculation applies the uncached rates but does not subtract cached-token details. It therefore can overstate Realtime input cost for cache hits. The server receives usage data from the browser's Realtime `response.done` event. This is useful telemetry, but a client can fabricate a direct `log_usage` request; it must not be treated as tamper-proof evidence for charging a customer's wallet.

The current function counts up to six Realtime session starts per user in a rolling 24-hour period. The browser also sets a 10-minute timer and stops the session when that timer fires.

**Critical protection gap:** the 10-minute timer is client-side. OpenAI documents that a Realtime client secret's expiry only prevents creating new sessions after expiry; an already established session may continue. Realtime sessions can last up to 60 minutes. A modified client may therefore outlive the intended 10-minute browser timer. Also, the same client secret can be used to create multiple sessions until it expires. The six-start check counts issued credentials, not necessarily every actual Realtime session.

### Camera sampling

The current frontend camera implementation is already substantially more economical than periodic sampling:

- Sends one initial frame when live camera sharing starts.
- Sends another frame when Realtime reports `input_audio_buffer.speech_started`.
- Enforces at least 2.5 seconds between captures.
- Resizes the transmitted image to a maximum width of 448 pixels.
- Encodes JPEG at quality 0.42 and requests low image detail.
- Retains at most the latest two camera-frame conversation items, deleting older ones.

There is no active 6.5-second recurring capture interval in the current implementation. Preserve this user-triggered/speech-triggered behaviour unless measured tests prove a different approach is needed.

### Other paid tools

The ordinary AI function can invoke web search and image generation.

- Web search currently adds $0.01 per search call to the estimated cost, matching the published $10 per 1,000-call tool charge. Search-content tokens are additionally billed at the model's token rates.
- Image generation currently sets `estimated_cost_usd` to null. This means generated-image requests are not fully represented in the usage-cost ledger. Responses API image-generation usage must be measured from returned usage and priced using the image model's modality-specific rates; do not substitute a guessed flat price.

## 2. Current database findings

The public table `genie_ai_usage_events` exists with:

- user_id, feature, model
- input_tokens, output_tokens
- audio_seconds, image_frames
- estimated_cost_usd
- raw_usage and created_at

RLS is enabled. There are no public/authenticated policies, and only the service role has insert access. Keep customer-facing access restricted; provide any admin reporting through a protected server-side function.

At audit time, the table contains only one Realtime voice session-start event and no actual token or cost usage. The project therefore has no usable measured per-user cost baseline yet.

The current public schema has no subscription, entitlement, wallet, allowance, credit-purchase, or billing-ledger tables. These must be designed and added.

## 3. Immediate risks to resolve before public billing

1. **No pre-request entitlement check:** `genie-ai` can call OpenAI without checking a customer's plan or remaining balance.
2. **No customer wallet:** no included monthly allowance, top-up balance, expiry, or deduction ledger exists.
3. **Image-generation undercount:** current usage logging leaves image-generation cost null.
4. **Realtime cached-token accounting:** cached modality tokens are charged at uncached rates in the current estimate.
5. **Client-reported Realtime usage:** a browser-supplied usage payload can be fabricated; do not use it alone for irreversible wallet settlement.
6. **Voice session enforcement:** the browser's 10-minute timer is bypassable; the temporary token's 10-minute expiry does not terminate an already established session.
7. **No company-wide free-user budget:** free usage is not yet capped by a shared company allowance.
8. **No admin cost dashboard:** no consolidated view exists for revenue, actual provider costs, per-user costs, free-user expenditure or contribution margin.
9. **No live measurement baseline:** the usage table currently has no completed cost-bearing AI event.

## 4. Recommended build order

### Phase A — reliable usage accounting

- Add a versioned pricing catalogue on the server, with effective dates and modality-specific rates.
- Record every successful Responses API call using the provider's returned usage.
- Add separate image-generation and web-search line items, including search-content tokens.
- For Realtime, record every `response.done` usage event and modality breakdown, including cached modality tokens. Preserve raw provider usage for reconciliation.
- Track session start/end, elapsed time, image-frame count, and usage events separately. Do not treat elapsed microphone time as the same thing as billable audio tokens.
- Mark estimated client telemetry separately from provider-confirmed or reconciled costs.
- Reconcile aggregate application costs against OpenAI's organisation/project costs reporting.

### Phase B — customer entitlement and wallet

Design server-controlled tables for:

- Plans and plan versions.
- Customer subscriptions and renewal periods.
- Included monthly AI allowance.
- Purchased top-up balance and its expiry rules.
- Wallet transactions (grant, reserve, settle, release, adjustment, expiry).
- Per-request usage events and idempotency keys.
- Company-wide free-user budget and daily/monthly caps.

All wallet deductions and reservations must happen server-side. Never trust a balance, model choice, cost, plan, or usage amount supplied by the browser. Use atomic database operations to prevent simultaneous requests spending the same balance twice. Do not expose the service-role key or privileged wallet operations to the frontend.

### Phase C — plan-aware AI routing

- Free: local application features first, economical model for limited simple tasks, and only a small number of premium demonstrations (initial proposal: one premium request per monthly period, subject to measured costs).
- Standard: strong everyday AI and a defined monthly allowance for camera and voice.
- Plus: larger allowance for advanced camera, voice and reasoning.
- Route simple requests to cheaper models only after quality checks; preserve premium intelligence for tasks where it materially matters.
- Make the customer allowance understandable without exposing raw token accounting.

### Phase D — hard spending protection

- Check and reserve allowance before each paid operation.
- Enforce daily and monthly per-user caps.
- Enforce session duration and Realtime session counts through controls that cannot be bypassed by editing browser JavaScript.
- Set a company-wide free-user spend pool and stop premium free usage when it is exhausted.
- Add provider spend alerts, internal alerts, and a company emergency stop.
- Reconcile provider costs and flag missing usage events or unexplained differences.

### Phase E — admin and investor reporting

Create a protected admin dashboard showing:

- Paid subscribers by plan.
- Free and paid usage.
- Subscription revenue and top-up revenue.
- Actual/reconciled OpenAI cost by model and feature.
- AI cost per user and per active subscriber.
- Free-user acquisition cost.
- Supabase/infrastructure cost (later, separate from this AI audit).
- Contribution margin, outstanding wallet liabilities, refunds and expired credits.
- Projections at 100, 1,000 and 10,000 paying users using measured distributions, not assumed equal usage.

## 5. Commercial rules to validate

Proposed tiers are provisional, not yet approved for launch:

- Free: ₦0, with limited lightweight requests and a small premium demonstration allowance.
- Standard: ₦4,500/month, with a capped included AI allowance.
- Plus: ₦9,000/month, with a larger capped allowance.
- Additional usage: optional top-up purchase, with clearly disclosed expiry and balance rules.

The included allowance should renew on the customer's subscription renewal date. The company must never promise unlimited use of metered AI. Subscription and top-up balances should be separate so customers can understand what expires and when.

The earlier sample margin model is not yet investor-grade. Replace all assumed costs, exchange rates, payment fees and tax reserves with verified provider, payment-gateway, FX and tax figures before publishing a financial forecast.

## 6. Official references checked

- GPT-6.1 Terra model and standard pricing: https://developers.openai.com/api/docs/models/gpt-6.1-terra
- OpenAI API pricing: https://developers.openai.com/api/docs/pricing
- GPT-Realtime-2.1 mini model and modality pricing: https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini
- Realtime usage, caching and cost optimisation: https://developers.openai.com/api/docs/guides/voice-latency-cost
- Realtime conversation lifecycle and 60-minute maximum: https://developers.openai.com/api/docs/guides/realtime-conversations
- Realtime client-secret expiry semantics: https://developers.openai.com/api/reference/typescript/resources/realtime/subresources/client_secrets/methods/create
- Responses API image generation costs: https://developers.openai.com/api/docs/guides/image-generation
- Web search tool pricing: https://developers.openai.com/api/docs/pricing
- OpenAI prepaid billing: https://help.openai.com/en/articles/8264644-setting-up-prepaid-api-billing
- OpenAI spend limits: https://developers.openai.com/api/docs/guides/spend-limits

## Explicitly deferred

Logo design/price, domain renewal and general hosting-cost comparison are not part of this phase. Revisit them after AI accounting, wallet controls and the real usage baseline are established.


## 7. Additional hidden Realtime transcription charge discovered

The frontend's Realtime `session.update` also configures:

```js
transcription: { model: "gpt-4o-mini-transcribe", language: "en" }
```

This is a separate transcription model used to produce the visible user transcript. OpenAI documents that input transcription in a Realtime session is billed separately from the main Realtime model. The current `gpt-4o-mini-transcribe` model is deprecated and is scheduled to shut down on **26 February 2027**. Its published estimate is $0.003 per minute.

The current frontend handles `conversation.item.input_audio_transcription.completed` only to display the transcript; it does not record that event's transcription usage. Therefore, the current usage ledger can miss this separate transcription charge.

**Required decision:** test whether Genie needs a separate visible transcript at all. If not, remove the extra transcription configuration and rely on the Realtime model's direct audio understanding. If the transcript is important, migrate to a supported transcription path and separately meter its duration/token usage. Do not simply change the model ID without a quality and compatibility test.

Official references:
- https://developers.openai.com/api/docs/models/gpt-4o-mini-transcribe
- https://developers.openai.com/api/docs/guides/transcription
- https://developers.openai.com/api/docs/guides/voice-latency-cost

## 8. Stronger Realtime cost enforcement is technically possible

OpenAI now documents a server-side **sideband WebSocket** for WebRTC Realtime calls. The browser's SDP response includes a `Location` header containing the call ID. The backend can attach to the same call using its secret API key, monitor server events and usage, apply session controls, and receive the final `session.closed` event. The frontend currently does not pass the SDP call ID to a backend monitor.

This is the preferred direction for authoritative Realtime metering and server-controlled termination. The current client-side `response.done` usage report should remain telemetry only until a trusted backend event stream is implemented.

Implementation must account for the hosting runtime's execution lifetime: a short-lived Edge Function should not be assumed to remain alive for a full voice session. Verify a suitable persistent server-side worker or supported long-lived connection architecture before selecting the deployment method.

Official references:
- https://developers.openai.com/api/docs/guides/voice-server-controls
- https://developers.openai.com/api/docs/guides/voice-webrtc
- https://developers.openai.com/api/docs/guides/realtime-conversations

## 9. Corrected model and price baseline

The deployed ordinary AI model is **GPT-6.1 Terra**, not GPT-6.2 Sol. Its model page currently publishes standard pricing of $1 per million uncached input tokens, $0.05 per million cached input tokens and $5 per million output tokens. The current `genie-ai` usage formula matches these rates.

The deployed Realtime model is **GPT-Realtime-2.1 mini**, not GPT-Live. Its billing is modality-token based; do not apply GPT-Live's per-minute session price to this implementation.

This corrects earlier planning examples that used a different model's rates. Recalculate all unit economics using the actual deployed models and the exact request usage returned by OpenAI.

Official references:
- https://developers.openai.com/api/docs/models/gpt-6.1-terra
- https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini


## 10. Metering correction deployed — 12 December 2026

Supabase Edge Function `genie-realtime-token` is now version **14**. Its Realtime usage estimator now reads `input_token_details.cached_tokens_details` and prices cached input separately by modality:

- Cached audio input: $0.30 / million tokens (instead of $10).
- Cached image input: $0.08 / million tokens (instead of $0.80).
- Cached text input: $0.06 / million tokens (instead of $0.60).

Uncached modality inputs and output tokens retain their existing rates. Cached token counts are capped at their corresponding modality input counts to prevent malformed usage data from creating negative uncached counts.

The stored raw usage now explicitly marks this source as `client_reported` and `billing_status: unverified`. This is an important safeguard: **the correction improves cost estimates, but it does not make browser-supplied usage authoritative and must not yet be used for final customer wallet settlement.**

Deployment verification confirmed that version 14 contains all three cached-modality calculations and the unverified-source marker. No OpenAI test request was made, so this change did not consume AI credits.

## 11. Runtime constraint confirmed

Supabase's current hosted Edge Function limits are 150 seconds on Free and 400 seconds on Pro and above. This is shorter than the maximum lifetime of a Realtime session. Although Supabase supports WebSocket connections, a normal Edge Function cannot be assumed to remain alive for an entire 60-minute Realtime session under these limits.

Therefore the production voice monitor must use a persistent runtime or another architecture that can observe the entire call, or it must use a safe server-enforced shorter session duration that fits the runtime. We will not present a 400-second monitor as full-session protection.

References:
- https://supabase.com/docs/guides/functions/limits
- https://supabase.com/docs/guides/functions/websockets
- https://developers.openai.com/api/docs/guides/voice-latency-cost
- https://developers.openai.com/api/reference/resources/live/sideband-websocket


## 12. Separate Realtime transcription metering added — 12 December 2026

The live frontend uses `gpt-4o-mini-transcribe` to display speech transcripts. This is a separate billable ASR model, not included in the Realtime model's own response usage.

The frontend now submits the transcription-completed event's usage and provider event ID to the backend usage logger. The backend records it as a separate `realtime_transcription` event, with the model fixed server-side as `gpt-4o-mini-transcribe`. It supports both usage forms documented by OpenAI:

- Token usage: input tokens at $1.25/M and output tokens at $5/M.
- Duration usage: $0.003 per minute.

The frontend also sends each Realtime response ID, so duplicate response and transcription events can be rejected by the database rather than counted twice. The transcript display itself is unchanged.

**Migration applied:** `genie_ai_usage_events` now includes `provider_event_id`, `accounting_source`, `billing_status`, and `pricing_version`. A unique constraint on (user_id, feature, provider_event_id) supports idempotent event ingestion. RLS and existing user access rules were not relaxed.

**Function deployed:** `genie-realtime-token` version **15**. It:
- Calculates cached Realtime audio, image and text input at their discounted modality rates.
- Records transcription usage separately.
- Uses an idempotent upsert for provider events.
- Labels browser-supplied usage as `client_reported` and `unverified`.

Verification confirmed the migration columns and unique constraint exist, the deployed function contains the cached-token and transcription calculations, and the working-branch frontend contains both provider-ID reporting hooks. No OpenAI request was made during this implementation.

**Important boundary:** These are improved estimates and auditable telemetry, not yet authoritative customer billing. A user can still tamper with browser-originated usage reports. Wallet deductions must wait until server-side Realtime event collection or provider-side reconciliation is implemented.

OpenAI references:
- https://developers.openai.com/api/docs/guides/voice-latency-cost
- https://developers.openai.com/api/reference/resources/realtime/server-events
- https://developers.openai.com/api/docs/models/gpt-4o-mini-transcribe
- https://developers.openai.com/api/docs/pricing


## 13. Responses API image and tool metering deployed — 12 December 2026

The deployed `genie-ai` function is now version **22**. Usage is split into separate ledger rows for the main Responses model, image generation, and web search rather than combining multiple services into one feature total.

- **Responses model:** records GPT-6.1 Terra input/output usage at its standard rates, including cached input where reported.
- **Image generation:** reads the Responses API `tool_usage.image_gen` aggregation. It separately prices image input, text input, cached image/text input and generated image output using the currently configured `gpt-image-2.6-sunburst` standard rates. If usage is absent, the image row is marked unverified rather than inventing a flat cost. If optional cached/output breakdowns are missing, the calculation uses a conservative fallback and records that limitation.
- **Web search:** records the billable search-call fee separately using `tool_usage.web_search.num_requests` when available, falling back to observed search-call output items. Search-content token cost remains in the main Responses model row.

The three rows share the provider Response ID but have different feature names, so the database unique constraint prevents duplicate ingestion without merging distinct cost categories.

**Verification status:** deployed version 22 is active. The code was checked for separate text/image/web-search ledger entries, the image usage source, model rates, and idempotent provider-response IDs. No OpenAI request was sent; no AI credits were consumed. Actual image costs still require provider usage data from real successful requests and later reconciliation against OpenAI's billing records.

References:
- https://developers.openai.com/api/reference/python/resources/responses/methods/create
- https://developers.openai.com/api/docs/guides/image-generation
- https://developers.openai.com/api/docs/pricing


## 14. Versioned provider pricing catalogue added — 12 December 2026

A private, RLS-protected table `public.genie_ai_model_pricing` has been added and seeded with the current standard rates used in this audit: GPT-6.1 Terra, GPT-Realtime-2.1 mini (audio/text/image), GPT-4o mini Transcribe, GPT-Image-2.6 Sunburst (image/text), and web search per-call pricing. Each row records a pricing version, effective date and official source URL.

The table is restricted to server-side service-role access; no anon/authenticated policies or grants were added. This creates an auditable rate-card reference for the usage ledger and future admin reporting. The deployed functions currently carry the matching immutable pricing version in each usage event; moving all calculations to dynamic catalogue reads is a later hardening step so a pricing update cannot silently change the interpretation of historical events.

The migration was applied successfully. It does not alter customer balances, subscriptions, app access or AI request behaviour.


## 15. Wallet and subscription database foundation created — 12 December 2026

The database now has inactive templates and protected structures for the customer billing system:

- Versioned Free, Standard and Plus plan templates.
- Customer subscription records and a one-current-subscription-per-user guard.
- Wallet accounts with separate included and purchased balances.
- Credit lots so each subscription allowance and each top-up can have its own expiry date.
- Integer micro-USD usage reservations and settlement fields.
- A wallet ledger with unique idempotency keys.
- A company-wide free-user monthly budget and emergency-stop setting.
- Links from AI usage events to reservations and provider request IDs, plus a field for actual reconciled cost.

All seven new billing tables have RLS enabled and are restricted to service-role access. The wallet ledger has a database trigger that blocks updates and deletes; corrections must be written as compensating entries rather than rewriting history.

**No commercial plan has been activated.** Free is a zero-price inactive template; Standard and Plus prices and all included allowances remain unset. The company free-user AI budget starts at zero. No user balance was granted, no payment provider was connected, and no existing Genie access or AI request flow was changed. This is database groundwork only: reservation/settlement RPCs and pre-request enforcement are the next implementation stage.

Verification confirmed all seven tables exist with RLS enabled, all three plan templates are inactive, and the ledger immutability trigger is installed.


## 16. Security/performance review and voice-monitor runtime decision

A Supabase security and performance advisor pass was run after the billing schema was added.

- The new billing tables' `RLS enabled / no policy` notices are intentional: the tables are not directly available to anon/authenticated users, and table grants are restricted to the service role. Do not add user-facing policies just to silence this lint.
- The new wallet-ledger trigger now has a fixed `search_path`; its mutable-search-path warning was cleared.
- Indexes were added for the new billing foreign keys. The remaining unindexed-FK and RLS-initplan findings are on pre-existing app tables and are outside this AI billing change.
- Other existing project security notices remain: `pg_net` is installed in the public schema and leaked-password protection is disabled. These are not caused by the Genie billing work and should be reviewed separately.

### Realtime monitor runtime

The current Realtime WebRTC flow already receives the SDP response's `Location` header, which contains the call ID needed to attach a server-side monitor. Supabase Edge Functions support WebSockets, but their 400-second Pro wall-clock limit is too short for a 10-minute voice session.

Google Cloud Run supports WebSockets and allows a request timeout up to 60 minutes. Its documentation also warns that open WebSocket connections keep the instance active and incur instance-based billing, and that reconnecting clients may land on a different instance. For Genie, the intended design is a minimal server-only sideband monitor that:
1. Receives a call ID only after the authenticated Genie backend has associated it with a user's active session.
2. Connects to the same Realtime call using the server-held OpenAI API key.
3. Records provider-originated response usage and final session/termination status.
4. Enforces the session's server-authorized maximum duration and closes the call through the supported Realtime hangup control.
5. Persists session state so monitor reconnects cannot duplicate usage or lose the user/session association.

Cloud Run is a technically suitable candidate for the persistent monitor, but **it has not been deployed and no hosting spend has been committed**. Before deployment, we still need to verify the exact Realtime hangup/final-usage sequence for the deployed endpoint and estimate Cloud Run cost per active voice minute. General hosting/domain research remains deferred as requested.

References:
- https://docs.cloud.google.com/run/docs/triggering/websockets
- https://docs.cloud.google.com/run/docs/configuring/request-timeout
- https://developers.openai.com/api/docs/guides/voice-server-controls
- https://developers.openai.com/api/reference/resources/realtime/server-events


## 17. Atomic wallet operations implemented and tested — 12 December 2026

The backend now has service-role-only database functions for:
- Idempotent wallet credit grants, with a separate expiring lot for each grant.
- Atomic pre-request reservation, using a per-user advisory lock and row locks so simultaneous requests cannot spend the same balance.
- Included credits consumed before top-ups; expiring credits are consumed before non-expiring credits within each bucket.
- Automatic expiry of unused credit lots before a reservation, with the aggregate wallet balance adjusted.
- Settlement from provider usage, returning unused reserved amounts to their original lots if those lots are still valid.
- Release of the full reservation after a failed provider request.
- Company free-user budget reservation, settlement and release, including a company-wide emergency stop.
- Idempotent duplicate handling for grant keys, reservation keys and settlement calls.
- Explicit recording of any provider cost above the reserved amount as company-absorbed exposure rather than allowing a negative customer wallet.
- Append-only ledger protection. Direct edits/deletes are blocked; internal foreign-key cleanup actions are allowed so account deletion/cascade behavior is not accidentally broken.

The database functions use a fixed empty search path, explicitly qualified table names, and EXECUTE permission only for `service_role`. Verification confirmed that `authenticated` and `anon` cannot execute these functions.

**Rollback-only tests passed** for grant, reservation, duplicate reservation, expired-credit handling, settlement, duplicate settlement, company budget accounting, release, overage absorption, and ledger immutability. The test created a synthetic auth user inside a transaction and rolled the entire transaction back; no test user or wallet balance remains.

The SQL migration and repeatable test script are now tracked in the working branch. No actual customer AI request has been charged or blocked. The functions are ready for integration, but the app's AI request path has not yet been switched to enforce wallet reservations. This remains deliberately off until safe reservation ceilings and commercial plan allowances are configured.

**Remaining integration work:** calculate conservative per-feature pre-request reservation ceilings, connect the Edge Functions to reserve before calling OpenAI, settle only after provider usage arrives, and release on provider failure. Realtime still needs server-side sideband metering before any customer voice wallet can be settled from authoritative usage.


## 18. Billing control switch and stale-reservation cleanup — 12 December 2026

A private singleton control table, `public.genie_billing_controls`, now stores the global wallet-enforcement switch and reservation-configuration version. The switch is initialized to **false** and is restricted to service-role access. No customer-facing read or write policy was added.

A service-role-only function, `genie_cleanup_expired_ai_reservations`, now releases expired open reservations in bounded batches. It uses row-level `FOR UPDATE SKIP LOCKED` so concurrent cleanup workers do not process the same reservation, delegates release to the existing idempotent release function, restores credits only to lots that remain valid, and returns the reservation's company-budget hold. Successfully cleaned reservations are marked `expired`.

Verification on the active Supabase project confirmed:
- The enforcement switch is `false`.
- The cleanup RPC is callable and returned `cleaned: 0` because there were no expired reservations.
- The security advisor still reports the existing intentional RLS-without-policy notices on private billing tables; no public access was introduced.

This migration is tracked on the `genie-billing-foundation` branch. The wallet remains disconnected from live AI requests. A scheduler or authenticated backend invocation must call the cleanup function regularly before wallet enforcement is enabled; expiry timestamps alone do not automatically restore reserved balances.


A rollback-only integration test was also run against a synthetic auth user: the test reserved credits, forced the reservation expiry timestamp into the past, invoked cleanup, and verified that the wallet balance was fully restored, the reservation became `expired`, the free-user company-budget hold returned to zero, and exactly one reservation was counted. The transaction rolled back, leaving no test account or balance behind. The repeatable test is tracked at `supabase/tests/genie_expired_reservation_cleanup.sql`.



## 19. Request envelope and built-in tool ceilings — 12 December 2026

The `genie-ai` Edge Function has been updated and deployed as version 23. The deployment remains JWT-protected and preserves the existing model, instructions, output limit, image fidelity, and user-facing feature set.

New server-side request protections:
- Reject request bodies larger than 16 MiB before parsing; also check the declared content length when present.
- Limit each message's text to 12,000 characters, including text inside multimodal content arrays (the earlier path did not cap `input_text` parts).
- Allow at most four image attachments, each no larger than 8 MiB, with a combined image-data limit of 12 MiB.
- Accept only base64 PNG, JPEG, WEBP and GIF image data URLs.
- Return explicit 400/413 responses for malformed or oversized requests rather than allowing an invalid role to escape the handler and become an unhandled error.
- Set Responses API `max_tool_calls: 3` to bound the total number of built-in tool calls per response. The limit is shared across built-in tools; it is not a limit of three calls per tool.

These limits retain original image bytes and detail settings; no image downscaling or low-detail substitution was introduced. Ordinary requests under the limits continue through the same model and existing tools.

**Deployment verification:** Supabase reports `genie-ai` ACTIVE at version 23 with JWT verification enabled. The deployed source was fetched back and checked for the request-byte limit, image limits and built-in tool-call ceiling.

**Billing remains OFF:** `genie_billing_controls.wallet_enforcement_enabled` was rechecked as `false`. No wallet reservation or settlement was inserted into the live request path in this deployment. No OpenAI live generation test was run because the API credit balance remains exhausted.

**Cost-estimation boundary:** OpenAI's model page confirms the deployed main model's $1/M input and $5/M output standard rates and its image-input capability. However, the public image-input sizing table does not yet explicitly list `gpt-6.1-terra` patch behavior, and image-generation output cost depends on image quality and dimensions. Therefore image and search reservation ceilings must not be guessed from unrelated model defaults. The current change bounds payload sizes and tool count, but it is not itself a complete per-request dollar ceiling.

References reviewed:
- https://developers.openai.com/api/docs/models/gpt-6.1-terra
- https://developers.openai.com/api/docs/guides/images-vision
- https://developers.openai.com/api/docs/guides/image-generation
- https://developers.openai.com/api/docs/pricing



## 20. Disabled-by-default wallet reservation and settlement wiring — 12 December 2026

The genie-ai Edge Function now contains the reservation/settlement integration and is deployed as version 26 (JWT verification remains enabled). The integration reads the private genie_billing_controls.wallet_enforcement_enabled flag on each authenticated request. The live flag was checked after deployment and remains **false**. With the flag false, no wallet reservation, settlement or release RPC is called, and the existing model/tools/request experience remains unchanged apart from the already documented request-envelope protections.

When the flag is eventually enabled, the current provisional billable mode is deliberately restricted to bounded text and app-function requests:
- Reject image-input requests in billable mode until gpt-6.1-terra image-token sizing and image billing ceilings are validated.
- Omit web search and image generation tools in billable mode until their complete pre-request ceilings are validated. These tools remain present when the switch is off.
- Limit serialized conversation input to 64 KiB in billable mode.
- Reserve before calling OpenAI. The provisional text ceiling uses a 2x UTF-8 byte-to-token allowance, a 20,000-token prompt/framing allowance, and the 1,200-token output ceiling at the currently recorded model rates. This is intentionally conservative but remains a draft calculation, not an approved customer tariff.
- Run bounded expired-reservation cleanup before each new reservation, then call the atomic reserve RPC.
- Release the reservation on provider HTTP errors, network failures, or missing usage evidence.
- Settle only when both provider input and output token counts are explicitly present and numeric; otherwise release the hold and mark the usage event unverified. Settlement uses the provider's returned Responses usage, including cached-input pricing. Any amount above the hold is recorded by the database as company-absorbed exposure, not an extra wallet debit.
- If settlement itself fails, the reservation remains held until the cleanup process releases it; this is logged for operational follow-up.

**Safety status:** wallet enforcement is still OFF; no plans were activated, no wallet credits granted, no customer balances changed, and no customer charge occurred. The Edge Function deployment compiled and Supabase reports version 26 ACTIVE. The control row was independently read as false after deployment. No live OpenAI request was run because the API credit balance remains exhausted.

**Not yet approved for activation:** the text reservation formula still needs validation against real provider usage, pricing-catalogue integration, plan allowance configuration, and operational monitoring. Background cleanup scheduling, complete settlement reconciliation, Realtime sideband metering, and image/search ceilings remain launch blockers. Do not enable the global switch based solely on this provisional text-only path.


## 21. Central pricing catalogue and Realtime billing-bypass gate — 12 December 2026

The deployed Edge Functions now read the active, date-effective rows from public.genie_ai_model_pricing rather than relying on separate hard-coded rate constants for new accounting:
- genie-ai uses the catalogue for the Responses text reservation ceiling, text usage cost, image-generation modality usage, and per-call web-search charges.
- genie-realtime-token uses the catalogue for Realtime audio, text and image modality estimates, plus auxiliary transcription token/minute rates.
- Pricing rows are cached in each warm Edge Function isolate for up to 60 seconds. If catalogue pricing is unavailable, the text reservation path fails closed; usage-only accounting marks the cost unverified rather than inventing a price.
- Pricing version is written with each usage event, preserving which rate row was used.

The realtime-token function now also reads the private wallet-enforcement control before issuing a new Realtime client secret. If the global wallet switch is ON, new Realtime voice/camera sessions are refused until authoritative server-side sideband metering is deployed. This closes a future bypass where customers could otherwise avoid the text wallet reservation by using the separate Realtime token endpoint. With the switch OFF, current Realtime behaviour and the existing six-starts-per-24-hour limit are unchanged.

**Deployment verification:** genie-ai is ACTIVE at version 27; genie-realtime-token is ACTIVE at version 17; both retain JWT verification. Wallet enforcement was checked and remains OFF. No OpenAI request or Realtime session was started as part of this change.

**Remaining Realtime launch blockers:** the current browser sends usage logs marked client_reported/unverified, and its 10-minute timer is not an authoritative server control. A server-side monitor must attach to the WebRTC call immediately using the trusted call ID, consume authoritative response/session usage, close sessions at the approved trial/plan ceiling, and settle only after final usage is confirmed. Official implementation references:
- https://developers.openai.com/api/docs/guides/voice-server-controls?api=realtime
- https://developers.openai.com/api/reference/resources/realtime/subresources/client_secrets/methods/create
- https://docs.cloud.google.com/run/docs/triggering/websockets

**Commercial decision remains open:** no free Realtime camera/voice duration, free AI budget, plan price or included allowance is activated. A one-time guided camera trial may be offered only after server-side duration and cost enforcement is operational. Local camera preview and ordinary non-AI app features can remain available without cloud inference.


## 22. Pricing catalogue integrity and commercial trial proposal — 12 December 2026

A repeatable read-only SQL test now exists at supabase/tests/genie_pricing_catalogue_integrity.sql. It checks that each required model/modality has exactly one current pricing row, no stored price is negative, no billing plan is active, and the global wallet switch remains OFF. The test was executed against the live database and passed; its transaction was rolled back and it made no changes.

A separate working proposal now exists at docs/GENIE_MONETIZATION_AND_TRIAL_POLICY.md. It recommends keeping ordinary non-AI app functions and local camera preview available at no AI cost, while offering a one-time paid Genie First Look Pass for a short guided live camera/voice test once server-side usage enforcement exists. This avoids unlimited free cloud inference while still letting hesitant customers try the real experience. The pass duration and naira price are deliberately unset pending measured usage and sideband enforcement. Standard and Plus remain allowance-based, not unlimited. Paystack and Flutterwave are documented as candidates only; no provider is connected or selected.

No plan, free-user budget, trial, top-up, payment or subscription has been activated.


## 23. Reservation pricing snapshot and usage-to-ledger linkage — 12 December 2026

The latest genie-ai deployment is ACTIVE at version 29. It now retains the exact date-effective text pricing row loaded before reservation and uses that same snapshot for both the pre-request maximum hold and post-response settlement. A catalogue change during a provider request therefore cannot cause the reservation and settlement to silently use different rate versions.

The provider usage event is written after the settlement attempt and linked to the originating reservation using reservation_id. The event also records provider_request_id and actual_cost_micro_usd when provider token usage and the pricing snapshot are both valid. This gives the later admin reconciliation a direct path from provider response to wallet reservation and ledger settlement.

If usage is missing, the reservation is released and the event remains unverified. If the pricing snapshot is invalid, the hold is released rather than calculating a fabricated cost. If settlement RPC fails, the reservation remains held for bounded expiry cleanup and the error is logged.

No live provider request was run; these paths have passed deployment compilation only. Runtime accounting still needs a funded, controlled test before activation.


## 24. Trusted automatic expired-reservation cleanup scheduled — 12 December 2026

Supabase pg_cron 1.6.4 is now enabled, and the trusted database job genie-expired-reservation-cleanup is scheduled every minute as the postgres database role. It runs the bounded service-side cleanup function with a batch limit of 200. This restores unused reservation holds after their 10-minute expiry even when no new user request arrives; the per-request cleanup remains as an additional safety net.

The job is recorded in cron.job as active with the expected command. The first scheduled run was subsequently confirmed in cron.job_run_details as succeeded at 2026-12-12 22:17:00 UTC (completed in approximately 4 milliseconds). No reservation existed at verification time, and wallet enforcement remained OFF. The version-controlled migration is supabase/migrations/20261212221638_genie_expired_reservation_cleanup_cron.sql.


## 25. Realtime call proxy and sideband monitor foundation — 12 December 2026

The deployed genie-realtime-token Edge Function is now version 19. It supports a server-side create_call mode that accepts an authenticated browser SDP offer, creates the OpenAI WebRTC call with the server-held API key, reads the trusted call ID from the provider Location header, and records the user-to-call mapping in the private genie_realtime_sessions table. If storing the mapping or the session-start audit event fails, the function attempts to hang up the just-created call and returns an error rather than handing an untracked call to the browser.

The browser implementation on the working branch now uses this server-side call proxy instead of sending the SDP offer directly to OpenAI with a client secret. The existing client-secret mode remains available for compatibility until the branch is reviewed and merged. The browser receives a short-lived HMAC monitor ticket only when the Cloud Run monitor URL and shared secret are configured. It opens the monitor WebSocket before configuring the session; when the monitor is active, client-reported usage logging is suppressed so it cannot race or overwrite provider-side evidence.

A new private genie_realtime_sessions table stores user ownership, provider call/session IDs, feature, nonce, maximum duration, monitoring state, cumulative cost and finalization evidence. RLS is enabled, no client-facing policies exist, and only service_role has access. The read-only SQL security test supabase/tests/genie_realtime_monitor_security.sql passed against the live database.

A Node 22 Cloud Run service scaffold now exists in services/genie-realtime-monitor. It verifies one-use HMAC tickets against private Supabase session records, attaches to the legacy Realtime sideband using the trusted call ID, waits for session.created, records provider response/transcription usage using the versioned pricing catalogue, and requests OpenAI call hangup when the browser monitor disconnects or the server-side 10-minute cap is reached. Usage events are serialized and drained before finalization; incomplete evidence remains unverified. The OpenAI Realtime hangup API explicitly supports WebRTC calls as well as SIP.

**Not deployed:** Cloud Run cannot yet run because its service URL and shared monitor secret have not been configured in Google Cloud/Supabase. Until this is deployed and a funded live test confirms the provider event shapes, the Realtime monitor is not considered active. Wallet enforcement remains OFF, and the existing client-side 10-minute timer is still not authoritative. The global billing switch continues to block new Realtime sessions if billing is enabled before sideband monitoring is configured.

The database feature constraint for genie_ai_usage_events was also corrected to allow the separate realtime_transcription feature, matching the existing transcription accounting code. No live Realtime or OpenAI call was started.


## 26. Atomic Realtime session-start limits and combined cleanup — 12 December 2026

The previous Realtime six-starts-per-24-hours check was a read-then-create sequence and could be exceeded by parallel requests. It has been replaced with service-role-only genie_reserve_realtime_session_slot. The database takes a per-user advisory transaction lock, counts recent session records, and creates a slot before any provider call. Parallel tabs/requests for the same user therefore serialize at the database boundary. Provider failures mark the slot setup_failed; the rate limiter excludes those failed setup attempts but counts started, unverified, monitor-failed and completed sessions.

The deployed genie-realtime-token function is ACTIVE at version 20 and uses this RPC for both legacy client-secret sessions and the new server-side SDP call proxy. The current development throttle remains six starts per account per 24 hours and a 600-second session ceiling; these are not the final free-trial or paid-plan allowances.

The scheduled cleanup now calls genie_run_scheduled_billing_cleanup, which runs both wallet-reservation cleanup and stale Realtime slot cleanup. Stale unused slots become setup_failed; stale calls without an attached monitor become monitor_failed; stale client-secret sessions become unverified. The cron wrapper was corrected after its first combined run exposed that the wallet cleanup function returns JSON rather than an integer. The manual wrapper call and the next scheduled run both succeeded; cron.job_run_details records the successful run at 22:27 UTC. The earlier failed run is retained in history as an observed and corrected error.

Rollback-only test supabase/tests/genie_realtime_session_slots.sql passed, including per-user limit denial, failed-slot release, stale-slot classification, and service-role-only function permissions. All synthetic user/session data was rolled back.


## 27. Live transcription deprecation and replacement pricing — 12 December 2026

OpenAI's current transcription guide now recommends gpt-live-transcribe for realtime microphone/call transcription. The existing gpt-4o-mini-transcribe model is deprecated and scheduled to shut down on 26 February 2027. Official pricing currently lists gpt-live-transcribe at $0.017 per minute, compared with the existing gpt-4o-mini-transcribe rate of $0.003 per minute. This is a material increase (about 5.7x) and must be included in trial and subscription economics.

A current gpt-live-transcribe/audio pricing row has been added to the private catalogue at $0.017/minute, and the pricing integrity test now requires it. The active Genie client and deployed Realtime token function have **not** been switched yet. The model's compatibility with the current semantic-VAD Realtime configuration, transcript events, quality and actual billing evidence must be tested in a funded controlled session first. Do not simply change the model ID without testing; OpenAI's migration guidance warns that model changes may not preserve every capability.

The old model remains in the catalogue for the existing integration until migration. No extra transcription charge has been incurred by adding the catalogue row.


## 28. Final wallet settlement acknowledgement hardening — 12 December 2026

The latest genie-ai deployment is ACTIVE at version 31. Wallet settlement now requires both explicit numeric input/output token usage and a non-empty provider response ID. It no longer invents a placeholder provider event ID when the provider omits one. The Edge Function also inspects the JSON result from genie_settle_ai_usage and only treats settlement as complete when the database returns settled=true. If the RPC returns a structured failure or errors, the reservation remains open for the scheduled expiry cleanup and the provider cost is still logged as actual usage evidence; the company absorbs the uncollected amount rather than pretending the customer was charged.


## 29. Provider-neutral payment order and immutable event ledger — 12 December 2026

A provider-neutral payment foundation is now in the database. genie_payment_orders records a user's intended subscription, top-up or First Look Pass purchase, expected amount in minor units, currency, idempotency key, provider reference, expiry and paid state. genie_payment_events stores normalized provider event IDs, transaction references, amounts, processor fees, tax, net amount, signature-verification status, a payload digest and sanitized metadata. Raw card data and full provider payloads are not stored.

Payment events are append-only and unique by provider plus provider event ID. Payment orders are idempotent by user plus idempotency key. Both tables have RLS enabled, no client-facing policies, and service_role-only access. The rollback-only test supabase/tests/genie_payment_ledger_security.sql passed: direct event update/delete was blocked, duplicate provider events and duplicate order idempotency keys were rejected, and client roles had no direct table access.

No provider has been selected or connected. No payment order, checkout, subscription, top-up, refund or charge has been created. The schema is only the accounting foundation for a later verified Paystack or Flutterwave webhook integration.


## 30. Service-role financial reporting function — 12 December 2026

A private genie_billing_admin_summary(from,to) database function now aggregates verified payment revenue by currency, refunds, processor fees, tax, net collections, pending/paid orders, active subscriptions, actual and estimated AI costs by feature, unknown-usage events, company-absorbed overage, open reservations, wallet balances and the current-month free-user budget. It is SECURITY DEFINER with a fixed empty search_path and EXECUTE permission only for service_role. It does not combine NGN revenue with USD AI costs or claim a net-profit figure; the result explicitly says profit calculation is not ready until FX, infrastructure, support, tax and chargeback costs are included.

The rollback-only test supabase/tests/genie_billing_admin_summary.sql passed using synthetic payment and usage events, verifying gross revenue, refunds, processor fees/tax, net collections and actual AI cost. No synthetic data remains. A protected admin Edge Function/UI and the initial admin allowlist still need to be added after the owner's authenticated Supabase account is identified. The summary function itself is not accessible to normal app users.


## 31. Protected billing admin endpoint — 12 December 2026

A new genie-billing-admin Edge Function is deployed as version 1 with JWT verification enabled. It verifies the signed-in Supabase user, checks a private role allowlist, and only permits owner/finance roles to request the financial summary. Support roles are intentionally excluded from revenue and cost reporting. Report windows are validated and limited to 366 days. The endpoint returns aggregate financial information only; it does not expose raw payment events, card details or other users' private records.

The private genie_billing_admins table has RLS enabled, no client-facing policies, and service_role-only access. The allowlist is intentionally empty until the owner account is identified. The read-only test supabase/tests/genie_billing_admin_access.sql passed; normal authenticated users cannot query the allowlist or call the summary RPC directly. No owner has been added yet and no financial data is exposed to app users.

**Owner setup needed later:** the owner must provide the email used to sign in to Genie/Supabase (or the Supabase Auth user ID) so the correct account can be added with role owner. This is the only missing identity detail for activating the protected dashboard; it is not needed for the current billing switch, which remains OFF.


## 32. Owner/finance report page — 12 December 2026

A separate responsive admin-billing.html page is now in the working branch. It reuses the app's Supabase sign-in session and calls only the JWT-protected genie-billing-admin endpoint. It displays revenue by currency, refunds, fees/tax, AI cost by feature, unknown usage, subscription/order counts, outstanding wallet reservations, customer wallet balances and company free-user budget. It keeps USD AI cost separate from NGN collections and displays the warning that net profit is not yet calculated.

The page is not linked from the public app navigation. It is safe to publish because the Edge Function enforces the owner/finance allowlist server-side. The allowlist remains empty; the owner must provide the email used for Genie/Supabase sign-in or the Supabase Auth user ID before the report page can display financial data.


## 33. Model-level cost reporting — 12 December 2026

The protected financial summary now returns AI costs by both feature and model. The private admin page displays both breakdowns, making it easier to distinguish the cost of the Realtime model from its separate transcription model and future image/search providers. This supports the upcoming gpt-4o-mini-transcribe to gpt-live-transcribe migration decision and p50/p90/p99 cost analysis. The summary still keeps USD AI cost separate from revenue grouped in NGN or other currencies.


## 33. Model-level cost reporting — 12 December 2026

The protected financial summary now returns AI costs by both feature and model. The private admin page displays both breakdowns, making it easier to distinguish the cost of the Realtime model from its separate transcription model and future image/search providers. This supports the upcoming gpt-4o-mini-transcribe to gpt-live-transcribe migration decision and p50/p90/p99 cost analysis. The summary still keeps USD AI cost separate from revenue grouped in NGN or other currencies.


## 34. Top-cost account reporting — 12 December 2026

The financial summary and private admin page now include the 20 highest AI-cost accounts in the selected period, showing account ID, actual provider cost, estimated/unverified cost and event count. This gives the owner a way to spot unusually expensive accounts and investigate abuse without exposing customer records to normal users. The rollback-only financial summary test now verifies the top-cost account result and still passes.


## 35. One-time First Look Pass entitlement guard — 12 December 2026

The payment layer now prevents more than one live First Look Pass payment order per account, and a private entitlement table enforces one granted pass per account. The entitlement record can hold its session allowance, duration and maximum cost ceiling once those values have been validated. It is service_role-only and is not populated. No First Look Pass has been sold or granted. The payment-ledger rollback test now verifies both one-live-order and one-entitlement-per-account rules.


## 36. Verified First Look Pass grant and refund lifecycle — 12 December 2026

Service-role-only functions now grant a First Look Pass only when its payment order is marked paid and a matching provider event is present with a valid signature flag, successful status, matching provider, exact amount and currency. The grant is idempotent; a repeated webhook returns the same entitlement rather than creating a second pass. A separate revocation function only revokes after a verified full refund or chargeback matching the order amount and currency. Repeated refund webhooks are idempotent. Partial or unsigned refund events do not revoke or grant access.

Rollback-only test supabase/tests/genie_first_look_pass_lifecycle.sql passed for grant, duplicate grant, full refund revocation, duplicate revocation, and rejection of an unsigned/partial refund. No entitlement or synthetic user persists. No real payment provider or First Look Pass sale is active. Session duration and cost ceilings remain unconfigured until real usage is measured.


## 37. Nigeria payment provider comparison — 12 December 2026

The monetization policy now compares current official Paystack and Flutterwave Nigeria fees and recurring billing features. Paystack local fees are 1.5% + ₦100 (the flat fee is waived below ₦2,500; cap ₦2,000); its subscriptions API supports cards and Nigerian Direct Debit but does not automatically retry failed subscription charges. Flutterwave local fees are 2% plus 7.5% VAT on the fee; its payment plans manage recurring billing and Nigerian E-mandate requires provider approval. At the provisional ₦4,500/₦9,000 plan prices, Flutterwave is cheaper; for a ₦500 First Look Pass, Paystack is cheaper. No provider has been selected or connected. We will choose one primary provider after confirming merchant eligibility, settlement, recurring payment access and refund/chargeback terms.


## 38. Financial report telemetry filtering — 12 December 2026

A live baseline check found that the historical Realtime session_start telemetry event has no cost payload and was being incorrectly counted as an unknown-cost event and a top-cost account activity. The admin summary now excludes session_start records from AI cost totals, feature/model breakdowns, unknown-usage counts and top-cost account rankings. The financial summary test now inserts a synthetic session_start event and verifies it is excluded. The current one-day baseline report now correctly shows zero unknown-cost events and no cost-bearing account records.


## 39. Realtime voice/camera wallet reservation and settlement wiring — 12 December 2026

The wallet reservation path now covers Realtime sessions as well as text requests. The private billing control row has a nullable per-session Realtime reservation ceiling, a 15-minute reservation TTL and a maximum session duration. The ceiling is deliberately NULL until real provider usage is measured. When the global wallet switch is ON, the Realtime token endpoint fails closed unless (a) the request uses the server-side WebRTC call proxy, (b) the sideband monitor URL and secret are configured, and (c) a positive reservation ceiling is set. It then reserves wallet usage before creating the provider call, stores the reservation ID on the private Realtime session row, and releases the hold on setup/provider failures. Legacy client-secret sessions cannot bypass the reservation gate. Client-reported usage logging is disabled while wallet enforcement is active.

The Cloud Run monitor scaffold now reads the session reservation ID, links provider usage events to that reservation, and settles only after provider session.closed or confirmed hangup plus recorded usage evidence. If finalization or usage evidence is incomplete, it releases the hold; if settlement fails, the 15-minute reservation remains for the scheduled cleanup to release. The reservation function now accepts a bounded TTL argument; text requests explicitly use 10 minutes and Realtime uses the private 15-minute setting. The rollback-only Realtime wallet test passed: session slot -> wallet hold -> linked provider usage -> settlement -> unused balance returned to the wallet and free-company budget correctly accounted.

**Activation status:** global wallet enforcement remains OFF, Realtime reservation ceiling remains NULL, and the Cloud Run monitor is not deployed. No Realtime customer wallet was charged. When billing is eventually enabled, the Realtime endpoint remains blocked until all three monitor/cap prerequisites are present.

## 40. Trusted usage reporting and Realtime health — 12 December 2026

The owner report now excludes client_reported browser usage from provider-cost totals, feature/model rankings and top-cost account rankings. Such events are counted separately as unverified usage and never treated as trusted financial cost. Provider response/sideband events with estimated, confirmed or reconciled evidence are included. Non-billable session_start telemetry is excluded entirely. The owner dashboard also displays active Realtime sessions, unconfirmed finalizations and monitor failures. The rollback-only report test verifies that client-reported estimates cannot inflate trusted costs, session-start events are ignored, and an unconfirmed Realtime session appears in the health summary.


## 41. Release checklist and live safety verification — 12 December 2026

Added docs/GENIE_BILLING_LAUNCH_CHECKLIST.md to distinguish implemented foundations from the remaining owner/deployment/measurement work. Final live checks at this point show: global wallet enforcement OFF; Realtime reservation ceiling NULL; Realtime TTL 900 seconds; maximum session duration 600 seconds; cleanup cron active with a successful latest run; no active subscriptions, open wallet reservations, payment orders/events, First Look Pass entitlements, admin allowlist entries, wallet accounts, funded wallet lots or recent ledger entries. Deployed Edge Function versions: genie-ai v34, genie-realtime-token v33, genie-billing-admin v1. The draft PR is still open and unmerged; its branch is mergeable. No customer charges or credits were created.


## 42. Chargeback-aware revenue reporting — 12 December 2026

The owner financial summary now reports refunds and chargebacks separately, subtracting both from gross verified collections before calculating net collected. Processor fees (including recorded chargeback fees) and taxes are then deducted for a preliminary net-after-fees/tax figure, still grouped by currency and not presented as company profit. The admin page displays chargebacks as a separate column. The rollback-only financial summary test now verifies gross, refunds, chargebacks, net collected and net after fees/tax.


## 39. Realtime wallet reservation failure-path hardening — 12 December 2026

The authenticated Realtime token function now passes the wallet reservation ID into every post-reservation setup-failure path, including failures returned while creating the OpenAI client-secret session. Those failures release the hold immediately rather than waiting for the expiry cleanup job. Deployed as `genie-realtime-token` version 24 with JWT verification enabled. The deployed source was compared with the working-branch source and matched exactly.

Rollback-only integration tests were rerun successfully for wallet reserve/settle/release, reservation expiry cleanup, Realtime wallet settlement, and First Look Pass payment grant/revocation. The scheduled cleanup job `genie-expired-reservation-cleanup` is active every minute; the five most recent executions were successful.

Live billing remains safely inactive: `wallet_enforcement_enabled=false`; the Realtime reservation ceiling is NULL; the company free-user AI budget cap is USD 0; all Free/Standard/Plus plan templates are inactive; no First Look Pass entitlements exist. No customer balances, subscriptions, or payments were changed by these tests.

The First Look Pass now has a dedicated pass-only Realtime reservation/settlement path and append-only usage ledger; it does not create wallet credits. The customer checkout UI and payment-provider webhook are still unconnected, so the pass must not be sold yet. The Cloud Run sideband monitor is still source-code-only and has not been deployed; the Realtime wallet gate will reject activation without it and a positive, approved session ceiling.


## 40. Billing foreign-key performance indexes and frontend path check — 12 December 2026

Added covering indexes for the new billing foreign keys on billing-admin creator, payment-order plan/subscription/wallet-lot references, and Realtime-session reservation reference. Supabase performance advisor no longer reports those five billing foreign keys as unindexed. Remaining performance notices concern older app tables and pre-existing policy/index patterns; they were not changed as part of billing work.

The current app frontend was checked: live voice/camera starts through the authenticated `create_call` proxy path and sends the SDP offer to `genie-realtime-token`; it then opens the sideband WebSocket when the server returns a monitor ticket. Thus the frontend is already using the secure proxy protocol required by the new Realtime billing gate. Its separate `log_usage` path is explicitly rejected as authoritative when wallet enforcement is ON.


## 43. Provider-side transcription metering and model migration control — 12 December 2026

The sideband monitor already receives Realtime transcription-completed events; its accounting path now uses their provider usage object directly. It supports both duration-based usage (including fractional seconds for cost calculation) and token-based usage, rejects incomplete token usage, and stops/releases the session if a transcription-completed event omits usage evidence rather than silently undercounting. The configured transcription model is stored on each private Realtime session and passed from the server to the client. The live default remains gpt-4o-mini-transcribe; gpt-live-transcribe is an available configuration option but has not been activated because the new path still requires funded compatibility and quality testing. This prevents browser-reported audio duration from being the authority for customer settlement.

Added a pure pricing module and five passing Node tests covering cached/uncached Realtime modality pricing, fractional-duration gpt-live-transcribe pricing, token-priced gpt-4o-mini-transcribe usage, and rejection of incomplete transcription evidence. The Realtime transcription usage is included in the same reservation settlement as the speech model usage.


## 41. Per-user daily and billing-period spend caps — 12 December 2026

Added nullable daily and monthly hard-spend cap fields to each versioned billing plan. The atomic wallet reservation function now requires both limits to be configured for every active plan and fails closed if either is missing. Before reserving, it calculates each account's committed spend as open reservations plus actual settled cost, separately for the current UTC day and the active subscription billing period (or calendar month for Free). The wallet-account row lock serializes concurrent reservations for the same account, so simultaneous requests cannot race past the caps.

The Edge Functions return distinct customer-facing rate-limit responses for daily/monthly exhaustion, insufficient balance, free company budget exhaustion and emergency/configuration failures. The per-user caps are intentionally NULL on inactive plan templates; no commercial values have been chosen.

All 11 rollback-only SQL tests passed after this change, including the new `genie_user_spend_caps.sql` test. It verifies daily denial, monthly denial, and that subsequent reservations use actual settled cost rather than the larger temporary hold. Test accounts and balances were rolled back. Wallet enforcement remains OFF.


## 42. Spend-cap rollover correctness — 12 December 2026

Hardened the daily and subscription-period spend calculations so **all open reservations continue counting against the current cap even if they were created before midnight or before a billing-period boundary**. Settled usage remains assigned to the day and billing period in which the request was created. This closes a rollover gap where a long-running reservation could otherwise disappear from the next day's committed-spend calculation.

The spend-cap test now moves an open reservation into the previous day and confirms that it still blocks additional requests. After settlement, it confirms the next request is charged against actual settled usage for the new day while the monthly period still includes the prior settled cost. The test passed and rolled back.


## 43. Final text/realtime function deployment verification — 12 December 2026

After the spend-cap response-message adjustment, `genie-ai` is deployed as version 34 and `genie-realtime-token` as version 30. Both require JWT verification, and each deployed `index.ts` was compared byte-for-byte with its matching working-branch source. The wallet switch remains OFF; this deployment changes only the guarded billing path and customer-facing denial responses.


## 44. Realtime monitor signed readiness handshake — 12 December 2026

The Realtime Edge Function no longer treats a syntactically valid monitor URL as sufficient. Before creating a wallet reservation or OpenAI call, it now makes a bounded HTTPS request to `/health/billing` with a 30-second HMAC-signed challenge. The Cloud Run monitor verifies that challenge using its own `GENIE_REALTIME_MONITOR_SECRET` and returns `billing_ready=true` only when the shared secret matches. A down service, invalid URL, mismatched secret, or timeout fails closed before any live call or reservation is created.

The Cloud Run monitor's signed health endpoint and the Edge Function handshake are committed to the working branch. `genie-realtime-token` was deployed as version 31 with JWT verification enabled. Cloud Run itself remains undeployed; this readiness path will be exercised after the service is deployed and configured. The global wallet switch remains OFF.


## 44. First Look Pass is now connected to the Realtime reservation lifecycle — 12 December 2026

A paid First Look Pass is no longer only a payment entitlement record. It now has its own private append-only usage ledger and a dedicated reservation RPC. A verified paid order grants one session entitlement with a configured maximum duration, maximum USD cost exposure, expiry and allowed feature scope (voice/camera). The reservation path locks the entitlement, prevents concurrent or repeated use, reserves the configured cost ceiling before the provider call, and links the entitlement to the same Realtime reservation used by sideband settlement.

On confirmed completion, provider usage cost is recorded against the pass reservation and the entitlement becomes consumed; any cost above the reserved ceiling is absorbed by the company. If setup fails before a session is delivered, release restores the pass session count when it is still valid. Any verified refund (including partial refunds) or chargeback revokes the entitlement, and the pass cannot be reserved again. The pass does not create a wallet account or wallet credit. The Realtime Edge Function supports an explicit use_first_look_pass request flag; the customer UI/payment checkout is not enabled yet. The owner report now separates First Look Pass revenue by currency and shows granted/active/consumed/revoked/expired entitlements, provider-usage cost, and company-absorbed overage.

Rollback-only tests passed for verified-payment grant, session reservation and duration/cost ceilings, idempotent retry, provider-cost settlement, session restoration on provider setup failure, and refund revocation. The global wallet switch remains OFF, Realtime reservation ceiling remains NULL, and no real pass or payment was issued.


## 45. Cloud Run image completeness and monitor security CI — 12 December 2026

A deployment review found that the Cloud Run Dockerfile copied `server.js` but omitted its runtime modules. The image now copies `server.js`, `pricing.js` and `health.js`; a `.dockerignore` keeps local dependencies, tests and Git metadata out of the build context. The monitor package pins `ws` to version 8.18.3.

Signed health-ticket verification was extracted into a small testable module. Node's built-in test runner now verifies valid signatures, mismatched secrets, expiry, excessive ticket lifetime and malformed payload rejection. GitHub Actions passed all steps: dependency install, JavaScript syntax, monitor security tests, and a full Docker image build. This validates that the Cloud Run image is complete and buildable, but it has not yet been deployed to a Google Cloud project.


## 46. Cloud Run shutdown finalization — 12 December 2026

The monitor now handles SIGTERM/SIGINT by closing active browser WebSockets, which invokes the normal client-disconnect path to hang up provider calls and finalize usage. A bounded eight-second fallback prevents a stuck process from exceeding Cloud Run's termination grace period. If shutdown interrupts settlement, the scheduled reservation-expiry cleanup remains the fallback. The monitor security tests and Docker image build passed after these runtime changes.


## 47. Realtime monitor session lookup and attach-failure recovery — 12 December 2026

A final source review found that the Supabase REST session lookup returned an array while the monitor consumed it as a single row. The lookup now validates that exactly one owned session row is returned and extracts that object through a separately tested helper. Missing/ambiguous rows or failed secure attachment now trigger provider hangup for the HMAC-verified call and release/finalization when the reservation row is available. A replay of an already-attached or closed ticket is rejected without hanging up the legitimate active call; stale failed states still trigger a hangup attempt.

Added unit tests for single-row extraction and missing/ambiguous rows, and included the new helper in the Cloud Run image. JavaScript syntax checks passed locally against all monitor modules. The Cloud Run monitor remains undeployed, so a real provider sideband attach/close/settlement test is still a launch blocker.


## 45. GPT Image 2.6 pricing and billable-mode decision — 12 December 2026

The current image tool model ID, gpt-image-2.6-sunburst, is supported. The live private pricing catalogue row matches the current official rates: text input $5/M (cached $1.25/M), image input $8/M (cached $2/M), image output $30/M. The official calculator currently shows 823 output image tokens (about $0.02469) for its displayed 1024-square medium example, before image/text input and the mainline gpt-6.1-terra request cost. This is not a total per-image price; actual output tokens vary by selected quality and size. The Responses image guide also notes that cached image-generation inputs are reflected in billing but cached token counts are not included in the returned usage, so a simple usage-only reconciliation cannot verify every cache discount.

The Edge Function records image-generation usage as a separate feature event when the global billing switch is OFF. It now marks the event unverified unless the provider returns image/text input, cached-input and image-output modality breakdowns; it no longer assumes uncached input or substitutes total output tokens and risks overstating/understating cost. Image generation remains excluded from billable mode until a safe per-request reservation ceiling is configured and the provider usage object, cached-input treatment, one-image-per-request limit and complete combined text-plus-image settlement are validated with funded live requests. Do not use the $0.02469 output-only example as the full reservation amount.


## 46. Image-generation accounting evidence tightened — 12 December 2026

The deployed genie-ai Edge Function is now ACTIVE at version 35 with JWT verification enabled. Image-generation usage is recorded as unverified unless the provider returns the complete image/text input, cached-input and image-output modality breakdowns. The estimator no longer assumes uncached input or falls back to total output tokens when image-specific output tokens are absent. This avoids presenting an incomplete estimate as a customer-billable cost. Wallet enforcement remains OFF; image generation remains available in the normal switch-off experience and excluded from the future billable mode pending a validated cap and funded live usage test.


## 48. First Look Pass release semantics and live cost-stop enforcement — 12 December 2026

Hardened pass restoration so the one-time session allowance is restored **only** when the Edge Function confirms a pre-delivery setup failure (`setup_failed:` reason). A provider-sideband finalization failure, a delivered session with unknown usage, or expiry cleanup no longer restores the pass; an active entitlement with a consumed session is marked consumed. The token function now tags its pre-delivery setup/monitor-ticket failures explicitly. This closes a retry path that could otherwise let a customer reuse a pass after a delivered session whose usage could not be confirmed.

The Cloud Run monitor now loads the open reservation's exact cost ceiling before attaching. It tracks provider-reported Realtime response and transcription cost, stops queued usage processing when the ceiling is reached, notifies the frontend, and hangs up the provider call. Settlement charges only up to the reserved amount; any single-event overrun is recorded as company-absorbed rather than charged beyond the customer's agreed hold. The frontend now explains when the live allowance ends a session.

Rollback-only First Look Pass reservation tests now cover idempotent reservation, duration/cost ceiling, confirmed settlement, restoration after a pre-delivery setup failure, and consumption (not restoration) after an unverified finalization following delivery. The test passed. `genie-realtime-token` deployed as version 35 with JWT verification enabled. Cloud Run source changes are committed but the service remains undeployed, so live sideband cost-stop behavior still requires the Cloud Run deployment and a controlled OpenAI test.


## 47. Manual Cloud Run deployment preparation — 12 December 2026

A manual GitHub Actions workflow and mobile-friendly Cloud Shell setup guide are now in the branch. They target the existing Google Cloud project the-genie-517216 and propose us-east1 to keep the monitor near the Supabase us-east-2 project. Deployment uses GitHub Workload Identity Federation restricted to this repository and the billing-foundation branch; it does not require a long-lived service-account JSON key. The runtime identity is separate and is granted access only to the three required Secret Manager secrets.

The workflow is manual-only, minimum instances zero, maximum five, concurrency five, 1 vCPU/1 GiB, and a 60-minute WebSocket request timeout. No workflow was run, no Cloud Run service was created, and no GCP spend was started. The remaining setup requires the project owner to run the Cloud Shell identity setup, create the three secrets, add the two GitHub Actions secrets, deploy manually, and then add the resulting monitor URL and shared secret to Supabase Edge Function secrets. Keep wallet enforcement OFF until a funded end-to-end session test passes.


## 49. Live pass revocation and reservation-ceiling enforcement — 12 December 2026

The monitor now loads the reservation's open cost ceiling and First Look Pass entitlement ID before sideband attachment. It stops the call when accumulated provider-reported Realtime response/transcription cost reaches the reserved ceiling, skips any queued usage tasks after that threshold, and sends the frontend a safety-limit event. Settlement remains capped at the reserved amount, with any final-event overrun absorbed by the company.

For pass-backed sessions, the monitor checks entitlement status before attachment and polls every 15 seconds while the session is active. A verified refund/chargeback revocation, expiry or status-check failure stops the provider call. A monitor attach failure before authentication uses the explicit pre-delivery setup-failure release reason; after authentication, unverified finalization consumes rather than restores the one-time pass. This preserves refund handling without allowing a delivered session to recycle its entitlement.


## 50. First Look Pass and reservation regression suite — 12 December 2026

After the pass-restoration rule, live cost-stop and pass-revocation polling changes, six rollback-only database tests passed again: First Look Pass lifecycle, First Look Pass reservation/settlement, Realtime wallet settlement, ordinary wallet reservations, expired reservation cleanup, and per-user daily/monthly spend caps. The Realtime monitor GitHub Actions workflow also passed after the latest monitor source changes, including syntax checks, security tests and Docker image build.


## 51. First Look Pass ledger foreign-key indexes — 12 December 2026

Added indexes for the First Look Pass usage ledger's entitlement, user, payment-order and optional reservation references. The Supabase performance advisor no longer reports those billing-ledger foreign keys as unindexed. Remaining unindexed-FK and RLS performance findings are on pre-existing conversation/local-update/profile/message tables, not the new billing schema.


## 52. Owner report includes plan caps and billing-control state — 12 December 2026

Extended the service-role-only financial summary with every plan version's price, included allowance, active status, daily hard spend cap and monthly/billing-period hard spend cap, plus the current wallet-enforcement switch, configuration version, Realtime reservation ceiling, reservation TTL and maximum live-session duration. This lets the owner see unconfigured safety limits before activating any plan. The rollback-only admin-summary test now asserts these fields are present and correctly report the current OFF/NULL state; it passed.


## 53. Database-level activation guardrails — 13 December 2026

Added database triggers that prevent an active plan from being saved without a non-negative price and included allowance, positive daily and monthly hard AI cost caps, and a current effective date. A second trigger prevents the global wallet switch from changing from OFF to ON unless at least one valid free plan exists, every active plan has its mandatory caps, and exactly one current complete GPT-6.1 Terra text-pricing row is available. These checks are enforced in PostgreSQL, not just in the admin UI or Edge Function. A rollback-only test verified that activation is rejected before prerequisites are configured and succeeds inside the test transaction only after all prerequisites are supplied. The transaction rolls back, so production remains unchanged and the wallet switch remains OFF.


## 54. Paystack provider foundation — 13 December 2026

Paystack is the selected first payment provider. Work is isolated on
`genie-billing-foundation`; nothing in this section has been deployed to the
live Supabase project and no payment credentials have been added.

Added:
- `supabase/migrations/20261213100000_genie_paystack_product_catalog.sql`:
  private service-role-only product catalogue. It stores server-owned NGN
  prices, plan bindings, wallet credit grants, and First Look Pass limits.
  It deliberately inserts no products and activates none.
- `supabase/functions/genie-paystack-checkout/index.ts`: authenticated
  checkout initializer. It derives identity/email from Supabase Auth, accepts
  only a catalogue product code and idempotency key, creates a private order,
  initializes Paystack server-side, and stores the hosted checkout URL. The
  subscription branch is deliberately closed until recurring lifecycle
  handling is complete.
- `supabase/functions/genie-paystack-webhook/index.ts` and
  `signature.ts`: timestamped raw-body signature verification, server-side
  transaction verification, amount/currency/reference matching, immutable
  payment-event recording, and idempotent fulfilment calls for First Look Pass
  and wallet top-ups.
- `supabase/functions/genie-paystack-webhook/index.test.ts`: signature
  regression tests for valid, tampered, stale, and missing-signature cases.

Safety state:
- No product prices or allowances have been approved or inserted.
- No product is active; no checkout is available.
- Subscription checkout remains blocked until recurring subscription creation,
  renewal, failed invoice, cancellation, and refund handling are implemented.
- No provider keys or webhook signing secret have been configured.
- No function has been deployed; no customer payment or billing activation
  has been attempted.
- Before deployment, add integration tests for amount/currency mismatch,
  duplicate webhook delivery, payment/order state recovery, wallet/pass grant
  idempotency, refunds, and provider failure scenarios.


## 55. Paystack webhook validation and subscription identity follow-up (Dec 13, 2026)

- Fixed a real webhook implementation defect: the handler called an undefined `db()` helper even though the defined REST helper is `rest()`. Both calls now use the defined helper.
- Added `.github/workflows/test-genie-paystack.yml`: GitHub Actions runs `deno check` against the webhook and the signature unit tests on webhook changes.
- GitHub Actions run 49156857446 completed successfully. This confirms the current webhook type-check and signature tests passed in CI; it does not validate live Paystack delivery or database grant flows.
- Added branch-only migration `20261213110000_genie_paystack_subscription_identity.sql` to add `provider_customer_id` and a unique partial index on provider + subscription ID, plus a customer lookup index. It has NOT been applied to Supabase production.
- Subscription checkout remains deliberately blocked. The current webhook still does not activate recurring subscriptions or process renewals, invoice failures, cancellation windows, or subscription refunds. Paystack sends `subscription.create`, `invoice.create`, `charge.success`, `invoice.payment_failed`, `invoice.update`, `subscription.not_renew`, and `subscription.disable`; these events must be implemented with verified transaction-to-subscription association before recurring access can be safely granted.
- No plan prices, wallet credits, First Look Pass settings, Paystack keys, live checkout, database migration, or Edge Function deployment were activated.
- Branch comparison remains divergent: `genie-billing-foundation` is 339 commits ahead and 14 behind `main`. Do not merge blindly. Reconcile the 14 main-only commits and review the full file diffs before opening/merging a release PR.


## 56. Independent refund verification and unit tests (Dec 13, 2026)

- `refund.processed` no longer relies on the webhook body alone. The handler fetches the refund record from Paystack, checks its ID/status/amount/currency/original transaction ID, then verifies the original transaction and matches its ID/reference/currency to the Genie order before recording the event or revoking a First Look Pass.
- Extracted the refund/event matching checks into `refund.ts` and added tests covering a valid processed refund, pending status, amount mismatch, wrong transaction, and wrong refund ID.
- Updated CI to run the complete webhook test directory. GitHub Actions run 49157738500 completed successfully; Deno type-check and both signature/refund test files passed.
- Paystack refund states are not equivalent: only `processed` means the refund has completed; pending/processing/needs-attention/failed have different meanings. See Paystack Refund API and Refunds guide.
- Subscription checkout remains closed. The recurring lifecycle is not yet implemented; no subscription entitlements are activated by webhook events.
- Branch comparison remains divergent. Main has additional security/performance migrations and application changes not present in the working branch. These must be reviewed and selectively reconciled before any release merge.
