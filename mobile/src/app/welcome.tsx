import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Pressable, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, type Mood } from "../lib/api";
import { askForReminders } from "../lib/reminders";
import { useSession } from "../lib/session";
import { StrandArt } from "../lib/strands";
import { Button, c, Chip, Check, ErrorNote, input, Screen, T, Wrap } from "../lib/ui";

const REASONS = [
  ["understand", "I've noticed a change and I'm worried"], ["treat", "I'm treating it, or thinking about it"],
  ["style", "I want to feel good with the hair I have"], ["accept", "I'm trying to make peace with it"], ["care", "I just want to look after my hair"],
] as const;
const HEARD: Record<string, string> = {
  understand: "That first moment of noticing can be a lonely one. We'll look at it together, slowly.",
  treat: "It takes patience, and it's hard to be patient alone. I'll keep track so you don't have to.",
  style: "Good. There is almost always something lovely to do with the hair you have today.",
  accept: "That takes courage. There's no fixing here unless you ask for it.",
  care: "Lovely. Small and steady is all it takes.",
};
const COUNTRIES: Record<string, string> = { US: "United States", CA: "Canada", AU: "Australia", GB: "United Kingdom", IE: "Ireland", DE: "Germany", FR: "France", ES: "Spain", IT: "Italy", NL: "Netherlands" };
const MOODS: Mood[] = ["good", "tender", "okay", "good", "rough", "okay", "tender"];
const COVER = Array.from({ length: 46 }, (_, i) => ({ day: String(i), mood: MOODS[(i * 5) % 7]! }));

function Agree({ on, onPress, children }: { on: boolean; onPress: () => void; children: string }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={onPress} style={{ flexDirection: "row", gap: 14, padding: 16, borderRadius: 16, backgroundColor: c.card, alignItems: "center" }}>
      <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: on ? c.brand : "#A892A6", backgroundColor: on ? c.brand : "transparent", alignItems: "center", justifyContent: "center" }}>{on ? <Check /> : null}</View>
      <T style={{ flex: 1 }}>{children}</T>
    </Pressable>
  );
}

export default function Welcome() {
  const { signIn } = useSession();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState<string>();
  const [country, setCountry] = useState<string>();
  const [washes, setWashes] = useState(3);
  const [avoid, setAvoid] = useState("");
  const [adult, setAdult] = useState(false);
  const [consent, setConsent] = useState(false);
  const [ai, setAi] = useState(false);
  const [countries, setCountries] = useState<string[]>([]);
  const [inviteNeeded, setInviteNeeded] = useState(false);
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadCountries = () => { setError(null); api<string[]>("GET", "/countries").then(setCountries, (e) => setError(e.message)); };
  useEffect(loadCountries, []);
  useEffect(() => { api<{ inviteNeeded?: boolean }>("GET", "/health").then((h) => setInviteNeeded(!!h.inviteNeeded), () => {}); }, []);

  async function start() {
    setBusy(true); setError(null);
    try {
      const { token } = await api<{ token: string }>("POST", "/signup", {
        invite, goal, country, washesPerWeek: washes, isAdult: adult, storeConsent: consent, aiConsent: ai,
        sensitivities: avoid.split(",").map((s) => s.trim()).filter((s) => s.length > 1),
      });
      await askForReminders().catch(() => {});
      await signIn(token);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  if (step === 0) return (
    <View style={{ flex: 1, backgroundColor: c.night }}>
      <StatusBar style="light" />
      <View style={{ position: "absolute", top: insets.top + 10 }}><StrandArt strands={COVER} width={width} height={height * 0.56} /></View>
      <View style={{ flex: 1, justifyContent: "flex-end", padding: 28, paddingBottom: insets.bottom + 32, gap: 16, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <T v="title" style={{ color: c.onNight, fontSize: 41, lineHeight: 47 }}>Come as you are.</T>
        <T style={{ color: c.onNightSoft }}>Coco is an AI companion for you and your hair: someone to talk to, a stylist, and a quiet memory for the things you use and take.</T>
        <Pressable accessibilityRole="button" onPress={() => setStep(1)} style={{ minHeight: 54, borderRadius: 27, backgroundColor: "#F0A36B", alignItems: "center", justifyContent: "center", marginTop: 8 }}>
          <T v="strong" style={{ color: c.night }}>Begin</T>
        </Pressable>
      </View>
    </View>
  );
  return (
    <Screen>
      <Pressable accessibilityRole="button" onPress={() => setStep(step - 1)} hitSlop={12} style={{ alignSelf: "flex-start", minHeight: 32 }}><T v="soft">Back</T></Pressable>
      {step === 1 ? <>
        <T v="title">What brings you here?</T>
        <View style={{ gap: 10 }}>
          {REASONS.map(([id, label]) => (
            <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: goal === id }} onPress={() => setGoal(id)}
              style={{ padding: 18, borderRadius: 18, backgroundColor: goal === id ? c.night : c.card }}>
              <T v="voice" style={{ color: goal === id ? c.onNight : c.ink }}>{label}</T>
            </Pressable>
          ))}
        </View>
        {goal ? <T style={{ color: c.brand }}>{HEARD[goal]}</T> : null}
        <Button label="Continue" disabled={!goal} onPress={() => setStep(2)} />
      </> : step === 2 ? <>
        <T v="title">A few practical things</T>
        <T v="head">Where do you live?</T>
        <Wrap>{countries.map((x) => <Chip key={x} label={COUNTRIES[x] ?? x} on={country === x} onPress={() => setCountry(x)} />)}</Wrap>
        <ErrorNote text={error} />
        {!countries.length && error ? <Button kind="quiet" label="Try again" onPress={loadCountries} /> : null}
        <T v="head">Washes in a usual week</T>
        <Wrap>{[1, 2, 3, 4, 5, 6, 7].map((n) => <Chip key={n} label={String(n)} on={washes === n} onPress={() => setWashes(n)} />)}</Wrap>
        <T v="head">Anything your skin reacts to?</T>
        <TextInput accessibilityLabel="Ingredients to avoid" value={avoid} onChangeText={setAvoid} placeholder="fragrance, peppermint" placeholderTextColor={c.soft} style={input} />
        <Button label="Continue" disabled={!country} onPress={() => setStep(3)} />
      </> : <>
        <T v="title">What I promise</T>
        <View style={{ gap: 14 }}>
          <T v="voice">I will never score your hair.</T>
          <T v="voice">I won't offer you anything to buy in your first week, or on a hard day.</T>
          <T v="voice">You can see everything I remember, and erase it.</T>
        </View>
        <T v="soft">Your data is about your body and how you feel, so I ask twice: once to keep it, once to share it. The store only gets your order. Coco is not medical care or therapy.</T>
        <Agree on={consent} onPress={() => setConsent(!consent)}>Keep my photos, moods, messages and what I take, so you can look after me over time</Agree>
        <Agree on={ai} onPress={() => setAi(!ai)}>Share them with Anthropic's AI, only to write my replies and advice</Agree>
        <Agree on={adult} onPress={() => setAdult(!adult)}>I'm 18 or older</Agree>
        {inviteNeeded ? <TextInput accessibilityLabel="Invite code" value={invite} onChangeText={setInvite} autoCapitalize="none" autoCorrect={false} placeholder="Invite code" placeholderTextColor={c.soft} style={input} /> : null}
        <ErrorNote text={error} />
        <Button label="Let's start" busy={busy} disabled={!adult || !consent || !ai || (inviteNeeded && !invite.trim())} onPress={start} />
      </>}
    </Screen>
  );
}
