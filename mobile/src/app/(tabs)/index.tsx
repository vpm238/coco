import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, localDay, type Dose, type Mood, type Step, type Today } from "../../lib/api";
import { syncReminders } from "../../lib/reminders";
import { HUE, StrandArt } from "../../lib/strands";
import { Button, c, Card, ErrorNote, T, Tick } from "../../lib/ui";

const MOODS: [Mood, string][] = [["good", "Good"], ["okay", "Okay"], ["tender", "Tender"], ["rough", "Rough"]];
const AFTER: Record<Mood, string> = {
  good: "Glad to hear it. That's in the drawing now.", okay: "Okay is plenty.",
  tender: "Thank you for saying so. Go gently today.", rough: "I'm sorry it's a hard one. You still showed up.",
};
const greeting = () => { const h = new Date().getHours(); return h < 5 ? "Still up?" : h < 12 ? "Good morning." : h < 18 ? "Good afternoon." : "Good evening."; };

function Row({ name, note, done, waiting, onPress }: { name: string; note: string; done: boolean; waiting?: boolean; onPress: () => void }) {
  return (
    <Pressable disabled={waiting} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: done, disabled: !!waiting }} accessibilityLabel={name}
      style={{ flexDirection: "row", gap: 14, paddingVertical: 8, alignItems: "flex-start" }}>
      <Tick done={done} waiting={waiting} />
      <View style={{ flex: 1 }}><T v="strong">{name}</T>{note ? <T v="soft">{note}</T> : null}</View>
    </Pressable>
  );
}

export default function TodayScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<Today | null>(null);
  const [error, setError] = useState<string | null>(null);
  const day = localDay();

  const fetchDay = useCallback(async () => {
    const d = await api<Today>("GET", `/me/today?day=${localDay()}`);
    setData(d); setError(null);
    void syncReminders(d.routine, d.meds).catch(() => {});
    return d;
  }, []);
  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout>; let gone = false;
    const load = async () => {
      try { const d = await fetchDay(); if (!gone && d.checkIn?.status === "processing") timer = setTimeout(load, 2000); }
      catch (e) { if (!gone) { setError((e as Error).message); timer = setTimeout(load, 8000); } }
    };
    void load();
    return () => { gone = true; clearTimeout(timer); };
  }, [fetchDay]));

  async function change(next: (d: Today) => Today, method: string, path: string, body: unknown) {
    const before = data;
    setData((d) => d && next(d));
    try { await api(method, path, body); await fetchDay(); } catch (e) { setData(before); setError((e as Error).message); }
  }
  const setMood = (mood: Mood) => change((d) => ({ ...d, mood }), "PUT", "/me/mood", { day, mood });
  const useStep = (s: Step) => change((d) => ({ ...d, steps: d.steps.map((x) => (x.sku === s.sku && x.slot === s.slot ? { ...x, done: !s.done } : x)) }), "PUT", "/me/uses", { sku: s.sku, slot: s.slot, day, done: !s.done });
  const takeDose = (m: Dose) => change((d) => ({ ...d, meds: d.meds.map((x) => (x.medId === m.medId && x.slot === m.slot ? { ...x, taken: !m.taken } : x)) }), "PUT", "/me/doses", { medId: m.medId, slot: m.slot, day, taken: !m.taken });
  const dismiss = (id: string) => change((d) => ({ ...d, moment: null }), "POST", "/me/moments/dismiss", { id, day });
  function open(m: NonNullable<Today["moment"]>) {
    void dismiss(m.id);
    if (m.action?.open === "talk") router.push({ pathname: "/talk", params: { say: m.action.say, at: String(Date.now()) } });
    else router.push(m.action?.open === "story" ? "/story" : "/shelf");
  }

  const n = data?.strands.length ?? 0;
  const ci = data?.checkIn;
  const groups = (["morning", "wash", "evening"] as const).map((slot) => ({
    slot, title: { morning: "Morning", wash: "When you wash", evening: "Evening" }[slot],
    meds: data?.meds.filter((m) => m.slot === slot) ?? [], steps: data?.steps.filter((s) => s.slot === slot) ?? [],
  })).filter((g) => g.meds.length + g.steps.length);

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ paddingBottom: 48 }}>
      <StatusBar style="light" />
      <View style={{ backgroundColor: c.night, height: 372 + insets.top, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: "hidden" }}>
        <View style={{ position: "absolute", top: insets.top + 24 }}><StrandArt strands={data?.strands ?? []} today={day} width={width} height={250} /></View>
        <Pressable accessibilityRole="button" accessibilityLabel="You and your data" onPress={() => router.push("/settings")} hitSlop={8} style={{ position: "absolute", right: 16, top: insets.top + 8, padding: 10 }}>
          <Ionicons name="person-circle-outline" size={26} color={c.onNightSoft} />
        </Pressable>
        <View style={{ position: "absolute", left: 24, right: 24, bottom: 26, maxWidth: 512, width: "auto" }}>
          <T v="title" style={{ color: c.onNight, fontSize: 36, lineHeight: 42 }}>{greeting()}</T>
          <T style={{ color: c.onNightSoft }}>{n === 0 ? "Each day you're here adds a strand." : n === 1 ? "Your first strand. That's how it starts." : `${n} days here, ${n} strands.`}</T>
        </View>
      </View>

      <View style={{ padding: 20, gap: 26, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <ErrorNote text={error} />
        {!data ? (error ? null : <ActivityIndicator color={c.brand} />) : <>
          <View style={{ gap: 14 }}>
            <T v="voice">{data.mood ? AFTER[data.mood] : "How are you arriving today?"}</T>
            <View style={{ flexDirection: "row", gap: 8 }} accessibilityRole="radiogroup">
              {MOODS.map(([m, label]) => (
                <Pressable key={m} accessibilityRole="radio" accessibilityState={{ checked: data.mood === m }} onPress={() => setMood(m)}
                  style={{ flex: 1, minHeight: 74, borderRadius: 18, backgroundColor: data.mood === m ? c.night : c.card, alignItems: "center", justifyContent: "center", gap: 9 }}>
                  <View style={{ width: 30, height: 5, borderRadius: 3, backgroundColor: HUE[m] }} />
                  <T v="soft" style={{ color: data.mood === m ? c.onNight : c.ink }}>{label}</T>
                </Pressable>
              ))}
            </View>
          </View>

          {data.moment ? (
            <View style={{ backgroundColor: c.tint, borderRadius: 22, padding: 22, gap: 10 }}>
              <T v="voice" style={{ fontSize: 23, lineHeight: 29 }}>{data.moment.title}</T>
              <T>{data.moment.body}</T>
              {data.moment.action ? <Button label={data.moment.action.label} onPress={() => open(data.moment!)} /> : null}
              <Pressable accessibilityRole="button" onPress={() => dismiss(data.moment!.id)} style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}><T v="soft">Not now</T></Pressable>
            </View>
          ) : null}

          {data.paused ? (
            <Card style={{ backgroundColor: c.warnBg }}>
              <T v="head">Your products are on pause</T>
              <T>It's worth having a doctor or dermatologist look first. {data.paused}</T>
            </Card>
          ) : null}
          {groups.map((g) => (
            <View key={g.slot} style={{ gap: 4 }}>
              <T v="head">{g.title}</T>
              {g.meds.map((m) => <Row key={m.medId} name={m.name} note="" done={m.taken} onPress={() => takeDose(m)} />)}
              {g.steps.map((s) => <Row key={s.sku} name={s.name} note={s.state === "arriving" ? "Starts when it arrives" : s.howToUse} done={s.done} waiting={s.state === "arriving"} onPress={() => useStep(s)} />)}
            </View>
          ))}

          {ci?.status === "processing" ? (
            <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}><ActivityIndicator color={c.brand} /><T style={{ flex: 1 }}>Looking at your photo. This can take a minute, no need to wait here.</T></View>
          ) : ci?.status === "done" ? (
            <View style={{ gap: 10 }}>
              <T v="head">About today's photo</T><T v="voice">{ci.message}</T>
              {ci.assessment && !ci.assessment.photoUsable ? <Button kind="quiet" label="Take it again" onPress={() => router.push("/camera")} /> : null}
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <T v="head">{ci ? "That didn't go through" : "A photo, if you feel like it"}</T>
              <T v="soft">{ci ? "Your photo is safe, but I couldn't look at it. Please try once more." : "Nothing shows from one day to the next, so skip any day you like. In a month or more, they tell a story."}</T>
              <Button kind="quiet" label={ci ? "Try again" : "Take a photo"} onPress={() => router.push("/camera")} />
            </View>
          )}
        </>}
      </View>
    </ScrollView>
  );
}
