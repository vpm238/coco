import type { ReactNode } from "react";
import { View } from "react-native";
import { c, Chip, T, Wrap } from "./ui";

/**
 * Draws A2UI v1.0 surfaces from the "coco.app:companion/1" catalog with native views.
 * The agent picks and arranges the parts; this file decides how they look. Anything
 * unknown is skipped, so an older app survives a newer catalog.
 */
type Part = { id: string; component: string } & Record<string, any>;
export interface Surface { version: string; createSurface: { surfaceId: string; catalogId: string; components: Part[] } }

const Line = ({ mark, children }: { mark: string; children: string }) => (
  <View style={{ flexDirection: "row", gap: 12 }}><T v="strong" style={{ color: c.brand, minWidth: 14 }}>{mark}</T><T style={{ flex: 1 }}>{children}</T></View>
);

export function SurfaceView({ surface, onSay }: { surface: Surface; onSay?: (text: string) => void }) {
  const { catalogId, components } = surface.createSurface;
  if (surface.version !== "1.0" || catalogId !== "coco.app:companion/1") return null;
  const parts = new Map(components.map((p) => [p.id, p]));
  const draw = (id: string, depth = 0): ReactNode => {
    const p = parts.get(id);
    if (!p || depth > 6) return null;
    switch (p.component) {
      case "Column": return <View key={id} style={{ gap: 12 }}>{p.children.map((x: string) => draw(x, depth + 1))}</View>;
      case "Text": return <T key={id} v={p.variant === "title" ? "voice" : p.variant === "quiet" ? "soft" : "body"}>{p.text}</T>;
      case "Look": return (
        <View key={id} style={{ backgroundColor: c.card, borderRadius: 20, overflow: "hidden" }}>
          <View style={{ backgroundColor: c.night, padding: 20, gap: 6 }}>
            <T v="voice" style={{ color: c.onNight, fontSize: 24 }}>{p.title}</T>
            <T v="soft" style={{ color: c.onNightSoft }}>{p.why}</T>
          </View>
          <View style={{ padding: 20, gap: 10 }}>
            {p.steps.map((s: string, i: number) => <Line key={i} mark={String(i + 1)}>{s}</Line>)}
            <T v="soft">About {p.minutes} minute{p.minutes === 1 ? "" : "s"}</T>
          </View>
        </View>
      );
      case "Steps": return (
        <View key={id} style={{ backgroundColor: c.card, borderRadius: 20, padding: 20, gap: 10 }}>
          <T v="head">{p.title}</T>{p.steps.map((s: string, i: number) => <Line key={i} mark={String(i + 1)}>{s}</Line>)}
        </View>
      );
      case "BarberCard": return (
        <View key={id} style={{ backgroundColor: c.tint, borderRadius: 20, padding: 20, gap: 10 }}>
          <T v="head">Show this to your barber</T>
          {p.ask.map((s: string, i: number) => <T key={i} v="voice">{s}</T>)}
          {p.avoid.length ? <T v="soft">Please avoid: {p.avoid.join(", ").toLowerCase()}</T> : null}
        </View>
      );
      case "Choices": return onSay ? <Wrap key={id}>{p.options.map((o: any) => <Chip key={o.label} label={o.label} on={false} onPress={() => onSay(o.action?.event?.userMessage ?? o.label)} />)}</Wrap> : null;
      default: return null;
    }
  };
  return <>{draw("root")}</>;
}
