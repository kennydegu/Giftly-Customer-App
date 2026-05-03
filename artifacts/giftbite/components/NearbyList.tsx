import React from "react";
import { View, Text, StyleSheet, Image, TouchableOpacity, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";

export interface NearbyRestaurant {
  id: string;
  name: string;
  address: string;
  city: string;
  state?: string | null;
  cuisineType?: string | null;
  photos?: string[];
  rating?: number | null;
  reviewCount?: number | null;
  priceRange?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  distanceMi?: number;
}

export function NearbyCard({
  r,
  highlighted,
  onPress,
}: {
  r: NearbyRestaurant;
  highlighted?: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[styles.card, highlighted && styles.cardHighlighted]}
      onPress={onPress}
      activeOpacity={0.92}
    >
      <Image
        source={{
          uri: r.photos?.[0] || "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=400",
        }}
        style={styles.image}
        resizeMode="cover"
      />
      <View style={styles.info}>
        <View style={styles.topRow}>
          <Text style={styles.name} numberOfLines={1}>
            {r.name}
          </Text>
          {r.priceRange && <Text style={styles.priceRange}>{r.priceRange}</Text>}
        </View>
        <Text style={styles.cuisine}>{r.cuisineType || "Restaurant"}</Text>
        <View style={styles.metaRow}>
          {r.rating != null && (
            <View style={styles.ratingRow}>
              <Ionicons name="star" size={13} color={Colors.accent} />
              <Text style={styles.ratingText}>{r.rating}</Text>
              {r.reviewCount ? (
                <Text style={styles.reviewCount}>({r.reviewCount.toLocaleString()})</Text>
              ) : null}
            </View>
          )}
          {r.distanceMi !== undefined && (
            <View style={styles.distanceRow}>
              <Ionicons name="navigate-outline" size={12} color={Colors.primary} />
              <Text style={styles.distanceText}>{r.distanceMi.toFixed(1)} mi away</Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

export function EmptyNearby({ label }: { label: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name="location-outline" size={48} color={Colors.light.textMuted} />
      <Text style={styles.emptyTitle}>No restaurants near {label}</Text>
      <Text style={styles.emptySub}>Try a different city or ZIP, or widen your search.</Text>
    </View>
  );
}

export function LoadingNearby() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={Colors.primary} />
      <Text style={styles.loadingText}>Searching nearby restaurants…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  cardHighlighted: {
    borderColor: Colors.primary,
    shadowColor: Colors.primary,
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  image: { width: 100, height: 100 },
  info: { flex: 1, padding: 12, justifyContent: "center" },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 2 },
  name: { fontSize: 16, fontFamily: "Inter_700Bold", color: Colors.light.text, flex: 1, marginRight: 8 },
  priceRange: { fontSize: 13, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
  cuisine: { fontSize: 13, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary, marginBottom: 8 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  ratingText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  reviewCount: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted },
  distanceRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  distanceText: { fontSize: 12, fontFamily: "Inter_600SemiBold", color: Colors.primary },
  empty: { alignItems: "center", padding: 40, gap: 8 },
  emptyTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold", color: Colors.light.text, textAlign: "center" },
  emptySub: { fontSize: 13, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary, textAlign: "center" },
  loading: { padding: 40, alignItems: "center", gap: 12 },
  loadingText: { fontSize: 13, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
});
