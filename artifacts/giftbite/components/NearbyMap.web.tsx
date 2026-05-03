import React, { forwardRef, useImperativeHandle } from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import type { NearbyRestaurant } from "./NearbyList";

export interface NearbyMapHandle {
  focusOn: (lat: number, lng: number, zoom?: number) => void;
}

interface Props {
  centerLat: number;
  centerLng: number;
  centerLabel: string;
  restaurants: NearbyRestaurant[];
  highlightedId: string | null;
  onMarkerPress: (id: string) => void;
}

export const NearbyMap = forwardRef<NearbyMapHandle, Props>(function NearbyMapWeb(_, ref) {
  useImperativeHandle(ref, () => ({ focusOn: () => {} }));
  return (
    <View style={styles.banner}>
      <Ionicons name="map-outline" size={18} color={Colors.light.textSecondary} />
      <Text style={styles.bannerText}>Map view is available in the mobile app.</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 16,
    backgroundColor: Colors.light.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  bannerText: { fontSize: 13, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
});
