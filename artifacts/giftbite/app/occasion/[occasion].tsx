import React, { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import { getOccasion } from "@/constants/occasions";

interface OccasionItem {
  id: string;
  name: string;
  description?: string | null;
  price: number;
  photo?: string | null;
  category: string;
  dietaryTags: string[];
  isPopular?: boolean | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisineType?: string | null;
    rating?: number | null;
    priceRange?: string | null;
    photos: string[];
  };
}

interface OccasionRestaurant {
  id: string;
  name: string;
  address: string;
  city: string;
  cuisineType?: string | null;
  photos: string[];
  rating?: number | null;
  reviewCount?: number | null;
  priceRange?: string | null;
  distanceMi?: number;
}

export default function OccasionScreen() {
  const insets = useSafeAreaInsets();
  const { apiGet, lastLocation, token } = useApp();
  const params = useLocalSearchParams<{ occasion: string }>();
  const slug = String(params.occasion || "").toLowerCase();
  const occasion = getOccasion(slug);
  const [refreshing, setRefreshing] = useState(false);

  const queryParams = new URLSearchParams();
  if (lastLocation) {
    queryParams.set("lat", String(lastLocation.lat));
    queryParams.set("lng", String(lastLocation.lng));
  }
  const qs = queryParams.toString();

  const { data, isLoading, refetch, error } = useQuery({
    queryKey: ["occasion", slug, lastLocation?.lat, lastLocation?.lng, token],
    enabled: !!occasion && !!token,
    retry: false,
    queryFn: () =>
      apiGet(`/occasions/${encodeURIComponent(slug)}/recommendations${qs ? "?" + qs : ""}`),
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  }, [refetch]);

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 12);

  if (!occasion) {
    return (
      <View style={[styles.container, styles.centered, { paddingTop: topPad + 40 }]}>
        <Ionicons name="alert-circle-outline" size={48} color={Colors.light.textMuted} />
        <Text style={styles.emptyTitle}>Unknown occasion</Text>
        <TouchableOpacity style={styles.primaryBtn} onPress={() => router.back()}>
          <Text style={styles.primaryBtnText}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const items: OccasionItem[] = data?.items || [];
  const restaurants: OccasionRestaurant[] = data?.restaurants || [];
  const tint = occasion.color;
  const tintBg = tint + "18";

  return (
    <View style={styles.container}>
      {/* Themed header */}
      <View style={[styles.headerBg, { backgroundColor: tintBg, paddingTop: topPad }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backBtn}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={22} color={Colors.light.text} />
          </TouchableOpacity>
          <View style={[styles.iconCircle, { backgroundColor: tint + "30" }]}>
            <Ionicons name={occasion.icon} size={26} color={tint} />
          </View>
        </View>
        <Text style={styles.title}>{occasion.label}</Text>
        <Text style={styles.blurb}>{occasion.blurb}</Text>
        {lastLocation && (
          <View style={styles.locationChip}>
            <Ionicons name="location-outline" size={12} color={Colors.light.textSecondary} />
            <Text style={styles.locationText} numberOfLines={1}>
              Near {lastLocation.label}
            </Text>
          </View>
        )}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={tint} />
        }
        showsVerticalScrollIndicator={false}
      >
        {!token ? (
          <View style={styles.emptyState}>
            <Ionicons name="lock-closed-outline" size={40} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>Sign in to see recommendations</Text>
            <Text style={styles.emptySubtitle}>
              We curate dishes and restaurants based on your location once you sign in.
            </Text>
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: tint }]}
              onPress={() => router.replace("/(auth)/login")}
            >
              <Text style={[styles.primaryBtnText, { color: "#fff" }]}>Sign in</Text>
            </TouchableOpacity>
          </View>
        ) : isLoading ? (
          <ActivityIndicator color={tint} style={{ padding: 40 }} />
        ) : error ? (
          <View style={styles.emptyState}>
            <Ionicons name="cloud-offline-outline" size={40} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>Couldn't load recommendations</Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => refetch()}>
              <Text style={styles.primaryBtnText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : items.length === 0 && restaurants.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name={occasion.icon} size={48} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>{occasion.emptyMessage}</Text>
            <Text style={styles.emptySubtitle}>Try the Browse tab to explore everything nearby.</Text>
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: tint }]}
              onPress={() => router.replace("/(tabs)/search")}
            >
              <Text style={[styles.primaryBtnText, { color: "#fff" }]}>Browse all restaurants</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{occasion.itemsHeading}</Text>
              {items.length === 0 ? (
                <View style={styles.sectionEmpty}>
                  <Text style={styles.sectionEmptyText}>
                    No matching dishes nearby right now.
                  </Text>
                  <TouchableOpacity onPress={() => router.replace("/(tabs)/search")}>
                    <Text style={[styles.sectionEmptyLink, { color: tint }]}>
                      Browse all menus →
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
                >
                  {items.map((it) => (
                    <TouchableOpacity
                      key={it.id}
                      style={styles.itemCard}
                      activeOpacity={0.92}
                      onPress={() => {
                        Haptics.selectionAsync();
                        router.push({
                          pathname: "/restaurant/[id]",
                          params: { id: it.restaurant.id },
                        });
                      }}
                    >
                      <Image
                        source={{
                          uri:
                            it.photo ||
                            it.restaurant.photos?.[0] ||
                            "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=400",
                        }}
                        style={styles.itemImage}
                        resizeMode="cover"
                      />
                      <View style={styles.itemInfo}>
                        <Text style={styles.itemName} numberOfLines={1}>{it.name}</Text>
                        <View style={styles.itemMetaRow}>
                          <Text style={styles.itemPrice}>${it.price.toFixed(2)}</Text>
                          {it.isPopular && (
                            <View style={[styles.popPill, { backgroundColor: tint + "22" }]}>
                              <Ionicons name="flame" size={10} color={tint} />
                              <Text style={[styles.popPillText, { color: tint }]}>Popular</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.itemRestaurant} numberOfLines={1}>
                          {it.restaurant.name}
                          {it.restaurant.rating
                            ? `  ·  ★ ${it.restaurant.rating}`
                            : ""}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{occasion.restaurantsHeading}</Text>
              {restaurants.length === 0 ? (
                <View style={styles.sectionEmpty}>
                  <Text style={styles.sectionEmptyText}>
                    No matching restaurants nearby right now.
                  </Text>
                  <TouchableOpacity onPress={() => router.replace("/(tabs)/search")}>
                    <Text style={[styles.sectionEmptyLink, { color: tint }]}>
                      Browse all restaurants →
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ gap: 12, paddingHorizontal: 20 }}>
                  {restaurants.map((r) => (
                    <TouchableOpacity
                      key={r.id}
                      style={styles.restaurantCard}
                      onPress={() => {
                        Haptics.selectionAsync();
                        router.push({ pathname: "/restaurant/[id]", params: { id: r.id } });
                      }}
                      activeOpacity={0.92}
                    >
                      <Image
                        source={{
                          uri:
                            r.photos?.[0] ||
                            "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=400",
                        }}
                        style={styles.restaurantImage}
                        resizeMode="cover"
                      />
                      <View style={styles.restaurantInfo}>
                        <View style={styles.restaurantTopRow}>
                          <Text style={styles.restaurantName} numberOfLines={1}>{r.name}</Text>
                          {r.priceRange && (
                            <Text style={styles.priceRange}>{r.priceRange}</Text>
                          )}
                        </View>
                        <Text style={styles.restaurantCuisine}>
                          {r.cuisineType || "Restaurant"}
                        </Text>
                        <View style={styles.restaurantMeta}>
                          {r.rating && (
                            <View style={styles.ratingRow}>
                              <Ionicons name="star" size={13} color={Colors.accent} />
                              <Text style={styles.ratingText}>{r.rating}</Text>
                              {r.reviewCount ? (
                                <Text style={styles.reviewCount}>
                                  ({r.reviewCount.toLocaleString()})
                                </Text>
                              ) : null}
                            </View>
                          )}
                          {typeof r.distanceMi === "number" && (
                            <Text style={styles.distanceText}>{r.distanceMi} mi</Text>
                          )}
                        </View>
                        <Text style={styles.restaurantAddress} numberOfLines={1}>
                          {r.address}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  centered: { alignItems: "center", justifyContent: "center", gap: 12 },
  headerBg: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.65)",
    alignItems: "center",
    justifyContent: "center",
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 30,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 6,
  },
  blurb: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
  locationChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 12,
    backgroundColor: "rgba(255,255,255,0.7)",
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  locationText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
    maxWidth: 240,
  },
  section: { marginTop: 24, gap: 12 },
  sectionTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    paddingHorizontal: 20,
  },
  sectionEmpty: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    gap: 6,
  },
  sectionEmptyText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  sectionEmptyLink: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  itemCard: {
    width: 200,
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  itemImage: { width: "100%", height: 130 },
  itemInfo: { padding: 12, gap: 4 },
  itemName: { fontSize: 14, fontFamily: "Inter_700Bold", color: Colors.light.text },
  itemMetaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  itemPrice: { fontSize: 14, fontFamily: "Inter_600SemiBold", color: Colors.primary },
  popPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  popPillText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  itemRestaurant: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  restaurantCard: {
    backgroundColor: Colors.light.card,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  restaurantImage: { width: "100%", aspectRatio: 16 / 9 },
  restaurantInfo: { padding: 14 },
  restaurantTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  restaurantName: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    flex: 1,
    marginRight: 8,
  },
  priceRange: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  restaurantCuisine: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    marginBottom: 6,
  },
  restaurantMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 4,
  },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  ratingText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  reviewCount: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted },
  distanceText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textMuted,
  },
  restaurantAddress: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
  },
  emptyState: {
    alignItems: "center",
    paddingTop: 60,
    paddingHorizontal: 32,
    gap: 12,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textMuted,
    textAlign: "center",
  },
  primaryBtn: {
    marginTop: 12,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  primaryBtnText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
});
