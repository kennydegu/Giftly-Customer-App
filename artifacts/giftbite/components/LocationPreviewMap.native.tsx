import React from "react";
import { View, StyleSheet, Platform } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT } from "react-native-maps";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";

interface Props {
  lat: number;
  lng: number;
  label?: string;
  height?: number;
}

export function LocationPreviewMap({ lat, lng, label, height = 200 }: Props) {
  return (
    <View style={[styles.wrap, { height }]}>
      <MapView
        provider={PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        region={{
          latitude: lat,
          longitude: lng,
          latitudeDelta: 0.15,
          longitudeDelta: 0.15,
        }}
        pointerEvents="none"
        showsCompass={false}
        toolbarEnabled={false}
      >
        <Marker
          coordinate={{ latitude: lat, longitude: lng }}
          title={label}
          pinColor={Platform.OS === "ios" ? "#E8442A" : undefined}
        >
          <View style={styles.pin}>
            <Ionicons name="location" size={28} color={Colors.primary} />
          </View>
        </Marker>
      </MapView>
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
  pin: { alignItems: "center", justifyContent: "center" },
});
