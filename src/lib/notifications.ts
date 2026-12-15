import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { Platform } from "react-native";
import type { FieldApi } from "@/core/api";
import type { FieldTask } from "@/core/contracts";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

/** Channel id shared with the server's push messages (bff/src/field/push.ts). */
const CHANNEL = "stops";
let channelReady = false;

export async function setUpNotifications(): Promise<boolean> {
  if (Platform.OS === "android") {
    try {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: "Route changes",
        description: "New or changed stops on your route",
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#1F5FBF",
      });
      channelReady = true;
    } catch (e) {
      // Notifications are a nicety: a failure here must never stop the app.
      if (__DEV__) console.warn("notification channel not created:", (e as Error).message);
    }
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/**
 * Remote push needs an EAS project id and a development build (Expo Go on Android has no remote push
 * since SDK 53). Without them the app still tells the driver about new stops: a local notification when
 * a sync finds them.
 */
export async function registerForPush(api: FieldApi): Promise<"registered" | "unavailable"> {
  const projectId = Constants.easConfig?.projectId ?? (Constants.expoConfig?.extra?.eas?.projectId as string | undefined);
  if (!projectId || Constants.appOwnership === "expo") return "unavailable";
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.registerPushToken(data, Platform.OS === "ios" ? "ios" : "android");
    return "registered";
  } catch {
    return "unavailable";
  }
}

export async function notifyNewStops(tasks: FieldTask[]) {
  if (tasks.length === 0) return;
  const first = tasks[0]!;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: tasks.length === 1 ? "New stop on your route" : `${tasks.length} new stops on your route`,
      body: tasks.length === 1 ? `${first.kind === "pickup" ? "Pickup" : "Delivery"} in ${first.place} for ${first.customerName}` : "Open FieldGo to see them.",
      data: { taskId: first.id },
    },
    trigger: Platform.OS === "android" && channelReady ? { channelId: CHANNEL } : null,
  });
}
