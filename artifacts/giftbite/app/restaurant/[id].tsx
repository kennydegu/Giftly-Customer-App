import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Platform,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

interface MenuItem {
  id: string;
  name: string;
  description?: string;
  price: number;
  photo?: string;
  category: string;
  dietaryTags?: string[];
  isPopular?: boolean;
}

const DIETARY_COLORS: Record<string, string> = {
  vegan: "#4CAF50",
  vegetarian: "#8BC34A",
  "gluten-free": "#FF9800",
};

export default function RestaurantScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { apiGet, cart, cartRestaurantId, addToCart, isFavoriteRestaurant, toggleFavoriteRestaurant, isFavoriteMenuItem, toggleFavoriteMenuItem, user } = useApp();
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [ctaHeight, setCtaHeight] = useState(0);

  const { data, isLoading } = useQuery({
    queryKey: ["restaurant", id],
    queryFn: () => apiGet(`/restaurants/${id}`),
    enabled: !!id,
  });

  const restaurant = data?.restaurant;
  const categories: string[] = data?.menuCategories || [];
  const menuItems: MenuItem[] = data?.menuItems || [];

  const filteredItems = activeCategory
    ? menuItems.filter((m) => m.category === activeCategory)
    : menuItems;

  const cartCount = cartRestaurantId === id ? cart.reduce((s, i) => s + i.quantity, 0) : 0;
  const cartTotal = cartRestaurantId === id ? cart.reduce((s, i) => s + i.price * i.quantity, 0) : 0;

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  if (isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  if (!restaurant) {
    return (
      <View style={styles.loading}>
        <Text style={{ color: Colors.light.textMuted }}>Restaurant not found</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Hero image */}
        <View style={styles.hero}>
          <Image
            source={{ uri: restaurant.photos?.[0] || "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=800" }}
            style={styles.heroImage}
            resizeMode="cover"
          />
          <TouchableOpacity
            style={[styles.backBtn, { top: topPad + 8 }]}
            onPress={() => router.back()}
          >
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
          {user && (
            <TouchableOpacity
              style={[styles.favBtn, { top: topPad + 8 }]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                toggleFavoriteRestaurant(id!);
              }}
            >
              <Ionicons
                name={isFavoriteRestaurant(id!) ? "heart" : "heart-outline"}
                size={22}
                color={isFavoriteRestaurant(id!) ? Colors.primary : "#fff"}
              />
            </TouchableOpacity>
          )}
        </View>

        {/* Restaurant info */}
        <View style={styles.info}>
          <View style={styles.infoHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{restaurant.name}</Text>
              <Text style={styles.cuisine}>{restaurant.cuisineType}</Text>
            </View>
            {restaurant.priceRange && (
              <Text style={styles.priceRange}>{restaurant.priceRange}</Text>
            )}
          </View>

          {restaurant.description && (
            <Text style={styles.description}>{restaurant.description}</Text>
          )}

          <View style={styles.metaRow}>
            {restaurant.rating && (
              <View style={styles.chip}>
                <Ionicons name="star" size={14} color={Colors.accent} />
                <Text style={styles.chipText}>{restaurant.rating} ({restaurant.reviewCount?.toLocaleString()})</Text>
              </View>
            )}
            <View style={styles.chip}>
              <Ionicons name="location-outline" size={14} color={Colors.light.textMuted} />
              <Text style={styles.chipText}>{restaurant.city}</Text>
            </View>
            {restaurant.hours && (
              <View style={styles.chip}>
                <Ionicons name="time-outline" size={14} color={Colors.light.textMuted} />
                <Text style={styles.chipText} numberOfLines={1}>{restaurant.hours}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Category filter */}
        {categories.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categories}
          >
            <TouchableOpacity
              style={[styles.categoryPill, !activeCategory && styles.categoryPillActive]}
              onPress={() => setActiveCategory(null)}
            >
              <Text style={[styles.categoryText, !activeCategory && styles.categoryTextActive]}>All</Text>
            </TouchableOpacity>
            {categories.map((c) => (
              <TouchableOpacity
                key={c}
                style={[styles.categoryPill, activeCategory === c && styles.categoryPillActive]}
                onPress={() => setActiveCategory(c === activeCategory ? null : c)}
              >
                <Text style={[styles.categoryText, activeCategory === c && styles.categoryTextActive]}>{c}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* Menu items */}
        <View style={styles.menu}>
          {filteredItems.map((item) => {
            const inCart = cart.find((c) => c.menuItemId === item.id);
            return (
              <TouchableOpacity
                key={item.id}
                style={styles.menuItem}
                onPress={() => router.push({ pathname: "/item/[id]", params: { id: item.id, restaurantId: id } })}
                activeOpacity={0.9}
              >
                <View style={styles.menuItemContent}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.itemHeader}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      {item.isPopular && (
                        <View style={styles.popularBadge}>
                          <Text style={styles.popularText}>Popular</Text>
                        </View>
                      )}
                    </View>
                    {item.description && (
                      <Text style={styles.itemDesc} numberOfLines={2}>{item.description}</Text>
                    )}
                    <View style={styles.itemFooter}>
                      <Text style={styles.itemPrice}>${item.price.toFixed(2)}</Text>
                      <View style={styles.itemTags}>
                        {item.dietaryTags?.slice(0, 2).map((tag) => (
                          <View key={tag} style={[styles.dietTag, { backgroundColor: (DIETARY_COLORS[tag] || "#999") + "20" }]}>
                            <Text style={[styles.dietTagText, { color: DIETARY_COLORS[tag] || "#999" }]}>{tag}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  </View>
                  {item.photo && (
                    <View style={styles.itemImageWrapper}>
                      <Image source={{ uri: item.photo }} style={styles.itemImage} resizeMode="cover" />
                      {user && (
                        <TouchableOpacity
                          style={styles.heartBtn}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            toggleFavoriteMenuItem(item.id);
                          }}
                        >
                          <Ionicons
                            name={isFavoriteMenuItem(item.id) ? "heart" : "heart-outline"}
                            size={16}
                            color={isFavoriteMenuItem(item.id) ? Colors.primary : "#fff"}
                          />
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={[styles.addBtn, inCart ? styles.addBtnActive : null]}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                          addToCart({
                            menuItemId: item.id,
                            name: item.name,
                            price: item.price,
                            quantity: 1,
                            photo: item.photo,
                          }, id!);
                        }}
                      >
                        <Ionicons
                          name={inCart ? "checkmark" : "add"}
                          size={18}
                          color="#fff"
                        />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={{ height: cartCount > 0 ? ctaHeight + 16 : 40 }} />
      </ScrollView>

      {/* Cart CTA */}
      {cartCount > 0 && (
        <View
          onLayout={(e) => setCtaHeight(e.nativeEvent.layout.height)}
          style={[styles.cartCTA, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) }]}
        >
          <TouchableOpacity
            style={styles.cartBtn}
            onPress={() => router.push("/gift-builder")}
            activeOpacity={0.9}
          >
            <View style={styles.cartBtnBadge}>
              <Text style={styles.cartBtnBadgeText}>{cartCount}</Text>
            </View>
            <Text style={styles.cartBtnText}>Build Gift</Text>
            <Text style={styles.cartBtnPrice}>${cartTotal.toFixed(2)}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  hero: { position: "relative" },
  heroImage: { width: "100%", aspectRatio: 16 / 9 },
  backBtn: {
    position: "absolute",
    left: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  favBtn: {
    position: "absolute",
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  heartBtn: {
    position: "absolute",
    top: 4,
    left: 4,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  info: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  infoHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 8,
  },
  name: {
    fontSize: 26,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 4,
  },
  cuisine: {
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
  priceRange: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textSecondary,
  },
  description: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    lineHeight: 20,
    marginBottom: 14,
  },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  chipText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  categories: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 8,
  },
  categoryPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.card,
  },
  categoryPillActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  categoryText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  categoryTextActive: { color: "#fff" },
  menu: { paddingHorizontal: 20, gap: 1 },
  menuItem: {
    backgroundColor: Colors.light.card,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    paddingVertical: 16,
  },
  menuItemContent: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  itemHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  itemName: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
    flex: 1,
  },
  popularBadge: {
    backgroundColor: Colors.accent + "20",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  popularText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: Colors.accent,
  },
  itemDesc: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    lineHeight: 18,
    marginBottom: 8,
  },
  itemFooter: { flexDirection: "row", alignItems: "center", gap: 8 },
  itemPrice: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  itemTags: { flexDirection: "row", gap: 4, flex: 1 },
  dietTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  dietTagText: { fontSize: 10, fontFamily: "Inter_500Medium" },
  itemImageWrapper: { position: "relative" },
  itemImage: {
    width: 96,
    height: 96,
    borderRadius: 14,
  },
  addBtn: {
    position: "absolute",
    bottom: 4,
    right: 4,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 4,
  },
  addBtnActive: { backgroundColor: Colors.success },
  cartCTA: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 16,
    backgroundColor: Colors.light.background,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  cartBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  cartBtnBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.3)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  cartBtnBadgeText: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
  cartBtnText: {
    flex: 1,
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
  cartBtnPrice: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
});
