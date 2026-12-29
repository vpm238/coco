import { defineConfig } from "astro/config";
import { loadEnv } from "vite";

const env = loadEnv("production", process.cwd(), "");
export default defineConfig({
  site: env.SITE_URL || "http://localhost:4321",
  base: env.BASE_PATH || "/",
  vite: { define: { "import.meta.env.LAUNCHED": JSON.stringify(env.LAUNCHED === "true") } },
});
