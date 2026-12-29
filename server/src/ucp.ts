import type { Fulfillment } from "./fulfillment.ts";
import type { Shipment } from "./domain.ts";

/**
 * A small Universal Commerce Protocol client (release 2026-08-25, MCP transport).
 * Request shapes follow the UCP schemas and Shopify's reference client.
 */
export const UCP_VERSION = "2026-08-25";
export const GLOBAL_CATALOG = "https://catalog.shopify.com/api/ucp/mcp";

/** Published at /.well-known/ucp-agent.json so stores can see what this agent supports. */
export const agentProfile = {
  ucp: {
    version: UCP_VERSION,
    services: { "dev.ucp.shopping": [{
      version: UCP_VERSION, transport: "mcp",
      spec: `https://ucp.dev/${UCP_VERSION}/specification/overview`,
      schema: `https://ucp.dev/${UCP_VERSION}/services/shopping/mcp.openrpc.json`,
    }] },
    capabilities: {
      "dev.ucp.shopping.checkout": [{ version: UCP_VERSION }],
      "dev.ucp.shopping.catalog.search": [{ version: UCP_VERSION }],
      "dev.ucp.shopping.catalog.lookup": [{ version: UCP_VERSION }],
    },
    payment_handlers: {},
  },
};

export class UcpClient {
  constructor(private profileUrl: string, private token?: string, private fetcher: typeof fetch = fetch) {}

  async call<T>(endpoint: string, tool: string, args: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
    const res = await this.fetcher(endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { "content-type": "application/json", accept: "application/json", ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: tool, arguments: {
          meta: { "ucp-agent": { profile: this.profileUrl }, ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}) }, ...args,
        } },
      }),
    });
    const body = (await res.json().catch(() => null)) as any;
    if (body?.error) throw new Error(`UCP ${tool}: ${body.error.message}`);
    if (!res.ok || !body?.result) throw new Error(`UCP ${tool}: HTTP ${res.status}`);
    const out = body.result.structuredContent ?? JSON.parse(body.result.content?.[0]?.text ?? "null");
    if (body.result.isError || !out || out.ucp?.status === "error")
      throw new Error(`UCP ${tool}: ${out?.messages?.map((m: any) => m.content).join("; ") || "the store refused the request"}`);
    return out as T;
  }
}

export interface Found { title: string; price: string; seller: string; url: string }

/** Looks across other shops for things we do not sell. We earn nothing from these. */
export async function findElsewhere(ucp: UcpClient, query: string, country: string): Promise<Found[]> {
  const r = await ucp.call<{ products?: any[] }>(GLOBAL_CATALOG, "search_catalog", {
    catalog: { query, context: { address_country: country }, filters: { available: true }, pagination: { limit: 6 } },
  });
  return (r.products ?? []).flatMap((p) => {
    const v = p.variants?.[0]; const price = p.price_range?.min;
    if (typeof v?.url !== "string" || !v.url.startsWith("https://") || !price) return [];
    return [{ title: String(p.title), price: `${(price.amount / 100).toFixed(2)} ${price.currency}`, seller: String(v.seller?.name ?? v.seller?.domain ?? ""), url: v.url }];
  });
}

interface Checkout { id: string; status: string; continue_url?: string; order?: { id: string } }

/** Buys from our own Shopify store through UCP. The person always pays on the store's page. */
export class UcpFulfillment implements Fulfillment {
  readonly name = "ucp";
  private endpoint: string;
  constructor(private ucp: UcpClient, store: string, private variants: Record<string, string>) { this.endpoint = `https://${store}/api/ucp/mcp`; }

  async available(skus: string[]) {
    const known = skus.filter((s) => this.variants[s]);
    if (!known.length) return new Set<string>();
    const r = await this.ucp.call<{ products?: { variants?: { id: string; availability?: { available?: boolean } }[] }[] }>(
      this.endpoint, "lookup_catalog", { catalog: { ids: known.map((s) => this.variants[s]), filters: { available: true } } });
    const live = new Set((r.products ?? []).flatMap((p) => p.variants ?? []).filter((v) => v.availability?.available !== false).map((v) => v.id));
    return new Set(known.filter((s) => live.has(this.variants[s]!)));
  }
  async checkout(s: Shipment, country: string) {
    const c = await this.ucp.call<Checkout>(this.endpoint, "create_checkout", { checkout: {
      line_items: s.items.map((i) => ({ item: { id: this.variants[i.sku] }, quantity: i.quantity })),
      context: { address_country: country, currency: s.currency },
    } }, s.id);
    if (!c.continue_url?.startsWith("https://")) throw new Error("The store did not return a payment page.");
    return { url: c.continue_url, id: c.id };
  }
  /** Asks the store whether a checkout was paid; returns the order id once it was. */
  async paidOrder(checkoutId: string): Promise<string | null> {
    const c = await this.ucp.call<Checkout>(this.endpoint, "get_checkout", { id: checkoutId });
    // Shopify webhooks use the numeric part of the global id.
    return c.status === "completed" && c.order ? c.order.id.split("?")[0]!.split("/").at(-1)! : null;
  }
}
