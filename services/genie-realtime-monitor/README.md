# Genie Realtime sideband monitor

This Cloud Run service is the trusted server-side companion to Genie WebRTC calls. It verifies a short-lived HMAC ticket issued by the authenticated Supabase Edge Function, attaches to the OpenAI Realtime call, records provider-reported usage, and hangs up the call if the browser monitor disconnects or the server duration ceiling is reached.

## Required environment / secrets

- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY
- OPENAI_API_KEY
- GENIE_REALTIME_MONITOR_SECRET (same random secret configured in Supabase Edge Function secrets)
- ALLOWED_ORIGINS (comma-separated; include the exact GitHub Pages origin)

Do not expose any of these secrets to the browser or commit them to GitHub.

## Deploy

From this directory, deploy as a Cloud Run service with:
- Node.js 22
- request timeout at least 660 seconds (the session cap is currently 600 seconds)
- concurrency 1
- minimum instances 0
- a modest maximum instance count
- HTTPS only

Example command after setting secrets in Secret Manager:

```sh
gcloud run deploy genie-realtime-monitor \
  --source . \
  --region YOUR_CLOUD_RUN_REGION \
  --timeout 660 \
  --concurrency 1 \
  --min 0 \
  --max 10 \
  --set-env-vars ALLOWED_ORIGINS=https://churchillgodwin16-stack.github.io \
  --set-secrets SUPABASE_URL=GENIE_SUPABASE_URL:latest,SUPABASE_SERVICE_ROLE_KEY=GENIE_SUPABASE_SERVICE_ROLE_KEY:latest,OPENAI_API_KEY=GENIE_OPENAI_API_KEY:latest,GENIE_REALTIME_MONITOR_SECRET=GENIE_REALTIME_MONITOR_SECRET:latest
```

After deployment, save the service URL as the Supabase Edge Function secret `GENIE_REALTIME_MONITOR_URL`, and save the same random HMAC secret as `GENIE_REALTIME_MONITOR_SECRET`. Do not enable wallet enforcement yet.

## Protocol

1. Supabase creates the OpenAI WebRTC call server-side and stores the trusted call ID and user mapping.
2. Supabase returns the SDP answer and a 90-second HMAC ticket to the authenticated browser.
3. Browser opens `wss://SERVICE/monitor` and sends `{"type":"authenticate","ticket":"..."}`.
4. Service verifies signature, expiry, user/session row, and one-time nonce before attaching to OpenAI sideband.
5. Service waits for `session.created`, stores provider session ID, then sends `authenticated` to the browser.
6. Provider `response.done` usage and transcription usage are logged as provider-sideband evidence using the versioned pricing catalogue.
7. If the browser disconnects or the 10-minute server ceiling is reached, the service calls OpenAI's Realtime hangup endpoint and records finalization status.

The service now supports the private wallet reservation lifecycle. When a Realtime session row contains a wallet reservation ID, the monitor links provider usage events to that reservation and settles it only after provider session.closed or a confirmed hangup plus recorded usage evidence. If finalization or usage evidence is incomplete, it releases the reservation; if settlement fails, the reservation remains held until the scheduled expiry cleanup releases it. When the global wallet switch is OFF, the monitor only records provider usage and does not charge a customer wallet.

## Local validation

```sh
npm ci
npm start
curl http://localhost:8080/health
```

A live OpenAI call is required to test sideband attachment and provider event shapes. Do not run that test until the API account has sufficient credit and the owner approves a controlled test.


## Safety note

The monitor is intentionally not considered active until the browser receives an authenticated acknowledgement from this service. The ticket is short-lived and one-use; the service checks the owner, call ID, and nonce against the private Supabase session row before attaching to the Realtime sideband. The browser connection is kept open for the session; if it drops, the service requests the OpenAI WebRTC call hangup. The OpenAI Realtime hangup endpoint supports both SIP and WebRTC calls. A provider session.closed event is treated as finalization evidence only after the usage queue is drained.


## Current server-side safeguards

Realtime session slots are reserved atomically in Supabase before the provider call is created. The per-account development limit is six starts per rolling 24 hours. The database cleanup job marks unused slots and stale unmonitored calls for review. The sideband service enforces the stored session-duration ceiling and the browser-disconnect hangup path. When wallet enforcement is enabled, Supabase reserves the configured per-session ceiling before creating the provider call and stores the reservation ID on the private session record. The reservation TTL is 15 minutes for a session capped at up to 10 minutes. The per-session cost ceiling is currently NULL and the global wallet switch is OFF. Supabase will fail closed if the switch is enabled without a deployed monitor, valid monitor secret and positive per-session ceiling.


## Transcription usage accounting

The sideband monitor also records provider usage from Realtime input-audio transcription completion events. It supports the provider's duration-based usage object (priced using exact fractional seconds) and token-based usage object. These events are linked to the same session reservation as speech-model usage, so transcription is included in the final settlement rather than relying on browser-reported audio duration. If a transcription-completed event omits usage evidence, the monitor stops the session and releases the hold instead of silently settling an incomplete amount. The transcription model is stored on the private session row and selected by the server. Its live default remains gpt-4o-mini-transcribe; gpt-live-transcribe is available as a future configuration after compatibility and quality testing. Run `npm test` to execute the deterministic pricing tests before deployment.


## Billing readiness handshake

Before the Supabase Edge Function reserves a wallet amount or asks OpenAI to create a billable Realtime call, it calls `/health/billing` over HTTPS with a short-lived HMAC-signed health ticket. This verifies that the Cloud Run service is responding and that its `GENIE_REALTIME_MONITOR_SECRET` matches the secret configured in Supabase. The endpoint returns `billing_ready: true` only for a valid ticket. The public `/health` route is only a liveness probe and is not sufficient to authorize billable sessions.

If the signed readiness handshake fails or times out, the Edge Function starts no provider call and creates no wallet reservation. Keep the monitor URL set to the Cloud Run HTTPS service root (no path, query string or fragment).


## Instance shutdown handling

Cloud Run sends a termination signal when an instance is being replaced or shut down. The monitor now closes its active browser WebSockets on SIGTERM/SIGINT; the normal disconnect path asks OpenAI to hang up each active call and runs the usage-finalization/settlement logic. A bounded eight-second force-exit prevents a stuck process from exceeding the platform's shutdown grace period. This is a best-effort safety path; the reservation expiry cleanup remains the final recovery mechanism if shutdown interrupts accounting.


The monitor validates the session lookup as exactly one row before attaching. A failed lookup or failed attach for a valid signed call ticket triggers a provider hangup; a replay of a ticket for an already-attached/closed session is rejected without interrupting the active session. The single-row lookup helper has dedicated unit tests and is included in the Cloud Run image.


## Live reservation and pass revocation enforcement

When a session has a wallet reservation, the monitor loads the exact open reservation ceiling before attaching. Provider-reported Realtime response and transcription usage is accumulated in micro-USD; when the ceiling is reached, the monitor stops further queued usage processing, signals the client, and hangs up the provider call. The final settlement charges no more than the reservation; a final usage event may cross the threshold, and that excess is recorded as company-absorbed rather than charged beyond the hold.

For a First Look Pass, the monitor verifies the entitlement is active before sideband attachment and rechecks its status every 15 seconds while the session is live. A refund, chargeback revocation, expiry or status-check failure safely ends the live call. If secure monitor attachment fails before the session is authenticated/delivered, the pass session count is restored; after delivery, an unverified finalization consumes the pass rather than restoring it.
