# Virtual Phone

Client-facing portal for hosted phone systems on a voip.ms reseller account. Clients sign up, subscribe, order numbers, and configure routing. The operator manages plans, clients, and provisioning.

The portal runs on Cloudflare Workers with D1. The Phone System account deploy is `https://virtual-phone-system.phone-system.workers.dev`.

## What works

- Marketing pages, client signup and login, and an operator login
- Billing plans with provisioning limits, editable in the admin area
- Stripe Checkout subscriptions, customer portal, invoices, and webhook fulfillment
- voip.ms reseller client creation, DID search, test or live DID orders, subaccounts, routing, voicemail, forwarding, IVR, ring groups, schedules, caller ID filters, CDR, and recordings
- Settings pages where visitors, clients, and operators choose a theme. Operators also set the site default theme and which portal features are available.
- Shared stylesheets and one table component used on every list
- Missing Stripe or voip.ms secrets are shown in the UI. Failed carrier calls are not reported as success.

Live number purchases stay off until `VOIPMS_ALLOW_PURCHASES=true`. The default order path calls voip.ms `orderDID` with `test=1`, which validates the order and does not buy the number.

## Modules

The Worker is split so pages stay thin and behavior comes from configuration and modules:

- `src/config` — app settings, theme catalog, portal feature catalog, and carrier defaults
- `src/modules/auth` — sessions and login
- `src/modules/billing` — Stripe checkout and plan limits
- `src/modules/voipms` — reseller API client and client provisioning
- `src/modules/settings` — theme resolution, site settings, and settings routes
- `src/modules/ui` — layout, shared components, and the `dataTable` renderer
- `public/styles` — `base.css`, `table.css`, and one stylesheet per theme
- `public/app.js` — shared table filter and sort behavior

Themes are `paper`, `harbor`, `midnight`, and `grove`. The choice is stored on the signed-in user and in the `vps_theme` cookie. Visitors without a choice use the site default from `site_settings`.

## Local setup

```bash
npm install
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply virtual-phone --local
npm run dev
```

Open `http://localhost:8787`. The operator account is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD` on the first request.

`wrangler.jsonc` targets the Phone System Cloudflare account (`b14836a7d8f5b07726065385d673ba2a`) and the remote D1 database `virtual-phone` (`9cea4c48-8eeb-44ac-8411-e44adee1963c`). Apply remote migrations with `npx wrangler d1 migrations apply virtual-phone --remote` before relying on a new schema. Keep `VOIPMS_ALLOW_PURCHASES` set to `false` unless you intend to buy numbers.

## Secrets

Set these with `.dev.vars` locally, or `npx wrangler secret put NAME` on a Worker. Do not commit values.

| Name | Purpose |
| --- | --- |
| `ADMIN_EMAIL` | Operator login email |
| `ADMIN_PASSWORD` | Operator login password |
| `VOIPMS_API_USERNAME` | voip.ms account email |
| `VOIPMS_API_PASSWORD` | voip.ms API password, not the portal password |
| `VOIPMS_CLIENT_PASSWORD_KEY` | Encrypts the voip.ms reseller client password stored in D1. At least 16 characters |
| `STRIPE_SECRET_KEY` | Stripe test-mode secret or restricted key |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for `/stripe/webhook` |
| `STRIPE_PUBLISHABLE_KEY` | Optional. Checkout is a server redirect and does not need it |

Non-secret vars in `wrangler.jsonc`:

- `APP_NAME`
- `APP_URL`
- `VOIPMS_ALLOW_PURCHASES` (`false` by default)
- `VOIPMS_DEFAULT_POP`

## voip.ms setup

1. In the voip.ms portal, open SOAP & REST/JSON API, set an API password, and enable the API.
2. Start the app with credentials, sign in as the operator, and open `/admin/setup`. It calls `getIP` and shows the outbound address voip.ms sees.
3. Whitelist that address. voip.ms rejects API calls from other IPs with `ip_not_enabled`.
4. Add a Stripe price ID to each plan before clients can check out.
5. Point a Stripe test webhook at `/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, and `invoice.payment_failed`.

If US or EU customers will be charged, review Stripe Tax before launch. This app does not enable automatic tax.

## Limits

- voip.ms requires an enabled API and a whitelisted source IP. Workers egress addresses are not a single fixed IP.
- The API is rate limited (`api_limit_exceeded`).
- `orderDID` cannot be undone. Keep `VOIPMS_ALLOW_PURCHASES=false` until you intend to buy numbers.
- IVR greetings need a recording ID that already exists on the voip.ms account.
- Some feature lists on the reseller account are not fully client-scoped by the API. The portal stores ownership locally and only shows records created through this app.
- The voip.ms client password created during `signupClient` is encrypted with AES-GCM before it is stored in D1. The key is the Worker secret `VOIPMS_CLIENT_PASSWORD_KEY`. The password is not logged or shown in the portal. Portal login passwords stay hashed with PBKDF2.

## Scripts

- `npm run dev` — local Worker
- `npm run db:migrate:local` — apply D1 migrations locally
- `npm run typecheck`
- `npm test`
