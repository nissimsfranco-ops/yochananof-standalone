# Yochananof Family Grocery List — Standalone Free Edition (v3.30)

This is the v3.30 checkout-link update. The link to Yochananof appears after a pickup slot is selected. It opens Yochananof for payment; the app does not pay.

Set up your own database. The repository does not contain a shopping list, order history, or deployment credentials. This app does not authenticate access to its shared list. Put the site behind access control before using it for private data.

## Files
- `site/index.html` — Main shopping list UI + seamless `🛒 Order` modal
- `site/app.js` — Shared family list, product matching, barcode/search picker, Last Order, Master List, Branch lists
- `site/yochananof-order.js` — Direct Yochananof Mishor Adumim (`Store: s138`) GraphQL integration from the browser (on an Israeli IP):
  - SMS OTP login (`sendLoginOtpV2` + `generateCustomerTokenOtp` + `generateCustomerTokenFromRememberMeToken`)
  - Mishor Adumim pickup slot picker & reservation (`deliverySlots` + `ReserveDeliverySlot`)
  - One-tap cart clearing & population (`customerCart`, `removeItemFromCart`, `addProductsToCart`)
  - Silent background 24-hour catalog price refresh (`POST /api/catalog/update`)
- `site/compare.html` — 3-way price comparison (Yochananof Online vs Yochananof Branch vs Rami Levy Branch using public Israeli government transparency feeds)
- `site/_worker.js` — Cloudflare Worker + D1 backend (syncs list, saved choices, master list, and catalog prices across phones)
- `site/catalog.json` — Built-in Mishor Adumim catalog snapshot (auto-updated in D1 by `yochananof-order.js`)
- `site/config.js`, `site/styles.css`, `site/sw.js`, `site/manifest.webmanifest`, `site/icons/*`

## Self-Hosting on Cloudflare Pages (Free Tier)
1. Install Wrangler: `npm install -g wrangler` and `wrangler login`
2. Create a free D1 database: `wrangler d1 create yochananof-list`
3. Paste the returned `database_id` into `wrangler.toml`
4. Deploy: `wrangler pages deploy site --project-name yochananof-list`
