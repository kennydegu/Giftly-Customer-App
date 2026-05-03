import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Platform,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/colors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

export default function CheckoutScreen() {
  const { giftId } = useLocalSearchParams<{ giftId: string }>();
  const insets = useSafeAreaInsets();
  const { apiGet, apiPost, clearCart, defaultCard } = useApp();
  const [gift, setGift] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [cardNumber, setCardNumber] = useState(
    defaultCard ? `•••• •••• •••• ${defaultCard.last4}` : ""
  );
  const [expiry, setExpiry] = useState(defaultCard?.expiry || "");
  const [cvv, setCvv] = useState("");
  const [cardName, setCardName] = useState(defaultCard?.name || "");
  const [usingSavedCard, setUsingSavedCard] = useState(!!defaultCard);
  const [ctaHeight, setCtaHeight] = useState(0);

  useEffect(() => {
    if (giftId) {
      apiGet(`/gifts/${giftId}`).then((d) => {
        setGift(d.gift);
        setLoading(false);
      }).catch(() => setLoading(false));
    }
  }, [giftId]);

  const formatCard = (text: string) => {
    const clean = text.replace(/\D/g, "").slice(0, 16);
    return clean.replace(/(.{4})/g, "$1 ").trim();
  };

  const formatExpiry = (text: string) => {
    const clean = text.replace(/\D/g, "").slice(0, 4);
    if (clean.length >= 2) return `${clean.slice(0, 2)}/${clean.slice(2)}`;
    return clean;
  };

  const handlePay = async () => {
    if (!cardNumber || !expiry || !cvv || !cardName) {
      Alert.alert("Missing info", "Please fill in all card details");
      return;
    }

    setPaying(true);
    try {
      const last4 = usingSavedCard && defaultCard
        ? defaultCard.last4
        : cardNumber.replace(/\D/g, "").slice(-4);
      await apiPost(`/payments/gift/${giftId}`, {
        paymentMethod: "card",
        cardLast4: last4,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      clearCart();
      router.replace({ pathname: "/gift-confirmation", params: { giftId } });
    } catch (e: any) {
      Alert.alert("Payment failed", e.message || "Please try again");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setPaying(false);
    }
  };

  const topPad = insets.top + (Platform.OS === "web" ? 67 : 0);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  const total = gift?.totalAmount || 0;

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={[styles.header, { paddingTop: topPad + 16 }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.light.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Secure Checkout</Text>
          <Ionicons name="lock-closed" size={18} color={Colors.success} />
        </View>

        {/* Gift summary */}
        {gift && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Gift Summary</Text>
            <View style={styles.summaryCard}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Restaurant</Text>
                <Text style={styles.summaryValue}>{gift.restaurantName}</Text>
              </View>
              {gift.recipientName && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>To</Text>
                  <Text style={styles.summaryValue}>{gift.recipientName}</Text>
                </View>
              )}
              {gift.occasion && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Occasion</Text>
                  <Text style={styles.summaryValue}>{gift.occasion}</Text>
                </View>
              )}
              <View style={[styles.summaryRow, styles.totalRow]}>
                <Text style={styles.totalLabel}>Total</Text>
                <Text style={styles.totalValue}>${total.toFixed(2)}</Text>
              </View>
            </View>
          </View>
        )}

        {/* Payment form */}
        <View style={styles.section}>
          <View style={styles.payHeaderRow}>
            <Text style={styles.sectionTitle}>Payment Details</Text>
            {usingSavedCard && defaultCard ? (
              <TouchableOpacity
                onPress={() => {
                  setUsingSavedCard(false);
                  setCardNumber("");
                  setExpiry("");
                  setCardName("");
                }}
                hitSlop={10}
              >
                <Text style={styles.changeLink}>Use different card</Text>
              </TouchableOpacity>
            ) : defaultCard ? (
              <TouchableOpacity
                onPress={() => {
                  setUsingSavedCard(true);
                  setCardNumber(`•••• •••• •••• ${defaultCard.last4}`);
                  setExpiry(defaultCard.expiry);
                  setCardName(defaultCard.name);
                }}
                hitSlop={10}
              >
                <Text style={styles.changeLink}>Use saved card</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {usingSavedCard && defaultCard && (
            <View style={styles.savedBanner}>
              <Ionicons name="card" size={16} color={Colors.primary} />
              <Text style={styles.savedBannerText}>
                Using saved card ending in {defaultCard.last4}. Enter CVV to confirm.
              </Text>
            </View>
          )}
          <View style={styles.cardForm}>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Card Number</Text>
              <View style={styles.inputRow}>
                <Ionicons name="card-outline" size={18} color={Colors.light.textMuted} />
                <TextInput
                  style={styles.cardInput}
                  value={cardNumber}
                  onChangeText={(t) => {
                    if (usingSavedCard) {
                      setUsingSavedCard(false);
                      setCardNumber(formatCard(t.replace(/[•\s]/g, "")));
                      setExpiry("");
                      setCardName("");
                    } else {
                      setCardNumber(formatCard(t));
                    }
                  }}
                  placeholder="1234 5678 9012 3456"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType={usingSavedCard ? "default" : "number-pad"}
                  maxLength={19}
                  editable={!usingSavedCard}
                />
              </View>
            </View>

            <View style={styles.row}>
              <View style={[styles.inputGroup, { flex: 1 }]}>
                <Text style={styles.inputLabel}>Expiry</Text>
                <TextInput
                  style={styles.smallInput}
                  value={expiry}
                  onChangeText={(t) => setExpiry(formatExpiry(t))}
                  placeholder="MM/YY"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="number-pad"
                  maxLength={5}
                />
              </View>
              <View style={[styles.inputGroup, { flex: 1 }]}>
                <Text style={styles.inputLabel}>CVV</Text>
                <TextInput
                  style={styles.smallInput}
                  value={cvv}
                  onChangeText={(t) => setCvv(t.replace(/\D/g, "").slice(0, 4))}
                  placeholder="123"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="number-pad"
                  maxLength={4}
                  secureTextEntry
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Name on Card</Text>
              <TextInput
                style={styles.smallInput}
                value={cardName}
                onChangeText={setCardName}
                placeholder="John Smith"
                placeholderTextColor={Colors.light.textMuted}
                autoCapitalize="words"
              />
            </View>
          </View>

          <View style={styles.secureNote}>
            <Ionicons name="shield-checkmark-outline" size={16} color={Colors.success} />
            <Text style={styles.secureNoteText}>Payments are processed securely via Stripe</Text>
          </View>
        </View>

        <View style={{ height: ctaHeight + 16 }} />
      </ScrollView>

      {/* Pay CTA */}
      <View
        onLayout={(e) => setCtaHeight(e.nativeEvent.layout.height)}
        style={[styles.cta, { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 16) }]}
      >
        <TouchableOpacity style={styles.payBtn} onPress={handlePay} disabled={paying} activeOpacity={0.9}>
          {paying ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="shield-checkmark" size={20} color="#fff" />
              <Text style={styles.payBtnText}>Pay ${total.toFixed(2)} & Send Gift</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.light.background },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 10,
  },
  backBtn: { padding: 4 },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
  },
  section: {
    paddingHorizontal: 20,
    paddingVertical: 20,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.light.text,
    marginBottom: 14,
  },
  summaryCard: {
    backgroundColor: Colors.light.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    gap: 10,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  summaryLabel: { fontSize: 14, fontFamily: "Inter_400Regular", color: Colors.light.textSecondary },
  summaryValue: { fontSize: 14, fontFamily: "Inter_600SemiBold", color: Colors.light.text },
  totalRow: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    paddingTop: 10,
    marginTop: 4,
  },
  totalLabel: { fontSize: 16, fontFamily: "Inter_700Bold", color: Colors.light.text },
  totalValue: { fontSize: 20, fontFamily: "Inter_700Bold", color: Colors.primary },
  payHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  changeLink: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
    marginBottom: 14,
  },
  savedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  savedBannerText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.light.textSecondary,
  },
  cardForm: { gap: 14 },
  inputGroup: {},
  inputLabel: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: Colors.light.textMuted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    height: 52,
    gap: 10,
  },
  cardInput: {
    flex: 1,
    fontSize: 17,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
    letterSpacing: 1,
  },
  row: { flexDirection: "row", gap: 12 },
  smallInput: {
    backgroundColor: Colors.light.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    height: 52,
    fontSize: 17,
    fontFamily: "Inter_500Medium",
    color: Colors.light.text,
  },
  secureNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 16,
  },
  secureNoteText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.light.textSecondary,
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
  payBtn: {
    backgroundColor: Colors.success,
    borderRadius: 16,
    paddingVertical: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    shadowColor: Colors.success,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  payBtnText: { fontSize: 17, fontFamily: "Inter_700Bold", color: "#fff" },
});
