import { createHmac, timingSafeEqual } from "node:crypto";
import type { Line, Shipment, Store } from "./domain.ts";

export interface Fulfillment {
  readonly name: "sandbox" | "shopify" | "ucp";
  /** SKUs that can be bought right now, from live supplier stock. */
  available(skus: string[]): Promise<Set<string>>;
  /** Returns a hosted payment page, or null when payment is simulated. */
  checkout(shipment: Shipment, country: string): Promise<{ url: string; id?: string } | null>;
  /** The order id once a checkout is paid. Stores that only use webhooks leave this out. */
  paidOrder?(checkoutId: string): Promise<string | null>;
}

export class SandboxFulfillment implements Fulfillment {
  readonly name = "sandbox";
  async available(skus: string[]) { return new Set(skus); }
  async checkout() { return null; }
}

export interface ShopifyConfig { store: string; token: string; apiVersion: string }

/**
 * Shopify collects the address, tax and payment in its hosted checkout. A supplier
 * app installed in the store then fulfils the paid order and reports tracking.
 */
export class ShopifyFulfillment implements Fulfillment {
  readonly name = "shopify";
  constructor(private cfg: ShopifyConfig, private fetcher: typeof fetch = fetch) {}

  async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const res = await this.fetcher(`https://${this.cfg.store}/admin/api/${this.cfg.apiVersion}/graphql.json`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-shopify-access-token": this.cfg.token },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Shopify returned HTTP ${res.status}`);
    const body = (await res.json()) as { data?: T; errors?: unknown };
    if (body.errors || !body.data) throw new Error(`Shopify error: ${JSON.stringify(body.errors)}`);
    return body.data;
  }

  async variants(skus: string[]): Promise<Map<string, { id: string; availableForSale: boolean }>> {
    const data = await this.graphql<{ productVariants: { nodes: { id: string; sku: string; availableForSale: boolean }[] } }>(
      `query($q: String!) { productVariants(first: 100, query: $q) { nodes { id sku availableForSale } } }`,
      { q: skus.map((s) => `sku:"${s}"`).join(" OR ") },
    );
    return new Map(data.productVariants.nodes.filter((v) => skus.includes(v.sku)).map((v) => [v.sku, v]));
  }
  async available(skus: string[]) {
    return new Set([...(await this.variants(skus))].filter(([, v]) => v.availableForSale).map(([sku]) => sku));
  }
  async checkout(shipment: Shipment) {
    const variants = await this.variants(shipment.items.map((i) => i.sku));
    const lineItems = shipment.items.map((i: Line) => {
      const v = variants.get(i.sku);
      if (!v) throw new Error(`No Shopify variant for ${i.sku}`);
      return { variantId: v.id, quantity: i.quantity };
    });
    const { draftOrderCreate: r } = await this.graphql<{
      draftOrderCreate: { draftOrder: { invoiceUrl: string } | null; userErrors: { message: string }[] };
    }>(
      `mutation($input: DraftOrderInput!) {
        draftOrderCreate(input: $input) { draftOrder { id invoiceUrl } userErrors { field message } }
      }`,
      { input: { lineItems, presentmentCurrencyCode: shipment.currency, customAttributes: [{ key: "app_shipment_id", value: shipment.id }], tags: ["app"] } },
    );
    if (!r.draftOrder) throw new Error(`Shopify rejected the order: ${r.userErrors.map((e) => e.message).join("; ")}`);
    return { url: r.draftOrder.invoiceUrl };
  }
}

export function validWebhook(rawBody: string, signature: string | undefined, secret: string): boolean {
  const want = createHmac("sha256", secret).update(rawBody).digest();
  const got = Buffer.from(signature ?? "", "base64");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Orders that did not come from the app are ignored. */
export function applyWebhook(store: Store, topic: string, body: any): boolean {
  if (topic === "orders/paid") {
    const id = body.note_attributes?.find((a: any) => a.name === "app_shipment_id")?.value;
    return typeof id === "string" && store.advance({ id }, "paid", { externalOrderId: String(body.id) });
  }
  if (topic === "orders/cancelled") return store.advance({ externalOrderId: String(body.id) }, "cancelled");
  if (topic === "fulfillments/create" || topic === "fulfillments/update") {
    const to = body.shipment_status === "delivered" ? "delivered" : "shipped";
    const url = body.tracking_url;
    return store.advance({ externalOrderId: String(body.order_id) }, to,
      typeof url === "string" && url.startsWith("https://") ? { trackingUrl: url } : {});
  }
  return false;
}
