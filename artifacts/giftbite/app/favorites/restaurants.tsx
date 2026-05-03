import React from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Platform,
} from "react-native";
import { router, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";

export default function FavoriteRestaurantsScreen() {
  const insets = useSafeAreaInsets();
  const { favorites, toggleFavoriteRestaurant } = useApp();
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 12);
  const bottomPad = insets.bottom + (Platform.OS === "web" ? 34 : 24);

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topPad }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={26} color={Colors.light.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Favorite Restaurants</Text>
        <View style={{ width: 32 }} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: bottomPad + 20 }}
        showsVerticalScrollIndicator={false}
      >
        {favorites.restaurants.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="heart-outline" size={48} color={Colors.light.textMuted} />
            <Text style={styles.emptyTitle}>No favorites yet</Text>
            <Text style={styles.emptyText}>
              Browse restaurants and tap the heart icon to save your favorites.
              Gift-givers will see these to pick the perfect treat.
            </Text>
            <TouchableOpacity style={styles.browseBtn} onPress={() => router.push("/(tabs)/search")}>
              <Text style={styles.browseBtnText}>Browse Restaurants</Text>
            </TouchableOpacity>
          </View>
        ) : (
          favorites.restaurants.map((r: any) => (
            <View key={r.id} style={styles.row}>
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
                  <Text style={styles.meta}>{r.cuisineType || "—"} · {r.city}</Text>
                  {r.priceRange && <Text style={styles.priceRange}>{r.priceRange}</Text>}
                </View>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => toggleFavoriteRestaurant(r.id)} style={styles.heartBtn}>
                <Ionicons name="heart" size={22} color={Colors.primary} />
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>
    </View>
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
  empty: { alignItems: "center", paddingTop: 60, gap: 10 },
  emptyTitle: { fontSize: 18, fontFamily: "Inter_700Bold", color: Colors.light.text },
  emptyText: {
    fontSize: 14, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary,
    textAlign: "center", lineHeight: 20, paddingHorizontal: 20,
  },
  browseBtn: {
    marginTop: 12, backgroundColor: Colors.primary,
    borderRadius: 14, paddingVertical: 12, paddingHorizontal: 22,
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
});
