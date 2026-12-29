/** Creates a DRAFT Shopify product for every catalog item that is not in the store yet. */
import { CATALOG, findDrugClaim } from "../src/catalog.ts";
import { shopifyFromEnv } from "../src/shopify-env.ts";

for (const p of CATALOG) {
  const claim = findDrugClaim(`${p.name} ${p.summary} ${p.howToUse}`);
  if (claim) throw new Error(`${p.sku}: remove the medical claim "${claim}"`);
}
const shop = shopifyFromEnv();
const existing = await shop.variants(CATALOG.map((p) => p.sku));
for (const p of CATALOG) {
  if (existing.has(p.sku)) { console.log("exists ", p.sku); continue; }
  const { productSet: r } = await shop.graphql<{ productSet: { product: { id: string } | null; userErrors: { message: string }[] } }>(
    `mutation($input: ProductSetInput!) {
      productSet(input: $input, synchronous: true) { product { id } userErrors { field message } }
    }`,
    { input: {
      title: p.name, status: "DRAFT",
      descriptionHtml: `<p>${p.summary}</p><p><strong>How to use:</strong> ${p.howToUse}</p><p><strong>Ingredients:</strong> ${p.ingredients.join(", ")}</p>`,
      productOptions: [{ name: "Title", values: [{ name: "Default Title" }] }],
      variants: [{
        optionValues: [{ optionName: "Title", name: "Default Title" }],
        price: (p.priceCents / 100).toFixed(2), sku: p.sku, inventoryItem: { tracked: true },
      }],
    } },
  );
  if (!r.product) throw new Error(`${p.sku}: ${r.userErrors.map((e) => e.message).join("; ")}`);
  console.log("created", p.sku, "(draft: review and publish it in Shopify)");
}

const variants = await shop.variants(CATALOG.map((p) => p.sku));
console.log(`\nUCP_VARIANTS=${JSON.stringify(Object.fromEntries([...variants].map(([sku, v]) => [sku, v.id])))}`);
