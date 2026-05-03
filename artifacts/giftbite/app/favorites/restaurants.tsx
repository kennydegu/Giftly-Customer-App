import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Platform,
  TextInput, ActivityIndicator,
} from "react-native";
import { router, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Swipeable, GestureHandlerRootView } from "react-native-gesture-handler";
import { Colors } from "@/constants/colors";
import { useApp, type FavoriteRestaurant } from "@/context/AppContext";

interface SearchHit {
  id: string;
  name: string;
  cuisineType?: string | null;
  city?: string | null;
  photos?: string[] | null;
}

export default function FavoriteRestaurantsScreen() {
  const insets = useSafeAreaInsets();
  const { favorites, toggleFavoriteRestaurant, isFavoriteRestaurant, apiGet } = useApp();
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 12);
  const bottomPad = insets.bottom + (Platform.OS === "web" ? 34 : 24);

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchHit[]>([]);
  const swipeRefs = useRef<Map<string, Swipeable | null>>(new Map());

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    const handle = setTimeout(async () => {
      try {
        const data = await apiGet(`/restaurants?q=${encodeURIComponent(q)}&limit=8`);
        if (cancelled) return;
        const list: SearchHit[] = (data.restaurants || []).slice(0, 8);
        setResults(list);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, apiGet]);

  const handleAdd = useCallback(async (id: string) => {
    if (isFavoriteRestaurant(id)) return;
    await toggleFavoriteRestaurant(id);
  }, [isFavoriteRestaurant, toggleFavoriteRestaurant]);

  const handleRemove = useCallback(async (id: string) => {
    swipeRefs.current.get(id)?.close();
    await toggleFavoriteRestaurant(id);
  }, [toggleFavoriteRestaurant]);

  const renderRightActions = (id: string) => (
    <TouchableOpacity
      style={styles.swipeRemove}
      onPress={() => handleRemove(id)}
      activeOpacity={0.85}
    >
      <Ionicons name="trash-outline" size={20} color="#fff" />
      <Text style={styles.swipeRemoveText}>Remove</Text>
    </TouchableOpacity>
  );

  return (
    <GestureHandlerRootView style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topPad }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Favorite Restaurants</Text>
        <View style={{ width: 32 }} />
      </View>

      {/* Search + add bar */}
      <View style={styles.searchWrap}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={Colors.light.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search restaurants to add..."
            placeholderTextColor={Colors.light.textMuted}
            autoCorrect={false}
            autoCapitalize="none"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery("")} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={Colors.light.textMuted} />
            </TouchableOpacity>
          )}
        </View>
        {query.trim().length >= 2 && (
          <View style={styles.searchResults}>
            {searching ? (
              <View style={styles.searchLoading}>
                <ActivityIndicator size="small" color={Colors.primary} />
                <Text style={styles.searchHint}>Searching…</Text>
              </View>
            ) : results.length === 0 ? (
              <Text style={styles.searchHint}>No matches found</Text>
            ) : (
              results.map((r) => {
                const already = isFavoriteRestaurant(r.id);
                return (
                  <View key={r.id} style={styles.searchHit}>
                    <Image
                      source={{ uri: r.photos?.[0] || "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=200" }}
                      style={styles.searchThumb}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.searchHitName} numberOfLines={1}>{r.name}</Text>
                      <Text style={styles.searchHitMeta} numberOfLines={1}>{r.cuisineType || "—"} · {r.city || ""}</Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.addBtn, already && styles.addBtnDone]}
                      onPress={() => handleAdd(r.id)}
                      disabled={already}
                      activeOpacity={0.85}
                    >
                      <Ionicons name={already ? "checkmark" : "add"} size={18} color="#fff" />
                      <Text style={styles.addBtnText}>{already ? "Added" : "Add"}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>
        )}
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: bottomPad + 20 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.listHint}>Swipe left on a card to remove.</Text>
        {favorites.restaurants.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="heart-outline" size={48} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>No favorites yet</Text>
            <Text style={styles.emptyText}>
              Search above to add your go-to spots, or browse the full directory.
              Gift-givers will see these to pick the perfect treat.
            </Text>
            <TouchableOpacity style={styles.browseBtn} onPress={() => router.push("/location-search")}>
              <Ionicons name="location" size={16} color="#fff" />
              <Text style={styles.browseBtnText}>Browse by Location</Text>
            </TouchableOpacity>
          </View>
        ) : (
          favorites.restaurants.map((r: FavoriteRestaurant) => (
            <Swipeable
              key={r.id}
              ref={(ref) => { swipeRefs.current.set(r.id, ref); }}
              renderRightActions={() => renderRightActions(r.id)}
              overshootRight={false}
              friction={2}
            >
              <View style={styles.row}>
                <TouchableOpacity
                  style={styles.rowMain}
                  onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: r.id } })}
                  activeOpacity={0.85}
                >
                  <Image
                    source={{ uri: r.photos?.[0] || "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=300" }}
                    style={styles.thumb}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{r.name}</Text>
                    <Text style={styles.meta}>{r.cuisineType || "—"} · {r.city || ""}</Text>
                    {r.priceRange && <Text style={styles.priceRange}>{r.priceRange}</Text>}
                  </View>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleRemove(r.id)} style={styles.heartBtn}>
                  <Ionicons name="heart" size={22} color={Colors.primary} />
                </TouchableOpacity>
              </View>
            </Swipeable>
          ))
        )}
      </ScrollView>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 12, paddingBottom: 12,
    borderBottomWidth: 1, borderBottomColor: Colors.light.border,
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold", color: Colors.light.text },
  searchWrap: { paddingHorizontal: 20, paddingTop: 16 },
  searchBar: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: Colors.light.card, borderRadius: 14,
    borderWidth: 1, borderColor: Colors.light.border,
    paddingHorizontal: 14, height: 46,
  },
  searchInput: {
    flex: 1, fontSize: 15, fontFamily: "Inter_500Medium", color: Colors.light.text,
  },
  searchResults: {
    marginTop: 10, backgroundColor: Colors.light.card, borderRadius: 14,
    borderWidth: 1, borderColor: Colors.light.border, padding: 8, gap: 6,
  },
  searchLoading: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10 },
  searchHint: { fontSize: 13, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, padding: 10 },
  searchHit: { flexDirection: "row", alignItems: "center", gap: 10, padding: 8 },
  searchThumb: { width: 44, height: 44, borderRadius: 10 },
  searchHitName: { fontSize: 14, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  searchHitMeta: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, marginTop: 2 },
  addBtn: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: Colors.primary, borderRadius: 18,
    paddingHorizontal: 12, paddingVertical: 8,
  },
  addBtnDone: { backgroundColor: Colors.light.textMuted },
  addBtnText: { color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 13 },
  listHint: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, marginBottom: 12, marginLeft: 4 },
  empty: { alignItems: "center", paddingTop: 40, gap: 10 },
  emptyTitle: { fontSize: 18, fontFamily: "Inter_700Bold", color: Colors.light.text },
  emptyText: {
    fontSize: 14, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary,
    textAlign: "center", lineHeight: 20, paddingHorizontal: 20,
  },
  browseBtn: {
    marginTop: 12, backgroundColor: Colors.primary,
    borderRadius: 14, paddingVertical: 12, paddingHorizontal: 22,
    flexDirection: "row", alignItems: "center", gap: 8,
  },
  browseBtnText: { color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 15 },
  row: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: Colors.light.card, borderRadius: 16,
    borderWidth: 1, borderColor: Colors.light.border,
    padding: 12, marginBottom: 12, gap: 12,
  },
  rowMain: { flex: 1, flexDirection: "row", gap: 12, alignItems: "center" },
  thumb: { width: 64, height: 64, borderRadius: 12 },
  name: { fontSize: 15, fontFamily: "Inter_700Bold", color: Colors.light.text, marginBottom: 2 },
  meta: { fontSize: 13, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary },
  priceRange: { fontSize: 12, fontFamily: "Inter_500Medium", color: Colors.light.textMuted, marginTop: 2 },
  heartBtn: { padding: 8 },
  swipeRemove: {
    backgroundColor: Colors.error,
    justifyContent: "center", alignItems: "center",
    width: 96, marginBottom: 12, borderRadius: 16,
    gap: 4,
  },
  swipeRemoveText: { color: "#fff", fontSize: 12, fontFamily: "Inter_600SemiBold" },
});
