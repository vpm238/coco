// Adds the in-page server to a web export of the app:  node browser/build.mjs <export folder> <base path>
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const [out, base = ""] = process.argv.slice(2);
if (!out) throw new Error("Usage: npm run build:browser -- <export folder> <base path>");
const here = dirname(fileURLToPath(import.meta.url));
const shim = (f) => join(here, "shims", f);
await build({
  entryPoints: [join(here, "main.ts")], outfile: join(out, "backend.js"),
  bundle: true, minify: true, format: "iife", platform: "browser", target: "safari16",
  define: { __MODEL__: JSON.stringify(process.env.AGENT_MODEL || "claude-opus-5-6") },
  inject: [shim("buffer.ts")],
  alias: {
    "node:crypto": shim("crypto.ts"), "node:fs/promises": shim("files.ts"), "node:sqlite": shim("sqlite.ts"),
    "node:path": shim("path.ts"), "hono/body-limit": shim("body-limit.ts"),
  },
  external: ["fs", "path", "crypto"], // sql.js names these but only loads them in Node
  logLevel: "warning",
});
copyFileSync(join(dirname(createRequire(import.meta.url).resolve("sql.js")), "sql-wasm.wasm"), join(out, "sql-wasm.wasm"));

let html = readFileSync(join(out, "index.html"), "utf8");
if (html.includes("/backend.js")) throw new Error("Already built. Export the app again first.");
// The app's own scripts wait until the database is open, then load in their usual order.
const scripts = [];
html = html.replace(/<script src="([^"]+)"[^>]*><\/script>/g, (_, src) => (scripts.push(src), ""));
if (!scripts.length) throw new Error("No app script in index.html");
html = html.replace("</body>", `<script src="${base}/backend.js" data-app="${scripts.join(" ")}"></script></body>`)
  .replace("</head>", `<meta name="robots" content="noindex" /></head>`);
// GitHub Pages serves files, so every screen needs one for reloading to work.
for (const page of ["", "talk", "shelf", "story", "camera", "med", "settings", "welcome"]) {
  mkdirSync(join(out, page), { recursive: true });
  writeFileSync(join(out, page, "index.html"), html);
}
console.log(`Ready in ${resolve(out)}`);
