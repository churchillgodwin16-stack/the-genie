# Genie Paystack checkout initializer (not deployed)

Authenticated, server-side one-time checkout initialization. The client sends only
`product_code` and a unique `X-Idempotency-Key`; it never chooses the price,
currency, entitlement duration, wallet credit or subscription plan.

## Required secrets
- Existing `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `PAYSTACK_SECRET_KEY` (test key for test mode)
- Optional `GENIE_PAYMENT_CALLBACK_URL` (must be an HTTPS URL on the Genie app)

## Catalog
The function reads only active entries from `genie_payment_products`.
The catalog migration intentionally inserts no products and activates none.
An administrator must approve each product's NGN price and grant configuration
before any checkout can initialize.

## Safety
- Validates the caller's Supabase access token with Auth.
- Derives user identity and email from the verified Auth response.
- Uses service role only inside the Edge Function.
- Enforces server-owned price and currency; currently NGN only.
- Creates an idempotent order before calling Paystack.
- Uses a random provider reference and validates Paystack's response.
- Stores the checkout URL only on the private order row.
- Never fulfills a product. Fulfillment belongs to verified webhook processing.

This function is not deployed. It does not make a payment or activate billing.
