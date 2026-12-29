/**
 * The whole server, running inside the page. It exists so the app can be tried from a
 * link, with no server and no install. Orders are simulated and nothing leaves the
 * browser, except to Anthropic if the person adds their own key.
 */
import Anthropic from "@anthropic-ai/sdk";
import { demo, reply } from "../scripts/scripted.ts";
import { Coach } from "../src/agent.ts";
import { createApp } from "../src/app.ts";
import { Companion } from "../src/companion.ts";
import { openDb } from "../src/db.ts";
import { Store } from "../src/domain.ts";
import { SandboxFulfillment } from "../src/fulfillment.ts";
import { prepare } from "./shims/sqlite.ts";
import { bar } from "./bar.ts";

declare const __MODEL__: string;
const API = "https://this-browser.invalid";
const here = document.currentScript as HTMLScriptElement;
const realFetch = window.fetch.bind(window);

async function start() {
  const restored = await prepare(new URL("sql-wasm.wasm", here.src).href);
  if (!restored) localStorage.removeItem("session");
  const strip = bar();
  const client = new Anthropic({
    apiKey: "from-the-bar", dangerouslyAllowBrowser: true, maxRetries: 1,
    fetch: async (url, init) => {
      const key = strip.key();
      if (!key) return Response.json(reply(demo, JSON.parse(String(init!.body))));
      const headers = new Headers(init!.headers);
      headers.set("x-api-key", key);
      const res = await realFetch(url as string, { ...init, headers }).catch((e) => { strip.problem("Couldn't reach Anthropic from this network."); throw e; });
      strip.problem(res.ok ? null : `Anthropic said: ${(await res.clone().json().catch(() => null))?.error?.message ?? `error ${res.status}`}`);
      return res;
    },
  });
  const store = new Store(openDb("app.db"));
  const companion = new Companion(store);
  const fulfillment = new SandboxFulfillment();
  const coach = new Coach({ store, companion, fulfillment, client, model: __MODEL__ });
  const app = createApp({ store, companion, coach, fulfillment, dataDir: "coco" });
  window.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    return url.startsWith(API) ? app.fetch(new Request(input, init)) : realFetch(input, init);
  };
}

start().then(() => {
  for (const src of here.dataset.app!.split(" ")) {
    const s = document.createElement("script");
    s.src = src; s.async = false;
    document.body.append(s);
  }
}, (e) => { console.error(e); document.body.textContent = "Coco couldn't start here. Private browsing can block it, so please try a normal tab."; });
