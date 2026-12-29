/**
 * A stand-in for the Claude API, for trying the app without a key.
 *   npm run fake-claude
 *   ANTHROPIC_BASE_URL=http://localhost:8788 ANTHROPIC_API_KEY=fake npm run dev
 */
import { createServer } from "node:http";
import { demo, reply } from "./scripted.ts";

createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d)).on("end", () => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(reply(demo, JSON.parse(raw))));
  });
}).listen(8788, () => console.log("Fake Claude API on http://localhost:8788 (scripted replies, photos are not analysed)"));
