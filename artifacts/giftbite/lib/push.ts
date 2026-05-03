import { Platform } from "react-native";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";

export async function registerForPushNotificationsAsync(): Promise<string | null> {
  if (Platform.OS === "web") {
    return null;
  }
  if (!Device.isDevice) {
    // Push notifications don't work on simulators / emulators; skip silently.
    return null;
  }

  try {
    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      return null;
    }

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "default",
        importance: Notifications.AndroidImportance.DEFAULT,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#E8442A",
      });
    }

    interface EasExtra {
      eas?: { projectId?: string };
    }
    interface ConstantsWithEas {
      easConfig?: { projectId?: string };
    }
    const easExtra = Constants.expoConfig?.extra as EasExtra | undefined;
    const easConfig = (Constants as unknown as ConstantsWithEas).easConfig;
    const projectId = easExtra?.eas?.projectId || easConfig?.projectId;

    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    return tokenResponse.data || null;
  } catch (e) {
    // Never crash the app over notifications.
    console.warn("[push] registerForPushNotifications failed", e);
    return null;
  }
}
