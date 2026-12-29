import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { c } from "../../lib/ui";

const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: any; size: number }) => <Ionicons name={name} color={color} size={size} />;

export default function TabLayout() {
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: c.brand, tabBarInactiveTintColor: c.soft,
      tabBarLabelStyle: { fontFamily: "HankenGrotesk_600SemiBold", fontSize: 12, lineHeight: 16 }, tabBarStyle: { height: 70 + bottom, paddingTop: 4, paddingBottom: bottom + 4, backgroundColor: c.card, borderTopColor: c.line },
    }}>
      <Tabs.Screen name="index" options={{ title: "Today", tabBarIcon: icon("leaf-outline") }} />
      <Tabs.Screen name="talk" options={{ title: "Talk", tabBarIcon: icon("chatbubble-ellipses-outline") }} />
      <Tabs.Screen name="shelf" options={{ title: "Shelf", tabBarIcon: icon("file-tray-outline") }} />
      <Tabs.Screen name="story" options={{ title: "Story", tabBarIcon: icon("book-outline") }} />
    </Tabs>
  );
}
