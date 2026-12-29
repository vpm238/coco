import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";
import type { Mood, Strand } from "./api";

/** Hair colours, one per kind of day. A rough day is as beautiful as a good one. */
export const HUE: Record<Mood | "none", string> = { good: "#F0A36B", okay: "#E9CDA6", tender: "#E58A9B", rough: "#A98BE0", none: "#B79FB4" };

/** A steady pseudo-random number, so a strand never moves once it is drawn. */
const noise = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

/** One lock of hair: strands share a flow and each finds its own line in it. */
function strand(i: number, w: number, h: number) {
  const t = (0.5 + i * 0.618034) % 1;
  const j = (k: number, amount: number) => (noise(i, k) - 0.5) * amount;
  // The lock falls, turns over itself in a long soft twist, and lifts to a loose tip.
  const y0 = h * (0.04 + 0.5 * t) + j(1, h * 0.05);
  const x1 = w * (0.34 + 0.16 * t), y1 = h * (0.4 + 0.3 * t);
  const x2 = w * (0.74 + 0.04 * t), y2 = h * (0.86 - 0.34 * t) + j(4, h * 0.05);
  const xe = w * (1.0 - 0.15 * t) + j(2, w * 0.12), ye = h * (0.5 - 0.38 * t) + j(3, h * 0.14);
  const slope = h * 0.17;
  const d = `M ${-10} ${y0} C ${w * 0.16} ${y0 - h * 0.05}, ${x1 - w * 0.13} ${y1 - slope}, ${x1} ${y1}`
    + ` C ${x1 + w * 0.13} ${y1 + slope}, ${x2 - w * 0.13} ${y2 + h * 0.05}, ${x2} ${y2}`
    + ` C ${x2 + w * 0.13} ${y2 - h * 0.05}, ${xe + w * 0.06} ${ye + h * 0.14}, ${xe} ${ye}`;
  return { d, xe, ye, width: 1 + noise(i, 5) * 1.5 };
}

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
