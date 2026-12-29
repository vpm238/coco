export type Slot = "morning" | "evening" | "wash";

export interface Product {
  sku: string;
  name: string;
  summary: string;
  howToUse: string;
  ingredients: string[];
  /** Tags matched against the sensitivities a user declares. */
  allergens: string[];
  slots: Slot[];
  maxPerWeek: number;
  usesPerUnit: number;
  /** US price before tax. */
  priceCents: number;
  /** EU price including VAT, because EU shoppers must be shown the full price. */
  priceEurCents: number;
  /** SKUs that must not be used on the same day. */
  notSameDayAs: string[];
  /** ISO country codes where we have cleared this product for sale. */
  countries: string[];
}

/**
 * PLACEHOLDER CATALOG. These products, prices and country lists are examples.
 * Replace them with real supplier products. A country belongs in `countries`
 * only once that market's requirements are met (for the EU: a responsible
 * person, a safety assessment and product notification).
 */
const LAUNCH = ["US", "IE", "DE", "FR", "ES", "IT", "NL"];

export type Currency = "USD" | "EUR";
export const currencyOf = (country: string): Currency => (country === "US" ? "USD" : "EUR");
export const priceFor = (p: Product, country: string) => (currencyOf(country) === "USD" ? p.priceCents : p.priceEurCents);

export const CATALOG: Product[] = [
  {
    sku: "SERUM-PEPTIDE-50", name: "Peptide Scalp Serum",
    summary: "Lightweight leave-in serum that conditions the scalp for fuller-looking hair.",
    howToUse: "Apply 6 drops to a dry scalp and massage in. Do not rinse.",
    ingredients: ["water", "glycerin", "copper tripeptide-1", "panthenol"], allergens: [],
    slots: ["morning", "evening"], maxPerWeek: 7, usesPerUnit: 60, priceCents: 2900, priceEurCents: 2900,
    notSameDayAs: ["SCRUB-SALICYLIC-100"], countries: LAUNCH,
  },
  {
    sku: "OIL-ROSEMARY-60", name: "Rosemary Scalp Oil",
    summary: "Pre-wash oil that softens dry scalp and adds shine.",
    howToUse: "Massage a teaspoon into the scalp 30 minutes before washing.",
    ingredients: ["jojoba oil", "rosemary leaf oil", "peppermint oil"],
    allergens: ["essential oils", "fragrance"],
    slots: ["wash"], maxPerWeek: 2, usesPerUnit: 16, priceCents: 1900, priceEurCents: 1900,
    notSameDayAs: ["SCRUB-SALICYLIC-100"], countries: LAUNCH,
  },
  {
    sku: "SHAMPOO-GENTLE-250", name: "Gentle Volume Shampoo",
    summary: "Sulfate-free, fragrance-free cleanser for fine or fragile hair.",
    howToUse: "Lather into the scalp for one minute, then rinse.",
    ingredients: ["water", "coco-glucoside", "hydrolyzed rice protein"], allergens: [],
    slots: ["wash"], maxPerWeek: 5, usesPerUnit: 30, priceCents: 1800, priceEurCents: 1800,
    notSameDayAs: [], countries: LAUNCH,
  },
  {
    sku: "SCRUB-SALICYLIC-100", name: "Clarifying Scalp Exfoliant",
    summary: "Weekly exfoliant that lifts oil and product buildup.",
    howToUse: "Work into a wet scalp for two minutes, then shampoo.",
    ingredients: ["water", "salicylic acid", "aloe"], allergens: ["salicylates"],
    slots: ["wash"], maxPerWeek: 1, usesPerUnit: 12, priceCents: 2200, priceEurCents: 2200,
    notSameDayAs: ["SERUM-PEPTIDE-50", "OIL-ROSEMARY-60"], countries: LAUNCH,
  },
  {
    sku: "TOOL-MASSAGER", name: "Silicone Scalp Massager",
    summary: "Soft-tipped brush for an even lather and a relaxing massage.",
    howToUse: "Use light circular strokes for two minutes while shampooing.",
    ingredients: ["silicone"], allergens: [],
    slots: ["wash", "evening"], maxPerWeek: 5, usesPerUnit: 500, priceCents: 1200, priceEurCents: 1200,
    notSameDayAs: [], countries: LAUNCH,
  },
  {
    sku: "TOOL-SATIN-CASE", name: "Satin Pillowcase",
    summary: "Smooth surface that reduces overnight friction and breakage.",
    howToUse: "Sleep on it. Wash weekly on a cool cycle.",
    ingredients: ["polyester satin"], allergens: [],
    slots: ["evening"], maxPerWeek: 7, usesPerUnit: 1000, priceCents: 1600, priceEurCents: 1600,
    notSameDayAs: [], countries: LAUNCH,
  },
];

export const bySku = new Map(CATALOG.map((p) => [p.sku, p]));

/** Wording that would turn a cosmetic into a drug claim in most markets. */
const DRUG_CLAIM =
  /\b(re-?grow\w*|(stops?|prevents?|reverses?|treats?|cures?)\s+(\w+\s+){0,3}(loss|balding|baldness|alopecia|thinning)|hair growth|dht|minoxidil|finasteride|clinically proven)\b/i;

export function findDrugClaim(copy: string): string | null {
  return copy.match(DRUG_CLAIM)?.[0] ?? null;
}
