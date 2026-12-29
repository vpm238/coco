import { router, useFocusEffect } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { api, localDay, type Med, type Shipment, type Today } from "../../lib/api";
import { Button, c, Card, ErrorNote, Screen, T } from "../../lib/ui";

const STATUS: Record<Shipment["status"], string> = {
  proposed: "Something that might help", approving: "Opening the store", awaiting_payment: "Waiting for payment",
  paid: "Being packed", shipped: "On its way", delivered: "Arrived", cancelled: "Cancelled",
};
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function Shelf() {
  const [meds, setMeds] = useState<Med[]>([]);
  const [routine, setRoutine] = useState<Today["routine"]>([]);
  const [data, setData] = useState<{ sandbox: boolean; shipments: Shipment[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [m, t, s] = await Promise.all([api<Med[]>("GET", "/me/meds"), api<Today>("GET", `/me/today?day=${localDay()}`), api<{ sandbox: boolean; shipments: Shipment[] }>("GET", "/me/shipments")]);
      setMeds(m); setRoutine(t.routine); setData(s); setError(null);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function act(s: Shipment, action: "approve" | "decline" | "simulate-delivery") {
    setBusy(s.id + action);
    try {
      const r = await api<{ checkoutUrl?: string | null }>("POST", `/me/shipments/${s.id}/${action}`);
      if (r.checkoutUrl) await WebBrowser.openBrowserAsync(r.checkoutUrl);
      await load();
    } catch (e) { const m = (e as Error).message; await load(); setError(m); }
    setBusy(null);
  }
  const boxes = data?.shipments.filter((s) => s.status !== "delivered" && s.status !== "cancelled") ?? [];
  return (
    <Screen>
      <T v="title">Your shelf</T>
      <ErrorNote text={error} />
      <View style={{ gap: 10 }}>
        <T v="head">What you take</T>
        {meds.map((m) => (
          <Pressable key={m.id} accessibilityRole="button" accessibilityHint="Edit" onPress={() => router.push({ pathname: "/med", params: { id: m.id } })}>
            <Card style={{ gap: 2 }}>
              <T v="voice">{m.name}</T>
              <T v="soft">{m.slots.length === 2 ? "Morning and evening" : m.slots[0] === "morning" ? "Mornings" : "Evenings"}{m.dosesLeft !== null ? `, about ${Math.floor(m.dosesLeft / m.slots.length)} days left` : ""}</T>
            </Card>
          </Pressable>
        ))}
        {!meds.length ? <T v="soft">Add anything you use or take for your hair. I'll keep count and tell you before it runs out. What to take is between you and your doctor.</T> : null}
        <Button kind="quiet" label="Add something you take" onPress={() => router.push("/med")} />
      </View>

      <View style={{ gap: 10 }}>
        <T v="head">What you use</T>
        {routine.length ? routine.map((s) => (
          <Card key={s.sku + s.slot} style={{ gap: 2 }}>
            <T v="voice">{s.name}</T>
            <T v="soft">{s.weekdays.length === 7 ? "Every day" : s.weekdays.map((d) => DAYS[d]).join(", ")}{s.state === "arriving" ? ", once it arrives" : ""}. {s.why}</T>
          </Card>
        )) : <T v="soft">Nothing here yet, and that's fine.</T>}
      </View>

      {boxes.map((s) => (
        <View key={s.id} style={{ backgroundColor: c.night, borderRadius: 24, padding: 22, gap: 14 }}>
          <T v="voice" style={{ color: c.onNight, fontSize: 24, lineHeight: 30 }}>{STATUS[s.status]}</T>
          <T style={{ color: c.onNightSoft }}>{s.reason}</T>
          {s.items.map((i) => (
            <View key={i.sku}><T v="strong" style={{ color: c.onNight }}>{i.name}{i.quantity > 1 ? ` × ${i.quantity}` : ""}</T><T v="soft" style={{ color: c.onNightSoft }}>{i.summary}</T></View>
          ))}
          <T style={{ color: c.onNight }}>{s.currency === "EUR" ? `€${(s.totalCents / 100).toFixed(2)} with VAT, before shipping` : `$${(s.totalCents / 100).toFixed(2)} before tax and shipping`}</T>
          <View style={{ backgroundColor: c.bg, borderRadius: 26 }}>
            {s.status === "proposed" ? <Button kind="quiet" label={data!.sandbox ? "Send it to me (test)" : "Review and pay"} busy={busy === s.id + "approve"} disabled={!!busy} onPress={() => act(s, "approve")} /> : null}
            {s.status === "awaiting_payment" && s.checkoutUrl ? <Button kind="quiet" label="Continue to payment" disabled={!!busy} onPress={() => void WebBrowser.openBrowserAsync(s.checkoutUrl!).then(load)} /> : null}
            {s.trackingUrl ? <Button kind="quiet" label="Where is it?" onPress={() => void WebBrowser.openBrowserAsync(s.trackingUrl!)} /> : null}
            {data!.sandbox && s.status === "paid" ? <Button kind="quiet" label="Pretend it arrived (test)" disabled={!!busy} onPress={() => act(s, "simulate-delivery")} /> : null}
          </View>
          {s.status === "proposed" || s.status === "awaiting_payment" ? (
            <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => act(s, "decline")} style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}><T style={{ color: c.onNight }}>I'm fine without it</T></Pressable>
          ) : null}
        </View>
      ))}
      {data?.sandbox && boxes.length ? <T v="soft">Test mode: no payment is taken and nothing ships.</T> : null}
    </Screen>
  );
}
