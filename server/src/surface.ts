import { randomUUID } from "node:crypto";
import { z } from "zod";

/**
 * The parts the companion can lay out, as an A2UI v1.0 catalog. The agent chooses and
 * arranges them; the app owns how each one looks. Selling is not in this catalog on
 * purpose: products only appear on the Shelf, through a proposal the server has checked.
 */
export const CATALOG_ID = "coco.app:companion/1";
const id = z.string().regex(/^[\w-]{1,40}$/);
const short = z.string().min(1).max(120);
const line = z.string().min(1).max(240);

export const Component = z.discriminatedUnion("component", [
  z.object({ id, component: z.literal("Column"), children: z.array(id).min(1).max(8) }),
  z.object({ id, component: z.literal("Text"), text: line, variant: z.enum(["title", "body", "quiet"]) }),
  z.object({ id, component: z.literal("Look"), title: short, why: line, steps: z.array(line).min(1).max(5), minutes: z.number().int().min(1).max(90) }),
  z.object({ id, component: z.literal("BarberCard"), ask: z.array(line).min(1).max(5), avoid: z.array(line).max(3) }),
  z.object({ id, component: z.literal("Steps"), title: short, steps: z.array(line).min(1).max(6) }),
  z.object({ id, component: z.literal("Choices"), options: z.array(short).min(2).max(4) }),
]);
export type Component = z.infer<typeof Component>;

/** Checks the tree and wraps it as an A2UI createSurface message. */
export function toSurface(components: Component[]) {
  const byId = new Map(components.map((c) => [c.id, c]));
  if (byId.size !== components.length) throw new Error("Component ids must be unique.");
  if (!byId.has("root")) throw new Error('One component must have the id "root".');
  const used = new Set<string>();
  const walk = (key: string) => {
    if (used.has(key)) throw new Error(`"${key}" is used more than once.`);
    used.add(key);
    const c = byId.get(key);
    if (!c) throw new Error(`Unknown child "${key}".`);
    if (c.component === "Column") c.children.forEach(walk);
  };
  walk("root");
  if (used.size !== components.length) throw new Error("Every component must be reachable from root.");
  return {
    version: "1.0" as const,
    createSurface: {
      surfaceId: randomUUID(), catalogId: CATALOG_ID,
      components: components.map((c) => c.component === "Choices"
        ? { id: c.id, component: c.component, options: c.options.map((label) => ({ label, action: { event: { name: "say", userMessage: label, context: {} } } })) }
        : c),
    },
  };
}
export type Surface = ReturnType<typeof toSurface>;
