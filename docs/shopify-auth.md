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
SHOPIFY_SHOP_DOMAIN=curious-thinkers-club.myshopify.com
SHOPIFY_SHOP_ID=79022587978
SHOPIFY_CUSTOMER_CLIENT_ID=
SHOPIFY_CUSTOMER_CLIENT_SECRET=
APP_BASE_URL=https://app.curiousthinkersclub.org
SESSION_SECRET=
```

`SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID` and `SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_SECRET` are accepted as aliases. `APP_BASE_URL` must be https. The callback registered in Shopify is `${APP_BASE_URL}/auth/shopify/callback`. The logout URL is `${APP_BASE_URL}/`.

When `AUTH_PROVIDER=shopify`, the app checks these as it starts and stops with a clear error if one is missing. Demo mode does not need them. They are also checked again when someone opens shop sign-in.

## Packs

A line item unlocks a pack only when the order is not cancelled, payment is `PAID`, `PARTIALLY_PAID`, or `PARTIALLY_REFUNDED` (and the line still has a refundable quantity), and the product is one of the Questbook handles in `lib/shopify/catalog.ts`. Printed workbooks and donations are never packs. Each handle is owned once.
