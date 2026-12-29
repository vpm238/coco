import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, localDay } from "../../lib/api";
import { SurfaceView, type Surface } from "../../lib/surface";
import { c, Chip, ErrorNote, input, T, Wrap } from "../../lib/ui";

interface Msg { role: "user" | "assistant"; text: string; surface: Surface | null }
const OPENERS = ["Today was rough", "Give me a look for this week", "Is this normal?", "I started something new"];

export default function Talk() {
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const { say, at } = useLocalSearchParams<{ say?: string; at?: string }>();
  const said = useRef<string>(undefined);
  const sending = useRef(false);
  const [list, setList] = useState<Msg[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => { if (!sending.current) api<Msg[]>("GET", "/me/messages").then(setList, (e) => setError(e.message)); }, []));

  const send = useCallback(async (words: string) => {
    if (sending.current) return;
    sending.current = true; setText(""); setError(null); setBusy(true);
    setList((l) => [...(l ?? []), { role: "user", text: words, surface: null }]);
    try {
      const r = await api<{ text: string; surface: Surface | null }>("POST", "/me/messages", { day: localDay(), text: words });
      setList((l) => [...(l ?? []), { role: "assistant", ...r }]);
    } catch (e) { setList((l) => l?.slice(0, -1) ?? null); setText(words); setError((e as Error).message); }
    sending.current = false; setBusy(false);
  }, []);
  // A moment on the Today screen can open this conversation with its first line.
  useEffect(() => { if (say && at && list && said.current !== at) { said.current = at; void send(say); } }, [say, at, list, send]);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd()} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, gap: 18, width: "100%", maxWidth: 560, alignSelf: "center", flexGrow: 1 }}>
        {list && !list.length ? (
          <View style={{ gap: 14, paddingTop: 24 }}>
            <T v="title">I'm listening.</T>
            <T style={{ color: c.soft }}>About your hair, or about how it makes you feel. I'm an AI, so I'm always awake.</T>
            <Wrap>{OPENERS.map((o) => <Chip key={o} label={o} on={false} onPress={() => void send(o)} />)}</Wrap>
          </View>
        ) : null}
        {list?.map((m, i) => m.role === "user" ? (
          <View key={i} style={{ maxWidth: "84%", alignSelf: "flex-end", backgroundColor: c.night, borderRadius: 20, borderBottomRightRadius: 6, paddingVertical: 12, paddingHorizontal: 16 }}><T style={{ color: c.onNight }}>{m.text}</T></View>
        ) : (
          <View key={i} style={{ gap: 14 }}>
            <T v="voice">{m.text}</T>
            {m.surface ? <SurfaceView surface={m.surface} onSay={i === list.length - 1 && !busy ? (t) => void send(t) : undefined} /> : null}
          </View>
        ))}
        {busy ? <T v="soft">Thinking about what you said…</T> : null}
        <ErrorNote text={error} />
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 10, padding: 12, alignItems: "flex-end", width: "100%", maxWidth: 584, alignSelf: "center" }}>
        <TextInput accessibilityLabel="Message" value={text} onChangeText={setText} maxLength={1000} multiline numberOfLines={1} placeholder="Say anything" placeholderTextColor={c.soft}
          style={[input, { flex: 1, borderRadius: 26, paddingVertical: 14, maxHeight: 130, borderWidth: 0 }]} />
        <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!text.trim() || busy} onPress={() => void send(text.trim())}
          style={{ height: 50, paddingHorizontal: 20, borderRadius: 25, backgroundColor: c.brand, justifyContent: "center", opacity: text.trim() && !busy ? 1 : 0.35 }}><T v="strong" style={{ color: "#fff" }}>Send</T></Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
