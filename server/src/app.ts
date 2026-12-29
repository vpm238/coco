import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import type { Coach } from "./agent.ts";
import { bySku, CATALOG } from "./catalog.ts";
import { type Companion, isLate, MOODS, soundsInDanger } from "./companion.ts";
import { RuleError, SYMPTOMS, type Store, type User } from "./domain.ts";
import { applyWebhook, type Fulfillment, validWebhook } from "./fulfillment.ts";
import { agentProfile } from "./ucp.ts";

export interface AppDeps {
  store: Store; companion: Companion; coach: Coach; fulfillment: Fulfillment; dataDir: string; webhookSecret?: string; opsToken?: string;
  /** When set, only people who have it can sign up. */
  inviteCode?: string;
  /** The most AI replies a day for everyone together. A ceiling on the bill. */
  dailyReplies?: number;
}

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(
  (d) => Math.abs(Date.parse(`${d}T12:00:00Z`) - Date.now()) < 38 * 3_600_000, "Day must be today");
const Signup = z.object({
  country: z.string().regex(/^[A-Z]{2}$/),
  goal: z.enum(["understand", "treat", "style", "accept", "care"]),
  washesPerWeek: z.number().int().min(1).max(7),
  sensitivities: z.array(z.string().trim().min(2).max(40)).max(20),
  invite: z.string().max(100).default(""),
  isAdult: z.literal(true), storeConsent: z.literal(true), aiConsent: z.literal(true),
});
const NewCheckIn = z.object({
  day: Day, photo: z.string().max(4_000_000), symptoms: z.array(z.enum(SYMPTOMS)).max(6), note: z.string().max(500).default(""),
});
const Use = z.object({ sku: z.string(), day: Day, slot: z.enum(["morning", "evening", "wash"]), done: z.boolean() });
const MoodIn = z.object({ day: Day, mood: z.enum(MOODS) });
const MedIn = z.object({
  id: z.string().optional(), name: z.string().trim().min(2).max(60), kind: z.enum(["minoxidil", "finasteride", "other"]),
  slots: z.array(z.enum(["morning", "evening"])).min(1).max(2),
  startedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), dosesLeft: z.number().int().min(0).max(1000).nullable(),
});
const DoseIn = z.object({ medId: z.string(), day: Day, slot: z.enum(["morning", "evening"]), taken: z.boolean() });
const Chat = z.object({ day: Day, text: z.string().trim().min(1).max(1000) });

export function createApp(d: AppDeps) {
  const { store, companion, coach, fulfillment } = d;
  const app = new Hono<{ Variables: { user: User } }>();
  const photoDir = (userId: string) => join(d.dataDir, "photos", userId);
  const busy = new Set<string>();
  /** Someone in danger always gets the crisis reply, which costs nothing, whatever the limits say. */
  function spend(text: string, overOwnLimit: boolean) {
    if (soundsInDanger(text)) return;
    if (overOwnLimit) throw new RuleError("You have reached today's message limit.");
    if (d.dailyReplies !== undefined && store.counted("ai") >= d.dailyReplies) throw new RuleError("Coco has talked with a lot of people today and needs to rest until tomorrow.");
    store.count("ai");
  }

  app.onError((err, c) => {
    if (err instanceof RuleError) return c.json({ error: err.message }, 409);
    if (err instanceof z.ZodError) return c.json({ error: err.issues[0]?.message ?? "Invalid request" }, 400);
    if (err instanceof SyntaxError) return c.json({ error: "Invalid JSON" }, 400);
    console.error(err);
    return c.json({ error: "Something went wrong. Please try again." }, 500);
  });
  app.notFound((c) => c.json({ error: "Not found" }, 404));
  app.use(cors());
  app.use(bodyLimit({ maxSize: 5_000_000 }));

  app.get("/health", (c) => c.json({ ok: true, inviteNeeded: !!d.inviteCode }));
  app.get("/.well-known/ucp-agent.json", (c) => c.json(agentProfile, 200, { "cache-control": "public, max-age=3600" }));
  app.get("/countries", (c) => c.json([...new Set(CATALOG.flatMap((p) => p.countries))].sort()));

  app.post("/signup", async (c) => {
    const { isAdult: _a, storeConsent: _s, aiConsent: _i, invite, ...profile } = Signup.parse(await c.req.json());
    if (d.inviteCode) {
      if (store.counted("wrong_invite") >= 50) throw new RuleError("Sign-up is resting until tomorrow.");
      if (invite.trim() !== d.inviteCode) { store.count("wrong_invite"); throw new RuleError("That invite code isn't right. Please check it and try again."); }
    }
    return c.json({ token: store.createUser(profile).token }, 201);
  });

  app.post("/webhooks/shopify", async (c) => {
    const raw = await c.req.text();
    if (!d.webhookSecret || !validWebhook(raw, c.req.header("x-shopify-hmac-sha256"), d.webhookSecret)) return c.json({ error: "Bad signature" }, 401);
    applyWebhook(store, c.req.header("x-shopify-topic") ?? "", JSON.parse(raw));
    return c.json({ ok: true });
  });

  // For whoever runs the store: what needs a human today. No names, photos or conversations.
  app.get("/ops", async (c) => {
    if (!d.opsToken || c.req.header("authorization") !== `Bearer ${d.opsToken}`) return c.json({ error: "Not allowed" }, 401);
    const today = new Date().toISOString().slice(0, 10);
    const live = await fulfillment.available(CATALOG.map((p) => p.sku));
    return c.json({
      late: store.allUsers().flatMap((u) => store.shipments(u.id)).filter((s) => isLate(s, today))
        .map((s) => ({ shipment: s.id, status: s.status, since: s.movedOn, tracking: s.trackingUrl })),
      outOfStock: CATALOG.filter((p) => !live.has(p.sku)).map((p) => p.sku),
    });
  });

  app.use("/me/*", async (c, next) => {
    const user = store.userByToken(c.req.header("authorization")?.replace(/^Bearer /, "") ?? "");
    if (!user) return c.json({ error: "Please sign in again." }, 401);
    c.set("user", user);
    await next();
  });

  app.get("/me/today", (c) => {
    const user = c.get("user");
    const day = Day.parse(c.req.query("day"));
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const done = store.usesOn(user.id, day);
    const paused = store.referral(user.id);
    const checkIns = store.checkIns(user.id);
    const view = (i: ReturnType<Store["routine"]>[number]) => {
      const p = bySku.get(i.sku)!;
      return { ...i, name: p.name, howToUse: p.howToUse, done: done.some((x) => x.sku === i.sku && x.slot === i.slot) };
    };
    // A suggestion stays on the Shelf until they say yes. It never slips into someone's day.
    const bought = new Set(store.shipments(user.id).filter((x) => ["paid", "shipped", "delivered"].includes(x.status)).flatMap((x) => x.items.map((i) => i.sku)));
    const routine = paused ? [] : store.routine(user.id).filter((i) => i.state === "ready" || bought.has(i.sku)).map(view);
    const taken = companion.dosesOn(user.id, day);
    return c.json({
      moment: companion.moment(user, day),
      mood: companion.moods(user.id).find((m) => m.day === day)?.mood ?? null,
      strands: companion.strands(user.id),
      meds: companion.meds(user.id).flatMap((m) => m.slots.map((slot) => ({ medId: m.id, name: m.name, slot, taken: taken.some((t) => t.medId === m.id && t.slot === slot) }))),
      paused, steps: routine.filter((i) => i.weekdays.includes(weekday)), routine,
      checkIn: checkIns.find((x) => x.day === day) ? publicCheckIn(checkIns.find((x) => x.day === day)!) : null,
      checkInDays: [...new Set(checkIns.filter((x) => x.status === "done").map((x) => x.day))],
    });
  });

  app.post("/me/checkins", async (c) => {
    const user = c.get("user");
    const input = NewCheckIn.parse(await c.req.json());
    const bytes = Buffer.from(input.photo, "base64");
    if (bytes.length < 1000 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return c.json({ error: "Please send a JPEG photo." }, 400);
    if (busy.has(user.id)) return c.json({ error: "Your last request is still being reviewed." }, 409);
    spend(input.note, false);
    busy.add(user.id);
    try {
      await mkdir(photoDir(user.id), { recursive: true });
      const photo = join(photoDir(user.id), `${randomUUID()}.jpg`);
      await writeFile(photo, bytes, { mode: 0o600 });
      let id: string;
      try { id = store.createCheckIn(user.id, { ...input, photo }); }
      catch (e) { await rm(photo, { force: true }); throw e; }
      void coach.checkIn(user, id).finally(() => busy.delete(user.id));
      return c.json({ id }, 202);
    } catch (e) { busy.delete(user.id); throw e; }
  });
  app.get("/me/checkins", (c) => c.json(store.checkIns(c.get("user").id).map(publicCheckIn)));
  app.get("/me/checkins/:id/photo", async (c) => {
    const ci = store.checkIns(c.get("user").id).find((x) => x.id === c.req.param("id"));
    if (!ci) return c.json({ error: "Not found" }, 404);
    return c.body(new Uint8Array(await readFile(ci.photo)), 200, { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" });
  });

  app.put("/me/uses", async (c) => { store.setUse(c.get("user").id, Use.parse(await c.req.json())); return c.json({ ok: true }); });

  app.put("/me/mood", async (c) => { const m = MoodIn.parse(await c.req.json()); companion.setMood(c.get("user").id, m.day, m.mood); return c.json({ ok: true }); });
  app.post("/me/moments/dismiss", async (c) => {
    const { id, day } = z.object({ id: z.string().max(120), day: Day }).parse(await c.req.json());
    companion.dismiss(c.get("user").id, id, day); return c.json({ ok: true });
  });
  app.get("/me/meds", (c) => c.json(companion.meds(c.get("user").id)));
  app.put("/me/meds", async (c) => c.json(companion.saveMed(c.get("user").id, MedIn.parse(await c.req.json()))));
  app.delete("/me/meds/:id", (c) => { companion.removeMed(c.get("user").id, c.req.param("id")); return c.json({ ok: true }); });
  app.put("/me/doses", async (c) => { companion.setDose(c.get("user").id, DoseIn.parse(await c.req.json())); return c.json({ ok: true }); });
  app.get("/me/memory", (c) => c.json(companion.facts(c.get("user").id)));
  app.delete("/me/memory/:id", (c) => { companion.forget(c.get("user").id, c.req.param("id")); return c.json({ ok: true }); });

  app.get("/me/messages", (c) => c.json(store.messages(c.get("user").id)));
  app.post("/me/messages", async (c) => {
    const user = c.get("user");
    const { day, text } = Chat.parse(await c.req.json());
    if (busy.has(user.id) && !soundsInDanger(text)) return c.json({ error: "Your last request is still being reviewed." }, 409);
    spend(text, store.messagesToday(user.id) >= 30);
    busy.add(user.id);
    try { return c.json(await coach.chat(user, day, text)); } finally { busy.delete(user.id); }
  });

  app.get("/me/shipments", async (c) => {
    // Protocol checkouts are confirmed by asking the store, so nothing depends on a webhook arriving.
    if (fulfillment.paidOrder) for (const s of store.shipments(c.get("user").id)) if (s.status === "awaiting_payment" && s.checkoutId)
      try {
        const order = await fulfillment.paidOrder(s.checkoutId);
        if (order) store.advance({ id: s.id }, "paid", { externalOrderId: order });
      } catch (e) { console.error("checkout status failed", s.id, e); }
    return c.json({
    sandbox: fulfillment.name === "sandbox",
    shipments: store.shipments(c.get("user").id).filter((s) => !companion.hides(s, new Date().toISOString().slice(0, 10))).filter((s) => s.status !== "declined").map(({ userId: _u, checkoutId: _c, ...s }) => ({
      ...s, items: s.items.map((i) => ({ ...i, name: bySku.get(i.sku)?.name ?? i.sku, summary: bySku.get(i.sku)?.summary ?? "" })),
    })),
    });
  });
  app.post("/me/shipments/:id/approve", async (c) => {
    const user = c.get("user");
    const id = c.req.param("id");
    // A symptom reported after the suggestion was made must stop it.
    if (store.referral(user.id)) throw new RuleError("Product suggestions are paused. Please see a professional first.");
    if (!store.move(user.id, id, "proposed", "approving")) throw new RuleError("This suggestion is no longer open.");
    try {
      const s = store.shipments(user.id).find((x) => x.id === id)!;
      const stock = await fulfillment.available(s.items.map((i) => i.sku));
      if (s.items.some((i) => !stock.has(i.sku))) throw new RuleError("Something in this box just sold out. Ask your coach for an alternative.");
      const pay = await fulfillment.checkout(s, user.country);
      store.move(user.id, id, "approving", pay ? "awaiting_payment" : "paid", pay);
      return c.json({ checkoutUrl: pay?.url ?? null });
    } catch (e) { store.move(user.id, id, "approving", "proposed"); throw e; }
  });
  app.post("/me/shipments/:id/decline", (c) => {
    const [user, id] = [c.get("user").id, c.req.param("id")];
    if (!store.move(user, id, "proposed", "declined") && !store.move(user, id, "awaiting_payment", "declined")) throw new RuleError("This suggestion is no longer open.");
    return c.json({ ok: true });
  });
  if (fulfillment.name === "sandbox") app.post("/me/shipments/:id/simulate-delivery", (c) => {
    if (!store.shipments(c.get("user").id).some((s) => s.id === c.req.param("id"))) return c.json({ error: "Not found" }, 404);
    store.advance({ id: c.req.param("id") }, "delivered");
    return c.json({ ok: true });
  });

  app.delete("/me/account", async (c) => {
    const { id } = c.get("user");
    if (busy.has(id)) return c.json({ error: "A review is still running. Try again in a minute." }, 409);
    await rm(photoDir(id), { recursive: true, force: true });
    store.deleteUser(id);
    return c.json({ ok: true });
  });
  return app;
}

function publicCheckIn({ photo: _, ...c }: ReturnType<Store["checkIns"]>[number]) { return c; }
