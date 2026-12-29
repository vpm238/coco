import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { type Currency, currencyOf, priceFor, bySku, CATALOG, type Product, type Slot } from "./catalog.ts";

/** A rule was broken. The message is safe to show to users and to the agent. */
export class RuleError extends Error {}

export interface Profile {
  country: string; goal: string; washesPerWeek: number; sensitivities: string[];
}
export interface User extends Profile { id: string }

export const SYMPTOMS = ["itching", "flaking", "pain", "sores", "sudden_shedding", "bald_patches"] as const;
export type Symptom = (typeof SYMPTOMS)[number];
/** These always trigger a referral, whatever the model concludes from the photo. */
const REFER: readonly Symptom[] = ["pain", "sores", "sudden_shedding", "bald_patches"];

export interface Assessment {
  photoUsable: boolean;
  observations: string[];
  comparison: "first_photo" | "too_early" | "similar" | "looks_fuller" | "looks_thinner" | "not_comparable";
  needsProfessional: boolean;
  professionalReason: string;
}
export interface CheckIn {
  id: string; day: string; photo: string; symptoms: Symptom[]; note: string;
  status: "processing" | "done" | "failed"; message: string | null; assessment: Assessment | null;
}
export interface RoutineItem { sku: string; slot: Slot; weekdays: number[]; why: string }
export type ShipmentStatus =
  | "proposed" | "declined" | "approving" | "awaiting_payment" | "paid" | "shipped" | "delivered" | "cancelled";
export interface Line { sku: string; quantity: number }
export interface Shipment {
  id: string; userId: string; status: ShipmentStatus; items: Line[]; reason: string;
  totalCents: number; currency: Currency; checkoutUrl: string | null; trackingUrl: string | null;
  checkoutId: string | null; createdOn: string; deliveredOn: string | null; movedOn: string;
}

const OPEN: ShipmentStatus[] = ["proposed", "approving", "awaiting_payment", "paid", "shipped"];
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const PROGRESS: ShipmentStatus[] = ["awaiting_payment", "paid", "shipped", "delivered"];
const MAX_SHIPMENT_CENTS = 12_000;

const now = () => new Date().toISOString();
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
type Row = Record<string, any>;

export class Store {
  constructor(readonly db: DatabaseSync) {
    // Work in flight when the process stopped can never finish.
    db.exec(`UPDATE checkins SET status='failed' WHERE status='processing';
             UPDATE shipments SET status='proposed' WHERE status='approving';`);
  }

  // Users
  createUser(p: Profile): { user: User; token: string } {
    const id = randomUUID();
    const token = randomBytes(32).toString("base64url");
    this.db.prepare("INSERT INTO users VALUES (?,?,?,?,?,?,?,?)")
      .run(id, hash(token), p.country, p.goal, p.washesPerWeek, JSON.stringify(p.sensitivities), now(), now());
    return { user: { id, ...p }, token };
  }
  userByToken(token: string): User | null {
    const r = this.db.prepare("SELECT * FROM users WHERE token_hash=?").get(hash(token)) as Row | undefined;
    return r ? this.toUser(r) : null;
  }
  allUsers(): User[] {
    return (this.db.prepare("SELECT * FROM users").all() as Row[]).map((r) => this.toUser(r));
  }
  private toUser(r: Row): User {
    return { id: r.id, country: r.country, goal: r.goal, washesPerWeek: r.washes_per_week, sensitivities: JSON.parse(r.sensitivities) };
  }
  joinedOn(id: string): string { return (this.db.prepare("SELECT created_at FROM users WHERE id=?").get(id) as Row).created_at.slice(0, 10); }
  deleteUser(id: string) { this.db.prepare("DELETE FROM users WHERE id=?").run(id); }

  // Check-ins
  createCheckIn(userId: string, c: { day: string; photo: string; symptoms: Symptom[]; note: string }): string {
    const attempts = this.db.prepare("SELECT count(*) n FROM checkins WHERE user_id=? AND day=?").get(userId, c.day) as Row;
    if (attempts.n >= 3) throw new RuleError("You have used all 3 photo check-ins for today.");
    const id = randomUUID();
    this.db.prepare("INSERT INTO checkins VALUES (?,?,?,?,?,?,'processing',NULL,NULL,?)")
      .run(id, userId, c.day, c.photo, JSON.stringify(c.symptoms), c.note, now());
    return id;
  }
  checkIns(userId: string): CheckIn[] {
    return (this.db.prepare("SELECT * FROM checkins WHERE user_id=? ORDER BY created_at DESC, rowid DESC").all(userId) as Row[])
      .map((r) => ({
        id: r.id, day: r.day, photo: r.photo, symptoms: JSON.parse(r.symptoms), note: r.note, status: r.status,
        message: r.message, assessment: r.assessment ? JSON.parse(r.assessment) : null,
      }));
  }
  saveAssessment(userId: string, checkInId: string, a: Assessment): Assessment {
    const c = this.checkIns(userId).find((x) => x.id === checkInId);
    if (!c) throw new RuleError("Unknown check-in.");
    const reported = this.worrying(userId, c);
    const final = reported.length
      ? { ...a, needsProfessional: true, professionalReason: a.professionalReason || `Reported: ${reported.join(", ").replaceAll("_", " ")}` }
      : a;
    this.db.prepare("UPDATE checkins SET assessment=? WHERE id=?").run(JSON.stringify(final), checkInId);
    return final;
  }
  /**
   * Symptoms that call for a referral. Extra shedding is widely reported in the first
   * 12 weeks of minoxidil, so during that window it is explained instead of alarming
   * people into stopping. Everything else always refers.
   */
  private worrying(userId: string, c: { day: string; symptoms: Symptom[] }): Symptom[] {
    const early = this.db.prepare("SELECT 1 FROM meds WHERE user_id=? AND kind='minoxidil' AND started_on BETWEEN ? AND ?")
      .get(userId, addDays(c.day, -84), addDays(c.day, -7));
    return c.symptoms.filter((s) => REFER.includes(s) && !(s === "sudden_shedding" && early));
  }
  finishCheckIn(id: string, status: "done" | "failed", message: string | null) {
    this.db.prepare("UPDATE checkins SET status=?, message=? WHERE id=?").run(status, message, id);
  }

  /** The reason product advice is paused, taken from the newest usable signal. */
  referral(userId: string): string | null {
    for (const c of this.checkIns(userId)) {
      if (c.assessment?.needsProfessional) return c.assessment.professionalReason;
      const w = this.worrying(userId, c);
      if (w.length) return `Reported: ${w.join(", ").replaceAll("_", " ")}`;
      if (c.assessment?.photoUsable) return null;
    }
    return null;
  }

  // Products
  eligible(user: User): Product[] {
    const avoid = user.sensitivities.map((s) => s.trim().toLowerCase()).filter(Boolean);
    return CATALOG.filter((p) =>
      p.countries.includes(user.country) &&
      !avoid.some((s) => [...p.allergens, ...p.ingredients].some((i) => i.includes(s) || s.includes(i))));
  }
  private requireEligible(user: User, sku: string): Product {
    const p = this.eligible(user).find((x) => x.sku === sku);
    if (!p) throw new RuleError(`${sku} is not available for this person (country, sensitivity or unknown SKU).`);
    return p;
  }
  private requireNoReferral(userId: string) {
    const r = this.referral(userId);
    if (r) throw new RuleError(`Product advice is paused until a professional has looked at this: ${r}`);
  }

  // Routine
  setRoutine(user: User, items: RoutineItem[]) {
    this.requireNoReferral(user.id);
    const have = this.owned(user.id);
    const coming = new Set(this.shipments(user.id).filter((s) => OPEN.includes(s.status)).flatMap((s) => s.items.map((i) => i.sku)));
    const weekly = new Map<string, number>();
    const seen = new Set<string>();
    for (const it of items) {
      const p = this.requireEligible(user, it.sku);
      if (!p.slots.includes(it.slot)) throw new RuleError(`${p.name} can only be used in: ${p.slots.join(", ")}.`);
      if (!have.has(it.sku) && !coming.has(it.sku)) throw new RuleError(`${p.name} is not owned or in an open shipment. Propose a shipment first.`);
      const days = new Set(it.weekdays);
      if (!days.size) throw new RuleError(`${p.name} needs at least one weekday.`);
      const key = `${it.sku}:${it.slot}`;
      if (seen.has(key)) throw new RuleError(`${p.name} is listed twice for ${it.slot}.`);
      seen.add(key);
      weekly.set(it.sku, (weekly.get(it.sku) ?? 0) + days.size);
      if (weekly.get(it.sku)! > p.maxPerWeek) throw new RuleError(`${p.name} is limited to ${p.maxPerWeek} uses per week.`);
      const clash = items.find((o) => p.notSameDayAs.includes(o.sku) && o.weekdays.some((d) => days.has(d)));
      if (clash) throw new RuleError(`${p.name} and ${bySku.get(clash.sku)!.name} must be on different days.`);
    }
    const clean = items.map((i) => ({ ...i, weekdays: [...new Set(i.weekdays)].sort() }));
    this.db.prepare("INSERT INTO routines VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET items=excluded.items, updated_at=excluded.updated_at")
      .run(user.id, JSON.stringify(clean), now());
  }
  routine(userId: string): (RoutineItem & { state: "ready" | "arriving" })[] {
    const r = this.db.prepare("SELECT items FROM routines WHERE user_id=?").get(userId) as Row | undefined;
    if (!r) return [];
    const have = this.owned(userId);
    const coming = new Set(this.shipments(userId).filter((s) => OPEN.includes(s.status)).flatMap((s) => s.items.map((i) => i.sku)));
    return (JSON.parse(r.items) as RoutineItem[])
      .filter((i) => have.has(i.sku) || coming.has(i.sku))
      .map((i) => ({ ...i, state: have.has(i.sku) ? "ready" as const : "arriving" as const }));
  }
  setUse(userId: string, u: { sku: string; day: string; slot: Slot; done: boolean }) {
    if (!this.routine(userId).some((i) => i.sku === u.sku && i.slot === u.slot && i.state === "ready")) throw new RuleError("That step is not in your routine.");
    if (u.done) this.db.prepare("INSERT OR IGNORE INTO uses VALUES (?,?,?,?)").run(userId, u.sku, u.day, u.slot);
    else this.db.prepare("DELETE FROM uses WHERE user_id=? AND sku=? AND day=? AND slot=?").run(userId, u.sku, u.day, u.slot);
  }
  usesOn(userId: string, day: string): { sku: string; slot: Slot }[] {
    return this.db.prepare("SELECT sku, slot FROM uses WHERE user_id=? AND day=?").all(userId, day) as any;
  }
  useCounts(userId: string): Record<string, number> {
    const rows = this.db.prepare("SELECT sku, count(*) n FROM uses WHERE user_id=? GROUP BY sku").all(userId) as Row[];
    return Object.fromEntries(rows.map((r) => [r.sku, r.n]));
  }

  // Shipments
  shipments(userId: string): Shipment[] {
    return (this.db.prepare("SELECT * FROM shipments WHERE user_id=? ORDER BY created_at DESC, rowid DESC").all(userId) as Row[]).map(toShipment);
  }
  /** Units received so far, by SKU. */
  owned(userId: string): Map<string, number> {
    const m = new Map<string, number>();
    for (const s of this.shipments(userId)) if (s.status === "delivered")
      for (const i of s.items) m.set(i.sku, (m.get(i.sku) ?? 0) + i.quantity);
    return m;
  }
  /** Creates a suggestion only. Nothing is bought until the person approves and pays. */
  proposeShipment(user: User, items: Line[], reason: string): Shipment {
    this.requireNoReferral(user.id);
    if (this.shipments(user.id).some((s) => OPEN.includes(s.status))) throw new RuleError("There is already an open shipment. Wait until it is delivered or declined.");
    if (!items.length || items.length > 3) throw new RuleError("A shipment has 1 to 3 products.");
    if (new Set(items.map((i) => i.sku)).size !== items.length) throw new RuleError("Each product can appear once.");
    let total = 0;
    for (const i of items) {
      if (!Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 2) throw new RuleError("Quantity must be 1 or 2.");
      total += priceFor(this.requireEligible(user, i.sku), user.country) * i.quantity;
    }
    if (total > MAX_SHIPMENT_CENTS) throw new RuleError(`A shipment is limited to ${MAX_SHIPMENT_CENTS / 100} ${currencyOf(user.country)}.`);
    const id = randomUUID();
    this.db.prepare("INSERT INTO shipments (id, user_id, status, items, reason, total_cents, currency, created_at) VALUES (?,?,'proposed',?,?,?,?,?)")
      .run(id, user.id, JSON.stringify(items), reason, total, currencyOf(user.country), now());
    return this.shipments(user.id).find((s) => s.id === id)!;
  }
  /** Atomic status change; false when the shipment was not in `from`. */
  move(userId: string, id: string, from: ShipmentStatus, to: ShipmentStatus, checkout: { url: string; id?: string } | null = null): boolean {
    return this.db.prepare("UPDATE shipments SET status=?, moved_on=?, checkout_url=coalesce(?,checkout_url), checkout_id=coalesce(?,checkout_id) WHERE id=? AND user_id=? AND status=?")
      .run(to, now().slice(0, 10), checkout?.url ?? null, checkout?.id ?? null, id, userId, from).changes === 1;
  }
  /** Store webhooks can repeat or arrive out of order, so status only moves forward. */
  advance(key: { id?: string; externalOrderId?: string }, to: ShipmentStatus, extra: { externalOrderId?: string; trackingUrl?: string } = {}): boolean {
    const r = (key.id
      ? this.db.prepare("SELECT * FROM shipments WHERE id=?").get(key.id)
      : this.db.prepare("SELECT * FROM shipments WHERE external_order_id=?").get(key.externalOrderId ?? "")) as Row | undefined;
    if (!r) return false;
    // Someone can still pay on a checkout page they left open after dismissing the box.
    const at = r.status === "declined" && to === "paid" ? 0 : PROGRESS.indexOf(r.status);
    if (at < 0) return false;
    const next = to === "cancelled" ? (r.status === "delivered" ? r.status : to) : PROGRESS[Math.max(at, PROGRESS.indexOf(to))]!;
    this.db.prepare("UPDATE shipments SET status=?, moved_on=CASE WHEN status=? THEN moved_on ELSE ? END, external_order_id=coalesce(?,external_order_id), tracking_url=coalesce(?,tracking_url), delivered_on=coalesce(delivered_on,?) WHERE id=?")
      .run(next, next, now().slice(0, 10), extra.externalOrderId ?? null, extra.trackingUrl ?? null, next === "delivered" ? now().slice(0, 10) : null, r.id);
    return true;
  }

  /** Suggests refills for routine products with a week or less left. */
  proposeRefill(user: User): Shipment | null {
    if (this.referral(user.id) || this.shipments(user.id).some((s) => OPEN.includes(s.status))) return null;
    const used = this.useCounts(user.id);
    const perWeek = new Map<string, number>();
    for (const i of this.routine(user.id)) perWeek.set(i.sku, (perWeek.get(i.sku) ?? 0) + i.weekdays.length);
    const allowed = new Set(this.eligible(user).map((p) => p.sku));
    const low = [...perWeek].filter(([sku, n]) =>
      allowed.has(sku) && (this.owned(user.id).get(sku) ?? 0) * bySku.get(sku)!.usesPerUnit - (used[sku] ?? 0) <= n).slice(0, 3);
    return low.length
      ? this.proposeShipment(user, low.map(([sku]) => ({ sku, quantity: 1 })), "You have about a week left at your current routine.")
      : null;
  }

  /** Counts something for today, across everyone. Kept apart from accounts, so deleting one frees no allowance. */
  count(what: "ai" | "wrong_invite"): void {
    this.db.prepare("INSERT INTO tally VALUES (?,?,1) ON CONFLICT(day, what) DO UPDATE SET n=n+1").run(now().slice(0, 10), what);
  }
  counted(what: "ai" | "wrong_invite"): number {
    return (this.db.prepare("SELECT n FROM tally WHERE day=? AND what=?").get(now().slice(0, 10), what) as Row | undefined)?.n ?? 0;
  }

  // Chat
  addMessage(userId: string, role: "user" | "assistant", text: string, surface: unknown = null) {
    this.db.prepare("INSERT INTO messages (user_id, role, text, surface, created_at) VALUES (?,?,?,?,?)")
      .run(userId, role, text, surface ? JSON.stringify(surface) : null, now());
  }
  messages(userId: string, limit = 40): { role: "user" | "assistant"; text: string; surface: unknown }[] {
    return (this.db.prepare("SELECT role, text, surface FROM messages WHERE user_id=? ORDER BY seq DESC LIMIT ?").all(userId, limit) as Row[])
      .reverse().map((r) => ({ role: r.role, text: r.text, surface: r.surface ? JSON.parse(r.surface) : null }));
  }
  messagesToday(userId: string): number {
    return (this.db.prepare("SELECT count(*) n FROM messages WHERE user_id=? AND role='user' AND created_at>=?")
      .get(userId, now().slice(0, 10)) as Row).n;
  }
}

function toShipment(r: Row): Shipment {
  return {
    id: r.id, userId: r.user_id, status: r.status, items: JSON.parse(r.items), reason: r.reason,
    totalCents: r.total_cents, currency: r.currency, checkoutUrl: r.checkout_url, trackingUrl: r.tracking_url,
    checkoutId: r.checkout_id, createdOn: r.created_at.slice(0, 10), deliveredOn: r.delivered_on, movedOn: r.moved_on ?? r.created_at.slice(0, 10),
  };
}
