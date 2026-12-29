/** The server on Cloudflare: one Durable Object runs the app and holds its data. */
import { DurableObject } from "cloudflare:workers";
import Anthropic from "@anthropic-ai/sdk";
import { Coach } from "../src/agent.ts";
import { createApp } from "../src/app.ts";
import { Companion } from "../src/companion.ts";
import { openDb } from "../src/db.ts";
import { Store } from "../src/domain.ts";
import { SandboxFulfillment } from "../src/fulfillment.ts";
import { use } from "./storage.ts";

interface Env {
  COCO: DurableObjectNamespace<Coco>;
  ANTHROPIC_API_KEY: string; INVITE_CODE: string; AGENT_MODEL: string; DAILY_REPLIES: string;
  ANTHROPIC_BASE_URL?: string;
}

export class Coco extends DurableObject<Env> {
  private app: ReturnType<typeof createApp>;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Without a code, anyone who finds the address could spend the AI budget.
    if (!env.INVITE_CODE || !env.ANTHROPIC_API_KEY) throw new Error("INVITE_CODE and ANTHROPIC_API_KEY must be set.");
    use(ctx.storage.sql);
    const store = new Store(openDb("app.db"));
    const companion = new Companion(store);
    const fulfillment = new SandboxFulfillment();
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined });
    const coach = new Coach({ store, companion, fulfillment, client, model: env.AGENT_MODEL });
    // A photo is reviewed after the reply is sent, so ask Cloudflare to wait for it.
    const review = coach.checkIn.bind(coach);
    coach.checkIn = (user, id) => { const p = review(user, id); ctx.waitUntil(p); return p; };
    this.app = createApp({ store, companion, coach, fulfillment, dataDir: "coco", inviteCode: env.INVITE_CODE.trim(), dailyReplies: Number(env.DAILY_REPLIES) });
  }
  async fetch(request: Request) { return this.app.fetch(request); }
}

export default {
  // The hint keeps it in a region where the AI service is available.
  fetch: (request, env) => env.COCO.get(env.COCO.idFromName("main"), { locationHint: "enam" }).fetch(request),
} satisfies ExportedHandler<Env>;
