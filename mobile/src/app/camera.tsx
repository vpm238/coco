import { CameraView, useCameraPermissions, type CameraType } from "expo-camera";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Image, Linking, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, localDay } from "../lib/api";
import { Button, c, Chip, input, ErrorNote, Screen, T, Wrap } from "../lib/ui";

const SYMPTOMS = [["itching", "Itching"], ["flaking", "Flaking"], ["pain", "Pain"], ["sores", "Sores"], ["sudden_shedding", "Sudden shedding"], ["bald_patches", "Bald patches"]] as const;

export default function Camera() {
  const insets = useSafeAreaInsets();
  const [permission, request] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>("front");
  const [ready, setReady] = useState(false);
  const [photo, setPhoto] = useState<{ uri: string; base64: string } | null>(null);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));

  async function snap() {
    setBusy(true); setError(null);
    try {
      const shot = await camera.current!.takePictureAsync({ quality: 0.9 });
      const context = ImageManipulator.manipulate(shot.uri);
      context.resize(shot.width > shot.height ? { width: 1280 } : { height: 1280 });
      const out = await (await context.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
      setPhoto({ uri: out.uri, base64: out.base64!.replace(/^data:[^,]+,/, "") });
    } catch { setError("The photo didn't save. Please try again."); }
    setBusy(false);
  }
  async function send() {
    setBusy(true); setError(null);
    try { await api("POST", "/me/checkins", { day: localDay(), photo: photo!.base64, symptoms, note }); close(); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }

  if (!permission) return null;
  if (!permission.granted) return (
    <Screen>
      <T v="title">Camera access</T>
      <T>Photos are only taken when you press the button, and you can delete them all at any time.</T>
      <Button label={permission.canAskAgain ? "Allow camera" : "Open settings"} onPress={permission.canAskAgain ? request : () => void Linking.openSettings()} />
      <Button kind="quiet" label="Not now" onPress={close} />
    </Screen>
  );
  if (photo) return (
    <Screen>
      <T v="title">Anything to add?</T>
      <Image accessibilityLabel="Today's photo" source={{ uri: photo.uri }} style={{ width: "100%", height: 300, borderRadius: 16, backgroundColor: c.tint }} />
      <T v="head">Noticed any of these?</T>
      <Wrap>{SYMPTOMS.map(([id, label]) => <Chip key={id} label={label} on={symptoms.includes(id)} onPress={() => setSymptoms((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))} />)}</Wrap>
      <TextInput accessibilityLabel="Note" value={note} onChangeText={setNote} multiline maxLength={500} placeholder="Anything on your mind? (optional)" placeholderTextColor={c.soft}
        style={[input, { minHeight: 80, paddingVertical: 14, textAlignVertical: "top" }]} />
      <ErrorNote text={error} />
      <Button label="Send" busy={busy} onPress={send} />
      <Button kind="quiet" label="Retake" disabled={busy} onPress={() => { setPhoto(null); setReady(false); }} />
    </Screen>
  );
  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing={facing} onCameraReady={() => setReady(true)} onMountError={() => setError("The camera couldn't start.")} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
        <View style={{ width: "72%", maxWidth: 340, aspectRatio: 0.8, borderRadius: 999, borderWidth: 2, borderColor: "rgba(255,255,255,0.75)" }} />
      </View>
      <View style={{ position: "absolute", top: insets.top + 16, left: 20, right: 20, gap: 10 }}>
        <T style={{ color: "#fff", textAlign: "center", textShadowColor: "#000", textShadowRadius: 6 }}>Parting or hairline in the oval. No need to look at the rest.</T>
        <ErrorNote text={error} />
      </View>
      <View style={{ position: "absolute", bottom: insets.bottom + 28, left: 24, right: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Pressable accessibilityRole="button" onPress={close} style={{ width: 72, minHeight: 44, justifyContent: "center" }}><T style={{ color: "#fff" }}>Cancel</T></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Take photo" disabled={!ready || busy} onPress={snap}
          style={{ width: 76, height: 76, borderRadius: 38, borderWidth: 5, borderColor: "#fff", backgroundColor: busy || !ready ? "#777" : "rgba(255,255,255,0.35)" }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Switch camera" onPress={() => setFacing(facing === "front" ? "back" : "front")} style={{ width: 72, minHeight: 44, justifyContent: "center", alignItems: "flex-end" }}><T style={{ color: "#fff" }}>Flip</T></Pressable>
      </View>
    </View>
  );
}
