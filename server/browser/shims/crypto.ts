import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

export const randomUUID = () => crypto.randomUUID();
export const randomBytes = (n: number) => { const b = crypto.getRandomValues(new Uint8Array(n)); return { toString: () => bytesToHex(b) }; };
export const createHash = () => { let text = ""; const h = { update: (s: string) => { text += s; return h; }, digest: () => bytesToHex(sha256(utf8ToBytes(text))) }; return h; };
// Webhooks never reach a browser.
export const createHmac = () => { throw new Error("Not available in the browser"); };
export const timingSafeEqual = () => false;
