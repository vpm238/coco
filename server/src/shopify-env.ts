import { ShopifyFulfillment } from "./fulfillment.ts";

export function shopifyFromEnv(): ShopifyFulfillment {
  const { SHOPIFY_STORE: store, SHOPIFY_ADMIN_TOKEN: token, SHOPIFY_API_VERSION } = process.env;
  if (!store || !token) throw new Error("Set SHOPIFY_STORE and SHOPIFY_ADMIN_TOKEN.");
  return new ShopifyFulfillment({ store, token, apiVersion: SHOPIFY_API_VERSION || "2026-10" });
}
