import { createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { assessment, box, look, plan, reply, type Script } from "../scripts/scripted.ts";
import { Coach } from "../src/agent.ts";
import { createApp } from "../src/app.ts";
import { CATALOG, findDrugClaim } from "../src/catalog.ts";
import { Companion, crisisReply, soundsInDanger } from "../src/companion.ts";
import { openDb } from "../src/db.ts";
import { Store } from "../src/domain.ts";
import { type Fulfillment, SandboxFulfillment, ShopifyFulfillment } from "../src/fulfillment.ts";
import { toSurface } from "../src/surface.ts";
import { findElsewhere, UcpClient, UcpFulfillment } from "../src/ucp.ts";

const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(2000)]).toString("base64");
const profile = { country: "US", goal: "care", washesPerWeek: 3, sensitivities: [] as string[], isAdult: true, storeConsent: true, aiConsent: true };

let script: Script; let requests: any[]; let store: Store; let companion: Companion; let dataDir: string;
let app: ReturnType<typeof createApp>;

function build(fulfillment: Fulfillment = new SandboxFulfillment(), limits: { inviteCode?: string; dailyReplies?: number } = {}) {
  requests = [];
  dataDir = mkdtempSync(join(tmpdir(), "coach-"));
  store = new Store(openDb(":memory:"));
  companion = new Companion(store);
  const client = new Anthropic({ apiKey: "x", maxRetries: 0, fetch: async (_u, init) => {
    const body = JSON.parse(String(init!.body)); requests.push(body);
    return new Response(JSON.stringify(reply(script, body)), { headers: { "content-type": "application/json" } });
  } });
  app = createApp({ ...limits, opsToken: "ops", store, companion, fulfillment, dataDir, webhookSecret: "s3cret", coach: new Coach({ store, companion, fulfillment, client, model: "claude-opus-5-6" }) });
}
async function call(token: string, method: string, path: string, body?: unknown) {
  const r = await app.request(path, { method, headers: { authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() as any };
}
/** Signs up someone who is already past the first, listening week. */
async function signup(over = {}, joined = 10) {
  const t = (await call("", "POST", "/signup", { ...profile, ...over })).body.token as string;
  if (t) store.db.prepare("UPDATE users SET created_at=? WHERE id=?").run(`${daysAgo(joined)}T00:00:00Z`, store.userByToken(t)!.id);
  return t;
}
async function checkIn(t: string, over = {}) {
  const r = await call(t, "POST", "/me/checkins", { day: today, photo: jpeg, symptoms: [], ...over });
  if (r.status !== 202) return r;
  for (;;) {
    const c = (await call(t, "GET", "/me/checkins")).body.find((x: any) => x.id === r.body.id);
    if (c.status !== "processing") return { status: 202, body: c };
    await new Promise((f) => setTimeout(f, 5));
  }
}
const starter: Script = (turn) => ([{ tools: [assessment(), { name: "search_catalog", input: {} }] }, { tools: [box] }, { tools: [plan] }][turn] ?? { text: "Looks good." });
const lastResults = () => requests.at(-1).messages.at(-1).content;

beforeEach(() => { script = starter; build(); });

describe("photo to doorstep", () => {
  it("reviews a photo, suggests a box, and starts the routine on delivery", async () => {
    const t = await signup();
    expect((await checkIn(t)).body).toMatchObject({ status: "done", message: "Looks good." });
    expect(requests[0].messages[0].content.some((b: any) => b.type === "image")).toBe(true);

    let [s] = (await call(t, "GET", "/me/shipments")).body.shipments;
    expect(s).toMatchObject({ status: "proposed", totalCents: 5900 });
    expect((await call(t, "GET", `/me/today?day=${today}`)).body.routine).toEqual([]); // not before they say yes

    expect((await call(t, "POST", `/me/shipments/${s.id}/approve`)).status).toBe(200);
    expect((await call(t, "POST", `/me/shipments/${s.id}/approve`)).status).toBe(409);
    expect((await call(t, "GET", `/me/today?day=${today}`)).body.routine.map((i: any) => i.state)).toEqual(["arriving", "arriving", "arriving"]);
    await call(t, "POST", `/me/shipments/${s.id}/simulate-delivery`);
    const use = { sku: "SERUM-PEPTIDE-50", day: today, slot: "evening", done: true };
    expect((await call(t, "PUT", "/me/uses", use)).status).toBe(200);
    expect((await call(t, "GET", `/me/today?day=${today}`)).body.steps.find((i: any) => i.sku === use.sku)).toMatchObject({ state: "ready", done: true });
  });

  it("removes undelivered steps when the box is declined", async () => {
    const t = await signup(); await checkIn(t);
    const [s] = (await call(t, "GET", "/me/shipments")).body.shipments;
    await call(t, "POST", `/me/shipments/${s.id}/decline`);
    expect((await call(t, "GET", `/me/today?day=${today}`)).body.routine).toEqual([]);
  });

  it("compares only with a photo at least 28 days older", async () => {
    const t = await signup(); script = (n) => n ? { text: "ok" } : { tools: [assessment()] };
    await checkIn(t); 
    store.db.prepare("UPDATE checkins SET day=?").run(daysAgo(5));
    await checkIn(t);
    const images = () => requests.at(-2).messages[0].content.filter((b: any) => b.type === "image").length;
    expect(images()).toBe(1);
    store.db.prepare("UPDATE checkins SET day=?").run(daysAgo(30));
    await checkIn(t);
    expect(images()).toBe(2);
  });
});

describe("safety rules hold even when the model ignores them", () => {
  it("blocks products and hides the routine when a worrying symptom is reported", async () => {
    const t = await signup();
    const r = await checkIn(t, { symptoms: ["bald_patches"] });
    expect(r.body.assessment.needsProfessional).toBe(true);
    expect((await call(t, "GET", "/me/shipments")).body.shipments).toEqual([]);
    expect((await call(t, "GET", `/me/today?day=${today}`)).body).toMatchObject({ steps: [], paused: expect.stringContaining("bald patches") });
    expect(lastResults()[0]).toMatchObject({ is_error: true });
  });

  it("blocks approving an older suggestion after a referral", async () => {
    const t = await signup(); await checkIn(t);
    const [s] = (await call(t, "GET", "/me/shipments")).body.shipments;
    await checkIn(t, { symptoms: ["sores"] });
    expect((await call(t, "POST", `/me/shipments/${s.id}/approve`)).status).toBe(409);
  });

  it("filters by sensitivity and country", async () => {
    const u = store.createUser({ country: "GB", goal: "care", washesPerWeek: 2, sensitivities: [] }).user;
    expect(store.eligible(u).map((p) => p.sku)).toEqual([]);
    const v = store.createUser({ country: "US", goal: "care", washesPerWeek: 2, sensitivities: ["Peppermint"] }).user;
    expect(store.eligible(v).map((p) => p.sku)).not.toContain("OIL-ROSEMARY-60");
  });

  it("enforces frequency limits and same-day conflicts", () => {
    const u = store.createUser({ country: "US", goal: "care", washesPerWeek: 2, sensitivities: [] }).user;
    store.proposeShipment(u, [{ sku: "SCRUB-SALICYLIC-100", quantity: 1 }, { sku: "OIL-ROSEMARY-60", quantity: 1 }], "x");
    const step = (sku: string, weekdays: number[]) => ({ sku, slot: "wash" as const, weekdays, why: "" });
    expect(() => store.setRoutine(u, [step("SCRUB-SALICYLIC-100", [1, 3])])).toThrow(/limited to 1/);
    expect(() => store.setRoutine(u, [step("SCRUB-SALICYLIC-100", [1]), step("OIL-ROSEMARY-60", [1])])).toThrow(/different days/);
    expect(() => store.setRoutine(u, [step("SHAMPOO-GENTLE-250", [1])])).toThrow(/not owned/);
    store.setRoutine(u, [step("SCRUB-SALICYLIC-100", [1]), step("OIL-ROSEMARY-60", [4])]);
  });

  it.each([["refusal", { stop: "refusal" }], ["no assessment", { text: "hi" }]])("fails the check-in on %s", async (_n, turn) => {
    script = () => turn as any;
    expect((await checkIn(await signup())).body).toMatchObject({ status: "failed", message: null });
  });

  it("keeps catalog copy free of medical claims", () => {
    for (const p of CATALOG) expect(findDrugClaim(`${p.name} ${p.summary} ${p.howToUse}`), p.sku).toBeNull();
    expect(findDrugClaim("Regrows hair")).toBeTruthy();
    expect(findDrugClaim("stops hair loss")).toBeTruthy();
  });
});

describe("accounts", () => {
  it("requires consent, adulthood and a valid token", async () => {
    expect((await call("", "POST", "/signup", { ...profile, storeConsent: false })).status).toBe(400);
    expect((await call("", "POST", "/signup", { ...profile, aiConsent: false })).status).toBe(400);
    expect((await call("", "POST", "/signup", { ...profile, isAdult: false })).status).toBe(400);
    expect((await call("nope", "GET", "/me/checkins")).status).toBe(401);
  });
  it("keeps people out of each other's data", async () => {
    const a = await signup(); const b = await signup(); const c = await checkIn(a);
    const [s] = (await call(a, "GET", "/me/shipments")).body.shipments;
    expect((await call(b, "GET", `/me/checkins/${c.body.id}/photo`)).status).toBe(404);
    expect((await call(b, "POST", `/me/shipments/${s.id}/approve`)).status).toBe(409);
    expect((await call(b, "POST", `/me/shipments/${s.id}/simulate-delivery`)).status).toBe(404);
  });
  it("deletes photos and records with the account", async () => {
    const t = await signup(); await checkIn(t);
    const dir = join(dataDir, "photos", readdirSync(join(dataDir, "photos"))[0]!);
    expect((await call(t, "DELETE", "/me/account")).status).toBe(200);
    expect(existsSync(dir)).toBe(false);
    expect((await call(t, "GET", "/me/checkins")).status).toBe(401);
    expect(store.db.prepare("SELECT count(*) n FROM checkins").get()).toEqual({ n: 0 });
  });
  it("limits check-ins per day", async () => {
    const t = await signup();
    for (let i = 0; i < 3; i++) await checkIn(t);
    expect((await checkIn(t)).status).toBe(409);
    expect(readdirSync(join(dataDir, "photos", readdirSync(join(dataDir, "photos"))[0]!))).toHaveLength(3);
  });
});

describe("chat", () => {
  it("answers with history and without the assessment tool", async () => {
    const t = await signup(); script = () => ({ text: "Sure." });
    await call(t, "POST", "/me/messages", { day: today, text: "Hi" });
    await call(t, "POST", "/me/messages", { day: today, text: "Again" });
    expect(requests.at(-1).messages.map((m: any) => m.content).slice(1)).toEqual(["Hi", "Sure.", "Again"]);
    expect(requests.at(-1).tools.map((x: any) => x.name)).not.toContain("save_assessment");
  });
});

describe("refills", () => {
  it("suggests a refill when about a week is left, once", () => {
    const u = store.createUser({ country: "US", goal: "care", washesPerWeek: 2, sensitivities: [] }).user;
    const s = store.proposeShipment(u, [{ sku: "SERUM-PEPTIDE-50", quantity: 1 }], "x");
    store.move(u.id, s.id, "proposed", "paid"); store.advance({ id: s.id }, "delivered");
    store.setRoutine(u, [{ sku: "SERUM-PEPTIDE-50", slot: "evening", weekdays: [0, 1, 2, 3, 4, 5, 6], why: "" }]);
    expect(store.proposeRefill(u)).toBeNull();
    for (let i = 0; i < 53; i++) store.setUse(u.id, { sku: "SERUM-PEPTIDE-50", slot: "evening", day: daysAgo(i), done: true });
    expect(store.proposeRefill(u)).toMatchObject({ status: "proposed" });
    expect(store.proposeRefill(u)).toBeNull();
  });
});

describe("Shopify", () => {
  let sent: any[]; let stock: boolean; let fail: boolean;
  beforeEach(() => {
    sent = []; stock = true; fail = false;
    build(new ShopifyFulfillment({ store: "x.myshopify.com", token: "t", apiVersion: "2026-10" }, (async (_u: any, init: any) => {
      const b = JSON.parse(init.body); sent.push(b);
      if (b.query.includes("draftOrderCreate")) return Response.json({ data: { draftOrderCreate: fail
        ? { draftOrder: null, userErrors: [{ message: "no" }] } : { draftOrder: { invoiceUrl: "https://x.myshopify.com/pay" }, userErrors: [] } } });
      return Response.json({ data: { productVariants: { nodes: CATALOG.map((p) => ({ id: `gid://${p.sku}`, sku: p.sku, availableForSale: stock })) } } });
    }) as any));
  });
  const hook = (topic: string, body: any, secret = "s3cret") => {
    const raw = JSON.stringify(body);
    return app.request("/webhooks/shopify", { method: "POST", body: raw, headers: {
      "x-shopify-topic": topic, "x-shopify-hmac-sha256": createHmac("sha256", secret).update(raw).digest("base64") } });
  };

  it("goes from checkout to delivery through signed webhooks", async () => {
    const t = await signup(); await checkIn(t);
    const get = async () => (await call(t, "GET", "/me/shipments")).body.shipments[0];
    const s = await get();
    expect((await call(t, "POST", `/me/shipments/${s.id}/approve`)).body).toEqual({ checkoutUrl: "https://x.myshopify.com/pay" });
    const paid = { id: 77, note_attributes: [{ name: "app_shipment_id", value: s.id }] };
    expect((await hook("orders/paid", paid, "wrong")).status).toBe(401);
    expect((await get()).status).toBe("awaiting_payment");
    await hook("orders/paid", paid);
    await hook("fulfillments/create", { order_id: 77, tracking_url: "https://track.example/1" });
    await hook("orders/paid", paid); // repeats must not move it backwards
    expect(await get()).toMatchObject({ status: "shipped", trackingUrl: "https://track.example/1" });
    await hook("fulfillments/update", { order_id: 77, shipment_status: "delivered" });
    expect((await get()).status).toBe("delivered");
    expect((await call(t, "POST", `/me/shipments/${s.id}/simulate-delivery`)).status).toBe(404);
  });
  it("lets people drop an unpaid checkout, but still honours a late payment", async () => {
    const t = await signup(); await checkIn(t);
    const [s] = (await call(t, "GET", "/me/shipments")).body.shipments;
    await call(t, "POST", `/me/shipments/${s.id}/approve`);
    expect((await call(t, "POST", `/me/shipments/${s.id}/decline`)).status).toBe(200);
    expect((await call(t, "GET", "/me/shipments")).body.shipments).toEqual([]);
    await hook("orders/paid", { id: 78, note_attributes: [{ name: "app_shipment_id", value: s.id }] });
    expect((await call(t, "GET", "/me/shipments")).body.shipments[0].status).toBe("paid");
  });
  it("reopens the suggestion when checkout fails or stock runs out", async () => {
    const t = await signup(); await checkIn(t);
    const [s] = (await call(t, "GET", "/me/shipments")).body.shipments;
    fail = true; expect((await call(t, "POST", `/me/shipments/${s.id}/approve`)).status).toBe(500);
    fail = false; stock = false; expect((await call(t, "POST", `/me/shipments/${s.id}/approve`)).status).toBe(409);
    stock = true; expect((await call(t, "POST", `/me/shipments/${s.id}/approve`)).status).toBe(200);
  });
});

describe("launch markets", () => {
  it("serves the US and the EU", async () => expect((await call("", "GET", "/countries")).body).toEqual(["DE", "ES", "FR", "IE", "IT", "NL", "US"]));
  it("prices EU boxes in euros", async () => {
    const t = await signup({ country: "DE" }); await checkIn(t);
    expect((await call(t, "GET", "/me/shipments")).body.shipments[0]).toMatchObject({ currency: "EUR", totalCents: 5900 });
  });
});

describe("care comes before commerce", () => {
  const offers = async (t: string) => (await call(t, "GET", "/me/shipments")).body.shipments.length;
  it("offers nothing in the first week", async () => {
    const t = await signup({}, 2); await checkIn(t);
    expect(await offers(t)).toBe(0);
  });
  it("offers nothing within three days of a rough day, even if the model claims they asked", async () => {
    const t = await signup();
    await call(t, "PUT", "/me/mood", { day: daysAgo(1), mood: "rough" });
    script = (n) => [{ tools: [assessment()] }, { tools: [{ ...box, input: { ...box.input, person_asked: true } }] }][n] ?? { text: "ok" };
    await checkIn(t);
    expect(await offers(t)).toBe(0);
  });
  it("still helps when they ask for a product in chat", async () => {
    const t = await signup({}, 1);
    script = (n) => n ? { text: "ok" } : { tools: [{ ...box, input: { ...box.input, person_asked: true } }] };
    await call(t, "POST", "/me/messages", { day: today, text: "Which shampoo should I get?" });
    expect(await offers(t)).toBe(1);
  });
  it("rejects medical claims in the reason for an offer", async () => {
    const t = await signup();
    script = (n) => [{ tools: [assessment()] }, { tools: [{ ...box, input: { ...box.input, reason: "Regrows hair fast" } }] }][n] ?? { text: "ok" };
    await checkIn(t);
    expect(await offers(t)).toBe(0);
  });
});

describe("danger", () => {
  it.each(["I want to die", "I can’t go on like this", "thinking about suicide", "I'd be better off dead", "I keep hurting myself"])("notices: %s", (x) => expect(soundsInDanger(x)).toBe(true));
  it.each(["This haircut is a disaster", "My hair is dying to be cut", "I feel sad about my hair"])("does not overreact to: %s", (x) => expect(soundsInDanger(x)).toBe(false));
  it("answers with real help and never waits for the model", async () => {
    const t = await signup({ country: "GB" }); requests = [];
    const r = await call(t, "POST", "/me/messages", { day: today, text: "Honestly I don't want to be here" });
    expect(r.body).toMatchObject({ urgent: true, text: expect.stringContaining("116 123") });
    expect((await checkIn(t, { note: "i want to die" })).body.message).toBe(crisisReply("GB"));
    expect(requests).toHaveLength(0);
  });
});

describe("medication", () => {
  const med = { name: "Minoxidil 5%", kind: "minoxidil", slots: ["morning", "evening"], startedOn: daysAgo(20), dosesLeft: 40 };
  it("counts doses and undoes them", async () => {
    const t = await signup(); const { id } = (await call(t, "PUT", "/me/meds", med)).body;
    const dose = { medId: id, day: today, slot: "morning", taken: true };
    await call(t, "PUT", "/me/doses", dose); await call(t, "PUT", "/me/doses", dose);
    expect((await call(t, "GET", "/me/meds")).body[0].dosesLeft).toBe(39);
    await call(t, "PUT", "/me/doses", { ...dose, taken: false });
    expect((await call(t, "GET", "/me/meds")).body[0].dosesLeft).toBe(40);
    const other = await signup();
    expect((await call(other, "PUT", "/me/doses", dose)).status).toBe(409);
    expect((await call(other, "PUT", "/me/meds", { ...med, id })).status).toBe(409);
  });
  it("is recorded from conversation without losing what is known", async () => {
    const t = await signup(); await call(t, "PUT", "/me/meds", med);
    script = (n) => n ? { text: "Noted." } : { tools: [{ name: "save_medication", input: { name: "minoxidil 5%", kind: "minoxidil", slots: ["evening"], started_on: null, doses_left: null } }] };
    await call(t, "POST", "/me/messages", { day: today, text: "I only do minoxidil at night now" });
    expect((await call(t, "GET", "/me/meds")).body).toMatchObject([{ slots: ["evening"], startedOn: med.startedOn, dosesLeft: 40 }]);
  });
  it("explains early minoxidil shedding instead of raising an alarm, but not other symptoms", async () => {
    const t = await signup(); await call(t, "PUT", "/me/meds", med);
    expect((await checkIn(t, { symptoms: ["sudden_shedding"] })).body.assessment.needsProfessional).toBe(false);
    expect((await checkIn(t, { symptoms: ["sudden_shedding", "pain"] })).body.assessment.needsProfessional).toBe(true);
    const u = await signup(); await call(u, "PUT", "/me/meds", { ...med, startedOn: daysAgo(200) });
    expect((await checkIn(u, { symptoms: ["sudden_shedding"] })).body.assessment.needsProfessional).toBe(true);
  });
});

describe("moments", () => {
  const now = async (t: string) => (await call(t, "GET", `/me/today?day=${today}`)).body.moment;
  const med = (days: number, left: number | null = null) => ({ name: "Minoxidil", kind: "minoxidil", slots: ["morning"], startedOn: daysAgo(days), dosesLeft: left });
  it.each([[20, "shedding"], [100, "valley"]])("minoxidil day %i brings up %s", async (d, kind) => {
    const t = await signup(); await call(t, "PUT", "/me/meds", med(d)); expect((await now(t)).kind).toBe(kind);
  });
  it("speaks once a day, and never repeats itself", async () => {
    const t = await signup(); await call(t, "PUT", "/me/meds", med(20, 3));
    const m = await now(t); expect(m.kind).toBe("med_refill");
    await call(t, "POST", "/me/moments/dismiss", { id: m.id, day: today });
    expect(await now(t)).toBeNull();
    store.db.prepare("UPDATE seen SET day=?").run(daysAgo(1));
    expect((await now(t)).kind).toBe("shedding");
  });
  it("puts a hard day before everything", async () => {
    const t = await signup(); await checkIn(t); expect((await now(t)).kind).toBe("box");
    await call(t, "PUT", "/me/mood", { day: today, mood: "rough" });
    expect((await now(t)).kind).toBe("support");
    expect((await call(t, "GET", "/me/shipments")).body.shipments).toHaveLength(1); // made today, before the mood
    store.db.prepare("UPDATE shipments SET created_at=?").run(`${daysAgo(2)}T00:00:00Z`);
    expect((await call(t, "GET", "/me/shipments")).body.shipments).toHaveLength(0);
    expect(companion.mayOfferRefill(store.userByToken(t)!, today)).toBe(false);
  });
  it("offers comfort even after another moment was dismissed that day", async () => {
    const t = await signup(); await call(t, "PUT", "/me/meds", med(20));
    await call(t, "POST", "/me/moments/dismiss", { id: (await now(t)).id, day: today });
    await call(t, "PUT", "/me/mood", { day: today, mood: "rough" });
    const m = await now(t); expect(m.kind).toBe("support");
    await call(t, "POST", "/me/moments/dismiss", { id: m.id, day: today }); expect(await now(t)).toBeNull();
  });
  it("speaks up about a late box and tells operations", async () => {
    const t = await signup(); await checkIn(t);
    const { id } = (await call(t, "GET", "/me/shipments")).body.shipments[0];
    await call(t, "POST", `/me/shipments/${id}/approve`);
    store.db.prepare("UPDATE shipments SET moved_on=?").run(daysAgo(8));
    expect((await now(t)).kind).toBe("late");
    expect((await call("wrong", "GET", "/ops")).status).toBe(401);
    expect((await call("ops", "GET", "/ops")).body).toEqual({ late: [{ shipment: id, status: "paid", since: daysAgo(8), tracking: null }], outOfStock: [] });
  });
  it("brings up a remembered event in time, and forgets on request", async () => {
    const t = await signup(); const id = store.userByToken(t)!.id;
    const f = companion.remember(id, "My brother's wedding", daysAgo(-9));
    expect(await now(t)).toMatchObject({ kind: "event", title: "9 days to go" });
    await call(t, "DELETE", `/me/memory/${f.id}`); expect(await now(t)).toBeNull();
  });
  it("opens a chapter only when photos are far enough apart", async () => {
    const t = await signup(); script = (n) => n ? { text: "ok" } : { tools: [assessment()] };
    await checkIn(t); expect(await now(t)).toBeNull();
    store.db.prepare("UPDATE checkins SET day=?").run(daysAgo(29)); expect(await now(t)).toBeNull();
    await checkIn(t); expect(await now(t)).toMatchObject({ kind: "chapter", title: "One month of showing up" });
  });
  it("adds one strand per day, whatever happened that day", async () => {
    const t = await signup(); await checkIn(t);
    await call(t, "PUT", "/me/mood", { day: today, mood: "tender" }); await call(t, "PUT", "/me/mood", { day: daysAgo(1), mood: "good" });
    expect((await call(t, "GET", `/me/today?day=${today}`)).body.strands).toEqual([{ day: daysAgo(1), mood: "good" }, { day: today, mood: "tender" }]);
  });
});

describe("A2UI surfaces", () => {
  it("sends a valid createSurface message and keeps it in the conversation", async () => {
    const t = await signup(); script = (n) => n ? { text: "Try this." } : { tools: [look] };
    const { surface } = (await call(t, "POST", "/me/messages", { day: today, text: "A look?" })).body;
    expect(surface).toMatchObject({ version: "1.0", createSurface: { catalogId: "coco.app:companion/1" } });
    expect((await call(t, "GET", "/me/messages")).body.at(-1).surface).toEqual(surface);
  });
  it("rejects broken trees", () => {
    const text = (id: string) => ({ id, component: "Text" as const, text: "x", variant: "body" as const });
    expect(() => toSurface([text("a")])).toThrow(/root/);
    expect(() => toSurface([{ id: "root", component: "Column", children: ["root"] }])).toThrow(/more than once/);
    expect(() => toSurface([{ id: "root", component: "Column", children: ["b"] }])).toThrow(/Unknown/);
    expect(() => toSurface([text("root"), text("lost")])).toThrow(/reachable/);
  });
});

describe("UCP", () => {
  let sent: any[]; let paid: boolean;
  const ucp = () => new UcpClient("https://api.example/.well-known/ucp-agent.json", undefined, (async (url: any, init: any) => {
    const { params } = JSON.parse(init.body); sent.push({ url: String(url), ...params });
    const out: any = { ucp: { version: "2026-08-25" } };
    if (params.name === "lookup_catalog") out.products = [{ variants: params.arguments.catalog.ids.map((id: string) => ({ id, availability: { available: true } })) }];
    if (params.name === "search_catalog") out.products = [
      { title: "Silk scarf", price_range: { min: { amount: 2450, currency: "USD" } }, variants: [{ url: "https://shop.example/scarf", seller: { name: "Shop" } }] },
      { title: "Bad link", price_range: { min: { amount: 1, currency: "USD" } }, variants: [{ url: "javascript:alert(1)" }] }];
    if (params.name === "create_checkout") Object.assign(out, { id: "chk_1", status: "requires_escalation", continue_url: "https://shop.example/pay" });
    if (params.name === "get_checkout") Object.assign(out, { id: "chk_1", ...(paid ? { status: "completed", order: { id: "gid://shopify/Order/991?key=a" } } : { status: "incomplete" }) });
    return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: out } });
  }) as any);
  beforeEach(() => { sent = []; paid = false; });

  it("checks out on the store's page and learns about payment from the store", async () => {
    build(new UcpFulfillment(ucp(), "x.myshopify.com", Object.fromEntries(CATALOG.map((p) => [p.sku, `gid://shopify/ProductVariant/${p.sku}`]))));
    const t = await signup(); await checkIn(t);
    const get = async () => (await call(t, "GET", "/me/shipments")).body.shipments[0];
    const s = await get();
    expect((await call(t, "POST", `/me/shipments/${s.id}/approve`)).body.checkoutUrl).toBe("https://shop.example/pay");
    const create = sent.find((x) => x.name === "create_checkout");
    expect(create).toMatchObject({ url: "https://x.myshopify.com/api/ucp/mcp", arguments: {
      meta: { "ucp-agent": { profile: "https://api.example/.well-known/ucp-agent.json" }, "idempotency-key": s.id },
      checkout: { context: { address_country: "US", currency: "USD" } } } });
    expect(JSON.stringify(create)).not.toMatch(/mood|photo|medic/i);
    expect((await get()).status).toBe("awaiting_payment");
    paid = true; expect((await get()).status).toBe("paid");
    store.advance({ externalOrderId: "991" }, "shipped"); expect((await get()).status).toBe("shipped");
  });
  it("finds things in other shops and drops unsafe links", async () => {
    expect(await findElsewhere(ucp(), "silk scarf", "US")).toEqual([{ title: "Silk scarf", price: "24.50 USD", seller: "Shop", url: "https://shop.example/scarf" }]);
  });
});

describe("limits for a shared server", () => {
  const say = (t: string, text: string) => call(t, "POST", "/me/messages", { day: today, text });
  beforeEach(() => { script = () => ({ text: "Hello." }); });

  it("lets in only people with the invite code", async () => {
    build(undefined, { inviteCode: "soft-copper-comb" });
    expect((await call("", "GET", "/health")).body.inviteNeeded).toBe(true);
    expect((await call("", "POST", "/signup", profile)).status).toBe(409);
    expect((await call("", "POST", "/signup", { ...profile, invite: "guess" })).status).toBe(409);
    expect((await call("", "POST", "/signup", { ...profile, invite: " soft-copper-comb " })).status).toBe(201);
  });
  it("stops guessing after fifty wrong codes", async () => {
    build(undefined, { inviteCode: "soft-copper-comb" });
    for (let i = 0; i < 50; i++) await call("", "POST", "/signup", { ...profile, invite: `guess${i}` });
    expect((await call("", "POST", "/signup", { ...profile, invite: "soft-copper-comb" })).status).toBe(409);
  });
  it("stops at the daily ceiling, even for a fresh account", async () => {
    build(undefined, { dailyReplies: 2 });
    const a = await signup();
    expect((await say(a, "Hi")).status).toBe(200);
    expect((await say(a, "Hi again")).status).toBe(200);
    await call(a, "DELETE", "/me/account");
    const b = await signup();
    expect((await say(b, "Hi")).status).toBe(409);
    expect((await checkIn(b)).status).toBe(409);
    expect(requests).toHaveLength(2);
  });
  it("answers someone in danger whatever the limits say", async () => {
    build(undefined, { dailyReplies: 0 });
    const t = await signup();
    const id = store.userByToken(t)!.id;
    for (let i = 0; i < 30; i++) store.addMessage(id, "user", "Hi");
    expect((await say(t, "Hi")).status).toBe(409);
    const r = await say(t, "I want to kill myself");
    expect(r.status).toBe(200);
    expect(r.body.text).toBe(crisisReply("US"));
    expect((await checkIn(t, { note: "I want to kill myself" })).body.message).toBe(crisisReply("US"));
    expect(requests).toHaveLength(0);
  });
});
