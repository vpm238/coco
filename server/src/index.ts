import { mkdirSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { serve } from "@hono/node-server";
import { Coach } from "./agent.ts";
import { createApp } from "./app.ts";
import { Companion } from "./companion.ts";
import { openDb } from "./db.ts";
import { Store } from "./domain.ts";
import { SandboxFulfillment } from "./fulfillment.ts";
import { shopifyFromEnv } from "./shopify-env.ts";
import { UcpClient, UcpFulfillment } from "./ucp.ts";

const env = process.env;
const mode = env.FULFILLMENT || "sandbox";
if (!["sandbox", "shopify", "ucp"].includes(mode)) throw new Error(`Unknown FULFILLMENT "${mode}".`);
const live = mode !== "sandbox";
if (!live && env.NODE_ENV === "production") throw new Error("Sandbox fulfillment is disabled in production. Set FULFILLMENT to shopify or ucp.");
if (live && !env.SHOPIFY_WEBHOOK_SECRET) throw new Error("SHOPIFY_WEBHOOK_SECRET is required for live orders.");

const dataDir = env.DATA_DIR ?? "./data";
mkdirSync(dataDir, { recursive: true });
const store = new Store(openDb(join(dataDir, "app.db")));
const companion = new Companion(store);
// Stores fetch the agent profile from this server's public address, so UCP needs PUBLIC_URL.
const ucp = env.PUBLIC_URL ? new UcpClient(`${env.PUBLIC_URL}/.well-known/ucp-agent.json`, env.UCP_TOKEN || undefined) : undefined;
function ucpStore() {
  if (!ucp || !env.SHOPIFY_STORE || !env.UCP_VARIANTS) throw new Error("FULFILLMENT=ucp needs PUBLIC_URL, SHOPIFY_STORE and UCP_VARIANTS.");
  return new UcpFulfillment(ucp, env.SHOPIFY_STORE, JSON.parse(env.UCP_VARIANTS));
}
const fulfillment = mode === "ucp" ? ucpStore() : mode === "shopify" ? shopifyFromEnv() : new SandboxFulfillment();
const coach = new Coach({ store, companion, ucp, fulfillment, client: new Anthropic(), model: env.AGENT_MODEL || "claude-opus-5-6" });

function refills() {
  const today = new Date().toISOString().slice(0, 10);
  for (const u of store.allUsers()) if (companion.mayOfferRefill(u, today)) try { store.proposeRefill(u); } catch (e) { console.error("refill failed", u.id, e); }
}
refills();
setInterval(refills, 6 * 3_600_000).unref();

serve({ fetch: createApp({ store, companion, coach, fulfillment, dataDir, webhookSecret: env.SHOPIFY_WEBHOOK_SECRET, opsToken: env.OPS_TOKEN || undefined }).fetch, port: Number(env.PORT ?? 8787) },
  (i) => console.log(`API on http://localhost:${i.port} (${fulfillment.name} fulfillment)`));
