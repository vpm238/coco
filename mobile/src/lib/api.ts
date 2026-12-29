import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

// In Expo Go the phone loads the app from your computer, so look for the server there too.
const computer = Constants.expoConfig?.hostUri?.split(":")[0];
const chosen = process.env.EXPO_PUBLIC_API_URL;
// "same-origin" is for the web build that the server hands out itself.
export const API_URL = chosen === "same-origin" ? globalThis.location?.origin : chosen || `http://${computer ?? "localhost"}:8787`;
const KEY = "session";

// Browsers have no secure store. The web build is for previews only.
const vault = Platform.OS === "web"
  ? { get: async () => localStorage.getItem(KEY), set: async (v: string) => localStorage.setItem(KEY, v), clear: async () => localStorage.removeItem(KEY) }
  : { get: () => SecureStore.getItemAsync(KEY), set: (v: string) => SecureStore.setItemAsync(KEY, v), clear: () => SecureStore.deleteItemAsync(KEY) };

let token: string | null = null;
export const loadSession = async () => (token = await vault.get());
export const saveSession = async (t: string) => { token = t; await vault.set(t); };
export const clearSession = async () => { token = null; await vault.clear(); };
export const authHeaders = () => ({ authorization: `Bearer ${token}` });

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method, headers: { "content-type": "application/json", ...authHeaders() },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new Error("Can't reach the server. Check your connection and try again."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data as T;
}

/** The device's own calendar day, not UTC. */
export function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export const niceDay = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export type Slot = "morning" | "evening" | "wash";
export interface Step { sku: string; slot: Slot; weekdays: number[]; why: string; name: string; howToUse: string; done: boolean; state: "ready" | "arriving" }
export interface CheckIn {
  id: string; day: string; status: "processing" | "done" | "failed"; message: string | null;
  assessment: { photoUsable: boolean; observations: string[]; needsProfessional: boolean } | null;
}
export type Mood = "good" | "okay" | "tender" | "rough";
export interface Strand { day: string; mood: Mood | null }
export interface Moment { id: string; kind: string; title: string; body: string; action: { label: string; open: "talk" | "story" | "shelf"; say?: string } | null }
export interface Dose { medId: string; name: string; slot: "morning" | "evening"; taken: boolean }
export interface Med { id: string; name: string; kind: "minoxidil" | "finasteride" | "other"; slots: ("morning" | "evening")[]; startedOn: string | null; dosesLeft: number | null }
export interface Today {
  moment: Moment | null; mood: Mood | null; strands: Strand[]; meds: Dose[];
  paused: string | null; steps: Step[]; routine: Step[]; checkIn: CheckIn | null; checkInDays: string[];
}
export interface Shipment {
  id: string; status: "proposed" | "approving" | "awaiting_payment" | "paid" | "shipped" | "delivered" | "cancelled";
  reason: string; totalCents: number; currency: "USD" | "EUR"; checkoutUrl: string | null; trackingUrl: string | null;
  items: { sku: string; quantity: number; name: string; summary: string }[];
}
