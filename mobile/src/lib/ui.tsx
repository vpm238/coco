import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { API_URL, authHeaders } from "./api";

export const c = {
  night: "#241523", dusk: "#3A2238", bg: "#F7F4F8", card: "#FFFFFF", ink: "#261827", soft: "#6D5D6E", line: "#E5DDE7",
  brand: "#7A2F4B", tint: "#F0E4EA", warn: "#8A3B12", warnBg: "#FBEBDD", ok: "#7A2F4B", onNight: "#F6ECF0", onNightSoft: "#C9B3C3",
};
export const serif = "HedvigLettersSerif_400Regular";
const sans = { r: "HankenGrotesk_400Regular", m: "HankenGrotesk_600SemiBold" };

export function Screen({ children, top = true }: { children: ReactNode; top?: boolean }) {
  const { top: inset } = useSafeAreaInsets();
  return (
    <ScrollView style={{ backgroundColor: c.bg }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, paddingTop: (top ? inset : 0) + 20, paddingBottom: 48, gap: 18, width: "100%", maxWidth: 560, alignSelf: "center" }}>
      {children}
    </ScrollView>
  );
}
const type = StyleSheet.create({
  title: { fontFamily: serif, fontSize: 32, lineHeight: 38, color: c.ink },
  voice: { fontFamily: serif, fontSize: 19, lineHeight: 28, color: c.ink },
  head: { fontFamily: sans.m, fontSize: 17, lineHeight: 23, color: c.ink },
  strong: { fontFamily: sans.m, fontSize: 16, lineHeight: 23, color: c.ink },
  body: { fontFamily: sans.r, fontSize: 16, lineHeight: 24, color: c.ink },
  soft: { fontFamily: sans.r, fontSize: 14, lineHeight: 20, color: c.soft },
});
export const input = { fontFamily: sans.r, minHeight: 50, borderWidth: 1, borderColor: c.line, borderRadius: 14, backgroundColor: c.card, paddingHorizontal: 16, fontSize: 16, color: c.ink } as const;
export function T({ v = "body", style, children }: { v?: keyof typeof type; style?: StyleProp<TextStyle>; children: ReactNode }) {
  return <Text accessibilityRole={v === "title" || v === "head" ? "header" : undefined} style={[type[v], style]}>{children}</Text>;
}
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ backgroundColor: c.card, borderRadius: 20, padding: 20, gap: 10 }, style]}>{children}</View>;
}
export function Button({ label, onPress, kind = "main", busy, disabled }: { label: string; onPress: () => void; kind?: "main" | "quiet" | "danger"; busy?: boolean; disabled?: boolean }) {
  const main = kind === "main";
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!(busy || disabled), busy: !!busy }} disabled={busy || disabled} onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52, borderRadius: 26, paddingHorizontal: 18, alignItems: "center", justifyContent: "center",
        backgroundColor: main ? c.brand : "transparent", borderWidth: main ? 0 : 1, borderColor: c.line, opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
      })}>
      {busy ? <ActivityIndicator color={main ? "#fff" : c.brand} />
        : <Text style={{ fontSize: 16, fontFamily: sans.m, color: main ? "#fff" : kind === "danger" ? c.warn : c.brand }}>{label}</Text>}
    </Pressable>
  );
}
export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: on ? c.brand : c.line, backgroundColor: on ? c.brand : c.card }}>
      <Text style={{ fontSize: 15, fontFamily: sans.r, color: on ? "#fff" : c.ink }}>{label}</Text>
    </Pressable>
  );
}
export const Wrap = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{children}</View>;
export function ErrorNote({ text }: { text: string | null }) {
  return text ? <View accessibilityLiveRegion="polite" style={{ backgroundColor: c.warnBg, borderRadius: 12, padding: 14 }}><T v="soft" style={{ color: c.warn }}>{text}</T></View> : null;
}

/** A private photo. Native images can send the auth header; browsers need a blob URL. */
export function Photo({ id, label, style }: { id: string; label: string; style: any }) {
  const url = `${API_URL}/me/checkins/${id}/photo`;
  const [blob, setBlob] = useState<string>();
  useEffect(() => {
    if (Platform.OS !== "web") return;
    let made: string | undefined; let gone = false;
    fetch(url, { headers: authHeaders() }).then((r) => r.blob()).then((b) => { if (!gone) setBlob((made = URL.createObjectURL(b))); }).catch(() => {});
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [url]);
  const source = Platform.OS === "web" ? (blob ? { uri: blob } : undefined) : { uri: url, headers: authHeaders() };
  return <Image accessibilityLabel={label} source={source} style={[{ backgroundColor: c.tint }, style]} />;
}

export const Check = () => <View style={{ width: 11, height: 6, borderLeftWidth: 2, borderBottomWidth: 2, borderColor: "#fff", transform: [{ rotate: "-45deg" }, { translateY: -1 }, { translateX: 1 }] }} />;
export const Tick = ({ done, waiting }: { done: boolean; waiting?: boolean }) => (
  <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: done ? 0 : 1.5, borderStyle: waiting ? "dashed" : "solid", borderColor: "#A892A6", backgroundColor: done ? c.brand : "transparent", alignItems: "center", justifyContent: "center" }}>
    {done ? <Check /> : null}
  </View>
);
