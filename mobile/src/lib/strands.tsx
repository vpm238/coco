import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";
import type { Strand } from "./api";
import { HUE, strand } from "./strand";

export { HUE };

export function StrandArt({ strands, width, height, today }: { strands: Strand[]; width: number; height: number; today?: string }) {
  if (!width) return null;
  const shown = strands.slice(-240);
  const offset = strands.length - shown.length;
  return (
    <Svg width={width} height={height} accessibilityRole="image" accessibilityLabel={`A drawing of flowing hair with ${strands.length} strand${strands.length === 1 ? "" : "s"}, one for each day you were here`}>
      <Defs>
        {Object.entries(HUE).map(([k, hue]) => (
          <LinearGradient key={k} id={k} x1="0" y1="0" x2={width} y2="0" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={hue} stopOpacity={0.15} /><Stop offset="0.4" stopColor={hue} stopOpacity={0.85} /><Stop offset="1" stopColor={hue} />
          </LinearGradient>
        ))}
      </Defs>
      {shown.map((s, k) => {
        const p = strand(k + offset, width, height);
        const isToday = s.day === today;
        return <Path key={s.day} d={p.d} fill="none" strokeLinecap="round" stroke={`url(#${s.mood ?? "none"})`} strokeWidth={isToday ? 3.2 : strands.length < 8 ? p.width + 0.8 : p.width} />;
      })}
      {shown.map((s, k) => {
        if (s.day !== today) return null;
        const p = strand(k + offset, width, height);
        return <Circle key="tip" cx={p.xe} cy={p.ye} r={4.5} fill={HUE[s.mood ?? "none"]} />;
      })}
    </Svg>
  );
}
