import React, { forwardRef, useImperativeHandle, useRef } from "react";
import { View, StyleSheet, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import MapView, { Marker, PROVIDER_DEFAULT } from "react-native-maps";
import { Colors } from "@/constants/colors";
import type { NearbyRestaurant } from "./NearbyList";

// 25 miles ~ 0.72 deg latitude
const DEFAULT_LAT_DELTA = 0.72;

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

export const NearbyMap = forwardRef<NearbyMapHandle, Props>(function NearbyMap(
  { centerLat, centerLng, centerLabel, restaurants, highlightedId, onMarkerPress },
  ref,
) {
  const mapRef = useRef<MapView | null>(null);
  useImperativeHandle(ref, () => ({
    focusOn: (lat, lng, zoom = 0.05) => {
      mapRef.current?.animateToRegion(
        { latitude: lat, longitude: lng, latitudeDelta: zoom, longitudeDelta: zoom },
        400,
      );
    },
  }));

  return (
    <View style={styles.wrap}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        initialRegion={{
          latitude: centerLat,
          longitude: centerLng,
          latitudeDelta: DEFAULT_LAT_DELTA,
          longitudeDelta: DEFAULT_LAT_DELTA,
        }}
        showsCompass={false}
        toolbarEnabled={false}
      >
        <Marker
          coordinate={{ latitude: centerLat, longitude: centerLng }}
          title={centerLabel}
          pinColor={Platform.OS === "ios" ? "#1976D2" : undefined}
        >
          <View style={styles.centerPin}>
            <Ionicons name="location" size={28} color="#1976D2" />
          </View>
        </Marker>
        {restaurants.map((r) =>
          r.latitude != null && r.longitude != null ? (
            <Marker
              key={r.id}
              coordinate={{ latitude: r.latitude, longitude: r.longitude }}
              title={r.name}
              description={r.cuisineType || undefined}
              onPress={() => onMarkerPress(r.id)}
            >
              <View
                style={[styles.restPin, highlightedId === r.id && styles.restPinHighlighted]}
              >
                <Ionicons name="restaurant" size={14} color="#fff" />
              </View>
            </Marker>
          ) : null,
        )}
      </MapView>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { height: 240, backgroundColor: Colors.light.surface },
  centerPin: { alignItems: "center", justifyContent: "center" },
  restPin: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#fff",
  },
  restPinHighlighted: { backgroundColor: Colors.accent, transform: [{ scale: 1.2 }] },
});
