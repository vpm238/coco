import type { APIRoute } from "astro";
import { to } from "../to";

// Pages carry a noindex tag before launch, and crawlers must be able to read it.
export const GET: APIRoute = ({ site }) => new Response(`User-agent: *\nAllow: /\nSitemap: ${new URL(to("/sitemap.xml"), site)}\n`);
