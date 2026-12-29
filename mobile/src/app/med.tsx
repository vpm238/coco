import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { TextInput } from "react-native";
import { api, localDay, type Med } from "../lib/api";
import { Button, c, Chip, ErrorNote, input, Screen, T, Wrap } from "../lib/ui";

const AGO: [string, number | null][] = [["Today", 0], ["About a week ago", 7], ["A month ago", 30], ["3 months ago", 91], ["Longer", 365], ["Not sure", null]];
const kindOf = (name: string): Med["kind"] => /minox|rogaine|regaine/i.test(name) ? "minoxidil" : /finast|propecia/i.test(name) ? "finasteride" : "other";

export default function MedScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [name, setName] = useState("");
  const [slots, setSlots] = useState<Med["slots"]>(["evening"]);
  const [ago, setAgo] = useState<number | null>(null);
  const [started, setStarted] = useState<string | null>(null);
  const [left, setLeft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (id) api<Med[]>("GET", "/me/meds").then((l) => {
      const m = l.find((x) => x.id === id); if (!m) return;
      setName(m.name); setSlots(m.slots); setStarted(m.startedOn); setLeft(m.dosesLeft === null ? "" : String(m.dosesLeft));
    }, (e) => setError(e.message));
  }, [id]);
  const close = () => (router.canGoBack() ? router.back() : router.replace("/shelf"));
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setError(null); try { await f(); close(); } catch (e) { setError((e as Error).message); setBusy(false); } };
  const pick = (n: number | null) => { setAgo(n); setStarted(n === null ? null : localDay(new Date(Date.now() - n * 86_400_000))); };
  return (
    <Screen>
      <T v="title">{id ? "Update" : "What do you take?"}</T>
      <TextInput accessibilityLabel="Name" value={name} onChangeText={setName} maxLength={60} placeholder="Name, as on the label" placeholderTextColor={c.soft} style={input} />
      <T v="head">When?</T>
      <Wrap>{(["morning", "evening"] as const).map((s) => <Chip key={s} label={s === "morning" ? "Morning" : "Evening"} on={slots.includes(s)} onPress={() => setSlots((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]))} />)}</Wrap>
      {!id ? <><T v="head">Since when?</T><Wrap>{AGO.map(([label, n]) => <Chip key={label} label={label} on={ago === n} onPress={() => pick(n)} />)}</Wrap></> : null}
      <T v="head">How many doses are left?</T>
      <TextInput accessibilityLabel="Doses left" value={left} onChangeText={(t) => setLeft(t.replace(/\D/g, "").slice(0, 4))} keyboardType="number-pad" placeholder="Leave empty if you don't know" placeholderTextColor={c.soft} style={input} />
      <T v="soft">I only keep track. For how much, how often, or whether to stop, ask your pharmacist or doctor.</T>
      <ErrorNote text={error} />
      <Button label="Save" busy={busy} disabled={name.trim().length < 2 || !slots.length || Number(left) > 1000}
        onPress={() => run(() => api("PUT", "/me/meds", { ...(id ? { id } : {}), name: name.trim(), kind: kindOf(name), slots, startedOn: started, dosesLeft: left === "" ? null : Number(left) }))} />
      {id ? <Button kind="danger" label="I no longer take this" disabled={busy} onPress={() => run(() => api("DELETE", `/me/meds/${id}`))} /> : null}
      <Button kind="quiet" label="Close" disabled={busy} onPress={close} />
    </Screen>
  );
}
