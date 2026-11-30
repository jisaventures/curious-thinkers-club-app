# Sign in with Curious Thinkers Club

Customers who buy Quest Packs on Shopify sign in here with the same customer account. The app uses the Shopify Customer Account API (OAuth 2.0 authorization code + OpenID Connect, with PKCE). It is not Multipass. Passwords never reach this app.

## Flow

1. The store's **Go to App** button opens `GET /auth/shopify/login`.
2. The app stores a short-lived httpOnly cookie (`state`, `nonce`, PKCE verifier, optional `returnTo`) and redirects to Shopify.
3. Shopify sends the customer back to `/auth/shopify/callback`.
4. The server checks `state`, exchanges the code (client secret stays on the server), and verifies the ID token (signature, issuer, audience, expiry, nonce).
5. It creates or reuses the club account keyed by the Shopify customer GID, saves encrypted tokens, and syncs owned packs.
6. `POST /auth/shopify/logout` clears the club session, revokes the refresh token, and sends the customer through Shopify's logout endpoint.

Owned packs are read from `shopify_owned_packs`, not from Shopify on every page. Sync runs on sign-in, when My Packs opens a refresh, and at most once every five minutes per customer.

## Environment

```
SHOPIFY_SHOP_DOMAIN=czthzf-tx.myshopify.com
SHOPIFY_SHOP_ID=112645734791
SHOPIFY_CUSTOMER_CLIENT_ID=
SHOPIFY_CUSTOMER_CLIENT_SECRET=
APP_BASE_URL=https://app.curiousthinkersclub.org
SESSION_SECRET=
```

`SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID` and `SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_SECRET` are accepted as aliases. `APP_BASE_URL` must be https. The callback registered in Shopify is `${APP_BASE_URL}/auth/shopify/callback`. The logout URL is `${APP_BASE_URL}/`.

Production (`NODE_ENV=production` or Vercel production) refuses to start if `APP_BASE_URL`, `SESSION_SECRET`, the Shopify client id and secret, or the Supabase keys are missing. Local demo mode does not need them. Shop sign-in checks them again when someone opens `/auth/shopify/login`.

## Deploy

The app is Next.js with a Supabase Postgres database and Supabase Storage. Host it on Vercel. Do not put it on Hostinger shared hosting.

1. Import the GitHub repo in Vercel. Production is the `main` branch. Pull requests get preview URLs.
2. Set these environment variables for Production (never commit the real values):

```
SHOPIFY_SHOP_DOMAIN=czthzf-tx.myshopify.com
SHOPIFY_SHOP_ID=112645734791
SHOPIFY_CUSTOMER_CLIENT_ID=
SHOPIFY_CUSTOMER_CLIENT_SECRET=
APP_BASE_URL=https://app.curiousthinkersclub.org
SESSION_SECRET=
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
NEXT_PUBLIC_DEMO_MODE=false
AUTH_PROVIDER=shopify
SITE_URL=https://app.curiousthinkersclub.org
```

Generate `SESSION_SECRET` with `openssl rand -base64 48`.

3. Deploy, then open the default `*.vercel.app` URL.
4. Add the custom domain `app.curiousthinkersclub.org` in Vercel. Copy the CNAME target Vercel shows. Do not guess it. In Hostinger DNS, delete any existing A, AAAA or CNAME record named `app`, then add the CNAME Vercel gives you.
5. In Shopify Headless, Customer Account API, set:
   - Callback URL: `https://app.curiousthinkersclub.org/auth/shopify/callback`
   - JavaScript origin: `https://app.curiousthinkersclub.org`
   - Logout URL: `https://app.curiousthinkersclub.org/`
6. The store button URL is `https://app.curiousthinkersclub.org/auth/shopify/login`.

Shopify will not call back to localhost. Test sign-in on the deployed site. A local tunnel only works if that exact https URL is also registered in Shopify and `APP_BASE_URL` is set to it.

## Packs

A line item unlocks a pack only when the order is not cancelled, payment is `PAID`, `PARTIALLY_PAID`, or `PARTIALLY_REFUNDED` (and the line still has a refundable quantity), and the product is one of the Questbook handles in `lib/shopify/catalog.ts`. The product handle is checked first. The Shopify product id is used only when the handle is missing or not one of those packs. Printed workbooks and donations are never packs. Each handle is owned once. The shop domain and shop id come from `SHOPIFY_SHOP_DOMAIN` and `SHOPIFY_SHOP_ID`.
