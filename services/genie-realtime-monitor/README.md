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

The service does not charge customer wallets yet. Realtime billing remains blocked by the global wallet switch until a separate reservation/settlement policy is approved and tested.

## Local validation

```sh
npm ci
npm start
curl http://localhost:8080/health
```

A live OpenAI call is required to test sideband attachment and provider event shapes. Do not run that test until the API account has sufficient credit and the owner approves a controlled test.


## Safety note

The monitor is intentionally not considered active until the browser receives an authenticated acknowledgement from this service. The ticket is short-lived and one-use; the service checks the owner, call ID, and nonce against the private Supabase session row before attaching to the Realtime sideband. The browser connection is kept open for the session; if it drops, the service requests the OpenAI WebRTC call hangup. The OpenAI Realtime hangup endpoint supports both SIP and WebRTC calls.


## Current server-side safeguards

Realtime session slots are reserved atomically in Supabase before the provider call is created. The per-account development limit is six starts per rolling 24 hours. The database cleanup job marks unused slots and stale unmonitored calls for review. The sideband service itself enforces the stored 600-second ceiling and the browser disconnect hangup path; the customer wallet remains disabled until this service is deployed and validated.
