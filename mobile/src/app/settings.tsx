import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { api, niceDay } from "../lib/api";
import { useSession } from "../lib/session";
import { Button, c, Card, ErrorNote, Screen, T } from "../lib/ui";

interface Fact { id: string; text: string; day: string | null }

export default function Settings() {
  const { signOut } = useSession();
  const [facts, setFacts] = useState<Fact[] | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<Fact[]>("GET", "/me/memory").then(setFacts, (e) => setError(e.message)); }, []);
  async function forget(id: string) {
    try { await api("DELETE", `/me/memory/${id}`); setFacts((f) => f?.filter((x) => x.id !== id) ?? null); } catch (e) { setError((e as Error).message); }
  }
  async function remove() {
    setBusy(true); setError(null);
    try { await api("DELETE", "/me/account"); await signOut(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Screen top={false}>
      <ErrorNote text={error} />
      <T v="voice" style={{ fontSize: 24, lineHeight: 30 }}>What I remember about you</T>
      {facts && !facts.length ? <T v="soft">Nothing yet. When you mention something worth bringing up later, it appears here.</T> : null}
      {facts?.map((f) => (
        <Card key={f.id} style={{ flexDirection: "row", alignItems: "center" }}>
          <View style={{ flex: 1 }}><T>{f.text}</T>{f.day ? <T v="soft">{niceDay(f.day)}</T> : null}</View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Forget: ${f.text}`} onPress={() => void forget(f.id)} style={{ minHeight: 44, justifyContent: "center", paddingLeft: 12 }}><T v="strong" style={{ color: c.brand }}>Forget</T></Pressable>
        </Card>
      ))}
      <T v="voice" style={{ fontSize: 24, lineHeight: 30, marginTop: 12 }}>Leaving</T>
      <T>Deleting removes your photos, conversations, medication and everything I remember from our server. Orders you placed stay with the store.</T>
      {sure ? <>
        <T v="strong">This can't be undone.</T>
        <Button kind="danger" label="Delete everything" busy={busy} onPress={remove} />
        <Button kind="quiet" label="Stay" disabled={busy} onPress={() => setSure(false)} />
      </> : <Button kind="danger" label="Delete my account" onPress={() => setSure(true)} />}
      <T v="soft">Coco is an AI. It offers support and cosmetic hair care, not medical care, counselling or therapy. In an emergency, call your local emergency number.</T>
    </Screen>
  );
}
