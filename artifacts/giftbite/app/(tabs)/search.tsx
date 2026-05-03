import React, { useState } from "react";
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
import { useTabBarHeight } from "@/hooks/useTabBarHeight";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp, BrowseSortKey } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

const CUISINES = ["All", "American", "Japanese", "Italian", "Mexican", "Indian", "French", "Chinese", "Thai"];
const PRICE_TIERS = ["$", "$$", "$$$", "$$$$"];
const RATING_OPTIONS = [3.0, 3.5, 4.0, 4.5];

type SortKey = BrowseSortKey;
const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "default", label: "Default" },
  { key: "rating", label: "Highest Rated" },
  { key: "priceAsc", label: "Price: Low to High" },
  { key: "priceDesc", label: "Price: High to Low" },
];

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
  const tabBarHeight = useTabBarHeight();
  const { apiGet, browseFilters, setBrowseFilters, resetBrowseFilters } = useApp();
  const params = useLocalSearchParams();
  const [search, setSearch] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const selectedCuisine = browseFilters.cuisine;
  const selectedPrices = browseFilters.prices;
  const minRating = browseFilters.minRating;
  const sortBy = browseFilters.sortBy;

  const setSelectedCuisine = (cuisine: string) =>
    setBrowseFilters((prev) => ({ ...prev, cuisine }));

  const activeFilterCount =
    selectedPrices.length + (minRating !== null ? 1 : 0) + (sortBy !== "default" ? 1 : 0);

  const queryStr = search || (selectedCuisine !== "All" ? selectedCuisine : "");

  const { data, isLoading } = useQuery({
    queryKey: ["restaurants", "search", queryStr, selectedCuisine],
    queryFn: () => {
      const qParams: Record<string, string> = {};
      if (search) qParams.q = search;
      if (selectedCuisine !== "All") qParams.cuisine = selectedCuisine;
      const qs = new URLSearchParams(qParams).toString();
      return apiGet(`/restaurants${qs ? "?" + qs : ""}`);
    },
  });

  const allRestaurants: Restaurant[] = data?.restaurants || [];

  // Client-side price & rating filter
  const filtered = allRestaurants.filter((r) => {
    if (selectedPrices.length > 0) {
      if (!r.priceRange || !selectedPrices.includes(r.priceRange)) return false;
    }
    if (minRating !== null) {
      if (r.rating === undefined || r.rating < minRating) return false;
    }
    return true;
  });

  // Client-side sort (applied after filters)
  const restaurants = (() => {
    if (sortBy === "default") return filtered;
    const sorted = [...filtered];
    if (sortBy === "rating") {
      sorted.sort((a, b) => (b.rating ?? -Infinity) - (a.rating ?? -Infinity));
    } else if (sortBy === "priceAsc") {
      sorted.sort(
        (a, b) =>
          (a.priceRange ? a.priceRange.length : Infinity) -
          (b.priceRange ? b.priceRange.length : Infinity)
      );
    } else if (sortBy === "priceDesc") {
      sorted.sort(
        (a, b) =>
          (b.priceRange ? b.priceRange.length : -Infinity) -
          (a.priceRange ? a.priceRange.length : -Infinity)
      );
    }
    return sorted;
  })();

  const togglePrice = (tier: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setBrowseFilters((prev) => ({
      ...prev,
      prices: prev.prices.includes(tier)
        ? prev.prices.filter((p) => p !== tier)
        : [...prev.prices, tier],
    }));
  };

  const selectRating = (rating: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setBrowseFilters((prev) => ({
      ...prev,
      minRating: prev.minRating === rating ? null : rating,
    }));
  };

  const selectSort = (key: SortKey) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setBrowseFilters((prev) => ({ ...prev, sortBy: key }));
  };

  const clearFilters = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    resetBrowseFilters();
  };

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 16 }]}>
        <Text style={styles.headerTitle}>Browse Restaurants</Text>

        {/* Search bar */}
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

        {/* Cuisine pills + Filters button */}
        <View style={styles.filterRow}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cuisineScroll}
            style={styles.cuisineScrollView}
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

          {/* Filters toggle button */}
          <TouchableOpacity
            style={[styles.filtersBtn, activeFilterCount > 0 && styles.filtersBtnActive]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setShowFilters((v) => !v);
            }}
            activeOpacity={0.8}
          >
            <Ionicons
              name="options-outline"
              size={16}
              color={activeFilterCount > 0 ? "#fff" : Colors.light.textSecondary}
            />
            {activeFilterCount > 0 ? (
              <Text style={styles.filtersBtnTextActive}>
                Filters · {activeFilterCount}
              </Text>
            ) : (
              <Text style={styles.filtersBtnText}>Filters</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Expandable filter panel */}
        {showFilters && (
          <View style={styles.filterPanel}>
            {/* Price tier row */}
            <View style={styles.filterGroup}>
              <Text style={styles.filterGroupLabel}>Price</Text>
              <View style={styles.filterChips}>
                {PRICE_TIERS.map((tier) => {
                  const active = selectedPrices.includes(tier);
                  return (
                    <TouchableOpacity
                      key={tier}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => togglePrice(tier)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {tier}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Rating row */}
            <View style={styles.filterGroup}>
              <Text style={styles.filterGroupLabel}>Min. Rating</Text>
              <View style={styles.filterChips}>
                {RATING_OPTIONS.map((r) => {
                  const active = minRating === r;
                  return (
                    <TouchableOpacity
                      key={r}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => selectRating(r)}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="star"
                        size={11}
                        color={active ? "#fff" : Colors.accent}
                        style={{ marginRight: 2 }}
                      />
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {r.toFixed(1)}+
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Sort row */}
            <View style={styles.filterGroup}>
              <Text style={styles.filterGroupLabel}>Sort by</Text>
              <View style={styles.filterChips}>
                {SORT_OPTIONS.map((opt) => {
                  const active = sortBy === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => selectSort(opt.key)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Clear all */}
            {activeFilterCount > 0 && (
              <TouchableOpacity onPress={clearFilters} style={styles.clearBtn}>
                <Text style={styles.clearBtnText}>Clear all filters</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {/* Results */}
      <ScrollView
        style={styles.results}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: tabBarHeight + (Platform.OS === "web" ? 34 : 24), gap: 12 }}
        showsVerticalScrollIndicator={false}
      >
        {isLoading ? (
          <ActivityIndicator color={Colors.primary} style={{ marginTop: 60 }} />
        ) : restaurants.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="restaurant-outline" size={48} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>No restaurants found</Text>
            <Text style={styles.emptySubtitle}>
              {activeFilterCount > 0
                ? "Try adjusting your filters"
                : "Try a different search or filter"}
            </Text>
            {activeFilterCount > 0 && (
              <TouchableOpacity style={styles.clearBtnInline} onPress={clearFilters}>
                <Text style={styles.clearBtnText}>Clear filters</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <>
            <Text style={styles.resultCount}>
              {restaurants.length} restaurant{restaurants.length !== 1 ? "s" : ""}
              {activeFilterCount > 0 ? ` (filtered)` : ""}
            </Text>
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
  filterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  cuisineScrollView: {
    flex: 1,
  },
  cuisineScroll: { gap: 8, paddingBottom: 4 },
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
  filtersBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
    flexShrink: 0,
  },
  filtersBtnActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filtersBtnText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  filtersBtnTextActive: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  filterPanel: {
    marginTop: 14,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 16,
    gap: 14,
  },
  filterGroup: {
    gap: 10,
  },
  filterGroupLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  filterChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  chipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  chipText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
  },
  chipTextActive: { color: "#fff" },
  clearBtn: {
    alignSelf: "flex-start",
    paddingVertical: 4,
  },
  clearBtnInline: {
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  clearBtnText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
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
  cardImage: { width: "100%", aspectRatio: 16 / 9 },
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
