import React, { useCallback, useRef } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Platform,
} from "react-native";
import { router, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Swipeable, GestureHandlerRootView } from "react-native-gesture-handler";
import { Colors } from "@/constants/colors";
import { useApp, type FavoriteMenuItem } from "@/context/AppContext";

export default function FavoriteItemsScreen() {
  const insets = useSafeAreaInsets();
  const { favorites, toggleFavoriteMenuItem } = useApp();
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 12);
  const bottomPad = insets.bottom + (Platform.OS === "web" ? 34 : 24);
  const swipeRefs = useRef<Map<string, Swipeable | null>>(new Map());

  const handleRemove = useCallback(async (id: string) => {
    swipeRefs.current.get(id)?.close();
    await toggleFavoriteMenuItem(id);
  }, [toggleFavoriteMenuItem]);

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
        <Text style={styles.headerTitle}>Favorite Items</Text>
        <TouchableOpacity onPress={() => router.push("/(tabs)/search")} hitSlop={8}>
          <Ionicons name="add" size={26} color={Colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: bottomPad + 20 }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.listHint}>
          Tap a dish on any restaurant page to add it. Swipe left here to remove.
        </Text>
        {favorites.menuItems.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="restaurant-outline" size={48} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>No favorite items yet</Text>
            <Text style={styles.emptyText}>
              Tap the heart on any dish or drink while browsing a restaurant to add it here.
            </Text>
            <TouchableOpacity style={styles.browseBtn} onPress={() => router.push("/location-search")}>
              <Ionicons name="location" size={16} color="#fff" />
              <Text style={styles.browseBtnText}>Browse by Location</Text>
            </TouchableOpacity>
          </View>
        ) : (
          favorites.menuItems.map((m: FavoriteMenuItem) => (
            <Swipeable
              key={m.id}
              ref={(ref) => { swipeRefs.current.set(m.id, ref); }}
              renderRightActions={() => renderRightActions(m.id)}
              overshootRight={false}
              friction={2}
            >
              <View style={styles.row}>
                <TouchableOpacity
                  style={styles.rowMain}
                  onPress={() => router.push({ pathname: "/item/[id]", params: { id: m.id, restaurantId: m.restaurantId } })}
                  activeOpacity={0.85}
                >
                  {m.photo ? (
                    <Image source={{ uri: m.photo }} style={styles.thumb} />
                  ) : (
                    <View style={[styles.thumb, styles.thumbPlaceholder]}>
                      <Ionicons name="restaurant" size={24} color={Colors.light.textMuted} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{m.name}</Text>
                    {m.category && <Text style={styles.meta}>{m.category}</Text>}
                    <Text style={styles.price}>${Number(m.price).toFixed(2)}</Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleRemove(m.id)} style={styles.heartBtn}>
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
  listHint: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, marginBottom: 12, marginLeft: 4 },
  empty: { alignItems: "center", paddingTop: 60, gap: 10 },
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
  thumbPlaceholder: { backgroundColor: Colors.light.surface, alignItems: "center", justifyContent: "center" },
  name: { fontSize: 15, fontFamily: "Inter_700Bold", color: Colors.light.text, marginBottom: 2 },
  meta: { fontSize: 12, fontFamily: "Inter_400Regular", color: Colors.light.textMuted, textTransform: "capitalize" },
  price: { fontSize: 14, fontFamily: "Inter_700Bold", color: Colors.primary, marginTop: 2 },
  heartBtn: { padding: 8 },
  swipeRemove: {
    backgroundColor: Colors.error,
    justifyContent: "center", alignItems: "center",
    width: 96, marginBottom: 12, borderRadius: 16,
    gap: 4,
  },
  swipeRemoveText: { color: "#fff", fontSize: 12, fontFamily: "Inter_600SemiBold" },
});
