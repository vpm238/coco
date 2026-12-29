# Tend

An AI companion for people who are losing hair, worried about it, or just want to look
after it. It listens, styles, keeps track of what they take, and only sometimes suggests
a product, which it then gets to their door.

- `mobile/`: the iOS and Android app (Expo, React Native)
- `server/`: the companion agent, its rules, and the shop automation (Node, Hono, SQLite)
- `docs/flows.md`: the user flows and the rules behind them

## Try it without any accounts

Three terminals. Replies are scripted, photos are not analysed, and nothing is sold.

```sh
cd server && npm install && npm run fake-claude
cd server && ANTHROPIC_BASE_URL=http://localhost:8788 ANTHROPIC_API_KEY=fake npm run dev
cd mobile && npm install && npx expo start      # press w for a browser preview
```

On a phone, set `EXPO_PUBLIC_API_URL` in `mobile/.env` to your computer's address.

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

## Checks

```sh
cd server && npm run typecheck && npm test
cd mobile && npx tsc --noEmit
```
