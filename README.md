# ActiveSub

A VTU web app for selling airtime and data (MTN, Airtel, Glo, 9mobile).

**Stack:** static front-end (`index.html`, no build step) + Supabase (auth, Postgres, row-level security), hosted on Vercel.

## Status
- Real sign-up / log-in, wallet, orders and history are live against Supabase.
- Wallet money only moves through server-side database functions (`place_order`, `fail_order`, `credit_wallet`, `complete_order`); clients cannot edit balances.
- Purchases are switched off (`app_settings.purchases_enabled = false`) until a VTU provider and payment gateway are connected.

## Files
- `index.html` the app
- `terms.html`, `privacy.html` draft placeholder pages, to be reviewed before launch
- `manifest.json`, `sw.js`, `icon.svg` PWA setup

## Roadmap
1. Payment gateway for wallet funding (webhook calls `credit_wallet`)
2. VTU provider integration (server-side only, calls `complete_order` / `fail_order`)
3. Data plans and pricing, then switch purchases on
4. Admin panel
