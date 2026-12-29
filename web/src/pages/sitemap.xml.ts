import type { APIRoute } from "astro";
import { guides } from "../guides";
import { to } from "../to";

export const GET: APIRoute = ({ site }) => {
  const urls = [to("/"), to("/guides/"), to("/your-data/"), ...guides.map((g) => g.url)].map((u) => `<url><loc>${new URL(u, site)}</loc></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>\n`, { headers: { "content-type": "application/xml" } });
};
