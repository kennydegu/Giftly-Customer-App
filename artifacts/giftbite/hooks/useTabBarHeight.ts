import { useContext } from "react";
import { Platform } from "react-native";
import { BottomTabBarHeightContext } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function useTabBarHeight(fallback?: number): number {
  const height = useContext(BottomTabBarHeightContext);
  const insets = useSafeAreaInsets();
  if (height != null) return height;
  if (fallback != null) return fallback;
  if (Platform.OS === "web") return 84;
  return insets.bottom + 49;
}
