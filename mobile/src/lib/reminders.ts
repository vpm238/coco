import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { Dose, Step } from "./api";

const TIMES = { morning: [8, 30], wash: [8, 30], evening: [20, 30] } as const;

if (Platform.OS !== "web") Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function askForReminders() {
  if (Platform.OS === "web") return;
  if (Platform.OS === "android") await Notifications.setNotificationChannelAsync("routine", { name: "Routine reminders", importance: Notifications.AndroidImportance.DEFAULT });
  await Notifications.requestPermissionsAsync();
}

let last = "";
/** Rebuilds on-device reminders so they always match the current routine. */
export async function syncReminders(routine: Step[], meds: Dose[]) {
  if (Platform.OS === "web") return;
  const ready = routine.filter((s) => s.state === "ready");
  const key = JSON.stringify([ready.map((s) => [s.sku, s.slot, s.weekdays]), meds.map((m) => [m.medId, m.slot])]);
  if (key === last || !(await Notifications.getPermissionsAsync()).granted) return;
  last = key;
  await Notifications.cancelAllScheduledNotificationsAsync();
  const { DAILY, WEEKLY } = Notifications.SchedulableTriggerInputTypes;
  await Notifications.scheduleNotificationAsync({
    content: { title: "A minute for you", body: "How are you arriving today?" },
    trigger: { type: DAILY, hour: 19, minute: 30, channelId: "routine" },
  });
  // Medication names stay off the lock screen.
  for (const slot of ["morning", "evening"] as const) if (meds.some((m) => m.slot === slot)) await Notifications.scheduleNotificationAsync({
    content: { title: slot === "morning" ? "Your morning" : "Your evening", body: "Something you take is due." },
    trigger: { type: DAILY, hour: TIMES[slot][0], minute: TIMES[slot][1], channelId: "routine" },
  });
  for (let day = 0; day < 7; day++) for (const slot of ["morning", "wash", "evening"] as const) {
    const names = ready.filter((s) => s.slot === slot && s.weekdays.includes(day)).map((s) => s.name);
    if (names.length) await Notifications.scheduleNotificationAsync({
      content: { title: slot === "wash" ? "Wash day" : `Your ${slot} routine`, body: names.join(", ") },
      trigger: { type: WEEKLY, weekday: day + 1, hour: TIMES[slot][0], minute: TIMES[slot][1], channelId: "routine" },
    });
  }
}
export async function clearReminders() {
  last = "";
  if (Platform.OS !== "web") await Notifications.cancelAllScheduledNotificationsAsync();
}
