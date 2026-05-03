import { useContext } from "react";
import { BottomTabBarHeightContext } from "@react-navigation/bottom-tabs";

export function useTabBarHeight(fallback: number = 0): number {
  const height = useContext(BottomTabBarHeightContext);
  return height ?? fallback;
}
