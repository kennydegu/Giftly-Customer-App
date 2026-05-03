import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  Platform,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

export default function ItemScreen() {
  const { id, restaurantId } = useLocalSearchParams<{ id: string; restaurantId: string }>();
  const insets = useSafeAreaInsets();
  const { apiGet, addToCart, cart, user, isFavoriteMenuItem, toggleFavoriteMenuItem } = useApp();
  const [quantity, setQuantity] = useState(1);
  const [ctaHeight, setCtaHeight] = useState(0);

  const { data } = useQuery({
    queryKey: ["restaurant", restaurantId],
    queryFn: () => apiGet(`/restaurants/${restaurantId}`),
    enabled: !!restaurantId,
  });

  const item = data?.menuItems?.find((m: any) => m.id === id);
  const restaurant = data?.restaurant;

  const inCart = cart.find((c) => c.menuItemId === id);
  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  if (!item) return null;

  const total = (item.price * quantity).toFixed(2);

  const handleAdd = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    addToCart({ menuItemId: item.id, name: item.name, price: item.price, quantity, photo: item.photo }, restaurantId!);
    router.back();
  };

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Image */}
        <View style={styles.imageContainer}>
          <Image
            source={{ uri: item.photo || "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600" }}
            style={styles.image}
            resizeMode="cover"
          />
          <TouchableOpacity style={[styles.backBtn, { top: topPad + 8 }]} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
          {user && id && (
            <TouchableOpacity
              style={[styles.favBtn, { top: topPad + 8 }]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                toggleFavoriteMenuItem(id);
              }}
            >
              <Ionicons
                name={isFavoriteMenuItem(id) ? "heart" : "heart-outline"}
                size={22}
                color={isFavoriteMenuItem(id) ? Colors.primary : "#fff"}
              />
            </TouchableOpacity>
          )}
        </View>

        {/* Content */}
        <View style={styles.content}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.name}</Text>
              {restaurant && (
                <Text style={styles.restaurantName}>from {restaurant.name}</Text>
              )}
            </View>
            <Text style={styles.price}>${item.price.toFixed(2)}</Text>
          </View>

          {item.isPopular && (
            <View style={styles.popularBadge}>
              <Ionicons name="flame" size={14} color={Colors.accent} />
              <Text style={styles.popularText}>Popular item</Text>
            </View>
          )}

          {item.description && (
            <Text style={styles.description}>{item.description}</Text>
          )}

          {item.dietaryTags?.length > 0 && (
            <View style={styles.tags}>
              {item.dietaryTags.map((tag: string) => (
                <View key={tag} style={styles.tag}>
                  <Text style={styles.tagText}>{tag}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Quantity selector */}
          <View style={styles.quantitySection}>
            <Text style={styles.quantityLabel}>Quantity</Text>
            <View style={styles.quantityRow}>
              <TouchableOpacity
                style={[styles.qtyBtn, quantity <= 1 && styles.qtyBtnDisabled]}
                onPress={() => {
                  if (quantity > 1) {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setQuantity(q => q - 1);
                  }
                }}
              >
                <Ionicons name="remove" size={20} color={quantity <= 1 ? Colors.light.border : Colors.light.text} />
              </TouchableOpacity>
              <Text style={styles.qtyValue}>{quantity}</Text>
              <TouchableOpacity
                style={styles.qtyBtn}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setQuantity(q => q + 1);
                }}
              >
                <Ionicons name="add" size={20} color={Colors.light.text} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Gift message note */}
          <View style={styles.giftNote}>
            <Ionicons name="gift-outline" size={18} color={Colors.primary} />
            <Text style={styles.giftNoteText}>
              Add a personal message when you build your gift
            </Text>
          </View>
        </View>

        <View style={{ height: ctaHeight + 16 }} />
      </ScrollView>

      {/* Add to Gift CTA */}
      <View
        onLayout={(e) => setCtaHeight(e.nativeEvent.layout.height)}
        style={[styles.cta, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) }]}
      >
        <TouchableOpacity style={styles.addBtn} onPress={handleAdd} activeOpacity={0.9}>
          <Text style={styles.addBtnText}>
            {inCart ? "Update Gift" : "Add to Gift"} · ${total}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  imageContainer: { position: "relative" },
  image: { width: "100%", aspectRatio: 16 / 9 },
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
  content: { padding: 24 },
  header: { flexDirection: "row", alignItems: "flex-start", marginBottom: 12 },
  name: {
    fontSize: 26,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 4,
    lineHeight: 32,
  },
  restaurantName: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
  },
  price: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
    marginLeft: 12,
  },
  popularBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.accent + "20",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    alignSelf: "flex-start",
    marginBottom: 16,
  },
  popularText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.accent,
  },
  description: {
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    lineHeight: 22,
    marginBottom: 20,
  },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 24 },
  tag: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  tagText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  quantitySection: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    marginBottom: 20,
  },
  quantityLabel: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.text,
  },
  quantityRow: { flexDirection: "row", alignItems: "center", gap: 20 },
  qtyBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.light.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  qtyBtnDisabled: { opacity: 0.4 },
  qtyValue: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    minWidth: 24,
    textAlign: "center",
  },
  giftNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.primary + "30",
  },
  giftNoteText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
    flex: 1,
    lineHeight: 18,
  },
  cta: {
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
  addBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: "center",
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  addBtnText: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
});
