import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { api, localDay, niceDay, type CheckIn, type Strand, type Today } from "../../lib/api";
import { StrandArt } from "../../lib/strands";
import { Button, c, ErrorNote, Photo, Screen, T } from "../../lib/ui";

export default function Story() {
  const { width } = useWindowDimensions();
  const [strands, setStrands] = useState<Strand[]>([]);
  const [list, setList] = useState<CheckIn[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    Promise.all([api<CheckIn[]>("GET", "/me/checkins"), api<Today>("GET", `/me/today?day=${localDay()}`)]).then(([l, t]) => {
      setList(l.filter((x) => x.assessment?.photoUsable)); setStrands(t.strands); setError(null);
    }, (e) => setError(e.message));
    return () => setOpen(false); // photos are covered again whenever you leave
  }, []));
  const first = list?.at(-1); const latest = list?.[0];
  const apart = first && latest ? Math.round((Date.parse(latest.day) - Date.parse(first.day)) / 86_400_000) : 0;
  const w = Math.min(width, 560) - 40;
  return (
    <Screen>
      <T v="title">Your story</T>
      <ErrorNote text={error} />
      <View style={{ backgroundColor: c.night, borderRadius: 24, overflow: "hidden" }}>
        <StrandArt strands={strands} width={w} height={210} />
        <View style={{ padding: 20, paddingTop: 0 }}><T v="voice" style={{ color: c.onNight }}>{strands.length ? `${strands.length} day${strands.length > 1 ? "s" : ""} of showing up for yourself` : "It begins with one"}</T></View>
      </View>
      <T v="head">Photos</T>
      {!list ? null : !list.length ? <T v="soft">When you take photos, they wait here, covered, until you want to see them.</T>
        : !open ? <>
          <T v="soft">{list.length} photo{list.length > 1 ? "s" : ""}, covered. {apart >= 28 ? `Your first and latest are ${apart} days apart, enough to compare fairly.` : "It takes about a month before two photos can be compared fairly."}</T>
          <Button kind="quiet" label="Uncover" onPress={() => setOpen(true)} />
        </> : <>
          {apart >= 28 ? (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", gap: 10 }}>
                {[first!, latest!].map((x) => <View key={x.id} style={{ flex: 1, gap: 6 }}><Photo id={x.id} label={`Photo from ${niceDay(x.day)}`} style={{ width: "100%", aspectRatio: 0.8, borderRadius: 16 }} /><T v="soft">{niceDay(x.day)}</T></View>)}
              </View>
              <T v="soft">Light, angle and wet hair change more than a month does.</T>
            </View>
          ) : null}
          {list.map((x) => (
            <View key={x.id} style={{ flexDirection: "row", gap: 14 }}>
              <Photo id={x.id} label={`Photo from ${niceDay(x.day)}`} style={{ width: 72, height: 90, borderRadius: 14 }} />
              <View style={{ flex: 1 }}><T v="strong">{niceDay(x.day)}</T><T v="soft">{x.assessment!.observations.join(". ")}</T></View>
            </View>
          ))}
          <Button kind="quiet" label="Cover them again" onPress={() => setOpen(false)} />
        </>}
    </Screen>
  );
}
