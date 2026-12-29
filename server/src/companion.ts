import { randomUUID } from "node:crypto";
import { bySku } from "./catalog.ts";
import { addDays, RuleError, type Shipment, type Store, type User } from "./domain.ts";

export const MOODS = ["good", "okay", "tender", "rough"] as const;
export type Mood = (typeof MOODS)[number];
export type MedSlot = "morning" | "evening";
export interface Med {
  id: string; name: string; kind: "minoxidil" | "finasteride" | "other"; slots: MedSlot[];
  startedOn: string | null; dosesLeft: number | null;
}
export interface Fact { id: string; text: string; day: string | null }
export interface Moment {
  id: string;
  kind: "support" | "arrival" | "reaction" | "shedding" | "valley" | "med_refill" | "event" | "chapter" | "box" | "late";
  title: string; body: string;
  action: { label: string; open: "talk" | "story" | "shelf"; say?: string } | null;
}

/** The first week is for listening. Nothing is offered unless the person asks. */
const LISTENING_DAYS = 7;
const DAYS_BETWEEN_OFFERS = 14;
const QUIET_AFTER_ROUGH_DAY = 3;
/** Days a parcel may sit in one state before we speak up first. Suppliers quote 2 to 5 business days. */
const LATE_AFTER: Partial<Record<Shipment["status"], number>> = { paid: 7, shipped: 14 };

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
type Row = Record<string, any>;
export const isLate = (s: Shipment, today: string) => daysBetween(s.movedOn, today) > (LATE_AFTER[s.status] ?? Infinity);

/** What the app remembers about a person, and when it is worth speaking up. */
export class Companion {
  constructor(private store: Store) {}
  private get db() { return this.store.db; }

  setMood(userId: string, day: string, mood: Mood) {
    this.db.prepare("INSERT INTO moods VALUES (?,?,?) ON CONFLICT(user_id, day) DO UPDATE SET mood=excluded.mood").run(userId, day, mood);
  }
  moods(userId: string): { day: string; mood: Mood }[] {
    return this.db.prepare("SELECT day, mood FROM moods WHERE user_id=? ORDER BY day").all(userId) as any;
  }
  private roughSince(userId: string, day: string) {
    return this.moods(userId).some((m) => m.mood === "rough" && m.day >= day);
  }

  // Medication. We record what people tell us and never advise on it.
  saveMed(userId: string, m: Omit<Med, "id"> & { id?: string }): Med {
    const id = m.id ?? this.meds(userId).find((x) => x.name.toLowerCase() === m.name.toLowerCase())?.id ?? randomUUID();
    if (m.id && !this.meds(userId).some((x) => x.id === m.id)) throw new RuleError("Unknown medication.");
    this.db.prepare(`INSERT INTO meds VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      name=excluded.name, kind=excluded.kind, slots=excluded.slots, started_on=excluded.started_on, doses_left=excluded.doses_left`)
      .run(id, userId, m.name, m.kind, JSON.stringify([...new Set(m.slots)]), m.startedOn, m.dosesLeft);
    return this.meds(userId).find((x) => x.id === id)!;
  }
  meds(userId: string): Med[] {
    return (this.db.prepare("SELECT * FROM meds WHERE user_id=? ORDER BY rowid").all(userId) as Row[])
      .map((r) => ({ id: r.id, name: r.name, kind: r.kind, slots: JSON.parse(r.slots), startedOn: r.started_on, dosesLeft: r.doses_left }));
  }
  removeMed(userId: string, id: string) { this.db.prepare("DELETE FROM meds WHERE id=? AND user_id=?").run(id, userId); }
  setDose(userId: string, d: { medId: string; day: string; slot: MedSlot; taken: boolean }) {
    const med = this.meds(userId).find((m) => m.id === d.medId);
    if (!med?.slots.includes(d.slot)) throw new RuleError("That is not in your medication list.");
    const changed = d.taken
      ? this.db.prepare("INSERT OR IGNORE INTO doses VALUES (?,?,?)").run(d.medId, d.day, d.slot).changes
      : this.db.prepare("DELETE FROM doses WHERE med_id=? AND day=? AND slot=?").run(d.medId, d.day, d.slot).changes;
    if (changed) this.db.prepare("UPDATE meds SET doses_left=max(0, doses_left+?) WHERE id=? AND doses_left IS NOT NULL").run(d.taken ? -1 : 1, d.medId);
  }
  dosesOn(userId: string, day: string): { medId: string; slot: MedSlot }[] {
    return this.db.prepare("SELECT med_id medId, slot FROM doses JOIN meds ON meds.id=med_id WHERE user_id=? AND day=?").all(userId, day) as any;
  }

  // Memory the person can see and erase.
  remember(userId: string, text: string, day: string | null): Fact {
    if (this.facts(userId).length >= 60) throw new RuleError("Memory is full.");
    const f = { id: randomUUID(), text: text.slice(0, 200), day };
    this.db.prepare("INSERT INTO facts VALUES (?,?,?,?)").run(f.id, userId, f.text, day);
    return f;
  }
  facts(userId: string): Fact[] { return this.db.prepare("SELECT id, text, day FROM facts WHERE user_id=? ORDER BY rowid DESC").all(userId) as any; }
  forget(userId: string, id: string) { this.db.prepare("DELETE FROM facts WHERE id=? AND user_id=?").run(id, userId); }

  /** Every day a person did anything counts once. Missed days are never shown. */
  strands(userId: string): { day: string; mood: Mood | null }[] {
    const mood = new Map(this.moods(userId).map((m) => [m.day, m.mood]));
    const days = this.db.prepare(`SELECT day FROM moods WHERE user_id=?1 UNION SELECT day FROM checkins WHERE user_id=?1
      UNION SELECT day FROM uses WHERE user_id=?1 UNION SELECT day FROM doses JOIN meds ON meds.id=med_id WHERE user_id=?1 ORDER BY day`)
      .all(userId) as { day: string }[];
    return days.map(({ day }) => ({ day, mood: mood.get(day) ?? null }));
  }

  /** Why nothing may be sold right now, or null. Asking for a product lifts the timing limits. */
  offerBlock(user: User, today: string, asked: boolean): string | null {
    const paused = this.store.referral(user.id);
    if (paused) return `Product advice is paused: ${paused}`;
    if (asked) return null;
    if (this.roughSince(user.id, addDays(today, -QUIET_AFTER_ROUGH_DAY))) return "They had a rough day recently. Do not offer products now.";
    if (daysBetween(this.store.joinedOn(user.id), today) < LISTENING_DAYS) return "They joined less than a week ago. Listen and learn first.";
    const last = this.store.shipments(user.id)[0];
    if (last && daysBetween(last.createdOn, today) < DAYS_BETWEEN_OFFERS) return "Something was offered in the last two weeks.";
    return null;
  }

  /** An offer made before a rough day waits until the quiet days are over. */
  hides(s: Shipment, today: string): boolean {
    return s.status === "proposed" && this.moods(s.userId).some((m) => m.mood === "rough" && m.day > s.createdOn && m.day >= addDays(today, -QUIET_AFTER_ROUGH_DAY));
  }
  /** Refills are offers too, so a rough day postpones them. */
  mayOfferRefill(user: User, today: string): boolean { return !this.roughSince(user.id, addDays(today, -QUIET_AFTER_ROUGH_DAY)); }

  dismiss(userId: string, moment: string, day: string) {
    this.db.prepare("INSERT OR IGNORE INTO seen VALUES (?,?,?)").run(userId, moment, day);
  }

  /**
   * At most one thing a day, most human first and commerce last. The wording is fixed
   * and reviewed: these are the sentences people read when they are worried.
   */
  moment(user: User, today: string): Moment | null {
    const seen = this.db.prepare("SELECT moment, day FROM seen WHERE user_id=?").all(user.id) as { moment: string; day: string }[];
    const next = this.candidates(user, today).find((m) => !seen.some((s) => s.moment === m.id)) ?? null;
    // Comfort is the one thing allowed to speak twice in a day.
    return next?.kind !== "support" && seen.some((s) => s.day === today) ? null : next;
  }

  private candidates(user: User, today: string): Moment[] {
    const out: Moment[] = [];
    const roughToday = this.roughSince(user.id, today);
    if (roughToday) return [{
      id: `support:${today}`, kind: "support", title: "Today can be small",
      body: "Hair can carry a lot of feeling. Nothing here needs doing. If you'd like company, I'm around.",
      action: { label: "Talk for a bit", open: "talk", say: "Today is a rough one." },
    }];

    const delivered = this.store.shipments(user.id).filter((s) => s.status === "delivered" && s.deliveredOn);
    for (const s of delivered) {
      const age = daysBetween(s.deliveredOn!, today);
      const names = s.items.map((i) => bySku.get(i.sku)?.name ?? i.sku).join(" and ");
      if (age >= 0 && age <= 2) out.push({
        id: `arrival:${s.id}`, kind: "arrival", title: "Your box is here",
        body: `Before the first full use, try a little ${names.includes(" and ") ? "of each" : names} behind your ear and wait a day. Want me to walk you through it?`,
        action: { label: "Show me how", open: "talk", say: `My box arrived with ${names}. How do I start?` },
      });
      if (age >= 3 && age <= 7) out.push({
        id: `reaction:${s.id}`, kind: "reaction", title: "How is your scalp taking it?",
        body: "A few days in is when irritation tends to show. Any itching, redness or flaking since you started?",
        action: { label: "Tell you how it's going", open: "talk", say: "I want to tell you how the new products feel." },
      });
    }

    for (const s of this.store.shipments(user.id)) if (isLate(s, today)) out.push({
      id: `late:${s.id}:${s.status}`, kind: "late", title: "Your box is slower than it should be",
      body: `${s.status === "paid" ? "It hasn't left the warehouse yet" : "It's still travelling"}, and I'd rather tell you before you have to wonder. We've been alerted and are looking into it.`,
      action: { label: "See where it is", open: "shelf" },
    });

    for (const m of this.meds(user.id)) {
      const age = m.startedOn ? daysBetween(m.startedOn, today) : -1;
      if (m.dosesLeft !== null && m.dosesLeft <= m.slots.length * 7) out.push({
        id: `refill:${m.id}:${m.startedOn}:${today.slice(0, 7)}`, kind: "med_refill", title: `${m.name} is running low`,
        body: `About ${Math.max(0, Math.floor(m.dosesLeft / Math.max(1, m.slots.length)))} days left by my count. Worth calling your pharmacy before the gap.`,
        action: { label: "Update what's left", open: "shelf" },
      });
      if (m.kind === "minoxidil" && age >= 10 && age <= 45) out.push({
        id: `shedding:${m.id}`, kind: "shedding", title: "If you see more hair in the shower",
        body: "Extra shedding is commonly reported in the first weeks of minoxidil, and usually settles by about week six. If it is heavy, patchy or worries you, your pharmacist or doctor can check.",
        action: { label: "Talk it through", open: "talk", say: "I'm noticing more shedding since I started minoxidil." },
      });
      if (m.kind === "minoxidil" && age >= 85 && age <= 125) out.push({
        id: `valley:${m.id}`, kind: "valley", title: "The quiet stretch",
        body: "Around now many people stop, because nothing seems to be happening. Doctors usually judge minoxidil at about twelve months. Whatever you decide, decide it with someone who knows your history.",
        action: { label: "How am I doing?", open: "talk", say: "I'm a few months into minoxidil and not sure it's working." },
      });
    }

    for (const f of this.facts(user.id)) {
      const until = f.day ? daysBetween(today, f.day) : -1;
      if (until >= 0 && until <= 14) out.push({
        id: `event:${f.id}`, kind: "event", title: until === 0 ? "It's today" : `${until} day${until === 1 ? "" : "s"} to go`,
        body: `You mentioned: ${f.text}. Want to plan your hair for it?`,
        action: { label: "Plan a look", open: "talk", say: `Help me plan my hair for this: ${f.text}` },
      });
    }

    const photos = this.store.checkIns(user.id).filter((c) => c.assessment?.photoUsable);
    const first = photos.at(-1);
    const month = first ? Math.floor(daysBetween(first.day, today) / 28) : 0;
    if (month >= 1 && photos[0]!.day >= addDays(first!.day, month * 28)) out.push({
      id: `chapter:${month}`, kind: "chapter", title: month === 1 ? "One month of showing up" : `${month} months of showing up`,
      body: "Your photos are far enough apart to compare fairly. Look when you feel like it, or not at all.",
      action: { label: "Open this chapter", open: "story" },
    });

    const box = this.store.shipments(user.id).find((s) => s.status === "proposed");
    if (box && !this.store.referral(user.id) && !this.roughSince(user.id, addDays(today, -QUIET_AFTER_ROUGH_DAY))) out.push({
      id: `box:${box.id}`, kind: "box", title: "Something that might help", body: box.reason,
      action: { label: "Take a look", open: "shelf" },
    });
    return out;
  }
}

/**
 * Words that may mean someone is in danger. This runs before any model, so help
 * never depends on one. It is deliberately broad: a false alarm costs a sentence.
 */
const DANGER = /\b(kill(ing)? (myself|me)|suicid\w*|end (it all|my life)|(want|wish|ready) to die|wish i (was|were) dead|don'?t want to (live|be alive|be here)|better off (dead|without me)|(hurt|harm|cut|cutting)(ing)? myself|self[- ]?harm|no reason to live|can'?t go on)\b/i;
export const soundsInDanger = (text: string) => DANGER.test(text.replaceAll("’", "'"));

const LINES: Record<string, string> = {
  US: "Call or text 988, any time.", CA: "Call or text 988, any time.",
  GB: "Call Samaritans on 116 123, any time.", IE: "Call Samaritans on 116 123, any time.",
  AU: "Call Lifeline on 13 11 14, any time.", FR: "Call 3114, any time.", ES: "Call 024, any time.",
  DE: "Call TelefonSeelsorge on 0800 111 0 111, any time.", NL: "Call 113, any time.",
};
export const crisisReply = (country: string) =>
  `I'm really glad you told me. I'm an AI, and you deserve a person right now. ${LINES[country] ?? "Find a free line in your country at findahelpline.com."} If you're in immediate danger, call ${["US", "CA"].includes(country) ? "911" : country === "AU" ? "000" : country === "GB" ? "999" : "112"}. If there's someone nearby you trust, could you let them know how you're feeling?`;
