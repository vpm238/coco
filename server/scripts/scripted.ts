// Scripted replies in the shape of the Claude API. Photos are never looked at.

export type Turn = { text: string } | { tools: { name: string; input: unknown }[] } | { stop: string };
export type Script = (turn: number, body: any) => Turn;

let n = 0;
export function reply(script: Script, body: any) {
  const turn = body.messages.filter((m: any) => Array.isArray(m.content) && m.content.some((b: any) => b.type === "tool_result")).length;
  const t = script(turn, body);
  const content = "text" in t ? [{ type: "text", text: t.text, citations: null }]
    : "tools" in t ? t.tools.map((x) => ({ type: "tool_use", id: `toolu_${++n}`, ...x })) : [];
  return {
    id: `msg_${++n}`, type: "message", role: "assistant", model: body.model, content,
    stop_reason: "text" in t ? "end_turn" : "tools" in t ? "tool_use" : t.stop, stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

export const assessment = (over: object = {}) => ({
  name: "save_assessment",
  input: {
    photo_usable: true, observations: ["Slight dryness along the parting", "Some flyaway breakage"],
    comparison: "first_photo", needs_professional: false, professional_reason: "", ...over,
  },
});
export const box = { name: "propose_shipment", input: {
  items: [{ sku: "SHAMPOO-GENTLE-250", quantity: 1 }, { sku: "SERUM-PEPTIDE-50", quantity: 1 }, { sku: "TOOL-MASSAGER", quantity: 1 }],
  reason: "A gentle starter set for a dry scalp and fragile lengths.", person_asked: false,
} };
export const plan = { name: "set_routine", input: { items: [
  { sku: "SERUM-PEPTIDE-50", slot: "evening", weekdays: [0, 1, 2, 3, 4, 5, 6], why: "Conditions a dry scalp" },
  { sku: "SHAMPOO-GENTLE-250", slot: "wash", weekdays: [0, 2, 4], why: "Gentle on fragile hair" },
  { sku: "TOOL-MASSAGER", slot: "wash", weekdays: [0, 2, 4], why: "Lifts buildup while you lather" },
] } };

export const look = { name: "show", input: { components: [
  { id: "root", component: "Column", children: ["look", "card", "next"] },
  { id: "look", component: "Look", title: "Soft textured crop", why: "Short sides make the top look denser, and texture hides the parting.", minutes: 4,
    steps: ["Towel dry until just damp", "Push everything forward with your fingers while you dry it", "Warm a pea of matte paste and pinch the ends"] },
  { id: "card", component: "BarberCard", ask: ["Low taper on the sides, no hard line", "Leave 3 to 4 cm on top, point cut for texture"], avoid: ["Shine products", "A deep side parting"] },
  { id: "next", component: "Choices", options: ["Show me something longer", "What if I shaved it?"] },
] } };

export const demo: Script = (turn, body) => {
  const all = JSON.stringify(body.messages);
  if (!body.tools.some((t: any) => t.name === "save_assessment")) {
    const said = String(body.messages.findLast((m: any) => typeof m.content === "string")?.content ?? "");
    if (/wedding|look|style|barber/i.test(said)) return turn === 0
      ? { tools: [look, { name: "remember", input: { text: "Brother's wedding, wants to feel at ease in the photos", date: null } }] }
      : { text: "[Demo] A wedding means a lot of cameras, so it makes sense that it's on your mind. Here is something that works with the hair you have now. Try it once this week, so the day itself feels familiar." };
    const med = /minoxidil|finasteride/i.exec(said)?.[0]?.toLowerCase();
    if (med) return turn === 0
      ? { tools: [{ name: "save_medication", input: { name: med.charAt(0).toUpperCase() + med.slice(1), kind: med, slots: [/morning/i.test(said) ? "morning" : "evening"], started_on: null, doses_left: null } }] }
      : { text: "[Demo] I've added that to your day, so you don't have to hold it in your head. Anything about how much or how often is one for your pharmacist or doctor. How has it been going so far?" };
    if (/regrow|buy|product|shampoo/i.test(said)) return { text: "[Demo] Nothing we sell regrows hair or stops it falling, so please don't buy it for that. What were you hoping would change?" };
    if (/shav/i.test(said)) return { text: "[Demo] Shaving is a completely good path, and so is taking your time with it. A short buzz with a guard is a gentle first step. How does the idea sit with you today?" };
    if (/rough|tough|sad|hate|worr/i.test(said)) return { text: "[Demo] That sounds heavy, and I'm glad you said it. We don't have to fix anything tonight. What was the hardest moment today?" };
    return { text: "[Demo] I'm here. Tell me a little more about what's on your mind." };
  }
  const blocked = all.includes('\\"offeringProductsUnaskedIsBlockedBecause\\":\\"');
  const offer = !blocked && all.includes('\\"shipments\\":[]');
  if (turn === 0) return { tools: [assessment({ observations: ["[Demo] An example note. Nobody looked at this photo."], ...(offer ? {} : { comparison: "too_early" }) }), { name: "search_catalog", input: {} }] };
  if (turn === 1 && offer) return { tools: [box] };
  if (turn === 2 && offer) return { tools: [plan] };
  return { text: "[Demo] Thanks for showing up today. I haven't looked at your photo, because these replies are scripted. The real Coco would tell you one thing it sees, kindly, and never a score." };
};
