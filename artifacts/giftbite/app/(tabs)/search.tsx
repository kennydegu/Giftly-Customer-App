import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Platform,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

const CUISINES = ["All", "American", "Japanese", "Italian", "Mexican", "Indian", "French", "Chinese", "Thai"];

interface Restaurant {
  id: string;
  name: string;
  address: string;
  city: string;
  cuisineType?: string;
  photos?: string[];
  rating?: number;
  reviewCount?: number;
  priceRange?: string;
}

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const { apiGet } = useApp();
  const params = useLocalSearchParams();
  const [search, setSearch] = useState("");
  const [selectedCuisine, setSelectedCuisine] = useState("All");

  const queryStr = search || (selectedCuisine !== "All" ? selectedCuisine : "");

  const { data, isLoading } = useQuery({
    queryKey: ["restaurants", "search", queryStr, selectedCuisine],
    queryFn: () => {
      const params: Record<string, string> = {};
      if (search) params.q = search;
      if (selectedCuisine !== "All") params.cuisine = selectedCuisine;
      const qs = new URLSearchParams(params).toString();
      return apiGet(`/restaurants${qs ? "?" + qs : ""}`);
    },
  });

  const restaurants: Restaurant[] = data?.restaurants || [];

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 16 }]}>
        <Text style={styles.headerTitle}>Browse Restaurants</Text>
        <View style={styles.searchWrapper}>
          <Ionicons name="search" size={18} color={Colors.light.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Search restaurants, dishes..."
            placeholderTextColor={Colors.light.textMuted}
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch("")}>
              <Ionicons name="close-circle" size={18} color={Colors.light.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        {/* Cuisine filters */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
        >
          {CUISINES.map((c) => (
            <TouchableOpacity
              key={c}
              style={[styles.filterPill, selectedCuisine === c && styles.filterPillActive]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setSelectedCuisine(c);
              }}
            >
              <Text style={[styles.filterText, selectedCuisine === c && styles.filterTextActive]}>
                {c}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Results */}
      <ScrollView
        style={styles.results}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: tabBarHeight + 24, gap: 12 }}
        showsVerticalScrollIndicator={false}
      >
        {isLoading ? (
          <ActivityIndicator color={Colors.primary} style={{ marginTop: 60 }} />
        ) : restaurants.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="restaurant-outline" size={48} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>No restaurants found</Text>
            <Text style={styles.emptySubtitle}>Try a different search or filter</Text>
          </View>
        ) : (
          <>
            <Text style={styles.resultCount}>{restaurants.length} restaurant{restaurants.length !== 1 ? "s" : ""}</Text>
            {restaurants.map((r) => (
              <TouchableOpacity
                key={r.id}
                style={styles.card}
                onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: r.id } })}
                activeOpacity={0.92}
              >
                <Image
                  source={{ uri: r.photos?.[0] || "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=400" }}
                  style={styles.cardImage}
                  resizeMode="cover"
                />
                <View style={styles.cardInfo}>
                  <View style={styles.cardTopRow}>
                    <Text style={styles.cardName} numberOfLines={1}>{r.name}</Text>
                    {r.priceRange && <Text style={styles.priceRange}>{r.priceRange}</Text>}
                  </View>
                  <Text style={styles.cardCuisine}>{r.cuisineType || "Restaurant"}</Text>
                  <View style={styles.cardMeta}>
                    {r.rating && (
                      <View style={styles.ratingRow}>
                        <Ionicons name="star" size={13} color={Colors.accent} />
                        <Text style={styles.ratingText}>{r.rating}</Text>
                        {r.reviewCount && (
                          <Text style={styles.reviewCount}>({r.reviewCount.toLocaleString()})</Text>
                        )}
                      </View>
                    )}
                    <Text style={styles.address} numberOfLines={1}>{r.address}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.giftBtn}
                    onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: r.id } })}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="gift-outline" size={16} color={Colors.primary} />
                    <Text style={styles.giftBtnText}>Send a Gift</Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  header: {
    backgroundColor: Colors.light.background,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 16,
  },
  searchWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    height: 48,
    gap: 8,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.text,
  },
  filters: { gap: 8, paddingBottom: 4 },
  filterPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  filterPillActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  filterTextActive: { color: "#fff" },
  results: { flex: 1 },
  resultCount: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textMuted,
    marginTop: 16,
  },
  emptyState: { alignItems: "center", paddingTop: 80, gap: 12 },
  emptyTitle: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  emptySubtitle: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  card: {
    backgroundColor: Colors.light.card,
    borderRadius: 20,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  cardImage: { width: "100%", height: 140 },
  cardInfo: { padding: 16 },
  cardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  cardName: { fontSize: 17, fontFamily: "Inter_700Bold", color: Colors.light.text, flex: 1, marginRight: 8 },
  priceRange: { fontSize: 14, fontFamily: "Inter_500Medium", color: Colors.light.textSecondary },
  cardCuisine: { fontSize: 13, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary, marginBottom: 8 },
  cardMeta: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  ratingText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  reviewCount: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted },
  address: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, flex: 1 },
  giftBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.primary + "40",
    alignSelf: "flex-start",
  },
  giftBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: Colors.primary },
});
