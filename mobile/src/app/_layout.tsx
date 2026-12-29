import { HankenGrotesk_400Regular, HankenGrotesk_600SemiBold, useFonts } from "@expo-google-fonts/hanken-grotesk";
import { HedvigLettersSerif_400Regular } from "@expo-google-fonts/hedvig-letters-serif";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SessionProvider, useSession } from "../lib/session";
import { c } from "../lib/ui";

function Nav() {
  const { state } = useSession();
  const [fonts, failed] = useFonts({ HankenGrotesk_400Regular, HankenGrotesk_600SemiBold, HedvigLettersSerif_400Regular });
  if (state === "loading" || !(fonts || failed)) return null;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, headerTintColor: c.brand }}>
      <Stack.Protected guard={state === "in"}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="camera" options={{ presentation: "fullScreenModal" }} />
        <Stack.Screen name="med" options={{ presentation: "modal" }} />
        <Stack.Screen name="settings" options={{ headerShown: true, title: "You", headerTitleStyle: { color: c.ink }, headerTintColor: c.brand, headerBackTitle: "Back", headerShadowVisible: false, headerStyle: { backgroundColor: c.bg } }} />
      </Stack.Protected>
      <Stack.Protected guard={state === "out"}><Stack.Screen name="welcome" /></Stack.Protected>
    </Stack>
  );
}
export default function Root() {
  return <SessionProvider><StatusBar style="dark" /><Nav /></SessionProvider>;
}
