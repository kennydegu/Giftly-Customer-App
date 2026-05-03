import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

const OCCASIONS = [
  { label: "Birthday", icon: "balloon-outline" as const, color: "#FF6B52" },
  { label: "Anniversary", icon: "heart-outline" as const, color: "#E91E63" },
  { label: "Congrats", icon: "star-outline" as const, color: "#F5A623" },
  { label: "Thank You", icon: "flower-outline" as const, color: "#4CAF50" },
  { label: "Just Because", icon: "sparkles-outline" as const, color: "#9C27B0" },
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
  description?: string;
  isFeatured?: boolean;
}

function RestaurantCard({ restaurant, onPress }: { restaurant: Restaurant; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.restaurantCard} onPress={onPress} activeOpacity={0.92}>
      <Image
        source={{ uri: restaurant.photos?.[0] || "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=400" }}
        style={styles.restaurantImage}
        resizeMode="cover"
      />
      <View style={styles.restaurantInfo}>
        <View style={styles.restaurantRow}>
          <Text style={styles.restaurantName} numberOfLines={1}>{restaurant.name}</Text>
          {restaurant.priceRange && (
            <Text style={styles.priceRange}>{restaurant.priceRange}</Text>
          )}
        </View>
        <Text style={styles.restaurantCuisine}>{restaurant.cuisineType || "Restaurant"}</Text>
        <View style={styles.restaurantMeta}>
          {restaurant.rating && (
            <View style={styles.ratingRow}>
              <Ionicons name="star" size={13} color={Colors.accent} />
              <Text style={styles.ratingText}>{restaurant.rating}</Text>
              {restaurant.reviewCount && (
                <Text style={styles.reviewCount}>({restaurant.reviewCount.toLocaleString()})</Text>
              )}
            </View>
          )}
          <Text style={styles.restaurantAddress} numberOfLines={1}>
            {restaurant.address}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const { user, apiGet, lastLocation } = useApp();
  const [refreshing, setRefreshing] = useState(false);

  const { data: featuredData, refetch: refetchFeatured, isLoading: loadingFeatured } = useQuery({
    queryKey: ["restaurants", "featured"],
    queryFn: () => apiGet("/restaurants/featured"),
  });

  const { data: allData, refetch: refetchAll, isLoading: loadingAll } = useQuery({
    queryKey: ["restaurants", "all"],
    queryFn: () => apiGet("/restaurants?limit=20"),
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([refetchFeatured(), refetchAll()]);
    setRefreshing(false);
  }, [refetchFeatured, refetchAll]);

  const featured: Restaurant[] = featuredData?.restaurants || [];
  const all: Restaurant[] = allData?.restaurants || [];

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingBottom: tabBarHeight + 24 }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
    >
      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 20 }]}>
        <View>
          <Text style={styles.greeting}>
            {user?.name ? `Hey, ${user.name.split(" ")[0]}` : "Hey there"}
          </Text>
          <Text style={styles.headerTitle}>What are you gifting today?</Text>
        </View>
        <TouchableOpacity onPress={() => router.push("/(tabs)/profile")} activeOpacity={0.8}>
          <View style={styles.avatarBg}>
            <Ionicons name="person" size={22} color={Colors.primary} />
          </View>
        </TouchableOpacity>
      </View>

      {/* Location Search Pill */}
      <TouchableOpacity
        style={styles.searchBar}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          router.push("/location-search");
        }}
        activeOpacity={0.9}
      >
        <Ionicons name="location-outline" size={20} color={Colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={styles.searchPlaceholder}>
            {lastLocation ? "Find restaurants" : "Search by city or ZIP..."}
          </Text>
          {lastLocation && (
            <Text style={styles.searchSubtitle} numberOfLines={1}>
              Showing near {lastLocation.label}
            </Text>
          )}
        </View>
        <Ionicons name="chevron-forward" size={18} color={Colors.light.textMuted} />
      </TouchableOpacity>

      {/* Occasions */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>What's the occasion?</Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.occasionScroll}
          style={styles.occasionScrollView}
        >
          {OCCASIONS.map((occ, idx) => (
            <TouchableOpacity
              key={occ.label}
              style={[styles.occasionPill, idx < OCCASIONS.length - 1 && styles.occasionPillSpacing]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                router.push({ pathname: "/(tabs)/search", params: { occasion: occ.label } });
              }}
              activeOpacity={0.85}
            >
              <View style={[styles.occasionIconBg, { backgroundColor: occ.color + "18" }]}>
                <Ionicons name={occ.icon} size={20} color={occ.color} />
              </View>
              <Text style={styles.occasionLabel}>{occ.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Featured Restaurants */}
      {(featured.length > 0 || loadingFeatured) && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Featured Restaurants</Text>
            <TouchableOpacity onPress={() => router.push("/(tabs)/search")}>
              <Text style={styles.seeAll}>See all</Text>
            </TouchableOpacity>
          </View>
          {loadingFeatured ? (
            <ActivityIndicator color={Colors.primary} style={{ padding: 20 }} />
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
              {featured.map((r) => (
                <TouchableOpacity
                  key={r.id}
                  style={styles.featuredCard}
                  onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: r.id } })}
                  activeOpacity={0.92}
                >
                  <Image
                    source={{ uri: r.photos?.[0] || "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=400" }}
                    style={styles.featuredImage}
                    resizeMode="cover"
                  />
                  <View style={styles.featuredBadge}>
                    <Ionicons name="ribbon" size={12} color="#fff" />
                    <Text style={styles.featuredBadgeText}>Featured</Text>
                  </View>
                  <View style={styles.featuredInfo}>
                    <Text style={styles.featuredName} numberOfLines={1}>{r.name}</Text>
                    <Text style={styles.featuredCuisine}>{r.cuisineType}</Text>
                    {r.rating && (
                      <View style={styles.ratingRow}>
                        <Ionicons name="star" size={12} color={Colors.accent} />
                        <Text style={styles.ratingText}>{r.rating}</Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>
      )}

      {/* Cover a Tab CTA */}
      <TouchableOpacity
        style={styles.tabCTA}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          router.push("/cover-tab");
        }}
        activeOpacity={0.92}
      >
        <View style={styles.tabCTAContent}>
          <View style={styles.tabCTAIconBg}>
            <Ionicons name="card" size={28} color={Colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.tabCTATitle}>Cover a Tab</Text>
            <Text style={styles.tabCTASubtitle}>Pay for someone's dinner while they're at the restaurant</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={Colors.primary} />
        </View>
      </TouchableOpacity>

      {/* All Restaurants */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>All Restaurants</Text>
        </View>
        {loadingAll ? (
          <ActivityIndicator color={Colors.primary} style={{ padding: 20 }} />
        ) : (
          <View style={styles.restaurantList}>
            {all.map((r) => (
              <RestaurantCard
                key={r.id}
                restaurant={r}
                onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: r.id } })}
              />
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  greeting: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textMuted,
    marginBottom: 4,
  },
  headerTitle: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    lineHeight: 32,
  },
  avatarBg: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: Colors.light.border,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.light.card,
    marginHorizontal: 20,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: Colors.light.border,
    marginBottom: 8,
  },
  searchPlaceholder: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  searchSubtitle: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  section: { marginTop: 28 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  seeAll: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  occasionScrollView: { flexGrow: 0 },
  occasionScroll: { paddingHorizontal: 20 },
  occasionPill: {
    alignItems: "center",
    gap: 8,
    width: 76,
  },
  occasionPillSpacing: {
    marginRight: 10,
  },
  occasionIconBg: {
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  occasionLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    textAlign: "center",
  },
  featuredCard: {
    width: 200,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: Colors.light.card,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
  featuredImage: { width: 200, height: 130 },
  featuredBadge: {
    position: "absolute",
    top: 12,
    left: 12,
    backgroundColor: Colors.primary,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 4,
  },
  featuredBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  featuredInfo: { padding: 14 },
  featuredName: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
    marginBottom: 2,
  },
  featuredCuisine: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginBottom: 8,
  },
  tabCTA: {
    marginHorizontal: 20,
    marginTop: 28,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: Colors.primary + "30",
    overflow: "hidden",
  },
  tabCTAContent: {
    flexDirection: "row",
    alignItems: "center",
    padding: 20,
    gap: 16,
  },
  tabCTAIconBg: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: Colors.primary + "15",
    alignItems: "center",
    justifyContent: "center",
  },
  tabCTATitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 4,
  },
  tabCTASubtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    lineHeight: 18,
  },
  restaurantList: {
    paddingHorizontal: 20,
    gap: 12,
  },
  restaurantCard: {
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
  restaurantImage: { width: "100%", aspectRatio: 16 / 9 },
  restaurantInfo: { padding: 16 },
  restaurantRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  restaurantName: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    flex: 1,
    marginRight: 8,
  },
  priceRange: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  restaurantCuisine: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginBottom: 8,
  },
  restaurantMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  ratingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  ratingText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  reviewCount: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  restaurantAddress: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    flex: 1,
  },
});
