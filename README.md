# Coco

An AI companion for people who are losing hair, worried about it, or just want to look
after it. It listens, styles, keeps track of what they take, and only sometimes suggests
a product, which it then gets to their door.

- `mobile/`: the iOS and Android app (Expo, React Native)
- `server/`: the companion agent, its rules, and the shop automation (Node, Hono, SQLite)
- `web/`: the public website (Astro), static pages with no cookies or trackers
- `docs/flows.md`: the user flows and the rules behind them

## Try it without any accounts

Three terminals. Replies are scripted, photos are not analysed, and nothing is sold.

```sh
cd server && npm install && npm run fake-claude
cd server && ANTHROPIC_BASE_URL=http://localhost:8788 ANTHROPIC_API_KEY=fake npm run dev
cd mobile && npm install && npx expo start      # press w for a browser preview
```

On a phone, open Expo Go and scan the code that `npx expo start` prints. The phone and computer must
be on the same Wi-Fi. The app finds the server on your computer by itself. If it can't, set
`EXPO_PUBLIC_API_URL` in `mobile/.env` to `http://<your computer's address>:8787`.

## Try it from a link

The website carries a copy of the app at `/app` with the server running inside the page
(`server/browser/`). Replies are scripted unless the person adds their own Anthropic key, which stays in
that tab. Accounts and photos stay in that browser, so this is for testing, not for customers.

## Put it online

`.github/workflows/server.yml` deploys the server and the web app to Cloudflare on every push to `main`. It needs
four repository secrets: `CLOUDFLARE_API_TOKEN` (the "Edit Cloudflare Workers" template), `CLOUDFLARE_ACCOUNT_ID`,
`ANTHROPIC_API_KEY`, and `INVITE_CODE`, a long phrase you choose and give to testers. Accounts, messages and photos
live in one Durable Object. `DAILY_REPLIES` in `server/wrangler.jsonc` caps AI replies a day for everyone together.
Orders are simulated there.

With a fifth secret, `EXPO_TOKEN` (expo.dev, Account settings, Access tokens), the same run publishes the phone app
and prints a link and QR code for Expo Go.

## Use the real companion

```sh
cd server && cp .env.example .env
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
npm run dev
```

The default model needs 30-day data retention on the Anthropic account.

## Sell for real

The six products in `server/src/catalog.ts` are placeholders. Replace them with products
you have sourced, and have each label and claim checked first.

1. Install your suppliers' Shopify apps, so paid orders reach them on their own.
2. Set the `SHOPIFY_*` values in `.env` and run `npm run shopify:sync`. It creates draft products.
3. Point the `orders/paid`, `orders/cancelled`, `fulfillments/create` and `fulfillments/update`
   webhooks at `/webhooks/shopify`.
4. In Shopify Markets, set fixed euro prices that match `priceEurCents`, with VAT included.
5. Choose `FULFILLMENT=shopify` (Admin API checkouts) or `FULFILLMENT=ucp` (Universal Commerce Protocol).
6. Check `GET /ops` each day. It lists late parcels and sold-out products.

Neither checkout has been run against a live store yet. Place a test order with each before launch.

## The website

```sh
cd web && npm install && npm run dev      # or npm run build, then host dist/ anywhere
```

It draws the same strands as the app, from `mobile/src/lib/strand.ts`. Search engines are told
to stay away until `LAUNCHED=true`. Set that after the guides and the data page are reviewed.

It deploys to GitHub Pages on every push to `main` (`.github/workflows/site.yml`). Turn it on once under
Settings, Pages, Source: GitHub Actions. Pages needs a paid GitHub plan while this repository is private,
and the site itself is public either way.

## Checks

```sh
cd server && npm run typecheck && npm test
cd server && npm run live-check     # real AI, needs a key and costs a few cents
cd mobile && npx tsc --noEmit
cd web && npx astro check && npm run build
```

GitHub runs the first and the last two on every pull request. With an `ANTHROPIC_API_KEY` repository secret, it
also runs the live check when the companion changes on `main`, or on demand from the Actions tab.
