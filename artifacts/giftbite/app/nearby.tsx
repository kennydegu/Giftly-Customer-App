import React, { useRef, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Platform } from "react-native";
import { router, useLocalSearchParams, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import { NearbyCard, EmptyNearby, LoadingNearby, NearbyRestaurant } from "@/components/NearbyList";
import { NearbyMap, NearbyMapHandle } from "@/components/NearbyMap";

const DEFAULT_RADIUS = 25;

export default function NearbyScreen() {
  const insets = useSafeAreaInsets();
  const { apiGet } = useApp();
  const params = useLocalSearchParams<{ lat?: string; lng?: string; label?: string; query?: string }>();
  const lat = Number(params.lat);
  const lng = Number(params.lng);
  const label = params.label ? String(params.label) : "your location";
  const queryStr = params.query ? String(params.query) : "";

  const mapRef = useRef<NearbyMapHandle | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["nearby", lat, lng, DEFAULT_RADIUS],
    queryFn: () => apiGet(`/restaurants/nearby?lat=${lat}&lng=${lng}&radius=${DEFAULT_RADIUS}`),
    enabled: isFinite(lat) && isFinite(lng),
  });

  const restaurants: NearbyRestaurant[] = data?.restaurants || [];

  const onCardPress = (r: NearbyRestaurant) => {
    // On web there is no map, so always navigate on first tap.
    if (Platform.OS === "web") {
      router.push({ pathname: "/restaurant/[id]", params: { id: r.id } });
      return;
    }
    if (highlightedId === r.id) {
      router.push({ pathname: "/restaurant/[id]", params: { id: r.id } });
    } else if (r.latitude != null && r.longitude != null) {
      setHighlightedId(r.id);
      mapRef.current?.focusOn(r.latitude, r.longitude);
    } else {
      router.push({ pathname: "/restaurant/[id]", params: { id: r.id } });
    }
  };

  const onChangeLocation = () => {
    router.replace({ pathname: "/location-search", params: { prefill: queryStr } });
  };

  if (!isFinite(lat) || !isFinite(lng)) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + 20, alignItems: "center" }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Text style={styles.errorText}>Missing location. Please search again.</Text>
        <TouchableOpacity style={styles.cta} onPress={() => router.replace("/location-search")}>
          <Text style={styles.ctaText}>Search a location</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text style={styles.headerLabel}>Showing near</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {label}
          </Text>
        </View>
        <TouchableOpacity onPress={onChangeLocation} style={styles.changeBtn} activeOpacity={0.85}>
          <Ionicons name="swap-horizontal" size={14} color={Colors.primary} />
          <Text style={styles.changeBtnText}>Change</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        showsVerticalScrollIndicator={false}
      >
        <NearbyMap
          ref={mapRef}
          centerLat={lat}
          centerLng={lng}
          centerLabel={label}
          restaurants={restaurants}
          highlightedId={highlightedId}
          onMarkerPress={setHighlightedId}
        />

        <View style={styles.summaryRow}>
          <Text style={styles.summaryText}>
            {isLoading
              ? "Loading…"
              : `${restaurants.length} restaurant${restaurants.length !== 1 ? "s" : ""} within ${DEFAULT_RADIUS} mi`}
          </Text>
        </View>

        {isLoading ? (
          <LoadingNearby />
        ) : restaurants.length === 0 ? (
          <EmptyNearby label={label} />
        ) : (
          restaurants.map((r) => (
            <NearbyCard
              key={r.id}
              r={r}
              highlighted={highlightedId === r.id}
              onPress={() => onCardPress(r)}
            />
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    backgroundColor: Colors.light.background,
  },
  iconBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headerLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  headerTitle: { fontSize: 15, fontFamily: "Inter_700Bold", color: Colors.light.text, marginTop: 2 },
  changeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: Colors.primary + "15",
    borderRadius: 16,
  },
  changeBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold", color: Colors.primary },
  summaryRow: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  summaryText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: Colors.light.textSecondary },
  errorText: { fontSize: 14, color: Colors.light.text, marginTop: 40 },
  cta: {
    marginTop: 20,
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: Colors.primary,
    borderRadius: 12,
  },
  ctaText: { color: "#fff", fontFamily: "Inter_600SemiBold" },
});
