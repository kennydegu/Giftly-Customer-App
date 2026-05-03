import React from "react";
import { View, StyleSheet } from "react-native";
import { Colors } from "@/constants/colors";

interface Props {
  lat: number;
  lng: number;
  label?: string;
  height?: number;
}

export function LocationPreviewMap({ lat, lng, height = 200 }: Props) {
  // ~0.15deg viewport ≈ 10mi at mid latitudes
  const d = 0.15;
  const bbox = `${lng - d}%2C${lat - d}%2C${lng + d}%2C${lat + d}`;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat}%2C${lng}`;
  return (
    <View style={[styles.wrap, { height }]}>
      <iframe
        title="Location preview"
        src={src}
        style={{ border: 0, width: "100%", height: "100%", display: "block" }}
        loading="lazy"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: "100%",
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    marginBottom: 16,
  },
});
